"use client";

import { useMemo, useState } from "react";
import JSZip from "jszip";
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  ChevronRight,
  Download,
  Eye,
  FileCode2,
  Folder,
  FolderOpen,
  Home,
  Loader2,
  Minus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type { GitTreeItem, RepoTreeResponse } from "@/lib/types";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getCommonPrefix(paths: string[]): string {
  if (paths.length === 0) return "";
  const split = paths.map((p) => p.split("/").slice(0, -1));
  const first = split[0];
  let len = first.length;
  for (let i = 1; i < split.length; i++) {
    let j = 0;
    while (j < len && j < split[i].length && split[i][j] === first[j]) j++;
    len = j;
  }
  return len > 0 ? `${first.slice(0, len).join("/")}/` : "";
}

interface DirEntry {
  name: string;
  fullPath: string;
  type: "tree" | "blob";
  sha: string;
  size: number;
  descendantFiles: GitTreeItem[];
}

export function RepoExplorer({
  repoData,
  currentDir,
  onChangeDir,
  onRefreshTree,
}: {
  repoData: RepoTreeResponse;
  currentDir: string;
  onChangeDir: (dir: string) => void;
  onRefreshTree: () => void;
}) {
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
  const [search, setSearch] = useState("");
  const [stripCommonPrefix, setStripCommonPrefix] = useState(true);

  const [zipping, setZipping] = useState(false);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [singleBusySha, setSingleBusySha] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [previewFile, setPreviewFile] = useState<{
    path: string;
    content: string;
    binary: boolean;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const allBlobs = useMemo(
    () => repoData.items.filter((i) => i.type === "blob"),
    [repoData.items]
  );

  const blobByPath = useMemo(() => {
    const map = new Map<string, GitTreeItem>();
    for (const b of allBlobs) map.set(b.path, b);
    return map;
  }, [allBlobs]);

  // Build entries for currentDir (or flat filtered search across whole repo)
  const visibleEntries = useMemo<DirEntry[]>(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return allBlobs
        .filter((b) => b.path.toLowerCase().includes(q))
        .slice(0, 200)
        .map((b) => ({
          name: b.path,
          fullPath: b.path,
          type: "blob" as const,
          sha: b.sha,
          size: b.size,
          descendantFiles: [b],
        }));
    }

    const prefix = currentDir ? `${currentDir}/` : "";
    const folderFilesMap = new Map<string, GitTreeItem[]>();
    const directFiles: DirEntry[] = [];

    for (const b of allBlobs) {
      if (prefix && !b.path.startsWith(prefix)) continue;
      const rest = prefix ? b.path.slice(prefix.length) : b.path;
      const slashIdx = rest.indexOf("/");
      if (slashIdx === -1) {
        directFiles.push({
          name: rest,
          fullPath: b.path,
          type: "blob",
          sha: b.sha,
          size: b.size,
          descendantFiles: [b],
        });
      } else {
        const folderName = rest.slice(0, slashIdx);
        const list = folderFilesMap.get(folderName) || [];
        list.push(b);
        folderFilesMap.set(folderName, list);
      }
    }

    const folders: DirEntry[] = Array.from(folderFilesMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, files]) => ({
        name,
        fullPath: prefix ? `${prefix}${name}` : name,
        type: "tree",
        sha: "",
        size: files.reduce((acc, f) => acc + f.size, 0),
        descendantFiles: files,
      }));

    directFiles.sort((a, b) => a.name.localeCompare(b.name));
    return [...folders, ...directFiles];
  }, [allBlobs, currentDir, search]);

  const selectedItems = useMemo(() => {
    const list: GitTreeItem[] = [];
    for (const p of selectedPaths) {
      const hit = blobByPath.get(p);
      if (hit) list.push(hit);
    }
    return list;
  }, [selectedPaths, blobByPath]);

  const selectedTotalBytes = useMemo(
    () => selectedItems.reduce((acc, f) => acc + f.size, 0),
    [selectedItems]
  );

  function toggleEntry(entry: DirEntry) {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      const allSelected = entry.descendantFiles.every((f) => next.has(f.path));
      if (allSelected) {
        for (const f of entry.descendantFiles) next.delete(f.path);
      } else {
        for (const f of entry.descendantFiles) next.add(f.path);
      }
      return next;
    });
  }

  function selectAllInCurrentView() {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      for (const entry of visibleEntries) {
        for (const f of entry.descendantFiles) next.add(f.path);
      }
      return next;
    });
  }

  function clearSelection() {
    setSelectedPaths(new Set());
  }

  async function fetchBlobBytes(sha: string): Promise<ArrayBuffer> {
    const res = await fetch(
      `/api/github/blob?owner=${encodeURIComponent(repoData.owner)}&repo=${encodeURIComponent(
        repoData.repo
      )}&sha=${encodeURIComponent(sha)}`,
      { cache: "no-store", credentials: "include" }
    );
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error || `Failed fetching file (HTTP ${res.status})`);
    }
    return res.arrayBuffer();
  }

  async function downloadSingleFile(item: DirEntry) {
    if (item.type !== "blob") return;
    setSingleBusySha(item.sha);
    setError(null);
    try {
      const bytes = await fetchBlobBytes(item.sha);
      const blob = new Blob([bytes]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = item.fullPath.split("/").pop() || "file";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not download file.");
    } finally {
      setSingleBusySha(null);
    }
  }

  async function openPreview(item: DirEntry) {
    if (item.type !== "blob") return;
    if (item.size > 512 * 1024) {
      setPreviewFile({
        path: item.fullPath,
        content: "File is larger than 512 KB. Use Download to inspect it locally.",
        binary: true,
      });
      return;
    }
    setPreviewLoading(true);
    setPreviewFile({ path: item.fullPath, content: "", binary: false });
    try {
      const bytes = await fetchBlobBytes(item.sha);
      const u8 = new Uint8Array(bytes);
      const isBinary = u8.slice(0, 512).some((b) => b === 0);
      if (isBinary) {
        setPreviewFile({
          path: item.fullPath,
          content: "Binary file preview is not available. Download the file directly.",
          binary: true,
        });
      } else {
        const text = new TextDecoder("utf-8", { fatal: false }).decode(u8);
        setPreviewFile({ path: item.fullPath, content: text, binary: false });
      }
    } catch (err) {
      setPreviewFile({
        path: item.fullPath,
        content: err instanceof Error ? err.message : "Preview failed.",
        binary: true,
      });
    } finally {
      setPreviewLoading(false);
    }
  }

  async function downloadSelectedAsZip() {
    if (selectedItems.length === 0 || zipping) return;
    setZipping(true);
    setError(null);
    setNotice(null);
    setZipProgress({ done: 0, total: selectedItems.length });

    try {
      const zip = new JSZip();
      const commonPrefix = stripCommonPrefix
        ? getCommonPrefix(selectedItems.map((f) => f.path))
        : "";

      // Fetch files in parallel batches of 5 for fast mobile & desktop downloads
      const CONCURRENCY = 5;
      let done = 0;

      for (let i = 0; i < selectedItems.length; i += CONCURRENCY) {
        const batch = selectedItems.slice(i, i + CONCURRENCY);
        const results = await Promise.all(
          batch.map(async (file) => {
            const data = await fetchBlobBytes(file.sha);
            return { file, data };
          })
        );
        for (const { file, data } of results) {
          const zipPath =
            commonPrefix && file.path.startsWith(commonPrefix)
              ? file.path.slice(commonPrefix.length)
              : file.path;
          zip.file(zipPath, data);
          done += 1;
        }
        setZipProgress({ done, total: selectedItems.length });
      }

      const zipBlob = await zip.generateAsync({
        type: "blob",
        compression: "DEFLATE",
        compressionOptions: { level: 6 },
      });

      const folderLabel = commonPrefix
        ? commonPrefix.replace(/\/+$/, "").split("/").pop()
        : currentDir
          ? currentDir.split("/").pop()
          : "";
      const filename = `${repoData.repo}${folderLabel ? `-${folderLabel}` : ""}-${
        repoData.branch
      }.zip`.replace(/[^a-zA-Z0-9._-]+/g, "-");

      const url = URL.createObjectURL(zipBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      setNotice(
        `Downloaded ${filename} (${selectedItems.length} file${
          selectedItems.length === 1 ? "" : "s"
        }).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "ZIP creation failed.");
    } finally {
      setZipping(false);
      setZipProgress(null);
    }
  }

  async function deleteSelectedFiles() {
    if (!repoData.canPush || selectedItems.length === 0 || deleting) return;
    if (
      !confirm(
        `Delete ${selectedItems.length} selected file(s) from ${repoData.owner}/${repoData.repo} (${repoData.branch}) in one commit?`
      )
    ) {
      return;
    }
    setDeleting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/github/commit", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          owner: repoData.owner,
          repo: repoData.repo,
          branch: repoData.branch,
          message: `Delete ${selectedItems.length} file(s) via SSE GitBox`,
          blobs: [],
          deletePaths: selectedItems.map((f) => f.path),
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || "Could not delete selected files.");
        return;
      }
      clearSelection();
      setNotice(`Deleted ${selectedItems.length} file(s) in commit ${String(j.commitSha || "").slice(0, 7)}.`);
      onRefreshTree();
    } catch {
      setError("Network error while deleting files.");
    } finally {
      setDeleting(false);
    }
  }

  const breadcrumbs = currentDir ? currentDir.split("/") : [];

  if (repoData.emptyRepo) {
    return (
      <div className="gb-card space-y-2 rounded-3xl p-8 text-center">
        <FolderOpen className="mx-auto h-10 w-10 text-indigo-400" />
        <h3 className="gb-text-primary text-sm font-extrabold">
          This repository is empty
        </h3>
        <p className="gb-text-muted text-xs">
          Switch to the <strong>Upload Folder / ZIP</strong> tab above to push
          your first folder or ZIP directly to <code>{repoData.branch}</code>.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {notice && (
        <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-xs font-semibold text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Selection & Download Toolbar */}
      <div className="gb-card space-y-3 rounded-3xl p-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={selectAllInCurrentView}
              className="gb-inset gb-text-primary rounded-xl px-3 py-1.5 text-xs font-bold hover:border-indigo-500"
            >
              Select All Here
            </button>
            {selectedItems.length > 0 && (
              <button
                type="button"
                onClick={clearSelection}
                className="gb-inset gb-text-muted rounded-xl px-3 py-1.5 text-xs font-semibold hover:text-white"
              >
                Clear ({selectedItems.length})
              </button>
            )}
            <label className="gb-text-muted flex items-center gap-1.5 text-[11px]">
              <input
                type="checkbox"
                checked={stripCommonPrefix}
                onChange={(e) => setStripCommonPrefix(e.target.checked)}
                className="h-3.5 w-3.5 accent-indigo-500"
              />
              Trim parent folders in ZIP
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {repoData.canPush && selectedItems.length > 0 && (
              <button
                type="button"
                disabled={deleting || zipping}
                onClick={() => void deleteSelectedFiles()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-400 hover:bg-rose-500/20 disabled:opacity-50"
              >
                {deleting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                Delete
              </button>
            )}

            <button
              type="button"
              disabled={selectedItems.length === 0 || zipping}
              onClick={() => void downloadSelectedAsZip()}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-extrabold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500 disabled:opacity-50 sm:flex-initial"
            >
              {zipping ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Archive className="h-4 w-4" />
              )}
              {zipProgress
                ? `Packing ${zipProgress.done}/${zipProgress.total}...`
                : selectedItems.length > 0
                  ? `Download ZIP (${selectedItems.length} · ${formatBytes(
                      selectedTotalBytes
                    )})`
                  : "Tick files/folders to Download ZIP"}
            </button>
          </div>
        </div>

        {/* Live Progress Bar */}
        {zipProgress && (
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all"
              style={{
                width: `${Math.round(
                  (zipProgress.done / Math.max(1, zipProgress.total)) * 100
                )}%`,
              }}
            />
          </div>
        )}
      </div>

      {/* Breadcrumbs + Search */}
      <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <button
            type="button"
            onClick={() => {
              setSearch("");
              onChangeDir("");
            }}
            className="gb-inset gb-text-primary inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-bold hover:border-indigo-500"
          >
            <Home className="h-3.5 w-3.5 text-indigo-400" />
            {repoData.repo}
          </button>
          {breadcrumbs.map((seg, idx) => {
            const pathTo = breadcrumbs.slice(0, idx + 1).join("/");
            return (
              <div key={pathTo} className="flex items-center gap-1">
                <ChevronRight className="gb-text-muted h-3.5 w-3.5" />
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    onChangeDir(pathTo);
                  }}
                  className="gb-inset gb-text-secondary rounded-lg px-2.5 py-1 font-semibold hover:border-indigo-500"
                >
                  {seg}
                </button>
              </div>
            );
          })}
        </div>

        <div className="relative sm:w-64">
          <Search className="gb-text-muted pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search ${allBlobs.length} files...`}
            className="gb-input w-full rounded-xl py-2 pl-8 pr-3 text-xs"
          />
        </div>
      </div>

      {/* File & Folder Rows */}
      <div className="gb-card overflow-hidden rounded-3xl">
        {visibleEntries.length === 0 ? (
          <div className="gb-text-muted p-10 text-center text-xs">
            No matching files in this folder.
          </div>
        ) : (
          <div className="divide-y divide-slate-800/70">
            {visibleEntries.map((entry) => {
              const selectedCount = entry.descendantFiles.filter((f) =>
                selectedPaths.has(f.path)
              ).length;
              const isAll =
                entry.descendantFiles.length > 0 &&
                selectedCount === entry.descendantFiles.length;
              const isSome = selectedCount > 0 && !isAll;

              return (
                <div
                  key={entry.fullPath}
                  className={`flex items-center justify-between gap-2.5 px-3.5 py-2.5 transition sm:px-4 ${
                    isAll || isSome ? "bg-indigo-500/8" : "hover:bg-slate-800/35"
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    {/* Tri-state Checkbox */}
                    <button
                      type="button"
                      aria-label={`Select ${entry.fullPath}`}
                      onClick={() => toggleEntry(entry)}
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${
                        isAll
                          ? "border-indigo-500 bg-indigo-600 text-white"
                          : isSome
                            ? "border-indigo-400 bg-indigo-500/25 text-indigo-300"
                            : "border-slate-600 hover:border-indigo-400"
                      }`}
                    >
                      {isAll ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : isSome ? (
                        <Minus className="h-3.5 w-3.5" />
                      ) : null}
                    </button>

                    {entry.type === "tree" ? (
                      <button
                        type="button"
                        onClick={() => onChangeDir(entry.fullPath)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <Folder className="h-4 w-4 shrink-0 text-amber-400" />
                        <span className="gb-text-primary truncate text-xs font-bold hover:text-indigo-400 sm:text-sm">
                          {entry.name}
                        </span>
                        <span className="gb-text-muted shrink-0 text-[10px]">
                          {entry.descendantFiles.length} file
                          {entry.descendantFiles.length === 1 ? "" : "s"}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void openPreview(entry)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <FileCode2 className="h-4 w-4 shrink-0 text-indigo-400" />
                        <span className="gb-text-primary truncate font-mono text-xs hover:text-indigo-400">
                          {entry.name}
                        </span>
                      </button>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="gb-text-muted hidden font-mono text-[10px] sm:inline">
                      {formatBytes(entry.size)}
                    </span>

                    {entry.type === "blob" ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void openPreview(entry)}
                          title="Preview file"
                          className="gb-inset gb-text-secondary rounded-lg p-1.5 hover:border-indigo-500 hover:text-white"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={singleBusySha === entry.sha}
                          onClick={() => void downloadSingleFile(entry)}
                          title="Download file"
                          className="gb-inset gb-text-secondary rounded-lg p-1.5 hover:border-emerald-500 hover:text-emerald-300"
                        >
                          {singleBusySha === entry.sha ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onChangeDir(entry.fullPath)}
                        className="gb-inset gb-text-secondary inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold hover:border-indigo-500"
                      >
                        Open
                        <ChevronRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* File Preview Modal */}
      {previewFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="gb-card flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-5 py-3.5">
              <code className="gb-text-primary truncate font-mono text-xs font-bold">
                {previewFile.path}
              </code>
              <button
                type="button"
                onClick={() => setPreviewFile(null)}
                className="gb-text-muted rounded-lg p-1 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4">
              {previewLoading ? (
                <div className="gb-text-muted flex items-center justify-center gap-2 py-12 text-xs">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading preview...
                </div>
              ) : (
                <pre className="gb-text-secondary whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed">
                  {previewFile.content}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
