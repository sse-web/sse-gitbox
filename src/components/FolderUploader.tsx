"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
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
  GitMerge,
  GitPullRequest,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  LogIn,
  Play,
  ShieldCheck,
  Trash2,
  UploadCloud,
  Zap,
} from "lucide-react";
import type {
  AuthStateResponse,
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
  authState,
  repoData,
  initialTargetDir,
  onOpenConnectGitHub,
  onOpenAccessModal,
  onQuickAllowRepo,
  onCommitSuccess,
}: {
  authState: AuthStateResponse | null;
  repoData: RepoTreeResponse;
  initialTargetDir: string;
  onOpenConnectGitHub: () => void;
  onOpenAccessModal: () => void;
  onQuickAllowRepo: (scope: "repo" | "org") => void;
  onCommitSuccess: (switchToBranch?: string) => void;
}) {
  const folderInputRef = useRef<HTMLInputElement>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);
  const filesInputRef = useRef<HTMLInputElement>(null);

  const [uploadMode, setUploadMode] = useState<"stepwise" | "direct">("stepwise");

  // Shared file staging state
  const [staged, setStaged] = useState<StagedUploadFile[]>([]);
  const [targetDir, setTargetDir] = useState(initialTargetDir);
  const [stripTopFolder, setStripTopFolder] = useState(true);
  const [ignoreJunk, setIgnoreJunk] = useState(true);
  const [parsing, setParsing] = useState(false);

  // Step-by-step Clean-Replace (`sse-gitbox` branch) state
  const [workBranch, setWorkBranch] = useState("sse-gitbox");
  const [resetIfExists, setResetIfExists] = useState(true);
  const [keepGithubWorkflows, setKeepGithubWorkflows] = useState(false);
  const [deleteCommitMsg, setDeleteCommitMsg] = useState(
    "chore: clear existing files on sse-gitbox before fresh upload"
  );
  const [uploadCommitMsg, setUploadCommitMsg] = useState(
    "feat: upload fresh files via SSE GitBox"
  );
  const [deleteBranchAfterMerge, setDeleteBranchAfterMerge] = useState(false);

  const [step1Done, setStep1Done] = useState<{
    branch: string;
    action: string;
    branchUrl: string;
  } | null>(null);
  const [step2Done, setStep2Done] = useState<{
    deletedCount: number;
    commitSha: string;
    commitUrl: string;
  } | null>(null);
  const [step3Done, setStep3Done] = useState<{
    branch: string;
    commitSha: string;
    commitUrl: string;
    filesCommitted: number;
  } | null>(null);
  const [step4Done, setStep4Done] = useState<{
    base: string;
    commitSha: string;
    commitUrl: string;
  } | null>(null);

  // Direct Upload state
  const [directTargetBranch, setDirectTargetBranch] = useState(repoData.branch);
  const [directUseNewBranch, setDirectUseNewBranch] = useState(false);
  const [directNewBranchName, setDirectNewBranchName] = useState("");
  const [directReplaceFolder, setDirectReplaceFolder] = useState(false);
  const [directCommitMsg, setDirectCommitMsg] = useState(
    "Upload folder via SSE GitBox"
  );
  const [directResult, setDirectResult] = useState<{
    branch: string;
    commitSha: string;
    commitUrl: string;
    filesCommitted: number;
  } | null>(null);

  const [busyStep, setBusyStep] = useState<string | null>(null);
  const [progress, setProgress] = useState<{
    step: string;
    done: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  // ----- ACCESS GATES (Login -> GitHub -> Allowed Org/Repo) -----
  if (!authState?.loggedIn) {
    return (
      <div className="gb-card space-y-4 rounded-3xl p-8 text-center">
        <Lock className="mx-auto h-10 w-10 text-indigo-400" />
        <h3 className="gb-text-primary text-base font-black">
          Login Required to Upload or Delete
        </h3>
        <p className="gb-text-muted mx-auto max-w-md text-xs leading-relaxed">
          Public visitors can browse and download files as ZIP freely. Sign in
          with <strong>SSE Accounts</strong> to unlock repository access control,
          step-by-step <code>sse-gitbox</code> clean uploads, and direct folder
          commits.
        </p>
        <Link
          href="/sign-in"
          className="inline-flex items-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-xs font-extrabold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500"
        >
          <LogIn className="h-4 w-4" />
          Sign in with SSE Accounts
        </Link>
      </div>
    );
  }

  if (!authState.githubUser) {
    return (
      <div className="gb-card space-y-4 rounded-3xl p-8 text-center">
        <KeyRound className="mx-auto h-10 w-10 text-indigo-400" />
        <h3 className="gb-text-primary text-base font-black">
          Step 1: Connect Your GitHub Account
        </h3>
        <p className="gb-text-muted mx-auto max-w-md text-xs leading-relaxed">
          You are signed in as{" "}
          <strong>{authState.sseUser?.name || "SSE Member"}</strong>. Connect
          GitHub next so you can choose which organisations or repositories are
          allowed for uploads.
        </p>
        <button
          type="button"
          onClick={onOpenConnectGitHub}
          className="inline-flex items-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-xs font-extrabold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500"
        >
          <KeyRound className="h-4 w-4" />
          Connect GitHub
        </button>
      </div>
    );
  }

  if (!repoData.canPush) {
    return (
      <div className="gb-card space-y-3 rounded-3xl p-8 text-center">
        <AlertTriangle className="mx-auto h-10 w-10 text-amber-400" />
        <h3 className="gb-text-primary text-base font-black">
          Read-Only Repository
        </h3>
        <p className="gb-text-muted mx-auto max-w-md text-xs">
          Your connected GitHub account (<code>@{authState.githubUser.login}</code>)
          does not have push permission on{" "}
          <strong>
            {repoData.owner}/{repoData.repo}
          </strong>
          . You can still download files as ZIP from the Browse tab.
        </p>
      </div>
    );
  }

  if (!repoData.writeAllowed) {
    return (
      <div className="gb-card space-y-4 rounded-3xl border-amber-500/35 p-8 text-center">
        <ShieldCheck className="mx-auto h-10 w-10 text-amber-400" />
        <h3 className="gb-text-primary text-base font-black">
          Allow This Organisation or Repository First
        </h3>
        <p className="gb-text-muted mx-auto max-w-lg text-xs leading-relaxed">
          For safety (just like Vercel), uploads and deletions are locked on{" "}
          <strong>
            {repoData.owner}/{repoData.repo}
          </strong>{" "}
          until you explicitly allow this repository or the{" "}
          <code>{repoData.owner}</code> organisation.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => onQuickAllowRepo("repo")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-500"
          >
            <Check className="h-3.5 w-3.5" />
            Allow {repoData.owner}/{repoData.repo}
          </button>
          <button
            type="button"
            onClick={() => onQuickAllowRepo("org")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-indigo-500"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Allow All of {repoData.owner}
          </button>
          <button
            type="button"
            onClick={onOpenAccessModal}
            className="gb-inset gb-text-primary rounded-xl px-4 py-2.5 text-xs font-bold hover:border-indigo-500"
          >
            Manage All Orgs &amp; Repos
          </button>
        </div>
      </div>
    );
  }

  // ----- FILE SELECTION HELPERS -----
  function maybeStripSingleTopDir(
    items: Array<{ path: string; file: Blob; size: number }>
  ) {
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
    setDirectResult(null);
    setStep3Done(null);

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
    setDirectResult(null);
    setStep3Done(null);

    try {
      const zip = await JSZip.loadAsync(zipFile);
      const rawItems: Array<{ path: string; file: Blob; size: number }> = [];

      for (const entry of Object.values(zip.files)) {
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
      setUploadCommitMsg(`feat: upload extracted ${zipFile.name} via SSE GitBox`);
      setDirectCommitMsg(`Extract ${zipFile.name} via SSE GitBox`);
      if (nextStaged.length === 0) {
        setError("ZIP archive contained no uploadable files.");
      }
    } catch {
      setError("Could not read that .zip file. Make sure it is a valid ZIP archive.");
    } finally {
      setParsing(false);
    }
  }

  function finalRepoPath(rel: string): string {
    const cleanTarget = cleanRelPath(targetDir);
    return cleanTarget ? `${cleanTarget}/${rel}` : rel;
  }

  // ----- SHARED CHUNKED BLOB UPLOAD + COMMIT -----
  async function uploadBlobsAndCommit(opts: {
    branch: string;
    newBranch?: string;
    message: string;
    replaceFolder?: string;
    emptyRepo?: boolean;
  }) {
    if (includedFiles.length === 0) {
      throw new Error("Select a folder, .ZIP archive, or files to upload first.");
    }
    const tooLarge = includedFiles.find((f) => f.size > MAX_SINGLE_FILE_BYTES);
    if (tooLarge) {
      throw new Error(
        `File "${tooLarge.relativePath}" is ${formatBytes(
          tooLarge.size
        )} (max 3 MB per file). Untick it to continue.`
      );
    }

    let bootstrapFile:
      | { path: string; contentBase64: string }
      | undefined;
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
            branch: opts.branch,
            message: `Initialize repository (${bootstrapFile.path})`,
            blobs: [],
            emptyRepoBootstrap: bootstrapFile,
          }),
        });
        const initJson = await initRes.json();
        if (!initRes.ok) {
          throw new Error(initJson.error || "Failed initializing empty repo.");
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
      step: `Uploading ${done}/${includedFiles.length} files...`,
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

    setProgress({
      step: "Pushing atomic Git commit...",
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
    if (!commitRes.ok) {
      throw new Error(commitJson.error || "Commit failed.");
    }

    return {
      branch: String(commitJson.branch || opts.branch),
      commitSha: String(commitJson.commitSha || ""),
      commitUrl: String(commitJson.commitUrl || ""),
      filesCommitted: includedFiles.length,
    };
  }

  // ----- STEP-BY-STEP ACTIONS -----
  async function runStep1CreateBranch(): Promise<string | null> {
    const branchName = workBranch.trim() || "sse-gitbox";
    setBusyStep("step1");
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
          branchName,
          resetIfExists,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Failed creating branch.");
      setStep1Done({
        branch: j.branch,
        action: j.action,
        branchUrl: j.branchUrl,
      });
      return String(j.branch);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Step 1 failed.");
      return null;
    } finally {
      setBusyStep(null);
    }
  }

  async function runStep2DeleteFiles(explicitBranch?: string): Promise<boolean> {
    const branchName = explicitBranch || step1Done?.branch || workBranch.trim() || "sse-gitbox";
    setBusyStep("step2");
    setError(null);
    try {
      const res = await fetch("/api/github/wipe", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: repoData.owner,
          repo: repoData.repo,
          branch: branchName,
          targetFolder: cleanRelPath(targetDir),
          keepPrefixes: keepGithubWorkflows ? [".github"] : [],
          message:
            deleteCommitMsg.trim() ||
            `chore: clear files on ${branchName} before upload`,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Failed deleting files.");
      setStep2Done({
        deletedCount: Number(j.deletedCount || 0),
        commitSha: String(j.commitSha || ""),
        commitUrl: String(j.commitUrl || ""),
      });
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Step 2 failed.");
      return false;
    } finally {
      setBusyStep(null);
    }
  }

  async function runStep3UploadFiles(explicitBranch?: string): Promise<boolean> {
    const branchName = explicitBranch || step1Done?.branch || workBranch.trim() || "sse-gitbox";
    setBusyStep("step3");
    setError(null);
    try {
      const res = await uploadBlobsAndCommit({
        branch: branchName,
        message: uploadCommitMsg.trim() || "feat: upload fresh files via SSE GitBox",
      });
      setStep3Done(res);
      setStaged([]);
      onCommitSuccess(branchName);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Step 3 failed.");
      return false;
    } finally {
      setBusyStep(null);
      setProgress(null);
    }
  }

  async function runAllThreeSteps() {
    if (includedFiles.length === 0) {
      setError("Pick a folder or .ZIP archive in Step 3 first before running all steps.");
      return;
    }
    const branchName = await runStep1CreateBranch();
    if (!branchName) return;
    const wiped = await runStep2DeleteFiles(branchName);
    if (!wiped) return;
    await runStep3UploadFiles(branchName);
  }

  async function runStep4Merge() {
    const head = step1Done?.branch || workBranch.trim() || "sse-gitbox";
    const base = repoData.defaultBranch || "main";
    setBusyStep("step4");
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
          commitMessage: `Merge ${head} into ${base} via SSE GitBox`,
          deleteHeadBranch: deleteBranchAfterMerge,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Could not merge branch.");
      setStep4Done({
        base,
        commitSha: String(j.commitSha || ""),
        commitUrl: String(j.commitUrl || ""),
      });
      onCommitSuccess(base);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Merge failed.");
    } finally {
      setBusyStep(null);
    }
  }

  // ----- DIRECT UPLOAD ACTION -----
  async function handleDirectUpload(e: React.FormEvent) {
    e.preventDefault();
    if (directUseNewBranch && !directNewBranchName.trim()) {
      setError("Enter a name for the new branch.");
      return;
    }
    setBusyStep("direct");
    setError(null);
    setDirectResult(null);
    try {
      const res = await uploadBlobsAndCommit({
        branch: directTargetBranch || repoData.branch,
        newBranch: directUseNewBranch ? directNewBranchName.trim() : "",
        message: directCommitMsg.trim() || "Upload folder via SSE GitBox",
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
      setBusyStep(null);
      setProgress(null);
    }
  }

  // Reusable File Picker UI block
  const filePickerBlock = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="gb-text-muted">
          Choose a local folder, a <strong>.ZIP archive</strong> (best on
          Android), or multiple files:
        </span>
        <div className="flex flex-wrap gap-3">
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
          disabled={parsing || Boolean(busyStep)}
          onClick={() => folderInputRef.current?.click()}
          className="gb-inset flex flex-col items-center gap-2 rounded-2xl p-4 text-center transition hover:border-indigo-500"
        >
          <FolderUp className="h-6 w-6 text-indigo-400" />
          <div className="gb-text-primary text-xs font-extrabold">
            Select Local Folder
          </div>
          <div className="gb-text-muted text-[10px]">Full folder tree</div>
        </button>

        <button
          type="button"
          disabled={parsing || Boolean(busyStep)}
          onClick={() => zipInputRef.current?.click()}
          className="flex flex-col items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-center transition hover:bg-emerald-500/15"
        >
          {parsing ? (
            <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
          ) : (
            <Archive className="h-6 w-6 text-emerald-400" />
          )}
          <div className="text-xs font-extrabold text-white">
            Upload &amp; Extract .ZIP
          </div>
          <div className="text-[10px] text-emerald-300">
            Best for Android &amp; patch ZIPs
          </div>
        </button>

        <button
          type="button"
          disabled={parsing || Boolean(busyStep)}
          onClick={() => filesInputRef.current?.click()}
          className="gb-inset flex flex-col items-center gap-2 rounded-2xl p-4 text-center transition hover:border-indigo-500"
        >
          <FilePlus2 className="h-6 w-6 text-violet-400" />
          <div className="gb-text-primary text-xs font-extrabold">
            Select Multiple Files
          </div>
          <div className="gb-text-muted text-[10px]">Add straight to path</div>
        </button>
      </div>

      {staged.length > 0 && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="gb-text-secondary font-bold">
              Staged: <strong className="text-emerald-400">{includedFiles.length}</strong>{" "}
              of {staged.length} files ({formatBytes(totalIncludedBytes)})
              {oversizedCount > 0 && (
                <span className="ml-2 text-amber-400">
                  ({oversizedCount} over 3 MB skipped)
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => setStaged([])}
              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold text-rose-400"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          </div>
          <div className="gb-inset max-h-52 divide-y divide-slate-800/70 overflow-y-auto rounded-2xl">
            {staged.map((f) => {
              const tooBig = f.size > MAX_SINGLE_FILE_BYTES;
              return (
                <div
                  key={f.id}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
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
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  const prCompareUrl = `https://github.com/${repoData.owner}/${
    repoData.repo
  }/compare/${encodeURIComponent(repoData.defaultBranch || "main")}...${encodeURIComponent(
    step1Done?.branch || workBranch.trim() || "sse-gitbox"
  )}?expand=1`;

  return (
    <div className="space-y-5">
      {/* Hidden File Inputs (Clean React 19 Types — Zero TS Errors) */}
      <input
        ref={folderInputRef}
        type="file"
        multiple
        webkitdirectory=""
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

      {/* Mode Selector: Step-by-Step `sse-gitbox` Clean Replace vs Direct Upload */}
      <div className="gb-card flex flex-col justify-between gap-3 rounded-3xl p-4 sm:flex-row sm:items-center">
        <div>
          <div className="gb-text-primary text-xs font-extrabold">
            Choose Upload Workflow
          </div>
          <p className="gb-text-muted text-[11px]">
            Use <strong>Step-by-Step (`sse-gitbox`)</strong> to wipe &amp;
            replace cleanly on a branch, or <strong>Direct Upload</strong> to
            push straight to a branch.
          </p>
        </div>
        <div className="gb-inset inline-flex self-start rounded-2xl p-1 sm:self-center">
          <button
            type="button"
            onClick={() => {
              setUploadMode("stepwise");
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
              uploadMode === "stepwise"
                ? "bg-indigo-600 text-white shadow"
                : "gb-text-muted hover:text-white"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Step-by-Step (sse-gitbox)
          </button>
          <button
            type="button"
            onClick={() => {
              setUploadMode("direct");
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
              uploadMode === "direct"
                ? "bg-emerald-600 text-white shadow"
                : "gb-text-muted hover:text-white"
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            Direct Upload
          </button>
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
            <span>{progress.step}</span>
            <span className="font-mono">
              {Math.round((progress.done / Math.max(1, progress.total)) * 100)}%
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

      {/* ================================================================= */}
      {/* MODE 1: STEP-BY-STEP SAFE CLEAN-REPLACE ON `sse-gitbox` BRANCH     */}
      {/* ================================================================= */}
      {uploadMode === "stepwise" ? (
        <div className="space-y-4">
          {repoData.emptyRepo && (
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-300">
              This repository is currently empty (0 commits). Switch to{" "}
              <button
                type="button"
                onClick={() => setUploadMode("direct")}
                className="font-extrabold underline"
              >
                Direct Upload
              </button>{" "}
              for the very first commit, then use <code>sse-gitbox</code>{" "}
              clean-replace afterwards.
            </div>
          )}

          {/* STEP 1: Create Branch `sse-gitbox` */}
          <section
            className={`gb-card space-y-4 rounded-3xl p-5 ${
              step1Done ? "border-emerald-500/45" : ""
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black ${
                    step1Done
                      ? "bg-emerald-500 text-zinc-950"
                      : "bg-indigo-600 text-white"
                  }`}
                >
                  {step1Done ? <Check className="h-4 w-4" /> : "1"}
                </span>
                <div>
                  <h3 className="gb-text-primary text-sm font-black">
                    Step 1 — Create Branch <code>{workBranch || "sse-gitbox"}</code>
                  </h3>
                  <p className="gb-text-muted text-[11px]">
                    Branches safely from <code>{repoData.branch}</code> so your
                    main branch stays untouched until you merge.
                  </p>
                </div>
              </div>

              {step1Done && (
                <a
                  href={step1Done.branchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-bold text-emerald-300"
                >
                  Branch ready ({step1Done.action})
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="gb-text-secondary mb-1 block text-xs font-bold">
                  Working Branch Name
                </label>
                <input
                  value={workBranch}
                  onChange={(e) => {
                    setWorkBranch(e.target.value);
                    setStep1Done(null);
                  }}
                  placeholder="sse-gitbox"
                  className="gb-input w-full rounded-xl px-3.5 py-2 font-mono text-xs"
                />
              </div>
              <div className="flex items-end">
                <label className="gb-text-secondary flex items-center gap-2 pb-2 text-xs">
                  <input
                    type="checkbox"
                    checked={resetIfExists}
                    onChange={(e) => setResetIfExists(e.target.checked)}
                    className="h-4 w-4 accent-indigo-500"
                  />
                  Reset <code>{workBranch || "sse-gitbox"}</code> to latest{" "}
                  <code>{repoData.branch}</code> if it already exists
                </label>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={Boolean(busyStep) || repoData.emptyRepo}
                onClick={() => void runStep1CreateBranch()}
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {busyStep === "step1" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <GitBranch className="h-3.5 w-3.5" />
                )}
                Step 1: Create / Prepare Branch
              </button>
            </div>
          </section>

          {/* STEP 2: Delete All Files & Push Delete Commit */}
          <section
            className={`gb-card space-y-4 rounded-3xl p-5 ${
              step2Done ? "border-emerald-500/45" : ""
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black ${
                    step2Done
                      ? "bg-emerald-500 text-zinc-950"
                      : "bg-rose-600 text-white"
                  }`}
                >
                  {step2Done ? <Check className="h-4 w-4" /> : "2"}
                </span>
                <div>
                  <h3 className="gb-text-primary text-sm font-black">
                    Step 2 — Delete All Existing Files &amp; Push Commit
                  </h3>
                  <p className="gb-text-muted text-[11px]">
                    Clears all old files on{" "}
                    <code>{step1Done?.branch || workBranch || "sse-gitbox"}</code>{" "}
                    in one dedicated delete commit before uploading fresh code.
                  </p>
                </div>
              </div>

              {step2Done && (
                <a
                  href={step2Done.commitUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-bold text-emerald-300"
                >
                  Deleted {step2Done.deletedCount} files (
                  {step2Done.commitSha.slice(0, 7)})
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="gb-text-secondary mb-1 block text-xs font-bold">
                  Scope Folder (blank = delete ALL files in repo)
                </label>
                <input
                  value={targetDir}
                  onChange={(e) => setTargetDir(e.target.value)}
                  placeholder="Leave blank to clear entire repo"
                  className="gb-input w-full rounded-xl px-3.5 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="gb-text-secondary mb-1 block text-xs font-bold">
                  Delete Commit Message
                </label>
                <input
                  value={deleteCommitMsg}
                  onChange={(e) => setDeleteCommitMsg(e.target.value)}
                  className="gb-input w-full rounded-xl px-3.5 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="gb-text-secondary flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={keepGithubWorkflows}
                  onChange={(e) => setKeepGithubWorkflows(e.target.checked)}
                  className="h-4 w-4 accent-indigo-500"
                />
                Keep <code>.github/</code> workflows during delete
              </label>

              <button
                type="button"
                disabled={Boolean(busyStep) || !step1Done}
                onClick={() => void runStep2DeleteFiles()}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {busyStep === "step2" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                Step 2: Delete All Files &amp; Commit
              </button>
            </div>
          </section>

          {/* STEP 3: Upload New Folder / ZIP & Push Commit */}
          <section
            className={`gb-card space-y-4 rounded-3xl p-5 ${
              step3Done ? "border-emerald-500/45" : ""
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black ${
                    step3Done
                      ? "bg-emerald-500 text-zinc-950"
                      : "bg-emerald-600 text-white"
                  }`}
                >
                  {step3Done ? <Check className="h-4 w-4" /> : "3"}
                </span>
                <div>
                  <h3 className="gb-text-primary text-sm font-black">
                    Step 3 — Upload New Folder / .ZIP &amp; Push Commit
                  </h3>
                  <p className="gb-text-muted text-[11px]">
                    Uploads your fresh files onto{" "}
                    <code>{step1Done?.branch || workBranch || "sse-gitbox"}</code>{" "}
                    in one clean atomic commit.
                  </p>
                </div>
              </div>

              {step3Done && (
                <a
                  href={step3Done.commitUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-bold text-emerald-300"
                >
                  Uploaded {step3Done.filesCommitted} files (
                  {step3Done.commitSha.slice(0, 7)})
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>

            {filePickerBlock}

            <div>
              <label className="gb-text-secondary mb-1 block text-xs font-bold">
                Upload Commit Message
              </label>
              <input
                value={uploadCommitMsg}
                onChange={(e) => setUploadCommitMsg(e.target.value)}
                className="gb-input w-full rounded-xl px-3.5 py-2 text-xs"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              {!step1Done && includedFiles.length > 0 && !repoData.emptyRepo && (
                <button
                  type="button"
                  disabled={Boolean(busyStep)}
                  onClick={() => void runAllThreeSteps()}
                  className="inline-flex items-center gap-2 rounded-xl border border-indigo-500/50 bg-indigo-500/15 px-4 py-2.5 text-xs font-extrabold text-indigo-300 hover:bg-indigo-500/25 disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  Run Steps 1 → 2 → 3 Automatically
                </button>
              )}

              <button
                type="button"
                disabled={
                  Boolean(busyStep) || !step1Done || includedFiles.length === 0
                }
                onClick={() => void runStep3UploadFiles()}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-500 disabled:opacity-50"
              >
                {busyStep === "step3" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <UploadCloud className="h-3.5 w-3.5" />
                )}
                Step 3: Upload {includedFiles.length || ""} File
                {includedFiles.length === 1 ? "" : "s"} &amp; Commit
              </button>
            </div>
          </section>

          {/* STEP 4: Open Pull Request or Merge into Main */}
          {step3Done && (
            <section className="gb-card space-y-4 rounded-3xl border-emerald-500/45 bg-emerald-500/5 p-5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-xs font-black text-zinc-950">
                  4
                </span>
                <div>
                  <h3 className="gb-text-primary text-sm font-black">
                    Step 4 — Review, Open Pull Request, or Merge into{" "}
                    <code>{repoData.defaultBranch}</code>
                  </h3>
                  <p className="gb-text-muted text-[11px]">
                    Both commits are live on <code>{step3Done.branch}</code>.
                    You can open a Pull Request (which also triggers your Vercel
                    Preview Action!) or merge directly into{" "}
                    <code>{repoData.defaultBranch}</code>.
                  </p>
                </div>
              </div>

              {step4Done ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-xs text-emerald-200">
                  <span className="flex items-center gap-2 font-bold">
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    Merged cleanly into <code>{step4Done.base}</code>!
                  </span>
                  <a
                    href={step4Done.commitUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-bold text-white underline"
                  >
                    View Merge Commit
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="gb-text-secondary flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={deleteBranchAfterMerge}
                      onChange={(e) => setDeleteBranchAfterMerge(e.target.checked)}
                      className="h-4 w-4 accent-emerald-500"
                    />
                    Delete <code>{step3Done.branch}</code> branch after merging
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={prCompareUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/45 bg-indigo-500/15 px-4 py-2 text-xs font-extrabold text-indigo-300 hover:bg-indigo-500/25"
                    >
                      <GitPullRequest className="h-3.5 w-3.5" />
                      Open Pull Request
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <button
                      type="button"
                      disabled={Boolean(busyStep)}
                      onClick={() => void runStep4Merge()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-500 disabled:opacity-50"
                    >
                      {busyStep === "step4" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <GitMerge className="h-3.5 w-3.5" />
                      )}
                      Merge into {repoData.defaultBranch}
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      ) : (
        /* ================================================================= */
        /* MODE 2: DIRECT UPLOAD (FAST SINGLE ATOMIC COMMIT)                 */
        /* ================================================================= */
        <form
          onSubmit={handleDirectUpload}
          className="gb-card space-y-5 rounded-3xl p-5"
        >
          {directResult && (
            <div className="flex flex-col justify-between gap-3 rounded-2xl border border-emerald-500/45 bg-emerald-500/15 p-4 sm:flex-row sm:items-center">
              <div className="flex items-start gap-2.5 text-xs text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                <div>
                  <div className="text-sm font-extrabold text-white">
                    Directly committed {directResult.filesCommitted} file
                    {directResult.filesCommitted === 1 ? "" : "s"}!
                  </div>
                  <div className="text-emerald-300">
                    Branch: <code>{directResult.branch}</code> · Commit:{" "}
                    <code>{directResult.commitSha.slice(0, 7)}</code>
                  </div>
                </div>
              </div>
              <a
                href={directResult.commitUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white"
              >
                View Commit
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}

          <div>
            <h3 className="gb-text-primary text-sm font-black">
              Direct Folder / .ZIP Upload (Single Atomic Commit)
            </h3>
            <p className="gb-text-muted mt-0.5 text-[11px]">
              Adds or overwrites only the files you pick without deleting
              untouched files in your repository.
            </p>
          </div>

          {filePickerBlock}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="gb-text-secondary mb-1 block text-xs font-bold">
                Target Branch
              </label>
              <select
                value={directTargetBranch}
                onChange={(e) => setDirectTargetBranch(e.target.value)}
                className="gb-input w-full rounded-xl px-3 py-2 font-mono text-xs font-bold"
              >
                {repoData.branches.map((b) => (
                  <option key={b} value={b} className="bg-slate-900 text-white">
                    {b}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="gb-text-secondary mb-1 block text-xs font-bold">
                Target Folder (blank = root)
              </label>
              <input
                value={targetDir}
                onChange={(e) => setTargetDir(e.target.value)}
                placeholder="e.g. src/components"
                className="gb-input w-full rounded-xl px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="gb-text-secondary mb-1 block text-xs font-bold">
                Commit Message *
              </label>
              <input
                required
                value={directCommitMsg}
                onChange={(e) => setDirectCommitMsg(e.target.value)}
                className="gb-input w-full rounded-xl px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="gb-inset space-y-2 rounded-2xl p-3.5 text-xs">
            <label className="gb-text-secondary flex items-center gap-2">
              <input
                type="checkbox"
                checked={directUseNewBranch}
                onChange={(e) => setDirectUseNewBranch(e.target.checked)}
                className="h-4 w-4 accent-indigo-500"
              />
              Push to a new branch instead of <code>{directTargetBranch}</code>
            </label>
            {directUseNewBranch && (
              <input
                required
                value={directNewBranchName}
                onChange={(e) => setDirectNewBranchName(e.target.value)}
                placeholder="e.g. feat/direct-update"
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

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={Boolean(busyStep) || includedFiles.length === 0}
              className="inline-flex items-center gap-2 rounded-2xl bg-emerald-600 px-6 py-3 text-xs font-extrabold text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-500 disabled:opacity-50"
            >
              {busyStep === "direct" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <UploadCloud className="h-4 w-4" />
              )}
              Direct Commit {includedFiles.length || ""} File
              {includedFiles.length === 1 ? "" : "s"} to{" "}
              {directUseNewBranch && directNewBranchName.trim()
                ? directNewBranchName.trim()
                : directTargetBranch}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
