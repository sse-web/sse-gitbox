"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  GitCommitHorizontal,
  Loader2,
  Lock,
  LogIn,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Sparkles,
  Tag,
  UserPlus,
  X,
} from "lucide-react";
import { ShikiCodeEditor } from "@/components/ShikiCodeEditor";
import { useGitBoxAuth } from "@/components/AuthProvider";
import type {
  AiQuotaStatus,
  CommitCoAuthor,
  ReleaseContextResponse,
} from "@/lib/types";

function formatQuotaLabel(q: AiQuotaStatus): string {
  if (q.unlimited) return "Admin · Unlimited";
  return `${q.remaining}/${q.limit} left today`;
}

export function ReleasePanel({
  owner,
  repo,
  branch,
  canWrite,
  onPublished,
}: {
  owner: string;
  repo: string;
  branch: string;
  canWrite: boolean;
  onPublished?: () => void;
}) {
  const { auth } = useGitBoxAuth();
  const isLoggedIn = Boolean(auth?.loggedIn);

  const [ctx, setCtx] = useState<ReleaseContextResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [requestedTag, setRequestedTag] = useState("");
  const [generatingMode, setGeneratingMode] = useState<
    "both" | "changelog" | null
  >(null);

  const [draftTag, setDraftTag] = useState("");
  const [draftTitle, setDraftTitle] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const [draftChangelogSection, setDraftChangelogSection] = useState("");
  const [draftFullChangelog, setDraftFullChangelog] = useState("");
  const [draftTab, setDraftTab] = useState<"release" | "changelog">("release");
  const [modelBadge, setModelBadge] = useState<string | null>(null);

  const [isDraftRelease, setIsDraftRelease] = useState(false);
  const [isPrerelease, setIsPrerelease] = useState(false);
  const [updateChangelog, setUpdateChangelog] = useState(true);
  const [bumpPackageJson, setBumpPackageJson] = useState(false);
  const [coAuthors, setCoAuthors] = useState<CommitCoAuthor[]>([]);
  const [caOpen, setCaOpen] = useState(false);
  const [caName, setCaName] = useState("");
  const [caEmail, setCaEmail] = useState("");

  const [publishing, setPublishing] = useState(false);
  const [publishResult, setPublishResult] = useState<{
    releaseUrl?: string;
    tagName?: string;
    changelogCommitUrl?: string | null;
    changelogCommitSha?: string | null;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadContext = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ owner, repo, branch });
      const res = await fetch(`/api/github/releases?${qs.toString()}`, {
        cache: "no-store",
        credentials: "include",
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || "Could not load releases.");
        return;
      }
      const data = j as ReleaseContextResponse;
      setCtx(data);
      setRequestedTag((prev) => {
        const validTags = [
          ...(!data.suggestedTags.currentReleased
            ? [data.suggestedTags.current]
            : []),
          data.suggestedTags.patch,
          data.suggestedTags.minor,
          data.suggestedTags.major,
        ];
        return prev && validTags.includes(prev)
          ? prev
          : data.suggestedTags.defaultTag;
      });
    } catch {
      setError("Network error while inspecting previous releases.");
    } finally {
      setLoading(false);
    }
  }, [owner, repo, branch]);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  async function handleGenerate(mode: "both" | "changelog") {
    setGeneratingMode(mode);
    setError(null);
    setPublishResult(null);
    try {
      const res = await fetch("/api/ai/release-notes", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner,
          repo,
          branch,
          mode,
          requestedTag: requestedTag.trim() || undefined,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        if (j.quota) {
          setCtx((prev) =>
            prev
              ? {
                  ...prev,
                  quotas: {
                    ...prev.quotas,
                    [mode === "changelog" ? "changelog" : "release"]: j.quota,
                  },
                }
              : prev
          );
        }
        setError(j.error || "Could not generate release draft.");
        return;
      }

      setDraftTag(String(j.suggestedTag || requestedTag || "v0.1.0"));
      setDraftTitle(String(j.releaseTitle || ""));
      setDraftBody(String(j.releaseBody || ""));
      setDraftChangelogSection(String(j.changelogSection || ""));
      setDraftFullChangelog(String(j.fullChangelogPreview || ""));
      setDraftTab(mode === "changelog" ? "changelog" : "release");
      setModelBadge(
        j.fallback
          ? "Smart Summary (add GEMINI_API_KEY for AI)"
          : `${j.model} · ${j.commitsAnalyzed} commits, ${j.filesAnalyzed} files`
      );
      if (j.quota) {
        setCtx((prev) =>
          prev
            ? {
                ...prev,
                quotas: {
                  ...prev.quotas,
                  [mode === "changelog" ? "changelog" : "release"]: j.quota,
                },
              }
            : prev
        );
      }
    } catch {
      setError("Network error while generating AI release notes.");
    } finally {
      setGeneratingMode(null);
    }
  }

  async function handleApprovePublish(
    action: "publish_release" | "commit_changelog_only"
  ) {
    if (!draftTag.trim()) {
      setError("Enter a release tag (e.g. v1.2.0).");
      return;
    }
    setPublishing(true);
    setError(null);
    try {
      const res = await fetch("/api/github/releases", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner,
          repo,
          branch,
          action,
          tagName: draftTag.trim(),
          releaseTitle: draftTitle.trim() || draftTag.trim(),
          releaseBody: draftBody,
          draft: isDraftRelease,
          prerelease: isPrerelease,
          updateChangelog:
            action === "commit_changelog_only" ? true : updateChangelog,
          fullChangelogContent: draftFullChangelog,
          bumpPackageJson,
          coAuthors,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || "Could not publish release.");
        return;
      }

      setPublishResult({
        releaseUrl: j.release?.htmlUrl,
        tagName: j.release?.tagName || draftTag.trim(),
        changelogCommitUrl: j.changelogCommitUrl || null,
        changelogCommitSha: j.changelogCommitSha || null,
      });
      await loadContext();
      onPublished?.();
    } catch {
      setError("Network error while publishing to GitHub.");
    } finally {
      setPublishing(false);
    }
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      /* ignore */
    }
  }

  function downloadChangelogFile() {
    const content = draftFullChangelog || draftChangelogSection;
    if (!content) return;
    const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "CHANGELOG.md";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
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

  const hasDraft = Boolean(draftTitle || draftBody || draftFullChangelog);

  return (
    <div className="space-y-5">
      <section className="gb-card space-y-4 rounded-3xl p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="gb-text-primary flex items-center gap-2 text-base font-black sm:text-lg">
                <Rocket className="h-5 w-5 text-blue-400" />
                AI Releaser &amp; Changelog Generator
              </h2>
              {ctx?.isAdmin && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-extrabold text-emerald-400">
                  <ShieldCheck className="h-3 w-3" />
                  Admin · Unlimited
                </span>
              )}
            </div>
            <p className="gb-text-muted mt-1 text-xs leading-relaxed">
              Inspects all previous GitHub releases and commits since the last
              tag on <code>{branch}</code>, drafts release notes &amp;{" "}
              <code>CHANGELOG.md</code> with AI, and publishes to GitHub only
              after your approval.
            </p>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadContext()}
            className="gb-inset gb-text-secondary inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl px-3 py-2 text-xs font-bold hover:border-blue-500"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Re-scan Changes
          </button>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-400">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {publishResult && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 p-4 text-xs text-emerald-300">
            <span className="flex items-center gap-2 font-bold">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              {publishResult.releaseUrl
                ? `Published GitHub Release ${publishResult.tagName}!`
                : `Committed CHANGELOG.md (${publishResult.changelogCommitSha?.slice(
                    0,
                    7
                  )})!`}
            </span>
            <div className="flex flex-wrap items-center gap-3">
              {publishResult.changelogCommitUrl && (
                <a
                  href={publishResult.changelogCommitUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-extrabold underline"
                >
                  Changelog Commit
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
              {publishResult.releaseUrl && (
                <a
                  href={publishResult.releaseUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-extrabold underline"
                >
                  View GitHub Release
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          </div>
        )}

        {loading && !ctx ? (
          <div className="flex items-center justify-center gap-2 py-10 text-xs font-bold text-blue-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            Scanning previous releases &amp; commit changes...
          </div>
        ) : ctx ? (
          <>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="gb-inset rounded-2xl p-3">
                <div className="gb-text-muted text-[10px] font-bold uppercase">
                  Latest Release
                </div>
                <div className="gb-text-primary mt-1 truncate font-mono text-sm font-black">
                  {ctx.latestTag || "None yet"}
                </div>
                <div className="gb-text-muted text-[10px]">
                  {ctx.releases.length} release
                  {ctx.releases.length === 1 ? "" : "s"} · {ctx.tags.length} tags
                </div>
              </div>

              <div className="gb-inset rounded-2xl p-3">
                <div className="gb-text-muted text-[10px] font-bold uppercase">
                  Changes Since Last
                </div>
                <div className="mt-1 text-sm font-black text-emerald-400">
                  {ctx.commitsSinceLast.length} commit
                  {ctx.commitsSinceLast.length === 1 ? "" : "s"}
                </div>
                <div className="gb-text-muted font-mono text-[10px]">
                  {ctx.changedFiles.length} files (+{ctx.totalAdditions}/-
                  {ctx.totalDeletions})
                </div>
              </div>

              <div className="gb-inset rounded-2xl p-3">
                <div className="gb-text-muted text-[10px] font-bold uppercase">
                  Release AI Quota
                </div>
                <div
                  className={`mt-1 text-xs font-extrabold ${
                    ctx.quotas.release.unlimited
                      ? "text-emerald-400"
                      : ctx.quotas.release.remaining === 0
                        ? "text-rose-400"
                        : "text-blue-400"
                  }`}
                >
                  {formatQuotaLabel(ctx.quotas.release)}
                </div>
                <div className="gb-text-muted text-[10px]">
                  {ctx.quotas.release.unlimited
                    ? "No daily cap"
                    : "Resets daily (UTC)"}
                </div>
              </div>

              <div className="gb-inset rounded-2xl p-3">
                <div className="gb-text-muted text-[10px] font-bold uppercase">
                  Changelog AI Quota
                </div>
                <div
                  className={`mt-1 text-xs font-extrabold ${
                    ctx.quotas.changelog.unlimited
                      ? "text-emerald-400"
                      : ctx.quotas.changelog.remaining === 0
                        ? "text-rose-400"
                        : "text-violet-400"
                  }`}
                >
                  {formatQuotaLabel(ctx.quotas.changelog)}
                </div>
                <div className="gb-text-muted text-[10px]">
                  {ctx.hasPackageJson && ctx.packageVersion
                    ? `pkg: v${ctx.packageVersion}`
                    : ctx.hasChangelog
                      ? "CHANGELOG.md found"
                      : "No CHANGELOG.md yet"}
                </div>
              </div>
            </div>

            {!isLoggedIn ? (
              <div className="gb-inset flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 text-xs">
                <span className="gb-text-secondary">
                  Sign in with <strong>SSE Accounts</strong> to run the AI
                  Releaser &amp; Changelog Generator.
                </span>
                <Link
                  href={`/sign-in?next=${encodeURIComponent(
                    `/repo/${owner}/${repo}`
                  )}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-blue-500"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign In
                </Link>
              </div>
            ) : (
              <div className="gb-inset space-y-3 rounded-2xl p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="gb-text-secondary text-xs font-bold">
                        Target Release Version
                      </label>
                      <span className="gb-card gb-text-muted inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-mono text-[10px] font-bold">
                        Current: {ctx.suggestedTags.current}
                        {ctx.suggestedTags.currentReleased ? (
                          <span className="text-emerald-400">(Released)</span>
                        ) : (
                          <span className="text-amber-400">(Unreleased)</span>
                        )}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {/* Read-only locked target tag display (cannot be edited manually) */}
                      <div
                        title="Version tag is controlled by selecting Current, Patch, Minor, or Major"
                        className="gb-card gb-text-primary inline-flex cursor-not-allowed items-center gap-1.5 rounded-xl border border-blue-500/40 px-3 py-2 font-mono text-xs font-black select-none"
                      >
                        <Lock className="h-3 w-3 shrink-0 text-blue-400" />
                        <span>{requestedTag || ctx.suggestedTags.defaultTag}</span>
                      </div>

                      {(
                        [
                          {
                            label: "Current",
                            val: ctx.suggestedTags.current,
                            disabled: ctx.suggestedTags.currentReleased,
                          },
                          {
                            label: "Patch",
                            val: ctx.suggestedTags.patch,
                            disabled: false,
                          },
                          {
                            label: "Minor",
                            val: ctx.suggestedTags.minor,
                            disabled: false,
                          },
                          {
                            label: "Major",
                            val: ctx.suggestedTags.major,
                            disabled: false,
                          },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.label}
                          type="button"
                          disabled={opt.disabled}
                          title={
                            opt.disabled
                              ? `${opt.val} is already released on GitHub`
                              : `Select ${opt.label} (${opt.val})`
                          }
                          onClick={() => {
                            setRequestedTag(opt.val);
                            if (draftVisible) setDraftTag(opt.val);
                          }}
                          className={`rounded-xl border px-2.5 py-2 font-mono text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                            requestedTag === opt.val
                              ? "border-blue-500 bg-blue-600/20 text-blue-400"
                              : "gb-card gb-text-muted cursor-pointer hover:text-blue-400"
                          }`}
                        >
                          {opt.label}: {opt.val}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={
                        generatingMode !== null ||
                        (!ctx.quotas.changelog.unlimited &&
                          ctx.quotas.changelog.remaining <= 0)
                      }
                      onClick={() => void handleGenerate("changelog")}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/45 bg-violet-500/15 px-4 py-2.5 text-xs font-extrabold text-violet-300 transition hover:bg-violet-600 hover:text-white disabled:opacity-45"
                    >
                      {generatingMode === "changelog" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileText className="h-3.5 w-3.5" />
                      )}
                      Generate Changelog Only
                    </button>

                    <button
                      type="button"
                      disabled={
                        generatingMode !== null ||
                        (!ctx.quotas.release.unlimited &&
                          ctx.quotas.release.remaining <= 0)
                      }
                      onClick={() => void handleGenerate("both")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-blue-600/25 transition hover:bg-blue-500 disabled:opacity-45"
                    >
                      {generatingMode === "both" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      Build Release + Changelog with AI
                    </button>
                  </div>
                </div>

                {ctx.commitsSinceLast.length > 0 && (
                  <div className="gb-divider border-t pt-2.5 text-[11px]">
                    <div className="gb-text-muted mb-1.5 flex items-center justify-between font-bold">
                      <span>
                        Commits included since{" "}
                        <code>{ctx.latestTag || "initial commit"}</code>:
                      </span>
                      {ctx.compareUrl && (
                        <a
                          href={ctx.compareUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-blue-400 hover:underline"
                        >
                          Compare on GitHub
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                    <div className="max-h-32 space-y-1 overflow-y-auto pr-1">
                      {ctx.commitsSinceLast.slice(0, 15).map((c) => (
                        <div
                          key={c.sha}
                          className="flex items-center gap-2 text-[11px]"
                        >
                          <GitCommitHorizontal className="h-3 w-3 shrink-0 text-blue-400" />
                          <code className="gb-text-muted shrink-0 font-mono text-[10px]">
                            {c.shortSha}
                          </code>
                          <span className="gb-text-secondary truncate">
                            {c.title}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        ) : null}
      </section>

      {hasDraft && ctx && (
        <section className="gb-card space-y-4 rounded-3xl border-emerald-500/40 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-400">
                Review &amp; Approve Before Pushing
              </div>
              <h3 className="gb-text-primary mt-0.5 text-base font-black">
                Release Draft · <code>{draftTag}</code>
              </h3>
            </div>
            {modelBadge && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] font-bold text-emerald-400">
                <Sparkles className="h-3 w-3" />
                {modelBadge}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label className="gb-text-secondary mb-1 flex items-center gap-1 text-xs font-bold">
                <Lock className="h-3 w-3 text-blue-400" />
                Release Tag (Locked)
              </label>
              <div className="gb-inset gb-text-primary flex w-full cursor-not-allowed items-center justify-between rounded-xl px-3 py-2 font-mono text-xs font-black select-none opacity-90">
                <span>{draftTag}</span>
                <span className="gb-text-muted text-[9px] font-bold uppercase">
                  Auto
                </span>
              </div>
            </div>
            <div className="sm:col-span-8">
              <label className="gb-text-secondary mb-1 block text-xs font-bold">
                Release Title *
              </label>
              <input
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                className="gb-input w-full rounded-xl px-3 py-2 text-xs font-semibold"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="gb-inset inline-flex rounded-xl p-0.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => setDraftTab("release")}
                className={`rounded-lg px-3 py-1.5 transition ${
                  draftTab === "release"
                    ? "bg-blue-600 text-white"
                    : "gb-text-muted hover:text-blue-400"
                }`}
              >
                GitHub Release Notes
              </button>
              <button
                type="button"
                onClick={() => setDraftTab("changelog")}
                className={`rounded-lg px-3 py-1.5 transition ${
                  draftTab === "changelog"
                    ? "bg-blue-600 text-white"
                    : "gb-text-muted hover:text-blue-400"
                }`}
              >
                CHANGELOG.md Preview
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void copyText(
                    draftTab,
                    draftTab === "release" ? draftBody : draftFullChangelog
                  )
                }
                className="gb-inset gb-text-secondary inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold hover:border-blue-500"
              >
                {copiedKey === draftTab ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>
                      Copy {draftTab === "release" ? "Notes" : "CHANGELOG"}
                    </span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={downloadChangelogFile}
                className="gb-inset gb-text-secondary inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold hover:border-blue-500"
              >
                <Download className="h-3.5 w-3.5" />
                Download .md
              </button>
            </div>
          </div>

          {draftTab === "release" ? (
            <ShikiCodeEditor
              value={draftBody}
              filePath="RELEASE_NOTES.md"
              minHeight={240}
              disabled={publishing}
              onChange={setDraftBody}
            />
          ) : (
            <ShikiCodeEditor
              value={draftFullChangelog}
              originalValue={ctx.existingChangelog}
              filePath="CHANGELOG.md"
              minHeight={280}
              disabled={publishing}
              onChange={setDraftFullChangelog}
            />
          )}

          {canWrite ? (
            <div className="gb-inset space-y-3 rounded-2xl p-4 text-xs">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="gb-text-secondary flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={updateChangelog}
                    onChange={(e) => setUpdateChangelog(e.target.checked)}
                    className="h-4 w-4 accent-emerald-500"
                  />
                  Commit updated <code>CHANGELOG.md</code> to{" "}
                  <code>{branch}</code>
                </label>

                {ctx.hasPackageJson && (
                  <label className="gb-text-secondary flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={bumpPackageJson}
                      onChange={(e) => setBumpPackageJson(e.target.checked)}
                      className="h-4 w-4 accent-blue-500"
                    />
                    Also bump <code>package.json</code> to{" "}
                    <code>{draftTag.replace(/^v/i, "")}</code>
                  </label>
                )}

                <label className="gb-text-secondary flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={isDraftRelease}
                    onChange={(e) => setIsDraftRelease(e.target.checked)}
                    className="h-4 w-4 accent-amber-500"
                  />
                  Save as Draft release on GitHub
                </label>

                <label className="gb-text-secondary flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={isPrerelease}
                    onChange={(e) => setIsPrerelease(e.target.checked)}
                    className="h-4 w-4 accent-violet-500"
                  />
                  Mark as Pre-release
                </label>
              </div>

              <div className="gb-divider border-t pt-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setCaOpen((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400 hover:underline"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Co-Authors for changelog commit ({coAuthors.length})
                  </button>
                </div>

                {coAuthors.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {coAuthors.map((ca) => (
                      <span
                        key={ca.email}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-2 py-0.5 font-mono text-[10px] text-emerald-300"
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
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <input
                      value={caName}
                      onChange={(e) => setCaName(e.target.value)}
                      placeholder="Name"
                      className="gb-input rounded-xl px-3 py-1.5 text-xs sm:col-span-4"
                    />
                    <input
                      value={caEmail}
                      onChange={(e) => setCaEmail(e.target.value)}
                      placeholder="email@example.com or @github-user"
                      className="gb-input rounded-xl px-3 py-1.5 font-mono text-xs sm:col-span-6"
                    />
                    <button
                      type="button"
                      onClick={addCoAuthor}
                      className="rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-500 sm:col-span-2"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={publishing || !draftFullChangelog.trim()}
                  onClick={() =>
                    void handleApprovePublish("commit_changelog_only")
                  }
                  className="gb-card gb-text-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold transition hover:border-blue-500 hover:text-blue-400 disabled:opacity-45"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Commit CHANGELOG.md Only
                </button>
                <button
                  type="button"
                  disabled={publishing || !draftTag.trim()}
                  onClick={() => void handleApprovePublish("publish_release")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-emerald-600/25 transition hover:bg-emerald-500 disabled:opacity-45"
                >
                  {publishing ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Rocket className="h-4 w-4" />
                  )}
                  {publishing
                    ? "Publishing to GitHub..."
                    : isDraftRelease
                      ? `Approve & Save Draft ${draftTag}`
                      : `Approve & Publish ${draftTag} to GitHub`}
                </button>
              </div>
            </div>
          ) : (
            <div className="gb-inset rounded-2xl p-3.5 text-xs text-amber-400">
              You have read-only access on <code>{owner}/{repo}</code> — you can
              copy or download the generated release notes and{" "}
              <code>CHANGELOG.md</code> above. Connect the GitHub App with write
              access to publish directly to GitHub.
            </div>
          )}
        </section>
      )}

      {ctx && (
        <section className="space-y-3">
          <h3 className="gb-text-primary flex items-center gap-2 text-sm font-black">
            <Tag className="h-4 w-4 text-blue-400" />
            Previous GitHub Releases ({ctx.releases.length})
          </h3>

          {ctx.releases.length === 0 ? (
            <div className="gb-card rounded-2xl p-8 text-center text-xs text-slate-400">
              No GitHub Releases published yet on{" "}
              <code>
                {owner}/{repo}
              </code>
              .
            </div>
          ) : (
            <div className="space-y-2.5">
              {ctx.releases.slice(0, 10).map((rel) => (
                <div
                  key={rel.id || rel.tagName}
                  className="gb-card space-y-2 rounded-2xl p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-blue-500/15 px-2 py-0.5 font-mono text-xs font-extrabold text-blue-400">
                        {rel.tagName}
                      </span>
                      <span className="gb-text-primary text-xs font-extrabold">
                        {rel.name}
                      </span>
                      {rel.draft && (
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-400">
                          Draft
                        </span>
                      )}
                      {rel.prerelease && (
                        <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-[10px] font-bold text-violet-400">
                          Pre-release
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="gb-text-muted">
                        {new Date(
                          rel.publishedAt || rel.createdAt
                        ).toLocaleDateString()}
                      </span>
                      <a
                        href={rel.htmlUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-bold text-blue-400 hover:underline"
                      >
                        GitHub
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>

                  {rel.body && (
                    <pre className="gb-inset gb-text-secondary max-h-36 overflow-auto whitespace-pre-wrap rounded-xl p-3 font-sans text-[11.5px] leading-relaxed">
                      {rel.body}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
