"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, GitBranch, Search } from "lucide-react";

export function BranchDropdown({
  branches,
  activeBranch,
  defaultBranch,
  onSelect,
}: {
  branches: string[];
  activeBranch: string;
  defaultBranch: string;
  onSelect: (branch: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    width: number;
    openUp: boolean;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuWidth = Math.min(272, window.innerWidth - 24);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < 240 && rect.top > 240;
    const left = Math.max(
      12,
      Math.min(rect.left, window.innerWidth - menuWidth - 12)
    );
    setCoords({
      top: openUp ? rect.top - 8 : rect.bottom + 8,
      left,
      width: menuWidth,
      openUp,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    function onOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onViewportChange() {
      updatePosition();
    }

    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [open, updatePosition]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return branches;
    return branches.filter((b) => b.toLowerCase().includes(q));
  }, [branches, query]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setQuery("");
        }}
        className={`gb-inset gb-text-primary inline-flex items-center gap-2 rounded-xl px-3 py-1.5 font-mono text-xs font-semibold transition ${
          open ? "border-blue-500 ring-2 ring-blue-500/20" : "hover:border-blue-500/60"
        }`}
      >
        <GitBranch className="h-3.5 w-3.5 text-blue-400" />
        <span className="max-w-[130px] truncate">{activeBranch}</span>
        <ChevronDown
          className={`gb-text-muted h-3.5 w-3.5 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: coords.width,
              transform: coords.openUp ? "translateY(-100%)" : undefined,
            }}
            className="gb-card z-[90] overflow-hidden rounded-2xl border-slate-700/80 p-2 shadow-[0_20px_60px_rgba(0,0,0,0.75)]"
          >
            <div className="relative mb-2">
              <Search className="gb-text-muted pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Switch branch..."
                className="gb-input w-full rounded-xl py-1.5 pl-8 pr-3 font-mono text-xs"
              />
            </div>

            <div className="max-h-60 space-y-0.5 overflow-y-auto">
              {filtered.length === 0 ? (
                <div className="gb-text-muted py-5 text-center text-[11px]">
                  No matching branches
                </div>
              ) : (
                filtered.map((b) => {
                  const isActive = b === activeBranch;
                  return (
                    <button
                      key={b}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        if (b !== activeBranch) onSelect(b);
                      }}
                      className={`gb-row flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left font-mono text-xs transition ${
                        isActive
                          ? "bg-blue-500/15 font-bold text-blue-400"
                          : "gb-text-secondary"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate">{b}</span>
                        {b === defaultBranch && (
                          <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-sans text-[9px] font-bold uppercase text-emerald-400">
                            default
                          </span>
                        )}
                      </span>
                      {isActive && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
