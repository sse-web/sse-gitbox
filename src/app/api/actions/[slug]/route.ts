// @route-desc: Fetch (GET), edit/upvote/approve (PATCH), or delete (DELETE) a predefined or recommended GitHub Action.
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ensureActionsSeeded,
  getWorkflowActionBySlug,
  normalizeWorkflowFilename,
  serializeActionDoc,
  slugifyAction,
} from "@/lib/actions-catalog";
import { isUserLoggedIn } from "@/lib/github-session";
import { getActionsCollection, isMongoConfigured } from "@/lib/mongodb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_CACHE = { "Cache-Control": "no-store" };

const editSchema = z.object({
  operation: z.enum(["edit", "upvote", "approve", "unapprove"]).optional().default("edit"),
  name: z.string().trim().min(2).max(80).optional(),
  description: z.string().trim().min(6).max(400).optional(),
  category: z
    .enum(["mobile", "release", "deploy", "ci", "automation", "security", "other"])
    .optional(),
  filename: z.string().trim().min(3).max(100).optional(),
  yaml: z.string().trim().min(15).max(40_000).optional(),
  languages: z.array(z.string().trim().min(1).max(36)).max(15).optional(),
  detectPackages: z.array(z.string().trim().min(1).max(80)).max(25).optional(),
  detectFiles: z.array(z.string().trim().min(1).max(120)).max(25).optional(),
  universal: z.boolean().optional(),
  requiredSecrets: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  accent: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional(),
  status: z.enum(["approved", "recommended"]).optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const [{ slug }, { sseSession }] = await Promise.all([
    context.params,
    isUserLoggedIn(),
  ]);
  const action = await getWorkflowActionBySlug(
    decodeURIComponent(slug),
    sseSession?.user?.sub || null
  );
  if (!action) {
    return NextResponse.json(
      { error: "Action not found." },
      { status: 404, headers: NO_CACHE }
    );
  }
  const isOwner = Boolean(
    sseSession?.user?.sub && action.createdBy.sub === sseSession.user.sub
  );
  const canEdit = Boolean(
    sseSession?.user?.isAdmin || (isOwner && action.status === "recommended")
  );
  return NextResponse.json(
    {
      action,
      canEdit,
      isAdmin: Boolean(sseSession?.user?.isAdmin),
    },
    { status: 200, headers: NO_CACHE }
  );
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { loggedIn, sseSession } = await isUserLoggedIn();
  if (!loggedIn || !sseSession?.user?.sub) {
    return NextResponse.json(
      { error: "Sign in with SSE Accounts required." },
      { status: 401, headers: NO_CACHE }
    );
  }

  if (!isMongoConfigured()) {
    return NextResponse.json(
      { error: "MONGODB_URI is required to update actions." },
      { status: 503, headers: NO_CACHE }
    );
  }

  const { slug: rawSlug } = await context.params;
  const slug = slugifyAction(decodeURIComponent(rawSlug));
  await ensureActionsSeeded();
  const col = await getActionsCollection();
  const existing = await col.findOne({ slug });
  if (!existing) {
    return NextResponse.json(
      { error: "Action not found." },
      { status: 404, headers: NO_CACHE }
    );
  }

  const rawBody = await req.json().catch(() => null);
  const parsed = editSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid update payload." },
      { status: 400, headers: NO_CACHE }
    );
  }

  const d = parsed.data;
  const isAdmin = Boolean(sseSession.user.isAdmin);
  const isOwner = existing.createdBy?.sub === sseSession.user.sub;

  // Operation 1: Community upvote toggle (any logged-in user)
  if (d.operation === "upvote") {
    const upvoters: string[] = Array.isArray(existing.upvoterIds)
      ? existing.upvoterIds.map(String)
      : [];
    const already = upvoters.includes(sseSession.user.sub);
    const updated = already
      ? await col.findOneAndUpdate(
          { slug },
          { $pull: { upvoterIds: sseSession.user.sub } as never },
          { returnDocument: "after" }
        )
      : await col.findOneAndUpdate(
          { slug },
          { $addToSet: { upvoterIds: sseSession.user.sub } },
          { returnDocument: "after" }
        );
    return NextResponse.json(
      {
        ok: true,
        upvoted: !already,
        action: updated
          ? serializeActionDoc(updated, sseSession.user.sub)
          : serializeActionDoc(existing, sseSession.user.sub),
      },
      { headers: NO_CACHE }
    );
  }

  // Operation 2: Admin approve / unapprove recommendation
  if (d.operation === "approve" || d.operation === "unapprove") {
    if (!isAdmin) {
      return NextResponse.json(
        { error: "Admin access required to approve or unapprove actions." },
        { status: 403, headers: NO_CACHE }
      );
    }
    const nextStatus = d.operation === "approve" ? "approved" : "recommended";
    const updated = await col.findOneAndUpdate(
      { slug },
      { $set: { status: nextStatus, updatedAt: new Date() } },
      { returnDocument: "after" }
    );
    return NextResponse.json(
      {
        ok: true,
        action: updated
          ? serializeActionDoc(updated, sseSession.user.sub)
          : serializeActionDoc(existing, sseSession.user.sub),
      },
      { headers: NO_CACHE }
    );
  }

  // Operation 3: Full edit (Admins can edit any; owners can edit their own pending recommendation)
  if (!isAdmin && !(isOwner && existing.status === "recommended")) {
    return NextResponse.json(
      { error: "Only admins (or the author of a pending recommendation) can edit this action." },
      { status: 403, headers: NO_CACHE }
    );
  }

  const updates: Record<string, unknown> = { updatedAt: new Date() };
  if (d.name !== undefined) updates.name = d.name;
  if (d.description !== undefined) updates.description = d.description;
  if (d.category !== undefined) updates.category = d.category;
  if (d.filename !== undefined) {
    updates.filename = normalizeWorkflowFilename(d.filename, slug);
  }
  if (d.yaml !== undefined) updates.yaml = d.yaml;
  if (d.languages !== undefined) {
    updates.languages = Array.from(
      new Set((d.languages.length > 0 ? d.languages : ["Universal"]).map((s) => s.trim()))
    );
  }
  if (d.detectPackages !== undefined) {
    updates.detectPackages = Array.from(
      new Set(d.detectPackages.map((s) => s.trim().toLowerCase()).filter(Boolean))
    );
  }
  if (d.detectFiles !== undefined) {
    updates.detectFiles = Array.from(
      new Set(d.detectFiles.map((s) => s.trim()).filter(Boolean))
    );
  }
  if (d.universal !== undefined) updates.universal = d.universal;
  if (d.requiredSecrets !== undefined) {
    updates.requiredSecrets = Array.from(
      new Set(
        d.requiredSecrets
          .map((s) => s.trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "_"))
          .filter(Boolean)
      )
    );
  }
  if (d.accent !== undefined) updates.accent = d.accent;
  if (d.status !== undefined && isAdmin) updates.status = d.status;

  const updated = await col.findOneAndUpdate(
    { slug },
    { $set: updates },
    { returnDocument: "after" }
  );

  return NextResponse.json(
    {
      ok: true,
      action: updated
        ? serializeActionDoc(updated, sseSession.user.sub)
        : serializeActionDoc(existing, sseSession.user.sub),
    },
    { headers: NO_CACHE }
  );
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  const { loggedIn, sseSession } = await isUserLoggedIn();
  if (!loggedIn || !sseSession?.user?.sub) {
    return NextResponse.json(
      { error: "Sign in required." },
      { status: 401, headers: NO_CACHE }
    );
  }
  if (!isMongoConfigured()) {
    return NextResponse.json(
      { error: "MONGODB_URI is required." },
      { status: 503, headers: NO_CACHE }
    );
  }

  const { slug: rawSlug } = await context.params;
  const slug = slugifyAction(decodeURIComponent(rawSlug));
  const col = await getActionsCollection();
  const existing = await col.findOne({ slug });
  if (!existing) {
    return NextResponse.json(
      { error: "Action not found." },
      { status: 404, headers: NO_CACHE }
    );
  }

  const isAdmin = Boolean(sseSession.user.isAdmin);
  const isOwner = existing.createdBy?.sub === sseSession.user.sub;
  if (!isAdmin && !(isOwner && existing.status === "recommended")) {
    return NextResponse.json(
      { error: "Forbidden." },
      { status: 403, headers: NO_CACHE }
    );
  }

  await col.deleteOne({ slug });
  return NextResponse.json({ ok: true }, { headers: NO_CACHE });
}
