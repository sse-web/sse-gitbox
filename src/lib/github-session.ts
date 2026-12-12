import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  checkRepoAppInstallation,
  getGitHubAppClientId,
  getGitHubAppClientSecret,
  getGitHubAppInstallUrl,
} from "./github-app";
import {
  deleteGitHubInstallationRecord,
  loadGitHubInstallationRecord,
  saveGitHubInstallationRecord,
} from "./github-installation-store";
import type {
  GitHubInstallationSummary,
  GitHubUserSummary,
  SseUserSummary,
} from "./types";

export const SSE_SESSION_COOKIE = "sse_gitbox_sse_session";
export const SSE_OAUTH_STATE_COOKIE = "sse_gitbox_sse_state";
export const SSE_SSO_CHECKED_COOKIE = "sse_gitbox_sso_checked";
export const GH_SESSION_COOKIE = "sse_gitbox_gh_session";
export const GH_OAUTH_STATE_COOKIE = "sse_gitbox_gh_state";

export const CLEAN_MARKER_PATH = ".gitbox-clean";

export interface StoredSseSession {
  user: SseUserSummary;
  accessToken: string;
  refreshToken?: string | null;
  expiresAt: number;
}

export interface StoredGitHubSession {
  token: string;
  refreshToken?: string | null;
  tokenExpiresAt?: number | null;
  user: GitHubUserSummary;
  createdAt: number;
  expiresAt: number;
}

function normalizeUrl(raw?: string | null): string {
  const cleaned = (raw || "").trim().replace(/\/+$/, "");
  if (!cleaned) return "";
  return /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
}

export function sanitizeNextPath(
  raw: string | null | undefined,
  fallback = "/"
): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//")) return fallback;
  if (raw.includes("\\") || /[\u0000-\u001f]/.test(raw)) return fallback;
  return raw;
}

export function getAppBaseUrl(): string {
  return (
    normalizeUrl(process.env.NEXT_PUBLIC_APP_URL) ||
    normalizeUrl(process.env.VERCEL_PROJECT_PRODUCTION_URL) ||
    normalizeUrl(process.env.VERCEL_URL) ||
    "http://localhost:3000"
  );
}

export function getAccountsBaseUrl(): string {
  return (
    normalizeUrl(process.env.SSE_ISSUER_URL) ||
    normalizeUrl(process.env.SSE_ACCOUNTS_URL) ||
    normalizeUrl(process.env.NEXT_PUBLIC_SSE_ACCOUNTS_URL) ||
    "https://sse-account.vercel.app"
  );
}

export function getSseClientId(): string {
  return (
    process.env.SSE_CLIENT_ID ||
    process.env.SSE_OAUTH_CLIENT_ID ||
    ""
  ).trim();
}

export function getSseClientSecret(): string {
  return (
    process.env.SSE_CLIENT_SECRET ||
    process.env.SSE_OAUTH_CLIENT_SECRET ||
    ""
  ).trim();
}

export function isSseOAuthConfigured(): boolean {
  return Boolean(getSseClientId());
}

export function isAutoSsoEnabled(): boolean {
  if (!isSseOAuthConfigured()) return false;
  return (
    (process.env.NEXT_PUBLIC_AUTO_SSO || "false").trim().toLowerCase() === "true"
  );
}

function getEncryptionKey(): Buffer {
  const raw =
    (process.env.SESSION_SECRET || "").trim() ||
    getSseClientSecret() ||
    getGitHubAppClientSecret() ||
    "sse-gitbox-dev-fallback-secret-change-in-production";
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

export function encryptCookie(data: unknown): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(data), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function decryptCookie<T>(raw: string): T | null {
  try {
    const buf = Buffer.from(raw, "base64url");
    if (buf.length < 29) return null;
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const data = buf.subarray(28);
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      getEncryptionKey(),
      iv
    );
    decipher.setAuthTag(tag);
    const out = Buffer.concat([decipher.update(data), decipher.final()]);
    return JSON.parse(out.toString("utf8")) as T;
  } catch {
    return null;
  }
}

const sessionCryptoCodec = {
  encrypt: encryptCookie,
  decrypt: decryptCookie,
};

export function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto
    .createHash("sha256")
    .update(verifier, "utf8")
    .digest("base64url");
  return { verifier, challenge };
}

export function getCookieOptions(maxAgeSeconds: number) {
  const isHttps =
    getAppBaseUrl().startsWith("https://") ||
    process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isHttps,
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export function resolveIsAdminUser(
  user?: Partial<SseUserSummary> | null
): boolean {
  if (!user) return false;
  const role = String(user.sseRole || "").trim().toLowerCase();
  const roles = Array.isArray(user.sseRoles)
    ? user.sseRoles.map((r) => String(r).trim().toLowerCase())
    : [];
  const perms = Array.isArray(user.ssePermissions)
    ? user.ssePermissions.map((p) => String(p).trim().toLowerCase())
    : [];

  if (
    role === "admin" ||
    role === "head" ||
    role === "owner" ||
    roles.includes("admin") ||
    roles.includes("head") ||
    roles.includes("owner") ||
    perms.includes("*") ||
    perms.includes("accounts:admin")
  ) {
    return true;
  }

  const adminEmails = new Set(
    (process.env.ADMIN_EMAILS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
  if (user.email && adminEmails.has(user.email.trim().toLowerCase())) {
    return true;
  }

  const adminUsernames = new Set(
    (process.env.ADMIN_USERNAMES || "")
      .split(",")
      .map((s) => s.trim().toLowerCase().replace(/^@+/, ""))
      .filter(Boolean)
  );
  if (user.username && adminUsernames.has(user.username.trim().toLowerCase())) {
    return true;
  }

  return false;
}

export async function getSseSession(): Promise<StoredSseSession | null> {
  const jar = await cookies();
  const raw = jar.get(SSE_SESSION_COOKIE)?.value;
  if (!raw) return null;
  const parsed = decryptCookie<StoredSseSession>(raw);
  if (!parsed?.user?.sub) return null;
  if (parsed.expiresAt && Date.now() >= parsed.expiresAt) return null;
  parsed.user.isAdmin = resolveIsAdminUser(parsed.user);
  return parsed;
}

export async function hasRecentSsoCheck(): Promise<boolean> {
  const jar = await cookies();
  return Boolean(jar.get(SSE_SSO_CHECKED_COOKIE)?.value);
}

/**
 * Refreshes an expiring GitHub App user-to-server token automatically when a
 * refresh_token is present (GitHub App user tokens expire after 8 hours by default).
 */
async function refreshGitHubUserToken(
  session: StoredGitHubSession
): Promise<StoredGitHubSession | null> {
  if (!session.refreshToken) return null;
  const clientId = getGitHubAppClientId();
  const clientSecret = getGitHubAppClientSecret();
  if (!clientId || !clientSecret) return null;

  try {
    const res = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "refresh_token",
        refresh_token: session.refreshToken,
      }),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!data.access_token) return null;

    return {
      ...session,
      token: data.access_token,
      refreshToken: data.refresh_token || session.refreshToken,
      tokenExpiresAt: data.expires_in
        ? Date.now() + Number(data.expires_in) * 1000
        : null,
      expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 30,
    };
  } catch {
    return null;
  }
}

export async function persistGitHubConnectionForUser(params: {
  sseUserId: string;
  sseEmail?: string | null;
  session: StoredGitHubSession;
  installationId?: number | null;
  installations?: GitHubInstallationSummary[];
}): Promise<void> {
  await saveGitHubInstallationRecord(
    {
      sseUserId: params.sseUserId,
      sseEmail: params.sseEmail,
      token: params.session.token,
      refreshToken: params.session.refreshToken ?? null,
      tokenExpiresAt: params.session.tokenExpiresAt ?? null,
      user: params.session.user,
      installationId: params.installationId ?? null,
      installations: params.installations,
    },
    sessionCryptoCodec
  );
}

export async function removePersistedGitHubConnection(
  sseUserId: string
): Promise<void> {
  await deleteGitHubInstallationRecord(sseUserId);
}

/**
 * Restores a user's saved GitHub App connection from MongoDB (refreshing its
 * token if expired) so logging in on any device skips reconnecting GitHub.
 */
export async function restoreGitHubSessionFromDb(
  sseUserId: string,
  sseEmail?: string | null
): Promise<StoredGitHubSession | null> {
  const saved = await loadGitHubInstallationRecord(sseUserId, sessionCryptoCodec);
  if (!saved) return null;

  let session: StoredGitHubSession = {
    token: saved.token,
    refreshToken: saved.refreshToken,
    tokenExpiresAt: saved.tokenExpiresAt,
    user: saved.user,
    createdAt: saved.updatedAt,
    expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 30,
  };

  if (
    session.tokenExpiresAt &&
    Date.now() >= session.tokenExpiresAt - 120_000
  ) {
    const refreshed = await refreshGitHubUserToken(session);
    if (!refreshed) {
      if (Date.now() >= session.tokenExpiresAt) return null;
      return session;
    }
    session = refreshed;
    await persistGitHubConnectionForUser({
      sseUserId,
      sseEmail,
      session,
    });
  }

  return session;
}

export async function getValidGitHubSession(
  sseSessionOverride?: StoredSseSession | null
): Promise<StoredGitHubSession | null> {
  const jar = await cookies();
  const raw = jar.get(GH_SESSION_COOKIE)?.value;
  const sseSession =
    sseSessionOverride !== undefined ? sseSessionOverride : await getSseSession();

  let session = raw ? decryptCookie<StoredGitHubSession>(raw) : null;
  if (session && session.expiresAt && Date.now() >= session.expiresAt) {
    session = null;
  }

  // Hydrate automatically from MongoDB when cookie is absent (fresh login / new device)
  if (!session && sseSession?.user?.sub) {
    const restored = await restoreGitHubSessionFromDb(
      sseSession.user.sub,
      sseSession.user.email
    );
    if (restored) {
      try {
        jar.set(
          GH_SESSION_COOKIE,
          encryptCookie(restored),
          getCookieOptions(60 * 60 * 24 * 30)
        );
      } catch {
        // Server Components cannot mutate cookies; Route Handlers persist it
      }
      return restored;
    }
    return null;
  }

  if (!session?.token || !session?.user?.login) return null;

  // Auto-refresh GitHub App user token if within 2 minutes of expiry
  if (
    session.tokenExpiresAt &&
    Date.now() >= session.tokenExpiresAt - 120_000
  ) {
    const refreshed = await refreshGitHubUserToken(session);
    if (refreshed) {
      session = refreshed;
      if (sseSession?.user?.sub) {
        await persistGitHubConnectionForUser({
          sseUserId: sseSession.user.sub,
          sseEmail: sseSession.user.email,
          session,
        });
      }
      try {
        jar.set(
          GH_SESSION_COOKIE,
          encryptCookie(session),
          getCookieOptions(60 * 60 * 24 * 30)
        );
      } catch {
        /* ignore in Server Component context */
      }
      return session;
    }

    // Multi-device fallback: another device may have already rotated the refresh token in MongoDB
    if (sseSession?.user?.sub) {
      const dbLatest = await restoreGitHubSessionFromDb(
        sseSession.user.sub,
        sseSession.user.email
      );
      if (dbLatest && dbLatest.token !== session.token) {
        try {
          jar.set(
            GH_SESSION_COOKIE,
            encryptCookie(dbLatest),
            getCookieOptions(60 * 60 * 24 * 30)
          );
        } catch {
          /* ignore */
        }
        return dbLatest;
      }
    }

    if (Date.now() >= session.tokenExpiresAt) return null;
  }

  return session;
}

export async function isUserLoggedIn(): Promise<{
  loggedIn: boolean;
  sseSession: StoredSseSession | null;
  githubSession: StoredGitHubSession | null;
}> {
  const sseSession = await getSseSession();
  const githubSession = await getValidGitHubSession(sseSession);
  const loggedIn = isSseOAuthConfigured()
    ? Boolean(sseSession)
    : Boolean(sseSession || githubSession);
  return { loggedIn, sseSession, githubSession };
}

export async function resolveReadToken(): Promise<string | null> {
  const { loggedIn, githubSession } = await isUserLoggedIn();
  if (loggedIn && githubSession?.token) return githubSession.token;
  const fallback = (process.env.GITHUB_PUBLIC_TOKEN || "").trim();
  return fallback || null;
}

/**
 * Enforces Login + GitHub App Authorization + GitHub App Installation on `owner/repo`
 * on every mutating endpoint (Branch, Wipe, Blob Upload, Commit, Merge).
 */
export async function requireWriteGuard(
  owner: string,
  repo: string
): Promise<
  | {
      ok: true;
      token: string;
      githubUser: GitHubUserSummary;
      sseUser: SseUserSummary | null;
      installationId: number | null;
    }
  | { ok: false; response: NextResponse }
> {
  const { loggedIn, sseSession, githubSession } = await isUserLoggedIn();

  if (!loggedIn) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error:
            "Sign in required. Visitors can browse and download ZIPs publicly, while uploading and deleting require signing in.",
          code: "LOGIN_REQUIRED",
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }

  if (!githubSession?.token) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: "Connect the SSE GitBox GitHub App to upload or delete files.",
          code: "GITHUB_APP_CONNECT_REQUIRED",
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }

  const installCheck = await checkRepoAppInstallation(
    githubSession.token,
    owner,
    repo
  );
  if (!installCheck.installed) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `The SSE GitBox GitHub App is not installed on "${owner}/${repo}". Install or grant access to this repository on GitHub first.`,
          code: "GITHUB_APP_NOT_INSTALLED",
          installUrl: installCheck.manageUrl || getGitHubAppInstallUrl(),
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }

  return {
    ok: true,
    token: githubSession.token,
    githubUser: githubSession.user,
    sseUser: sseSession?.user ?? null,
    installationId: installCheck.installationId,
  };
}
