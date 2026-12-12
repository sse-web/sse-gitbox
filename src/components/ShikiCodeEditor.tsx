"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Indent,
  Maximize2,
  Minimize2,
  Redo2,
  Replace,
  RotateCcw,
  Search,
  Sparkles,
  Undo2,
  WrapText,
  X,
} from "lucide-react";
import { useThemeMode } from "@/components/ThemeProvider";
import {
  detectLanguageFromPath,
  escapeEditorHtml,
  highlightCodeForEditor,
} from "@/lib/syntax-highlight";

export function ShikiCodeEditor({
  value,
  filePath,
  originalValue,
  disabled = false,
  minHeight = 360,
  placeholder = "Write or edit code here...",
  onChange,
}: {
  value: string;
  filePath: string;
  originalValue?: string;
  disabled?: boolean;
  minHeight?: number;
  placeholder?: string;
  onChange: (next: string) => void;
}) {
  const { mode } = useThemeMode();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const [wordWrap, setWordWrap] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [cursorInfo, setCursorInfo] = useState({ line: 1, col: 1 });
  const [formatNotice, setFormatNotice] = useState<{
    ok: boolean;
    msg: string;
  } | null>(null);

  // Undo / Redo history (super useful on Android mobile where there's no Ctrl+Z)
  const historyRef = useRef<{ stack: string[]; idx: number }>({
    stack: [value],
    idx: 0,
  });
  const [historyMeta, setHistoryMeta] = useState({
    canUndo: false,
    canRedo: false,
  });

  // Find & Replace bar
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [replaceQuery, setReplaceQuery] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState(0);

  // Shiki live highlighting state
  const [shikiState, setShikiState] = useState<{
    key: string;
    html: string;
    languageLabel: string;
  } | null>(null);

  const detected = useMemo(
    () => detectLanguageFromPath(filePath || "file.txt"),
    [filePath]
  );

  const isJsonFile = useMemo(() => {
    const lower = (filePath || "").toLowerCase();
    return lower.endsWith(".json");
  }, [filePath]);

  const fallbackHtml = useMemo(() => escapeEditorHtml(value), [value]);
  const currentKey = `${filePath}:${value.length}:${value.slice(0, 32)}:${value.slice(-32)}`;

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void highlightCodeForEditor(value, filePath || "file.txt").then((res) => {
        if (cancelled) return;
        setShikiState({
          key: currentKey,
          html: res.html,
          languageLabel: res.languageLabel,
        });
      });
    }, 45);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [value, filePath, currentKey]);

  // Keep history synced when external value resets (e.g. switching files)
  useEffect(() => {
    const h = historyRef.current;
    if (h.stack[h.idx] !== value) {
      h.stack = [value];
      h.idx = 0;
      setHistoryMeta({ canUndo: false, canRedo: false });
    }
  }, [filePath, value]);

  const commitChange = useCallback(
    (nextVal: string) => {
      const h = historyRef.current;
      if (h.stack[h.idx] !== nextVal) {
        const sliced = h.stack.slice(0, h.idx + 1);
        sliced.push(nextVal);
        if (sliced.length > 80) sliced.shift();
        h.stack = sliced;
        h.idx = sliced.length - 1;
        setHistoryMeta({
          canUndo: h.idx > 0,
          canRedo: false,
        });
      }
      onChange(nextVal);
    },
    [onChange]
  );

  function handleUndo() {
    const h = historyRef.current;
    if (h.idx <= 0) return;
    h.idx -= 1;
    setHistoryMeta({
      canUndo: h.idx > 0,
      canRedo: h.idx < h.stack.length - 1,
    });
    onChange(h.stack[h.idx]);
  }

  function handleRedo() {
    const h = historyRef.current;
    if (h.idx >= h.stack.length - 1) return;
    h.idx += 1;
    setHistoryMeta({
      canUndo: h.idx > 0,
      canRedo: h.idx < h.stack.length - 1,
    });
    onChange(h.stack[h.idx]);
  }

  const syncScroll = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  }, []);

  const updateCursor = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    const pos = ta.selectionStart || 0;
    const before = ta.value.slice(0, pos);
    const lines = before.split("\n");
    setCursorInfo({
      line: lines.length,
      col: (lines[lines.length - 1]?.length ?? 0) + 1,
    });
  }, []);

  const lineCount = useMemo(() => {
    if (!value) return 1;
    return value.replace(/\r\n/g, "\n").split("\n").length;
  }, [value]);

  // Match indices for Find & Replace
  const matches = useMemo(() => {
    if (!findOpen || !findQuery) return [] as Array<{ start: number; end: number }>;
    const hay = matchCase ? value : value.toLowerCase();
    const needle = matchCase ? findQuery : findQuery.toLowerCase();
    if (!needle) return [];
    const out: Array<{ start: number; end: number }> = [];
    let pos = 0;
    while (pos <= hay.length && out.length < 500) {
      const idx = hay.indexOf(needle, pos);
      if (idx === -1) break;
      out.push({ start: idx, end: idx + needle.length });
      pos = idx + Math.max(1, needle.length);
    }
    return out;
  }, [findOpen, findQuery, matchCase, value]);

  function jumpToMatch(index: number) {
    const ta = textareaRef.current;
    if (!ta || matches.length === 0) return;
    const wrapped = ((index % matches.length) + matches.length) % matches.length;
    setActiveMatchIdx(wrapped);
    const hit = matches[wrapped];
    ta.focus();
    ta.setSelectionRange(hit.start, hit.end);

    // Scroll textarea smoothly to match line
    const lineIdx = value.slice(0, hit.start).split("\n").length - 1;
    const targetTop = Math.max(0, lineIdx * 21 - ta.clientHeight / 3);
    ta.scrollTop = targetTop;
    syncScroll();
    updateCursor();
  }

  function handleReplaceCurrent() {
    if (matches.length === 0) return;
    const idx = Math.min(activeMatchIdx, matches.length - 1);
    const hit = matches[idx];
    const next =
      value.slice(0, hit.start) + replaceQuery + value.slice(hit.end);
    commitChange(next);
    window.requestAnimationFrame(() => {
      const ta = textareaRef.current;
      if (ta) {
        const caret = hit.start + replaceQuery.length;
        ta.focus();
        ta.setSelectionRange(caret, caret);
        updateCursor();
      }
    });
  }

  function handleReplaceAll() {
    if (!findQuery || matches.length === 0) return;
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(escaped, matchCase ? "g" : "gi");
    commitChange(value.replace(re, () => replaceQuery));
  }

  function insertIndent(outdent = false) {
    const ta = textareaRef.current;
    if (!ta || disabled) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;

    if (!outdent && start === end) {
      const next = `${value.slice(0, start)}  ${value.slice(end)}`;
      commitChange(next);
      window.requestAnimationFrame(() => {
        ta.focus();
        ta.setSelectionRange(start + 2, start + 2);
        updateCursor();
      });
      return;
    }

    // Multi-line indent / outdent
    const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    const lineEndIdx = value.indexOf("\n", end);
    const blockEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
    const block = value.slice(lineStart, blockEnd);
    const blockLines = block.split("\n");

    let deltaFirst = 0;
    let totalDelta = 0;
    const updatedLines = blockLines.map((ln, idx) => {
      if (outdent) {
        if (ln.startsWith("  ")) {
          if (idx === 0) deltaFirst = -2;
          totalDelta -= 2;
          return ln.slice(2);
        }
        if (ln.startsWith("\t") || ln.startsWith(" ")) {
          if (idx === 0) deltaFirst = -1;
          totalDelta -= 1;
          return ln.slice(1);
        }
        return ln;
      }
      if (idx === 0) deltaFirst = 2;
      totalDelta += 2;
      return `  ${ln}`;
    });

    const next =
      value.slice(0, lineStart) +
      updatedLines.join("\n") +
      value.slice(blockEnd);
    commitChange(next);

    window.requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(
        Math.max(lineStart, start + deltaFirst),
        Math.max(lineStart, end + totalDelta)
      );
      updateCursor();
    });
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      setFindOpen(true);
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) handleRedo();
      else handleUndo();
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      insertIndent(e.shiftKey);
      return;
    }
    if (e.key === "Enter") {
      const ta = textareaRef.current;
      if (!ta) return;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
      const currentLine = value.slice(lineStart, start);
      const indentMatch = currentLine.match(/^[ \t]*/);
      let indent = indentMatch ? indentMatch[0] : "";
      const trimmedEnd = currentLine.trimEnd();
      if (
        trimmedEnd.endsWith("{") ||
        trimmedEnd.endsWith("[") ||
        trimmedEnd.endsWith("(") ||
        trimmedEnd.endsWith(":")
      ) {
        indent += "  ";
      }
      if (indent.length > 0) {
        e.preventDefault();
        const insert = `\n${indent}`;
        const next = value.slice(0, start) + insert + value.slice(end);
        commitChange(next);
        window.requestAnimationFrame(() => {
          const pos = start + insert.length;
          ta.setSelectionRange(pos, pos);
          syncScroll();
          updateCursor();
        });
      }
    }
  }

  function handleFormatJson() {
    try {
      const parsed = JSON.parse(value);
      const pretty = `${JSON.stringify(parsed, null, 2)}\n`;
      commitChange(pretty);
      setFormatNotice({ ok: true, msg: "JSON formatted cleanly" });
    } catch (err) {
      setFormatNotice({
        ok: false,
        msg: err instanceof Error ? err.message : "Invalid JSON syntax",
      });
    }
    window.setTimeout(() => setFormatNotice(null), 3500);
  }

  const displayedHtml =
    shikiState && shikiState.key === currentKey ? shikiState.html : fallbackHtml;
  const languageLabel =
    shikiState && shikiState.key === currentKey
      ? shikiState.languageLabel
      : detected.label;
  const activeThemeName = mode === "light" ? "One Light" : "Night Owl";
  const hasOriginalChanged =
    originalValue !== undefined && value !== originalValue;

  return (
    <div
      className={`gb-card flex flex-col overflow-hidden rounded-2xl ${
        expanded
          ? "fixed inset-2 z-[110] shadow-2xl sm:inset-5"
          : "relative"
      }`}
    >
      {/* Compact Editor Toolbar */}
      <div className="gb-divider flex flex-wrap items-center justify-between gap-1.5 border-b bg-[var(--gb-bg-subtle)] px-3 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={disabled || !historyMeta.canUndo}
            onClick={handleUndo}
            title="Undo (Ctrl+Z)"
            className="gb-inset gb-text-secondary inline-flex h-7 w-7 items-center justify-center rounded-lg transition hover:border-blue-500/60 hover:text-blue-400 disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={disabled || !historyMeta.canRedo}
            onClick={handleRedo}
            title="Redo (Ctrl+Shift+Z)"
            className="gb-inset gb-text-secondary inline-flex h-7 w-7 items-center justify-center rounded-lg transition hover:border-blue-500/60 hover:text-blue-400 disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => insertIndent(false)}
            title="Indent 2 spaces (Tab)"
            className="gb-inset gb-text-secondary inline-flex h-7 items-center gap-1 rounded-lg px-2 font-bold transition hover:border-blue-500/60 hover:text-blue-400"
          >
            <Indent className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Tab</span>
          </button>

          <button
            type="button"
            onClick={() => setFindOpen((v) => !v)}
            title="Find & Replace (Ctrl+F)"
            className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 font-bold transition ${
              findOpen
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
            title="Toggle word wrap"
            className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 font-bold transition ${
              wordWrap
                ? "border-blue-500 bg-blue-500/15 text-blue-400"
                : "gb-inset gb-text-secondary hover:border-blue-500/60"
            }`}
          >
            <WrapText className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Wrap</span>
          </button>

          {isJsonFile && (
            <button
              type="button"
              disabled={disabled}
              onClick={handleFormatJson}
              title="Pretty-print JSON"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-2 font-bold text-emerald-400 transition hover:bg-emerald-600 hover:text-white"
            >
              <Sparkles className="h-3 w-3" />
              <span>Format JSON</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {hasOriginalChanged && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => commitChange(originalValue!)}
              title="Reset changes back to original file"
              className="inline-flex h-7 items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2 font-bold text-amber-400 hover:bg-amber-500/20"
            >
              <RotateCcw className="h-3 w-3" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? "Exit fullscreen editor" : "Expand editor"}
            className="gb-inset gb-text-secondary inline-flex h-7 w-7 items-center justify-center rounded-lg transition hover:border-blue-500/60 hover:text-blue-400"
          >
            {expanded ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Format Status Toast */}
      {formatNotice && (
        <div
          className={`border-b px-3 py-1.5 text-[11px] font-bold ${
            formatNotice.ok
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
              : "border-rose-500/30 bg-rose-500/10 text-rose-400"
          }`}
        >
          {formatNotice.msg}
        </div>
      )}

      {/* Find & Replace Drawer */}
      {findOpen && (
        <div className="gb-divider flex flex-wrap items-center gap-2 border-b bg-[var(--gb-surface)] px-3 py-2 text-xs">
          <div className="flex min-w-[160px] flex-1 items-center gap-1.5">
            <input
              value={findQuery}
              onChange={(e) => {
                setFindQuery(e.target.value);
                setActiveMatchIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  jumpToMatch(e.shiftKey ? activeMatchIdx - 1 : activeMatchIdx + 1);
                }
              }}
              placeholder="Find in file..."
              className="gb-input w-full rounded-lg px-2.5 py-1 font-mono text-xs"
            />
            <span className="gb-text-muted shrink-0 font-mono text-[10px]">
              {matches.length > 0
                ? `${Math.min(activeMatchIdx + 1, matches.length)}/${matches.length}`
                : "0/0"}
            </span>
            <button
              type="button"
              disabled={matches.length === 0}
              onClick={() => jumpToMatch(activeMatchIdx - 1)}
              className="gb-inset gb-text-secondary rounded-lg p-1 hover:text-blue-400 disabled:opacity-35"
              title="Previous match"
            >
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={matches.length === 0}
              onClick={() => jumpToMatch(activeMatchIdx + 1)}
              className="gb-inset gb-text-secondary rounded-lg p-1 hover:text-blue-400 disabled:opacity-35"
              title="Next match"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex min-w-[160px] flex-1 items-center gap-1.5">
            <input
              value={replaceQuery}
              onChange={(e) => setReplaceQuery(e.target.value)}
              placeholder="Replace with..."
              className="gb-input w-full rounded-lg px-2.5 py-1 font-mono text-xs"
            />
            <button
              type="button"
              disabled={disabled || matches.length === 0}
              onClick={handleReplaceCurrent}
              className="gb-inset gb-text-secondary inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold hover:border-blue-500 hover:text-blue-400 disabled:opacity-35"
              title="Replace current match"
            >
              <Replace className="h-3 w-3" />
              <span>1</span>
            </button>
            <button
              type="button"
              disabled={disabled || matches.length === 0}
              onClick={handleReplaceAll}
              className="gb-inset gb-text-secondary shrink-0 rounded-lg px-2 py-1 text-[11px] font-bold hover:border-blue-500 hover:text-blue-400 disabled:opacity-35"
            >
              All
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMatchCase((v) => !v)}
              title="Match case"
              className={`rounded-lg border px-2 py-1 font-mono text-[10px] font-bold ${
                matchCase
                  ? "border-blue-500 bg-blue-500/20 text-blue-400"
                  : "gb-inset gb-text-muted"
              }`}
            >
              Aa
            </button>
            <button
              type="button"
              onClick={() => setFindOpen(false)}
              className="gb-text-muted rounded-lg p-1 hover:text-rose-400"
              aria-label="Close find bar"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Synchronized Gutter + Shiki Highlighted Layer + Transparent Textarea */}
      <div
        className="gb-code-view gb-editor-surface relative flex flex-1 overflow-hidden"
        style={{
          height: expanded ? "100%" : `${minHeight}px`,
        }}
      >
        {/* Line Numbers Gutter */}
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="gb-code-gutter gb-editor-gutter w-11 shrink-0 select-none overflow-hidden px-2 text-right sm:w-12"
        >
          {Array.from({ length: lineCount }).map((_, idx) => {
            const num = idx + 1;
            const isCurrent = num === cursorInfo.line;
            return (
              <div
                key={num}
                className={isCurrent ? "font-bold text-blue-400" : ""}
              >
                {num}
              </div>
            );
          })}
        </div>

        {/* Overlapping Shiki Backdrop + Textarea */}
        <div className="relative min-w-0 flex-1 overflow-hidden">
          <pre
            ref={preRef}
            aria-hidden="true"
            className={`shiki gb-editor-layer pointer-events-none absolute inset-0 overflow-hidden ${
              wordWrap
                ? "whitespace-pre-wrap break-words"
                : "whitespace-pre"
            }`}
          >
            <code
              className="block"
              dangerouslySetInnerHTML={{ __html: displayedHtml }}
            />
          </pre>

          <textarea
            ref={textareaRef}
            value={value}
            disabled={disabled}
            placeholder={placeholder}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            autoComplete="off"
            wrap={wordWrap ? "soft" : "off"}
            onChange={(e) => {
              commitChange(e.target.value);
              updateCursor();
            }}
            onScroll={syncScroll}
            onClick={updateCursor}
            onKeyUp={updateCursor}
            onKeyDown={handleKeyDown}
            className={`gb-editor-layer gb-editor-textarea absolute inset-0 h-full w-full overflow-auto ${
              wordWrap
                ? "whitespace-pre-wrap break-words"
                : "whitespace-pre"
            }`}
          />
        </div>
      </div>

      {/* Bottom VS Code-Style Status Bar */}
      <div className="gb-divider flex flex-wrap items-center justify-between gap-2 border-t bg-[var(--gb-bg-subtle)] px-3 py-1.5 font-mono text-[10px] text-[var(--gb-text-muted)]">
        <div className="flex items-center gap-2.5">
          <span>
            Ln <strong className="gb-text-secondary">{cursorInfo.line}</strong>,
            Col <strong className="gb-text-secondary">{cursorInfo.col}</strong>
          </span>
          <span>·</span>
          <span>{lineCount} lines</span>
          <span className="hidden sm:inline">·</span>
          <span className="hidden sm:inline">{value.length} chars</span>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-bold text-blue-400">{languageLabel}</span>
          <span>·</span>
          <span>Shiki {activeThemeName}</span>
        </div>
      </div>
    </div>
  );
}
