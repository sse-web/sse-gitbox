// @route-desc: Proxy and cache external HTTPS JSON Schemas (Vercel, SchemaStore, custom URLs) for browser IntelliSense.
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface CachedSchema {
  schema: Record<string, unknown>;
  expiresAt: number;
}

declare global {
  // eslint-disable-next-line no-var
  var _sseGitBoxSchemaProxyCache: Map<string, CachedSchema> | undefined;
}

function getCache(): Map<string, CachedSchema> {
  if (!globalThis._sseGitBoxSchemaProxyCache) {
    globalThis._sseGitBoxSchemaProxyCache = new Map();
  }
  return globalThis._sseGitBoxSchemaProxyCache;
}

function isBlockedHostname(host: string): boolean {
  const h = host.toLowerCase().trim();
  if (!h || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) {
    return true;
  }
  if (h === "::1" || h === "[::1]" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd")) {
    return true;
  }
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) {
    return true;
  }
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) {
    return true;
  }
  return false;
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const rawUrl = (searchParams.get("url") || "").trim();

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return NextResponse.json(
      { error: "A valid https:// JSON Schema URL is required." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (parsedUrl.protocol !== "https:" || isBlockedHostname(parsedUrl.hostname)) {
    return NextResponse.json(
      { error: "Only public https:// JSON Schema URLs are allowed." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const cacheKey = parsedUrl.toString();
  const cache = getCache();
  const hit = cache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    return NextResponse.json(
      { ok: true, cached: true, schema: hit.schema },
      { status: 200, headers: { "Cache-Control": "public, max-age=600" } }
    );
  }

  try {
    const res = await fetch(cacheKey, {
      method: "GET",
      headers: {
        Accept: "application/schema+json, application/json",
        "User-Agent": "SSE-GitBox/3.14",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return NextResponse.json(
        { error: `Schema host returned HTTP ${res.status}.` },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }

    const text = await res.text();
    if (text.length > 1_600_000) {
      return NextResponse.json(
        { error: "Remote JSON Schema exceeds 1.6 MB size limit." },
        { status: 413, headers: { "Cache-Control": "no-store" } }
      );
    }

    const json = JSON.parse(text) as Record<string, unknown>;
    if (!json || typeof json !== "object" || Array.isArray(json)) {
      return NextResponse.json(
        { error: "URL did not return a valid JSON Schema object." },
        { status: 422, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (cache.size > 40) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey) cache.delete(oldestKey);
    }
    cache.set(cacheKey, { schema: json, expiresAt: Date.now() + 15 * 60_000 });

    return NextResponse.json(
      { ok: true, cached: false, schema: json },
      { status: 200, headers: { "Cache-Control": "public, max-age=600" } }
    );
  } catch {
    return NextResponse.json(
      { error: "Could not fetch or parse remote JSON Schema." },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
