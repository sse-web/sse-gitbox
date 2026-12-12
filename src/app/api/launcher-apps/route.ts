// @route-desc: Cached proxy fetching up to 6 pinned SSE ecosystem apps from SSE Accounts (/api/apps) for the App Launcher.
import { NextResponse } from "next/server";
import { getAccountsBaseUrl, getAppBaseUrl } from "@/lib/github-session";
import type { LauncherAppItem, LauncherAppsResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface CachedLauncherPayload {
  payload: LauncherAppsResponse;
  expiresAt: number;
}

declare global {
  // eslint-disable-next-line no-var
  var _sseGitBoxLauncherCache: CachedLauncherPayload | undefined;
}

const CACHE_TTL_MS = 1000 * 60 * 5; // 5 minutes
const MAX_LAUNCHER_APPS = 6;

const ACCENT_MAP: Record<string, string> = {
  indigo: "#6366f1",
  blue: "#3b82f6",
  sky: "#0ea5e9",
  cyan: "#06b6d4",
  emerald: "#10b981",
  green: "#22c55e",
  amber: "#f59e0b",
  orange: "#f97316",
  rose: "#f43f5e",
  pink: "#ec4899",
  violet: "#8b5cf6",
  purple: "#a855f7",
};

function normalizeAccent(raw: unknown): string {
  const val = String(raw || "").trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(val)) return val;
  const mapped = ACCENT_MAP[val.toLowerCase()];
  return mapped || "#3b82f6";
}

function sanitizeInlineSvg(raw: string): string | null {
  let out = raw.trim();
  if (!out.toLowerCase().includes("<svg") || !out.toLowerCase().includes("</svg>")) {
    return null;
  }
  if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(out)) return null;

  out = out.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  out = out.replace(/<foreignObject\b[^>]*>[\s\S]*?<\/foreignObject>/gi, "");
  out = out.replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, "");
  out = out.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  out = out.replace(
    /\b(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript|vbscript|data:text\/html)[^"]*"|'\s*(?:javascript|vbscript|data:text\/html)[^']*')/gi,
    ""
  );
  return out.trim();
}

function extractDomain(href: string): string {
  try {
    return new URL(href).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
}

function resolveIcon(
  rec: Record<string, unknown>,
  accountsUrl: string
): { icon: string | null; iconKind: "svg" | "url" | "text" } {
  const rawKind = String(rec.iconKind || rec.iconType || "").trim().toLowerCase();
  const candidates = [
    rec.iconSvg,
    rec.svg,
    rec.icon,
    rec.iconUrl,
    rec.logoUrl,
    rec.image,
  ];

  for (const cand of candidates) {
    if (typeof cand !== "string") continue;
    const val = cand.trim();
    if (!val) continue;

    if (val.toLowerCase().includes("<svg")) {
      const cleanSvg = sanitizeInlineSvg(val);
      if (cleanSvg) return { icon: cleanSvg, iconKind: "svg" };
      continue;
    }

    if (/^https?:\/\//i.test(val) || /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,/i.test(val)) {
      return { icon: val, iconKind: "url" };
    }

    if (val.startsWith("/")) {
      return { icon: `${accountsUrl}${val}`, iconKind: "url" };
    }

    if (rawKind === "text" || val.length <= 4) {
      return { icon: val.slice(0, 4).toUpperCase(), iconKind: "text" };
    }
  }

  return { icon: null, iconKind: "text" };
}

function normalizeRemoteApps(
  rawList: unknown[],
  accountsUrl: string
): LauncherAppItem[] {
  const out: LauncherAppItem[] = [];

  for (let i = 0; i < rawList.length; i++) {
    const entry = rawList[i];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;

    // Respect explicit launcher visibility flags when provided
    if (rec.showInLauncher === false || rec.launcherVisible === false || rec.enabled === false) {
      continue;
    }

    const name = String(rec.name || rec.title || "").trim();
    const rawHref = String(
      rec.href || rec.url || rec.homepageUrl || rec.link || ""
    ).trim();
    if (!name || !rawHref) continue;

    const href = /^https?:\/\//i.test(rawHref)
      ? rawHref
      : rawHref.startsWith("/")
        ? `${accountsUrl}${rawHref}`
        : `https://${rawHref}`;

    const domain =
      typeof rec.domain === "string" && rec.domain.trim()
        ? rec.domain.trim()
        : extractDomain(href);
    const id = String(rec.id || rec._id || rec.slug || rec.clientId || `app-${i}`);
    const description = String(rec.description || "").trim().slice(0, 160);
    const badge =
      typeof rec.badge === "string" && rec.badge.trim()
        ? rec.badge.trim().slice(0, 24)
        : null;
    const accent = normalizeAccent(rec.accent || rec.accentColor || rec.color);
    const { icon, iconKind } = resolveIcon(rec, accountsUrl);

    out.push({
      id,
      name,
      href,
      domain,
      description,
      badge,
      icon,
      iconKind,
      accent,
    });
  }

  return out;
}

function buildFallbackApps(accountsUrl: string, appUrl: string): LauncherAppItem[] {
  return [
    {
      id: "sse-accounts",
      name: "SSE Accounts",
      href: `${accountsUrl}/account`,
      domain: extractDomain(accountsUrl),
      description: "Central SSE identity & studio",
      badge: "SSO",
      icon: "SSE",
      iconKind: "text",
      accent: "#6366f1",
    },
    {
      id: "sse-gitbox",
      name: "SSE GitBox",
      href: appUrl,
      domain: extractDomain(appUrl),
      description: "GitHub file manager & ZIP explorer",
      badge: null,
      icon: "GB",
      iconKind: "text",
      accent: "#3b82f6",
    },
    {
      id: "sse-icons",
      name: "SSE Icons",
      href: (
        process.env.SSE_ICONS_URL ||
        process.env.NEXT_PUBLIC_SSE_ICONS_URL ||
        "https://sse-icons.vercel.app"
      ).trim(),
      domain: "sse-icons.vercel.app",
      description: "Versioned SVG icon registry",
      badge: null,
      icon: "IC",
      iconKind: "text",
      accent: "#10b981",
    },
  ];
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const bypassCache = searchParams.get("fresh") === "1";

  if (
    !bypassCache &&
    globalThis._sseGitBoxLauncherCache &&
    globalThis._sseGitBoxLauncherCache.expiresAt > Date.now()
  ) {
    return NextResponse.json(globalThis._sseGitBoxLauncherCache.payload, {
      headers: {
        "Cache-Control": "public, max-age=60, s-maxage=300, stale-while-revalidate=300",
      },
    });
  }

  const accountsUrl = getAccountsBaseUrl();
  const appUrl = getAppBaseUrl();
  const directoryUrl = `${accountsUrl}/apps`;

  try {
    const res = await fetch(`${accountsUrl}/api/apps`, {
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "User-Agent": "SSE-GitBox/3.10",
      },
      signal: AbortSignal.timeout(8_000),
    });

    if (res.ok) {
      const json = (await res.json()) as {
        apps?: unknown[];
        launcherApps?: unknown[];
        items?: unknown[];
      };
      const rawList = Array.isArray(json?.launcherApps)
        ? json.launcherApps
        : Array.isArray(json?.apps)
          ? json.apps
          : Array.isArray(json?.items)
            ? json.items
            : [];

      const normalized = normalizeRemoteApps(rawList, accountsUrl);
      if (normalized.length > 0) {
        const payload: LauncherAppsResponse = {
          apps: normalized.slice(0, MAX_LAUNCHER_APPS),
          totalCount: normalized.length,
          accountsUrl,
          directoryUrl,
          source: "sse-accounts",
        };
        globalThis._sseGitBoxLauncherCache = {
          payload,
          expiresAt: Date.now() + CACHE_TTL_MS,
        };
        return NextResponse.json(payload, {
          headers: {
            "Cache-Control":
              "public, max-age=60, s-maxage=300, stale-while-revalidate=300",
          },
        });
      }
    }
  } catch {
    /* fall through to graceful fallback */
  }

  const fallbackApps = buildFallbackApps(accountsUrl, appUrl);
  const fallbackPayload: LauncherAppsResponse = {
    apps: fallbackApps,
    totalCount: fallbackApps.length,
    accountsUrl,
    directoryUrl,
    source: "fallback",
  };

  return NextResponse.json(fallbackPayload, {
    headers: { "Cache-Control": "no-store" },
  });
}
