// @route-desc: Complete SSE Accounts OAuth 2.1 PKCE callback and auto-restore saved GitHub App link from MongoDB.
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  GH_SESSION_COOKIE,
  SSE_OAUTH_STATE_COOKIE,
  SSE_SESSION_COOKIE,
  SSE_SSO_CHECKED_COOKIE,
  decryptCookie,
  encryptCookie,
  getAccountsBaseUrl,
  getAppBaseUrl,
  getCookieOptions,
  getSseClientId,
  getSseClientSecret,
  restoreGitHubSessionFromDb,
  sanitizeNextPath,
  type StoredSseSession,
} from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface SseStatePayload {
  state: string;
  verifier: string;
  nextPath: string;
  redirectUri?: string;
  silent?: boolean;
}

export async function GET(req: Request) {
  const appBase = getAppBaseUrl();
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const oauthError = searchParams.get("error");

  const jar = await cookies();
  const rawState = jar.get(SSE_OAUTH_STATE_COOKIE)?.value;
  const saved = rawState ? decryptCookie<SseStatePayload>(rawState) : null;
  const target = sanitizeNextPath(saved?.nextPath, "/");

  const silentReturn = () => {
    const res = NextResponse.redirect(new URL(target, appBase));
    res.cookies.delete(SSE_OAUTH_STATE_COOKIE);
    res.cookies.set(SSE_SSO_CHECKED_COOKIE, "1", getCookieOptions(600));
    return res;
  };

  const fail = (msg: string) => {
    if (saved?.silent) {
      return silentReturn();
    }
    const res = NextResponse.redirect(
      new URL(`/sign-in?error=${encodeURIComponent(msg)}`, appBase)
    );
    res.cookies.delete(SSE_OAUTH_STATE_COOKIE);
    return res;
  };

  if (oauthError) {
    if (saved?.silent) {
      return silentReturn();
    }
    return fail(
      searchParams.get("error_description") ||
        `SSE Accounts sign-in cancelled (${oauthError}).`
    );
  }
  if (!code || !state) {
    return fail("Missing authorization code or state from SSE Accounts.");
  }

  if (!saved || saved.state !== state) {
    return fail("Sign-in session expired. Please try again.");
  }

  const clientId = getSseClientId();
  const clientSecret = getSseClientSecret();
  const redirectUri = saved.redirectUri || `${appBase}/api/auth/callback/sse`;
  const accountsBase = getAccountsBaseUrl();

  const tokenBody = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: clientId,
    code_verifier: saved.verifier,
  });

  const tokenHeaders: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Accept: "application/json",
  };
  if (clientSecret) {
    tokenHeaders.Authorization = `Basic ${Buffer.from(
      `${clientId}:${clientSecret}`
    ).toString("base64")}`;
  }

  const tokenRes = await fetch(`${accountsBase}/api/auth/oauth2/token`, {
    method: "POST",
    headers: tokenHeaders,
    body: tokenBody.toString(),
    cache: "no-store",
  });
  if (!tokenRes.ok) {
    return fail("Could not exchange SSE Accounts authorization code.");
  }

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
  };
  if (!tokenData.access_token) {
    return fail("SSE Accounts did not return an access token.");
  }

  const userRes = await fetch(`${accountsBase}/api/auth/oauth2/userinfo`, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });
  if (!userRes.ok) {
    return fail("Could not load your SSE Accounts profile.");
  }

  const claims = (await userRes.json()) as Record<string, unknown>;
  const sub = String(claims.sub || "").trim();
  if (!sub) return fail("Invalid SSE Accounts user payload.");

  const email =
    typeof claims.email === "string" && claims.email.trim()
      ? claims.email.trim()
      : `${sub}@sse-world.local`;
  const picture =
    typeof claims.picture === "string"
      ? claims.picture
      : typeof claims.image === "string"
        ? claims.image
        : null;

  const session: StoredSseSession = {
    user: {
      sub,
      name: String(
        claims.name || claims.preferred_username || claims.username || email
      ),
      username: typeof claims.username === "string" ? claims.username : null,
      email,
      image: picture,
      discordId:
        typeof claims.discord_id === "string" ? claims.discord_id : null,
      sseRole: typeof claims.sse_role === "string" ? claims.sse_role : "member",
    },
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token || null,
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 30,
  };

  // Auto-restore this user's previously connected GitHub App installation from MongoDB
  const restoredGitHub = await restoreGitHubSessionFromDb(sub, email);

  const res = NextResponse.redirect(new URL(target, appBase));
  res.cookies.delete(SSE_OAUTH_STATE_COOKIE);
  res.cookies.delete(SSE_SSO_CHECKED_COOKIE);
  res.cookies.set(
    SSE_SESSION_COOKIE,
    encryptCookie(session),
    getCookieOptions(60 * 60 * 24 * 30)
  );
  if (restoredGitHub) {
    res.cookies.set(
      GH_SESSION_COOKIE,
      encryptCookie(restoredGitHub),
      getCookieOptions(60 * 60 * 24 * 30)
    );
  }
  return res;
}
