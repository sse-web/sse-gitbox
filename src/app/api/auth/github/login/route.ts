// @route-desc: Start GitHub OAuth connection for logged-in users.
import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  GH_OAUTH_STATE_COOKIE,
  encryptCookie,
  getAppBaseUrl,
  getCookieOptions,
  getSseSession,
  isGitHubOAuthConfigured,
  isSseOAuthConfigured,
} from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const appBase = getAppBaseUrl();

  if (isSseOAuthConfigured()) {
    const sse = await getSseSession();
    if (!sse) {
      return NextResponse.redirect(
        new URL("/sign-in?next=/", appBase)
      );
    }
  }

  if (!isGitHubOAuthConfigured()) {
    return NextResponse.redirect(
      new URL(
        "/?error=" +
          encodeURIComponent(
            "GitHub OAuth is not configured on this server. Connect using a GitHub Personal Access Token instead."
          ),
        appBase
      )
    );
  }

  const state = crypto.randomBytes(24).toString("base64url");
  const clientId = (process.env.GITHUB_CLIENT_ID || "").trim();
  const redirectUri = `${appBase}/api/auth/github/callback`;

  const authUrl = new URL("https://github.com/login/oauth/authorize");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("scope", "repo read:user read:org");
  authUrl.searchParams.set("state", state);

  const res = NextResponse.redirect(authUrl.toString());
  res.cookies.set(
    GH_OAUTH_STATE_COOKIE,
    encryptCookie({ state, createdAt: Date.now() }),
    getCookieOptions(600)
  );
  return res;
}
