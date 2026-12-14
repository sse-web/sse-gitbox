"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Edit3,
  KeyRound,
  Plus,
  Search,
  Sparkles,
  ThumbsUp,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { useGitBoxAuth } from "@/components/AuthProvider";
import { ShikiCodeEditor } from "@/components/ShikiCodeEditor";
import { ACTION_CATEGORIES } from "@/lib/action-constants";
import type { WorkflowActionTemplate } from "@/lib/types";

function ActionsDashboardInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const { auth } = useGitBoxAuth();
  const isAdmin = Boolean(auth?.isAdmin);
  const viewerSub = auth?.sseUser?.sub || null;

  const rawTab = sp.get("tab");
  const urlTab: "approved" | "recommended" | "all" =
    rawTab === "recommended"
      ? "recommended"
      : rawTab === "all"
        ? "all"
        : "approved";
  const [tab, setTab] = useState<"approved" | "recommended" | "all">(urlTab);

  useEffect(() => {
    setTab(urlTab);
  }, [urlTab]);

  function selectActionsTab(nextTab: "approved" | "recommended" | "all") {
    setTab(nextTab);
    const qs = new URLSearchParams();
    if (nextTab !== "approved") qs.set("tab", nextTab);
    const qStr = qs.toString() ? `?${qs.toString()}` : "";
    router.replace(`/actions${qStr}`, { scroll: false });
  }
  const [actions, setActions] = useState<WorkflowActionTemplate[]>([]);
  const [languages, setLanguages] = useState<string[]>([]);
  const [counts, setCounts] = useState({ total: 0, approved: 0, recommended: 0 });
  const [loading, setLoading] = useState(true);

  const [categoryFilter, setCategoryFilter] = useState("all");
  const [langFilter, setLangFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [previewAction, setPreviewAction] =
    useState<WorkflowActionTemplate | null>(null);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3200);
  };

  const loadActions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (tab !== "all") qs.set("status", tab);
      if (categoryFilter !== "all") qs.set("category", categoryFilter);
      if (langFilter !== "all") qs.set("language", langFilter);
      if (query.trim()) qs.set("q", query.trim());

      const res = await fetch(`/api/actions?${qs.toString()}`, {
        cache: "no-store",
        credentials: "include",
      });
      if (res.ok) {
        const d = await res.json();
        setActions((d.actions || []) as WorkflowActionTemplate[]);
        if (Array.isArray(d.languages)) setLanguages(d.languages as string[]);
        if (d.counts) setCounts(d.counts);
      } else {
        setError("Could not load GitHub Actions catalog.");
      }
    } catch {
      setError("Network error while loading actions.");
    } finally {
      setLoading(false);
    }
  }, [tab, categoryFilter, langFilter, query]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadActions();
    }, 120);
    return () => window.clearTimeout(t);
  }, [loadActions]);

  async function copyYaml(item: WorkflowActionTemplate) {
    try {
      await navigator.clipboard.writeText(item.yaml);
      setCopiedSlug(item.slug);
      window.setTimeout(() => setCopiedSlug(null), 1600);
    } catch {
      /* ignore */
    }
  }

  async function toggleUpvote(item: WorkflowActionTemplate) {
    if (!auth?.loggedIn) {
      setError("Sign in with SSE Accounts to upvote recommended actions.");
      return;
    }
    setBusySlug(item.slug);
    try {
      const res = await fetch(`/api/actions/${encodeURIComponent(item.slug)}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "upvote" }),
      });
      const j = await res.json();
      if (res.ok && j.action) {
        setActions((prev) =>
          prev.map((a) => (a.slug === item.slug ? j.action : a))
        );
      } else if (!res.ok) {
        setError(j.error || "Could not update vote.");
      }
    } finally {
      setBusySlug(null);
    }
  }

  async function toggleApprove(
    item: WorkflowActionTemplate,
    op: "approve" | "unapprove"
  ) {
    setBusySlug(item.slug);
    try {
      const res = await fetch(`/api/actions/${encodeURIComponent(item.slug)}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: op }),
      });
      if (res.ok) {
        flash(
          op === "approve"
            ? `Approved "${item.name}" into Predefined Actions!`
            : `Moved "${item.name}" back to Recommendations.`
        );
        await loadActions();
      }
    } finally {
      setBusySlug(null);
    }
  }

  async function deleteAction(item: WorkflowActionTemplate) {
    if (!confirm(`Delete action "${item.name}"?`)) return;
    setBusySlug(item.slug);
    try {
      const res = await fetch(`/api/actions/${encodeURIComponent(item.slug)}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (res.ok) {
        flash(`Deleted "${item.name}".`);
        await loadActions();
      }
    } finally {
      setBusySlug(null);
    }
  }

  const categoryMap = useMemo(
    () =>
      ACTION_CATEGORIES.reduce(
        (acc, c) => {
          acc[c.id] = c;
          return acc;
        },
        {} as Record<string, { label: string; accent: string }>
      ),
    []
  );

  return (
    <main className="mx-auto w-full max-w-7xl space-y-6 px-4 pb-16 pt-6 sm:px-6 lg:px-8">
      {/* Header Banner */}
      <section className="gb-card space-y-5 rounded-3xl p-6 sm:p-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="max-w-2xl space-y-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/35 bg-blue-500/10 px-3 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-blue-400">
              <Zap className="h-3 w-3" />
              SSE GitBox · Actions Dashboard
            </span>
            <h1 className="gb-text-primary text-2xl font-black tracking-tight sm:text-3xl">
              Predefined GitHub Actions &amp; Community Library
            </h1>
            <p className="gb-text-secondary text-xs leading-relaxed sm:text-sm">
              Create reusable CI/CD, Android Builder, Keystore Generator,
              Vercel Deploy, Changelog, and Release workflows with target
              languages &amp; auto-detection rules. Any user can also recommend
              new actions!
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {auth?.loggedIn && !isAdmin && (
              <Link
                href="/actions/new?mode=recommend"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-emerald-600/20 hover:bg-emerald-500"
              >
                <Sparkles className="h-4 w-4" />
                Recommend an Action
              </Link>
            )}
            {isAdmin && (
              <>
                <Link
                  href="/actions/new?mode=recommend"
                  className="gb-inset gb-text-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold hover:border-emerald-500"
                >
                  <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                  Recommend
                </Link>
                <Link
                  href="/actions/new"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-blue-600/25 hover:bg-blue-500"
                >
                  <Plus className="h-4 w-4" />
                  Create New Action
                </Link>
              </>
            )}
            {!auth?.loggedIn && (
              <Link
                href="/sign-in?next=/actions/new"
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-blue-500"
              >
                <Plus className="h-4 w-4" />
                Sign In to Recommend Action
              </Link>
            )}
          </div>
        </div>

        {/* KPI & Tabs */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="gb-inset inline-flex flex-wrap gap-1 rounded-2xl p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => selectActionsTab("approved")}
              className={`cursor-pointer rounded-xl px-3.5 py-1.5 transition ${
                tab === "approved"
                  ? "bg-blue-600 text-white"
                  : "gb-text-muted hover:text-blue-400"
              }`}
            >
              Predefined Actions ({counts.approved})
            </button>
            <button
              type="button"
              onClick={() => selectActionsTab("recommended")}
              className={`cursor-pointer rounded-xl px-3.5 py-1.5 transition ${
                tab === "recommended"
                  ? "bg-emerald-600 text-white"
                  : "gb-text-muted hover:text-emerald-400"
              }`}
            >
              User Recommendations ({counts.recommended})
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => selectActionsTab("all")}
                className={`cursor-pointer rounded-xl px-3.5 py-1.5 transition ${
                  tab === "all"
                    ? "bg-blue-600 text-white"
                    : "gb-text-muted hover:text-blue-400"
                }`}
              >
                All ({counts.total})
              </button>
            )}
          </div>

          <div className="relative sm:w-72">
            <Search className="gb-text-muted pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search actions, languages, files..."
              className="gb-input w-full rounded-xl py-2 pl-8 pr-8 text-xs"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="gb-text-muted absolute right-2.5 top-2 p-0.5"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Category & Language Filter Pills */}
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="gb-text-muted text-[10px] font-bold uppercase tracking-wider">
              Category:
            </span>
            <button
              type="button"
              onClick={() => setCategoryFilter("all")}
              className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                categoryFilter === "all"
                  ? "border-blue-500 bg-blue-500/15 text-blue-400"
                  : "gb-inset gb-text-muted hover:text-blue-400"
              }`}
            >
              All
            </button>
            {ACTION_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategoryFilter(c.id)}
                className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                  categoryFilter === c.id
                    ? "border-blue-500 bg-blue-500/15 text-blue-400"
                    : "gb-inset gb-text-muted hover:text-blue-400"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          {languages.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="gb-text-muted text-[10px] font-bold uppercase tracking-wider">
                Language:
              </span>
              <button
                type="button"
                onClick={() => setLangFilter("all")}
                className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                  langFilter === "all"
                    ? "border-emerald-500 bg-emerald-500/15 text-emerald-400"
                    : "gb-inset gb-text-muted hover:text-emerald-400"
                }`}
              >
                All
              </button>
              {languages.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLangFilter(l)}
                  className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                    langFilter.toLowerCase() === l.toLowerCase()
                      ? "border-emerald-500 bg-emerald-500/15 text-emerald-400"
                      : "gb-inset gb-text-muted hover:text-emerald-400"
                  }`}
                >
                  {l}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {toast && (
        <div className="gb-card flex items-center gap-2 rounded-2xl border-emerald-500/40 px-4 py-3 text-xs font-bold text-emerald-400">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {toast}
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Actions Grid */}
      {loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="gb-card h-48 animate-pulse rounded-3xl" />
          ))}
        </div>
      ) : actions.length === 0 ? (
        <div className="gb-card rounded-3xl p-10 text-center">
          <Zap className="mx-auto h-9 w-9 text-blue-400" />
          <div className="gb-text-primary mt-3 text-sm font-extrabold">
            {tab === "recommended"
              ? "No Community Action Recommendations Yet"
              : "No Matching Actions Found"}
          </div>
          <p className="gb-text-muted mt-1 text-xs">
            {tab === "recommended"
              ? "Have an idea for a reusable workflow? Recommend it so everyone can upvote and install it."
              : "Try clearing filters or create a new predefined action."}
          </p>
          <Link
            href={tab === "recommended" ? "/actions/new?mode=recommend" : "/actions/new"}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-extrabold text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            {tab === "recommended" ? "Recommend an Action" : "Create New Action"}
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {actions.map((item) => {
            const catMeta = categoryMap[item.category] || {
              label: item.category,
              accent: item.accent,
            };
            const isOwner = Boolean(
              viewerSub && item.createdBy.sub === viewerSub
            );
            const canEditItem = Boolean(
              isAdmin || (isOwner && item.status === "recommended")
            );

            return (
              <div
                key={item.slug}
                className="gb-card flex flex-col justify-between gap-4 rounded-3xl p-5"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: item.accent }}
                        />
                        <h2 className="gb-text-primary truncate text-sm font-black sm:text-base">
                          {item.name}
                        </h2>
                        <span className="gb-inset gb-text-secondary rounded-md px-2 py-0.5 text-[10px] font-bold">
                          {catMeta.label}
                        </span>
                        {item.status === "recommended" && (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-extrabold text-amber-400">
                            User Recommendation
                          </span>
                        )}
                      </div>
                      <code className="gb-text-muted block truncate font-mono text-[11px]">
                        .github/workflows/{item.filename}
                      </code>
                    </div>

                    <button
                      type="button"
                      disabled={busySlug === item.slug}
                      onClick={() => void toggleUpvote(item)}
                      title="Upvote this action"
                      className={`inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-extrabold transition ${
                        item.viewerUpvoted
                          ? "border-emerald-500 bg-emerald-500/15 text-emerald-400"
                          : "gb-inset gb-text-secondary hover:border-emerald-500/50"
                      }`}
                    >
                      <ThumbsUp className="h-3.5 w-3.5" />
                      <span>{item.upvotes}</span>
                    </button>
                  </div>

                  <p className="gb-text-secondary text-xs leading-relaxed">
                    {item.description}
                  </p>

                  {/* Languages */}
                  <div className="flex flex-wrap gap-1.5">
                    {item.languages.map((lang) => (
                      <span
                        key={lang}
                        className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-400"
                      >
                        {lang}
                      </span>
                    ))}
                    {item.requiredSecrets.length > 0 && (
                      <span
                        title={`Secrets: ${item.requiredSecrets.join(", ")}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-400"
                      >
                        <KeyRound className="h-2.5 w-2.5" />
                        {item.requiredSecrets.length} secret
                        {item.requiredSecrets.length === 1 ? "" : "s"}
                      </span>
                    )}
                  </div>

                  {(item.detectPackages.length > 0 ||
                    item.detectFiles.length > 0) && (
                    <div className="gb-text-muted truncate font-mono text-[10px]">
                      Auto-detects:{" "}
                      {[...item.detectPackages, ...item.detectFiles]
                        .slice(0, 5)
                        .join(", ")}
                    </div>
                  )}
                </div>

                {/* Card Footer Actions */}
                <div className="gb-divider flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                  <span className="gb-text-muted text-[10px]">
                    by {item.createdBy.name} · {item.installCount} installs
                  </span>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPreviewAction(item)}
                      className="gb-inset gb-text-primary inline-flex cursor-pointer items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold hover:border-blue-500"
                    >
                      <Code2 className="h-3.5 w-3.5 text-blue-400" />
                      YAML
                    </button>

                    <button
                      type="button"
                      onClick={() => void copyYaml(item)}
                      className="gb-inset gb-text-secondary inline-flex cursor-pointer items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold hover:border-emerald-500"
                    >
                      {copiedSlug === item.slug ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
                          <span className="text-emerald-400">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy
                        </>
                      )}
                    </button>

                    {isAdmin && item.status === "recommended" && (
                      <button
                        type="button"
                        disabled={busySlug === item.slug}
                        onClick={() => void toggleApprove(item, "approve")}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-emerald-500"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Approve
                      </button>
                    )}

                    {canEditItem && (
                      <Link
                        href={`/actions/${encodeURIComponent(item.slug)}/edit`}
                        className="gb-inset gb-text-primary inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold hover:border-blue-500"
                      >
                        <Edit3 className="h-3 w-3 text-blue-400" />
                        Edit
                      </Link>
                    )}

                    {canEditItem && (
                      <button
                        type="button"
                        disabled={busySlug === item.slug}
                        onClick={() => void deleteAction(item)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-bold text-rose-400 hover:bg-rose-500/20"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* YAML Preview Modal */}
      {previewAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setPreviewAction(null)}
        >
          <div
            className="gb-card max-h-[88vh] w-full max-w-3xl space-y-4 overflow-y-auto rounded-3xl p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="gb-text-primary text-base font-black">
                  {previewAction.name}
                </h3>
                <code className="gb-text-muted font-mono text-[11px]">
                  .github/workflows/{previewAction.filename}
                </code>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void copyYaml(previewAction)}
                  className="gb-inset gb-text-primary inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold hover:border-emerald-500"
                >
                  {copiedSlug === previewAction.slug ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  Copy YAML
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewAction(null)}
                  className="gb-inset gb-text-secondary flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {previewAction.requiredSecrets.length > 0 && (
              <div className="gb-inset flex flex-wrap items-center gap-1.5 rounded-2xl p-3 text-xs">
                <span className="font-bold text-amber-400">
                  Required Secrets:
                </span>
                {previewAction.requiredSecrets.map((s) => (
                  <code
                    key={s}
                    className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-400"
                  >
                    {s}
                  </code>
                ))}
              </div>
            )}

            <ShikiCodeEditor
              value={previewAction.yaml}
              filePath={previewAction.filename}
              minHeight={340}
              disabled
              onChange={() => {}}
            />
          </div>
        </div>
      )}
    </main>
  );
}

export default function ActionsDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-7xl px-4 py-8">
          <div className="gb-card h-80 animate-pulse rounded-3xl" />
        </div>
      }
    >
      <ActionsDashboardInner />
    </Suspense>
  );
}
