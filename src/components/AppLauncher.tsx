"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowUpRight,
  ExternalLink,
  LayoutGrid,
  Loader2,
  RefreshCw,
} from "lucide-react";
import type { LauncherAppItem, LauncherAppsResponse } from "@/lib/types";

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || "APP";
}

function AppTileIcon({ app }: { app: LauncherAppItem }) {
  const [imgFailed, setImgFailed] = useState(false);

  if (app.iconKind === "svg" && app.icon) {
    return (
      <div
        className="flex h-10 w-10 items-center justify-center rounded-xl p-2 [&>svg]:h-full [&>svg]:w-full"
        style={{
          backgroundColor: `${app.accent}20`,
          color: app.accent,
          border: `1px solid ${app.accent}40`,
        }}
        dangerouslySetInnerHTML={{ __html: app.icon }}
      />
    );
  }

  if (app.iconKind === "url" && app.icon && !imgFailed) {
    return (
      <div
        className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl p-1.5"
        style={{
          backgroundColor: `${app.accent}18`,
          border: `1px solid ${app.accent}35`,
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={app.icon}
          alt={app.name}
          onError={() => setImgFailed(true)}
          className="h-full w-full rounded-lg object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className="flex h-10 w-10 items-center justify-center rounded-xl text-xs font-black tracking-tight shadow-sm"
      style={{
        backgroundColor: `${app.accent}22`,
        color: app.accent,
        border: `1px solid ${app.accent}45`,
      }}
    >
      {app.iconKind === "text" && app.icon ? app.icon : getInitials(app.name)}
    </div>
  );
}

export function AppLauncher() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<LauncherAppsResponse | null>(null);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const fetchedOnceRef = useRef(false);

  const loadApps = useCallback(async (fresh = false) => {
    setLoading(true);
    try {
      const res = await fetch(
        fresh ? "/api/launcher-apps?fresh=1" : "/api/launcher-apps",
        { cache: "no-store" }
      );
      if (res.ok) {
        const json = (await res.json()) as LauncherAppsResponse;
        setData(json);
        fetchedOnceRef.current = true;
      }
    } catch {
      /* keep prior data if offline */
    } finally {
      setLoading(false);
    }
  }, []);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 24);
    const left = Math.max(
      12,
      Math.min(rect.right - width, window.innerWidth - width - 12)
    );
    setCoords({
      top: rect.bottom + 8,
      left,
      width,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    if (!fetchedOnceRef.current) {
      void loadApps(false);
    }

    function onOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    }

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition, loadApps]);

  const currentHost =
    typeof window !== "undefined"
      ? window.location.hostname.replace(/^www\./i, "").toLowerCase()
      : "";

  const directoryUrl =
    data?.directoryUrl || "https://sse-account.vercel.app/apps";
  const apps = data?.apps || [];

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Open SSE App Launcher"
        aria-expanded={open}
        title="SSE Apps"
        className={`gb-inset flex h-8 w-8 items-center justify-center rounded-xl transition ${
          open
            ? "border-blue-500 text-blue-400 ring-2 ring-blue-500/20"
            : "gb-text-secondary hover:border-blue-500/60 hover:text-blue-400"
        }`}
      >
        <LayoutGrid className="h-4 w-4" />
      </button>

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={panelRef}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: coords.width,
            }}
            className="gb-card z-[90] overflow-hidden rounded-2xl border-slate-700/80 shadow-[0_20px_60px_rgba(0,0,0,0.75)]"
          >
            {/* Header */}
            <div className="gb-divider flex items-center justify-between border-b px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <span className="gb-text-primary text-xs font-extrabold tracking-tight">
                  SSE Apps
                </span>
                {data && (
                  <span className="rounded-md bg-blue-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-blue-400">
                    {apps.length}
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => void loadApps(true)}
                title="Refresh apps from SSE Accounts"
                className="gb-text-muted rounded-lg p-1 transition hover:bg-blue-500/10 hover:text-blue-400 disabled:opacity-45"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
              </button>
            </div>

            {/* 3-Column App Grid (Up to 6 Pinned Studio Apps) */}
            <div className="p-3">
              {loading && apps.length === 0 ? (
                <div className="gb-text-muted flex items-center justify-center gap-2 py-10 text-xs">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
                  Loading apps...
                </div>
              ) : apps.length === 0 ? (
                <div className="gb-text-muted py-8 text-center text-xs">
                  No launcher apps configured yet.
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  {apps.map((app) => {
                    const isCurrent =
                      Boolean(currentHost) &&
                      app.domain.toLowerCase() === currentHost;
                    return (
                      <a
                        key={app.id}
                        href={app.href}
                        target={isCurrent ? undefined : "_blank"}
                        rel={isCurrent ? undefined : "noreferrer"}
                        title={app.description || app.name}
                        onClick={() => setOpen(false)}
                        className={`gb-row group relative flex flex-col items-center gap-1.5 rounded-xl border p-2.5 text-center transition ${
                          isCurrent
                            ? "border-blue-500/50 bg-blue-500/10"
                            : "border-transparent hover:border-blue-500/35"
                        }`}
                      >
                        <AppTileIcon app={app} />
                        <span className="gb-text-primary w-full truncate text-[11px] font-bold group-hover:text-blue-400">
                          {app.name}
                        </span>
                        {isCurrent ? (
                          <span className="rounded bg-blue-500/20 px-1.5 py-0.5 text-[8px] font-extrabold uppercase text-blue-400">
                            Here
                          </span>
                        ) : app.badge ? (
                          <span className="gb-inset gb-text-muted max-w-full truncate rounded px-1.5 py-0.5 text-[8px] font-bold uppercase">
                            {app.badge}
                          </span>
                        ) : null}
                      </a>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer: More Apps -> SSE Accounts Public /apps Directory */}
            <div className="gb-divider border-t p-2">
              <a
                href={directoryUrl}
                target="_blank"
                rel="noreferrer"
                onClick={() => setOpen(false)}
                className="gb-inset gb-text-primary flex w-full items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-bold transition hover:border-blue-500/60 hover:text-blue-400"
              >
                <span>More Apps</span>
                {data && data.totalCount > apps.length ? (
                  <span className="gb-text-muted font-mono text-[10px]">
                    ({data.totalCount})
                  </span>
                ) : null}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
              <div className="mt-1.5 flex items-center justify-center">
                <a
                  href={data?.accountsUrl || "https://sse-account.vercel.app"}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setOpen(false)}
                  className="gb-text-muted inline-flex items-center gap-1 text-[10px] hover:text-blue-400"
                >
                  <span>Powered by SSE Accounts</span>
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
