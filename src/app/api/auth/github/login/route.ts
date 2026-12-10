// @route-desc: Start GitHub App User-to-Server authorization for logged-in users.
import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  getGitHubAppClientId,
  isGitHubAppConfigured,
} from "@/lib/github-app";
import {
  GH_OAUTH_STATE_COOKIE,
  encryptCookie,
  getAppBaseUrl,
  getCookieOptions,
  getSseSession,
  isSseOAuthConfigured,
  sanitizeNextPath,
} from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const nextPath = sanitizeNextPath(searchParams.get("next"), "/");
  const appBase = getAppBaseUrl();

  if (isSseOAuthConfigured()) {
    const sse = await getSseSession();
    if (!sse) {
      return NextResponse.redirect(
        new URL(`/sign-in?next=${encodeURIComponent(nextPath)}`, appBase)
      );
    }
  }

  if (!isGitHubAppConfigured()) {
    return NextResponse.redirect(
      new URL(
        `${nextPath}${nextPath.includes("?") ? "&" : "?"}error=${encodeURIComponent(
          "GitHub App credentials (GITHUB_APP_CLIENT_ID & GITHUB_APP_CLIENT_SECRET) are not configured in Vercel yet."
        )}`,
        appBase
      )
    );
  }

  const state = crypto.randomBytes(24).toString("base64url");
  const clientId = getGitHubAppClientId();
  const redirectUri = `${appBase}/api/auth/github/callback`;

  // GitHub Apps enforce fine-grained installation permissions (no legacy `scope=repo` needed)
  const authUrl = new URL("https://github.com/login/oauth/authorize");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("state", state);

  const res = NextResponse.redirect(authUrl.toString());
  res.cookies.set(
    GH_OAUTH_STATE_COOKIE,
    encryptCookie({ state, nextPath, createdAt: Date.now() }),
    getCookieOptions(600)
  );
  return res;
}
