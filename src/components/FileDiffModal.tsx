"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  FileCode2,
  FileDiff,
  Loader2,
  X,
} from "lucide-react";
import { SseFileIcon } from "@/components/SseFileIcons";
import {
  computeUnifiedDiff,
  fetchRemoteBlobText,
  isBinaryPath,
  type FileDiffResult,
} from "@/lib/git-diff";
import type { StagedUploadFile } from "@/lib/types";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FileDiffModal({
  open,
  owner,
  repo,
  files,
  activeIndex,
  resolvePath,
  blobTextCache,
  onClose,
  onSelectIndex,
  onToggleInclude,
}: {
  open: boolean;
  owner: string;
  repo: string;
  files: StagedUploadFile[];
  activeIndex: number;
  resolvePath: (rel: string) => string;
  blobTextCache: Map<string, string | null>;
  onClose: () => void;
  onSelectIndex: (idx: number) => void;
  onToggleInclude: (fileId: string) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [diffResult, setDiffResult] = useState<FileDiffResult | null>(null);
  const [viewMode, setViewMode] = useState<"hunks" | "full">("hunks");

  const activeFile = files[activeIndex] ?? null;
  const repoPath = activeFile ? resolvePath(activeFile.relativePath) : "";

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && activeIndex > 0) {
        onSelectIndex(activeIndex - 1);
      } else if (e.key === "ArrowRight" && activeIndex < files.length - 1) {
        onSelectIndex(activeIndex + 1);
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, activeIndex, files.length, onClose, onSelectIndex]);

  useEffect(() => {
    if (!open || !activeFile) return;
    let cancelled = false;

    async function compute() {
      if (!activeFile) return;
      setLoading(true);
      setError(null);
      setDiffResult(null);

      try {
        if (isBinaryPath(repoPath) || activeFile.size > 1_200_000) {
          if (!cancelled) {
            setDiffResult({
              path: repoPath,
              isBinary: true,
              truncated: false,
              additions: 0,
              deletions: 0,
              hunks: [],
              allLines: [],
              unifiedPatch: "",
            });
          }
          return;
        }

        const [newText, oldText] = await Promise.all([
          activeFile.file.text(),
          activeFile.diffStatus === "modified" && activeFile.existingSha
            ? fetchRemoteBlobText({
                owner,
                repo,
                sha: activeFile.existingSha,
                cache: blobTextCache,
              })
            : Promise.resolve(null),
        ]);

        if (cancelled) return;

        if (
          activeFile.diffStatus === "modified" &&
          activeFile.existingSha &&
          oldText === null
        ) {
          // Existing file on GitHub was binary or could not be fetched
          setDiffResult({
            path: repoPath,
            isBinary: true,
            truncated: false,
            additions: 0,
            deletions: 0,
            hunks: [],
            allLines: [],
            unifiedPatch: "",
          });
          return;
        }

        const res = computeUnifiedDiff({
          path: repoPath,
          oldText: activeFile.diffStatus === "new" ? null : oldText,
          newText,
          contextLines: 3,
          maxPatchChars: 50_000,
        });
        if (!cancelled) {
          setDiffResult(res);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Could not compute file diff."
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void compute();
    return () => {
      cancelled = true;
    };
  }, [open, activeFile, repoPath, owner, repo, blobTextCache]);

  if (!open || !activeFile || typeof document === "undefined") return null;

  const isNew = activeFile.diffStatus === "new";
  const isUnchanged = activeFile.diffStatus === "unchanged";

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-2.5 backdrop-blur-sm sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="gb-card flex max-h-[90dvh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl shadow-2xl">
        {/* Modal Header */}
        <div className="gb-divider flex flex-wrap items-center justify-between gap-2.5 border-b px-4 py-3 sm:px-5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-500/15 text-blue-400">
              <FileDiff className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <SseFileIcon
                  filename={activeFile.relativePath}
                  className="h-4 w-4 shrink-0"
                />
                <code className="gb-text-primary truncate font-mono text-xs font-extrabold sm:text-sm">
                  {repoPath}
                </code>
                {isNew ? (
                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-emerald-400">
                    New File
                  </span>
                ) : isUnchanged ? (
                  <span className="gb-inset gb-text-muted rounded px-1.5 py-0.5 text-[9px] font-bold uppercase">
                    Unchanged
                  </span>
                ) : (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-amber-400">
                    Modified
                  </span>
                )}
              </div>

              <div className="mt-0.5 flex flex-wrap items-center gap-2.5 font-mono text-[10px]">
                <span className="gb-text-muted">
                  {formatBytes(activeFile.size)}
                </span>
                {diffResult && !diffResult.isBinary && (
                  <>
                    <span className="font-bold text-emerald-400">
                      +{diffResult.additions}
                    </span>
                    <span className="font-bold text-rose-400">
                      -{diffResult.deletions}
                    </span>
                  </>
                )}
                {activeFile.existingSha && (
                  <span className="gb-text-muted hidden sm:inline">
                    base: {activeFile.existingSha.slice(0, 7)}
                  </span>
                )}
                {activeFile.gitSha && (
                  <span className="gb-text-muted hidden sm:inline">
                    local: {activeFile.gitSha.slice(0, 7)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {/* Include / Skip Toggle right inside Diff Viewer */}
            <button
              type="button"
              onClick={() => onToggleInclude(activeFile.id)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition ${
                activeFile.included
                  ? "border-blue-500/50 bg-blue-600/20 text-blue-300"
                  : "gb-inset gb-text-muted hover:text-white"
              }`}
            >
              <span
                className={`flex h-3.5 w-3.5 items-center justify-center rounded border ${
                  activeFile.included
                    ? "border-blue-400 bg-blue-500 text-white"
                    : "border-slate-500"
                }`}
              >
                {activeFile.included && <Check className="h-2.5 w-2.5" />}
              </span>
              <span>{activeFile.included ? "Included" : "Ignored"}</span>
            </button>

            {/* Prev / Next Changed File */}
            {files.length > 1 && (
              <div className="gb-inset inline-flex items-center rounded-xl p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  disabled={activeIndex <= 0}
                  onClick={() => onSelectIndex(activeIndex - 1)}
                  title="Previous file (Left Arrow)"
                  className="gb-text-secondary rounded-lg p-1 hover:text-blue-400 disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="gb-text-muted px-1.5 font-mono text-[10px]">
                  {activeIndex + 1}/{files.length}
                </span>
                <button
                  type="button"
                  disabled={activeIndex >= files.length - 1}
                  onClick={() => onSelectIndex(activeIndex + 1)}
                  title="Next file (Right Arrow)"
                  className="gb-text-secondary rounded-lg p-1 hover:text-blue-400 disabled:opacity-35"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close diff viewer"
              className="gb-inset gb-text-secondary inline-flex h-8 w-8 items-center justify-center rounded-xl hover:border-rose-500/50 hover:text-rose-400"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Sub-toolbar: Hunks vs Full File */}
        {diffResult && !diffResult.isBinary && !isNew && (
          <div className="gb-divider flex flex-wrap items-center justify-between gap-2 border-b bg-[var(--gb-bg-subtle)] px-4 py-2 text-[11px]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setViewMode("hunks")}
                className={`rounded-lg px-2.5 py-1 font-bold transition ${
                  viewMode === "hunks"
                    ? "bg-blue-600 text-white"
                    : "gb-inset gb-text-muted hover:text-blue-400"
                }`}
              >
                Changes Only ({diffResult.hunks.length} hunk
                {diffResult.hunks.length === 1 ? "" : "s"})
              </button>
              <button
                type="button"
                onClick={() => setViewMode("full")}
                className={`rounded-lg px-2.5 py-1 font-bold transition ${
                  viewMode === "full"
                    ? "bg-blue-600 text-white"
                    : "gb-inset gb-text-muted hover:text-blue-400"
                }`}
              >
                Full File ({diffResult.allLines.length} lines)
              </button>
            </div>
            {diffResult.truncated && (
              <span className="text-[10px] font-semibold text-amber-400">
                Large diff preview truncated for browser speed
              </span>
            )}
          </div>
        )}

        {/* Diff Body */}
        <div className="gb-code-view flex-1 overflow-auto font-mono text-[11.5px] leading-5 sm:text-xs">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-20 text-xs font-semibold text-blue-400">
              <Loader2 className="h-5 w-5 animate-spin" />
              Loading Git diff...
            </div>
          ) : error ? (
            <div className="m-5 flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 font-sans text-xs text-rose-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : diffResult?.isBinary ? (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-20 text-center font-sans">
              <FileCode2 className="h-9 w-9 text-blue-400" />
              <div className="gb-text-primary text-sm font-extrabold">
                Binary or Large File Preview Unavailable
              </div>
              <p className="gb-text-muted max-w-md text-xs">
                <code>{repoPath}</code> ({formatBytes(activeFile.size)}) cannot
                be shown as a text diff.
                {activeFile.existingSha && activeFile.gitSha
                  ? ` Repo SHA ${activeFile.existingSha.slice(
                      0,
                      10
                    )} → Local SHA ${activeFile.gitSha.slice(0, 10)}.`
                  : ""}
              </p>
            </div>
          ) : diffResult && diffResult.hunks.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-20 text-center font-sans">
              <Check className="h-8 w-8 text-emerald-400" />
              <div className="gb-text-primary text-sm font-extrabold">
                No Text Differences Detected
              </div>
              <p className="gb-text-muted text-xs">
                File content matches the target branch (only line endings or
                empty content).
              </p>
            </div>
          ) : diffResult ? (
            <div className="min-w-max">
              {viewMode === "hunks" && !isNew ? (
                diffResult.hunks.map((hunk, hIdx) => (
                  <div key={hIdx}>
                    <div className="border-y border-blue-500/20 bg-blue-500/12 px-4 py-1 text-[11px] font-bold text-blue-400">
                      {hunk.header}
                    </div>
                    {hunk.lines.map((line, lIdx) => {
                      const rowBg =
                        line.type === "add"
                          ? "bg-emerald-500/15"
                          : line.type === "del"
                            ? "bg-rose-500/15"
                            : "";
                      const signColor =
                        line.type === "add"
                          ? "text-emerald-400"
                          : line.type === "del"
                            ? "text-rose-400"
                            : "opacity-35";
                      const sign =
                        line.type === "add"
                          ? "+"
                          : line.type === "del"
                            ? "-"
                            : " ";
                      return (
                        <div
                          key={lIdx}
                          className={`flex items-stretch ${rowBg}`}
                        >
                          <span className="gb-code-gutter w-11 shrink-0 select-none px-2 text-right text-[10px]">
                            {line.oldLine ?? ""}
                          </span>
                          <span className="gb-code-gutter w-11 shrink-0 select-none px-2 text-right text-[10px]">
                            {line.newLine ?? ""}
                          </span>
                          <span
                            className={`w-5 shrink-0 select-none text-center font-bold ${signColor}`}
                          >
                            {sign}
                          </span>
                          <span className="whitespace-pre pr-4">
                            {line.text || " "}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                ))
              ) : (
                diffResult.allLines.slice(0, 1500).map((line, lIdx) => {
                  const rowBg =
                    line.type === "add"
                      ? "bg-emerald-500/15"
                      : line.type === "del"
                        ? "bg-rose-500/15"
                        : "";
                  const signColor =
                    line.type === "add"
                      ? "text-emerald-400"
                      : line.type === "del"
                        ? "text-rose-400"
                        : "opacity-35";
                  const sign =
                    line.type === "add"
                      ? "+"
                      : line.type === "del"
                        ? "-"
                        : " ";
                  return (
                    <div key={lIdx} className={`flex items-stretch ${rowBg}`}>
                      <span className="gb-code-gutter w-11 shrink-0 select-none px-2 text-right text-[10px]">
                        {line.oldLine ?? ""}
                      </span>
                      <span className="gb-code-gutter w-11 shrink-0 select-none px-2 text-right text-[10px]">
                        {line.newLine ?? ""}
                      </span>
                      <span
                        className={`w-5 shrink-0 select-none text-center font-bold ${signColor}`}
                      >
                        {sign}
                      </span>
                      <span className="whitespace-pre pr-4">
                        {line.text || " "}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body
  );
}
