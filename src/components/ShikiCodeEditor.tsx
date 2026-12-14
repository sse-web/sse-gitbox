"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Indent,
  Lightbulb,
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
import { JsonSchemaPopover } from "@/components/JsonSchemaPopover";
import { useThemeMode } from "@/components/ThemeProvider";
import {
  PREDEFINED_JSON_SCHEMAS,
  extractInlineSchemaUrl,
  injectSchemaUrlIntoJson,
  loadLocalCustomSchemas,
  matchPresetForPath,
  saveLocalCustomSchemas,
  type JsonSchemaNode,
  type JsonSchemaPreset,
} from "@/lib/json-schema-catalog";
import {
  getJsonCompletions,
  validateJsonWithSchema,
  type JsonCompletionItem,
  type JsonDiagnostic,
} from "@/lib/json-schema-engine";
import {
  detectLanguageFromPath,
  escapeEditorHtml,
  highlightCodeForEditor,
} from "@/lib/syntax-highlight";

// Shared client-side memory cache for fetched remote JSON Schemas
const remoteSchemaCache = new Map<string, JsonSchemaNode>();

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
  const [cursorInfo, setCursorInfo] = useState({ line: 1, col: 1, offset: 0 });
  const [formatNotice, setFormatNotice] = useState<{
    ok: boolean;
    msg: string;
  } | null>(null);

  // Undo / Redo history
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
    const base = lower.split("/").pop() || "";
    return (
      lower.endsWith(".json") ||
      lower.endsWith(".jsonc") ||
      lower.endsWith(".webmanifest") ||
      base === ".prettierrc" ||
      base === ".eslintrc"
    );
  }, [filePath]);

  // ==================== JSON SCHEMA INTELLISENSE STATE ====================
  const [customPresets, setCustomPresets] = useState<JsonSchemaPreset[]>([]);
  const [manualPresetSlug, setManualPresetSlug] = useState<string | null | "off">(
    null
  );
  const [loadedRemoteSchema, setLoadedRemoteSchema] = useState<{
    url: string;
    schema: JsonSchemaNode;
  } | null>(null);
  const [loadingRemoteSchema, setLoadingRemoteSchema] = useState(false);

  // Autocomplete Popup State
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestItems, setSuggestItems] = useState<JsonCompletionItem[]>([]);
  const [suggestIdx, setSuggestIdx] = useState(0);
  const [problemsOpen, setProblemsOpen] = useState(false);

  const allPresets = useMemo<JsonSchemaPreset[]>(() => {
    const bySlug = new Map<string, JsonSchemaPreset>();
    for (const p of PREDEFINED_JSON_SCHEMAS) bySlug.set(p.slug, p);
    for (const c of customPresets) bySlug.set(c.slug, c);
    return Array.from(bySlug.values());
  }, [customPresets]);

  // Load saved custom schemas from localStorage + /api/schemas (once when editing a JSON file)
  useEffect(() => {
    if (!isJsonFile) return;
    const local = loadLocalCustomSchemas();
    if (local.length > 0) setCustomPresets(local);

    let cancelled = false;
    fetch("/api/schemas", { cache: "no-store", credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !Array.isArray(d?.custom)) return;
        const merged = new Map<string, JsonSchemaPreset>();
        for (const l of local) merged.set(l.slug, l);
        for (const remote of d.custom as JsonSchemaPreset[]) {
          merged.set(remote.slug, remote);
        }
        const nextList = Array.from(merged.values());
        setCustomPresets(nextList);
        saveLocalCustomSchemas(nextList);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isJsonFile]);

  // Reset manual schema override when filePath changes
  useEffect(() => {
    setManualPresetSlug(null);
    setSuggestOpen(false);
  }, [filePath]);

  const inlineSchemaUrl = useMemo(
    () => (isJsonFile ? extractInlineSchemaUrl(value) : null),
    [isJsonFile, value]
  );

  const activePreset = useMemo<JsonSchemaPreset | null>(() => {
    if (!isJsonFile || manualPresetSlug === "off") return null;
    if (manualPresetSlug) {
      return allPresets.find((p) => p.slug === manualPresetSlug) || null;
    }
    if (inlineSchemaUrl) {
      const byUrl = allPresets.find((p) => p.schemaUrl === inlineSchemaUrl);
      if (byUrl) return byUrl;
    }
    return matchPresetForPath(filePath, allPresets);
  }, [isJsonFile, manualPresetSlug, allPresets, inlineSchemaUrl, filePath]);

  const activeSchemaUrl =
    manualPresetSlug === "off"
      ? null
      : inlineSchemaUrl || activePreset?.schemaUrl || null;

  // Fetch full remote JSON Schema via /api/json-schema proxy (uses fallbackSchema immediately while loading)
  useEffect(() => {
    if (!isJsonFile || !activeSchemaUrl) {
      setLoadingRemoteSchema(false);
      return;
    }
    const cached = remoteSchemaCache.get(activeSchemaUrl);
    if (cached) {
      setLoadedRemoteSchema({ url: activeSchemaUrl, schema: cached });
      setLoadingRemoteSchema(false);
      return;
    }

    let cancelled = false;
    setLoadingRemoteSchema(true);
    fetch(`/api/json-schema?url=${encodeURIComponent(activeSchemaUrl)}`, {
      cache: "force-cache",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled || !d?.schema) return;
        const schemaObj = d.schema as JsonSchemaNode;
        remoteSchemaCache.set(activeSchemaUrl, schemaObj);
        setLoadedRemoteSchema({ url: activeSchemaUrl, schema: schemaObj });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingRemoteSchema(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isJsonFile, activeSchemaUrl]);

  const activeSchema = useMemo<JsonSchemaNode | null>(() => {
    if (!isJsonFile || manualPresetSlug === "off") return null;
    if (
      activeSchemaUrl &&
      loadedRemoteSchema &&
      loadedRemoteSchema.url === activeSchemaUrl
    ) {
      return loadedRemoteSchema.schema;
    }
    return activePreset?.fallbackSchema || null;
  }, [
    isJsonFile,
    manualPresetSlug,
    activeSchemaUrl,
    loadedRemoteSchema,
    activePreset,
  ]);

  // Debounced live JSON + Schema diagnostics
  const [diagnostics, setDiagnostics] = useState<JsonDiagnostic[]>([]);
  useEffect(() => {
    if (!isJsonFile) {
      setDiagnostics([]);
      return;
    }
    const t = window.setTimeout(() => {
      setDiagnostics(validateJsonWithSchema(value, activeSchema));
    }, 220);
    return () => window.clearTimeout(t);
  }, [isJsonFile, value, activeSchema]);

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

  function showNotice(ok: boolean, msg: string) {
    setFormatNotice({ ok, msg });
    window.setTimeout(() => setFormatNotice(null), 3200);
  }

  function handleUndo() {
    const h = historyRef.current;
    if (h.idx <= 0) return;
    h.idx -= 1;
    setHistoryMeta({ canUndo: h.idx > 0, canRedo: h.idx < h.stack.length - 1 });
    onChange(h.stack[h.idx]);
  }

  function handleRedo() {
    const h = historyRef.current;
    if (h.idx >= h.stack.length - 1) return;
    h.idx += 1;
    setHistoryMeta({ canUndo: h.idx > 0, canRedo: h.idx < h.stack.length - 1 });
    onChange(h.stack[h.idx]);
  }

  const lineCount = useMemo(
    () => Math.max(1, value.replace(/\r\n/g, "\n").split("\n").length),
    [value]
  );

  function syncScroll() {
    const ta = textareaRef.current;
    if (!ta) return;
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  }

  const updateCursor = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    const pos = ta.selectionStart || 0;
    const before = ta.value.slice(0, pos).replace(/\r\n/g, "\n");
    const lines = before.split("\n");
    setCursorInfo({
      line: lines.length,
      col: (lines[lines.length - 1] || "").length + 1,
      offset: pos,
    });
  }, []);

  function jumpToLine(targetLine: number) {
    const ta = textareaRef.current;
    if (!ta) return;
    const lines = value.replace(/\r\n/g, "\n").split("\n");
    let offset = 0;
    for (let i = 0; i < Math.min(targetLine - 1, lines.length); i++) {
      offset += lines[i].length + 1;
    }
    ta.focus();
    ta.setSelectionRange(offset, offset);
    ta.scrollTop = Math.max(0, (targetLine - 4) * 21);
    syncScroll();
    updateCursor();
  }

  // Trigger or refresh JSON Schema IntelliSense completions at current offset
  const triggerSuggestions = useCallback(
    (sourceText: string, offset: number, explicit = false) => {
      if (!isJsonFile || !activeSchema || disabled) {
        setSuggestOpen(false);
        return;
      }
      const list = getJsonCompletions(sourceText, offset, activeSchema);
      if (list.length > 0) {
        setSuggestItems(list);
        setSuggestIdx(0);
        setSuggestOpen(true);
      } else {
        setSuggestOpen(false);
        if (explicit) {
          showNotice(
            false,
            "No schema suggestions at this cursor position — place cursor inside { } or after a colon."
          );
        }
      }
    },
    [isJsonFile, activeSchema, disabled]
  );

  function applySuggestion(item: JsonCompletionItem) {
    const ta = textareaRef.current;
    const next =
      value.slice(0, item.replaceStart) +
      item.insertText +
      value.slice(item.replaceEnd);
    const nextPos = item.replaceStart + item.cursorOffset;
    commitChange(next);
    setSuggestOpen(false);

    window.requestAnimationFrame(() => {
      if (!ta) return;
      ta.focus();
      ta.setSelectionRange(nextPos, nextPos);
      syncScroll();
      updateCursor();
    });
  }

  // Find & Replace matches
  const matches = useMemo(() => {
    if (!findOpen || !findQuery) return [];
    const out: Array<{ start: number; end: number }> = [];
    const hay = matchCase ? value : value.toLowerCase();
    const needle = matchCase ? findQuery : findQuery.toLowerCase();
    let idx = 0;
    while (idx <= hay.length - needle.length) {
      const found = hay.indexOf(needle, idx);
      if (found === -1) break;
      out.push({ start: found, end: found + needle.length });
      idx = found + Math.max(1, needle.length);
      if (out.length >= 500) break;
    }
    return out;
  }, [findOpen, findQuery, matchCase, value]);

  function jumpToMatch(index: number) {
    const ta = textareaRef.current;
    if (!ta || matches.length === 0) return;
    const safeIdx = ((index % matches.length) + matches.length) % matches.length;
    setActiveMatchIdx(safeIdx);
    const m = matches[safeIdx];
    ta.focus();
    ta.setSelectionRange(m.start, m.end);
    const beforeLines = value.slice(0, m.start).split("\n").length;
    ta.scrollTop = Math.max(0, (beforeLines - 5) * 21);
    syncScroll();
    updateCursor();
  }

  function handleReplaceCurrent() {
    if (matches.length === 0 || disabled) return;
    const m = matches[Math.min(activeMatchIdx, matches.length - 1)];
    const next = value.slice(0, m.start) + replaceQuery + value.slice(m.end);
    commitChange(next);
  }

  function handleReplaceAll() {
    if (matches.length === 0 || !findQuery || disabled) return;
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(escaped, matchCase ? "g" : "gi");
    const next = value.replace(re, () => replaceQuery);
    commitChange(next);
    showNotice(true, `Replaced ${matches.length} occurrence(s)`);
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
    // Ctrl+Space opens JSON Schema IntelliSense
    if (e.ctrlKey && e.code === "Space" && isJsonFile) {
      e.preventDefault();
      const pos = textareaRef.current?.selectionStart || 0;
      triggerSuggestions(value, pos, true);
      return;
    }

    // Autocomplete popup keyboard controls
    if (suggestOpen && suggestItems.length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSuggestIdx((i) => (i + 1) % suggestItems.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSuggestIdx(
          (i) => (i - 1 + suggestItems.length) % suggestItems.length
        );
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        applySuggestion(suggestItems[Math.min(suggestIdx, suggestItems.length - 1)]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSuggestOpen(false);
        return;
      }
    }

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

  function handleEditorInput(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const nextVal = e.target.value;
    const nextPos = e.target.selectionStart || 0;
    commitChange(nextVal);
    updateCursor();

    if (isJsonFile && activeSchema && !disabled) {
      const typedChar = nextVal[nextPos - 1] || "";
      if (
        suggestOpen ||
        typedChar === '"' ||
        typedChar === ":" ||
        /[a-zA-Z_$]/.test(typedChar)
      ) {
        const list = getJsonCompletions(nextVal, nextPos, activeSchema);
        if (list.length > 0) {
          setSuggestItems(list);
          setSuggestIdx(0);
          setSuggestOpen(true);
        } else {
          setSuggestOpen(false);
        }
      } else if (typedChar === "}" || typedChar === "]" || typedChar === ",") {
        setSuggestOpen(false);
      }
    }
  }

  function handleFormatJson() {
    try {
      const parsed = JSON.parse(value);
      const pretty = `${JSON.stringify(parsed, null, 2)}\n`;
      commitChange(pretty);
      showNotice(true, "JSON formatted cleanly");
    } catch (err) {
      showNotice(
        false,
        err instanceof Error ? err.message : "Invalid JSON syntax"
      );
    }
  }

  function handleReplaceWithDefaultJson(preset: JsonSchemaPreset) {
    commitChange(preset.defaultJson);
    setSuggestOpen(false);
    showNotice(
      true,
      `Replaced with default ${preset.name} (click Undo anytime to revert)`
    );
  }

  function handleInsertSchemaKey(schemaUrl: string) {
    const updated = injectSchemaUrlIntoJson(value, schemaUrl);
    commitChange(updated);
    showNotice(true, `Inserted "$schema" for IntelliSense`);
  }

  function handleAddCustomPreset(preset: JsonSchemaPreset) {
    setCustomPresets((prev) => {
      const next = [preset, ...prev.filter((p) => p.slug !== preset.slug)];
      saveLocalCustomSchemas(next);
      return next;
    });
    showNotice(true, `Added & activated schema "${preset.name}"`);
  }

  function handleDeleteCustomPreset(slug: string) {
    setCustomPresets((prev) => {
      const next = prev.filter((p) => p.slug !== slug);
      saveLocalCustomSchemas(next);
      return next;
    });
    if (manualPresetSlug === slug) setManualPresetSlug(null);
    void fetch(`/api/schemas?slug=${encodeURIComponent(slug)}`, {
      method: "DELETE",
      credentials: "include",
    }).catch(() => {});
    showNotice(true, "Removed custom schema");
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

  const activeSuggestItem =
    suggestItems[Math.min(suggestIdx, Math.max(0, suggestItems.length - 1))] ||
    null;

  const errorCount = diagnostics.filter((d) => d.severity === "error").length;
  const warnCount = diagnostics.filter((d) => d.severity === "warning").length;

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
            className="gb-inset gb-text-secondary inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition hover:border-blue-500/60 hover:text-blue-400 disabled:opacity-35"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={disabled || !historyMeta.canRedo}
            onClick={handleRedo}
            title="Redo (Ctrl+Shift+Z)"
            className="gb-inset gb-text-secondary inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition hover:border-blue-500/60 hover:text-blue-400 disabled:opacity-35"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => insertIndent(false)}
            title="Indent 2 spaces (Tab)"
            className="gb-inset gb-text-secondary inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 font-bold transition hover:border-blue-500/60 hover:text-blue-400"
          >
            <Indent className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Tab</span>
          </button>

          <button
            type="button"
            onClick={() => setFindOpen((v) => !v)}
            title="Find & Replace (Ctrl+F)"
            className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 font-bold transition ${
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
            className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 font-bold transition ${
              wordWrap
                ? "border-blue-500 bg-blue-500/15 text-blue-400"
                : "gb-inset gb-text-secondary hover:border-blue-500/60"
            }`}
          >
            <WrapText className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Wrap</span>
          </button>

          {isJsonFile && (
            <>
              <JsonSchemaPopover
                presets={allPresets}
                activePreset={activePreset}
                inlineSchemaUrl={inlineSchemaUrl}
                loadingRemote={loadingRemoteSchema}
                filePath={filePath}
                disabled={disabled}
                onSelectPreset={(preset) => {
                  setManualPresetSlug(preset.slug);
                  showNotice(true, `Activated schema: ${preset.name}`);
                }}
                onClearSchema={() => {
                  setManualPresetSlug("off");
                  setSuggestOpen(false);
                }}
                onReplaceDefaultJson={handleReplaceWithDefaultJson}
                onInsertSchemaKey={handleInsertSchemaKey}
                onAddCustomPreset={handleAddCustomPreset}
                onDeleteCustomPreset={handleDeleteCustomPreset}
              />

              {activeSchema && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    const pos = textareaRef.current?.selectionStart || cursorInfo.offset;
                    triggerSuggestions(value, pos, true);
                  }}
                  title="Trigger JSON suggestions (Ctrl+Space)"
                  className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 font-bold transition ${
                    suggestOpen
                      ? "border-violet-500 bg-violet-500/20 text-violet-300"
                      : "border-violet-500/40 bg-violet-500/10 text-violet-300 hover:bg-violet-600 hover:text-white"
                  }`}
                >
                  <Lightbulb className="h-3 w-3" />
                  <span>Suggest</span>
                </button>
              )}

              {activePreset && (
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleReplaceWithDefaultJson(activePreset)}
                  title={`Replace editor with default ${activePreset.name}`}
                  className="gb-inset gb-text-secondary inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg px-2 font-bold transition hover:border-emerald-500/60 hover:text-emerald-400"
                >
                  <Replace className="h-3 w-3 text-emerald-400" />
                  <span className="hidden md:inline">Default JSON</span>
                </button>
              )}

              <button
                type="button"
                disabled={disabled}
                onClick={handleFormatJson}
                title="Pretty-print JSON"
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-2 font-bold text-emerald-400 transition hover:bg-emerald-600 hover:text-white"
              >
                <Sparkles className="h-3 w-3" />
                <span className="hidden sm:inline">Format</span>
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {hasOriginalChanged && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => commitChange(originalValue!)}
              title="Reset changes back to original file"
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2 font-bold text-amber-400 hover:bg-amber-500/20"
            >
              <RotateCcw className="h-3 w-3" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? "Exit fullscreen editor" : "Expand editor"}
            className="gb-inset gb-text-secondary inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg transition hover:border-blue-500/60 hover:text-blue-400"
          >
            {expanded ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Format / Schema Status Toast */}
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
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="gb-code-gutter gb-editor-gutter w-11 shrink-0 select-none overflow-hidden px-2 text-right sm:w-12"
        >
          {Array.from({ length: lineCount }).map((_, idx) => {
            const num = idx + 1;
            const isCurrent = num === cursorInfo.line;
            const lineHasErr = diagnostics.some((d) => d.line === num);
            return (
              <div
                key={num}
                className={
                  lineHasErr
                    ? "font-bold text-rose-400"
                    : isCurrent
                      ? "font-bold text-blue-400"
                      : ""
                }
              >
                {num}
              </div>
            );
          })}
        </div>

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
            onChange={handleEditorInput}
            onScroll={syncScroll}
            onClick={() => {
              updateCursor();
              setSuggestOpen(false);
            }}
            onKeyUp={updateCursor}
            onKeyDown={handleKeyDown}
            className={`gb-editor-layer gb-editor-textarea absolute inset-0 h-full w-full overflow-auto ${
              wordWrap
                ? "whitespace-pre-wrap break-words"
                : "whitespace-pre"
            }`}
          />

          {/* VS Code-Style Floating JSON Schema Autocomplete Popup */}
          {suggestOpen && suggestItems.length > 0 && (
            <div className="gb-card absolute bottom-2 left-2 right-2 z-30 overflow-hidden rounded-2xl border-blue-500/45 shadow-[0_18px_48px_rgba(0,0,0,0.85)] sm:left-auto sm:right-3 sm:w-[360px]">
              <div className="gb-divider flex items-center justify-between border-b bg-[var(--gb-bg-subtle)] px-3 py-1.5 text-[10px]">
                <span className="inline-flex items-center gap-1 font-bold text-violet-300">
                  <Lightbulb className="h-3 w-3" />
                  Suggestions ({suggestItems.length})
                </span>
                <div className="flex items-center gap-2">
                  <span className="gb-text-muted hidden font-mono sm:inline">
                    ↑↓ · Enter · Esc
                  </span>
                  <button
                    type="button"
                    onClick={() => setSuggestOpen(false)}
                    className="gb-text-muted cursor-pointer hover:text-rose-400"
                    aria-label="Close suggestions"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div className="max-h-44 overflow-y-auto p-1">
                {suggestItems.map((item, idx) => {
                  const active = idx === suggestIdx;
                  return (
                    <button
                      key={`${item.kind}-${item.label}-${idx}`}
                      type="button"
                      onMouseEnter={() => setSuggestIdx(idx)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applySuggestion(item);
                      }}
                      className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left font-mono text-xs transition ${
                        active
                          ? "bg-blue-600 text-white"
                          : "gb-text-secondary hover:bg-blue-500/15"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`rounded px-1 py-0.5 text-[9px] font-black uppercase ${
                            active
                              ? "bg-white/20 text-white"
                              : item.kind === "property"
                                ? "bg-blue-500/15 text-blue-400"
                                : item.kind === "enum"
                                  ? "bg-emerald-500/15 text-emerald-400"
                                  : "bg-violet-500/15 text-violet-300"
                          }`}
                        >
                          {item.kind === "property"
                            ? "key"
                            : item.kind === "boolean"
                              ? "bool"
                              : item.kind}
                        </span>
                        <span className="truncate font-bold">{item.label}</span>
                        {item.required && (
                          <span
                            className={`text-[9px] font-extrabold ${
                              active ? "text-amber-200" : "text-amber-400"
                            }`}
                          >
                            *
                          </span>
                        )}
                      </span>
                      <span
                        className={`shrink-0 text-[10px] ${
                          active ? "text-blue-100" : "gb-text-muted"
                        }`}
                      >
                        {item.typeLabel}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeSuggestItem?.description && (
                <div className="gb-divider border-t bg-[var(--gb-bg-subtle)] px-3 py-2 text-[11px] leading-snug text-[var(--gb-text-secondary)]">
                  {activeSuggestItem.description}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Expandable JSON Schema Problems Drawer */}
      {isJsonFile && problemsOpen && diagnostics.length > 0 && (
        <div className="gb-divider max-h-36 space-y-1 overflow-y-auto border-t bg-[var(--gb-surface)] px-3 py-2 text-[11px]">
          {diagnostics.map((d, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => jumpToLine(d.line)}
              className="gb-row flex w-full cursor-pointer items-start gap-2 rounded-lg px-2 py-1 text-left"
            >
              {d.severity === "error" ? (
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              ) : (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
              )}
              <span className="gb-text-muted shrink-0 font-mono">
                Ln {d.line}:
              </span>
              <span
                className={
                  d.severity === "error" ? "text-rose-300" : "text-amber-300"
                }
              >
                {d.message}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Bottom VS Code-Style Status Bar */}
      <div className="gb-divider flex flex-wrap items-center justify-between gap-2 border-t bg-[var(--gb-bg-subtle)] px-3 py-1.5 font-mono text-[10px] text-[var(--gb-text-muted)]">
        <div className="flex flex-wrap items-center gap-2.5">
          <span>
            Ln <strong className="gb-text-secondary">{cursorInfo.line}</strong>,
            Col <strong className="gb-text-secondary">{cursorInfo.col}</strong>
          </span>
          <span>·</span>
          <span>{lineCount} lines</span>

          {isJsonFile && (
            <>
              <span>·</span>
              {diagnostics.length === 0 ? (
                <span className="inline-flex items-center gap-1 font-bold text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" />
                  Valid JSON
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setProblemsOpen((v) => !v)}
                  className="inline-flex cursor-pointer items-center gap-1 font-bold text-amber-400 hover:underline"
                >
                  <AlertTriangle className="h-3 w-3 text-rose-400" />
                  {errorCount > 0 ? `${errorCount} err` : ""}
                  {errorCount > 0 && warnCount > 0 ? ", " : ""}
                  {warnCount > 0 ? `${warnCount} warn` : ""}
                </button>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isJsonFile && activeSchema && (
            <>
              <span className="hidden text-violet-300 sm:inline">
                Ctrl+Space
              </span>
              <span className="hidden sm:inline">·</span>
            </>
          )}
          <span className="font-bold text-blue-400">{languageLabel}</span>
          <span>·</span>
          <span>Shiki {activeThemeName}</span>
        </div>
      </div>
    </div>
  );
}
