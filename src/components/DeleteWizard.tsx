"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  FolderUp,
  GitBranch,
  GitPullRequest,
  Loader2,
  Lock,
  Search,
  Trash2,
} from "lucide-react";
import { CommitMessageFields } from "@/components/CommitMessageFields";
import { SseFileIcon } from "@/components/SseFileIcons";
import type { CommitStyle } from "@/lib/ai-commit";
import { combineCommitMessage } from "@/lib/commit-context";
import type { CommitCoAuthor, RepoTreeResponse } from "@/lib/types";

export function DeleteWizard({
  repoData,
  initialSelectedPaths,
  onDeleteComplete,
  onGoToUpload,
}: {
  repoData: RepoTreeResponse;
  initialSelectedPaths: string[];
  onDeleteComplete: (switchToBranch?: string) => void;
  onGoToUpload: () => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(
    initialSelectedPaths.length > 0 ? 2 : 1
  );
  const [deleteScope, setDeleteScope] = useState<"selected" | "wipe">(
    initialSelectedPaths.length > 0 ? "selected" : "selected"
  );

  // Step 1: Selected files OR Wipe folder
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(
    () => new Set(initialSelectedPaths)
  );
  const [filter, setFilter] = useState("");
  const [wipeFolder, setWipeFolder] = useState("");
  const [keepWorkflows, setKeepWorkflows] = useState(true);

  // Step 2: Branch choice
  const [branchStrategy, setBranchStrategy] = useState<"sse-gitbox" | "current">(
    "sse-gitbox"
  );
  const [customBranchName, setCustomBranchName] = useState("sse-gitbox");

  // Step 3: Commit & Execute
  const [commitMessage, setCommitMessage] = useState(
    initialSelectedPaths.length > 0
      ? `Delete ${initialSelectedPaths.length} file(s) via SSE GitBox`
      : "chore: delete selected files via SSE GitBox"
  );
  const [commitDescription, setCommitDescription] = useState("");
  const [coAuthors, setCoAuthors] = useState<CommitCoAuthor[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    branch: string;
    deletedCount: number;
    commitSha: string;
    commitUrl: string;
  } | null>(null);

  // If user selects files in File Manager and clicks Delete, preload them without unmounting wizard state
  useEffect(() => {
    if (initialSelectedPaths.length > 0) {
      setDeleteScope("selected");
      setSelectedPaths(new Set(initialSelectedPaths));
      setCommitMessage(
        `Delete ${initialSelectedPaths.length} file(s) via SSE GitBox`
      );
      setResult(null);
      setError(null);
      setStep(2);
    }
  }, [initialSelectedPaths]);

  const allBlobs = useMemo(
    () => repoData.items.filter((i) => i.type === "blob"),
    [repoData.items]
  );

  const filteredBlobs = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return allBlobs.slice(0, 250);
    return allBlobs.filter((b) => b.path.toLowerCase().includes(q)).slice(0, 250);
  }, [allBlobs, filter]);

  function togglePath(path: string) {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  async function requestAiDeleteCommit(style: CommitStyle) {
    const targetBranch =
      branchStrategy === "sse-gitbox"
        ? customBranchName.trim() || "sse-gitbox"
        : repoData.branch;

    const cleanFolder = wipeFolder.trim().replace(/^\/+|\/+$/g, "");
    const deletedPaths =
      deleteScope === "wipe"
        ? allBlobs
            .filter(
              (b) =>
                (!cleanFolder || b.path.startsWith(`${cleanFolder}/`)) &&
                (!keepWorkflows || !b.path.startsWith(".github/"))
            )
            .map((b) => b.path)
            .slice(0, 150)
        : Array.from(selectedPaths).slice(0, 150);

    const res = await fetch("/api/ai/commit-message", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        owner: repoData.owner,
        repo: repoData.repo,
        branch: targetBranch,
        operation: deleteScope === "wipe" ? "wipe" : "delete",
        style,
        deletedPaths,
        targetFolder: cleanFolder || undefined,
        deletedCount: deletedPaths.length,
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      throw new Error(j.error || "Could not generate delete commit message.");
    }
    return {
      title: String(j.title || ""),
      description: String(j.description || ""),
      provider: String(j.provider || ""),
      model: String(j.model || ""),
      fallback: Boolean(j.fallback),
    };
  }

  async function executeDelete() {
    setBusy(true);
    setError(null);
    try {
      let targetBranch = repoData.branch;

      // If safe branch strategy chosen, create/prepare `sse-gitbox` branch first
      if (branchStrategy === "sse-gitbox") {
        const bName = customBranchName.trim() || "sse-gitbox";
        const bRes = await fetch("/api/github/branch", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            owner: repoData.owner,
            repo: repoData.repo,
            baseBranch: repoData.branch,
            branchName: bName,
            resetIfExists: false,
          }),
        });
        const bJson = await bRes.json();
        if (!bRes.ok) throw new Error(bJson.error || "Could not prepare branch.");
        targetBranch = bJson.branch;
      }

      if (deleteScope === "wipe") {
        const res = await fetch("/api/github/wipe", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            owner: repoData.owner,
            repo: repoData.repo,
            branch: targetBranch,
            targetFolder: wipeFolder.trim(),
            keepPrefixes: keepWorkflows ? [".github"] : [],
            message: combineCommitMessage(
              commitMessage,
              commitDescription,
              `chore: clear files on ${targetBranch}`,
              coAuthors
            ),
          }),
        });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error || "Wipe failed.");
        setResult({
          branch: targetBranch,
          deletedCount: Number(j.deletedCount || 0),
          commitSha: String(j.commitSha || ""),
          commitUrl: String(j.commitUrl || ""),
        });
        onDeleteComplete(targetBranch);
      } else {
        const paths = Array.from(selectedPaths);
        if (paths.length === 0) {
          throw new Error("Select at least one file to delete.");
        }
        const res = await fetch("/api/github/commit", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            owner: repoData.owner,
            repo: repoData.repo,
            branch: targetBranch,
            message: combineCommitMessage(
              commitMessage,
              commitDescription,
              `Delete ${paths.length} file(s) via SSE GitBox`,
              coAuthors
            ),
            blobs: [],
            deletePaths: paths,
          }),
        });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error || "Delete commit failed.");
        setResult({
          branch: targetBranch,
          deletedCount: paths.length,
          commitSha: String(j.commitSha || ""),
          commitUrl: String(j.commitUrl || ""),
        });
        onDeleteComplete(targetBranch);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  }

  const steps = [
    { num: 1 as const, title: "Choose Targets" },
    { num: 2 as const, title: "Select Branch" },
    { num: 3 as const, title: "Confirm & Delete" },
  ];

  const prUrl = result
    ? `https://github.com/${repoData.owner}/${
        repoData.repo
      }/compare/${encodeURIComponent(repoData.defaultBranch || "main")}...${encodeURIComponent(
        result.branch
      )}?expand=1`
    : "";

  const step1Valid = deleteScope === "wipe" || selectedPaths.size > 0;
  const step2Valid =
    step1Valid &&
    (branchStrategy === "current" || customBranchName.trim().length > 0);
  const maxUnlockedStep: 1 | 2 | 3 = !step1Valid ? 1 : !step2Valid ? 2 : 3;

  const inlineErrorBlock = error ? (
    <div className="mt-3 flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-400">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{error}</span>
    </div>
  ) : null;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Stepper Header (strictly locked until previous steps are completed) */}
      <div className="gb-card rounded-2xl p-3 sm:p-4">
        <div className="grid grid-cols-3 gap-2">
          {steps.map((s) => {
            const isActive = step === s.num;
            const isDone = step > s.num || Boolean(result);
            const isLocked = s.num > maxUnlockedStep;
            return (
              <button
                key={s.num}
                type="button"
                disabled={isLocked || busy}
                title={
                  isLocked
                    ? `Complete Step ${s.num - 1} first`
                    : `Go to Step ${s.num}: ${s.title}`
                }
                onClick={() => {
                  if (!isLocked && !busy) setStep(s.num);
                }}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
                  isActive
                    ? "border-rose-500 bg-rose-500/12"
                    : isDone
                      ? "cursor-pointer border-emerald-500/40 bg-emerald-500/10"
                      : isLocked
                        ? "gb-inset cursor-not-allowed opacity-45"
                        : "gb-inset cursor-pointer opacity-85 hover:opacity-100"
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-black ${
                    isDone
                      ? "bg-emerald-500 text-zinc-950"
                      : isActive
                        ? "bg-rose-600 text-white"
                        : "bg-slate-700 text-slate-300"
                  }`}
                >
                  {isDone ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : isLocked ? (
                    <Lock className="h-3 w-3" />
                  ) : (
                    s.num
                  )}
                </span>
                <div className="min-w-0">
                  <div className="gb-text-muted text-[9px] font-bold uppercase">
                    Step {s.num}
                  </div>
                  <div className="gb-text-primary truncate text-[11px] font-extrabold">
                    {s.title}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* STEP 1: Choose Files or Wipe Folder */}
      {step === 1 && (
        <section className="gb-card space-y-4 rounded-3xl p-6">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-rose-400">
              Step 1 of 3
            </div>
            <h2 className="gb-text-primary mt-1 text-lg font-black">
              Choose Files or Folder to Delete
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setDeleteScope("selected")}
              className={`rounded-2xl border p-4 text-left transition ${
                deleteScope === "selected"
                  ? "border-rose-500 bg-rose-500/12"
                  : "gb-inset hover:border-rose-500/50"
              }`}
            >
              <div className="gb-text-primary text-xs font-extrabold">
                Specific Files ({selectedPaths.size} picked)
              </div>
              <p className="gb-text-muted mt-0.5 text-[11px]">
                Pick exact files to remove in one atomic commit.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setDeleteScope("wipe")}
              className={`rounded-2xl border p-4 text-left transition ${
                deleteScope === "wipe"
                  ? "border-rose-500 bg-rose-500/12"
                  : "gb-inset hover:border-rose-500/50"
              }`}
            >
              <div className="gb-text-primary text-xs font-extrabold">
                Wipe Folder or Entire Branch
              </div>
              <p className="gb-text-muted mt-0.5 text-[11px]">
                Clear all files inside a folder (or the entire repo) cleanly.
              </p>
            </button>
          </div>

          {deleteScope === "selected" ? (
            <div className="space-y-3">
              <div className="relative">
                <Search className="gb-text-muted pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5" />
                <input
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Filter files by path..."
                  className="gb-input w-full rounded-xl py-2 pl-8 pr-3 text-xs"
                />
              </div>

              <div className="gb-inset gb-divider max-h-64 divide-y overflow-y-auto rounded-2xl">
                {filteredBlobs.map((b) => {
                  const checked = selectedPaths.has(b.path);
                  return (
                    <button
                      key={b.path}
                      type="button"
                      onClick={() => togglePath(b.path)}
                      className={`gb-row flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs ${
                        checked ? "bg-rose-500/10" : ""
                      }`}
                    >
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          checked
                            ? "border-rose-500 bg-rose-600 text-white"
                            : "border-slate-500/60"
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" />}
                      </span>
                      <SseFileIcon filename={b.path} className="h-4 w-4 shrink-0" />
                      <code className="gb-text-primary truncate font-mono text-[11px]">
                        {b.path}
                      </code>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="gb-inset space-y-3 rounded-2xl p-4">
              <div>
                <label className="gb-text-secondary mb-1 block text-xs font-bold">
                  Folder Path to Clear (leave blank to wipe ALL files)
                </label>
                <input
                  value={wipeFolder}
                  onChange={(e) => setWipeFolder(e.target.value)}
                  placeholder="e.g. src/legacy or leave blank for entire repository"
                  className="gb-input w-full rounded-xl px-3.5 py-2 font-mono text-xs"
                />
              </div>
              <label className="gb-text-secondary flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={keepWorkflows}
                  onChange={(e) => setKeepWorkflows(e.target.checked)}
                  className="h-4 w-4 accent-blue-500"
                />
                Keep <code>.github/</code> workflow files intact
              </label>
            </div>
          )}

          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={deleteScope === "selected" && selectedPaths.size === 0}
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 rounded-2xl bg-blue-600 px-6 py-3 text-xs font-extrabold text-white shadow-lg shadow-blue-600/25 hover:bg-blue-500 disabled:opacity-50"
            >
              Next: Select Branch
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {/* STEP 2: Choose Target Branch */}
      {step === 2 && (
        <section className="gb-card space-y-5 rounded-3xl p-6">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-rose-400">
              Step 2 of 3
            </div>
            <h2 className="gb-text-primary mt-1 text-lg font-black">
              Choose Where to Push the Delete Commit
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setBranchStrategy("sse-gitbox")}
              className={`rounded-2xl border p-4 text-left transition ${
                branchStrategy === "sse-gitbox"
                  ? "border-blue-500 bg-blue-500/12"
                  : "gb-inset hover:border-blue-500/50"
              }`}
            >
              <div className="gb-text-primary flex items-center gap-1.5 text-xs font-extrabold">
                <GitBranch className="h-4 w-4 text-blue-400" />
                Safe Branch (<code>sse-gitbox</code>) — Recommended
              </div>
              <p className="gb-text-muted mt-1 text-[11px]">
                Creates/uses a working branch from <code>{repoData.branch}</code>{" "}
                so <code>{repoData.defaultBranch}</code> stays untouched until
                you review or upload fresh files.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setBranchStrategy("current")}
              className={`rounded-2xl border p-4 text-left transition ${
                branchStrategy === "current"
                  ? "border-rose-500 bg-rose-500/12"
                  : "gb-inset hover:border-rose-500/50"
              }`}
            >
              <div className="gb-text-primary flex items-center gap-1.5 text-xs font-extrabold">
                <Trash2 className="h-4 w-4 text-rose-400" />
                Directly on <code>{repoData.branch}</code>
              </div>
              <p className="gb-text-muted mt-1 text-[11px]">
                Deletes immediately on the currently open branch.
              </p>
            </button>
          </div>

          {branchStrategy === "sse-gitbox" && (
            <div>
              <label className="gb-text-secondary mb-1 block text-xs font-bold">
                Working Branch Name
              </label>
              <input
                value={customBranchName}
                onChange={(e) => setCustomBranchName(e.target.value)}
                placeholder="sse-gitbox"
                className="gb-input w-full rounded-xl px-3.5 py-2.5 font-mono text-xs sm:max-w-xs"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="gb-inset gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>

            <button
              type="button"
              disabled={!step2Valid}
              onClick={() => setStep(3)}
              className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-blue-600 px-6 py-3 text-xs font-extrabold text-white shadow-lg shadow-blue-600/25 hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next: Review &amp; Confirm
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
          {inlineErrorBlock}
        </section>
      )}

      {/* STEP 3: Review & Confirm Delete Commit */}
      {step === 3 && (
        <section className="gb-card space-y-5 rounded-3xl border-rose-500/35 p-6">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-rose-400">
              Step 3 of 3
            </div>
            <h2 className="gb-text-primary mt-1 text-lg font-black">
              Review &amp; Push Delete Commit
            </h2>
          </div>

          {result ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 p-4 text-xs text-emerald-300">
                <span className="flex items-center gap-2 font-bold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  Deleted {result.deletedCount} file
                  {result.deletedCount === 1 ? "" : "s"} on{" "}
                  <code>{result.branch}</code> (
                  <code>{result.commitSha.slice(0, 7)}</code>)
                </span>
                <a
                  href={result.commitUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-extrabold underline"
                >
                  View Commit
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onGoToUpload}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-500"
                >
                  <FolderUp className="h-3.5 w-3.5" />
                  Upload Fresh Files Next
                </button>
                {result.branch !== repoData.defaultBranch && (
                  <a
                    href={prUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-blue-500/45 bg-blue-500/15 px-4 py-2.5 text-xs font-extrabold text-blue-400"
                  >
                    <GitPullRequest className="h-3.5 w-3.5" />
                    Open Pull Request
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className="gb-inset space-y-2 rounded-2xl p-4 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="gb-text-muted">Repository</span>
                  <code className="gb-text-primary font-mono font-bold">
                    {repoData.owner}/{repoData.repo}
                  </code>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="gb-text-muted">Target Branch</span>
                  <code className="font-mono font-bold text-blue-400">
                    {branchStrategy === "sse-gitbox"
                      ? customBranchName.trim() || "sse-gitbox"
                      : repoData.branch}
                  </code>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="gb-text-muted">Action</span>
                  <span className="font-bold text-rose-400">
                    {deleteScope === "wipe"
                      ? wipeFolder.trim()
                        ? `Wipe folder /${wipeFolder.trim()}`
                        : "Wipe entire branch"
                      : `Delete ${selectedPaths.size} selected file(s)`}
                  </span>
                </div>
              </div>

              <CommitMessageFields
                titleLabel="Delete Commit Title"
                title={commitMessage}
                description={commitDescription}
                disabled={busy}
                coAuthors={coAuthors}
                onTitleChange={setCommitMessage}
                onDescriptionChange={setCommitDescription}
                onCoAuthorsChange={setCoAuthors}
                onGenerate={requestAiDeleteCommit}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="gb-inset gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back
                </button>

                <button
                  type="button"
                  disabled={busy || !commitMessage.trim()}
                  onClick={() => void executeDelete()}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-rose-600 px-6 py-3 text-xs font-extrabold text-white shadow-lg shadow-rose-600/25 hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                  Confirm &amp; Push Delete Commit
                </button>
              </div>

              {busy && (
                <div className="gb-inset flex items-center gap-2 rounded-2xl border border-rose-500/35 p-3.5 text-xs font-bold text-rose-300">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-rose-400" />
                  <span>Pushing delete commit to GitHub...</span>
                </div>
              )}

              {inlineErrorBlock}
            </>
          )}
        </section>
      )}
    </div>
  );
}
