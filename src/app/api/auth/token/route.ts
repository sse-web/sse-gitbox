// @route-desc: Verify a GitHub Personal Access Token and bind it to the logged-in session.
import { NextResponse } from "next/server";
import { z } from "zod";
import { ghFetch, readGitHubError } from "@/lib/github-api";
import {
  GH_SESSION_COOKIE,
  encryptCookie,
  getCookieOptions,
  getSseSession,
  isSseOAuthConfigured,
  type StoredGitHubSession,
} from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const tokenSchema = z.object({
  token: z
    .string()
    .trim()
    .min(10, "Please enter a valid GitHub Personal Access Token.")
    .max(300),
});

export async function POST(req: Request) {
  if (isSseOAuthConfigured()) {
    const sse = await getSseSession();
    if (!sse) {
      return NextResponse.json(
        { error: "Please sign in with SSE Accounts before connecting GitHub." },
        { status: 401 }
      );
    }
  }

  const body = await req.json().catch(() => null);
  const parsed = tokenSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid token." },
      { status: 400 }
    );
  }

  const token = parsed.data.token;
  const userRes = await ghFetch("/user", { token });
  if (!userRes.ok) {
    const errMsg = await readGitHubError(userRes);
    return NextResponse.json(
      { error: `GitHub rejected this token: ${errMsg}` },
      { status: 401 }
    );
  }

  const ghUser = (await userRes.json()) as {
    id: number;
    login: string;
    name?: string | null;
    avatar_url?: string | null;
    html_url?: string;
  };

  const session: StoredGitHubSession = {
    token,
    user: {
      id: ghUser.id,
      login: ghUser.login,
      name: ghUser.name || ghUser.login,
      avatarUrl: ghUser.avatar_url || null,
      htmlUrl: ghUser.html_url || `https://github.com/${ghUser.login}`,
      authMethod: "pat",
    },
    createdAt: Date.now(),
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 30,
  };

  const res = NextResponse.json(
    { ok: true, user: session.user },
    { headers: { "Cache-Control": "no-store" } }
  );
  res.cookies.set(
    GH_SESSION_COOKIE,
    encryptCookie(session),
    getCookieOptions(60 * 60 * 24 * 30)
  );
  return res;
}
