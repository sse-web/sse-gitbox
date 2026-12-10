// @route-desc: Complete GitHub App authorization or setup redirect and save installation link in MongoDB.
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { ghFetch } from "@/lib/github-api";
import {
  fetchUserAppInstallations,
  getGitHubAppClientId,
  getGitHubAppClientSecret,
} from "@/lib/github-app";
import { recordInstallationIdInDb } from "@/lib/github-installation-store";
import {
  GH_OAUTH_STATE_COOKIE,
  GH_SESSION_COOKIE,
  decryptCookie,
  encryptCookie,
  getAppBaseUrl,
  getCookieOptions,
  getSseSession,
  persistGitHubConnectionForUser,
  sanitizeNextPath,
  type StoredGitHubSession,
} from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface GhStatePayload {
  state: string;
  nextPath?: string;
}

export async function GET(req: Request) {
  const appBase = getAppBaseUrl();
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const oauthError = searchParams.get("error");
  const setupAction = searchParams.get("setup_action");
  const installationIdParam = searchParams.get("installation_id");
  const parsedInstallationId = installationIdParam
    ? Number(installationIdParam)
    : null;

  const jar = await cookies();
  const rawState = jar.get(GH_OAUTH_STATE_COOKIE)?.value;
  const saved = rawState ? decryptCookie<GhStatePayload>(rawState) : null;
  const target = sanitizeNextPath(saved?.nextPath, "/");
  const sseSession = await getSseSession();

  const fail = (msg: string) => {
    const sep = target.includes("?") ? "&" : "?";
    const res = NextResponse.redirect(
      new URL(`${target}${sep}error=${encodeURIComponent(msg)}`, appBase)
    );
    res.cookies.delete(GH_OAUTH_STATE_COOKIE);
    return res;
  };

  if (oauthError) {
    return fail(`GitHub App authorization cancelled (${oauthError}).`);
  }

  // Case 1: Setup URL redirect after user installed/updated the GitHub App on GitHub without OAuth code
  if (!code && (setupAction || installationIdParam)) {
    if (sseSession?.user?.sub && parsedInstallationId) {
      await recordInstallationIdInDb(sseSession.user.sub, parsedInstallationId);
    }
    const sep = target.includes("?") ? "&" : "?";
    const res = NextResponse.redirect(
      new URL(`${target}${sep}github_app_updated=1`, appBase)
    );
    res.cookies.delete(GH_OAUTH_STATE_COOKIE);
    return res;
  }

  if (!code) {
    return fail("Missing GitHub App authorization code.");
  }

  if (saved?.state && state && saved.state !== state) {
    return fail("GitHub App authorization session expired. Please try again.");
  }
  if (!setupAction && (!saved || saved.state !== state)) {
    return fail("GitHub App authorization session expired. Please try again.");
  }

  const clientId = getGitHubAppClientId();
  const clientSecret = getGitHubAppClientSecret();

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

  if (!tokenRes.ok) {
    return fail("Could not exchange GitHub App authorization code.");
  }

  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error_description?: string;
  };
  if (!tokenJson.access_token) {
    return fail(
      tokenJson.error_description ||
        "GitHub App did not return a user access token."
    );
  }

  const [userRes, installations] = await Promise.all([
    ghFetch("/user", { token: tokenJson.access_token }),
    fetchUserAppInstallations(tokenJson.access_token).catch(() => []),
  ]);

  if (!userRes.ok) {
    return fail("Could not load your GitHub profile.");
  }

  const ghUser = (await userRes.json()) as {
    id: number;
    login: string;
    name?: string | null;
    avatar_url?: string | null;
    html_url?: string;
  };

  const session: StoredGitHubSession = {
    token: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token || null,
    tokenExpiresAt: tokenJson.expires_in
      ? Date.now() + Number(tokenJson.expires_in) * 1000
      : null,
    user: {
      id: ghUser.id,
      login: ghUser.login,
      name: ghUser.name || ghUser.login,
      avatarUrl: ghUser.avatar_url || null,
      htmlUrl: ghUser.html_url || `https://github.com/${ghUser.login}`,
    },
    createdAt: Date.now(),
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 30,
  };

  // Persist encrypted GitHub App connection & installations in MongoDB for this SSE user
  if (sseSession?.user?.sub) {
    await persistGitHubConnectionForUser({
      sseUserId: sseSession.user.sub,
      sseEmail: sseSession.user.email,
      session,
      installationId: parsedInstallationId,
      installations,
    });
  }

  const sep = target.includes("?") ? "&" : "?";
  const dest =
    setupAction || installationIdParam
      ? `${target}${sep}github_app_updated=1`
      : target;

  const res = NextResponse.redirect(new URL(dest, appBase));
  res.cookies.delete(GH_OAUTH_STATE_COOKIE);
  res.cookies.set(
    GH_SESSION_COOKIE,
    encryptCookie(session),
    getCookieOptions(60 * 60 * 24 * 30)
  );
  return res;
}
