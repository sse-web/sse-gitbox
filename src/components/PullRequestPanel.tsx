"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  GitPullRequest,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { BranchDropdown } from "@/components/BranchDropdown";
import { ShikiCodeEditor } from "@/components/ShikiCodeEditor";
import type { RepoTreeResponse } from "@/lib/types";

interface OpenPrRow {
  number: number;
  title: string;
  draft: boolean;
  htmlUrl: string;
  createdAt: string;
  head: string;
  base: string;
  authorLogin: string | null;
  authorAvatar: string | null;
}

export function PullRequestPanel({
  repoData,
  canWrite,
  initialHeadBranch,
}: {
  repoData: RepoTreeResponse;
  canWrite: boolean;
  initialHeadBranch?: string;
}) {
  const defaultBase = repoData.defaultBranch || "main";
  const otherBranch =
    initialHeadBranch && initialHeadBranch !== defaultBase
      ? initialHeadBranch
      : repoData.branches.find((b) => b !== defaultBase) || repoData.branch;

  const [baseBranch, setBaseBranch] = useState(defaultBase);
  const [headBranch, setHeadBranch] = useState(otherBranch);
  const [prTitle, setPrTitle] = useState("");
  const [prBody, setPrBody] = useState("");
  const [isDraft, setIsDraft] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [modelBadge, setModelBadge] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [createdPr, setCreatedPr] = useState<{
    number: number;
    title: string;
    htmlUrl: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"title" | "body" | null>(null);

  const [openPrs, setOpenPrs] = useState<OpenPrRow[]>([]);
  const [loadingPrs, setLoadingPrs] = useState(true);

  const loadOpenPrs = useCallback(async () => {
    setLoadingPrs(true);
    try {
      const qs = new URLSearchParams({
        owner: repoData.owner,
        repo: repoData.repo,
      });
      const res = await fetch(`/api/github/pull-request?${qs.toString()}`, {
        cache: "no-store",
        credentials: "include",
      });
      if (res.ok) {
        const j = await res.json();
        setOpenPrs((j.pulls || []) as OpenPrRow[]);
      }
    } finally {
      setLoadingPrs(false);
    }
  }, [repoData.owner, repoData.repo]);

  useEffect(() => {
    void loadOpenPrs();
  }, [loadOpenPrs]);

  async function handleGeneratePr() {
    if (baseBranch === headBranch) {
      setError("Pick two different branches (base and compare/head).");
      return;
    }
    setGenerating(true);
    setError(null);
    setCreatedPr(null);
    try {
      const res = await fetch("/api/ai/pr-message", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: repoData.owner,
          repo: repoData.repo,
          base: baseBranch,
          head: headBranch,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || "Could not generate PR title & description.");
        return;
      }
      setPrTitle(String(j.title || ""));
      setPrBody(String(j.description || ""));
      setModelBadge(
        j.fallback
          ? "Smart Summary (add GEMINI_API_KEY for AI)"
          : `${j.model} · ${j.commitsCount} commits, ${j.filesCount} files (+${j.totalAdditions}/-${j.totalDeletions})`
      );
    } catch {
      setError("Network error while generating PR message.");
    } finally {
      setGenerating(false);
    }
  }

  async function handleCreatePr() {
    if (!prTitle.trim()) {
      setError("Enter or generate a Pull Request title first.");
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/github/pull-request", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: repoData.owner,
          repo: repoData.repo,
          base: baseBranch,
          head: headBranch,
          title: prTitle.trim(),
          body: prBody,
          draft: isDraft,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || "Could not create Pull Request.");
        return;
      }
      setCreatedPr({
        number: Number(j.number || 0),
        title: String(j.title || prTitle),
        htmlUrl: String(j.htmlUrl || ""),
      });
      await loadOpenPrs();
    } catch {
      setError("Network error while creating Pull Request.");
    } finally {
      setCreating(false);
    }
  }

  async function copyVal(kind: "title" | "body", val: string) {
    try {
      await navigator.clipboard.writeText(val);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      /* ignore */
    }
  }

  const githubPrefilledUrl = `https://github.com/${repoData.owner}/${
    repoData.repo
  }/compare/${encodeURIComponent(baseBranch)}...${encodeURIComponent(
    headBranch
  )}?expand=1${prTitle.trim() ? `&title=${encodeURIComponent(prTitle.trim())}` : ""}${
    prBody.trim() ? `&body=${encodeURIComponent(prBody.trim().slice(0, 2000))}` : ""
  }`;

  return (
    <div className="space-y-5">
      <section className="gb-card space-y-4 rounded-3xl p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="gb-text-primary flex items-center gap-2 text-base font-black sm:text-lg">
                <GitPullRequest className="h-5 w-5 text-blue-400" />
                AI Pull Request Generator
              </h2>
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-400">
                Unlimited
              </span>
            </div>
            <p className="gb-text-muted mt-1 text-xs">
              Compare any two branches, generate a review-ready PR title &amp;
              Markdown description from real Git diffs, and open the PR on
              GitHub in one click.
            </p>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-400">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {createdPr && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 p-4 text-xs text-emerald-300">
            <span className="flex items-center gap-2 font-bold">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              Created Pull Request #{createdPr.number}: {createdPr.title}
            </span>
            <a
              href={createdPr.htmlUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-extrabold underline"
            >
              Open PR on GitHub
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
          <div className="sm:col-span-4">
            <label className="gb-text-secondary mb-1 block text-xs font-bold">
              Base Branch (into)
            </label>
            <BranchDropdown
              branches={repoData.branches}
              activeBranch={baseBranch}
              defaultBranch={repoData.defaultBranch}
              onSelect={setBaseBranch}
            />
          </div>

          <div className="sm:col-span-4">
            <label className="gb-text-secondary mb-1 block text-xs font-bold">
              Compare / Head Branch (from)
            </label>
            <BranchDropdown
              branches={repoData.branches}
              activeBranch={headBranch}
              defaultBranch={repoData.defaultBranch}
              onSelect={setHeadBranch}
            />
          </div>

          <div className="sm:col-span-4">
            <button
              type="button"
              disabled={generating || baseBranch === headBranch}
              onClick={() => void handleGeneratePr()}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-blue-600/25 transition hover:bg-blue-500 disabled:opacity-45"
            >
              {generating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {generating ? "Analyzing Branch Diff..." : "Generate PR with AI"}
            </button>
          </div>
        </div>

        {repoData.branches.length < 2 && (
          <div className="gb-inset rounded-2xl p-3 text-xs text-amber-400">
            This repository currently has only 1 branch (<code>{defaultBase}</code>).
            Create a feature or <code>sse-gitbox</code> branch first via{" "}
            <strong>Upload Steps</strong> to compare and open a Pull Request.
          </div>
        )}

        <div className="space-y-3 pt-1">
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <label className="gb-text-secondary text-xs font-bold">
                Pull Request Title
              </label>
              <div className="flex items-center gap-2">
                {modelBadge && (
                  <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-400">
                    {modelBadge}
                  </span>
                )}
                {prTitle.trim() && (
                  <button
                    type="button"
                    onClick={() => void copyVal("title", prTitle)}
                    className="gb-inset gb-text-secondary inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-bold"
                  >
                    {copied === "title" ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    Copy
                  </button>
                )}
              </div>
            </div>
            <input
              value={prTitle}
              onChange={(e) => setPrTitle(e.target.value)}
              placeholder="feat: summarize this pull request..."
              className="gb-input w-full rounded-xl px-3.5 py-2.5 text-xs font-semibold"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label className="gb-text-secondary text-xs font-bold">
                Pull Request Description (Markdown)
              </label>
              {prBody.trim() && (
                <button
                  type="button"
                  onClick={() => void copyVal("body", prBody)}
                  className="gb-inset gb-text-secondary inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-bold"
                >
                  {copied === "body" ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                  Copy Markdown
                </button>
              )}
            </div>
            <ShikiCodeEditor
              value={prBody}
              filePath="PULL_REQUEST.md"
              minHeight={230}
              disabled={creating}
              placeholder="Click Generate PR with AI or write your PR summary..."
              onChange={setPrBody}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="gb-text-secondary flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={isDraft}
                onChange={(e) => setIsDraft(e.target.checked)}
                className="h-4 w-4 accent-blue-500"
              />
              Create as Draft Pull Request
            </label>

            <div className="flex flex-wrap items-center gap-2">
              {baseBranch !== headBranch && (
                <a
                  href={githubPrefilledUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="gb-inset gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold hover:border-blue-500 hover:text-blue-400"
                >
                  Open on GitHub
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}

              {canWrite && (
                <button
                  type="button"
                  disabled={
                    creating || !prTitle.trim() || baseBranch === headBranch
                  }
                  onClick={() => void handleCreatePr()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-emerald-600/25 transition hover:bg-emerald-500 disabled:opacity-45"
                >
                  {creating ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <GitPullRequest className="h-4 w-4" />
                  )}
                  {creating ? "Creating PR..." : "Create Pull Request"}
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="gb-text-primary flex items-center gap-2 text-sm font-black">
            <GitPullRequest className="h-4 w-4 text-emerald-400" />
            Open Pull Requests ({openPrs.length})
          </h3>
          <button
            type="button"
            disabled={loadingPrs}
            onClick={() => void loadOpenPrs()}
            className="gb-inset gb-text-secondary inline-flex h-8 w-8 items-center justify-center rounded-xl hover:border-blue-500"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loadingPrs ? "animate-spin" : ""}`}
            />
          </button>
        </div>

        {loadingPrs ? (
          <div className="gb-card py-10 text-center text-xs text-slate-400">
            Loading open pull requests...
          </div>
        ) : openPrs.length === 0 ? (
          <div className="gb-card rounded-2xl p-8 text-center text-xs text-slate-400">
            No open pull requests on{" "}
            <code>
              {repoData.owner}/{repoData.repo}
            </code>
            .
          </div>
        ) : (
          <div className="gb-card gb-divider divide-y overflow-hidden rounded-2xl">
            {openPrs.map((pr) => (
              <a
                key={pr.number}
                href={pr.htmlUrl}
                target="_blank"
                rel="noreferrer"
                className="gb-row flex items-center justify-between gap-3 px-4 py-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-emerald-400">
                      #{pr.number}
                    </span>
                    <span className="gb-text-primary truncate font-extrabold">
                      {pr.title}
                    </span>
                    {pr.draft && (
                      <span className="rounded-full bg-slate-500/20 px-2 py-0.5 text-[9px] font-bold text-slate-400">
                        Draft
                      </span>
                    )}
                  </div>
                  <div className="gb-text-muted mt-0.5 font-mono text-[10px]">
                    {pr.head} → {pr.base}
                    {pr.authorLogin ? ` · by @${pr.authorLogin}` : ""}
                  </div>
                </div>
                <ExternalLink className="gb-text-muted h-3.5 w-3.5 shrink-0" />
              </a>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
