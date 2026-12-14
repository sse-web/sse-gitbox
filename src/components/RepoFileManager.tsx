"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import JSZip from "jszip";
import {
  AlertTriangle,
  Archive,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FilePlus2,
  FolderOpen,
  FolderTree,
  FolderUp,
  Home,
  LayoutGrid,
  List,
  Loader2,
  Minus,
  MoreHorizontal,
  Search,
  Trash2,
  X,
} from "lucide-react";
import {
  CodeViewerPanel,
  type ViewingFileState,
} from "@/components/CodeViewerPanel";
import { MarkdownReader } from "@/components/MarkdownReader";
import { NewFileModal } from "@/components/NewFileModal";
import { SseFileIcon, SseFolderIcon } from "@/components/SseFileIcons";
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

function getMediaKind(
  path: string
): "image" | "pdf" | "video" | "audio" | null {
  const ext = (path.split(".").pop() || "").toLowerCase();
  if (["png", "jpg", "jpeg", "gif", "webp", "ico", "bmp", "avif"].includes(ext)) {
    return "image";
  }
  if (ext === "pdf") return "pdf";
  if (["mp4", "webm", "mov", "ogv"].includes(ext)) return "video";
  if (["mp3", "wav", "ogg", "m4a", "flac", "aac"].includes(ext)) return "audio";
  return null;
}

function mimeForMedia(path: string): string {
  const ext = (path.split(".").pop() || "").toLowerCase();
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "gif") return "image/gif";
  if (ext === "webp") return "image/webp";
  if (ext === "ico") return "image/x-icon";
  if (ext === "bmp") return "image/bmp";
  if (ext === "avif") return "image/avif";
  if (ext === "pdf") return "application/pdf";
  if (ext === "mp4") return "video/mp4";
  if (ext === "webm") return "video/webm";
  if (ext === "mov") return "video/quicktime";
  if (ext === "ogv") return "video/ogg";
  if (ext === "mp3") return "audio/mpeg";
  if (ext === "wav") return "audio/wav";
  if (ext === "ogg") return "audio/ogg";
  if (ext === "m4a") return "audio/mp4";
  if (ext === "flac") return "audio/flac";
  if (ext === "aac") return "audio/aac";
  return "image/png";
}



interface DirEntry {
  name: string;
  fullPath: string;
  type: "tree" | "blob";
  sha: string;
  size: number;
  descendantFiles: GitTreeItem[];
}

interface TreeNode {
  name: string;
  path: string;
  fileCount: number;
  children: TreeNode[];
}

function buildFolderTree(blobs: GitTreeItem[]): TreeNode[] {
  const rootMap = new Map<string, TreeNode>();
  const childMaps = new WeakMap<TreeNode, Map<string, TreeNode>>();

  const ensureNode = (
    siblings: Map<string, TreeNode>,
    name: string,
    fullPath: string
  ): TreeNode => {
    let node = siblings.get(name);
    if (!node) {
      node = { name, path: fullPath, fileCount: 0, children: [] };
      siblings.set(name, node);
    }
    return node;
  };

  for (const b of blobs) {
    const parts = b.path.split("/");
    if (parts.length <= 1) continue;
    let currentMap = rootMap;
    let acc = "";
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      acc = acc ? `${acc}/${seg}` : seg;
      const node = ensureNode(currentMap, seg, acc);
      node.fileCount += 1;
      let nextMap = childMaps.get(node);
      if (!nextMap) {
        nextMap = new Map<string, TreeNode>();
        childMaps.set(node, nextMap);
      }
      currentMap = nextMap;
    }
  }

  const finalize = (m: Map<string, TreeNode>): TreeNode[] =>
    Array.from(m.values())
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((n) => ({
        ...n,
        children: finalize(childMaps.get(n) || new Map<string, TreeNode>()),
      }));

  return finalize(rootMap);
}

export function RepoFileManager({
  repoData,
  currentDir,
  canWrite,
  onChangeDir,
  onOpenUpload,
  onDeletePathsRequest,
  onRepoMutated,
  onViewFileHistory,
}: {
  repoData: RepoTreeResponse;
  currentDir: string;
  canWrite: boolean;
  onChangeDir: (dir: string) => void;
  onOpenUpload?: () => void;
  onDeletePathsRequest?: (paths: string[]) => void;
  onRepoMutated?: () => void;
  onViewFileHistory?: (filePath: string) => void;
}) {
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
  const [newFileOpen, setNewFileOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(() => {
    const set = new Set<string>();
    if (currentDir) {
      const parts = currentDir.split("/");
      let acc = "";
      for (const p of parts) {
        acc = acc ? `${acc}/${p}` : p;
        set.add(acc);
      }
    }
    return set;
  });

  // Inline full-panel Code / Image Viewer state (matching 54088.jpg)
  const [viewingFile, setViewingFile] = useState<ViewingFileState | null>(null);

  // Portal row context menu (`...` button like 54086.jpg & 54087.jpg)
  const [rowMenu, setRowMenu] = useState<{
    entry: DirEntry;
    top: number;
    left: number;
  } | null>(null);
  const rowMenuRef = useRef<HTMLDivElement>(null);

  const [stripCommonPrefix, setStripCommonPrefix] = useState(true);
  const [zipping, setZipping] = useState(false);
  const [zipProgress, setZipProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [singleBusySha, setSingleBusySha] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Revoke any object URL created for image/media previews on unmount or file change
  useEffect(() => {
    const imgUrl = viewingFile?.imageUrl;
    const medUrl = viewingFile?.mediaUrl;
    return () => {
      if (imgUrl) URL.revokeObjectURL(imgUrl);
      if (medUrl && medUrl !== imgUrl) URL.revokeObjectURL(medUrl);
    };
  }, [viewingFile?.imageUrl, viewingFile?.mediaUrl]);

  // Auto-loaded README.md preview for the active folder
  const [readmeState, setReadmeState] = useState<{
    path: string;
    sha: string;
    size: number;
    loading: boolean;
    content: string;
  } | null>(null);

  useEffect(() => {
    if (!rowMenu) return;
    function onOutside(e: MouseEvent) {
      if (rowMenuRef.current && !rowMenuRef.current.contains(e.target as Node)) {
        setRowMenu(null);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setRowMenu(null);
    }
    function onScroll() {
      setRowMenu(null);
    }
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [rowMenu]);

  const allBlobs = useMemo(
    () => repoData.items.filter((i) => i.type === "blob"),
    [repoData.items]
  );

  const folderTree = useMemo(() => buildFolderTree(allBlobs), [allBlobs]);

  const blobByPath = useMemo(() => {
    const map = new Map<string, GitTreeItem>();
    for (const b of allBlobs) map.set(b.path, b);
    return map;
  }, [allBlobs]);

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

  const visibleBlobPaths = useMemo(() => {
    const list: string[] = [];
    for (const e of visibleEntries) {
      for (const f of e.descendantFiles) list.push(f.path);
    }
    return list;
  }, [visibleEntries]);

  const allVisibleSelected =
    visibleBlobPaths.length > 0 &&
    visibleBlobPaths.every((p) => selectedPaths.has(p));
  const someVisibleSelected =
    !allVisibleSelected && visibleBlobPaths.some((p) => selectedPaths.has(p));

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

  function toggleFolderExpand(path: string) {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function navigateToDir(dir: string) {
    setSearch("");
    setViewingFile(null);
    setRowMenu(null);
    onChangeDir(dir);
    setMobileTreeOpen(false);
    if (dir) {
      setExpandedFolders((prev) => {
        const next = new Set(prev);
        const parts = dir.split("/");
        let acc = "";
        for (const p of parts) {
          acc = acc ? `${acc}/${p}` : p;
          next.add(acc);
        }
        return next;
      });
    }
  }

  function toggleSelectAllVisible() {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const p of visibleBlobPaths) next.delete(p);
      } else {
        for (const p of visibleBlobPaths) next.add(p);
      }
      return next;
    });
  }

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

  const fetchBlobBytes = useCallback(
    async (sha: string): Promise<ArrayBuffer> => {
      const res = await fetch(
        `/api/github/blob?owner=${encodeURIComponent(
          repoData.owner
        )}&repo=${encodeURIComponent(repoData.repo)}&sha=${encodeURIComponent(sha)}`,
        { cache: "no-store", credentials: "include" }
      );
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `Failed fetching file (HTTP ${res.status})`);
      }
      return res.arrayBuffer();
    },
    [repoData.owner, repoData.repo]
  );

  async function downloadSingleFile(sha: string, fullPath: string) {
    setSingleBusySha(sha);
    setError(null);
    try {
      const bytes = await fetchBlobBytes(sha);
      const blob = new Blob([bytes]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fullPath.split("/").pop() || "file";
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

  async function openCodeViewer(entry: DirEntry) {
    if (entry.type !== "blob") return;
    setRowMenu(null);

    const mediaKind = getMediaKind(entry.fullPath);
    const maxPreviewBytes = mediaKind ? 8 * 1024 * 1024 : 1_500_000;

    if (entry.size > maxPreviewBytes) {
      setViewingFile({
        path: entry.fullPath,
        sha: entry.sha,
        size: entry.size,
        loading: false,
        content: `File exceeds ${mediaKind ? "8 MB" : "1.5 MB"} inline preview limit. Use Download above.`,
        binary: true,
        imageUrl: null,
        mediaKind: null,
        mediaUrl: null,
        error: null,
      });
      return;
    }

    setViewingFile({
      path: entry.fullPath,
      sha: entry.sha,
      size: entry.size,
      loading: true,
      content: "",
      binary: false,
      imageUrl: null,
      mediaKind: null,
      mediaUrl: null,
      error: null,
    });

    try {
      const bytes = await fetchBlobBytes(entry.sha);
      if (mediaKind) {
        const blob = new Blob([bytes], { type: mimeForMedia(entry.fullPath) });
        const objUrl = URL.createObjectURL(blob);
        setViewingFile({
          path: entry.fullPath,
          sha: entry.sha,
          size: entry.size,
          loading: false,
          content: "",
          binary: true,
          imageUrl: mediaKind === "image" ? objUrl : null,
          mediaKind,
          mediaUrl: objUrl,
          error: null,
        });
        return;
      }

      const u8 = new Uint8Array(bytes);
      const isBin = u8.slice(0, 512).some((b) => b === 0);
      if (isBin) {
        setViewingFile({
          path: entry.fullPath,
          sha: entry.sha,
          size: entry.size,
          loading: false,
          content: "Binary file cannot be rendered as text. Click Download to save it.",
          binary: true,
          imageUrl: null,
          error: null,
        });
      } else {
        const text = new TextDecoder("utf-8", { fatal: false }).decode(u8);
        setViewingFile({
          path: entry.fullPath,
          sha: entry.sha,
          size: entry.size,
          loading: false,
          content: text,
          binary: false,
          imageUrl: null,
          error: null,
        });
      }
    } catch (err) {
      setViewingFile({
        path: entry.fullPath,
        sha: entry.sha,
        size: entry.size,
        loading: false,
        content: "",
        binary: false,
        imageUrl: null,
        error: err instanceof Error ? err.message : "Could not load file.",
      });
    }
  }

  async function downloadItemsAsZip(itemsToPack: GitTreeItem[], customLabel?: string) {
    if (itemsToPack.length === 0 || zipping) return;
    setZipping(true);
    setError(null);
    setNotice(null);
    setZipProgress({ done: 0, total: itemsToPack.length });

    try {
      const zip = new JSZip();
      const commonPrefix = stripCommonPrefix
        ? getCommonPrefix(itemsToPack.map((f) => f.path))
        : "";

      const CONCURRENCY = 5;
      let done = 0;

      for (let i = 0; i < itemsToPack.length; i += CONCURRENCY) {
        const batch = itemsToPack.slice(i, i + CONCURRENCY);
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
        setZipProgress({ done, total: itemsToPack.length });
      }

      const zipBlob = await zip.generateAsync({
        type: "blob",
        compression: "DEFLATE",
        compressionOptions: { level: 6 },
      });

      const folderLabel =
        customLabel ||
        (commonPrefix
          ? commonPrefix.replace(/\/+$/, "").split("/").pop()
          : currentDir
            ? currentDir.split("/").pop()
            : "");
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
        `Downloaded ${filename} (${itemsToPack.length} file${
          itemsToPack.length === 1 ? "" : "s"
        }).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "ZIP creation failed.");
    } finally {
      setZipping(false);
      setZipProgress(null);
    }
  }

  function openRowMenu(
    e: React.MouseEvent<HTMLButtonElement>,
    entry: DirEntry
  ) {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 196;
    const left = Math.max(
      12,
      Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 12)
    );
    const spaceBelow = window.innerHeight - rect.bottom;
    const top = spaceBelow < 190 ? Math.max(12, rect.top - 165) : rect.bottom + 6;
    setRowMenu({ entry, top, left });
  }

  function renderTreeNodes(nodes: TreeNode[], depth = 0) {
    return nodes.map((node) => {
      const isExpanded = expandedFolders.has(node.path);
      const isCurrent = currentDir === node.path;
      const hasChildren = node.children.length > 0;

      return (
        <div key={node.path}>
          <div
            style={{ paddingLeft: `${depth * 14 + 8}px` }}
            className={`gb-row flex items-center justify-between gap-1 rounded-xl py-1.5 pr-2 text-xs transition ${
              isCurrent
                ? "bg-blue-500/15 font-bold text-blue-400"
                : "gb-text-secondary"
            }`}
          >
            <div className="flex min-w-0 flex-1 items-center gap-1">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleFolderExpand(node.path)}
                  className="gb-text-muted rounded p-0.5 hover:text-blue-400"
                >
                  {isExpanded ? (
                    <ChevronDown className="h-3 w-3" />
                  ) : (
                    <ChevronRight className="h-3 w-3" />
                  )}
                </button>
              ) : (
                <span className="w-4 shrink-0" />
              )}

              <button
                type="button"
                onClick={() => navigateToDir(node.path)}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              >
                <SseFolderIcon
                  folderName={node.name}
                  open={isCurrent || isExpanded}
                  className="h-4 w-4 shrink-0"
                />
                <span className="truncate">{node.name}</span>
              </button>
            </div>
            <span className="gb-text-muted shrink-0 font-mono text-[10px]">
              {node.fileCount}
            </span>
          </div>
          {hasChildren && isExpanded && renderTreeNodes(node.children, depth + 1)}
        </div>
      );
    });
  }

  const dirReadmeEntry = useMemo(() => {
    if (searchQuery.trim()) return null;
    return (
      visibleEntries.find(
        (e) =>
          e.type === "blob" &&
          /^readme(\.md|\.mdx|\.markdown)?$/i.test(e.name) &&
          e.size <= 512 * 1024
      ) || null
    );
  }, [visibleEntries, searchQuery]);

  useEffect(() => {
    if (!dirReadmeEntry || viewingFile) {
      if (!dirReadmeEntry) setReadmeState(null);
      return;
    }
    let cancelled = false;
    setReadmeState({
      path: dirReadmeEntry.fullPath,
      sha: dirReadmeEntry.sha,
      size: dirReadmeEntry.size,
      loading: true,
      content: "",
    });
    void fetchBlobBytes(dirReadmeEntry.sha)
      .then((bytes) => {
        if (cancelled) return;
        const text = new TextDecoder("utf-8", { fatal: false }).decode(
          new Uint8Array(bytes)
        );
        setReadmeState({
          path: dirReadmeEntry.fullPath,
          sha: dirReadmeEntry.sha,
          size: dirReadmeEntry.size,
          loading: false,
          content: text,
        });
      })
      .catch(() => {
        if (!cancelled) setReadmeState(null);
      });
    return () => {
      cancelled = true;
    };
  }, [dirReadmeEntry, viewingFile, repoData.owner, repoData.repo]);

  function handleNavigateRepoPath(targetPath: string) {
    const clean = targetPath.replace(/^\/+|\/+$/g, "");
    if (!clean) {
      setViewingFile(null);
      navigateToDir("");
      return;
    }
    const hitBlob = blobByPath.get(clean);
    if (hitBlob) {
      void openCodeViewer({
        name: clean.split("/").pop() || clean,
        fullPath: hitBlob.path,
        type: "blob",
        sha: hitBlob.sha,
        size: hitBlob.size,
        descendantFiles: [hitBlob],
      });
      return;
    }
    const isFolder = allBlobs.some((b) => b.path.startsWith(`${clean}/`));
    if (isFolder) {
      setViewingFile(null);
      navigateToDir(clean);
    }
  }

  const breadcrumbs = currentDir ? currentDir.split("/") : [];

  // Show inline syntax-highlighted Code Viewer / Rich File Previewer when a file is opened
  if (viewingFile) {
    return (
      <CodeViewerPanel
        file={viewingFile}
        owner={repoData.owner}
        repo={repoData.repo}
        branch={repoData.branch}
        canWrite={canWrite}
        downloading={singleBusySha === viewingFile.sha}
        blobByPath={blobByPath}
        onNavigatePath={handleNavigateRepoPath}
        onBack={() => setViewingFile(null)}
        onDownload={() =>
          void downloadSingleFile(viewingFile.sha, viewingFile.path)
        }
        onViewHistory={onViewFileHistory}
        onFileCommitted={(nextContent, newSha) => {
          setViewingFile((prev) =>
            prev
              ? {
                  ...prev,
                  sha: newSha,
                  content: nextContent,
                  size: new TextEncoder().encode(nextContent).byteLength,
                }
              : null
          );
          onRepoMutated?.();
        }}
      />
    );
  }

  if (repoData.emptyRepo) {
    return (
      <div className="gb-card space-y-3 rounded-2xl p-10 text-center">
        <FolderOpen className="mx-auto h-10 w-10 text-blue-400" />
        <h3 className="gb-text-primary text-sm font-extrabold">
          This repository is empty
        </h3>
        <p className="gb-text-muted text-xs">
          There are no files on branch <code>{repoData.branch}</code> yet.
        </p>
        {canWrite && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setNewFileOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              New File
            </button>
            {onOpenUpload && (
              <button
                type="button"
                onClick={onOpenUpload}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-500"
              >
                <FolderUp className="h-3.5 w-3.5" />
                Upload Files
              </button>
            )}
          </div>
        )}
        <NewFileModal
          open={newFileOpen}
          owner={repoData.owner}
          repo={repoData.repo}
          branch={repoData.branch}
          currentDir={currentDir}
          emptyRepo={true}
          onClose={() => setNewFileOpen(false)}
          onCreated={() => onRepoMutated?.()}
        />
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs font-semibold text-emerald-400">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[11px] font-bold underline"
          >
            Close
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Action Pill Row right above File Table (inspired by 54086.jpg) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {folderTree.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setSidebarOpen((v) => !v)}
                className="gb-card gb-text-secondary hidden items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition hover:border-blue-500/60 lg:inline-flex"
              >
                <FolderTree className="h-3.5 w-3.5 text-blue-400" />
                Tree
              </button>
              <button
                type="button"
                onClick={() => setMobileTreeOpen(true)}
                className="gb-card gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition hover:border-blue-500/60 lg:hidden"
              >
                <FolderTree className="h-3.5 w-3.5 text-blue-400" />
                Folders
              </button>
            </>
          )}

          {/* Logged-in quick action pills */}
          {canWrite && (
            <button
              type="button"
              onClick={() => setNewFileOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/45 bg-emerald-500/15 px-3 py-2 text-xs font-bold text-emerald-400 transition hover:bg-emerald-600 hover:text-white"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              New File
            </button>
          )}

          {canWrite && onOpenUpload && (
            <button
              type="button"
              onClick={onOpenUpload}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-500"
            >
              <FolderUp className="h-3.5 w-3.5" />
              Upload
            </button>
          )}

          {canWrite && onDeletePathsRequest && (
            <button
              type="button"
              onClick={() =>
                onDeletePathsRequest(selectedItems.map((i) => i.path))
              }
              className="gb-card gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition hover:border-rose-500/60 hover:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5 text-rose-400" />
              Delete
            </button>
          )}

          {/* Download Entire Current Folder / Repo as ZIP */}
          <button
            type="button"
            disabled={zipping || visibleBlobPaths.length === 0}
            onClick={() => {
              const items = visibleBlobPaths
                .map((p) => blobByPath.get(p))
                .filter((x): x is GitTreeItem => Boolean(x));
              void downloadItemsAsZip(items);
            }}
            className="gb-card gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition hover:border-blue-500/60 hover:text-blue-400 disabled:opacity-50"
          >
            {zipping ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-400" />
            ) : (
              <Archive className="h-3.5 w-3.5 text-blue-400" />
            )}
            <span>{currentDir ? "ZIP Folder" : "ZIP Repo"}</span>
          </button>
        </div>

        {/* Search + View Toggle */}
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <div className="relative flex-1 sm:w-56">
            <Search className="gb-text-muted pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${allBlobs.length} files...`}
              className="gb-input w-full rounded-xl py-1.5 pl-8 pr-3 text-xs"
            />
          </div>

          <div className="gb-card inline-flex shrink-0 rounded-xl p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("list")}
              title="List view"
              className={`rounded-lg p-1.5 transition ${
                viewMode === "list"
                  ? "bg-blue-600 text-white"
                  : "gb-text-muted hover:text-blue-400"
              }`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              title="Grid view"
              className={`rounded-lg p-1.5 transition ${
                viewMode === "grid"
                  ? "bg-blue-600 text-white"
                  : "gb-text-muted hover:text-blue-400"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Path Breadcrumb Strip (when inside a subfolder) */}
      {breadcrumbs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 text-xs">
          <button
            type="button"
            onClick={() => navigateToDir("")}
            className="gb-card gb-text-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-mono font-semibold hover:border-blue-500/60 hover:text-blue-400"
          >
            <Home className="h-3 w-3 text-blue-400" />
            {repoData.repo}
          </button>
          {breadcrumbs.map((seg, idx) => {
            const pathTo = breadcrumbs.slice(0, idx + 1).join("/");
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <div key={pathTo} className="flex items-center gap-1">
                <ChevronRight className="gb-text-muted h-3.5 w-3.5" />
                <button
                  type="button"
                  onClick={() => navigateToDir(pathTo)}
                  className={`rounded-lg px-2.5 py-1 font-mono font-semibold transition ${
                    isLast
                      ? "bg-blue-500/15 text-blue-400"
                      : "gb-card gb-text-secondary hover:border-blue-500/60"
                  }`}
                >
                  {seg}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Main Obsidian File Manager Panel (matching 54086.jpg & 54087.jpg) */}
      <div className="gb-card overflow-hidden rounded-2xl">
        <div className="flex">
          {/* Desktop Folder Tree Sidebar */}
          {sidebarOpen && folderTree.length > 0 && (
            <aside className="gb-divider hidden w-60 shrink-0 border-r p-3 lg:block">
              <div className="gb-text-muted mb-2 flex items-center justify-between px-2 text-[10px] font-bold uppercase tracking-wider">
                <span>Directories</span>
                <span className="font-mono">{allBlobs.length}</span>
              </div>
              <button
                type="button"
                onClick={() => navigateToDir("")}
                className={`gb-row mb-1 flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs transition ${
                  currentDir === ""
                    ? "bg-blue-500/15 font-bold text-blue-400"
                    : "gb-text-secondary"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Home className="h-3.5 w-3.5" />
                  / (root)
                </span>
                <span className="gb-text-muted font-mono text-[10px]">
                  {allBlobs.length}
                </span>
              </button>
              <div className="max-h-[540px] space-y-0.5 overflow-y-auto pr-1">
                {renderTreeNodes(folderTree)}
              </div>
            </aside>
          )}

          {/* File Table / Grid Body */}
          <div className="min-w-0 flex-1">
            {visibleEntries.length === 0 ? (
              <div className="gb-text-muted flex flex-col items-center justify-center py-20 text-xs">
                <FolderOpen className="mb-2 h-8 w-8 opacity-50" />
                No matching files found.
              </div>
            ) : viewMode === "list" ? (
              <div className="gb-divider divide-y">
                {/* Clean Table Header */}
                <div className="gb-text-muted flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium sm:gap-3 sm:px-4 sm:py-3">
                  <button
                    type="button"
                    aria-label="Select all visible"
                    onClick={toggleSelectAllVisible}
                    className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition ${
                      allVisibleSelected
                        ? "border-blue-500 bg-blue-600 text-white"
                        : someVisibleSelected
                          ? "border-blue-500 bg-blue-500/20 text-blue-400"
                          : "border-slate-600/80 bg-slate-900/40 hover:border-blue-400"
                    }`}
                  >
                    {allVisibleSelected ? (
                      <Check className="h-3 w-3" />
                    ) : someVisibleSelected ? (
                      <Minus className="h-3 w-3" />
                    ) : null}
                  </button>
                  <div className="min-w-0 flex-1">Name</div>
                  <div className="w-16 shrink-0 text-right sm:w-20">Size</div>
                  <div className="w-7 shrink-0" />
                </div>

                {/* Rows (matching 54086.jpg & 54087.jpg) */}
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
                      className={`gb-row flex items-center gap-2.5 px-3 py-3 transition sm:gap-3 sm:px-4 sm:py-3.5 ${
                        isAll || isSome ? "bg-blue-500/[0.08]" : ""
                      }`}
                    >
                      {/* Checkbox */}
                      <button
                        type="button"
                        aria-label={`Select ${entry.fullPath}`}
                        onClick={() => toggleEntry(entry)}
                        className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition ${
                          isAll
                            ? "border-blue-500 bg-blue-600 text-white"
                            : isSome
                              ? "border-blue-500 bg-blue-500/20 text-blue-400"
                              : "border-slate-600/80 bg-slate-900/40 hover:border-blue-400"
                        }`}
                      >
                        {isAll ? (
                          <Check className="h-3 w-3" />
                        ) : isSome ? (
                          <Minus className="h-3 w-3" />
                        ) : null}
                      </button>

                      {/* Icon + Filename (tap folder to open, tap file for colored code viewer!) */}
                      <button
                        type="button"
                        onClick={() =>
                          entry.type === "tree"
                            ? navigateToDir(entry.fullPath)
                            : void openCodeViewer(entry)
                        }
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left sm:gap-3"
                      >
                        {entry.type === "tree" ? (
                          <SseFolderIcon
                            folderName={entry.name}
                            className="h-5 w-5 shrink-0"
                          />
                        ) : (
                          <SseFileIcon
                            filename={entry.name}
                            className="h-5 w-5 shrink-0"
                          />
                        )}
                        <span className="gb-text-primary truncate text-[13.5px] font-medium hover:text-blue-400">
                          {entry.name}
                        </span>
                      </button>

                      {/* Right-aligned clean Size */}
                      <div className="gb-text-muted w-16 shrink-0 whitespace-nowrap text-right font-mono text-[11px] sm:w-20 sm:text-xs">
                        {entry.type === "tree" ? "—" : formatBytes(entry.size)}
                      </div>

                      {/* Three-dot Action Menu button */}
                      <button
                        type="button"
                        aria-label={`Actions for ${entry.name}`}
                        onClick={(e) => openRowMenu(e, entry)}
                        className="gb-text-muted flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition hover:bg-blue-500/15 hover:text-blue-400"
                      >
                        {singleBusySha && singleBusySha === entry.sha ? (
                          <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
                        ) : (
                          <MoreHorizontal className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              /* Grid View */
              <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 md:grid-cols-4">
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
                      className={`gb-inset relative flex flex-col justify-between gap-3 rounded-2xl p-3.5 transition hover:border-blue-500/60 ${
                        isAll || isSome ? "border-blue-500 bg-blue-500/10" : ""
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            entry.type === "tree"
                              ? navigateToDir(entry.fullPath)
                              : void openCodeViewer(entry)
                          }
                          className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/10"
                        >
                          {entry.type === "tree" ? (
                            <SseFolderIcon
                              folderName={entry.name}
                              className="h-6 w-6"
                            />
                          ) : (
                            <SseFileIcon
                              filename={entry.name}
                              className="h-6 w-6"
                            />
                          )}
                        </button>

                        <button
                          type="button"
                          aria-label={`Select ${entry.fullPath}`}
                          onClick={() => toggleEntry(entry)}
                          className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition ${
                            isAll
                              ? "border-blue-500 bg-blue-600 text-white"
                              : isSome
                                ? "border-blue-500 bg-blue-500/20 text-blue-400"
                                : "border-slate-600/80"
                          }`}
                        >
                          {isAll ? (
                            <Check className="h-3 w-3" />
                          ) : isSome ? (
                            <Minus className="h-3 w-3" />
                          ) : null}
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          entry.type === "tree"
                            ? navigateToDir(entry.fullPath)
                            : void openCodeViewer(entry)
                        }
                        className="text-left"
                      >
                        <div className="gb-text-primary truncate font-mono text-xs font-semibold hover:text-blue-400">
                          {entry.name}
                        </div>
                        <div className="gb-text-muted mt-0.5 text-[10px]">
                          {entry.type === "tree"
                            ? `${entry.descendantFiles.length} files`
                            : formatBytes(entry.size)}
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Subtle Hint Footer */}
      <div className="gb-text-muted flex flex-wrap items-center justify-between gap-2 px-1 text-[11px]">
        <span>
          Tap any file to preview Markdown, SVGs, HTML/JS, media, or Shiki code
          · Tick checkboxes to pack a custom <code>.zip</code>.
        </span>
        <span className="font-mono">
          {visibleEntries.length} item{visibleEntries.length === 1 ? "" : "s"}
        </span>
      </div>

      {/* Auto-Rendered Folder README.md Card (GitHub-style with Shiki highlighting) */}
      {readmeState && dirReadmeEntry && (
        <section className="gb-card overflow-hidden rounded-2xl">
          <div className="gb-divider flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-blue-400" />
              <code className="gb-text-primary font-mono text-xs font-extrabold">
                {readmeState.path}
              </code>
            </div>
            <button
              type="button"
              onClick={() => void openCodeViewer(dirReadmeEntry)}
              className="gb-inset gb-text-secondary inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1 text-[11px] font-bold hover:border-blue-500 hover:text-blue-400"
            >
              Open Full / Edit
            </button>
          </div>
          <div className="p-5 sm:p-7">
            {readmeState.loading ? (
              <div className="gb-text-muted flex items-center justify-center gap-2 py-8 text-xs">
                <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
                Rendering {readmeState.path}...
              </div>
            ) : (
              <MarkdownReader
                content={readmeState.content}
                filePath={readmeState.path}
                owner={repoData.owner}
                repo={repoData.repo}
                branch={repoData.branch}
                blobByPath={blobByPath}
                onNavigatePath={handleNavigateRepoPath}
              />
            )}
          </div>
        </section>
      )}

      {/* Floating Bottom Selection Action Bar */}
      {selectedItems.length > 0 && (
        <div className="sticky bottom-4 z-30">
          <div className="gb-card space-y-2.5 rounded-2xl border-blue-500/50 p-3.5 shadow-[0_18px_50px_rgba(0,0,0,0.75)] sm:px-5">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="rounded-full bg-blue-600 px-2.5 py-0.5 font-extrabold text-white">
                  {selectedItems.length} selected
                </span>
                <span className="gb-text-muted font-mono">
                  {formatBytes(selectedTotalBytes)}
                </span>
                <label className="gb-text-secondary flex items-center gap-1.5 text-[11px]">
                  <input
                    type="checkbox"
                    checked={stripCommonPrefix}
                    onChange={(e) => setStripCommonPrefix(e.target.checked)}
                    className="h-3.5 w-3.5 accent-blue-500"
                  />
                  Trim parent folders
                </label>
                <button
                  type="button"
                  onClick={() => setSelectedPaths(new Set())}
                  className="gb-text-muted text-[11px] font-bold hover:text-rose-400"
                >
                  Clear
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {canWrite && onDeletePathsRequest && (
                  <button
                    type="button"
                    disabled={zipping}
                    onClick={() =>
                      onDeletePathsRequest(selectedItems.map((i) => i.path))
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-bold text-rose-400 hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Selected
                  </button>
                )}

                <button
                  type="button"
                  disabled={zipping}
                  onClick={() => void downloadItemsAsZip(selectedItems)}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-xs font-extrabold text-white shadow-md shadow-blue-600/25 hover:bg-blue-500 disabled:opacity-50 sm:flex-initial"
                >
                  {zipping ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Archive className="h-4 w-4" />
                  )}
                  {zipProgress
                    ? `Packing ${zipProgress.done}/${zipProgress.total}...`
                    : "Download ZIP"}
                </button>
              </div>
            </div>

            {zipProgress && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/80">
                <div
                  className="h-full rounded-full bg-blue-500 transition-all"
                  style={{
                    width: `${Math.round(
                      (zipProgress.done / Math.max(1, zipProgress.total)) * 100
                    )}%`,
                  }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* Portal Three-Dot Row Context Menu */}
      {rowMenu &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={rowMenuRef}
            style={{
              position: "fixed",
              top: rowMenu.top,
              left: rowMenu.left,
              width: 196,
            }}
            className="gb-card z-[95] rounded-2xl border-slate-700/80 p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.8)]"
          >
            {rowMenu.entry.type === "blob" ? (
              <>
                <button
                  type="button"
                  onClick={() => void openCodeViewer(rowMenu.entry)}
                  className="gb-row gb-text-primary flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold"
                >
                  <Eye className="h-3.5 w-3.5 text-blue-400" />
                  View Code
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = rowMenu.entry;
                    setRowMenu(null);
                    void downloadSingleFile(target.sha, target.fullPath);
                  }}
                  className="gb-row gb-text-primary flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-400" />
                  Download File
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => navigateToDir(rowMenu.entry.fullPath)}
                  className="gb-row gb-text-primary flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-blue-400" />
                  Open Folder
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = rowMenu.entry;
                    setRowMenu(null);
                    void downloadItemsAsZip(target.descendantFiles, target.name);
                  }}
                  className="gb-row gb-text-primary flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold"
                >
                  <Archive className="h-3.5 w-3.5 text-emerald-400" />
                  Download Folder ZIP
                </button>
              </>
            )}

            <button
              type="button"
              onClick={async () => {
                const path = rowMenu.entry.fullPath;
                setRowMenu(null);
                await navigator.clipboard.writeText(path).catch(() => {});
                setNotice(`Copied path: ${path}`);
              }}
              className="gb-row gb-text-secondary flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Path
            </button>

            {canWrite && onDeletePathsRequest && (
              <button
                type="button"
                onClick={() => {
                  const paths = rowMenu.entry.descendantFiles.map((f) => f.path);
                  setRowMenu(null);
                  onDeletePathsRequest(paths);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-rose-400 hover:bg-rose-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete {rowMenu.entry.type === "tree" ? "Folder" : "File"}
              </button>
            )}
          </div>,
          document.body
        )}

      {/* Mobile Folder Tree Slide-Over Drawer */}
      {mobileTreeOpen && (
        <div
          className="fixed inset-0 z-[90] flex bg-black/75 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileTreeOpen(false)}
        >
          <div
            className="gb-card flex h-full w-72 max-w-[85vw] flex-col p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="gb-divider mb-3 flex items-center justify-between border-b pb-3">
              <span className="gb-text-primary flex items-center gap-2 text-xs font-black">
                <FolderTree className="h-4 w-4 text-blue-400" />
                Folders ({allBlobs.length} files)
              </span>
              <button
                type="button"
                onClick={() => setMobileTreeOpen(false)}
                className="gb-text-muted rounded-lg p-1"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-0.5 overflow-y-auto">
              <button
                type="button"
                onClick={() => navigateToDir("")}
                className={`gb-row mb-1 flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs ${
                  currentDir === ""
                    ? "bg-blue-500/15 font-bold text-blue-400"
                    : "gb-text-secondary"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Home className="h-3.5 w-3.5" />
                  / (root)
                </span>
              </button>
              {renderTreeNodes(folderTree)}
            </div>
          </div>
        </div>
      )}
      <NewFileModal
        open={newFileOpen}
        owner={repoData.owner}
        repo={repoData.repo}
        branch={repoData.branch}
        currentDir={currentDir}
        emptyRepo={false}
        onClose={() => setNewFileOpen(false)}
        onCreated={(createdPath) => {
          setNotice(`Created ${createdPath} on ${repoData.branch}`);
          onRepoMutated?.();
        }}
      />
    </div>
  );
}
