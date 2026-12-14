"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileDiff,
  History,
  Loader2,
  Music,
  Pencil,
  Play,
  Save,
  Search,
  WrapText,
  X,
} from "lucide-react";
import { CommitMessageFields } from "@/components/CommitMessageFields";
import {
  RichFilePreview,
  getFilePreviewCapability,
} from "@/components/RichFilePreview";
import { ShikiCodeEditor } from "@/components/ShikiCodeEditor";
import { SseFileIcon } from "@/components/SseFileIcons";
import { useThemeMode } from "@/components/ThemeProvider";
import type { CommitStyle } from "@/lib/ai-commit";
import { combineCommitMessage } from "@/lib/commit-context";
import type { CommitCoAuthor, GitTreeItem } from "@/lib/types";
import { computeUnifiedDiff } from "@/lib/git-diff";
import {
  detectLanguageFromPath,
  escapePlainCodeLines,
  highlightCodeLines,
} from "@/lib/syntax-highlight";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export interface ViewingFileState {
  path: string;
  sha: string;
  size: number;
  loading: boolean;
  content: string;
  binary: boolean;
  imageUrl: string | null;
  mediaKind?: "image" | "pdf" | "video" | "audio" | null;
  mediaUrl?: string | null;
  error: string | null;
}

export function CodeViewerPanel({
  file,
  owner,
  repo,
  branch,
  canWrite = false,
  downloading,
  onBack,
  onDownload,
  onViewHistory,
  onFileCommitted,
  blobByPath,
  onNavigatePath,
}: {
  file: ViewingFileState;
  owner: string;
  repo: string;
  branch: string;
  canWrite?: boolean;
  downloading: boolean;
  onBack: () => void;
  onDownload: () => void;
  onViewHistory?: (filePath: string) => void;
  onFileCommitted?: (nextContent: string, newSha: string) => void;
  blobByPath?: Map<string, GitTreeItem>;
  onNavigatePath?: (targetPath: string) => void;
}) {
  const { mode } = useThemeMode();
  const [wordWrap, setWordWrap] = useState(false);
  const [copied, setCopied] = useState(false);

  // Read-only quick search inside file
  const [readSearchOpen, setReadSearchOpen] = useState(false);
  const [readSearchQuery, setReadSearchQuery] = useState("");
  const [readMatchCursor, setReadMatchCursor] = useState(0);
  const lineRefs = useRef<Map<number, HTMLTableRowElement>>(new Map());

  const previewCap = useMemo(
    () => getFilePreviewCapability(file.path),
    [file.path]
  );
  const [viewTab, setViewTab] = useState<"preview" | "code">(
    previewCap.defaultTab
  );
  const [imgBg, setImgBg] = useState<"checker" | "dark" | "light">("checker");

  // Inline Editor state
  const [editing, setEditing] = useState(false);
  const [editorTab, setEditorTab] = useState<"edit" | "preview" | "diff">("edit");
  const [draftContent, setDraftContent] = useState(file.content);
  const [diffWrap, setDiffWrap] = useState(false);
  const [draftLinesHtml, setDraftLinesHtml] = useState<string[]>([]);
  const [commitTitle, setCommitTitle] = useState("");
  const [commitDesc, setCommitDesc] = useState("");
  const [coAuthors, setCoAuthors] = useState<CommitCoAuthor[]>([]);
  const [committing, setCommitting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<{
    sha: string;
    url: string;
  } | null>(null);

  const resolvedMediaUrl = file.mediaUrl || file.imageUrl || null;
  const resolvedMediaKind =
    file.mediaKind || (file.imageUrl ? "image" : null);

  const canHighlight =
    !file.loading && !file.binary && !resolvedMediaUrl && !file.error;
  const canEdit = canWrite && canHighlight && file.size <= 1_200_000;
  const hasRichPreview = canHighlight && previewCap.kind !== null;

  useEffect(() => {
    setViewTab(getFilePreviewCapability(file.path).defaultTab);
    setEditing(false);
    setEditorTab("edit");
    setDraftContent(file.content);
    setCommitTitle("");
    setCommitDesc("");
    setSaveError(null);
    setReadSearchOpen(false);
    setReadSearchQuery("");
  }, [file.path, file.sha, file.content]);

  const liveDiff = useMemo(() => {
    if (!editing) return null;
    return computeUnifiedDiff({
      path: file.path,
      oldText: file.content,
      newText: draftContent,
      contextLines: 3,
      maxPatchChars: 24_000,
    });
  }, [editing, file.path, file.content, draftContent]);

  // Highlight draft lines with Shiki when user opens Preview Diff tab
  useEffect(() => {
    if (!editing || editorTab !== "diff") return;
    let cancelled = false;
    void highlightCodeLines(draftContent, file.path).then((res) => {
      if (!cancelled) setDraftLinesHtml(res.linesHtml);
    });
    return () => {
      cancelled = true;
    };
  }, [editing, editorTab, draftContent, file.path]);

  const hasChanges = editing && draftContent !== file.content;

  const fallbackLines = useMemo(() => {
    if (!canHighlight) return [] as string[];
    return escapePlainCodeLines(file.content);
  }, [canHighlight, file.content]);

  const plainLines = useMemo(() => {
    if (!canHighlight) return [] as string[];
    return file.content.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  }, [canHighlight, file.content]);

  const readMatchedLineIndices = useMemo(() => {
    const q = readSearchQuery.trim().toLowerCase();
    if (!readSearchOpen || !q) return [] as number[];
    const hits: number[] = [];
    for (let i = 0; i < plainLines.length; i++) {
      if (plainLines[i].toLowerCase().includes(q)) hits.push(i);
    }
    return hits;
  }, [readSearchOpen, readSearchQuery, plainLines]);

  const readMatchedSet = useMemo(
    () => new Set(readMatchedLineIndices),
    [readMatchedLineIndices]
  );

  function jumpReadMatch(nextIdx: number) {
    if (readMatchedLineIndices.length === 0) return;
    const wrapped =
      ((nextIdx % readMatchedLineIndices.length) +
        readMatchedLineIndices.length) %
      readMatchedLineIndices.length;
    setReadMatchCursor(wrapped);
    const lineNum = readMatchedLineIndices[wrapped];
    const row = lineRefs.current.get(lineNum);
    row?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const detectedLabel = useMemo(
    () => (canHighlight ? detectLanguageFromPath(file.path).label : ""),
    [canHighlight, file.path]
  );

  const [shikiResult, setShikiResult] = useState<{
    key: string;
    linesHtml: string[];
    languageLabel: string;
  } | null>(null);
  const [highlighting, setHighlighting] = useState(false);

  const fileKey = `${file.sha}:${file.path}:${file.content.length}`;

  useEffect(() => {
    if (!canHighlight) {
      return;
    }

    let cancelled = false;
    setHighlighting(true);

    highlightCodeLines(file.content, file.path)
      .then((res) => {
        if (cancelled) return;
        setShikiResult({
          key: fileKey,
          linesHtml: res.linesHtml,
          languageLabel: res.languageLabel,
        });
      })
      .finally(() => {
        if (!cancelled) setHighlighting(false);
      });

    return () => {
      cancelled = true;
    };
  }, [canHighlight, file.content, file.path, fileKey]);

  const activeLines =
    shikiResult && shikiResult.key === fileKey
      ? shikiResult.linesHtml
      : fallbackLines;
  const languageLabel =
    shikiResult && shikiResult.key === fileKey
      ? shikiResult.languageLabel
      : detectedLabel;

  async function handleCopy() {
    const src = editing ? draftContent : file.content;
    if (!src) return;
    try {
      await navigator.clipboard.writeText(src);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* ignore clipboard error */
    }
  }

  async function handleGenerateAi(style: CommitStyle) {
    const diff = computeUnifiedDiff({
      path: file.path,
      oldText: file.content,
      newText: draftContent,
      contextLines: 2,
      maxPatchChars: 2400,
    });
    const res = await fetch("/api/ai/commit-message", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        owner,
        repo,
        branch,
        operation: "upload",
        style,
        addedPaths: [],
        modifiedPaths: [file.path],
        deletedPaths: [],
        totalAdditions: diff.additions,
        totalDeletions: diff.deletions,
        snippets: [
          {
            path: file.path,
            status: "modified",
            content: diff.unifiedPatch,
            isDiff: true,
            additions: diff.additions,
            deletions: diff.deletions,
          },
        ],
      }),
    });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error || "Could not generate commit message.");
    return {
      title: String(j.title || ""),
      description: String(j.description || ""),
      provider: String(j.provider || ""),
      model: String(j.model || ""),
      fallback: Boolean(j.fallback),
    };
  }

  async function handleCommitEdit() {
    if (!hasChanges) {
      setSaveError("No changes made to this file yet.");
      return;
    }
    setCommitting(true);
    setSaveError(null);
    try {
      const contentBase64 = utf8ToBase64(draftContent);
      const blobRes = await fetch("/api/github/blob", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner,
          repo,
          files: [{ path: file.path, contentBase64, mode: "100644" }],
        }),
      });
      const blobJson = await blobRes.json();
      if (!blobRes.ok || !blobJson.blobs?.[0]?.sha) {
        throw new Error(blobJson.error || "Could not upload updated blob.");
      }
      const newBlobSha = String(blobJson.blobs[0].sha);
      const fileNameOnly = file.path.split("/").pop() || file.path;
      const fullMessage = combineCommitMessage(
        commitTitle,
        commitDesc,
        `chore: update ${fileNameOnly}`,
        coAuthors
      );

      const commitRes = await fetch("/api/github/commit", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner,
          repo,
          branch,
          message: fullMessage,
          blobs: [{ path: file.path, sha: newBlobSha, mode: "100644" }],
        }),
      });
      const commitJson = await commitRes.json();
      if (!commitRes.ok) {
        throw new Error(commitJson.error || "Could not commit file edit.");
      }

      setSavedNotice({
        sha: String(commitJson.commitSha || "").slice(0, 7),
        url: String(commitJson.commitUrl || ""),
      });
      setEditing(false);
      setCommitTitle("");
      setCommitDesc("");
      onFileCommitted?.(draftContent, newBlobSha);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Commit failed.");
    } finally {
      setCommitting(false);
    }
  }

  const githubBlobUrl = `https://github.com/${owner}/${repo}/blob/${encodeURIComponent(
    branch
  )}/${file.path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;

  const lineCount = activeLines.length;
  const activeThemeName = mode === "light" ? "One Light" : "Night Owl";

  return (
    <div className="space-y-3">
      {savedNotice && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-xs text-emerald-300">
          <span className="flex items-center gap-2 font-bold">
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            Committed edit to <code>{branch}</code> (<code>{savedNotice.sha}</code>)
          </span>
          <div className="flex items-center gap-3">
            {savedNotice.url && (
              <a
                href={savedNotice.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-extrabold underline"
              >
                View Commit
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <button
              type="button"
              onClick={() => setSavedNotice(null)}
              className="text-[11px] font-bold opacity-80 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="gb-card overflow-hidden rounded-2xl shadow-2xl">
        {/* Top Editor Header Bar — Clean Mobile Layout (Fixes 55307.jpg Download clipping!) */}
        <div className="gb-divider flex flex-col gap-2.5 border-b px-3 py-3 lg:flex-row lg:items-center lg:justify-between lg:px-4">
          {/* Row 1: Back + File Icon + Path + Metadata underneath on ALL screens */}
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <button
              type="button"
              onClick={onBack}
              title="Back to files"
              className="gb-inset gb-text-primary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition hover:border-blue-500 hover:text-blue-400"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>

            <SseFileIcon filename={file.path} className="h-5 w-5 shrink-0" />

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <code
                  title={`/${file.path}`}
                  className="gb-text-primary truncate font-mono text-xs font-bold sm:text-sm"
                >
                  /{file.path}
                </code>
                {languageLabel && (
                  <span className="shrink-0 rounded-md border border-blue-500/30 bg-blue-500/10 px-1.5 py-0.5 text-[10px] font-bold text-blue-400">
                    {languageLabel}
                  </span>
                )}
                {editing && (
                  <span className="shrink-0 rounded-md bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-400">
                    Shiki Edit
                  </span>
                )}
              </div>

              <div className="gb-text-muted mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                <span>{formatBytes(file.size)}</span>
                {lineCount > 0 && (
                  <>
                    <span>·</span>
                    <span>{lineCount} lines</span>
                    <span className="hidden sm:inline">·</span>
                    <span className="hidden sm:inline">
                      {highlighting ? "Highlighting..." : activeThemeName}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Row 2 on Mobile / Right Side on Desktop — Full Width Action Row (Zero Clipping) */}
          <div className="flex flex-wrap items-center justify-between gap-1.5 lg:shrink-0 lg:justify-end">
            <div className="flex flex-wrap items-center gap-1.5">
              {hasRichPreview && !editing && (
                <div className="gb-inset inline-flex h-8 items-center rounded-xl p-0.5 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setReadSearchOpen(false);
                      setViewTab("preview");
                    }}
                    className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 transition ${
                      viewTab === "preview"
                        ? "bg-blue-600 text-white"
                        : "gb-text-muted hover:text-blue-400"
                    }`}
                  >
                    {previewCap.kind === "html" ||
                    previewCap.kind === "js_runner" ? (
                      <Play className="h-3 w-3" />
                    ) : (
                      <Eye className="h-3 w-3" />
                    )}
                    <span>{previewCap.tabLabel}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewTab("code")}
                    className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2.5 transition ${
                      viewTab === "code"
                        ? "bg-blue-600 text-white"
                        : "gb-text-muted hover:text-blue-400"
                    }`}
                  >
                    <Code2 className="h-3 w-3" />
                    <span>Code</span>
                  </button>
                </div>
              )}

              {canEdit && !editing && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftContent(file.content);
                    setEditorTab("edit");
                    setSaveError(null);
                    setReadSearchOpen(false);
                    setEditing(true);
                  }}
                  title="Edit file with Shiki editor"
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-2.5 text-xs font-extrabold text-emerald-400 transition hover:bg-emerald-600 hover:text-white"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Edit</span>
                </button>
              )}

              {editing && (
                <button
                  type="button"
                  disabled={committing}
                  onClick={() => {
                    setEditing(false);
                    setDraftContent(file.content);
                    setSaveError(null);
                  }}
                  className="gb-inset gb-text-secondary inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-xs font-bold hover:text-rose-400"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Cancel</span>
                </button>
              )}

              {canHighlight && !editing && (!hasRichPreview || viewTab === "code") && (
                <>
                  <button
                    type="button"
                    onClick={() => setReadSearchOpen((v) => !v)}
                    title="Find in file"
                    className={`inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition ${
                      readSearchOpen
                        ? "border-blue-500 bg-blue-500/15 text-blue-400"
                        : "gb-inset gb-text-secondary hover:border-blue-500/60"
                    }`}
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Find</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setWordWrap((v) => !v)}
                    title={wordWrap ? "Disable line wrap" : "Wrap long lines"}
                    className={`inline-flex h-8 items-center gap-1 rounded-xl border px-2.5 text-xs font-semibold transition ${
                      wordWrap
                        ? "border-blue-500 bg-blue-500/15 text-blue-400"
                        : "gb-inset gb-text-secondary hover:border-blue-500/60"
                    }`}
                  >
                    <WrapText className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Wrap</span>
                  </button>
                </>
              )}

              {onViewHistory && !editing && (
                <button
                  type="button"
                  onClick={() => onViewHistory(file.path)}
                  title="View commit history for this file"
                  className="gb-inset gb-text-secondary inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold transition hover:border-blue-500/60 hover:text-blue-400"
                >
                  <History className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">History</span>
                </button>
              )}

              {canHighlight && (
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  title="Copy code"
                  className="gb-inset gb-text-secondary inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold transition hover:border-blue-500/60"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="text-emerald-400">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Copy</span>
                    </>
                  )}
                </button>
              )}

              <a
                href={githubBlobUrl}
                target="_blank"
                rel="noreferrer"
                title="View on GitHub"
                className="gb-inset gb-text-secondary hidden h-8 w-8 items-center justify-center rounded-xl transition hover:border-blue-500/60 hover:text-blue-400 sm:inline-flex"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            {!editing && (
              <button
                type="button"
                disabled={downloading}
                onClick={onDownload}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3 text-xs font-bold text-white shadow-sm transition hover:bg-blue-500 disabled:opacity-50"
              >
                {downloading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>Download</span>
              </button>
            )}
          </div>
        </div>

        {/* Read-only Quick Find Bar */}
        {readSearchOpen && !editing && canHighlight && (
          <div className="gb-divider flex flex-wrap items-center justify-between gap-2 border-b bg-[var(--gb-bg-subtle)] px-3.5 py-2 text-xs">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Search className="gb-text-muted h-3.5 w-3.5 shrink-0" />
              <input
                value={readSearchQuery}
                onChange={(e) => {
                  setReadSearchQuery(e.target.value);
                  setReadMatchCursor(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    jumpReadMatch(
                      e.shiftKey ? readMatchCursor - 1 : readMatchCursor + 1
                    );
                  }
                }}
                placeholder="Search lines in this file..."
                className="gb-input w-full max-w-xs rounded-lg px-2.5 py-1 font-mono text-xs"
              />
              <span className="gb-text-muted shrink-0 font-mono text-[10px]">
                {readMatchedLineIndices.length > 0
                  ? `${Math.min(
                      readMatchCursor + 1,
                      readMatchedLineIndices.length
                    )}/${readMatchedLineIndices.length} lines`
                  : readSearchQuery.trim()
                    ? "0 matches"
                    : ""}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={readMatchedLineIndices.length === 0}
                onClick={() => jumpReadMatch(readMatchCursor - 1)}
                className="gb-inset gb-text-secondary rounded-lg p-1 hover:text-blue-400 disabled:opacity-35"
              >
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={readMatchedLineIndices.length === 0}
                onClick={() => jumpReadMatch(readMatchCursor + 1)}
                className="gb-inset gb-text-secondary rounded-lg p-1 hover:text-blue-400 disabled:opacity-35"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setReadSearchOpen(false);
                  setReadSearchQuery("");
                }}
                className="gb-text-muted rounded-lg p-1 hover:text-rose-400"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* INLINE SHIKI EDIT MODE WITH LIVE DIFF PREVIEW + AI COMMIT */}
        {editing ? (
          <div className="space-y-4 p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="gb-inset inline-flex rounded-xl p-0.5 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setEditorTab("edit")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    editorTab === "edit"
                      ? "bg-blue-600 text-white"
                      : "gb-text-muted hover:text-blue-400"
                  }`}
                >
                  <Code2 className="h-3.5 w-3.5" />
                  Edit Code
                </button>
                {previewCap.kind !== null && (
                  <button
                    type="button"
                    onClick={() => setEditorTab("preview")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                      editorTab === "preview"
                        ? "bg-blue-600 text-white"
                        : "gb-text-muted hover:text-blue-400"
                    }`}
                  >
                    {previewCap.kind === "html" ||
                    previewCap.kind === "js_runner" ? (
                      <Play className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                    {previewCap.tabLabel}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditorTab("diff")}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    editorTab === "diff"
                      ? "bg-blue-600 text-white"
                      : "gb-text-muted hover:text-blue-400"
                  }`}
                >
                  <FileDiff className="h-3.5 w-3.5" />
                  Preview Diff
                  {liveDiff &&
                    (liveDiff.additions > 0 || liveDiff.deletions > 0) && (
                      <span className="ml-1 font-mono text-[10px]">
                        <span className="text-emerald-300">
                          +{liveDiff.additions}
                        </span>{" "}
                        <span className="text-rose-300">
                          -{liveDiff.deletions}
                        </span>
                      </span>
                    )}
                </button>
              </div>

              <div className="flex items-center gap-2">
                {editorTab === "diff" && (
                  <button
                    type="button"
                    onClick={() => setDiffWrap((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold ${
                      diffWrap
                        ? "border-blue-500 bg-blue-500/15 text-blue-400"
                        : "gb-inset gb-text-muted"
                    }`}
                  >
                    <WrapText className="h-3 w-3" />
                    Wrap
                  </button>
                )}
                <span className="gb-text-muted font-mono text-[11px]">
                  Branch: <strong className="gb-text-primary">{branch}</strong>
                </span>
              </div>
            </div>

            {editorTab === "edit" ? (
              <ShikiCodeEditor
                value={draftContent}
                originalValue={file.content}
                filePath={file.path}
                disabled={committing}
                minHeight={390}
                onChange={setDraftContent}
              />
            ) : editorTab === "preview" && previewCap.kind ? (
              <div className="gb-surface max-h-[60vh] overflow-auto rounded-2xl">
                <RichFilePreview
                  kind={previewCap.kind}
                  content={draftContent}
                  filePath={file.path}
                  owner={owner}
                  repo={repo}
                  branch={branch}
                  blobByPath={blobByPath}
                  onNavigatePath={onNavigatePath}
                />
              </div>
            ) : (
              <div className="gb-code-view max-h-[55vh] overflow-auto rounded-2xl border border-[var(--gb-border)] font-mono text-[11.5px] leading-5">
                {!liveDiff || liveDiff.hunks.length === 0 ? (
                  <div className="gb-text-muted py-12 text-center font-sans text-xs">
                    No changes yet — edit the file in the Edit Code tab to see
                    live Shiki Git diff hunks here.
                  </div>
                ) : (
                  <div className={diffWrap ? "w-full" : "min-w-max"}>
                    {liveDiff.hunks.map((hunk, hIdx) => (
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
                          const htmlLine =
                            line.type === "del" && line.oldLine
                              ? activeLines[line.oldLine - 1]
                              : line.newLine
                                ? draftLinesHtml[line.newLine - 1]
                                : undefined;

                          return (
                            <div
                              key={lIdx}
                              className={`flex items-stretch ${rowBg}`}
                            >
                              <span className="gb-code-gutter w-10 shrink-0 select-none px-1.5 text-right text-[10px]">
                                {line.oldLine ?? ""}
                              </span>
                              <span className="gb-code-gutter w-10 shrink-0 select-none px-1.5 text-right text-[10px]">
                                {line.newLine ?? ""}
                              </span>
                              <span
                                className={`w-5 shrink-0 select-none text-center font-bold ${signColor}`}
                              >
                                {sign}
                              </span>
                              {htmlLine !== undefined ? (
                                <span
                                  className={`shiki pr-4 ${
                                    diffWrap
                                      ? "min-w-0 flex-1 whitespace-pre-wrap break-all"
                                      : "whitespace-pre"
                                  }`}
                                  dangerouslySetInnerHTML={{
                                    __html: htmlLine || "&#8203;",
                                  }}
                                />
                              ) : (
                                <span
                                  className={`pr-4 ${
                                    diffWrap
                                      ? "min-w-0 flex-1 whitespace-pre-wrap break-all"
                                      : "whitespace-pre"
                                  }`}
                                >
                                  {line.text || " "}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {saveError && (
              <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{saveError}</span>
              </div>
            )}

            <CommitMessageFields
              titleLabel="Edit Commit Title"
              title={commitTitle}
              description={commitDesc}
              titlePlaceholder={`chore: update ${file.path.split("/").pop() || file.path}`}
              disabled={committing}
              canGenerate={hasChanges}
              coAuthors={coAuthors}
              onTitleChange={setCommitTitle}
              onDescriptionChange={setCommitDesc}
              onCoAuthorsChange={setCoAuthors}
              onGenerate={handleGenerateAi}
            />

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={committing}
                onClick={() => {
                  setEditing(false);
                  setDraftContent(file.content);
                  setSaveError(null);
                }}
                className="gb-inset gb-text-secondary rounded-xl px-4 py-2.5 text-xs font-bold"
              >
                Discard
              </button>
              <button
                type="button"
                disabled={committing || !hasChanges}
                onClick={() => void handleCommitEdit()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-md shadow-emerald-600/25 hover:bg-emerald-500 disabled:opacity-45"
              >
                {committing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Save className="h-4 w-4" />
                )}
                {committing ? "Committing..." : `Commit to ${branch}`}
              </button>
            </div>
          </div>
        ) : (
          /* Rich Preview / Media / Code Read-Only Body */
          <div
            className={`${
              hasRichPreview && viewTab === "preview"
                ? "gb-surface"
                : "gb-code-view"
            } max-h-[78vh] overflow-auto`}
          >
            {file.loading ? (
              <div className="gb-text-muted flex items-center justify-center gap-2 py-12 text-xs">
                <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
                Loading file...
              </div>
            ) : file.error ? (
              <div className="py-10 text-center text-xs text-rose-400">
                {file.error}
              </div>
            ) : resolvedMediaUrl && resolvedMediaKind === "image" ? (
              <div className="space-y-3 p-4 sm:p-6">
                <div className="flex justify-center">
                  <div className="gb-inset inline-flex rounded-xl p-0.5 text-[11px] font-bold">
                    {(["checker", "dark", "light"] as const).map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setImgBg(b)}
                        className={`cursor-pointer rounded-lg px-2.5 py-1 capitalize transition ${
                          imgBg === b
                            ? "bg-blue-600 text-white"
                            : "gb-text-muted hover:text-blue-400"
                        }`}
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                </div>
                <div
                  className={`gb-divider flex min-h-[260px] items-center justify-center rounded-2xl border p-6 ${
                    imgBg === "light"
                      ? "bg-white"
                      : imgBg === "dark"
                        ? "bg-[#090d16]"
                        : "gb-checkerboard"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={resolvedMediaUrl}
                    alt={file.path}
                    className="max-h-[60vh] max-w-full rounded-lg object-contain"
                  />
                </div>
              </div>
            ) : resolvedMediaUrl && resolvedMediaKind === "pdf" ? (
              <div className="p-3 sm:p-4">
                <iframe
                  title={file.path}
                  src={resolvedMediaUrl}
                  className="h-[68vh] w-full rounded-xl border border-slate-700/60 bg-white"
                />
              </div>
            ) : resolvedMediaUrl && resolvedMediaKind === "video" ? (
              <div className="flex items-center justify-center p-4 sm:p-6">
                <video
                  src={resolvedMediaUrl}
                  controls
                  playsInline
                  className="max-h-[64vh] w-full max-w-3xl rounded-2xl border border-slate-700/60 bg-black"
                />
              </div>
            ) : resolvedMediaUrl && resolvedMediaKind === "audio" ? (
              <div className="flex flex-col items-center justify-center gap-4 p-8">
                <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-500/15 text-blue-400">
                  <Music className="h-7 w-7" />
                </span>
                <div className="gb-text-primary font-mono text-xs font-bold">
                  {file.path.split("/").pop()}
                </div>
                <audio
                  src={resolvedMediaUrl}
                  controls
                  className="w-full max-w-md"
                />
              </div>
            ) : hasRichPreview && viewTab === "preview" && previewCap.kind ? (
              <RichFilePreview
                kind={previewCap.kind}
                content={file.content}
                filePath={file.path}
                owner={owner}
                repo={repo}
                branch={branch}
                blobByPath={blobByPath}
                onNavigatePath={onNavigatePath}
              />
            ) : file.binary ? (
              <div className="gb-text-muted space-y-3 py-12 text-center text-xs">
                <p>{file.content}</p>
                <button
                  type="button"
                  onClick={onDownload}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download File
                </button>
              </div>
            ) : activeLines.length === 0 ? (
              <div className="gb-text-muted py-8 text-center font-mono text-xs">
                Empty file (0 bytes)
              </div>
            ) : (
              <table className="shiki w-full border-collapse font-mono text-[12.5px] leading-[1.65] sm:text-[13px]">
                <tbody>
                  {activeLines.map((lineHtml, idx) => {
                    const edgePad = `${idx === 0 ? "pt-2.5" : "pt-0"} ${
                      idx === activeLines.length - 1 ? "pb-2.5" : "pb-0"
                    }`;
                    const isMatched = readMatchedSet.has(idx);
                    const isActiveMatched =
                      readMatchedLineIndices[readMatchCursor] === idx;
                    return (
                      <tr
                        key={idx}
                        ref={(el) => {
                          if (el) lineRefs.current.set(idx, el);
                          else lineRefs.current.delete(idx);
                        }}
                        className={`gb-code-row ${
                          isActiveMatched
                            ? "bg-amber-500/25"
                            : isMatched
                              ? "bg-amber-500/12"
                              : ""
                        }`}
                      >
                        <td
                          className={`gb-code-gutter w-11 select-none px-3 text-right align-top text-[11px] sm:w-14 ${edgePad}`}
                        >
                          {idx + 1}
                        </td>
                        <td
                          className={`px-3.5 align-top sm:px-4 ${edgePad} ${
                            wordWrap
                              ? "whitespace-pre-wrap break-all"
                              : "whitespace-pre"
                          }`}
                          dangerouslySetInnerHTML={{
                            __html: lineHtml || "&#8203;",
                          }}
                        />
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
