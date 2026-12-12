"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FileDiff,
  GitCommitHorizontal,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  WrapText,
  X,
} from "lucide-react";
import { SseFileIcon } from "@/components/SseFileIcons";
import type {
  RepoCommitDetail,
  RepoCommitFileDiff,
  RepoCommitSummary,
} from "@/lib/types";

function formatRelativeDate(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toLocaleDateString();
}

function statusPill(status: string) {
  switch (status) {
    case "added":
      return (
        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-emerald-400">
          Added
        </span>
      );
    case "removed":
      return (
        <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-rose-400">
          Removed
        </span>
      );
    case "renamed":
      return (
        <span className="rounded bg-violet-500/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-violet-400">
          Renamed
        </span>
      );
    default:
      return (
        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-amber-400">
          Modified
        </span>
      );
  }
}

function PatchViewer({
  patch,
  wordWrap = false,
}: {
  patch: string;
  wordWrap?: boolean;
}) {
  const rawLines = patch.replace(/\r\n/g, "\n").split("\n");
  let oldNum = 0;
  let newNum = 0;
  const textWrapClass = wordWrap
    ? "min-w-0 flex-1 whitespace-pre-wrap break-all pr-4"
    : "whitespace-pre pr-4";

  return (
    <div className="gb-code-view max-h-[55vh] overflow-auto font-mono text-[11.5px] leading-5">
      <div className={wordWrap ? "w-full" : "min-w-max"}>
        {rawLines.map((line, idx) => {
          const hunkMatch = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
          if (hunkMatch) {
            oldNum = Number(hunkMatch[1]);
            newNum = Number(hunkMatch[2]);
            return (
              <div
                key={idx}
                className="border-y border-blue-500/20 bg-blue-500/12 px-4 py-1 text-[11px] font-bold text-blue-400"
              >
                {line}
              </div>
            );
          }

          if (line.startsWith("+") && !line.startsWith("+++")) {
            const n = newNum++;
            return (
              <div key={idx} className="flex items-stretch bg-emerald-500/15">
                <span className="gb-code-gutter w-10 shrink-0 select-none px-1.5 text-right text-[10px]" />
                <span className="gb-code-gutter w-10 shrink-0 select-none px-1.5 text-right text-[10px]">
                  {n}
                </span>
                <span className="w-5 shrink-0 select-none text-center font-bold text-emerald-400">
                  +
                </span>
                <span className={textWrapClass}>
                  {line.slice(1) || " "}
                </span>
              </div>
            );
          }

          if (line.startsWith("-") && !line.startsWith("---")) {
            const o = oldNum++;
            return (
              <div key={idx} className="flex items-stretch bg-rose-500/15">
                <span className="gb-code-gutter w-10 shrink-0 select-none px-1.5 text-right text-[10px]">
                  {o}
                </span>
                <span className="gb-code-gutter w-10 shrink-0 select-none px-1.5 text-right text-[10px]" />
                <span className="w-5 shrink-0 select-none text-center font-bold text-rose-400">
                  -
                </span>
                <span className={textWrapClass}>
                  {line.slice(1) || " "}
                </span>
              </div>
            );
          }

          const o = oldNum > 0 ? oldNum++ : null;
          const n = newNum > 0 ? newNum++ : null;
          return (
            <div key={idx} className="flex items-stretch">
              <span className="gb-code-gutter w-10 shrink-0 select-none px-1.5 text-right text-[10px]">
                {o ?? ""}
              </span>
              <span className="gb-code-gutter w-10 shrink-0 select-none px-1.5 text-right text-[10px]">
                {n ?? ""}
              </span>
              <span className="w-5 shrink-0 select-none text-center opacity-35">
                {" "}
              </span>
              <span className={textWrapClass}>
                {line.startsWith(" ") ? line.slice(1) || " " : line || " "}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CommitHistoryPanel({
  owner,
  repo,
  branch,
  initialPathFilter = "",
}: {
  owner: string;
  repo: string;
  branch: string;
  initialPathFilter?: string;
}) {
  const [commits, setCommits] = useState<RepoCommitSummary[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pathInput, setPathInput] = useState(initialPathFilter);
  const [activePathFilter, setActivePathFilter] = useState(initialPathFilter);

  const [selectedSha, setSelectedSha] = useState<string | null>(null);
  const [detail, setDetail] = useState<RepoCommitDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [collapsedFiles, setCollapsedFiles] = useState<Record<string, boolean>>(
    {}
  );
  const [copiedSha, setCopiedSha] = useState<string | null>(null);
  const [diffWrap, setDiffWrap] = useState(false);

  const loadCommits = useCallback(
    async (nextPage: number, append: boolean, pathVal: string) => {
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const qs = new URLSearchParams({
          owner,
          repo,
          branch,
          page: String(nextPage),
          per_page: "25",
        });
        if (pathVal.trim()) qs.set("path", pathVal.trim());

        const res = await fetch(`/api/github/commits?${qs.toString()}`, {
          cache: "no-store",
          credentials: "include",
        });
        const j = await res.json();
        if (!res.ok) {
          setError(j.error || "Could not load commit history.");
          return;
        }
        const list = (j.commits || []) as RepoCommitSummary[];
        setCommits((prev) => (append ? [...prev, ...list] : list));
        setPage(nextPage);
        setHasMore(Boolean(j.hasMore));
      } catch {
        setError("Network error while loading commits.");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [owner, repo, branch]
  );

  useEffect(() => {
    setSelectedSha(null);
    setDetail(null);
    void loadCommits(1, false, activePathFilter);
  }, [loadCommits, activePathFilter]);

  async function openCommitDiff(sha: string) {
    setSelectedSha(sha);
    setDetailLoading(true);
    setDetailError(null);
    setCollapsedFiles({});
    try {
      const qs = new URLSearchParams({ owner, repo });
      const res = await fetch(
        `/api/github/commits/${encodeURIComponent(sha)}?${qs.toString()}`,
        { credentials: "include" }
      );
      const j = await res.json();
      if (!res.ok) {
        setDetailError(j.error || "Could not load commit diff.");
        setDetail(null);
        return;
      }
      setDetail(j.commit as RepoCommitDetail);
    } catch {
      setDetailError("Network error while fetching commit diff.");
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  }

  async function copySha(sha: string) {
    try {
      await navigator.clipboard.writeText(sha);
      setCopiedSha(sha);
      window.setTimeout(() => setCopiedSha(null), 1600);
    } catch {
      /* ignore */
    }
  }

  // COMMIT DIFF DETAIL VIEW
  if (selectedSha) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setSelectedSha(null);
              setDetail(null);
              setDetailError(null);
            }}
            className="gb-inset gb-text-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition hover:border-blue-500 hover:text-blue-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Commits
          </button>

          {detail && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDiffWrap((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-bold transition ${
                  diffWrap
                    ? "border-blue-500 bg-blue-500/15 text-blue-400"
                    : "gb-inset gb-text-secondary hover:border-blue-500"
                }`}
              >
                <WrapText className="h-3.5 w-3.5" />
                <span>Wrap</span>
              </button>
              <button
                type="button"
                onClick={() => void copySha(detail.sha)}
                className="gb-inset gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-mono text-xs font-bold hover:border-blue-500"
              >
                {copiedSha === detail.sha ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {detail.shortSha}
              </button>
              <a
                href={detail.htmlUrl}
                target="_blank"
                rel="noreferrer"
                className="gb-inset gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold hover:border-blue-500 hover:text-blue-400"
              >
                GitHub
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}
        </div>

        {detailLoading ? (
          <div className="gb-card flex items-center justify-center gap-2 rounded-3xl py-20 text-xs font-bold text-blue-400">
            <Loader2 className="h-5 w-5 animate-spin" />
            Loading commit diff...
          </div>
        ) : detailError || !detail ? (
          <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-400">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{detailError || "Commit details unavailable."}</span>
          </div>
        ) : (
          <>
            {/* Commit Header Summary */}
            <section className="gb-card space-y-3 rounded-3xl p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 space-y-1.5">
                  <h2 className="gb-text-primary text-base font-black sm:text-lg">
                    {detail.title}
                  </h2>
                  {detail.description && (
                    <pre className="gb-inset gb-text-secondary whitespace-pre-wrap rounded-xl p-3 font-sans text-xs leading-relaxed">
                      {detail.description}
                    </pre>
                  )}
                </div>
              </div>

              <div className="gb-divider flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-xs">
                <div className="flex flex-wrap items-center gap-2.5">
                  {detail.authorAvatar && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={detail.authorAvatar}
                      alt={detail.authorName}
                      className="h-6 w-6 rounded-full object-cover"
                    />
                  )}
                  <span className="gb-text-primary font-bold">
                    {detail.authorName}
                  </span>
                  {detail.authorLogin && (
                    <span className="gb-text-muted font-mono text-[11px]">
                      @{detail.authorLogin}
                    </span>
                  )}
                  <span className="gb-text-muted text-[11px]">
                    committed {formatRelativeDate(detail.date)}
                  </span>
                  {detail.verified && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                      <ShieldCheck className="h-3 w-3" />
                      Verified
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 font-mono text-xs font-bold">
                  <span className="gb-text-muted">
                    {detail.files.length} file
                    {detail.files.length === 1 ? "" : "s"}
                  </span>
                  <span className="text-emerald-400">
                    +{detail.stats.additions}
                  </span>
                  <span className="text-rose-400">
                    -{detail.stats.deletions}
                  </span>
                </div>
              </div>
            </section>

            {/* Per-File Diff Cards */}
            <div className="space-y-3">
              {detail.files.map((f: RepoCommitFileDiff) => {
                const isCollapsed = Boolean(collapsedFiles[f.filename]);
                return (
                  <div
                    key={f.filename}
                    className="gb-card overflow-hidden rounded-2xl"
                  >
                    <div className="gb-divider flex flex-wrap items-center justify-between gap-2 border-b bg-[var(--gb-bg-subtle)] px-3.5 py-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedFiles((prev) => ({
                            ...prev,
                            [f.filename]: !prev[f.filename],
                          }))
                        }
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="gb-text-muted h-4 w-4 shrink-0" />
                        ) : (
                          <ChevronDown className="gb-text-muted h-4 w-4 shrink-0" />
                        )}
                        <SseFileIcon
                          filename={f.filename}
                          className="h-4 w-4 shrink-0"
                        />
                        <code className="gb-text-primary truncate font-mono text-xs font-bold">
                          {f.previousFilename
                            ? `${f.previousFilename} → ${f.filename}`
                            : f.filename}
                        </code>
                      </button>

                      <div className="flex shrink-0 items-center gap-2">
                        {statusPill(f.status)}
                        <span className="font-mono text-[11px] font-bold text-emerald-400">
                          +{f.additions}
                        </span>
                        <span className="font-mono text-[11px] font-bold text-rose-400">
                          -{f.deletions}
                        </span>
                      </div>
                    </div>

                    {!isCollapsed &&
                      (f.patch ? (
                        <PatchViewer patch={f.patch} wordWrap={diffWrap} />
                      ) : (
                        <div className="gb-text-muted px-4 py-6 text-center text-xs">
                          Binary file or diff too large to display inline.
                        </div>
                      ))}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    );
  }

  // COMMIT LIST VIEW
  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="gb-text-primary flex items-center gap-2 text-base font-black">
            <GitCommitHorizontal className="h-5 w-5 text-blue-400" />
            Commit History on <code>{branch}</code>
          </h2>
          <p className="gb-text-muted text-xs">
            Click any commit to inspect its full file list and line-by-line Git
            diff.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setActivePathFilter(pathInput.trim());
            }}
            className="relative flex items-center gap-1.5"
          >
            <div className="relative">
              <Search className="gb-text-muted pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5" />
              <input
                value={pathInput}
                onChange={(e) => setPathInput(e.target.value)}
                placeholder="Filter by file/folder path..."
                className="gb-input w-52 rounded-xl py-1.5 pl-8 pr-7 font-mono text-xs sm:w-64"
              />
              {pathInput && (
                <button
                  type="button"
                  onClick={() => {
                    setPathInput("");
                    setActivePathFilter("");
                  }}
                  className="gb-text-muted absolute right-2 top-2 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-500"
            >
              Filter
            </button>
          </form>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadCommits(1, false, activePathFilter)}
            className="gb-inset gb-text-secondary inline-flex h-8 w-8 items-center justify-center rounded-xl hover:border-blue-500 hover:text-blue-400"
            title="Refresh commits"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="gb-card flex items-center justify-center gap-2 rounded-3xl py-16 text-xs font-bold text-blue-400">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading commits...
        </div>
      ) : commits.length === 0 ? (
        <div className="gb-card rounded-3xl p-10 text-center">
          <GitCommitHorizontal className="mx-auto mb-2 h-8 w-8 text-blue-400" />
          <div className="gb-text-primary text-sm font-extrabold">
            No Commits Found
          </div>
          <p className="gb-text-muted mt-1 text-xs">
            {activePathFilter
              ? `No commits touched "${activePathFilter}" on branch ${branch}.`
              : `No commits exist on branch ${branch} yet.`}
          </p>
        </div>
      ) : (
        <div className="gb-card gb-divider divide-y overflow-hidden rounded-2xl">
          {commits.map((c) => (
            <div
              key={c.sha}
              className="gb-row flex flex-col justify-between gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center"
            >
              <button
                type="button"
                onClick={() => void openCommitDiff(c.sha)}
                className="min-w-0 flex-1 text-left"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="gb-text-primary text-xs font-extrabold hover:text-blue-400 sm:text-[13px]">
                    {c.title}
                  </span>
                  {c.verified && (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-400">
                      <ShieldCheck className="h-2.5 w-2.5" />
                      Verified
                    </span>
                  )}
                </div>

                {c.description && (
                  <p className="gb-text-muted mt-1 line-clamp-1 text-[11px]">
                    {c.description}
                  </p>
                )}

                <div className="gb-text-muted mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                  {c.authorAvatar && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={c.authorAvatar}
                      alt={c.authorName}
                      className="h-4 w-4 rounded-full object-cover"
                    />
                  )}
                  <span className="gb-text-secondary font-semibold">
                    {c.authorName}
                  </span>
                  <span>·</span>
                  <span>{formatRelativeDate(c.date)}</span>
                </div>
              </button>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void openCommitDiff(c.sha)}
                  className="inline-flex items-center gap-1 rounded-xl border border-blue-500/40 bg-blue-600/12 px-2.5 py-1.5 text-[11px] font-extrabold text-blue-400 transition hover:bg-blue-600 hover:text-white"
                >
                  <FileDiff className="h-3.5 w-3.5" />
                  View Diff
                </button>
                <button
                  type="button"
                  onClick={() => void copySha(c.sha)}
                  title="Copy full SHA"
                  className="gb-inset gb-text-secondary inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 font-mono text-[11px] font-bold hover:border-blue-500"
                >
                  {copiedSha === c.sha ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  {c.shortSha}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {hasMore && !loading && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            disabled={loadingMore}
            onClick={() => void loadCommits(page + 1, true, activePathFilter)}
            className="gb-card gb-text-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-bold transition hover:border-blue-500 hover:text-blue-400 disabled:opacity-50"
          >
            {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Load Older Commits
          </button>
        </div>
      )}
    </div>
  );
}
