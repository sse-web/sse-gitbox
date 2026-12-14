"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Code2,
  ExternalLink,
  KeyRound,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  UserPlus,
  X,
  Zap,
} from "lucide-react";
import { ShikiCodeEditor } from "@/components/ShikiCodeEditor";
import { normalizeWorkflowFilename } from "@/lib/action-constants";
import type {
  CommitCoAuthor,
  DetectedRepoActionRecommendation,
  RepoActionsDetectResponse,
  RepoTreeResponse,
} from "@/lib/types";

export function RepoActionsPanel({
  repoData,
  canWrite,
  onInstalled,
}: {
  repoData: RepoTreeResponse;
  canWrite: boolean;
  onInstalled?: () => void;
}) {
  const [data, setData] = useState<RepoActionsDetectResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selectedSlugs, setSelectedSlugs] = useState<Set<string>>(
    () => new Set()
  );

  // Customize single action modal state
  const [editingItem, setEditingItem] =
    useState<DetectedRepoActionRecommendation | null>(null);
  const [customFilename, setCustomFilename] = useState("");
  const [customYaml, setCustomYaml] = useState("");
  const [commitTitle, setCommitTitle] = useState("");

  // Optional Co-Authors for workflow commit
  const [coAuthors, setCoAuthors] = useState<CommitCoAuthor[]>([]);
  const [caOpen, setCaOpen] = useState(false);
  const [caName, setCaName] = useState("");
  const [caEmail, setCaEmail] = useState("");

  const [installing, setInstalling] = useState(false);
  const [installSuccess, setInstallSuccess] = useState<{
    commitUrl: string;
    commitSha: string;
    installedPaths: string[];
  } | null>(null);

  const paths = useMemo(
    () => repoData.items.filter((i) => i.type === "blob").map((i) => i.path),
    [repoData.items]
  );

  const loadDetection = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/github/actions/detect", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: repoData.owner,
          repo: repoData.repo,
          branch: repoData.branch,
          paths,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || "Could not analyze repository stack.");
        return;
      }
      setData(j as RepoActionsDetectResponse);
    } catch {
      setError("Network error while analyzing repository.");
    } finally {
      setLoading(false);
    }
  }, [repoData.owner, repoData.repo, repoData.branch, paths]);

  useEffect(() => {
    void loadDetection();
  }, [loadDetection]);

  function toggleSlug(slug: string) {
    setSelectedSlugs((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  }

  function openCustomize(item: DetectedRepoActionRecommendation) {
    setEditingItem(item);
    setCustomFilename(item.action.filename);
    setCustomYaml(item.action.yaml);
    setCommitTitle(`ci: add ${item.action.name} workflow`);
    setError(null);
  }

  function addCoAuthor() {
    const name = caName.trim().replace(/[<>\r\n]+/g, "");
    let email = caEmail.trim().replace(/[<>\r\n\s]+/g, "");
    if (email.startsWith("@") && email.length > 1 && !email.includes(".", 1)) {
      email = `${email.slice(1)}@users.noreply.github.com`;
    }
    if (!name || !email.includes("@")) return;
    if (coAuthors.some((c) => c.email.toLowerCase() === email.toLowerCase())) {
      return;
    }
    setCoAuthors((prev) => [...prev, { name, email }]);
    setCaName("");
    setCaEmail("");
  }

  async function installFiles(
    files: Array<{ filename: string; yaml: string; actionSlug?: string }>,
    titleOverride?: string
  ) {
    if (!canWrite || files.length === 0) return;
    setInstalling(true);
    setError(null);
    setInstallSuccess(null);
    try {
      const res = await fetch("/api/github/actions/install", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: repoData.owner,
          repo: repoData.repo,
          branch: repoData.branch,
          files,
          commitTitle: titleOverride?.trim() || undefined,
          coAuthors,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || "Could not install workflow action(s).");
        return;
      }
      setInstallSuccess({
        commitUrl: String(j.commitUrl || ""),
        commitSha: String(j.commitSha || ""),
        installedPaths: (j.installedPaths || []) as string[],
      });
      setSelectedSlugs(new Set());
      setEditingItem(null);
      onInstalled?.();
      await loadDetection();
    } catch {
      setError("Network error while pushing workflow commit.");
    } finally {
      setInstalling(false);
    }
  }

  const filteredRecs = useMemo(() => {
    const list = data?.recommendations || [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (r) =>
        r.action.name.toLowerCase().includes(q) ||
        r.action.filename.toLowerCase().includes(q) ||
        r.action.description.toLowerCase().includes(q) ||
        r.action.languages.some((l) => l.toLowerCase().includes(q)) ||
        r.reasons.some((x) => x.toLowerCase().includes(q))
    );
  }, [data, query]);

  const recommendedList = useMemo(
    () => filteredRecs.filter((r) => r.recommended),
    [filteredRecs]
  );
  const otherList = useMemo(
    () => filteredRecs.filter((r) => !r.recommended),
    [filteredRecs]
  );

  const selectedItems = useMemo(
    () =>
      (data?.recommendations || []).filter((r) =>
        selectedSlugs.has(r.action.slug)
      ),
    [data, selectedSlugs]
  );

  function renderActionCard(item: DetectedRepoActionRecommendation) {
    const { action, reasons, installed } = item;
    const isChecked = selectedSlugs.has(action.slug);

    return (
      <div
        key={action.slug}
        className={`gb-inset flex flex-col justify-between gap-3 rounded-2xl border p-4 transition ${
          isChecked
            ? "border-blue-500 bg-blue-500/10"
            : "hover:border-blue-500/45"
        }`}
      >
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-start gap-2.5">
              {canWrite && (
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => toggleSlug(action.slug)}
                  aria-label={`Select ${action.name}`}
                  className="mt-1 h-4 w-4 cursor-pointer accent-blue-500"
                />
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: action.accent }}
                  />
                  <h4 className="gb-text-primary truncate text-xs font-black sm:text-sm">
                    {action.name}
                  </h4>
                  {installed && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9px] font-extrabold text-emerald-400">
                      <Check className="h-2.5 w-2.5" />
                      Installed
                    </span>
                  )}
                </div>
                <code className="gb-text-muted block truncate font-mono text-[10px]">
                  .github/workflows/{action.filename}
                </code>
              </div>
            </div>
          </div>

          <p className="gb-text-secondary line-clamp-2 text-[11.5px] leading-relaxed">
            {action.description}
          </p>

          {/* Match Reasons + Languages + Required Secrets */}
          <div className="flex flex-wrap gap-1.5">
            {reasons.map((r) => (
              <span
                key={r}
                className="inline-flex items-center gap-1 rounded-md border border-blue-500/30 bg-blue-500/12 px-2 py-0.5 text-[10px] font-bold text-blue-400"
              >
                <Sparkles className="h-2.5 w-2.5" />
                {r}
              </span>
            ))}
            {action.languages.slice(0, 3).map((l) => (
              <span
                key={l}
                className="gb-card gb-text-muted rounded-md px-2 py-0.5 text-[10px] font-semibold"
              >
                {l}
              </span>
            ))}
            {action.requiredSecrets.length > 0 && (
              <span
                title={`Required GitHub Secrets: ${action.requiredSecrets.join(", ")}`}
                className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-400"
              >
                <KeyRound className="h-2.5 w-2.5" />
                {action.requiredSecrets.length} secret
                {action.requiredSecrets.length === 1 ? "" : "s"}
              </span>
            )}
          </div>
        </div>

        <div className="gb-divider flex flex-wrap items-center justify-end gap-1.5 border-t pt-2.5">
          <button
            type="button"
            onClick={() => openCustomize(item)}
            className="gb-card gb-text-primary inline-flex cursor-pointer items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-bold hover:border-blue-500"
          >
            <Code2 className="h-3.5 w-3.5 text-blue-400" />
            {canWrite ? "Customize & Add" : "Preview YAML"}
          </button>

          {canWrite && (
            <button
              type="button"
              disabled={installing}
              onClick={() =>
                void installFiles(
                  [
                    {
                      filename: action.filename,
                      yaml: action.yaml,
                      actionSlug: action.slug,
                    },
                  ],
                  `ci: add ${action.name} (${action.filename})`
                )
              }
              className="inline-flex cursor-pointer items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-extrabold text-white transition hover:bg-emerald-500 disabled:opacity-45"
            >
              <Plus className="h-3.5 w-3.5" />
              {installed ? "Update" : "Quick Add"}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Detected Stack Box */}
      <section className="gb-card space-y-4 rounded-3xl p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <h2 className="gb-text-primary flex items-center gap-2 text-base font-black sm:text-lg">
              <Zap className="h-5 w-5 text-blue-400" />
              Predefined Actions Add Box
            </h2>
            <p className="gb-text-muted mt-1 text-xs leading-relaxed">
              Automatically inspects{" "}
              <code>
                {repoData.owner}/{repoData.repo}
              </code>{" "}
              for React Native, Kotlin, Vercel, Next.js, Python, and Changelog
              files to recommend ready-to-push GitHub Actions into{" "}
              <code>.github/workflows/</code>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadDetection()}
              className="gb-inset gb-text-secondary inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold hover:border-blue-500"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              Re-scan Repo
            </button>
            <Link
              href="/actions"
              className="gb-inset gb-text-primary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold hover:border-blue-500"
            >
              <Layers className="h-3.5 w-3.5 text-blue-400" />
              Actions Dashboard
            </Link>
            <Link
              href="/actions/new"
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-blue-500"
            >
              <Plus className="h-3.5 w-3.5" />
              New / Recommend Action
            </Link>
          </div>
        </div>

        {/* Detected Stack & Installed Workflows Summary */}
        {data && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="gb-inset space-y-1.5 rounded-2xl p-3.5">
              <div className="gb-text-muted text-[10px] font-bold uppercase tracking-wider">
                Detected Stack &amp; Languages
              </div>
              <div className="flex flex-wrap gap-1.5">
                {data.detectedLanguages.length === 0 ? (
                  <span className="gb-text-muted text-xs">
                    General repository
                  </span>
                ) : (
                  data.detectedLanguages.map((lang) => (
                    <span
                      key={lang}
                      className="rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-bold text-emerald-400"
                    >
                      {lang}
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className="gb-inset space-y-1.5 rounded-2xl p-3.5">
              <div className="gb-text-muted text-[10px] font-bold uppercase tracking-wider">
                Installed in .github/workflows/ ({data.installedWorkflows.length})
              </div>
              <div className="flex flex-wrap gap-1.5">
                {data.installedWorkflows.length === 0 ? (
                  <span className="gb-text-muted text-xs">
                    No workflows yet — pick any below to add!
                  </span>
                ) : (
                  data.installedWorkflows.map((wf) => (
                    <span
                      key={wf}
                      className="rounded-lg bg-blue-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-blue-400"
                    >
                      {wf}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-400">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {installSuccess && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 p-4 text-xs text-emerald-300">
            <span className="flex items-center gap-2 font-bold">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              Added {installSuccess.installedPaths.length} workflow
              {installSuccess.installedPaths.length === 1 ? "" : "s"} to{" "}
              <code>{repoData.branch}</code>!
            </span>
            <a
              href={installSuccess.commitUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-extrabold underline"
            >
              View Commit ({installSuccess.commitSha.slice(0, 7)})
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}

        {/* Search + Batch Install Bar */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-sm">
            <Search className="gb-text-muted pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter predefined actions..."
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

          {canWrite && selectedItems.length > 0 && (
            <button
              type="button"
              disabled={installing}
              onClick={() =>
                void installFiles(
                  selectedItems.map((it) => ({
                    filename: it.action.filename,
                    yaml: it.action.yaml,
                    actionSlug: it.action.slug,
                  }))
                )
              }
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-500 disabled:opacity-45"
            >
              {installing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Zap className="h-4 w-4" />
              )}
              Add {selectedItems.length} Selected Action
              {selectedItems.length === 1 ? "" : "s"} to {repoData.branch}
            </button>
          )}
        </div>
      </section>

      {/* Recommended Actions Section */}
      {loading && !data ? (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="gb-card h-40 animate-pulse rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          <section className="space-y-3">
            <h3 className="gb-text-primary flex items-center gap-2 text-sm font-black">
              <Sparkles className="h-4 w-4 text-emerald-400" />
              Recommended for {repoData.repo} ({recommendedList.length})
            </h3>
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {recommendedList.map(renderActionCard)}
            </div>
          </section>

          {otherList.length > 0 && (
            <section className="space-y-3">
              <h3 className="gb-text-secondary flex items-center gap-2 text-sm font-black">
                <Layers className="h-4 w-4 text-blue-400" />
                All Other Predefined Actions ({otherList.length})
              </h3>
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                {otherList.map(renderActionCard)}
              </div>
            </section>
          )}
        </>
      )}

      {/* Customize & Add Modal with Shiki Editor */}
      {editingItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-4"
          onClick={() => setEditingItem(null)}
        >
          <div
            className="gb-card max-h-[92vh] w-full max-w-4xl space-y-4 overflow-y-auto rounded-3xl p-5 shadow-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="gb-text-primary text-base font-black">
                  {editingItem.action.name}
                </h3>
                <p className="gb-text-muted mt-0.5 text-xs">
                  {editingItem.action.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="gb-inset gb-text-secondary flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {editingItem.action.requiredSecrets.length > 0 && (
              <div className="gb-inset flex flex-wrap items-center gap-1.5 rounded-2xl p-3 text-xs">
                <span className="inline-flex items-center gap-1 font-bold text-amber-400">
                  <KeyRound className="h-3.5 w-3.5" />
                  Required GitHub Secrets:
                </span>
                {editingItem.action.requiredSecrets.map((s) => (
                  <code
                    key={s}
                    className="rounded bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-400"
                  >
                    {s}
                  </code>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="gb-text-secondary mb-1 block text-xs font-bold">
                  Workflow Filename (.github/workflows/...)
                </label>
                <input
                  value={customFilename}
                  disabled={!canWrite}
                  onChange={(e) => setCustomFilename(e.target.value)}
                  className="gb-input w-full rounded-xl px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="gb-text-secondary mb-1 block text-xs font-bold">
                  Commit Title
                </label>
                <input
                  value={commitTitle}
                  disabled={!canWrite}
                  onChange={(e) => setCommitTitle(e.target.value)}
                  className="gb-input w-full rounded-xl px-3 py-2 text-xs font-semibold"
                />
              </div>
            </div>

            <ShikiCodeEditor
              value={customYaml}
              filePath={normalizeWorkflowFilename(customFilename, "workflow")}
              minHeight={320}
              disabled={!canWrite || installing}
              onChange={setCustomYaml}
            />

            {canWrite && (
              <div className="gb-inset space-y-2 rounded-2xl p-3 text-xs">
                <button
                  type="button"
                  onClick={() => setCaOpen((v) => !v)}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-bold text-emerald-400 hover:underline"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Co-Authors (optional · {coAuthors.length})
                </button>
                {coAuthors.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {coAuthors.map((ca) => (
                      <span
                        key={ca.email}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300"
                      >
                        {ca.name} &lt;{ca.email}&gt;
                        <button
                          type="button"
                          onClick={() =>
                            setCoAuthors((prev) =>
                              prev.filter((x) => x.email !== ca.email)
                            )
                          }
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                {caOpen && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <input
                      value={caName}
                      onChange={(e) => setCaName(e.target.value)}
                      placeholder="Name"
                      className="gb-input rounded-xl px-3 py-1.5 text-xs sm:col-span-4"
                    />
                    <input
                      value={caEmail}
                      onChange={(e) => setCaEmail(e.target.value)}
                      placeholder="email or @github-user"
                      className="gb-input rounded-xl px-3 py-1.5 font-mono text-xs sm:col-span-6"
                    />
                    <button
                      type="button"
                      onClick={addCoAuthor}
                      className="cursor-pointer rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-extrabold text-white sm:col-span-2"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="gb-inset gb-text-secondary cursor-pointer rounded-xl px-4 py-2 text-xs font-bold"
              >
                Close
              </button>
              {canWrite && (
                <button
                  type="button"
                  disabled={installing || !customYaml.trim()}
                  onClick={() =>
                    void installFiles(
                      [
                        {
                          filename: customFilename,
                          yaml: customYaml,
                          actionSlug: editingItem.action.slug,
                        },
                      ],
                      commitTitle
                    )
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-500 disabled:opacity-45"
                >
                  {installing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Zap className="h-4 w-4" />
                  )}
                  {installing
                    ? "Pushing Workflow..."
                    : `Commit to ${repoData.branch}`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
