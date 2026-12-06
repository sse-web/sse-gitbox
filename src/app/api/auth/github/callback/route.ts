// @route-desc: Complete GitHub OAuth callback and open Repo Access Selector.
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { ghFetch } from "@/lib/github-api";
import {
  GH_OAUTH_STATE_COOKIE,
  GH_SESSION_COOKIE,
  decryptCookie,
  encryptCookie,
  getAppBaseUrl,
  getCookieOptions,
  type StoredGitHubSession,
} from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const appBase = getAppBaseUrl();
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const oauthError = searchParams.get("error");

  const fail = (msg: string) => {
    const res = NextResponse.redirect(
      new URL(`/?error=${encodeURIComponent(msg)}`, appBase)
    );
    res.cookies.delete(GH_OAUTH_STATE_COOKIE);
    return res;
  };

  if (oauthError) return fail(`GitHub connection cancelled (${oauthError}).`);
  if (!code || !state) return fail("Missing GitHub authorization code.");

  const jar = await cookies();
  const rawState = jar.get(GH_OAUTH_STATE_COOKIE)?.value;
  const saved = rawState ? decryptCookie<{ state: string }>(rawState) : null;
  if (!saved || saved.state !== state) {
    return fail("GitHub OAuth session expired. Please try again.");
  }

  const clientId = (process.env.GITHUB_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GITHUB_CLIENT_SECRET || "").trim();

  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: `${appBase}/api/auth/github/callback`,
    }),
    cache: "no-store",
  });

  if (!tokenRes.ok) return fail("Could not exchange GitHub OAuth code.");
  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    error_description?: string;
  };
  if (!tokenJson.access_token) {
    return fail(tokenJson.error_description || "GitHub did not return an access token.");
  }

  const userRes = await ghFetch("/user", { token: tokenJson.access_token });
  if (!userRes.ok) return fail("Could not fetch GitHub profile.");
  const ghUser = (await userRes.json()) as {
    id: number;
    login: string;
    name?: string | null;
    avatar_url?: string | null;
    html_url?: string;
  };

  const session: StoredGitHubSession = {
    token: tokenJson.access_token,
    user: {
      id: ghUser.id,
      login: ghUser.login,
      name: ghUser.name || ghUser.login,
      avatarUrl: ghUser.avatar_url || null,
      htmlUrl: ghUser.html_url || `https://github.com/${ghUser.login}`,
      authMethod: "oauth",
    },
    createdAt: Date.now(),
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 30,
  };

  const res = NextResponse.redirect(new URL("/?setup_access=1", appBase));
  res.cookies.delete(GH_OAUTH_STATE_COOKIE);
  res.cookies.set(
    GH_SESSION_COOKIE,
    encryptCookie(session),
    getCookieOptions(60 * 60 * 24 * 30)
  );
  return res;
}
