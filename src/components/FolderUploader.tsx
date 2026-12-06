"use client";

import { useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  ExternalLink,
  FilePlus2,
  FolderUp,
  GitBranch,
  KeyRound,
  Loader2,
  Trash2,
  UploadCloud,
} from "lucide-react";
import type {
  GitHubUserSummary,
  RepoTreeResponse,
  StagedUploadFile,
} from "@/lib/types";

const IGNORED_SEGMENTS = new Set([
  ".git",
  "node_modules",
  ".next",
  "__pycache__",
  ".DS_Store",
  "Thumbs.db",
]);

const MAX_SINGLE_FILE_BYTES = 3 * 1024 * 1024; // 3 MB safe for Vercel JSON body limit

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function shouldIgnorePath(relPath: string): boolean {
  const segs = relPath.replace(/\\/g, "/").split("/").filter(Boolean);
  return segs.some((s) => IGNORED_SEGMENTS.has(s));
}

function cleanRelPath(raw: string): string {
  return raw
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter((s) => Boolean(s) && s !== "." && s !== "..")
    .join("/");
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function FolderUploader({
  user,
  repoData,
  initialTargetDir,
  onOpenConnect,
  onCommitSuccess,
}: {
  user: GitHubUserSummary | null;
  repoData: RepoTreeResponse;
  initialTargetDir: string;
  onOpenConnect: () => void;
  onCommitSuccess: () => void;
}) {
  const folderInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);

  const [staged, setStaged] = useState<StagedUploadFile[]>([]);
  const [targetDir, setTargetDir] = useState(initialTargetDir);
  const [stripTopFolder, setStripTopFolder] = useState(true);
  const [ignoreJunk, setIgnoreJunk] = useState(true);
  const [replaceTargetFolder, setReplaceTargetFolder] = useState(false);

  const [commitMessage, setCommitMessage] = useState(
    "Upload folder via SSE GitBox"
  );
  const [useNewBranch, setUseNewBranch] = useState(false);
  const [newBranchName, setNewBranchName] = useState("");

  const [parsing, setParsing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<{
    step: string;
    done: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{
    branch: string;
    commitSha: string;
    commitUrl: string;
    filesCommitted: number;
  } | null>(null);

  function maybeStripSingleTopDir(items: Array<{ path: string; file: Blob; size: number }>) {
    if (!stripTopFolder || items.length === 0) return items;
    const firstSegs = new Set(
      items.map((it) => {
        const parts = it.path.split("/");
        return parts.length > 1 ? parts[0] : "";
      })
    );
    if (firstSegs.size === 1) {
      const only = Array.from(firstSegs)[0];
      if (only) {
        const prefix = `${only}/`;
        return items.map((it) => ({
          ...it,
          path: it.path.startsWith(prefix) ? it.path.slice(prefix.length) : it.path,
        }));
      }
    }
    return items;
  }

  function handleFolderOrFilesSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    setResult(null);

    const rawItems: Array<{ path: string; file: Blob; size: number }> = [];
    for (const f of Array.from(fileList)) {
      const rel = cleanRelPath(
        (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name
      );
      if (!rel) continue;
      if (ignoreJunk && shouldIgnorePath(rel)) continue;
      rawItems.push({ path: rel, file: f, size: f.size });
    }

    const processed = maybeStripSingleTopDir(rawItems);
    const nextStaged: StagedUploadFile[] = processed.map((it, idx) => ({
      id: `${Date.now()}-${idx}-${it.path}`,
      relativePath: it.path,
      size: it.size,
      file: it.file,
      included: it.size <= MAX_SINGLE_FILE_BYTES,
    }));

    setStaged(nextStaged);
    if (nextStaged.length === 0) {
      setError("No valid files found (ignored .git/node_modules).");
    }
  }

  async function handleZipSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const zipFile = fileList[0];
    setParsing(true);
    setError(null);
    setResult(null);

    try {
      const zip = await JSZip.loadAsync(zipFile);
      const rawItems: Array<{ path: string; file: Blob; size: number }> = [];

      const entries = Object.values(zip.files);
      for (const entry of entries) {
        if (entry.dir) continue;
        const rel = cleanRelPath(entry.name);
        if (!rel) continue;
        if (ignoreJunk && shouldIgnorePath(rel)) continue;
        const blob = await entry.async("blob");
        rawItems.push({ path: rel, file: blob, size: blob.size });
      }

      const processed = maybeStripSingleTopDir(rawItems);
      const nextStaged: StagedUploadFile[] = processed.map((it, idx) => ({
        id: `${Date.now()}-${idx}-${it.path}`,
        relativePath: it.path,
        size: it.size,
        file: it.file,
        included: it.size <= MAX_SINGLE_FILE_BYTES,
      }));

      setStaged(nextStaged);
      setCommitMessage(`Extract ${zipFile.name} via SSE GitBox`);
      if (nextStaged.length === 0) {
        setError("ZIP archive contained no uploadable files.");
      }
    } catch {
      setError("Could not read that .zip file. Make sure it is a valid ZIP archive.");
    } finally {
      setParsing(false);
    }
  }

  const includedFiles = useMemo(
    () => staged.filter((f) => f.included),
    [staged]
  );

  const oversizedCount = useMemo(
    () => staged.filter((f) => f.size > MAX_SINGLE_FILE_BYTES).length,
    [staged]
  );

  const totalIncludedBytes = useMemo(
    () => includedFiles.reduce((acc, f) => acc + f.size, 0),
    [includedFiles]
  );

  function finalRepoPath(rel: string): string {
    const cleanTarget = cleanRelPath(targetDir);
    return cleanTarget ? `${cleanTarget}/${rel}` : rel;
  }

  async function handlePushToGitHub(e: React.FormEvent) {
    e.preventDefault();
    if (!user) {
      onOpenConnect();
      return;
    }
    if (includedFiles.length === 0 || uploading) return;

    const tooLarge = includedFiles.find((f) => f.size > MAX_SINGLE_FILE_BYTES);
    if (tooLarge) {
      setError(
        `File "${tooLarge.relativePath}" is ${formatBytes(
          tooLarge.size
        )} (max 3 MB per file via web upload). Untick it to continue.`
      );
      return;
    }

    if (useNewBranch && !newBranchName.trim()) {
      setError("Enter a name for the new branch.");
      return;
    }

    setUploading(true);
    setError(null);
    setResult(null);
    setProgress({
      step: "Uploading files to GitHub...",
      done: 0,
      total: includedFiles.length,
    });

    try {
      // Handle empty repository bootstrap if repo has 0 commits yet
      let bootstrapFile:
        | { path: string; contentBase64: string }
        | undefined;
      let filesToBlob = includedFiles;

      if (repoData.emptyRepo) {
        const first = includedFiles[0];
        bootstrapFile = {
          path: finalRepoPath(first.relativePath),
          contentBase64: await blobToBase64(first.file),
        };
        if (includedFiles.length === 1) {
          filesToBlob = [];
        } else {
          // Initialize empty repo with first file first so Git Data API blobs endpoint works!
          setProgress({
            step: "Initializing empty repository...",
            done: 0,
            total: includedFiles.length,
          });
          const initRes = await fetch("/api/github/commit", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              owner: repoData.owner,
              repo: repoData.repo,
              branch: repoData.branch,
              message: `Initialize repository (${bootstrapFile.path})`,
              blobs: [],
              emptyRepoBootstrap: bootstrapFile,
            }),
          });
          const initJson = await initRes.json();
          if (!initRes.ok) {
            throw new Error(initJson.error || "Failed initializing empty repository.");
          }
          bootstrapFile = undefined;
          filesToBlob = includedFiles.slice(1);
        }
      }

      // Batch blob uploads under ~1.6 MB raw per request (<= 10 files) so Vercel never hits 413
      const uploadedBlobs: Array<{ path: string; sha: string; mode: "100644" }> = [];
      let done = includedFiles.length - filesToBlob.length;

      let batch: Array<{ path: string; contentBase64: string; mode: "100644" }> = [];
      let batchBytes = 0;

      const flushBatch = async () => {
        if (batch.length === 0) return;
        const res = await fetch("/api/github/blob", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            owner: repoData.owner,
            repo: repoData.repo,
            files: batch,
          }),
        });
        const j = await res.json();
        if (!res.ok) {
          throw new Error(j.error || `Blob upload failed (HTTP ${res.status})`);
        }
        for (const b of j.blobs || []) {
          uploadedBlobs.push({ path: b.path, sha: b.sha, mode: "100644" });
        }
        done += batch.length;
        setProgress({
          step: `Uploaded ${done}/${includedFiles.length} files...`,
          done,
          total: includedFiles.length,
        });
        batch = [];
        batchBytes = 0;
      };

      for (const f of filesToBlob) {
        if (batch.length >= 10 || (batch.length > 0 && batchBytes + f.size > 1_600_000)) {
          await flushBatch();
        }
        const b64 = await blobToBase64(f.file);
        batch.push({
          path: finalRepoPath(f.relativePath),
          contentBase64: b64,
          mode: "100644",
        });
        batchBytes += f.size;
      }
      await flushBatch();

      // Create the single atomic commit!
      setProgress({
        step: "Creating single atomic Git commit...",
        done: includedFiles.length,
        total: includedFiles.length,
      });

      const commitRes = await fetch("/api/github/commit", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: repoData.owner,
          repo: repoData.repo,
          branch: repoData.branch,
          newBranch: useNewBranch ? newBranchName.trim() : "",
          message: commitMessage.trim() || "Upload folder via SSE GitBox",
          blobs: uploadedBlobs,
          replaceFolder:
            replaceTargetFolder && cleanRelPath(targetDir)
              ? cleanRelPath(targetDir)
              : "",
          ...(bootstrapFile ? { emptyRepoBootstrap: bootstrapFile } : {}),
        }),
      });
      const commitJson = await commitRes.json();
      if (!commitRes.ok) {
        throw new Error(commitJson.error || "Commit failed.");
      }

      setResult({
        branch: commitJson.branch,
        commitSha: commitJson.commitSha,
        commitUrl: commitJson.commitUrl,
        filesCommitted: includedFiles.length,
      });
      setStaged([]);
      onCommitSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
      setProgress(null);
    }
  }

  if (!user) {
    return (
      <div className="gb-card space-y-4 rounded-3xl p-8 text-center">
        <KeyRound className="mx-auto h-10 w-10 text-indigo-400" />
        <h3 className="gb-text-primary text-base font-black">
          Connect GitHub to Upload Folders &amp; ZIPs
        </h3>
        <p className="gb-text-muted mx-auto max-w-md text-xs leading-relaxed">
          Connect your GitHub account or Personal Access Token to push local
          folders or extracted <code>.zip</code> archives into{" "}
          <strong>
            {repoData.owner}/{repoData.repo}
          </strong>{" "}
          in a single clean commit.
        </p>
        <button
          type="button"
          onClick={onOpenConnect}
          className="inline-flex items-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-xs font-extrabold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500"
        >
          <KeyRound className="h-4 w-4" />
          Connect GitHub Account
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {result && (
        <div className="flex flex-col justify-between gap-3 rounded-3xl border border-emerald-500/45 bg-emerald-500/15 p-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5 text-xs text-emerald-200">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
            <div>
              <div className="text-sm font-extrabold text-white">
                Pushed {result.filesCommitted} file
                {result.filesCommitted === 1 ? "" : "s"} in 1 atomic commit!
              </div>
              <div className="mt-0.5 text-emerald-300">
                Branch: <code>{result.branch}</code> · Commit:{" "}
                <code>{result.commitSha.slice(0, 7)}</code>
              </div>
            </div>
          </div>
          <a
            href={result.commitUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
          >
            View on GitHub
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Hidden File Inputs */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-expect-error webkitdirectory is supported in Chromium/Firefox/Safari
        webkitdirectory=""
        directory=""
        className="hidden"
        onChange={(e) => {
          handleFolderOrFilesSelected(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={zipInputRef}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(e) => {
          void handleZipSelected(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={filesInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          handleFolderOrFilesSelected(e.target.files);
          e.target.value = "";
        }}
      />

      {/* 3 Mobile & Desktop Pickers */}
      <div className="gb-card space-y-4 rounded-3xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="gb-text-primary text-sm font-black">
              1. Pick a Folder, .ZIP Archive, or Files
            </h3>
            <p className="gb-text-muted mt-0.5 text-[11px]">
              On Android mobile, picking a <strong>.ZIP file</strong> extracts
              and preserves every nested folder cleanly!
            </p>
          </div>
          <div className="flex flex-wrap gap-3 text-[11px]">
            <label className="gb-text-secondary flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={stripTopFolder}
                onChange={(e) => setStripTopFolder(e.target.checked)}
                className="h-3.5 w-3.5 accent-indigo-500"
              />
              Unwrap single root folder
            </label>
            <label className="gb-text-secondary flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={ignoreJunk}
                onChange={(e) => setIgnoreJunk(e.target.checked)}
                className="h-3.5 w-3.5 accent-indigo-500"
              />
              Skip <code>node_modules</code> &amp; <code>.git</code>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <button
            type="button"
            disabled={parsing || uploading}
            onClick={() => folderInputRef.current?.click()}
            className="gb-inset flex flex-col items-center gap-2 rounded-2xl p-5 text-center transition hover:border-indigo-500"
          >
            <FolderUp className="h-7 w-7 text-indigo-400" />
            <div className="gb-text-primary text-xs font-extrabold">
              Select Local Folder
            </div>
            <div className="gb-text-muted text-[10px]">
              Preserves full folder tree
            </div>
          </button>

          <button
            type="button"
            disabled={parsing || uploading}
            onClick={() => zipInputRef.current?.click()}
            className="flex flex-col items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-5 text-center transition hover:bg-emerald-500/15"
          >
            {parsing ? (
              <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
            ) : (
              <Archive className="h-7 w-7 text-emerald-400" />
            )}
            <div className="text-xs font-extrabold text-white">
              Upload &amp; Extract .ZIP
            </div>
            <div className="text-[10px] text-emerald-300">
              Best for Android mobile &amp; patch ZIPs
            </div>
          </button>

          <button
            type="button"
            disabled={parsing || uploading}
            onClick={() => filesInputRef.current?.click()}
            className="gb-inset flex flex-col items-center gap-2 rounded-2xl p-5 text-center transition hover:border-indigo-500"
          >
            <FilePlus2 className="h-7 w-7 text-violet-400" />
            <div className="gb-text-primary text-xs font-extrabold">
              Select Multiple Files
            </div>
            <div className="gb-text-muted text-[10px]">
              Upload straight into target path
            </div>
          </button>
        </div>
      </div>

      {/* Commit Settings + Staged Files Review */}
      {staged.length > 0 && (
        <form
          onSubmit={handlePushToGitHub}
          className="gb-card space-y-5 rounded-3xl p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="gb-text-primary text-sm font-black">
                2. Destination &amp; Commit Details
              </h3>
              <p className="gb-text-muted text-[11px]">
                {includedFiles.length} of {staged.length} files selected ·{" "}
                {formatBytes(totalIncludedBytes)}
                {oversizedCount > 0 && (
                  <span className="ml-2 font-bold text-amber-400">
                    ({oversizedCount} file over 3 MB auto-skipped)
                  </span>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStaged([])}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-bold text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear All
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="gb-text-secondary mb-1 block text-xs font-bold">
                Target Folder in Repo (blank = repo root)
              </label>
              <input
                value={targetDir}
                onChange={(e) => setTargetDir(e.target.value)}
                placeholder="e.g. src/components or leave blank for root"
                className="gb-input w-full rounded-xl px-3.5 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="gb-text-secondary mb-1 block text-xs font-bold">
                Commit Message *
              </label>
              <input
                required
                value={commitMessage}
                onChange={(e) => setCommitMessage(e.target.value)}
                placeholder="Describe what you uploaded..."
                className="gb-input w-full rounded-xl px-3.5 py-2 text-xs"
              />
            </div>
          </div>

          <div className="gb-inset space-y-2.5 rounded-2xl p-3.5 text-xs">
            <label className="gb-text-secondary flex items-center gap-2">
              <input
                type="checkbox"
                checked={useNewBranch}
                onChange={(e) => setUseNewBranch(e.target.checked)}
                className="h-4 w-4 accent-indigo-500"
              />
              <GitBranch className="h-3.5 w-3.5 text-indigo-400" />
              Commit to a new branch (branched from <code>{repoData.branch}</code>)
            </label>

            {useNewBranch && (
              <input
                required
                value={newBranchName}
                onChange={(e) => setNewBranchName(e.target.value)}
                placeholder="e.g. feat/new-components"
                className="gb-input w-full rounded-xl px-3 py-2 font-mono text-xs"
              />
            )}

            {cleanRelPath(targetDir) && (
              <label className="gb-text-secondary flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={replaceTargetFolder}
                  onChange={(e) => setReplaceTargetFolder(e.target.checked)}
                  className="h-4 w-4 accent-rose-500"
                />
                Replace <code>{cleanRelPath(targetDir)}/</code> completely (removes
                old files in that folder not in this upload)
              </label>
            )}
          </div>

          {/* Preview Staged File Paths */}
          <div className="gb-inset max-h-64 divide-y divide-slate-800/70 overflow-y-auto rounded-2xl">
            {staged.map((f) => {
              const tooBig = f.size > MAX_SINGLE_FILE_BYTES;
              return (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <button
                    type="button"
                    disabled={tooBig}
                    onClick={() =>
                      setStaged((prev) =>
                        prev.map((x) =>
                          x.id === f.id ? { ...x, included: !x.included } : x
                        )
                      )
                    }
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left disabled:opacity-50"
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        f.included
                          ? "border-indigo-500 bg-indigo-600 text-white"
                          : "border-slate-600"
                      }`}
                    >
                      {f.included && <Check className="h-3 w-3" />}
                    </span>
                    <code className="gb-text-primary truncate font-mono text-[11px]">
                      {finalRepoPath(f.relativePath)}
                    </code>
                  </button>
                  <span
                    className={`shrink-0 font-mono text-[10px] ${
                      tooBig ? "font-bold text-rose-400" : "gb-text-muted"
                    }`}
                  >
                    {formatBytes(f.size)}
                    {tooBig ? " (too large)" : ""}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Progress Bar */}
          {progress && (
            <div className="space-y-1.5">
              <div className="gb-text-secondary flex items-center justify-between text-xs font-semibold">
                <span>{progress.step}</span>
                <span className="font-mono">
                  {Math.round(
                    (progress.done / Math.max(1, progress.total)) * 100
                  )}
                  %
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all"
                  style={{
                    width: `${Math.round(
                      (progress.done / Math.max(1, progress.total)) * 100
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={uploading || includedFiles.length === 0}
              className="inline-flex items-center gap-2 rounded-2xl bg-emerald-600 px-6 py-3 text-xs font-extrabold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-500 disabled:opacity-50"
            >
              {uploading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UploadCloud className="h-4 w-4" />
              )}
              Commit {includedFiles.length} File
              {includedFiles.length === 1 ? "" : "s"} to{" "}
              {useNewBranch && newBranchName.trim()
                ? newBranchName.trim()
                : repoData.branch}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
