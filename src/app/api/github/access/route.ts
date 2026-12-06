// @route-desc: Read and update the logged-in user's Vercel-style allowed GitHub organisations and repositories.
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ACCESS_POLICY_COOKIE,
  encryptCookie,
  getCookieOptions,
  getRepoAccessPolicy,
  isUserLoggedIn,
} from "@/lib/github-session";
import type { RepoAccessPolicy } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const saveAccessSchema = z.object({
  mode: z.enum(["none", "selected", "all"]),
  allowedOrgs: z.array(z.string().trim().min(1).max(100)).max(100).default([]),
  allowedRepos: z
    .array(
      z
        .string()
        .trim()
        .regex(/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/, "Invalid owner/repo format.")
    )
    .max(300)
    .default([]),
});

export async function GET() {
  const { loggedIn } = await isUserLoggedIn();
  if (!loggedIn) {
    return NextResponse.json({ error: "Login required." }, { status: 401 });
  }
  const policy = await getRepoAccessPolicy();
  return NextResponse.json(
    { policy },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: Request) {
  const { loggedIn } = await isUserLoggedIn();
  if (!loggedIn) {
    return NextResponse.json({ error: "Login required." }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = saveAccessSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid access settings." },
      { status: 400 }
    );
  }

  const allowedOrgs = Array.from(
    new Set(parsed.data.allowedOrgs.map((o) => o.toLowerCase()))
  );
  const allowedRepos = Array.from(
    new Set(parsed.data.allowedRepos.map((r) => r.toLowerCase()))
  );

  const effectiveMode =
    parsed.data.mode === "selected" &&
    allowedOrgs.length === 0 &&
    allowedRepos.length === 0
      ? "none"
      : parsed.data.mode;

  const policy: RepoAccessPolicy = {
    mode: effectiveMode,
    allowedOrgs: effectiveMode === "selected" ? allowedOrgs : [],
    allowedRepos: effectiveMode === "selected" ? allowedRepos : [],
    updatedAt: new Date().toISOString(),
  };

  const res = NextResponse.json(
    { ok: true, policy },
    { headers: { "Cache-Control": "no-store" } }
  );
  res.cookies.set(
    ACCESS_POLICY_COOKIE,
    encryptCookie(policy),
    getCookieOptions(60 * 60 * 24 * 30)
  );
  return res;
}
