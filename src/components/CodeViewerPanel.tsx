"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  WrapText,
} from "lucide-react";
import { SseFileIcon } from "@/components/SseFileIcons";
import { useThemeMode } from "@/components/ThemeProvider";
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

export interface ViewingFileState {
  path: string;
  sha: string;
  size: number;
  loading: boolean;
  content: string;
  binary: boolean;
  imageUrl: string | null;
  error: string | null;
}

export function CodeViewerPanel({
  file,
  owner,
  repo,
  branch,
  downloading,
  onBack,
  onDownload,
}: {
  file: ViewingFileState;
  owner: string;
  repo: string;
  branch: string;
  downloading: boolean;
  onBack: () => void;
  onDownload: () => void;
}) {
  const { mode } = useThemeMode();
  const [wordWrap, setWordWrap] = useState(false);
  const [copied, setCopied] = useState(false);

  const canHighlight =
    !file.loading && !file.binary && !file.imageUrl && !file.error;

  const fallbackLines = useMemo(() => {
    if (!canHighlight) return [] as string[];
    return escapePlainCodeLines(file.content);
  }, [canHighlight, file.content]);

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

  const fileKey = `${file.sha}:${file.path}`;

  useEffect(() => {
    if (!canHighlight) {
      setShikiResult(null);
      setHighlighting(false);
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
    if (!file.content) return;
    try {
      await navigator.clipboard.writeText(file.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* ignore clipboard error */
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
    <div className="gb-card overflow-hidden rounded-2xl shadow-2xl">
      {/* Top Editor Header Bar (2 clean rows on mobile, single row on desktop) */}
      <div className="gb-divider flex flex-col gap-2.5 border-b px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-4">
        {/* Row 1: Back + File Icon + Full Path */}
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
            </div>

            {/* Desktop inline metadata */}
            <div className="gb-text-muted mt-0.5 hidden items-center gap-1.5 whitespace-nowrap font-mono text-[10px] sm:flex">
              <span>{formatBytes(file.size)}</span>
              {lineCount > 0 && (
                <>
                  <span>·</span>
                  <span>{lineCount} lines</span>
                  <span>·</span>
                  <span>{highlighting ? "Highlighting..." : activeThemeName}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Row 2 on mobile (Metadata left + Actions right) / Right Controls on desktop */}
        <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
          <div className="gb-text-muted flex min-w-0 items-center gap-1.5 whitespace-nowrap font-mono text-[10px] sm:hidden">
            <span>{formatBytes(file.size)}</span>
            {lineCount > 0 && (
              <>
                <span>·</span>
                <span>{lineCount} {lineCount === 1 ? "line" : "lines"}</span>
              </>
            )}
            {highlighting && (
              <>
                <span>·</span>
                <span>...</span>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {canHighlight && (
              <>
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

                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  title="Copy code"
                  className="gb-inset gb-text-secondary inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition hover:border-blue-500/60"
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
              </>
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

            <button
              type="button"
              disabled={downloading}
              onClick={onDownload}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-blue-600 px-3 text-xs font-bold text-white shadow-sm transition hover:bg-blue-500 disabled:opacity-50 sm:px-3.5"
            >
              {downloading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>Download</span>
            </button>
          </div>
        </div>
      </div>

      {/* Code / Image Content Body — Hugs short files cleanly, scrolls long files */}
      <div className="gb-code-view max-h-[75vh] overflow-auto">
        {file.loading ? (
          <div className="gb-text-muted flex items-center justify-center gap-2 py-12 text-xs">
            <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
            Loading file...
          </div>
        ) : file.error ? (
          <div className="py-10 text-center text-xs text-rose-400">
            {file.error}
          </div>
        ) : file.imageUrl ? (
          <div className="flex flex-col items-center justify-center gap-4 p-6">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={file.imageUrl}
              alt={file.path}
              className="max-h-[60vh] max-w-full rounded-xl border border-slate-800 object-contain"
            />
          </div>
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
                return (
                  <tr key={idx} className="gb-code-row">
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
    </div>
  );
}
