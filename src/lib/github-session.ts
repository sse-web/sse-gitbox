import crypto from "crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import type {
  GitHubUserSummary,
  RepoAccessPolicy,
  SseUserSummary,
} from "./types";

export const SSE_SESSION_COOKIE = "sse_gitbox_sse_session";
export const SSE_OAUTH_STATE_COOKIE = "sse_gitbox_sse_state";
export const GH_SESSION_COOKIE = "sse_gitbox_gh_session";
export const GH_OAUTH_STATE_COOKIE = "sse_gitbox_gh_state";
export const ACCESS_POLICY_COOKIE = "sse_gitbox_access_policy";

export const CLEAN_MARKER_PATH = ".gitbox-clean";

export interface StoredSseSession {
  user: SseUserSummary;
  accessToken: string;
  refreshToken?: string | null;
  expiresAt: number;
}

export interface StoredGitHubSession {
  token: string;
  user: GitHubUserSummary;
  createdAt: number;
  expiresAt: number;
}

export const EMPTY_ACCESS_POLICY: RepoAccessPolicy = {
  mode: "none",
  allowedOrgs: [],
  allowedRepos: [],
  updatedAt: null,
};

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

export function isGitHubOAuthConfigured(): boolean {
  return Boolean(
    (process.env.GITHUB_CLIENT_ID || "").trim() &&
      (process.env.GITHUB_CLIENT_SECRET || "").trim()
  );
}

function getEncryptionKey(): Buffer {
  const raw =
    (process.env.SESSION_SECRET || "").trim() ||
    getSseClientSecret() ||
    (process.env.GITHUB_CLIENT_SECRET || "").trim() ||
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
    const decipher = crypto.createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    const out = Buffer.concat([decipher.update(data), decipher.final()]);
    return JSON.parse(out.toString("utf8")) as T;
  } catch {
    return null;
  }
}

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

export async function getSseSession(): Promise<StoredSseSession | null> {
  const jar = await cookies();
  const raw = jar.get(SSE_SESSION_COOKIE)?.value;
  if (!raw) return null;
  const parsed = decryptCookie<StoredSseSession>(raw);
  if (!parsed?.user?.sub) return null;
  if (parsed.expiresAt && Date.now() >= parsed.expiresAt) return null;
  return parsed;
}

export async function getGitHubSession(): Promise<StoredGitHubSession | null> {
  const jar = await cookies();
  const raw = jar.get(GH_SESSION_COOKIE)?.value;
  if (!raw) return null;
  const parsed = decryptCookie<StoredGitHubSession>(raw);
  if (!parsed?.token || !parsed?.user?.login) return null;
  if (parsed.expiresAt && Date.now() >= parsed.expiresAt) return null;
  return parsed;
}

export async function getRepoAccessPolicy(): Promise<RepoAccessPolicy> {
  const jar = await cookies();
  const raw = jar.get(ACCESS_POLICY_COOKIE)?.value;
  if (!raw) return { ...EMPTY_ACCESS_POLICY };
  const parsed = decryptCookie<RepoAccessPolicy>(raw);
  if (!parsed || !["none", "selected", "all"].includes(parsed.mode)) {
    return { ...EMPTY_ACCESS_POLICY };
  }
  return {
    mode: parsed.mode,
    allowedOrgs: Array.isArray(parsed.allowedOrgs)
      ? parsed.allowedOrgs.map((o) => String(o).trim().toLowerCase()).filter(Boolean)
      : [],
    allowedRepos: Array.isArray(parsed.allowedRepos)
      ? parsed.allowedRepos.map((r) => String(r).trim().toLowerCase()).filter(Boolean)
      : [],
    updatedAt: parsed.updatedAt || null,
  };
}

export function isRepoAllowedByPolicy(
  policy: RepoAccessPolicy,
  owner: string,
  repo: string
): boolean {
  if (policy.mode === "all") return true;
  if (policy.mode === "none") return false;
  const ownerLower = owner.trim().toLowerCase();
  const fullLower = `${ownerLower}/${repo.trim().toLowerCase()}`;
  return (
    policy.allowedOrgs.includes(ownerLower) ||
    policy.allowedRepos.includes(fullLower)
  );
}

/**
 * Returns true if the visitor has completed login (SSE Accounts if configured,
 * or GitHub session if SSE OAuth env vars are not set yet).
 */
export async function isUserLoggedIn(): Promise<{
  loggedIn: boolean;
  sseSession: StoredSseSession | null;
  githubSession: StoredGitHubSession | null;
}> {
  const [sseSession, githubSession] = await Promise.all([
    getSseSession(),
    getGitHubSession(),
  ]);
  const loggedIn = isSseOAuthConfigured()
    ? Boolean(sseSession)
    : Boolean(sseSession || githubSession);
  return { loggedIn, sseSession, githubSession };
}

/**
 * Used by read-only download routes (/api/github/tree, GET /api/github/blob).
 * Anonymous visitors can download from public repos; logged-in users with GitHub
 * connected can also read their private repos.
 */
export async function resolveReadToken(): Promise<string | null> {
  const { loggedIn, githubSession } = await isUserLoggedIn();
  if (loggedIn && githubSession?.token) return githubSession.token;
  const fallback = (process.env.GITHUB_PUBLIC_TOKEN || "").trim();
  return fallback || null;
}

/**
 * Enforces Login + GitHub Connection + Vercel-style Org/Repo Allowlist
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
      policy: RepoAccessPolicy;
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
            "Login required. Public visitors can download files, but uploading and deleting require signing in first.",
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
          error:
            "Connect your GitHub account or Personal Access Token to push changes.",
          code: "GITHUB_REQUIRED",
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      ),
    };
  }

  const policy = await getRepoAccessPolicy();
  if (!isRepoAllowedByPolicy(policy, owner, repo)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `Write access to "${owner}/${repo}" is not enabled yet. Allow this repository or the "${owner}" organisation in Repo Access Settings first.`,
          code: "REPO_NOT_ALLOWED",
          owner,
          repo,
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
    policy,
  };
}
