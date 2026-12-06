// @route-desc: Sign out of SSE GitBox or disconnect only the linked GitHub token.
import { NextResponse } from "next/server";
import {
  ACCESS_POLICY_COOKIE,
  GH_SESSION_COOKIE,
  SSE_SESSION_COOKIE,
} from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    target?: "all" | "github";
  };
  const target = body?.target === "github" ? "github" : "all";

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
  res.cookies.set(ACCESS_POLICY_COOKIE, "", clearOpts);
  if (target === "all") {
    res.cookies.set(SSE_SESSION_COOKIE, "", clearOpts);
  }
  return res;
}
