// @route-desc: Start SSE Accounts OAuth 2.1 PKCE sign-in flow.
import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  SSE_OAUTH_STATE_COOKIE,
  createPkcePair,
  encryptCookie,
  getAccountsBaseUrl,
  getAppBaseUrl,
  getCookieOptions,
  getSseClientId,
  sanitizeNextPath,
} from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const nextPath = sanitizeNextPath(searchParams.get("next"), "/");
  const appBase = getAppBaseUrl();
  const clientId = getSseClientId();

  if (!clientId) {
    return NextResponse.redirect(
      new URL(
        `/sign-in?error=${encodeURIComponent(
          "SSE_CLIENT_ID is not configured yet in Vercel Environment Variables."
        )}`,
        appBase
      )
    );
  }

  const state = crypto.randomBytes(24).toString("base64url");
  const { verifier, challenge } = createPkcePair();
  const redirectUri = `${appBase}/api/auth/callback/sse`;

  const authUrl = new URL(`${getAccountsBaseUrl()}/api/auth/oauth2/authorize`);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", clientId);
  authUrl.searchParams.set("redirect_uri", redirectUri);
  authUrl.searchParams.set("scope", "openid profile email offline_access sse:roles");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", challenge);
  authUrl.searchParams.set("code_challenge_method", "S256");

  const res = NextResponse.redirect(authUrl.toString());
  res.cookies.set(
    SSE_OAUTH_STATE_COOKIE,
    encryptCookie({
      state,
      verifier,
      nextPath,
      redirectUri,
      createdAt: Date.now(),
    }),
    getCookieOptions(600)
  );
  return res;
}
