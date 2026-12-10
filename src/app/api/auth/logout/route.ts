// @route-desc: Sign out of SSE GitBox (preserves MongoDB GitHub link) or explicitly disconnect GitHub App.
import { NextResponse } from "next/server";
import {
  GH_SESSION_COOKIE,
  SSE_SESSION_COOKIE,
  SSE_SSO_CHECKED_COOKIE,
  getCookieOptions,
  getSseSession,
  removePersistedGitHubConnection,
} from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    target?: "all" | "github";
  };
  const target = body?.target === "github" ? "github" : "all";

  // Only remove the saved MongoDB GitHub App link when the user explicitly clicks "Disconnect GitHub App"
  if (target === "github") {
    const sseSession = await getSseSession();
    if (sseSession?.user?.sub) {
      await removePersistedGitHubConnection(sseSession.user.sub);
    }
  }

  const clearOpts = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  };

  const res = NextResponse.json(
    { ok: true },
    { headers: { "Cache-Control": "no-store" } }
  );
  res.cookies.set(GH_SESSION_COOKIE, "", clearOpts);
  if (target === "all") {
    res.cookies.set(SSE_SESSION_COOKIE, "", clearOpts);
    // Prevent silent auto-SSO from logging the user right back in after manual sign-out
    res.cookies.set(SSE_SSO_CHECKED_COOKIE, "logout", getCookieOptions(60 * 60 * 24));
  }
  return res;
}
