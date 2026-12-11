"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  FilePlus2,
  FolderUp,
  GitBranch,
  GitMerge,
  GitPullRequest,
  Layers,
  Loader2,
  SkipForward,
  Trash2,
  UploadCloud,
  Zap,
} from "lucide-react";
import { BranchDropdown } from "@/components/BranchDropdown";
import { CommitMessageFields } from "@/components/CommitMessageFields";
import { SseFileIcon } from "@/components/SseFileIcons";
import type { CommitStyle } from "@/lib/ai-commit";
import {
  combineCommitMessage,
  extractStagedUploadContext,
} from "@/lib/commit-context";
import type { RepoTreeResponse, StagedUploadFile } from "@/lib/types";

const IGNORED_SEGMENTS = new Set([
  ".git",
  "node_modules",
  ".next",
  "__pycache__",
  ".DS_Store",
  "Thumbs.db",
]);

const MAX_SINGLE_FILE_BYTES = 3 * 1024 * 1024;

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

export function UploadWizard({
  repoData,
  initialTargetDir,
  onCommitSuccess,
}: {
  repoData: RepoTreeResponse;
  initialTargetDir: string;
  onCommitSuccess: (switchToBranch?: string) => void;
}) {
  const folderInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<"clean_replace" | "direct">(
    repoData.emptyRepo ? "direct" : "clean_replace"
  );
  const [step, setStep] = useState<number>(1);

  // Shared staging state
  const [staged, setStaged] = useState<StagedUploadFile[]>([]);
  const [targetDir, setTargetDir] = useState(initialTargetDir);
  const [stripTopFolder, setStripTopFolder] = useState(true);
  const [ignoreJunk, setIgnoreJunk] = useState(true);
  const [parsing, setParsing] = useState(false);

  // Clean Replace (4 steps on sse-gitbox)
  const [workBranch, setWorkBranch] = useState("sse-gitbox");
  const [resetIfExists, setResetIfExists] = useState(true);
  const [keepWorkflows, setKeepWorkflows] = useState(false);
  const [deleteMsg, setDeleteMsg] = useState(
    "chore: clear existing files on sse-gitbox before fresh upload"
  );
  const [deleteDesc, setDeleteDesc] = useState("");
  const [uploadMsg, setUploadMsg] = useState(
    "feat: upload fresh files via SSE GitBox"
  );
  const [uploadDesc, setUploadDesc] = useState("");
  const [mergeMsg, setMergeMsg] = useState(
    `Merge sse-gitbox into ${repoData.defaultBranch || "main"}`
  );
  const [mergeDesc, setMergeDesc] = useState("");
  const [deleteBranchAfterMerge, setDeleteBranchAfterMerge] = useState(false);
  const [sourceArchiveName, setSourceArchiveName] = useState("");
  const [lastUploadedPaths, setLastUploadedPaths] = useState<string[]>([]);

  const [branchInfo, setBranchInfo] = useState<{
    branch: string;
    action: string;
    branchUrl: string;
  } | null>(null);
  const [wipeInfo, setWipeInfo] = useState<{
    skipped?: boolean;
    deletedCount: number;
    commitSha: string;
    commitUrl: string;
  } | null>(null);
  const [uploadInfo, setUploadInfo] = useState<{
    branch: string;
    commitSha: string;
    commitUrl: string;
    filesCommitted: number;
  } | null>(null);
  const [mergeInfo, setMergeInfo] = useState<{
    base: string;
    commitSha: string;
    commitUrl: string;
  } | null>(null);

  // Direct Upload (2 steps)
  const [directBranch, setDirectBranch] = useState(repoData.branch);
  useEffect(() => {
    setDirectBranch((prev) =>
      repoData.branches.includes(prev) ? prev : repoData.branch
    );
  }, [repoData.branch, repoData.branches]);
  const [directNewBranchEnabled, setDirectNewBranchEnabled] = useState(false);
  const [directNewBranch, setDirectNewBranch] = useState("");
  const [directReplaceFolder, setDirectReplaceFolder] = useState(false);
  const [directMsg, setDirectMsg] = useState("Upload folder via SSE GitBox");
  const [directDesc, setDirectDesc] = useState("");
  const [directResult, setDirectResult] = useState<{
    branch: string;
    commitSha: string;
    commitUrl: string;
    filesCommitted: number;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{
    label: string;
    done: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const includedFiles = useMemo(
    () => staged.filter((f) => f.included),
    [staged]
  );
  const totalBytes = useMemo(
    () => includedFiles.reduce((acc, f) => acc + f.size, 0),
    [includedFiles]
  );

  function finalRepoPath(rel: string): string {
    const cleanTarget = cleanRelPath(targetDir);
    return cleanTarget ? `${cleanTarget}/${rel}` : rel;
  }

  function unwrapSingleRoot(
    items: Array<{ path: string; file: Blob; size: number }>
  ) {
    if (!stripTopFolder || items.length === 0) return items;
    const roots = new Set(
      items.map((it) => {
        const parts = it.path.split("/");
        return parts.length > 1 ? parts[0] : "";
      })
    );
    if (roots.size === 1) {
      const only = Array.from(roots)[0];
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

  function handleLocalFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    const raw: Array<{ path: string; file: Blob; size: number }> = [];
    for (const f of Array.from(fileList)) {
      const rel = cleanRelPath(
        (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name
      );
      if (!rel) continue;
      if (ignoreJunk && shouldIgnorePath(rel)) continue;
      raw.push({ path: rel, file: f, size: f.size });
    }
    const processed = unwrapSingleRoot(raw);
    const next: StagedUploadFile[] = processed.map((it, idx) => ({
      id: `${Date.now()}-${idx}-${it.path}`,
      relativePath: it.path,
      size: it.size,
      file: it.file,
      included: it.size <= MAX_SINGLE_FILE_BYTES,
    }));
    setStaged(next);
    if (next.length === 0) setError("No valid files selected.");
  }

  async function handleZipFile(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const zf = fileList[0];
    setParsing(true);
    setError(null);
    try {
      const zip = await JSZip.loadAsync(zf);
      const raw: Array<{ path: string; file: Blob; size: number }> = [];
      for (const entry of Object.values(zip.files)) {
        if (entry.dir) continue;
        const rel = cleanRelPath(entry.name);
        if (!rel) continue;
        if (ignoreJunk && shouldIgnorePath(rel)) continue;
        const blob = await entry.async("blob");
        raw.push({ path: rel, file: blob, size: blob.size });
      }
      const processed = unwrapSingleRoot(raw);
      const next: StagedUploadFile[] = processed.map((it, idx) => ({
        id: `${Date.now()}-${idx}-${it.path}`,
        relativePath: it.path,
        size: it.size,
        file: it.file,
        included: it.size <= MAX_SINGLE_FILE_BYTES,
      }));
      setStaged(next);
      setSourceArchiveName(zf.name);
      setUploadMsg(`feat: upload extracted ${zf.name} via SSE GitBox`);
      setDirectMsg(`Extract ${zf.name} via SSE GitBox`);
      if (next.length === 0) setError("ZIP archive contained no valid files.");
    } catch {
      setError("Could not read that .zip archive.");
    } finally {
      setParsing(false);
    }
  }

  async function pushBlobsAndCommit(opts: {
    branch: string;
    newBranch?: string;
    message: string;
    replaceFolder?: string;
    emptyRepo?: boolean;
  }) {
    if (includedFiles.length === 0) {
      throw new Error("Pick a folder, .ZIP archive, or files first.");
    }
    const oversized = includedFiles.find((f) => f.size > MAX_SINGLE_FILE_BYTES);
    if (oversized) {
      throw new Error(
        `"${oversized.relativePath}" is ${formatBytes(
          oversized.size
        )} (max 3 MB per file). Untick it to continue.`
      );
    }

    let bootstrapFile: { path: string; contentBase64: string } | undefined;
    let filesToBlob = includedFiles;

    if (opts.emptyRepo) {
      const first = includedFiles[0];
      bootstrapFile = {
        path: finalRepoPath(first.relativePath),
        contentBase64: await blobToBase64(first.file),
      };
      if (includedFiles.length === 1) {
        filesToBlob = [];
      } else {
        setProgress({
          label: "Initializing empty repository...",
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
            branch: opts.branch,
            message: `Initialize repository (${bootstrapFile.path})`,
            blobs: [],
            emptyRepoBootstrap: bootstrapFile,
          }),
        });
        const initJson = await initRes.json();
        if (!initRes.ok) {
          throw new Error(initJson.error || "Could not initialize empty repo.");
        }
        bootstrapFile = undefined;
        filesToBlob = includedFiles.slice(1);
      }
    }

    const uploadedBlobs: Array<{ path: string; sha: string; mode: "100644" }> = [];
    let done = includedFiles.length - filesToBlob.length;
    let batch: Array<{ path: string; contentBase64: string; mode: "100644" }> = [];
    let batchBytes = 0;

    setProgress({
      label: `Uploading ${done}/${includedFiles.length} files...`,
      done,
      total: includedFiles.length,
    });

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
      if (!res.ok) throw new Error(j.error || "File upload failed.");
      for (const b of j.blobs || []) {
        uploadedBlobs.push({ path: b.path, sha: b.sha, mode: "100644" });
      }
      done += batch.length;
      setProgress({
        label: `Uploaded ${done}/${includedFiles.length} files...`,
        done,
        total: includedFiles.length,
      });
      batch = [];
      batchBytes = 0;
    };

    for (const f of filesToBlob) {
      if (
        batch.length >= 10 ||
        (batch.length > 0 && batchBytes + f.size > 1_600_000)
      ) {
        await flushBatch();
      }
      batch.push({
        path: finalRepoPath(f.relativePath),
        contentBase64: await blobToBase64(f.file),
        mode: "100644",
      });
      batchBytes += f.size;
    }
    await flushBatch();

    setProgress({
      label: "Creating atomic Git commit...",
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
        branch: opts.branch,
        newBranch: opts.newBranch || "",
        message: opts.message,
        blobs: uploadedBlobs,
        replaceFolder: opts.replaceFolder || "",
        removeCleanMarker: true,
        ...(bootstrapFile ? { emptyRepoBootstrap: bootstrapFile } : {}),
      }),
    });
    const commitJson = await commitRes.json();
    if (!commitRes.ok) throw new Error(commitJson.error || "Commit failed.");

    return {
      branch: String(commitJson.branch || opts.branch),
      commitSha: String(commitJson.commitSha || ""),
      commitUrl: String(commitJson.commitUrl || ""),
      filesCommitted: includedFiles.length,
    };
  }

  // ---- CLEAN REPLACE STEP HANDLERS ----
  async function requestAiCommit(
    operation: "upload" | "clean_replace" | "wipe" | "merge",
    style: CommitStyle
  ) {
    const activeBranch =
      operation === "upload"
        ? directNewBranchEnabled && directNewBranch.trim()
          ? directNewBranch.trim()
          : directBranch || repoData.branch
        : branchInfo?.branch || workBranch.trim() || "sse-gitbox";

    let addedPaths: string[] = [];
    let modifiedPaths: string[] = [];
    let deletedPaths: string[] = [];
    let snippets: Array<{
      path: string;
      status: "added" | "modified";
      content: string;
    }> = [];

    if (operation === "merge") {
      if (includedFiles.length > 0) {
        const ctx = await extractStagedUploadContext({
          stagedFiles: includedFiles,
          existingItems: repoData.items,
          resolvePath: finalRepoPath,
        });
        addedPaths = ctx.addedPaths;
        modifiedPaths = ctx.modifiedPaths;
        snippets = ctx.snippets;
      } else {
        modifiedPaths = lastUploadedPaths.slice(0, 150);
      }
    } else if (operation === "upload" || operation === "clean_replace") {
      const ctx = await extractStagedUploadContext({
        stagedFiles: includedFiles,
        existingItems: repoData.items,
        resolvePath: finalRepoPath,
        treatAllAsNew: operation === "clean_replace" && Boolean(wipeInfo),
      });
      addedPaths = ctx.addedPaths;
      modifiedPaths = ctx.modifiedPaths;
      snippets = ctx.snippets;
    } else if (operation === "wipe") {
      const dirClean = cleanRelPath(targetDir);
      deletedPaths = repoData.items
        .filter(
          (i) =>
            i.type === "blob" &&
            (!dirClean || i.path.startsWith(`${dirClean}/`)) &&
            (!keepWorkflows || !i.path.startsWith(".github/"))
        )
        .map((i) => i.path)
        .slice(0, 150);
    }

    const res = await fetch("/api/ai/commit-message", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        owner: repoData.owner,
        repo: repoData.repo,
        branch: activeBranch,
        operation,
        style,
        addedPaths,
        modifiedPaths,
        deletedPaths,
        snippets,
        archiveName: sourceArchiveName || undefined,
        targetFolder: cleanRelPath(targetDir) || undefined,
        headBranch:
          operation === "merge"
            ? branchInfo?.branch || workBranch.trim() || "sse-gitbox"
            : undefined,
        baseBranch:
          operation === "merge" ? repoData.defaultBranch || "main" : undefined,
        deletedCount:
          operation === "wipe"
            ? deletedPaths.length
            : wipeInfo?.deletedCount,
      }),
    });

    const j = await res.json();
    if (!res.ok) {
      throw new Error(j.error || "Could not generate commit message.");
    }
    return {
      title: String(j.title || ""),
      description: String(j.description || ""),
      provider: String(j.provider || ""),
      model: String(j.model || ""),
      fallback: Boolean(j.fallback),
    };
  }

  async function handleStep1Branch() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/github/branch", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: repoData.owner,
          repo: repoData.repo,
          baseBranch: repoData.branch,
          branchName: workBranch.trim() || "sse-gitbox",
          resetIfExists,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Could not create branch.");
      setBranchInfo({
        branch: j.branch,
        action: j.action,
        branchUrl: j.branchUrl,
      });
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Branch step failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleStep2Wipe() {
    const activeWorkBranch = branchInfo?.branch || workBranch.trim() || "sse-gitbox";
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/github/wipe", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: repoData.owner,
          repo: repoData.repo,
          branch: activeWorkBranch,
          targetFolder: cleanRelPath(targetDir),
          keepPrefixes: keepWorkflows ? [".github"] : [],
          message: combineCommitMessage(
            deleteMsg,
            deleteDesc,
            `chore: clear files on ${activeWorkBranch} before upload`
          ),
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Could not clear files.");
      setWipeInfo({
        deletedCount: Number(j.deletedCount || 0),
        commitSha: String(j.commitSha || ""),
        commitUrl: String(j.commitUrl || ""),
      });
      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete step failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleStep3Upload() {
    const activeWorkBranch = branchInfo?.branch || workBranch.trim() || "sse-gitbox";
    setBusy(true);
    setError(null);
    try {
      const uploadedFinalPaths = includedFiles.map((f) =>
        finalRepoPath(f.relativePath)
      );
      const res = await pushBlobsAndCommit({
        branch: activeWorkBranch,
        message: combineCommitMessage(
          uploadMsg,
          uploadDesc,
          "feat: upload fresh files via SSE GitBox"
        ),
      });
      setLastUploadedPaths(uploadedFinalPaths);
      setUploadInfo(res);
      setStaged([]);
      setStep(4);
      onCommitSuccess(activeWorkBranch);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  async function handleStep4Merge() {
    const head = branchInfo?.branch || workBranch.trim() || "sse-gitbox";
    const base = repoData.defaultBranch || "main";
    if (head === base) {
      setError(`Your upload is already on "${base}" — no merge needed.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/github/merge", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: repoData.owner,
          repo: repoData.repo,
          base,
          head,
          commitMessage: combineCommitMessage(
            mergeMsg,
            mergeDesc,
            `Merge ${head} into ${base} via SSE GitBox`
          ),
          deleteHeadBranch: deleteBranchAfterMerge,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Merge failed.");
      setMergeInfo({
        base,
        commitSha: String(j.commitSha || ""),
        commitUrl: String(j.commitUrl || ""),
      });
      onCommitSuccess(base);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Merge failed.");
    } finally {
      setBusy(false);
    }
  }

  // ---- DIRECT UPLOAD HANDLER ----
  async function handleDirectCommit() {
    if (directNewBranchEnabled && !directNewBranch.trim()) {
      setError("Enter a new branch name.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await pushBlobsAndCommit({
        branch: directBranch || repoData.branch,
        newBranch: directNewBranchEnabled ? directNewBranch.trim() : "",
        message: combineCommitMessage(
          directMsg,
          directDesc,
          "Upload folder via SSE GitBox"
        ),
        replaceFolder:
          directReplaceFolder && cleanRelPath(targetDir)
            ? cleanRelPath(targetDir)
            : "",
        emptyRepo: repoData.emptyRepo,
      });
      setDirectResult(res);
      setStaged([]);
      onCommitSuccess(res.branch);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Direct upload failed.");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  const stepsList =
    mode === "clean_replace"
      ? [
          { num: 1, title: "Create Branch", done: Boolean(branchInfo) },
          { num: 2, title: "Clear Old Files", done: Boolean(wipeInfo) },
          { num: 3, title: "Upload & Commit", done: Boolean(uploadInfo) },
          { num: 4, title: "PR / Merge", done: Boolean(mergeInfo) },
        ]
      : [
          { num: 1, title: "Select Files / ZIP", done: includedFiles.length > 0 || Boolean(directResult) },
          { num: 2, title: "Branch & Commit", done: Boolean(directResult) },
        ];

  const prUrl = `https://github.com/${repoData.owner}/${
    repoData.repo
  }/compare/${encodeURIComponent(repoData.defaultBranch || "main")}...${encodeURIComponent(
    branchInfo?.branch || workBranch.trim() || "sse-gitbox"
  )}?expand=1`;

  const fileDropBlock = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="gb-text-muted">
          Choose a folder, a <strong>.ZIP archive</strong> (ideal on Android),
          or individual files:
        </span>
        <div className="flex flex-wrap gap-3">
          <label className="gb-text-secondary flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={stripTopFolder}
              onChange={(e) => setStripTopFolder(e.target.checked)}
              className="h-3.5 w-3.5 accent-blue-500"
            />
            Unwrap root folder
          </label>
          <label className="gb-text-secondary flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={ignoreJunk}
              onChange={(e) => setIgnoreJunk(e.target.checked)}
              className="h-3.5 w-3.5 accent-blue-500"
            />
            Skip <code>node_modules</code> &amp; <code>.git</code>
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <button
          type="button"
          disabled={parsing || busy}
          onClick={() => folderInputRef.current?.click()}
          className="gb-inset flex flex-col items-center gap-2 rounded-2xl p-5 text-center transition hover:border-blue-500"
        >
          <FolderUp className="h-6 w-6 text-blue-400" />
          <div className="gb-text-primary text-xs font-extrabold">
            Select Folder
          </div>
          <div className="gb-text-muted text-[10px]">Nested directory tree</div>
        </button>

        <button
          type="button"
          disabled={parsing || busy}
          onClick={() => zipInputRef.current?.click()}
          className="flex flex-col items-center gap-2 rounded-2xl border border-emerald-500/45 bg-emerald-500/10 p-5 text-center transition hover:bg-emerald-500/15"
        >
          {parsing ? (
            <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
          ) : (
            <Archive className="h-6 w-6 text-emerald-400" />
          )}
          <div className="gb-text-primary text-xs font-extrabold">
            Extract &amp; Upload .ZIP
          </div>
          <div className="text-[10px] font-semibold text-emerald-400">
            Best for Android &amp; patch ZIPs
          </div>
        </button>

        <button
          type="button"
          disabled={parsing || busy}
          onClick={() => filesInputRef.current?.click()}
          className="gb-inset flex flex-col items-center gap-2 rounded-2xl p-5 text-center transition hover:border-blue-500"
        >
          <FilePlus2 className="h-6 w-6 text-violet-400" />
          <div className="gb-text-primary text-xs font-extrabold">
            Select Files
          </div>
          <div className="gb-text-muted text-[10px]">One or multiple files</div>
        </button>
      </div>

      {staged.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="gb-text-secondary font-bold">
              Ready to upload:{" "}
              <strong className="text-emerald-400">{includedFiles.length}</strong>{" "}
              file{includedFiles.length === 1 ? "" : "s"} ({formatBytes(totalBytes)})
            </span>
            <button
              type="button"
              onClick={() => setStaged([])}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold text-rose-400"
            >
              <Trash2 className="h-3 w-3" />
              Clear Selection
            </button>
          </div>
          <div className="gb-inset gb-divider max-h-56 divide-y overflow-y-auto rounded-2xl">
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
                    className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:opacity-50"
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        f.included
                          ? "border-blue-500 bg-blue-600 text-white"
                          : "border-slate-500/60"
                      }`}
                    >
                      {f.included && <Check className="h-3 w-3" />}
                    </span>
                    <SseFileIcon
                      filename={f.relativePath}
                      className="h-4 w-4 shrink-0"
                    />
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
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      {/* Hidden File Inputs */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          handleLocalFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={zipInputRef}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        onChange={(e) => {
          void handleZipFile(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={filesInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          handleLocalFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {/* Mode Switcher Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          disabled={repoData.emptyRepo}
          onClick={() => {
            setMode("clean_replace");
            setStep(1);
            setError(null);
          }}
          className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition disabled:opacity-50 ${
            mode === "clean_replace"
              ? "border-blue-500 bg-blue-500/12"
              : "gb-card hover:border-blue-500/50"
          }`}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-500/20 text-blue-400">
            <Layers className="h-5 w-5" />
          </span>
          <div>
            <div className="gb-text-primary text-xs font-black">
              Clean Replace Wizard (4 Steps)
            </div>
            <p className="gb-text-muted mt-0.5 text-[11px]">
              Creates <code>sse-gitbox</code> branch → clears old files →
              uploads new folder/ZIP → opens PR or merges.
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setMode("direct");
            setStep(1);
            setError(null);
          }}
          className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition ${
            mode === "direct"
              ? "border-emerald-500 bg-emerald-500/12"
              : "gb-card hover:border-emerald-500/50"
          }`}
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-400">
            <Zap className="h-5 w-5" />
          </span>
          <div>
            <div className="gb-text-primary text-xs font-black">
              Direct Upload (2 Steps)
            </div>
            <p className="gb-text-muted mt-0.5 text-[11px]">
              Pick a folder or <code>.zip</code> and push a single atomic commit
              straight to any branch without wiping untouched files.
            </p>
          </div>
        </button>
      </div>

      {/* Visual Stepper Progress Bar */}
      <div className="gb-card rounded-2xl p-3 sm:p-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {stepsList.map((s) => {
            const isActive = step === s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => setStep(s.num)}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
                  isActive
                    ? "border-blue-500 bg-blue-500/15"
                    : s.done
                      ? "border-emerald-500/40 bg-emerald-500/10"
                      : "gb-inset opacity-75 hover:opacity-100"
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-black ${
                    s.done
                      ? "bg-emerald-500 text-zinc-950"
                      : isActive
                        ? "bg-blue-600 text-white"
                        : "bg-slate-700 text-slate-300"
                  }`}
                >
                  {s.done ? <Check className="h-3.5 w-3.5" /> : s.num}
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

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {progress && (
        <div className="gb-card space-y-1.5 rounded-2xl p-4">
          <div className="gb-text-secondary flex items-center justify-between text-xs font-bold">
            <span>{progress.label}</span>
            <span className="font-mono">
              {Math.round((progress.done / Math.max(1, progress.total)) * 100)}%
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800/70">
            <div
              className="h-full rounded-full bg-gradient-to-r from-blue-500 to-emerald-400 transition-all"
              style={{
                width: `${Math.round(
                  (progress.done / Math.max(1, progress.total)) * 100
                )}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* ==================== CLEAN REPLACE: 1 FOCUSED STEP AT A TIME ==================== */}
      {mode === "clean_replace" && step === 1 && (
        <section className="gb-card space-y-5 rounded-3xl p-6">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-blue-400">
              Step 1 of 4
            </div>
            <h2 className="gb-text-primary mt-1 text-lg font-black">
              Prepare Working Branch
            </h2>
            <p className="gb-text-muted mt-1 text-xs">
              We create (or reset) branch <code>{workBranch || "sse-gitbox"}</code>{" "}
              from <code>{repoData.branch}</code> so your main branch stays
              protected while you clear old files and upload new code.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="gb-text-secondary mb-1 block text-xs font-bold">
                Working Branch Name
              </label>
              <input
                value={workBranch}
                onChange={(e) => setWorkBranch(e.target.value)}
                placeholder="sse-gitbox"
                className="gb-input w-full rounded-xl px-3.5 py-2.5 font-mono text-xs"
              />
            </div>
            <div className="flex items-end">
              <label className="gb-text-secondary flex items-center gap-2 pb-2.5 text-xs">
                <input
                  type="checkbox"
                  checked={resetIfExists}
                  onChange={(e) => setResetIfExists(e.target.checked)}
                  className="h-4 w-4 accent-blue-500"
                />
                Reset to latest <code>{repoData.branch}</code> if branch exists
              </label>
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStep1Branch()}
              className="inline-flex items-center gap-2 rounded-2xl bg-blue-600 px-6 py-3 text-xs font-extrabold text-white shadow-lg shadow-blue-600/25 hover:bg-blue-500 disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <GitBranch className="h-4 w-4" />
              )}
              Create / Prepare Branch &amp; Continue
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {mode === "clean_replace" && step === 2 && (
        <section className="gb-card space-y-5 rounded-3xl p-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-rose-400">
                Step 2 of 4
              </div>
              <h2 className="gb-text-primary mt-1 text-lg font-black">
                Delete Old Files on{" "}
                <code>{branchInfo?.branch || workBranch}</code>
              </h2>
              <p className="gb-text-muted mt-1 text-xs">
                Removes existing files in a dedicated delete commit so renamed or
                obsolete files don&apos;t linger after upload.
              </p>
            </div>
            {branchInfo && (
              <a
                href={branchInfo.branchUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-bold text-emerald-400"
              >
                Branch ready
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          <div>
            <label className="gb-text-secondary mb-1 block text-xs font-bold">
              Folder Scope (blank = wipe entire branch)
            </label>
            <input
              value={targetDir}
              onChange={(e) => setTargetDir(e.target.value)}
              placeholder="Leave blank to clear entire repo"
              className="gb-input w-full rounded-xl px-3.5 py-2.5 font-mono text-xs"
            />
          </div>

          <CommitMessageFields
            titleLabel="Delete Commit Title"
            title={deleteMsg}
            description={deleteDesc}
            disabled={busy}
            onTitleChange={setDeleteMsg}
            onDescriptionChange={setDeleteDesc}
            onGenerate={(style) => requestAiCommit("wipe", style)}
          />

          <label className="gb-text-secondary flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={keepWorkflows}
              onChange={(e) => setKeepWorkflows(e.target.checked)}
              className="h-4 w-4 accent-blue-500"
            />
            Preserve <code>.github/</code> workflows while deleting files
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="gb-inset gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setWipeInfo({
                    skipped: true,
                    deletedCount: 0,
                    commitSha: "",
                    commitUrl: "",
                  });
                  setStep(3);
                }}
                className="gb-inset gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold hover:border-blue-500"
              >
                <SkipForward className="h-3.5 w-3.5" />
                Skip Delete
              </button>

              <button
                type="button"
                disabled={busy || !branchInfo}
                onClick={() => void handleStep2Wipe()}
                className="inline-flex items-center gap-2 rounded-2xl bg-rose-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-rose-600/25 hover:bg-rose-500 disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                Delete Files &amp; Push Commit
              </button>
            </div>
          </div>
        </section>
      )}

      {mode === "clean_replace" && step === 3 && (
        <section className="gb-card space-y-5 rounded-3xl p-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-400">
                Step 3 of 4
              </div>
              <h2 className="gb-text-primary mt-1 text-lg font-black">
                Upload New Folder / .ZIP &amp; Push Commit
              </h2>
              <p className="gb-text-muted mt-1 text-xs">
                Target branch:{" "}
                <code>{branchInfo?.branch || workBranch}</code>
                {cleanRelPath(targetDir)
                  ? ` · Folder: /${cleanRelPath(targetDir)}`
                  : " · Repo Root"}
              </p>
            </div>
            {wipeInfo && !wipeInfo.skipped && (
              <a
                href={wipeInfo.commitUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-3 py-1 text-[11px] font-bold text-rose-400"
              >
                Cleared {wipeInfo.deletedCount} files
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          {fileDropBlock}

          <CommitMessageFields
            titleLabel="Upload Commit Title"
            title={uploadMsg}
            description={uploadDesc}
            disabled={busy}
            canGenerate={includedFiles.length > 0}
            onTitleChange={setUploadMsg}
            onDescriptionChange={setUploadDesc}
            onGenerate={(style) => requestAiCommit("clean_replace", style)}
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
              disabled={busy || !branchInfo || includedFiles.length === 0}
              onClick={() => void handleStep3Upload()}
              className="inline-flex items-center gap-2 rounded-2xl bg-emerald-600 px-6 py-3 text-xs font-extrabold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-500 disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UploadCloud className="h-4 w-4" />
              )}
              Upload {includedFiles.length || ""} File
              {includedFiles.length === 1 ? "" : "s"} &amp; Commit
            </button>
          </div>
        </section>
      )}

      {mode === "clean_replace" && step === 4 && (
        <section className="gb-card space-y-5 rounded-3xl border-emerald-500/40 p-6">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-400">
              Step 4 of 4 — Complete
            </div>
            <h2 className="gb-text-primary mt-1 text-lg font-black">
              Review, Open Pull Request, or Merge into{" "}
              <code>{repoData.defaultBranch}</code>
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {wipeInfo && !wipeInfo.skipped && (
              <a
                href={wipeInfo.commitUrl}
                target="_blank"
                rel="noreferrer"
                className="gb-inset flex items-center justify-between rounded-2xl p-3.5 text-xs hover:border-blue-500"
              >
                <div>
                  <div className="font-bold text-rose-400">Delete Commit</div>
                  <div className="gb-text-muted text-[11px]">
                    Cleared {wipeInfo.deletedCount} files ·{" "}
                    <code>{wipeInfo.commitSha.slice(0, 7)}</code>
                  </div>
                </div>
                <ExternalLink className="gb-text-muted h-4 w-4" />
              </a>
            )}
            {uploadInfo && (
              <a
                href={uploadInfo.commitUrl}
                target="_blank"
                rel="noreferrer"
                className="gb-inset flex items-center justify-between rounded-2xl p-3.5 text-xs hover:border-blue-500"
              >
                <div>
                  <div className="font-bold text-emerald-400">Upload Commit</div>
                  <div className="gb-text-muted text-[11px]">
                    Pushed {uploadInfo.filesCommitted} files ·{" "}
                    <code>{uploadInfo.commitSha.slice(0, 7)}</code>
                  </div>
                </div>
                <ExternalLink className="gb-text-muted h-4 w-4" />
              </a>
            )}
          </div>

          {mergeInfo ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 p-4 text-xs text-emerald-300">
              <span className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                Merged cleanly into <code>{mergeInfo.base}</code>!
              </span>
              <a
                href={mergeInfo.commitUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-extrabold underline"
              >
                View Merge Commit
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          ) : (
            <div className="space-y-4 pt-2">
              <CommitMessageFields
                titleLabel="Merge Commit Title"
                title={mergeMsg}
                description={mergeDesc}
                disabled={busy}
                onTitleChange={setMergeMsg}
                onDescriptionChange={setMergeDesc}
                onGenerate={(style) => requestAiCommit("merge", style)}
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="gb-text-secondary flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={deleteBranchAfterMerge}
                  onChange={(e) => setDeleteBranchAfterMerge(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
                Delete <code>{branchInfo?.branch || workBranch}</code> after
                merging
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={prUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-500/45 bg-blue-500/15 px-4 py-2.5 text-xs font-extrabold text-blue-400 hover:bg-blue-500/25"
                >
                  <GitPullRequest className="h-3.5 w-3.5" />
                  Open Pull Request
                  <ExternalLink className="h-3 w-3" />
                </a>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleStep4Merge()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-500 disabled:opacity-50"
                >
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <GitMerge className="h-3.5 w-3.5" />
                  )}
                  Merge into {repoData.defaultBranch}
                </button>
              </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ==================== DIRECT UPLOAD: 2 FOCUSED STEPS ==================== */}
      {mode === "direct" && step === 1 && (
        <section className="gb-card space-y-5 rounded-3xl p-6">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-400">
              Step 1 of 2
            </div>
            <h2 className="gb-text-primary mt-1 text-lg font-black">
              Pick Folder, .ZIP Archive, or Files
            </h2>
          </div>

          {fileDropBlock}

          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={includedFiles.length === 0}
              onClick={() => setStep(2)}
              className="inline-flex items-center gap-2 rounded-2xl bg-blue-600 px-6 py-3 text-xs font-extrabold text-white shadow-lg shadow-blue-600/25 hover:bg-blue-500 disabled:opacity-50"
            >
              Next: Choose Branch &amp; Commit
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </section>
      )}

      {mode === "direct" && step === 2 && (
        <section className="gb-card space-y-5 rounded-3xl p-6">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-400">
              Step 2 of 2
            </div>
            <h2 className="gb-text-primary mt-1 text-lg font-black">
              Destination Branch &amp; Commit
            </h2>
          </div>

          {directResult && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 p-4 text-xs text-emerald-300">
              <span className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                Committed {directResult.filesCommitted} files to{" "}
                <code>{directResult.branch}</code> (
                <code>{directResult.commitSha.slice(0, 7)}</code>)
              </span>
              <a
                href={directResult.commitUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-extrabold underline"
              >
                View on GitHub
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="gb-text-secondary mb-1 block text-xs font-bold">
                Target Branch
              </label>
              <BranchDropdown
                branches={repoData.branches}
                activeBranch={directBranch}
                defaultBranch={repoData.defaultBranch}
                onSelect={setDirectBranch}
              />
            </div>

            <div>
              <label className="gb-text-secondary mb-1 block text-xs font-bold">
                Target Folder (blank = root)
              </label>
              <input
                value={targetDir}
                onChange={(e) => setTargetDir(e.target.value)}
                placeholder="e.g. src/components"
                className="gb-input w-full rounded-xl px-3.5 py-2.5 font-mono text-xs"
              />
            </div>
          </div>

          <CommitMessageFields
            titleLabel="Commit Title"
            title={directMsg}
            description={directDesc}
            disabled={busy}
            canGenerate={includedFiles.length > 0}
            onTitleChange={setDirectMsg}
            onDescriptionChange={setDirectDesc}
            onGenerate={(style) => requestAiCommit("upload", style)}
          />

          <div className="gb-inset space-y-2.5 rounded-2xl p-4 text-xs">
            <label className="gb-text-secondary flex items-center gap-2">
              <input
                type="checkbox"
                checked={directNewBranchEnabled}
                onChange={(e) => setDirectNewBranchEnabled(e.target.checked)}
                className="h-4 w-4 accent-blue-500"
              />
              Create a new branch instead of committing to{" "}
              <code>{directBranch}</code>
            </label>
            {directNewBranchEnabled && (
              <input
                value={directNewBranch}
                onChange={(e) => setDirectNewBranch(e.target.value)}
                placeholder="e.g. feat/new-folder"
                className="gb-input w-full rounded-xl px-3 py-2 font-mono text-xs"
              />
            )}
            {cleanRelPath(targetDir) && (
              <label className="gb-text-secondary flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={directReplaceFolder}
                  onChange={(e) => setDirectReplaceFolder(e.target.checked)}
                  className="h-4 w-4 accent-rose-500"
                />
                Replace <code>{cleanRelPath(targetDir)}/</code> completely
                (deletes old files inside that folder only)
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="gb-inset gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Files
            </button>

            <button
              type="button"
              disabled={busy || includedFiles.length === 0}
              onClick={() => void handleDirectCommit()}
              className="inline-flex items-center gap-2 rounded-2xl bg-emerald-600 px-6 py-3 text-xs font-extrabold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-500 disabled:opacity-50"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UploadCloud className="h-4 w-4" />
              )}
              Commit {includedFiles.length} File
              {includedFiles.length === 1 ? "" : "s"}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
