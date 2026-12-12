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
  resolveIsAdminUser,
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

interface TokenExchangeAttempt {
  ok: boolean;
  status: number;
  data: {
    access_token?: string;
    refresh_token?: string;
    error?: string;
    error_description?: string;
    message?: string;
  } | null;
  rawText: string;
}

async function exchangeToken(params: {
  tokenUrl: string;
  code: string;
  redirectUri: string;
  verifier: string;
  clientId: string;
  clientSecret: string;
  authMethod: "basic" | "post" | "none";
}): Promise<TokenExchangeAttempt> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code: params.code,
    redirect_uri: params.redirectUri,
    code_verifier: params.verifier,
  });

  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Accept: "application/json",
  };

  if (params.authMethod === "basic") {
    // RFC 6749 §2.3.1: percent-encode client_id & client_secret in HTTP Basic,
    // and omit client_id/client_secret from the form body so strict OAuth 2.1 providers accept it.
    const encodedId = encodeURIComponent(params.clientId);
    const encodedSecret = encodeURIComponent(params.clientSecret);
    headers.Authorization = `Basic ${Buffer.from(
      `${encodedId}:${encodedSecret}`,
      "utf8"
    ).toString("base64")}`;
  } else if (params.authMethod === "post") {
    body.set("client_id", params.clientId);
    body.set("client_secret", params.clientSecret);
  } else {
    body.set("client_id", params.clientId);
  }

  const res = await fetch(params.tokenUrl, {
    method: "POST",
    headers,
    body: body.toString(),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });

  const rawText = await res.text();
  let data: TokenExchangeAttempt["data"] = null;
  try {
    data = rawText ? (JSON.parse(rawText) as TokenExchangeAttempt["data"]) : null;
  } catch {
    data = null;
  }

  return { ok: res.ok, status: res.status, data, rawText };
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
    res.headers.set("Cache-Control", "private, no-store");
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
    res.headers.set("Cache-Control", "private, no-store");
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
  if (!clientId) {
    return fail("SSE_CLIENT_ID is not configured in Vercel Environment Variables.");
  }

  const redirectUri = saved.redirectUri || `${appBase}/api/auth/callback/sse`;
  const accountsBase = getAccountsBaseUrl();
  const tokenUrl = `${accountsBase}/api/auth/oauth2/token`;

  let attempt: TokenExchangeAttempt;
  try {
    // Confidential clients default to RFC 6749 client_secret_basic (no client_id in body);
    // public PKCE clients use token_endpoint_auth_method: "none" (client_id in body, no secret).
    attempt = await exchangeToken({
      tokenUrl,
      code,
      redirectUri,
      verifier: saved.verifier,
      clientId,
      clientSecret,
      authMethod: clientSecret ? "basic" : "none",
    });

    // If the OAuth client was registered as client_secret_post instead of client_secret_basic,
    // Better Auth rejects client authentication before consuming the authorization code,
    // so retrying once with client_secret_post safely succeeds.
    if (
      !attempt.ok &&
      clientSecret &&
      (attempt.status === 400 || attempt.status === 401) &&
      attempt.data?.error === "invalid_client"
    ) {
      const postAttempt = await exchangeToken({
        tokenUrl,
        code,
        redirectUri,
        verifier: saved.verifier,
        clientId,
        clientSecret,
        authMethod: "post",
      });
      if (postAttempt.ok) {
        attempt = postAttempt;
      }
    }
  } catch (err) {
    console.error("[sse-oauth] token exchange request failed:", {
      accountsBase,
      redirectUri,
      error: err instanceof Error ? err.message : String(err),
    });
    return fail(
      "Could not reach SSE Accounts to complete sign-in. Please try again."
    );
  }

  if (!attempt.ok) {
    const errCode = attempt.data?.error || `HTTP_${attempt.status}`;
    const errDesc =
      attempt.data?.error_description || attempt.data?.message || "";
    console.error("[sse-oauth] token exchange rejected:", {
      status: attempt.status,
      error: errCode,
      error_description: errDesc,
      accountsBase,
      redirectUri,
      bodyPreview: attempt.rawText.slice(0, 300),
    });
    const detail = errDesc ? `${errCode}: ${errDesc}` : errCode;
    return fail(
      `Could not exchange SSE Accounts authorization code (${detail}).`
    );
  }

  const tokenData = attempt.data;
  if (!tokenData?.access_token) {
    return fail("SSE Accounts did not return an access token.");
  }

  let userRes: Response;
  try {
    userRes = await fetch(`${accountsBase}/api/auth/oauth2/userinfo`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    console.error("[sse-oauth] userinfo request failed:", err);
    return fail("Could not reach SSE Accounts to load your profile.");
  }

  if (!userRes.ok) {
    console.error("[sse-oauth] userinfo rejected:", {
      status: userRes.status,
      accountsBase,
    });
    return fail(`Could not load your SSE Accounts profile (HTTP ${userRes.status}).`);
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

  const sseRole =
    typeof claims.sse_role === "string" ? claims.sse_role : "member";
  const sseRoles = Array.isArray(claims.sse_roles)
    ? claims.sse_roles.map(String)
    : [sseRole];
  const ssePermissions = Array.isArray(claims.sse_permissions)
    ? claims.sse_permissions.map(String)
    : [];
  const usernameVal =
    typeof claims.username === "string" ? claims.username : null;

  const userSummary = {
    sub,
    name: String(
      claims.name || claims.preferred_username || claims.username || email
    ),
    username: usernameVal,
    email,
    image: picture,
    discordId:
      typeof claims.discord_id === "string" ? claims.discord_id : null,
    sseRole,
    sseRoles,
    ssePermissions,
  };

  const session: StoredSseSession = {
    user: {
      ...userSummary,
      isAdmin: resolveIsAdminUser(userSummary),
    },
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token || null,
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 30,
  };

  // Auto-restore this user's previously connected GitHub App installation from MongoDB
  const restoredGitHub = await restoreGitHubSessionFromDb(sub, email);

  const res = NextResponse.redirect(new URL(target, appBase));
  res.headers.set("Cache-Control", "private, no-store");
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
