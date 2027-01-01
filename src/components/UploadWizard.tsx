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
  FileDiff,
  FilePlus2,
  FolderUp,
  GitBranch,
  GitMerge,
  GitPullRequest,
  Layers,
  Loader2,
  Lock,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Trash2,
  UploadCloud,
  Zap,
} from "lucide-react";
import { BranchDropdown } from "@/components/BranchDropdown";
import { CommitMessageFields } from "@/components/CommitMessageFields";
import { FileDiffModal } from "@/components/FileDiffModal";
import { SseFileIcon } from "@/components/SseFileIcons";
import type { CommitStyle } from "@/lib/ai-commit";
import {
  combineCommitMessage,
  extractStagedUploadContext,
} from "@/lib/commit-context";
import {
  buildBlobShaMap,
  classifyFileDiff,
  computeGitBlobHashes,
} from "@/lib/git-blob-hash";
import {
  DEFAULT_STEP_MAX_FILES,
  STEP_SIZE_OPTIONS,
  shouldUseStepUpload,
  splitFilesIntoUploadSteps,
  type UploadStepChunk,
} from "@/lib/upload-chunks";
import type {
  CommitCoAuthor,
  GitTreeItem,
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

const MAX_SINGLE_FILE_BYTES = 3 * 1024 * 1024;
const MAX_BLOB_BATCH_FILES = 6;
const MAX_BLOB_BATCH_BYTES = 1_400_000;
const INTER_BATCH_DELAY_MS = 250;
const INTER_STEP_DELAY_MS = 1_500;
const MAX_CLIENT_RETRIES = 3;
const PREVIEW_PAGE_SIZE = 150;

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readApiJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text().catch(() => "");
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    const trimmed = text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    return {
      error:
        res.status === 413
          ? "Upload batch payload was too large for the server (HTTP 413)."
          : res.status === 504
            ? "Server timed out while talking to GitHub (HTTP 504)."
            : trimmed
              ? `HTTP ${res.status}: ${trimmed.slice(0, 160)}`
              : `Server returned HTTP ${res.status}.`,
    };
  }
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
  onOpenPullRequestTab,
}: {
  repoData: RepoTreeResponse;
  initialTargetDir: string;
  onCommitSuccess: (switchToBranch?: string) => void;
  onOpenPullRequestTab?: (headBranch: string) => void;
}) {
  const folderInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);
  const blobTextCacheRef = useRef<Map<string, string | null>>(new Map());
  const uploadedBlobCacheRef = useRef<Map<string, string>>(new Map());
  const pauseRequestedRef = useRef(false);
  const [diffModalIndex, setDiffModalIndex] = useState<number | null>(null);

  const [mode, setMode] = useState<"clean_replace" | "direct">(
    repoData.emptyRepo ? "direct" : "clean_replace"
  );
  const [step, setStep] = useState<number>(1);

  // Shared staging state
  const [staged, setStaged] = useState<StagedUploadFile[]>([]);
  const [targetDir, setTargetDir] = useState(initialTargetDir);
  const [stripTopFolder, setStripTopFolder] = useState(true);
  const [ignoreJunk, setIgnoreJunk] = useState(true);
  const [skipUnchanged, setSkipUnchanged] = useState(true);
  const [diffFilter, setDiffFilter] = useState<"changed" | "all" | "unchanged">(
    "changed"
  );
  const [previewLimit, setPreviewLimit] = useState(PREVIEW_PAGE_SIZE);
  const [parsing, setParsing] = useState(false);
  const [hashingProgress, setHashingProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [branchTrees, setBranchTrees] = useState<Record<string, GitTreeItem[]>>(
    () => ({ [repoData.branch]: repoData.items })
  );
  const [loadingBranchTree, setLoadingBranchTree] = useState(false);

  // Large-upload step-by-step chunking state
  const [stepBatchSize, setStepBatchSize] = useState<number>(
    DEFAULT_STEP_MAX_FILES
  );
  const [uploadSteps, setUploadSteps] = useState<UploadStepChunk[]>([]);
  const [autoUploading, setAutoUploading] = useState(false);

  useEffect(() => {
    setBranchTrees((prev) => ({
      ...prev,
      [repoData.branch]: repoData.items,
    }));
  }, [repoData.branch, repoData.items]);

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
    filesUploaded: number;
    filesSkipped: number;
    blobsReused: number;
    stepsCompleted?: number;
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
  const [coAuthors, setCoAuthors] = useState<CommitCoAuthor[]>([]);
  const [directResult, setDirectResult] = useState<{
    branch: string;
    commitSha: string;
    commitUrl: string;
    filesCommitted: number;
    filesUploaded: number;
    filesSkipped: number;
    blobsReused: number;
    stepsCompleted?: number;
  } | null>(null);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{
    label: string;
    done: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const comparisonBranch =
    mode === "direct" ? directBranch || repoData.branch : repoData.branch;

  useEffect(() => {
    if (
      repoData.emptyRepo ||
      !comparisonBranch ||
      branchTrees[comparisonBranch]
    ) {
      return;
    }
    let cancelled = false;
    setLoadingBranchTree(true);
    fetch(
      `/api/github/tree?owner=${encodeURIComponent(
        repoData.owner
      )}&repo=${encodeURIComponent(
        repoData.repo
      )}&branch=${encodeURIComponent(comparisonBranch)}`,
      { cache: "no-store", credentials: "include" }
    )
      .then((r) => (r.ok ? r.json() : null))
      .then((d: RepoTreeResponse | null) => {
        if (!cancelled && d && Array.isArray(d.items)) {
          setBranchTrees((prev) => ({
            ...prev,
            [comparisonBranch]: d.items,
          }));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingBranchTree(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    comparisonBranch,
    branchTrees,
    repoData.emptyRepo,
    repoData.owner,
    repoData.repo,
  ]);

  const activeTreeItems = useMemo(
    () => branchTrees[comparisonBranch] ?? repoData.items,
    [branchTrees, comparisonBranch, repoData.items]
  );

  const existingShaMap = useMemo(
    () => buildBlobShaMap(activeTreeItems),
    [activeTreeItems]
  );

  function finalRepoPath(rel: string): string {
    const cleanTarget = cleanRelPath(targetDir);
    return cleanTarget ? `${cleanTarget}/${rel}` : rel;
  }

  function blobCacheKey(f: StagedUploadFile): string {
    return `${finalRepoPath(f.relativePath)}::${f.size}::${f.gitSha || ""}`;
  }

  // Re-evaluate diff status whenever target folder, target branch tree, or skipUnchanged changes
  useEffect(() => {
    setStaged((prev) => {
      if (prev.length === 0) return prev;
      const cleanTarget = cleanRelPath(targetDir);
      let changedAny = false;
      const next = prev.map((item) => {
        if (!item.gitSha) return item;
        const repoPath = cleanTarget
          ? `${cleanTarget}/${item.relativePath}`
          : item.relativePath;
        const { diffStatus, existingSha } = classifyFileDiff({
          gitSha: item.gitSha,
          lfGitSha: item.lfGitSha,
          existingSha: existingShaMap.get(repoPath),
        });
        const nextIncluded =
          item.size > MAX_SINGLE_FILE_BYTES
            ? false
            : skipUnchanged
              ? diffStatus !== "unchanged"
              : true;

        if (
          item.diffStatus !== diffStatus ||
          item.existingSha !== existingSha ||
          item.included !== nextIncluded
        ) {
          changedAny = true;
          return {
            ...item,
            diffStatus,
            existingSha,
            included: nextIncluded,
          };
        }
        return item;
      });
      return changedAny ? next : prev;
    });
  }, [targetDir, existingShaMap, skipUnchanged]);

  const didWipeBranch = Boolean(
    mode === "clean_replace" && wipeInfo && !wipeInfo.skipped
  );

  const includedFiles = useMemo(
    () => staged.filter((f) => f.included),
    [staged]
  );
  const diffStats = useMemo(() => {
    let newCount = 0;
    let modifiedCount = 0;
    let unchangedCount = 0;
    let savedBytes = 0;
    for (const f of staged) {
      if (f.diffStatus === "new") newCount += 1;
      else if (f.diffStatus === "modified") modifiedCount += 1;
      else if (f.diffStatus === "unchanged") {
        unchangedCount += 1;
        if (!f.included || didWipeBranch) savedBytes += f.size;
      }
    }
    return { newCount, modifiedCount, unchangedCount, savedBytes };
  }, [staged, didWipeBranch]);

  const unchangedReusableFiles = useMemo(
    () =>
      staged.filter(
        (f) =>
          f.diffStatus === "unchanged" &&
          Boolean(f.existingSha) &&
          !f.included
      ),
    [staged]
  );

  const visibleStaged = useMemo(() => {
    if (diffFilter === "changed") {
      return staged.filter((f) => f.diffStatus !== "unchanged" || f.included);
    }
    if (diffFilter === "unchanged") {
      return staged.filter((f) => f.diffStatus === "unchanged");
    }
    return staged;
  }, [staged, diffFilter]);

  const changedStagedFiles = useMemo(
    () => staged.filter((f) => f.diffStatus !== "unchanged"),
    [staged]
  );

  const totalBytes = useMemo(
    () => includedFiles.reduce((acc, f) => acc + f.size, 0),
    [includedFiles]
  );

  const isLargeUpload = useMemo(
    () => shouldUseStepUpload(includedFiles),
    [includedFiles]
  );

  const hasStartedSteps = useMemo(
    () =>
      uploadSteps.some(
        (s) =>
          s.status === "done" ||
          s.status === "error" ||
          s.status === "uploading"
      ),
    [uploadSteps]
  );

  const completedStepsCount = useMemo(
    () => uploadSteps.filter((s) => s.status === "done").length,
    [uploadSteps]
  );

  const completedStepFilesCount = useMemo(
    () =>
      uploadSteps.reduce(
        (acc, s) => acc + (s.status === "done" ? s.files.length : 0),
        0
      ),
    [uploadSteps]
  );

  const nextPendingStepIndex = useMemo(
    () => uploadSteps.findIndex((s) => s.status !== "done"),
    [uploadSteps]
  );

  // Build or rebuild the multi-step upload queue whenever included files or step size changes
  // (as long as no step has already started executing).
  useEffect(() => {
    if (!isLargeUpload) {
      setUploadSteps((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    setUploadSteps((prev) => {
      const alreadyStarted = prev.some(
        (s) =>
          s.status === "done" ||
          s.status === "error" ||
          s.status === "uploading"
      );
      if (alreadyStarted) return prev;
      return splitFilesIntoUploadSteps(includedFiles, stepBatchSize);
    });
  }, [includedFiles, isLargeUpload, stepBatchSize]);

  useEffect(() => {
    setPreviewLimit(PREVIEW_PAGE_SIZE);
  }, [diffFilter, staged.length]);

  function resetUploadPlan() {
    if (busy) return;
    pauseRequestedRef.current = false;
    setError(null);
    setUploadSteps(
      isLargeUpload
        ? splitFilesIntoUploadSteps(includedFiles, stepBatchSize)
        : []
    );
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

  async function stageAndDiffItems(
    processed: Array<{ path: string; file: Blob; size: number }>
  ): Promise<StagedUploadFile[]> {
    if (processed.length === 0) return [];
    const cleanTarget = cleanRelPath(targetDir);
    const out: StagedUploadFile[] = new Array(processed.length);
    const HASH_CONCURRENCY = 16;
    const stamp = Date.now();

    setHashingProgress({ done: 0, total: processed.length });
    try {
      for (let i = 0; i < processed.length; i += HASH_CONCURRENCY) {
        const chunk = processed.slice(i, i + HASH_CONCURRENCY);
        await Promise.all(
          chunk.map(async (it, offset) => {
            const idx = i + offset;
            const repoPath = cleanTarget ? `${cleanTarget}/${it.path}` : it.path;
            const existingSha = existingShaMap.get(repoPath);

            // Fast path: if file doesn't exist in repo, it's definitely "new"
            if (!existingSha) {
              out[idx] = {
                id: `${stamp}-${idx}-${it.path}`,
                relativePath: it.path,
                size: it.size,
                file: it.file,
                included: it.size <= MAX_SINGLE_FILE_BYTES,
                diffStatus: "new",
              };
              return;
            }

            const hashes = await computeGitBlobHashes(it.file);
            const { diffStatus, existingSha: matchedSha } = classifyFileDiff({
              gitSha: hashes.gitSha,
              lfGitSha: hashes.lfGitSha,
              existingSha,
            });
            const included =
              it.size > MAX_SINGLE_FILE_BYTES
                ? false
                : skipUnchanged
                  ? diffStatus !== "unchanged"
                  : true;

            out[idx] = {
              id: `${stamp}-${idx}-${it.path}`,
              relativePath: it.path,
              size: it.size,
              file: it.file,
              included,
              gitSha: hashes.gitSha,
              lfGitSha: hashes.lfGitSha,
              diffStatus,
              existingSha: matchedSha,
            };
          })
        );
        setHashingProgress({
          done: Math.min(processed.length, i + chunk.length),
          total: processed.length,
        });
      }
    } finally {
      setHashingProgress(null);
    }

    const hasChanged = out.some((f) => f.diffStatus !== "unchanged");
    const hasUnchanged = out.some((f) => f.diffStatus === "unchanged");
    setDiffFilter(hasChanged && hasUnchanged ? "changed" : "all");
    return out;
  }

  async function handleLocalFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setParsing(true);
    setError(null);
    uploadedBlobCacheRef.current.clear();
    setUploadSteps([]);
    try {
      const raw: Array<{ path: string; file: Blob; size: number }> = [];
      for (const f of Array.from(fileList)) {
        const rel = cleanRelPath(
          (f as File & { webkitRelativePath?: string }).webkitRelativePath ||
            f.name
        );
        if (!rel) continue;
        if (ignoreJunk && shouldIgnorePath(rel)) continue;
        raw.push({ path: rel, file: f, size: f.size });
      }
      const processed = unwrapSingleRoot(raw);
      const next = await stageAndDiffItems(processed);
      setStaged(next);
      setSourceArchiveName("");
      if (next.length === 0) setError("No valid files selected.");
    } finally {
      setParsing(false);
    }
  }

  async function handleZipFile(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const zf = fileList[0];
    setParsing(true);
    setError(null);
    uploadedBlobCacheRef.current.clear();
    setUploadSteps([]);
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
      const next = await stageAndDiffItems(processed);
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

  async function waitWithCountdown(
    seconds: number,
    labelPrefix: string,
    done: number,
    total: number
  ) {
    const safeSec = Math.max(1, Math.min(60, Math.ceil(seconds)));
    for (let remaining = safeSec; remaining > 0; remaining -= 1) {
      setProgress({
        label: `${labelPrefix} — retrying in ${remaining}s...`,
        done,
        total,
      });
      await sleep(1_000);
    }
  }

  async function pushBlobsAndCommit(opts: {
    branch: string;
    newBranch?: string;
    message: string;
    replaceFolder?: string;
    emptyRepo?: boolean;
    reuseUnchangedAfterWipe?: boolean;
    removeCleanMarker?: boolean;
    filesOverride?: StagedUploadFile[];
    extraPreservePaths?: string[];
    stepContext?: { stepNumber: number; totalSteps: number };
    onFileProgress?: (uploadedInStep: number) => void;
  }) {
    const targetFiles = opts.filesOverride ?? includedFiles;
    const stepPrefix = opts.stepContext
      ? `Step ${opts.stepContext.stepNumber}/${opts.stepContext.totalSteps} · `
      : "";

    // Unchanged files whose existing GitHub blob SHA can be reused without re-uploading
    const reusableBlobs: Array<{ path: string; sha: string; mode: "100644" }> =
      opts.reuseUnchangedAfterWipe
        ? unchangedReusableFiles
            .filter((f) => Boolean(f.existingSha))
            .map((f) => ({
              path: finalRepoPath(f.relativePath),
              sha: String(f.existingSha),
              mode: "100644" as const,
            }))
        : [];

    // Paths to keep untouched when replaceFolder is enabled without re-uploading them
    const preservePaths =
      opts.replaceFolder && !opts.reuseUnchangedAfterWipe
        ? Array.from(
            new Set([
              ...staged
                .filter((f) => f.diffStatus === "unchanged" && !f.included)
                .map((f) => finalRepoPath(f.relativePath)),
              ...(opts.extraPreservePaths || []),
            ])
          )
        : opts.extraPreservePaths || [];

    if (
      targetFiles.length === 0 &&
      reusableBlobs.length === 0 &&
      !opts.replaceFolder
    ) {
      throw new Error(
        staged.length > 0 && diffStats.unchangedCount === staged.length
          ? "All selected files are already identical to the repository — nothing changed to upload."
          : "Pick a folder, .ZIP archive, or files first."
      );
    }

    const oversized = targetFiles.find((f) => f.size > MAX_SINGLE_FILE_BYTES);
    if (oversized) {
      throw new Error(
        `"${oversized.relativePath}" is ${formatBytes(
          oversized.size
        )} (max 3 MB per file). Untick it to continue.`
      );
    }

    let bootstrapFile: { path: string; contentBase64: string } | undefined;
    let filesToBlob = targetFiles;

    if (opts.emptyRepo && targetFiles.length > 0) {
      const first = targetFiles[0];
      bootstrapFile = {
        path: finalRepoPath(first.relativePath),
        contentBase64: await blobToBase64(first.file),
      };
      if (targetFiles.length === 1) {
        filesToBlob = [];
      } else {
        setProgress({
          label: `${stepPrefix}Initializing empty repository...`,
          done: 0,
          total: targetFiles.length,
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
        const initJson = await readApiJson(initRes);
        if (!initRes.ok) {
          throw new Error(
            String(initJson.error || "Could not initialize empty repo.")
          );
        }
        bootstrapFile = undefined;
        filesToBlob = targetFiles.slice(1);
      }
    }

    const uploadedBlobs: Array<{ path: string; sha: string; mode: "100644" }> =
      [...reusableBlobs];
    const uploadTotal = Math.max(1, targetFiles.length);
    let done = targetFiles.length - filesToBlob.length;

    // Split out files that were already uploaded & cached in an earlier retry attempt
    const pendingFiles: StagedUploadFile[] = [];
    for (const f of filesToBlob) {
      const cachedSha = uploadedBlobCacheRef.current.get(blobCacheKey(f));
      if (cachedSha) {
        uploadedBlobs.push({
          path: finalRepoPath(f.relativePath),
          sha: cachedSha,
          mode: "100644",
        });
        done += 1;
      } else {
        pendingFiles.push(f);
      }
    }

    if (done > 0) {
      opts.onFileProgress?.(done);
    }

    if (pendingFiles.length > 0) {
      setProgress({
        label: `${stepPrefix}Uploading ${done}/${targetFiles.length} files...`,
        done,
        total: uploadTotal,
      });
    }

    // Group pending files into safe micro-batches (<= 6 files and <= 1.4 MB raw)
    const microBatches: StagedUploadFile[][] = [];
    let currentMicro: StagedUploadFile[] = [];
    let currentMicroBytes = 0;

    for (const f of pendingFiles) {
      if (
        currentMicro.length >= MAX_BLOB_BATCH_FILES ||
        (currentMicro.length > 0 &&
          currentMicroBytes + f.size > MAX_BLOB_BATCH_BYTES)
      ) {
        microBatches.push(currentMicro);
        currentMicro = [];
        currentMicroBytes = 0;
      }
      currentMicro.push(f);
      currentMicroBytes += f.size;
    }
    if (currentMicro.length > 0) {
      microBatches.push(currentMicro);
    }

    for (let batchIdx = 0; batchIdx < microBatches.length; batchIdx += 1) {
      if (batchIdx > 0) {
        await sleep(INTER_BATCH_DELAY_MS);
      }

      let remainingInBatch = microBatches[batchIdx];

      for (let attempt = 0; attempt <= MAX_CLIENT_RETRIES; attempt += 1) {
        if (remainingInBatch.length === 0) break;

        const payloadFiles = await Promise.all(
          remainingInBatch.map(async (f) => ({
            path: finalRepoPath(f.relativePath),
            contentBase64: await blobToBase64(f.file),
            mode: "100644" as const,
          }))
        );

        let res: Response | null = null;
        let json: Record<string, unknown> = {};
        let networkErr: string | null = null;

        try {
          res = await fetch("/api/github/blob", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              owner: repoData.owner,
              repo: repoData.repo,
              files: payloadFiles,
            }),
          });
          json = await readApiJson(res);
        } catch (err) {
          networkErr =
            err instanceof Error
              ? err.message
              : "Network error while uploading files.";
        }

        // Save any blobs returned (even on partial failure) so we never re-upload them
        const returnedBlobs = Array.isArray(json.blobs)
          ? (json.blobs as Array<{ path: string; sha: string }>)
          : [];
        if (returnedBlobs.length > 0) {
          const returnedByPath = new Map<string, string>();
          for (const b of returnedBlobs) {
            if (b?.path && b?.sha) {
              returnedByPath.set(b.path, b.sha);
            }
          }
          const stillRemaining: StagedUploadFile[] = [];
          for (const f of remainingInBatch) {
            const p = finalRepoPath(f.relativePath);
            const sha = returnedByPath.get(p);
            if (sha) {
              uploadedBlobCacheRef.current.set(blobCacheKey(f), sha);
              uploadedBlobs.push({ path: p, sha, mode: "100644" });
              done += 1;
            } else {
              stillRemaining.push(f);
            }
          }
          remainingInBatch = stillRemaining;
          opts.onFileProgress?.(done);
          setProgress({
            label: `${stepPrefix}Uploaded ${done}/${targetFiles.length} files...`,
            done,
            total: uploadTotal,
          });
        }

        if (res && res.ok && remainingInBatch.length === 0) {
          break;
        }

        const isRetryable =
          Boolean(networkErr) ||
          Boolean(json.retryable) ||
          (res !== null &&
            (res.status === 429 ||
              res.status === 500 ||
              res.status === 502 ||
              res.status === 503 ||
              res.status === 504));

        const errMsg =
          networkErr || String(json.error || "File upload batch failed.");

        if (!isRetryable || attempt === MAX_CLIENT_RETRIES) {
          throw new Error(errMsg);
        }

        const retryAfterSec =
          typeof json.retryAfterSec === "number" && json.retryAfterSec > 0
            ? json.retryAfterSec
            : Math.min(20, 3 * (attempt + 1));

        await waitWithCountdown(
          retryAfterSec,
          `${stepPrefix}GitHub busy (attempt ${attempt + 2}/${MAX_CLIENT_RETRIES + 1})`,
          done,
          uploadTotal
        );
      }
    }

    setProgress({
      label:
        reusableBlobs.length > 0
          ? `${stepPrefix}Creating commit (${targetFiles.length} uploaded, ${reusableBlobs.length} reused)...`
          : `${stepPrefix}Creating Git commit...`,
      done: uploadTotal,
      total: uploadTotal,
    });

    let commitJson: Record<string, unknown> = {};
    for (let attempt = 0; attempt <= MAX_CLIENT_RETRIES; attempt += 1) {
      let commitRes: Response | null = null;
      let networkErr: string | null = null;

      try {
        commitRes = await fetch("/api/github/commit", {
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
            preservePaths,
            replaceFolder: opts.replaceFolder || "",
            removeCleanMarker: opts.removeCleanMarker ?? true,
            ...(bootstrapFile ? { emptyRepoBootstrap: bootstrapFile } : {}),
          }),
        });
        commitJson = await readApiJson(commitRes);
      } catch (err) {
        networkErr =
          err instanceof Error
            ? err.message
            : "Network error while creating commit.";
      }

      if (commitRes && commitRes.ok) {
        break;
      }

      const isRetryable =
        Boolean(networkErr) ||
        Boolean(commitJson.retryable) ||
        (commitRes !== null &&
          (commitRes.status === 429 ||
            commitRes.status === 500 ||
            commitRes.status === 502 ||
            commitRes.status === 503 ||
            commitRes.status === 504));

      const errMsg = networkErr || String(commitJson.error || "Commit failed.");
      if (!isRetryable || attempt === MAX_CLIENT_RETRIES) {
        throw new Error(errMsg);
      }

      const retryAfterSec =
        typeof commitJson.retryAfterSec === "number" &&
        commitJson.retryAfterSec > 0
          ? commitJson.retryAfterSec
          : Math.min(20, 4 * (attempt + 1));

      await waitWithCountdown(
        retryAfterSec,
        `${stepPrefix}Commit rate-limited (attempt ${attempt + 2}/${MAX_CLIENT_RETRIES + 1})`,
        uploadTotal,
        uploadTotal
      );
    }

    const skippedCount = staged.filter(
      (f) => f.diffStatus === "unchanged" && !f.included
    ).length;

    return {
      branch: String(commitJson.branch || opts.newBranch || opts.branch),
      commitSha: String(commitJson.commitSha || ""),
      commitUrl: String(commitJson.commitUrl || ""),
      filesCommitted: Number(commitJson.filesCommitted ?? uploadedBlobs.length),
      filesUploaded: targetFiles.length,
      filesSkipped: opts.reuseUnchangedAfterWipe ? 0 : skippedCount,
      blobsReused: reusableBlobs.length,
    };
  }

  // ---- MULTI-STEP LARGE UPLOAD EXECUTOR (WORKS FOR BOTH CLEAN REPLACE & DIRECT) ----
  async function executeMultiStepUpload(
    targetMode: "clean_replace" | "direct",
    opts: { runAll: boolean; specificIndex?: number }
  ) {
    if (
      targetMode === "direct" &&
      directNewBranchEnabled &&
      !directNewBranch.trim()
    ) {
      setError("Enter a new branch name.");
      return;
    }

    let workingSteps =
      uploadSteps.length > 0
        ? uploadSteps.map((s) => ({ ...s }))
        : splitFilesIntoUploadSteps(includedFiles, stepBatchSize);

    if (workingSteps.length === 0) {
      setError("No files staged to upload.");
      return;
    }

    const indicesToRun: number[] = [];
    if (typeof opts.specificIndex === "number") {
      if (
        opts.specificIndex >= 0 &&
        opts.specificIndex < workingSteps.length &&
        workingSteps[opts.specificIndex].status !== "done"
      ) {
        indicesToRun.push(opts.specificIndex);
      }
    } else if (opts.runAll) {
      for (let i = 0; i < workingSteps.length; i += 1) {
        if (workingSteps[i].status !== "done") {
          indicesToRun.push(i);
        }
      }
    } else {
      const nextIdx = workingSteps.findIndex((s) => s.status !== "done");
      if (nextIdx >= 0) indicesToRun.push(nextIdx);
    }

    if (indicesToRun.length === 0) return;

    pauseRequestedRef.current = false;
    setBusy(true);
    setAutoUploading(opts.runAll);
    setError(null);

    const activeWorkBranch =
      branchInfo?.branch || workBranch.trim() || "sse-gitbox";
    const baseTitle =
      targetMode === "clean_replace"
        ? uploadMsg.trim() || "feat: upload fresh files via SSE GitBox"
        : directMsg.trim() || "Upload folder via SSE GitBox";
    const baseDesc = targetMode === "clean_replace" ? uploadDesc : directDesc;
    const cleanTargetDir = cleanRelPath(targetDir);

    let lastBranch =
      targetMode === "clean_replace"
        ? activeWorkBranch
        : directNewBranchEnabled && directNewBranch.trim()
          ? directNewBranch.trim()
          : directBranch || repoData.branch;

    try {
      for (let runPos = 0; runPos < indicesToRun.length; runPos += 1) {
        if (runPos > 0 && pauseRequestedRef.current) {
          break;
        }
        if (runPos > 0) {
          setProgress({
            label: `Step ${indicesToRun[runPos - 1] + 1}/${workingSteps.length} committed — starting next step...`,
            done: 1,
            total: 1,
          });
          await sleep(INTER_STEP_DELAY_MS);
          if (pauseRequestedRef.current) break;
        }

        const idx = indicesToRun[runPos];
        const currentChunk = workingSteps[idx];
        const isFirstStep = idx === 0;
        const isFinalStep = idx === workingSteps.length - 1;

        workingSteps = workingSteps.map((s, i) =>
          i === idx ? { ...s, status: "uploading", error: undefined } : s
        );
        setUploadSteps(workingSteps);

        const stepTitle = `${baseTitle} (step ${idx + 1}/${workingSteps.length})`;
        const stepMessage = combineCommitMessage(
          stepTitle,
          baseDesc,
          stepTitle,
          coAuthors
        );

        // For Direct Upload + New Branch: Step 1 creates the new branch, Steps 2..N commit to it
        const stepBranch =
          targetMode === "clean_replace"
            ? activeWorkBranch
            : directNewBranchEnabled && directNewBranch.trim()
              ? isFirstStep
                ? directBranch || repoData.branch
                : directNewBranch.trim()
              : directBranch || repoData.branch;
        const stepNewBranch =
          targetMode === "direct" &&
          directNewBranchEnabled &&
          directNewBranch.trim() &&
          isFirstStep
            ? directNewBranch.trim()
            : "";

        // For Direct Upload + Replace Folder: only delete obsolete files on the final step
        // while preserving every file uploaded in Steps 1..(N-1)
        const extraPreservePaths =
          targetMode === "direct" &&
          directReplaceFolder &&
          cleanTargetDir &&
          isFinalStep
            ? workingSteps
                .slice(0, idx)
                .flatMap((s) => s.files.map((f) => finalRepoPath(f.relativePath)))
            : [];

        try {
          const res = await pushBlobsAndCommit({
            branch: stepBranch,
            newBranch: stepNewBranch,
            message: stepMessage,
            replaceFolder:
              targetMode === "direct" &&
              directReplaceFolder &&
              cleanTargetDir &&
              isFinalStep
                ? cleanTargetDir
                : "",
            emptyRepo:
              targetMode === "direct" && repoData.emptyRepo && isFirstStep,
            reuseUnchangedAfterWipe:
              targetMode === "clean_replace" &&
              Boolean(wipeInfo && !wipeInfo.skipped) &&
              isFirstStep,
            removeCleanMarker: isFirstStep,
            filesOverride: currentChunk.files,
            extraPreservePaths,
            stepContext: {
              stepNumber: idx + 1,
              totalSteps: workingSteps.length,
            },
            onFileProgress: (uploadedInStep) => {
              workingSteps = workingSteps.map((s, i) =>
                i === idx ? { ...s, uploadedCount: uploadedInStep } : s
              );
              setUploadSteps(workingSteps);
            },
          });

          lastBranch = res.branch;
          workingSteps = workingSteps.map((s, i) =>
            i === idx
              ? {
                  ...s,
                  status: "done",
                  uploadedCount: s.files.length,
                  commitSha: res.commitSha,
                  commitUrl: res.commitUrl,
                  error: undefined,
                }
              : s
          );
          setUploadSteps(workingSteps);
        } catch (err) {
          const msg =
            err instanceof Error
              ? err.message
              : `Step ${idx + 1} failed to upload.`;
          workingSteps = workingSteps.map((s, i) =>
            i === idx ? { ...s, status: "error", error: msg } : s
          );
          setUploadSteps(workingSteps);
          setError(
            `Step ${idx + 1} of ${workingSteps.length} paused: ${msg} Already completed steps are safely committed on GitHub — tap Retry Step ${idx + 1} or Resume to continue.`
          );
          return;
        }
      }

      // Check if every step is now complete!
      const allDone = workingSteps.every((s) => s.status === "done");
      if (allDone) {
        const finalStep = workingSteps[workingSteps.length - 1];
        const totalUploaded = workingSteps.reduce(
          (acc, s) => acc + s.files.length,
          0
        );
        const skippedCount = staged.filter(
          (f) => f.diffStatus === "unchanged" && !f.included
        ).length;
        const reusedCount =
          targetMode === "clean_replace" &&
          Boolean(wipeInfo && !wipeInfo.skipped)
            ? unchangedReusableFiles.length
            : 0;

        const summary = {
          branch: lastBranch,
          commitSha: finalStep.commitSha || "",
          commitUrl: finalStep.commitUrl || "",
          filesCommitted: totalUploaded + reusedCount,
          filesUploaded: totalUploaded,
          filesSkipped: reusedCount > 0 ? 0 : skippedCount,
          blobsReused: reusedCount,
          stepsCompleted: workingSteps.length,
        };

        uploadedBlobCacheRef.current.clear();
        setUploadSteps([]);

        if (targetMode === "clean_replace") {
          setLastUploadedPaths(
            includedFiles.map((f) => finalRepoPath(f.relativePath))
          );
          setUploadInfo(summary);
          setStaged([]);
          setStep(4);
          onCommitSuccess(lastBranch);
        } else {
          setDirectResult(summary);
          setStaged([]);
          onCommitSuccess(lastBranch);
        }
      }
    } finally {
      setBusy(false);
      setAutoUploading(false);
      setProgress(null);
      pauseRequestedRef.current = false;
    }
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
      isDiff?: boolean;
      additions?: number;
      deletions?: number;
    }> = [];
    let totalAdditions: number | undefined;
    let totalDeletions: number | undefined;

    if (operation === "merge") {
      if (includedFiles.length > 0) {
        const ctx = await extractStagedUploadContext({
          stagedFiles: includedFiles,
          existingItems: activeTreeItems,
          resolvePath: finalRepoPath,
          owner: repoData.owner,
          repo: repoData.repo,
          blobTextCache: blobTextCacheRef.current,
        });
        addedPaths = ctx.addedPaths;
        modifiedPaths = ctx.modifiedPaths;
        snippets = ctx.snippets;
        totalAdditions = ctx.totalAdditions;
        totalDeletions = ctx.totalDeletions;
      } else {
        modifiedPaths = lastUploadedPaths.slice(0, 150);
      }
    } else if (operation === "upload" || operation === "clean_replace") {
      const ctx = await extractStagedUploadContext({
        stagedFiles: includedFiles,
        existingItems: activeTreeItems,
        resolvePath: finalRepoPath,
        treatAllAsNew: false,
        owner: repoData.owner,
        repo: repoData.repo,
        blobTextCache: blobTextCacheRef.current,
      });
      addedPaths = ctx.addedPaths;
      modifiedPaths = ctx.modifiedPaths;
      snippets = ctx.snippets;
      totalAdditions = ctx.totalAdditions;
      totalDeletions = ctx.totalDeletions;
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
        ...(typeof totalAdditions === "number" ? { totalAdditions } : {}),
        ...(typeof totalDeletions === "number" ? { totalDeletions } : {}),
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

    const j = await readApiJson(res);
    if (!res.ok) {
      throw new Error(String(j.error || "Could not generate commit message."));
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
      const j = await readApiJson(res);
      if (!res.ok) throw new Error(String(j.error || "Could not create branch."));
      setBranchInfo({
        branch: String(j.branch || ""),
        action: String(j.action || ""),
        branchUrl: String(j.branchUrl || ""),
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
            `chore: clear files on ${activeWorkBranch} before upload`,
            coAuthors
          ),
        }),
      });
      const j = await readApiJson(res);
      if (!res.ok) throw new Error(String(j.error || "Could not clear files."));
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
    if (isLargeUpload) {
      await executeMultiStepUpload("clean_replace", { runAll: true });
      return;
    }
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
          "feat: upload fresh files via SSE GitBox",
          coAuthors
        ),
        reuseUnchangedAfterWipe: Boolean(wipeInfo && !wipeInfo.skipped),
      });
      uploadedBlobCacheRef.current.clear();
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
            `Merge ${head} into ${base} via SSE GitBox`,
            coAuthors
          ),
          deleteHeadBranch: deleteBranchAfterMerge,
        }),
      });
      const j = await readApiJson(res);
      if (!res.ok) throw new Error(String(j.error || "Merge failed."));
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
    if (isLargeUpload) {
      await executeMultiStepUpload("direct", { runAll: true });
      return;
    }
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
          "Upload folder via SSE GitBox",
          coAuthors
        ),
        replaceFolder:
          directReplaceFolder && cleanRelPath(targetDir)
            ? cleanRelPath(targetDir)
            : "",
        emptyRepo: repoData.emptyRepo,
      });
      uploadedBlobCacheRef.current.clear();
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

  const cleanStep1Done = Boolean(branchInfo);
  const cleanStep2Done = cleanStep1Done && Boolean(wipeInfo);
  const cleanStep3Done = cleanStep2Done && Boolean(uploadInfo);

  const directStep1Done =
    (staged.length > 0 && !parsing && !hashingProgress) ||
    Boolean(directResult);

  const maxUnlockedStep =
    mode === "clean_replace"
      ? !cleanStep1Done
        ? 1
        : !cleanStep2Done
          ? 2
          : !cleanStep3Done
            ? 3
            : 4
      : directStep1Done
        ? 2
        : 1;

  const stepsList =
    mode === "clean_replace"
      ? [
          { num: 1, title: "Create Branch", done: cleanStep1Done },
          { num: 2, title: "Clear Old Files", done: cleanStep2Done },
          { num: 3, title: "Upload & Commit", done: cleanStep3Done },
          { num: 4, title: "PR / Merge", done: Boolean(mergeInfo) },
        ]
      : [
          { num: 1, title: "Select Files / ZIP", done: directStep1Done },
          { num: 2, title: "Branch & Commit", done: Boolean(directResult) },
        ];

  function trySelectStep(target: number) {
    if (busy || target > maxUnlockedStep) return;
    setStep(target);
  }

  const inlineStatusBlock =
    progress || error ? (
      <div className="space-y-3 pt-2">
        {progress && (
          <div className="gb-inset space-y-1.5 rounded-2xl border border-blue-500/35 p-4">
            <div className="gb-text-secondary flex items-center justify-between gap-2 text-xs font-bold">
              <span className="flex min-w-0 items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-blue-400" />
                <span className="truncate">{progress.label}</span>
              </span>
              <span className="shrink-0 font-mono text-blue-400">
                {Math.round(
                  (progress.done / Math.max(1, progress.total)) * 100
                )}
                %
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

        {error && (
          <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-400">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>
    ) : null;

  function renderMultiStepQueue(targetMode: "clean_replace" | "direct") {
    if (!isLargeUpload || uploadSteps.length <= 1) return null;

    const totalSteps = uploadSteps.length;
    const remainingSteps = totalSteps - completedStepsCount;
    const nextStepNum =
      nextPendingStepIndex >= 0 ? nextPendingStepIndex + 1 : totalSteps;

    return (
      <div className="space-y-3 rounded-2xl border border-blue-500/40 bg-blue-500/8 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-500/20 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-blue-300">
                <Layers className="h-3 w-3" />
                Step-by-Step Large Upload · {totalSteps} Steps
              </span>
              <span className="gb-text-muted font-mono text-[11px] font-bold">
                {completedStepsCount}/{totalSteps} done ·{" "}
                {completedStepFilesCount}/{includedFiles.length} files committed
              </span>
            </div>
            <p className="gb-text-muted text-[11px]">
              Large uploads ({includedFiles.length} files) are automatically
              split into safe steps (~{stepBatchSize} files per commit) to avoid
              GitHub rate limits &amp; timeouts. Each completed step is saved on
              GitHub immediately, so you can pause or resume anytime.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {STEP_SIZE_OPTIONS.map((size) => (
              <button
                key={size}
                type="button"
                disabled={busy || hasStartedSteps}
                onClick={() => setStepBatchSize(size)}
                className={`rounded-lg px-2 py-1 text-[10px] font-extrabold transition disabled:cursor-not-allowed disabled:opacity-50 ${
                  stepBatchSize === size
                    ? "bg-blue-600 text-white"
                    : "gb-inset gb-text-muted hover:text-white"
                }`}
              >
                {size}/step
              </button>
            ))}
            {hasStartedSteps && !busy && (
              <button
                type="button"
                onClick={resetUploadPlan}
                className="gb-inset gb-text-muted inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold hover:text-white"
                title="Reset step progress"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
          </div>
        </div>

        {/* Overall multi-step progress bar */}
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/70">
          <div
            className="h-full rounded-full bg-gradient-to-r from-blue-500 to-emerald-400 transition-all"
            style={{
              width: `${Math.round(
                (completedStepsCount / Math.max(1, totalSteps)) * 100
              )}%`,
            }}
          />
        </div>

        {/* Individual Step Cards */}
        <div className="gb-inset gb-divider max-h-56 divide-y overflow-y-auto rounded-xl">
          {uploadSteps.map((s) => {
            const isNext = s.index === nextPendingStepIndex;
            return (
              <div
                key={s.stepNumber}
                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs ${
                  s.status === "done"
                    ? "bg-emerald-500/8"
                    : s.status === "uploading"
                      ? "bg-blue-500/12"
                      : s.status === "error"
                        ? "bg-rose-500/10"
                        : ""
                }`}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-black ${
                      s.status === "done"
                        ? "bg-emerald-500 text-zinc-950"
                        : s.status === "uploading"
                          ? "bg-blue-600 text-white"
                          : s.status === "error"
                            ? "bg-rose-600 text-white"
                            : "bg-slate-700 text-slate-300"
                    }`}
                  >
                    {s.status === "done" ? (
                      <Check className="h-3 w-3" />
                    ) : s.status === "uploading" ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : s.status === "error" ? (
                      <AlertTriangle className="h-3 w-3" />
                    ) : (
                      s.stepNumber
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="gb-text-primary flex flex-wrap items-center gap-1.5 font-bold">
                      <span>
                        Upload Step {s.stepNumber} of {totalSteps}
                      </span>
                      <span className="gb-text-muted font-mono text-[10px] font-normal">
                        ({s.files.length} files · {formatBytes(s.totalBytes)})
                      </span>
                    </div>
                    {s.status === "uploading" && (
                      <div className="text-[10px] font-semibold text-blue-300">
                        Uploaded {s.uploadedCount}/{s.files.length} files...
                      </div>
                    )}
                    {s.status === "error" && s.error && (
                      <div className="truncate text-[10px] font-semibold text-rose-400">
                        {s.error}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {s.status === "done" && s.commitUrl && s.commitSha ? (
                    <a
                      href={s.commitUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/25"
                    >
                      {s.commitSha.slice(0, 7)}
                      <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  ) : s.status === "error" ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void executeMultiStepUpload(targetMode, {
                          runAll: false,
                          specificIndex: s.index,
                        })
                      }
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[10px] font-extrabold text-white hover:bg-rose-500 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Retry Step {s.stepNumber}
                    </button>
                  ) : isNext ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void executeMultiStepUpload(targetMode, {
                          runAll: false,
                          specificIndex: s.index,
                        })
                      }
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-blue-500/45 bg-blue-600/20 px-2.5 py-1 text-[10px] font-extrabold text-blue-300 hover:bg-blue-600 hover:text-white disabled:opacity-50"
                    >
                      <Play className="h-3 w-3" />
                      Upload Step {s.stepNumber} Only
                    </button>
                  ) : (
                    <span className="gb-text-muted text-[10px] font-bold">
                      Queued
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Multi-step Quick Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
          <span className="gb-text-muted">
            {autoUploading
              ? `Running steps automatically (${completedStepsCount}/${totalSteps} completed)...`
              : remainingSteps > 0
                ? `Next up: Step ${nextStepNum} of ${totalSteps}`
                : "All steps complete!"}
          </span>
          {autoUploading && (
            <button
              type="button"
              onClick={() => {
                pauseRequestedRef.current = true;
              }}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 text-[11px] font-extrabold text-amber-300 hover:bg-amber-500/25"
            >
              <Pause className="h-3.5 w-3.5" />
              Pause After Current Step
            </button>
          )}
        </div>
      </div>
    );
  }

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
              disabled={hasStartedSteps}
              onChange={(e) => setStripTopFolder(e.target.checked)}
              className="h-3.5 w-3.5 accent-blue-500"
            />
            Unwrap root folder
          </label>
          <label className="gb-text-secondary flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={ignoreJunk}
              disabled={hasStartedSteps}
              onChange={(e) => setIgnoreJunk(e.target.checked)}
              className="h-3.5 w-3.5 accent-blue-500"
            />
            Skip <code>node_modules</code> &amp; <code>.git</code>
          </label>
          {!repoData.emptyRepo && (
            <label
              className="flex items-center gap-1.5 font-semibold text-emerald-400"
              title="Compares local Git SHA-1 hashes against the repository and ignores unchanged files automatically"
            >
              <input
                type="checkbox"
                checked={skipUnchanged}
                disabled={hasStartedSteps}
                onChange={(e) => setSkipUnchanged(e.target.checked)}
                className="h-3.5 w-3.5 accent-emerald-500"
              />
              Skip unchanged files (Smart Diff)
            </label>
          )}
        </div>
      </div>

      {(hashingProgress || loadingBranchTree) && (
        <div className="flex items-center gap-2 rounded-2xl border border-blue-500/35 bg-blue-500/10 px-3.5 py-2.5 text-xs font-semibold text-blue-300">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          <span>
            {hashingProgress
              ? `Checking files against GitHub (${hashingProgress.done}/${hashingProgress.total})...`
              : `Loading file tree for ${comparisonBranch}...`}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <button
          type="button"
          disabled={parsing || busy || hasStartedSteps}
          onClick={() => folderInputRef.current?.click()}
          className="gb-inset flex flex-col items-center gap-2 rounded-2xl p-5 text-center transition hover:border-blue-500 disabled:opacity-50"
        >
          <FolderUp className="h-6 w-6 text-blue-400" />
          <div className="gb-text-primary text-xs font-extrabold">
            Select Folder
          </div>
          <div className="gb-text-muted text-[10px]">Nested directory tree</div>
        </button>

        <button
          type="button"
          disabled={parsing || busy || hasStartedSteps}
          onClick={() => zipInputRef.current?.click()}
          className="flex flex-col items-center gap-2 rounded-2xl border border-emerald-500/45 bg-emerald-500/10 p-5 text-center transition hover:bg-emerald-500/15 disabled:opacity-50"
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
          disabled={parsing || busy || hasStartedSteps}
          onClick={() => filesInputRef.current?.click()}
          className="gb-inset flex flex-col items-center gap-2 rounded-2xl p-5 text-center transition hover:border-blue-500 disabled:opacity-50"
        >
          <FilePlus2 className="h-6 w-6 text-violet-400" />
          <div className="gb-text-primary text-xs font-extrabold">
            Select Files
          </div>
          <div className="gb-text-muted text-[10px]">One or multiple files</div>
        </button>
      </div>

      {staged.length > 0 && (
        <div className="space-y-2.5">
          {/* Smart Diff Summary Bar */}
          {!repoData.emptyRepo && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/8 px-3.5 py-2.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 font-extrabold text-emerald-300">
                  {diffStats.newCount} New
                </span>
                <span className="rounded-md bg-amber-500/20 px-2 py-0.5 font-extrabold text-amber-300">
                  {diffStats.modifiedCount} Modified
                </span>
                <span className="gb-inset gb-text-muted rounded-md px-2 py-0.5 font-bold">
                  {diffStats.unchangedCount} Unchanged{" "}
                  {didWipeBranch
                    ? "(reused)"
                    : skipUnchanged
                      ? "(skipped)"
                      : ""}
                </span>
                {diffStats.savedBytes > 0 && (
                  <span className="font-semibold text-emerald-400">
                    Saved {formatBytes(diffStats.savedBytes)} upload
                  </span>
                )}
                {changedStagedFiles.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDiffModalIndex(0)}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-500/45 bg-blue-600/15 px-2.5 py-0.5 text-[10px] font-extrabold text-blue-400 transition hover:bg-blue-600 hover:text-white"
                  >
                    <FileDiff className="h-3 w-3" />
                    Review Git Diff ({changedStagedFiles.length})
                  </button>
                )}
              </div>

              {diffStats.unchangedCount > 0 && (
                <div className="flex items-center gap-1">
                  {(
                    [
                      {
                        id: "changed" as const,
                        label: `Changed (${diffStats.newCount + diffStats.modifiedCount})`,
                      },
                      { id: "all" as const, label: `All (${staged.length})` },
                      {
                        id: "unchanged" as const,
                        label: `Unchanged (${diffStats.unchangedCount})`,
                      },
                    ]
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setDiffFilter(tab.id)}
                      className={`rounded-lg px-2 py-0.5 text-[10px] font-bold transition ${
                        diffFilter === tab.id
                          ? "bg-blue-600 text-white"
                          : "gb-inset gb-text-muted hover:text-white"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Large Upload Step-Split Notice */}
          {isLargeUpload && uploadSteps.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-blue-500/35 bg-blue-500/10 px-3.5 py-2.5 text-[11px] font-semibold text-blue-300">
              <span className="flex items-center gap-2">
                <Layers className="h-4 w-4 shrink-0 text-blue-400" />
                <span>
                  Large upload detected ({includedFiles.length} files) —
                  automatically separated into{" "}
                  <strong>{uploadSteps.length} safe steps</strong> (~
                  {stepBatchSize} files/step) with auto-retry &amp; resume.
                </span>
              </span>
            </div>
          )}

          {/* All Unchanged Notice */}
          {!repoData.emptyRepo &&
            includedFiles.length === 0 &&
            diffStats.unchangedCount > 0 &&
            !didWipeBranch && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/12 px-4 py-3 text-xs text-emerald-300">
                <span className="flex items-center gap-2 font-bold">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                  All {diffStats.unchangedCount} selected files already match{" "}
                  <code>{comparisonBranch}</code> — nothing changed to upload!
                </span>
                <button
                  type="button"
                  onClick={() => setSkipUnchanged(false)}
                  className="rounded-lg border border-emerald-500/40 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/20"
                >
                  Force Upload Anyway
                </button>
              </div>
            )}

          {didWipeBranch && unchangedReusableFiles.length > 0 && (
            <div className="rounded-2xl border border-blue-500/35 bg-blue-500/10 px-3.5 py-2.5 text-[11px] font-semibold text-blue-300">
              Smart Blob Reuse: {unchangedReusableFiles.length} unchanged files
              will reuse their existing GitHub blobs (0 B uploaded) — only{" "}
              <strong>{includedFiles.length}</strong> changed file
              {includedFiles.length === 1 ? "" : "s"} will be uploaded!
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="gb-text-secondary font-bold">
              Uploading:{" "}
              <strong className="text-emerald-400">{includedFiles.length}</strong>{" "}
              changed file{includedFiles.length === 1 ? "" : "s"} (
              {formatBytes(totalBytes)})
              {diffStats.unchangedCount > 0 && skipUnchanged && !didWipeBranch && (
                <span className="gb-text-muted font-normal">
                  {" "}
                  · ignoring {diffStats.unchangedCount} unchanged
                </span>
              )}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                uploadedBlobCacheRef.current.clear();
                setUploadSteps([]);
                setStaged([]);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold text-rose-400 disabled:opacity-50"
            >
              <Trash2 className="h-3 w-3" />
              Clear Selection
            </button>
          </div>
          <div className="gb-inset gb-divider max-h-60 divide-y overflow-y-auto rounded-2xl">
            {visibleStaged.length === 0 ? (
              <div className="gb-text-muted px-4 py-6 text-center text-xs">
                No files in this filter view.
              </div>
            ) : (
              <>
                {visibleStaged.slice(0, previewLimit).map((f) => {
                  const tooBig = f.size > MAX_SINGLE_FILE_BYTES;
                  const statusBadge =
                    f.diffStatus === "new" ? (
                      <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-emerald-400">
                        New
                      </span>
                    ) : f.diffStatus === "modified" ? (
                      <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-amber-400">
                        Modified
                      </span>
                    ) : f.diffStatus === "unchanged" ? (
                      <span className="gb-inset gb-text-muted shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase">
                        {didWipeBranch ? "Reused" : "Unchanged"}
                      </span>
                    ) : null;

                  return (
                    <div
                      key={f.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2 text-xs ${
                        !f.included && f.diffStatus === "unchanged"
                          ? "opacity-60"
                          : ""
                      }`}
                    >
                      <button
                        type="button"
                        disabled={tooBig || hasStartedSteps}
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
                      <div className="flex shrink-0 items-center gap-1.5">
                        {f.diffStatus !== "unchanged" && (
                          <button
                            type="button"
                            onClick={() => {
                              const idx = changedStagedFiles.findIndex(
                                (c) => c.id === f.id
                              );
                              if (idx >= 0) setDiffModalIndex(idx);
                            }}
                            title={`Inspect Git diff for ${finalRepoPath(f.relativePath)}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-500/40 bg-blue-600/10 px-2 py-0.5 text-[10px] font-extrabold text-blue-400 transition hover:bg-blue-600 hover:text-white"
                          >
                            <FileDiff className="h-3 w-3" />
                            <span>Diff</span>
                          </button>
                        )}
                        {statusBadge}
                        <span
                          className={`font-mono text-[10px] ${
                            tooBig ? "font-bold text-rose-400" : "gb-text-muted"
                          }`}
                        >
                          {formatBytes(f.size)}
                        </span>
                      </div>
                    </div>
                  );
                })}
                {visibleStaged.length > previewLimit && (
                  <div className="px-3 py-2.5 text-center">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewLimit((prev) => prev + PREVIEW_PAGE_SIZE)
                      }
                      className="rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-1 text-[11px] font-bold text-blue-300 hover:bg-blue-500/20"
                    >
                      Show {Math.min(PREVIEW_PAGE_SIZE, visibleStaged.length - previewLimit)}{" "}
                      more files ({visibleStaged.length - previewLimit} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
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
          void handleLocalFiles(e.target.files);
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
          void handleLocalFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {/* Mode Switcher Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          disabled={repoData.emptyRepo || busy}
          onClick={() => {
            setMode("clean_replace");
            setStep(1);
            setError(null);
            setUploadSteps([]);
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
          disabled={busy}
          onClick={() => {
            setMode("direct");
            setStep(1);
            setError(null);
            setUploadSteps([]);
          }}
          className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition disabled:opacity-50 ${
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
              Pick a folder or <code>.zip</code> and push straight to any branch
              (auto-splits large 100+ file uploads into safe steps).
            </p>
          </div>
        </button>
      </div>

      {/* Visual Stepper Progress Bar (strictly locked until previous steps finish) */}
      <div className="gb-card rounded-2xl p-3 sm:p-4">
        <div
          className={`grid grid-cols-2 gap-2 ${
            stepsList.length === 4 ? "sm:grid-cols-4" : "sm:grid-cols-2"
          }`}
        >
          {stepsList.map((s) => {
            const isActive = step === s.num;
            const isLocked = s.num > maxUnlockedStep;
            return (
              <button
                key={s.num}
                type="button"
                disabled={isLocked || busy}
                title={
                  isLocked
                    ? `Complete Step ${s.num - 1} first to unlock Step ${s.num}`
                    : `Go to Step ${s.num}: ${s.title}`
                }
                onClick={() => trySelectStep(s.num)}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
                  isActive
                    ? "border-blue-500 bg-blue-500/15"
                    : s.done
                      ? "cursor-pointer border-emerald-500/40 bg-emerald-500/10 hover:border-emerald-500/70"
                      : isLocked
                        ? "gb-inset cursor-not-allowed opacity-45"
                        : "gb-inset cursor-pointer opacity-85 hover:opacity-100"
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
                  {s.done ? (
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
              disabled={busy || !workBranch.trim()}
              onClick={() => void handleStep1Branch()}
              className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-blue-600 px-6 py-3 text-xs font-extrabold text-white shadow-lg shadow-blue-600/25 hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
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

          {inlineStatusBlock}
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
            coAuthors={coAuthors}
            onTitleChange={setDeleteMsg}
            onDescriptionChange={setDeleteDesc}
            onCoAuthorsChange={setCoAuthors}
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
                disabled={busy || !branchInfo || !deleteMsg.trim()}
                onClick={() => void handleStep2Wipe()}
                className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-rose-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-rose-600/25 hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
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

          {inlineStatusBlock}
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

          {renderMultiStepQueue("clean_replace")}

          <CommitMessageFields
            titleLabel="Upload Commit Title"
            title={uploadMsg}
            description={uploadDesc}
            disabled={busy}
            canGenerate={includedFiles.length > 0}
            coAuthors={coAuthors}
            onTitleChange={setUploadMsg}
            onDescriptionChange={setUploadDesc}
            onCoAuthorsChange={setCoAuthors}
            onGenerate={(style) => requestAiCommit("clean_replace", style)}
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setStep(2)}
              className="gb-inset gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold disabled:opacity-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {isLargeUpload && uploadSteps.length > 1 && nextPendingStepIndex >= 0 && (
                <button
                  type="button"
                  disabled={busy || !branchInfo || !uploadMsg.trim()}
                  onClick={() =>
                    void executeMultiStepUpload("clean_replace", {
                      runAll: false,
                    })
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-2xl border border-blue-500/45 bg-blue-600/15 px-4 py-3 text-xs font-extrabold text-blue-300 hover:bg-blue-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  Upload Step {nextPendingStepIndex + 1}/{uploadSteps.length} Only
                </button>
              )}

              <button
                type="button"
                disabled={
                  busy ||
                  !branchInfo ||
                  !uploadMsg.trim() ||
                  (includedFiles.length === 0 &&
                    !(didWipeBranch && unchangedReusableFiles.length > 0))
                }
                onClick={() => void handleStep3Upload()}
                className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-emerald-600 px-6 py-3 text-xs font-extrabold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <UploadCloud className="h-4 w-4" />
                )}
                {isLargeUpload && uploadSteps.length > 1
                  ? completedStepsCount > 0
                    ? `Resume Remaining (${uploadSteps.length - completedStepsCount} Steps)`
                    : `Auto-Upload All ${uploadSteps.length} Steps (${includedFiles.length} Files)`
                  : includedFiles.length === 0 &&
                      didWipeBranch &&
                      unchangedReusableFiles.length > 0
                    ? `Commit ${unchangedReusableFiles.length} Reused Files`
                    : `Upload ${includedFiles.length || ""} Changed File${
                        includedFiles.length === 1 ? "" : "s"
                      } & Commit`}
              </button>
            </div>
          </div>

          {inlineStatusBlock}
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
                  <div className="font-bold text-emerald-400">
                    {uploadInfo.stepsCompleted && uploadInfo.stepsCompleted > 1
                      ? `Upload Commits (${uploadInfo.stepsCompleted} Steps)`
                      : "Upload Commit"}
                  </div>
                  <div className="gb-text-muted text-[11px]">
                    Uploaded {uploadInfo.filesUploaded} changed
                    {uploadInfo.blobsReused > 0
                      ? ` · reused ${uploadInfo.blobsReused} unchanged`
                      : uploadInfo.filesSkipped > 0
                        ? ` · skipped ${uploadInfo.filesSkipped} unchanged`
                        : ""}{" "}
                    · <code>{uploadInfo.commitSha.slice(0, 7)}</code>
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
                coAuthors={coAuthors}
                onTitleChange={setMergeMsg}
                onDescriptionChange={setMergeDesc}
                onCoAuthorsChange={setCoAuthors}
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
                {onOpenPullRequestTab && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenPullRequestTab(
                        branchInfo?.branch || workBranch.trim() || "sse-gitbox"
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/45 bg-violet-500/15 px-4 py-2.5 text-xs font-extrabold text-violet-300 hover:bg-violet-600 hover:text-white"
                  >
                    <GitPullRequest className="h-3.5 w-3.5" />
                    Draft PR with AI
                  </button>
                )}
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
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-500 disabled:opacity-50"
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

          {inlineStatusBlock}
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
              disabled={staged.length === 0 || parsing || Boolean(hashingProgress)}
              onClick={() => setStep(2)}
              className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-blue-600 px-6 py-3 text-xs font-extrabold text-white shadow-lg shadow-blue-600/25 hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next: Choose Branch &amp; Commit
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          {inlineStatusBlock}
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="gb-text-secondary mb-1 block text-xs font-bold">
                Target Branch
              </label>
              <BranchDropdown
                branches={repoData.branches}
                activeBranch={directBranch}
                defaultBranch={repoData.defaultBranch}
                onSelect={(b) => {
                  if (!hasStartedSteps) setDirectBranch(b);
                }}
              />
            </div>

            <div>
              <label className="gb-text-secondary mb-1 block text-xs font-bold">
                Target Folder (blank = root)
              </label>
              <input
                value={targetDir}
                disabled={hasStartedSteps}
                onChange={(e) => setTargetDir(e.target.value)}
                placeholder="e.g. src/components"
                className="gb-input w-full rounded-xl px-3.5 py-2.5 font-mono text-xs disabled:opacity-50"
              />
            </div>
          </div>

          {!repoData.emptyRepo && staged.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/8 px-3.5 py-2.5 text-[11px]">
              <div className="flex flex-wrap items-center gap-2">
                {loadingBranchTree ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-blue-300">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Comparing against <code>{comparisonBranch}</code>...
                  </span>
                ) : (
                  <>
                    <span className="gb-text-secondary font-bold">
                      Diff vs <code>{comparisonBranch}</code>:
                    </span>
                    <span className="rounded-md bg-emerald-500/20 px-2 py-0.5 font-extrabold text-emerald-300">
                      {diffStats.newCount} New
                    </span>
                    <span className="rounded-md bg-amber-500/20 px-2 py-0.5 font-extrabold text-amber-300">
                      {diffStats.modifiedCount} Modified
                    </span>
                    <span className="gb-inset gb-text-muted rounded-md px-2 py-0.5 font-bold">
                      {diffStats.unchangedCount} Unchanged{" "}
                      {skipUnchanged ? "(ignored)" : "(included)"}
                    </span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2">
                {changedStagedFiles.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDiffModalIndex(0)}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-500/45 bg-blue-600/15 px-2.5 py-1 text-[10px] font-extrabold text-blue-400 transition hover:bg-blue-600 hover:text-white"
                  >
                    <FileDiff className="h-3 w-3" />
                    Inspect Diff ({changedStagedFiles.length})
                  </button>
                )}
                <label className="flex items-center gap-1.5 font-semibold text-emerald-400">
                  <input
                    type="checkbox"
                    checked={skipUnchanged}
                    disabled={hasStartedSteps}
                    onChange={(e) => setSkipUnchanged(e.target.checked)}
                    className="h-3.5 w-3.5 accent-emerald-500"
                  />
                  Skip unchanged
                </label>
              </div>
            </div>
          )}

          {renderMultiStepQueue("direct")}

          <CommitMessageFields
            titleLabel="Commit Title"
            title={directMsg}
            description={directDesc}
            disabled={busy}
            canGenerate={includedFiles.length > 0}
            coAuthors={coAuthors}
            onTitleChange={setDirectMsg}
            onDescriptionChange={setDirectDesc}
            onCoAuthorsChange={setCoAuthors}
            onGenerate={(style) => requestAiCommit("upload", style)}
          />

          <div className="gb-inset space-y-2.5 rounded-2xl p-4 text-xs">
            <label className="gb-text-secondary flex items-center gap-2">
              <input
                type="checkbox"
                checked={directNewBranchEnabled}
                disabled={hasStartedSteps}
                onChange={(e) => setDirectNewBranchEnabled(e.target.checked)}
                className="h-4 w-4 accent-blue-500"
              />
              Create a new branch instead of committing to{" "}
              <code>{directBranch}</code>
            </label>
            {directNewBranchEnabled && (
              <input
                value={directNewBranch}
                disabled={hasStartedSteps}
                onChange={(e) => setDirectNewBranch(e.target.value)}
                placeholder="e.g. feat/new-folder"
                className="gb-input w-full rounded-xl px-3 py-2 font-mono text-xs disabled:opacity-50"
              />
            )}
            {cleanRelPath(targetDir) && (
              <label className="gb-text-secondary flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={directReplaceFolder}
                  disabled={hasStartedSteps}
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
              disabled={busy}
              onClick={() => setStep(1)}
              className="gb-inset gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold disabled:opacity-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Files
            </button>

            <div className="flex flex-wrap items-center gap-2">
              {isLargeUpload && uploadSteps.length > 1 && nextPendingStepIndex >= 0 && (
                <button
                  type="button"
                  disabled={
                    busy ||
                    !directMsg.trim() ||
                    (directNewBranchEnabled && !directNewBranch.trim())
                  }
                  onClick={() =>
                    void executeMultiStepUpload("direct", { runAll: false })
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-2xl border border-blue-500/45 bg-blue-600/15 px-4 py-3 text-xs font-extrabold text-blue-300 hover:bg-blue-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  Upload Step {nextPendingStepIndex + 1}/{uploadSteps.length} Only
                </button>
              )}

              <button
                type="button"
                disabled={
                  busy ||
                  !directMsg.trim() ||
                  (directNewBranchEnabled && !directNewBranch.trim()) ||
                  (includedFiles.length === 0 &&
                    !(directReplaceFolder && Boolean(cleanRelPath(targetDir))))
                }
                onClick={() => void handleDirectCommit()}
                className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-emerald-600 px-6 py-3 text-xs font-extrabold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <UploadCloud className="h-4 w-4" />
                )}
                {isLargeUpload && uploadSteps.length > 1
                  ? completedStepsCount > 0
                    ? `Resume Remaining (${uploadSteps.length - completedStepsCount} Steps)`
                    : `Auto-Upload All ${uploadSteps.length} Steps (${includedFiles.length} Files)`
                  : `Commit ${includedFiles.length} Changed File${
                      includedFiles.length === 1 ? "" : "s"
                    }`}
              </button>
            </div>
          </div>

          {inlineStatusBlock}

          {directResult && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 p-4 text-xs text-emerald-300">
              <span className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                Uploaded {directResult.filesUploaded} changed file
                {directResult.filesUploaded === 1 ? "" : "s"}
                {directResult.stepsCompleted && directResult.stepsCompleted > 1
                  ? ` across ${directResult.stepsCompleted} steps`
                  : ""}
                {directResult.filesSkipped > 0
                  ? ` (skipped ${directResult.filesSkipped} unchanged)`
                  : ""}{" "}
                to <code>{directResult.branch}</code> (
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
        </section>
      )}

      <FileDiffModal
        open={diffModalIndex !== null}
        owner={repoData.owner}
        repo={repoData.repo}
        files={changedStagedFiles}
        activeIndex={diffModalIndex ?? 0}
        resolvePath={finalRepoPath}
        blobTextCache={blobTextCacheRef.current}
        onClose={() => setDiffModalIndex(null)}
        onSelectIndex={(idx) => setDiffModalIndex(idx)}
        onToggleInclude={(fileId) =>
          setStaged((prev) =>
            prev.map((x) =>
              x.id === fileId ? { ...x, included: !x.included } : x
            )
          )
        }
      />
    </div>
  );
}
