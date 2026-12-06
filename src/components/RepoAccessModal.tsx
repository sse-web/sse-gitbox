"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Check,
  Globe,
  Loader2,
  Lock,
  Save,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import type {
  AccessPolicyMode,
  GitHubRepoSummary,
  RepoAccessPolicy,
} from "@/lib/types";

export function RepoAccessModal({
  open,
  repos,
  currentPolicy,
  onClose,
  onSaved,
}: {
  open: boolean;
  repos: GitHubRepoSummary[];
  currentPolicy: RepoAccessPolicy;
  onClose: () => void;
  onSaved: (policy: RepoAccessPolicy) => void;
}) {
  const [mode, setMode] = useState<AccessPolicyMode>(currentPolicy.mode);
  const [allowedOrgs, setAllowedOrgs] = useState<string[]>(
    currentPolicy.allowedOrgs
  );
  const [allowedRepos, setAllowedRepos] = useState<string[]>(
    currentPolicy.allowedRepos
  );
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(currentPolicy.mode === "none" ? "selected" : currentPolicy.mode);
    setAllowedOrgs(currentPolicy.allowedOrgs);
    setAllowedRepos(currentPolicy.allowedRepos);
    setError(null);
  }, [open, currentPolicy]);

  const groupedByOwner = useMemo(() => {
    const map = new Map<string, GitHubRepoSummary[]>();
    const q = search.trim().toLowerCase();
    for (const r of repos) {
      if (!r.canPush) continue;
      if (q && !r.fullName.toLowerCase().includes(q) && !r.owner.toLowerCase().includes(q)) {
        continue;
      }
      const list = map.get(r.owner) || [];
      list.push(r);
      map.set(r.owner, list);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [repos, search]);

  if (!open) return null;

  function toggleOrg(owner: string) {
    const lower = owner.toLowerCase();
    setMode("selected");
    setAllowedOrgs((prev) =>
      prev.includes(lower) ? prev.filter((o) => o !== lower) : [...prev, lower]
    );
  }

  function toggleRepo(fullName: string) {
    const lower = fullName.toLowerCase();
    setMode("selected");
    setAllowedRepos((prev) =>
      prev.includes(lower) ? prev.filter((r) => r !== lower) : [...prev, lower]
    );
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/github/access", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          allowedOrgs: mode === "selected" ? allowedOrgs : [],
          allowedRepos: mode === "selected" ? allowedRepos : [],
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || "Could not save access policy.");
        return;
      }
      onSaved(j.policy as RepoAccessPolicy);
      onClose();
    } catch {
      setError("Network error while saving access settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="gb-card flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-400">
              <ShieldCheck className="h-5 w-5" />
            </span>
            <div>
              <h2 className="gb-text-primary text-base font-black">
                Allowed Organisations &amp; Repositories
              </h2>
              <p className="gb-text-muted text-[11px]">
                Just like Vercel — choose exactly which orgs or repos SSE GitBox
                can upload to, wipe, or delete from.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="gb-text-muted rounded-xl p-1.5 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
          {error && (
            <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Policy Mode Radio Cards */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {(
              [
                {
                  id: "selected" as const,
                  title: "Selected Orgs & Repos",
                  desc: "Recommended — pick exact orgs or repos below.",
                },
                {
                  id: "all" as const,
                  title: "All Writable Repos",
                  desc: "Allow uploads & deletes on every repo you can push to.",
                },
                {
                  id: "none" as const,
                  title: "Read-Only (Locked)",
                  desc: "Block all uploads & deletes until enabled.",
                },
              ] as const
            ).map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMode(opt.id)}
                  className={`rounded-2xl border p-3.5 text-left transition ${
                    active
                      ? "border-indigo-500 bg-indigo-500/15"
                      : "gb-inset hover:border-indigo-500/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="gb-text-primary text-xs font-extrabold">
                      {opt.title}
                    </span>
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded-full border ${
                        active
                          ? "border-indigo-400 bg-indigo-600 text-white"
                          : "border-slate-600"
                      }`}
                    >
                      {active && <Check className="h-2.5 w-2.5" />}
                    </span>
                  </div>
                  <p className="gb-text-muted mt-1 text-[11px] leading-snug">
                    {opt.desc}
                  </p>
                </button>
              );
            })}
          </div>

          {mode === "selected" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="gb-text-secondary text-xs font-bold">
                  Allowed: <strong className="text-emerald-400">{allowedOrgs.length}</strong>{" "}
                  org(s) · <strong className="text-indigo-400">{allowedRepos.length}</strong>{" "}
                  individual repo(s)
                </div>
                <div className="relative w-full sm:w-56">
                  <Search className="gb-text-muted pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter org or repo..."
                    className="gb-input w-full rounded-xl py-1.5 pl-8 pr-3 text-xs"
                  />
                </div>
              </div>

              {groupedByOwner.length === 0 ? (
                <div className="gb-inset gb-text-muted rounded-2xl p-6 text-center text-xs">
                  No writable repositories found matching your search.
                </div>
              ) : (
                <div className="space-y-3">
                  {groupedByOwner.map(([owner, ownerRepos]) => {
                    const orgAllowed = allowedOrgs.includes(owner.toLowerCase());
                    return (
                      <div
                        key={owner}
                        className="gb-inset overflow-hidden rounded-2xl"
                      >
                        {/* Organisation / Account Header */}
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-900/60 px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <Building2 className="h-4 w-4 text-indigo-400" />
                            <span className="gb-text-primary text-xs font-extrabold">
                              {owner}
                            </span>
                            <span className="gb-text-muted text-[10px]">
                              ({ownerRepos.length} repo
                              {ownerRepos.length === 1 ? "" : "s"})
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => toggleOrg(owner)}
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-[11px] font-bold transition ${
                              orgAllowed
                                ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-300"
                                : "border-slate-700 bg-slate-950 text-slate-300 hover:border-indigo-500"
                            }`}
                          >
                            {orgAllowed && <Check className="h-3 w-3" />}
                            {orgAllowed
                              ? `All of ${owner} Allowed`
                              : `Allow All in ${owner}`}
                          </button>
                        </div>

                        {/* Individual Repos */}
                        <div className="grid grid-cols-1 gap-1.5 p-3 sm:grid-cols-2">
                          {ownerRepos.map((r) => {
                            const repoAllowed =
                              orgAllowed ||
                              allowedRepos.includes(r.fullName.toLowerCase());
                            return (
                              <button
                                key={r.id}
                                type="button"
                                disabled={orgAllowed}
                                onClick={() => toggleRepo(r.fullName)}
                                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${
                                  repoAllowed
                                    ? "border-emerald-500/45 bg-emerald-500/10"
                                    : "border-slate-800 bg-slate-950/60 hover:border-indigo-500/50"
                                } disabled:opacity-75`}
                              >
                                <div className="flex min-w-0 items-center gap-2">
                                  {r.private ? (
                                    <Lock className="h-3 w-3 shrink-0 text-amber-400" />
                                  ) : (
                                    <Globe className="h-3 w-3 shrink-0 text-emerald-400" />
                                  )}
                                  <span className="gb-text-primary truncate font-mono text-[11px] font-semibold">
                                    {r.name}
                                  </span>
                                </div>
                                <span
                                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                    repoAllowed
                                      ? "border-emerald-400 bg-emerald-500 text-zinc-950"
                                      : "border-slate-600"
                                  }`}
                                >
                                  {repoAllowed && <Check className="h-3 w-3" />}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="gb-inset gb-text-secondary rounded-xl px-4 py-2 text-xs font-bold"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-extrabold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Save Access Policy
          </button>
        </div>
      </div>
    </div>
  );
}
