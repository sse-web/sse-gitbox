// @route-desc: Cached SVG proxy fetching file and folder icons from SSE Icons (default collection: sse-mui).
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface CachedIconEntry {
  svg: string | null;
  expiresAt: number;
}

declare global {
  // eslint-disable-next-line no-var
  var _sseGitBoxIconCache: Map<string, CachedIconEntry> | undefined;
}

const HIT_TTL_MS = 1000 * 60 * 60; // 1 hour in-memory hit cache
const MISS_TTL_MS = 1000 * 60 * 10; // 10 min in-memory miss cache
const MAX_CACHE_ENTRIES = 600;

function getCache(): Map<string, CachedIconEntry> {
  if (!globalThis._sseGitBoxIconCache) {
    globalThis._sseGitBoxIconCache = new Map<string, CachedIconEntry>();
  }
  return globalThis._sseGitBoxIconCache;
}

function getIconsBaseUrl(): string {
  return (
    process.env.SSE_ICONS_URL ||
    process.env.NEXT_PUBLIC_SSE_ICONS_URL ||
    "https://sse-icons.vercel.app"
  )
    .trim()
    .replace(/\/+$/, "");
}

function getIconsCollection(): string {
  return (
    process.env.SSE_ICONS_COLLECTION ||
    process.env.NEXT_PUBLIC_SSE_ICONS_COLLECTION ||
    "sse-mui"
  )
    .trim()
    .toLowerCase()
    .replace(/:+$/, "");
}

function setCached(key: string, svg: string | null) {
  const cache = getCache();
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }
  cache.set(key, {
    svg,
    expiresAt: Date.now() + (svg ? HIT_TTL_MS : MISS_TTL_MS),
  });
}

async function fetchSingleIconFromSseIcons(
  baseUrl: string,
  collection: string,
  iconSlug: string
): Promise<string | null> {
  const cacheKey = `${collection}:${iconSlug}`;
  const cache = getCache();
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.svg;
  }

  // `inline=1` skips download counter increment on sse-icons and returns raw SVG
  const url = `${baseUrl}/api/icons/${encodeURIComponent(
    `${collection}:${iconSlug}`
  )}/download?format=svg&inline=1`;

  try {
    const res = await fetch(url, {
      cache: "no-store",
      headers: {
        Accept: "image/svg+xml, text/plain;q=0.9",
        "User-Agent": "SSE-GitBox/3.3",
      },
      signal: AbortSignal.timeout(8_000),
    });

    if (!res.ok) {
      setCached(cacheKey, null);
      return null;
    }

    const svgText = (await res.text()).trim();
    if (!svgText.includes("<svg")) {
      setCached(cacheKey, null);
      return null;
    }

    setCached(cacheKey, svgText);
    return svgText;
  } catch {
    return null;
  }
}

export async function GET(
  req: Request,
  context: { params: Promise<{ iconId: string }> }
) {
  const { iconId } = await context.params;
  const { searchParams } = new URL(req.url);

  const rawPrimary = decodeURIComponent(iconId || "").trim().toLowerCase();
  const rawFallbacks = (searchParams.get("fallbacks") || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const candidates = Array.from(new Set([rawPrimary, ...rawFallbacks]))
    .filter((id) => /^[a-z0-9-]{1,80}$/.test(id))
    .slice(0, 6);

  if (candidates.length === 0) {
    return new NextResponse("Invalid icon identifier.", { status: 400 });
  }

  const baseUrl = getIconsBaseUrl();
  const collection = getIconsCollection();

  for (const slug of candidates) {
    const svg = await fetchSingleIconFromSseIcons(baseUrl, collection, slug);
    if (svg) {
      return new NextResponse(svg, {
        status: 200,
        headers: {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "X-SSE-Icon-Resolved": `${collection}:${slug}`,
          "Cache-Control":
            "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
        },
      });
    }
  }

  return new NextResponse("Icon not found in SSE Icons.", {
    status: 404,
    headers: {
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
}
