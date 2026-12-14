// @route-desc: List predefined & community-recommended GitHub Actions (GET), and create new actions or submit user recommendations (POST).
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ensureActionsSeeded,
  listWorkflowActions,
  normalizeWorkflowFilename,
  serializeActionDoc,
  slugifyAction,
} from "@/lib/actions-catalog";
import { isUserLoggedIn } from "@/lib/github-session";
import { getActionsCollection, isMongoConfigured } from "@/lib/mongodb";
import type { ActionStatus } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_CACHE = { "Cache-Control": "no-store" };

const createActionSchema = z.object({
  name: z.string().trim().min(2, "Action name must be at least 2 characters.").max(80),
  slug: z.string().trim().max(64).optional(),
  description: z.string().trim().min(6, "Description must be at least 6 characters.").max(400),
  category: z
    .enum(["mobile", "release", "deploy", "ci", "automation", "security", "other"])
    .default("other"),
  filename: z.string().trim().min(3, "Workflow filename is required.").max(100),
  yaml: z.string().trim().min(15, "Workflow YAML cannot be empty.").max(40_000),
  languages: z.array(z.string().trim().min(1).max(36)).max(15).optional().default(["Universal"]),
  detectPackages: z.array(z.string().trim().min(1).max(80)).max(25).optional().default([]),
  detectFiles: z.array(z.string().trim().min(1).max(120)).max(25).optional().default([]),
  universal: z.boolean().optional().default(false),
  requiredSecrets: z.array(z.string().trim().min(1).max(80)).max(20).optional().default([]),
  accent: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional()
    .default("#3b82f6"),
  submitAsRecommendation: z.boolean().optional().default(false),
});

export async function GET(req: Request) {
  const [{ sseSession }, { searchParams }] = await Promise.all([
    isUserLoggedIn(),
    Promise.resolve(new URL(req.url)),
  ]);

  const statusParam = (searchParams.get("status") || "all").trim().toLowerCase();
  const category = (searchParams.get("category") || "all").trim().toLowerCase();
  const language = (searchParams.get("language") || "all").trim().toLowerCase();
  const q = (searchParams.get("q") || "").trim().toLowerCase();

  const statusFilter: ActionStatus | "all" =
    statusParam === "approved" || statusParam === "recommended"
      ? statusParam
      : "all";

  const all = await listWorkflowActions({
    status: "all",
    viewerSub: sseSession?.user?.sub || null,
  });

  const filtered = all.filter((item) => {
    if (statusFilter !== "all" && item.status !== statusFilter) return false;
    if (category !== "all" && item.category !== category) return false;
    if (
      language !== "all" &&
      !item.languages.some((l) => l.toLowerCase() === language)
    ) {
      return false;
    }
    if (q) {
      const hay = [
        item.name,
        item.slug,
        item.filename,
        item.description,
        item.category,
        ...item.languages,
        ...item.detectPackages,
        ...item.detectFiles,
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const allLanguages = Array.from(
    new Set(all.flatMap((a) => a.languages).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b));

  const approvedCount = all.filter((a) => a.status === "approved").length;
  const recommendedCount = all.filter((a) => a.status === "recommended").length;

  return NextResponse.json(
    {
      actions: filtered,
      languages: allLanguages,
      counts: {
        total: all.length,
        approved: approvedCount,
        recommended: recommendedCount,
      },
      isAdmin: Boolean(sseSession?.user?.isAdmin),
      mongoConfigured: isMongoConfigured(),
    },
    { status: 200, headers: NO_CACHE }
  );
}

export async function POST(req: Request) {
  const { loggedIn, sseSession } = await isUserLoggedIn();
  if (!loggedIn || !sseSession?.user?.sub) {
    return NextResponse.json(
      { error: "Sign in with SSE Accounts to create or recommend a GitHub Action." },
      { status: 401, headers: NO_CACHE }
    );
  }

  if (!isMongoConfigured()) {
    return NextResponse.json(
      { error: "MONGODB_URI must be configured to save custom or recommended actions." },
      { status: 503, headers: NO_CACHE }
    );
  }

  const raw = await req.json().catch(() => null);
  const parsed = createActionSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid action payload." },
      { status: 400, headers: NO_CACHE }
    );
  }

  const d = parsed.data;
  const slug = slugifyAction(d.slug || d.name);
  if (slug.length < 2) {
    return NextResponse.json(
      { error: "Action slug must be at least 2 characters." },
      { status: 400, headers: NO_CACHE }
    );
  }

  await ensureActionsSeeded();
  const col = await getActionsCollection();
  const exists = await col.findOne({ slug });
  if (exists) {
    return NextResponse.json(
      { error: `An action with slug "${slug}" already exists.` },
      { status: 409, headers: NO_CACHE }
    );
  }

  const isAdmin = Boolean(sseSession.user.isAdmin);
  const status: ActionStatus =
    isAdmin && !d.submitAsRecommendation ? "approved" : "recommended";
  const now = new Date();

  const doc = {
    slug,
    name: d.name,
    description: d.description,
    category: d.category,
    filename: normalizeWorkflowFilename(d.filename, slug),
    yaml: d.yaml,
    languages: Array.from(
      new Set((d.languages.length > 0 ? d.languages : ["Universal"]).map((s) => s.trim()))
    ),
    detectPackages: Array.from(
      new Set(d.detectPackages.map((s) => s.trim().toLowerCase()).filter(Boolean))
    ),
    detectFiles: Array.from(
      new Set(d.detectFiles.map((s) => s.trim()).filter(Boolean))
    ),
    universal: Boolean(d.universal),
    requiredSecrets: Array.from(
      new Set(
        d.requiredSecrets
          .map((s) => s.trim().toUpperCase().replace(/[^A-Z0-9_]+/g, "_"))
          .filter(Boolean)
      )
    ),
    accent: d.accent,
    status,
    builtin: false,
    upvoterIds: [sseSession.user.sub],
    installCount: 0,
    createdBy: {
      sub: sseSession.user.sub,
      name: sseSession.user.name,
      username: sseSession.user.username,
      isAdmin,
    },
    createdAt: now,
    updatedAt: now,
  };

  const inserted = await col.insertOne(doc);
  return NextResponse.json(
    {
      ok: true,
      slug,
      status,
      action: serializeActionDoc({ _id: inserted.insertedId, ...doc }, sseSession.user.sub),
    },
    { status: 201, headers: NO_CACHE }
  );
}
