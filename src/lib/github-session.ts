import crypto from "crypto";
import { cookies } from "next/headers";
import type { GitHubUserSummary } from "./types";

export const GH_SESSION_COOKIE = "sse_gitbox_session";
export const GH_OAUTH_STATE_COOKIE = "sse_gitbox_oauth_state";

export interface StoredGitHubSession {
  token: string;
  user: GitHubUserSummary;
  createdAt: number;
  expiresAt: number;
}

function normalizeUrl(raw?: string | null): string {
  const cleaned = (raw || "").trim().replace(/\/+$/, "");
  if (!cleaned) return "";
  return /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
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
    normalizeUrl(process.env.NEXT_PUBLIC_SSE_ACCOUNTS_URL) ||
    "https://sse-account.vercel.app"
  );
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

export async function getGitHubSession(): Promise<StoredGitHubSession | null> {
  const jar = await cookies();
  const raw = jar.get(GH_SESSION_COOKIE)?.value;
  if (!raw) return null;
  const parsed = decryptCookie<StoredGitHubSession>(raw);
  if (!parsed?.token || !parsed?.user?.login) return null;
  if (parsed.expiresAt && Date.now() >= parsed.expiresAt) return null;
  return parsed;
}

export async function resolveReadToken(): Promise<string | null> {
  const session = await getGitHubSession();
  if (session?.token) return session.token;
  const fallback = (process.env.GITHUB_PUBLIC_TOKEN || "").trim();
  return fallback || null;
}
