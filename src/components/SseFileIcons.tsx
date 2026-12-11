"use client";

import { useMemo, useState } from "react";
import {
  File,
  FileCode2,
  FileJson,
  FileText,
  Folder,
  FolderOpen,
  Image as ImageIcon,
} from "lucide-react";
import { useThemeMode } from "@/components/ThemeProvider";
import {
  buildSseIconProxyUrl,
  resolveFileIconCandidates,
  resolveFolderIconCandidates,
} from "@/lib/sse-icon-map";

// Remember failed URLs in-memory so scrolling/re-rendering never re-triggers broken requests
const failedIconUrls = new Set<string>();

function LucideFileFallback({
  filename,
  className,
}: {
  filename: string;
  className: string;
}) {
  const lower = filename.toLowerCase();
  const ext = lower.includes(".") ? lower.split(".").pop() || "" : "";
  if (["png", "jpg", "jpeg", "gif", "svg", "webp", "ico"].includes(ext)) {
    return <ImageIcon className={`${className} shrink-0 text-purple-400`} />;
  }
  if (["json", "jsonc"].includes(ext)) {
    return <FileJson className={`${className} shrink-0 text-amber-400`} />;
  }
  if (
    ["md", "mdx", "txt", "license", "env"].includes(ext) ||
    lower.startsWith(".env")
  ) {
    return <FileText className={`${className} shrink-0 text-slate-400`} />;
  }
  if (
    [
      "ts",
      "tsx",
      "js",
      "jsx",
      "mjs",
      "py",
      "go",
      "rs",
      "java",
      "kt",
      "c",
      "cpp",
      "css",
      "html",
      "yml",
      "yaml",
      "sh",
    ].includes(ext)
  ) {
    return <FileCode2 className={`${className} shrink-0 text-slate-400`} />;
  }
  return <File className={`${className} shrink-0 text-slate-500`} />;
}

export function SseFileIcon({
  filename,
  className = "h-[18px] w-[18px]",
}: {
  filename: string;
  className?: string;
}) {
  const { mode } = useThemeMode();

  const iconUrl = useMemo(() => {
    const candidates = resolveFileIconCandidates(filename, mode);
    return buildSseIconProxyUrl(candidates);
  }, [filename, mode]);

  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const isBroken = failedUrl === iconUrl || failedIconUrls.has(iconUrl);

  if (isBroken) {
    return <LucideFileFallback filename={filename} className={className} />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={iconUrl}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => {
        failedIconUrls.add(iconUrl);
        setFailedUrl(iconUrl);
      }}
      className={`${className} shrink-0 object-contain select-none`}
    />
  );
}

export function SseFolderIcon({
  folderName,
  open = false,
  className = "h-[18px] w-[18px]",
}: {
  folderName: string;
  open?: boolean;
  className?: string;
}) {
  const { mode } = useThemeMode();

  const iconUrl = useMemo(() => {
    const candidates = resolveFolderIconCandidates(folderName, open, mode);
    return buildSseIconProxyUrl(candidates);
  }, [folderName, open, mode]);

  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const isBroken = failedUrl === iconUrl || failedIconUrls.has(iconUrl);

  if (isBroken) {
    return open ? (
      <FolderOpen className={`${className} shrink-0 text-blue-400`} />
    ) : (
      <Folder className={`${className} shrink-0 text-blue-400`} />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={iconUrl}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => {
        failedIconUrls.add(iconUrl);
        setFailedUrl(iconUrl);
      }}
      className={`${className} shrink-0 object-contain select-none`}
    />
  );
}
