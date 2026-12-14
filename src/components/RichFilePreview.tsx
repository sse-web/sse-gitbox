"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Monitor,
  Play,
  RotateCcw,
  Search,
  Smartphone,
  Tablet,
  Terminal,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { MarkdownReader } from "@/components/MarkdownReader";
import type { GitTreeItem } from "@/lib/types";

export type PreviewKind =
  | "markdown"
  | "svg"
  | "html"
  | "js_runner"
  | "csv"
  | "json"
  | null;

export interface FilePreviewCapability {
  kind: PreviewKind;
  defaultTab: "preview" | "code";
  tabLabel: string;
}

export function getFilePreviewCapability(filePath: string): FilePreviewCapability {
  const ext = (filePath.split(".").pop() || "").toLowerCase();
  if (ext === "md" || ext === "mdx" || ext === "markdown") {
    return { kind: "markdown", defaultTab: "preview", tabLabel: "Preview" };
  }
  if (ext === "svg") {
    return { kind: "svg", defaultTab: "preview", tabLabel: "Preview" };
  }
  if (ext === "html" || ext === "htm") {
    return { kind: "html", defaultTab: "preview", tabLabel: "Run HTML" };
  }
  if (ext === "csv" || ext === "tsv") {
    return { kind: "csv", defaultTab: "preview", tabLabel: "Table" };
  }
  if (ext === "json") {
    return { kind: "json", defaultTab: "code", tabLabel: "Tree" };
  }
  if (ext === "js" || ext === "mjs" || ext === "cjs" || ext === "ts") {
    return { kind: "js_runner", defaultTab: "code", tabLabel: "Run" };
  }
  return { kind: null, defaultTab: "code", tabLabel: "Preview" };
}

/* ============================================================================
 * 1. SVG Interactive Previewer + PNG Exporter
 * ========================================================================== */
function SvgPreviewer({ content, filePath }: { content: string; filePath: string }) {
  const [bg, setBg] = useState<"checker" | "dark" | "light">("checker");
  const [zoom, setZoom] = useState(100);
  const [exportError, setExportError] = useState<string | null>(null);

  const svgInfo = useMemo(() => {
    const vb = content.match(/viewBox\s*=\s*["']([^"']+)["']/i)?.[1] || null;
    const w = content.match(/\bwidth\s*=\s*["']([^"']+)["']/i)?.[1] || null;
    const h = content.match(/\bheight\s*=\s*["']([^"']+)["']/i)?.[1] || null;
    return { vb, w, h };
  }, [content]);

  const svgDataUrl = useMemo(() => {
    try {
      // Encode as data URI inside <img> — browser automatically blocks scripts/event handlers inside <img src="data:image/svg+xml...">!
      const bytes = new TextEncoder().encode(content);
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      return `data:image/svg+xml;base64,${btoa(bin)}`;
    } catch {
      return null;
    }
  }, [content]);

  function handleExportPng() {
    if (!svgDataUrl) return;
    setExportError(null);
    const img = new Image();
    img.onload = () => {
      try {
        const w = Math.max(256, img.naturalWidth || 512);
        const h = Math.max(256, img.naturalHeight || 512);
        const canvas = document.createElement("canvas");
        canvas.width = w * 2;
        canvas.height = h * 2;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.scale(2, 2);
        ctx.drawImage(img, 0, 0, w, h);
        const pngUrl = canvas.toDataURL("image/png");
        const a = document.createElement("a");
        a.href = pngUrl;
        a.download = `${(filePath.split("/").pop() || "icon").replace(/\.svg$/i, "")}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } catch {
        setExportError("Could not export this SVG to PNG.");
      }
    };
    img.onerror = () => setExportError("Invalid SVG markup — could not rasterize.");
    img.src = svgDataUrl;
  }

  const canvasBgClass =
    bg === "light"
      ? "bg-white"
      : bg === "dark"
        ? "bg-[#090d16]"
        : "gb-checkerboard";

  return (
    <div className="space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <div className="gb-inset inline-flex rounded-xl p-0.5 font-bold">
            {(["checker", "dark", "light"] as const).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => setBg(b)}
                className={`cursor-pointer rounded-lg px-2.5 py-1 capitalize transition ${
                  bg === b
                    ? "bg-blue-600 text-white"
                    : "gb-text-muted hover:text-blue-400"
                }`}
              >
                {b}
              </button>
            ))}
          </div>

          <div className="gb-inset inline-flex items-center gap-1 rounded-xl px-2 py-1 font-mono font-bold">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(25, z - 25))}
              className="gb-text-secondary cursor-pointer hover:text-blue-400"
              aria-label="Zoom out"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="gb-text-primary w-10 text-center">{zoom}%</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(300, z + 25))}
              className="gb-text-secondary cursor-pointer hover:text-blue-400"
              aria-label="Zoom in"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {svgInfo.vb && (
            <span className="gb-inset gb-text-muted rounded-lg px-2 py-1 font-mono">
              viewBox: {svgInfo.vb}
            </span>
          )}
          <button
            type="button"
            onClick={handleExportPng}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-extrabold text-white hover:bg-emerald-500"
          >
            <Download className="h-3.5 w-3.5" />
            Export PNG
          </button>
        </div>
      </div>

      {exportError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
          {exportError}
        </div>
      )}

      <div
        className={`gb-divider flex min-h-[280px] items-center justify-center overflow-auto rounded-2xl border p-8 ${canvasBgClass}`}
      >
        {svgDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={svgDataUrl}
            alt={filePath}
            style={{
              transform: `scale(${zoom / 100})`,
              transformOrigin: "center center",
            }}
            className="max-h-[46vh] max-w-full transition-transform"
          />
        ) : (
          <div className="text-xs text-rose-400">Could not preview SVG.</div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. Live Sandboxed HTML Runner (iframe + Console Inspector + Viewport Toggle)
 * ========================================================================== */
interface SandboxLogItem {
  id: number;
  level: "log" | "info" | "warn" | "error";
  text: string;
}

function injectHtmlConsoleBridge(html: string, channelId: string): string {
  const bridge = `<script>(function(){var cid=${JSON.stringify(
    channelId
  )};function fmt(a){try{if(typeof a==="string")return a;return JSON.stringify(a,null,2);}catch(e){return String(a);}}function send(lvl,args){try{parent.postMessage({__gbSandbox:cid,level:lvl,text:Array.prototype.map.call(args,fmt).join(" ")},"*");}catch(e){}}["log","info","warn","error"].forEach(function(k){var orig=console[k];console[k]=function(){send(k,arguments);if(orig)orig.apply(console,arguments);};});window.addEventListener("error",function(ev){send("error",[ev.message||"Script error"]);});window.addEventListener("unhandledrejection",function(ev){send("error",["Unhandled rejection:",ev.reason]);});})();<\/script>`;
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (m) => `${m}${bridge}`);
  }
  return `${bridge}${html}`;
}

function HtmlSandboxRunner({ content }: { content: string }) {
  const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [runKey, setRunKey] = useState(0);
  const [logs, setLogs] = useState<SandboxLogItem[]>([]);
  const [showConsole, setShowConsole] = useState(false);
  const channelId = useRef(`gb-html-${Math.random().toString(36).slice(2)}`).current;
  const logSeq = useRef(1);

  useEffect(() => {
    function onMsg(ev: MessageEvent) {
      const d = ev.data as {
        __gbSandbox?: string;
        level?: SandboxLogItem["level"];
        text?: string;
      } | null;
      if (!d || d.__gbSandbox !== channelId) return;
      setLogs((prev) => [
        ...prev.slice(-80),
        {
          id: logSeq.current++,
          level: d.level || "log",
          text: String(d.text || ""),
        },
      ]);
      if (d.level === "error") setShowConsole(true);
    }
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [channelId]);

  const srcDoc = useMemo(
    () => injectHtmlConsoleBridge(content, channelId),
    [content, channelId]
  );

  const frameWidth =
    viewport === "mobile" ? "390px" : viewport === "tablet" ? "768px" : "100%";

  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="gb-inset inline-flex rounded-xl p-0.5 font-bold">
            {(
              [
                { id: "desktop", label: "Desktop", icon: Monitor },
                { id: "tablet", label: "Tablet", icon: Tablet },
                { id: "mobile", label: "Mobile", icon: Smartphone },
              ] as const
            ).map((vp) => {
              const Icon = vp.icon;
              return (
                <button
                  key={vp.id}
                  type="button"
                  onClick={() => setViewport(vp.id)}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] transition ${
                    viewport === vp.id
                      ? "bg-blue-600 text-white"
                      : "gb-text-muted hover:text-blue-400"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{vp.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setLogs([]);
              setRunKey((k) => k + 1);
            }}
            className="gb-inset gb-text-primary inline-flex cursor-pointer items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-bold hover:border-blue-500"
          >
            <RotateCcw className="h-3.5 w-3.5 text-emerald-400" />
            Re-run
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowConsole((v) => !v)}
          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-bold transition ${
            showConsole
              ? "border-blue-500 bg-blue-500/15 text-blue-400"
              : "gb-inset gb-text-secondary hover:border-blue-500/50"
          }`}
        >
          <Terminal className="h-3.5 w-3.5" />
          Console ({logs.length})
        </button>
      </div>

      <div className="gb-inset flex justify-center overflow-x-auto rounded-2xl p-2">
        <iframe
          key={runKey}
          title="HTML Sandbox Preview"
          sandbox="allow-scripts allow-forms allow-modals"
          srcDoc={srcDoc}
          style={{ width: frameWidth }}
          className="h-[52vh] min-h-[340px] rounded-xl border border-slate-700/60 bg-white shadow-inner"
        />
      </div>

      {showConsole && (
        <div className="gb-inset space-y-2 rounded-2xl p-3 font-mono text-xs">
          <div className="flex items-center justify-between">
            <span className="gb-text-muted text-[10px] font-bold uppercase">
              Sandbox Console Output
            </span>
            <button
              type="button"
              onClick={() => setLogs([])}
              className="gb-text-muted inline-flex cursor-pointer items-center gap-1 text-[10px] hover:text-rose-400"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          </div>
          {logs.length === 0 ? (
            <div className="gb-text-muted text-[11px] italic">
              No console messages yet.
            </div>
          ) : (
            <div className="max-h-40 space-y-1 overflow-y-auto">
              {logs.map((l) => (
                <div
                  key={l.id}
                  className={`rounded-lg px-2.5 py-1 whitespace-pre-wrap text-[11px] ${
                    l.level === "error"
                      ? "bg-rose-500/15 text-rose-300"
                      : l.level === "warn"
                        ? "bg-amber-500/15 text-amber-300"
                        : "gb-card gb-text-secondary"
                  }`}
                >
                  <span className="mr-2 opacity-60">[{l.level}]</span>
                  {l.text}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * 3. Sandboxed JavaScript / TypeScript Console Runner
 * ========================================================================== */
function stripSimpleTsTypes(code: string): string {
  return code
    .replace(/^\s*(?:export\s+)?(?:interface|type)\s+[A-Za-z0-9_]+[^\n{]*\{[\s\S]*?\n\}/gm, "")
    .replace(/^\s*(?:export\s+)?type\s+[A-Za-z0-9_]+\s*=[^;\n]+;?/gm, "")
    .replace(/^\s*export\s+(default\s+)?/gm, "")
    .replace(/\s+as\s+(?:const|[A-Za-z0-9_<>[\]|\s]+)/g, "");
}

function JsSandboxRunner({ content, filePath }: { content: string; filePath: string }) {
  const isTs = filePath.toLowerCase().endsWith(".ts");
  const [runNonce, setRunNonce] = useState(0);
  const [hasRun, setHasRun] = useState(false);
  const [elapsedMs, setElapsedMs] = useState<number | null>(null);
  const [logs, setLogs] = useState<SandboxLogItem[]>([]);
  const channelId = useRef(`gb-js-${Math.random().toString(36).slice(2)}`).current;
  const logSeq = useRef(1);

  useEffect(() => {
    function onMsg(ev: MessageEvent) {
      const d = ev.data as {
        __gbJs?: string;
        done?: boolean;
        elapsed?: number;
        level?: SandboxLogItem["level"];
        text?: string;
      } | null;
      if (!d || d.__gbJs !== channelId) return;
      if (d.done) {
        setElapsedMs(typeof d.elapsed === "number" ? d.elapsed : 0);
        return;
      }
      setLogs((prev) => [
        ...prev.slice(-150),
        {
          id: logSeq.current++,
          level: d.level || "log",
          text: String(d.text || ""),
        },
      ]);
    }
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [channelId]);

  const runnableCode = useMemo(
    () => (isTs ? stripSimpleTsTypes(content) : content),
    [content, isTs]
  );

  const sandboxSrcDoc = useMemo(() => {
    if (!hasRun) return "";
    const safeCodeJson = JSON.stringify(runnableCode).replace(/<\/script>/gi, "<\\/script>");
    return `<!doctype html><html><body><script>
(async function(){
  var cid = ${JSON.stringify(channelId)};
  function fmt(v){
    try {
      if (typeof v === "string") return v;
      if (v instanceof Error) return v.stack || v.message;
      return JSON.stringify(v, null, 2);
    } catch(e) { return String(v); }
  }
  function send(level, args){
    parent.postMessage({ __gbJs: cid, level: level, text: Array.prototype.map.call(args, fmt).join(" ") }, "*");
  }
  ["log","info","warn","error"].forEach(function(k){
    console[k] = function(){ send(k, arguments); };
  });
  var t0 = performance.now();
  try {
    var fn = new Function(${safeCodeJson});
    var res = await fn();
    if (res !== undefined) send("info", ["→", res]);
  } catch (err) {
    send("error", [err instanceof Error ? err.message : String(err)]);
  } finally {
    parent.postMessage({ __gbJs: cid, done: true, elapsed: Math.round(performance.now() - t0) }, "*");
  }
})();
<\/script></body></html>`;
  }, [hasRun, runnableCode, channelId]);

  function executeNow() {
    setLogs([]);
    setElapsedMs(null);
    setHasRun(true);
    setRunNonce((n) => n + 1);
  }

  return (
    <div className="space-y-3 p-4 sm:p-5">
      <div className="gb-inset flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3.5 text-xs">
        <div className="space-y-0.5">
          <div className="gb-text-primary flex items-center gap-1.5 font-extrabold">
            <Terminal className="h-4 w-4 text-emerald-400" />
            Browser JS Sandbox Runner
          </div>
          <p className="gb-text-muted text-[11px]">
            Executes client-side JavaScript inside an isolated{" "}
            <code>iframe</code> sandbox (Node.js modules like <code>fs</code>{" "}
            are unavailable in browser).
          </p>
        </div>

        <div className="flex items-center gap-2">
          {elapsedMs !== null && (
            <span className="rounded-lg bg-emerald-500/15 px-2 py-1 font-mono text-[10px] font-bold text-emerald-400">
              {elapsedMs} ms
            </span>
          )}
          <button
            type="button"
            onClick={executeNow}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white shadow-md shadow-emerald-600/20 hover:bg-emerald-500"
          >
            <Play className="h-3.5 w-3.5" />
            {hasRun ? "Re-run Script" : "Run Script"}
          </button>
        </div>
      </div>

      {hasRun && (
        <iframe
          key={runNonce}
          title="JS Sandbox"
          sandbox="allow-scripts"
          srcDoc={sandboxSrcDoc}
          className="hidden"
        />
      )}

      <div className="gb-code-view gb-divider min-h-[220px] rounded-2xl border p-4 font-mono text-xs">
        {!hasRun ? (
          <div className="gb-text-muted py-12 text-center text-xs">
            Click <strong>Run Script</strong> above to execute and inspect{" "}
            <code>console.log</code> output.
          </div>
        ) : logs.length === 0 ? (
          <div className="gb-text-muted py-10 text-center text-xs">
            Script finished with no console output.
          </div>
        ) : (
          <div className="space-y-1.5">
            {logs.map((l) => (
              <div
                key={l.id}
                className={`rounded-lg px-3 py-1.5 whitespace-pre-wrap text-[12px] ${
                  l.level === "error"
                    ? "bg-rose-500/15 text-rose-300"
                    : l.level === "warn"
                      ? "bg-amber-500/15 text-amber-300"
                      : l.level === "info"
                        ? "bg-blue-500/12 text-blue-300"
                        : "text-slate-200"
                }`}
              >
                {l.text}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * 4. CSV / TSV Interactive Table Viewer
 * ========================================================================== */
function parseDelimitedTable(text: string, delimiter: "," | "\t"): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const s = text.replace(/\r\n/g, "\n");

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      if (row.some((c) => c.trim().length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim().length > 0)) rows.push(row);
  return rows;
}

function CsvTableViewer({ content, isTsv }: { content: string; isTsv: boolean }) {
  const [q, setQ] = useState("");
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortAsc, setSortAsc] = useState(true);

  const parsed = useMemo(
    () => parseDelimitedTable(content, isTsv ? "\t" : ","),
    [content, isTsv]
  );

  const headers = parsed[0] || [];
  const dataRows = parsed.slice(1);

  const visibleRows = useMemo(() => {
    const ql = q.trim().toLowerCase();
    let list = ql
      ? dataRows.filter((r) => r.some((c) => c.toLowerCase().includes(ql)))
      : dataRows;
    if (sortCol !== null) {
      list = [...list].sort((a, b) => {
        const av = a[sortCol] || "";
        const bv = b[sortCol] || "";
        const numA = Number(av);
        const numB = Number(bv);
        const cmp =
          !Number.isNaN(numA) && !Number.isNaN(numB) && av !== "" && bv !== ""
            ? numA - numB
            : av.localeCompare(bv);
        return sortAsc ? cmp : -cmp;
      });
    }
    return list.slice(0, 500);
  }, [dataRows, q, sortCol, sortAsc]);

  if (headers.length === 0) {
    return (
      <div className="gb-text-muted py-10 text-center text-xs">
        Empty table file.
      </div>
    );
  }

  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="gb-text-muted pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filter rows..."
            className="gb-input w-full rounded-xl py-1.5 pl-8 pr-7 text-xs"
          />
          {q && (
            <button
              type="button"
              onClick={() => setQ("")}
              className="gb-text-muted absolute right-2 top-2"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <span className="gb-text-muted font-mono text-[11px]">
          {visibleRows.length} / {dataRows.length} rows · {headers.length} cols
        </span>
      </div>

      <div className="gb-inset max-h-[60vh] overflow-auto rounded-2xl">
        <table className="w-full border-collapse text-left font-mono text-xs">
          <thead className="sticky top-0 z-10 bg-[#0d1322]">
            <tr className="gb-divider border-b">
              <th className="gb-text-muted w-10 px-3 py-2 text-right text-[10px]">
                #
              </th>
              {headers.map((h, idx) => (
                <th key={idx} className="px-3 py-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (sortCol === idx) setSortAsc((v) => !v);
                      else {
                        setSortCol(idx);
                        setSortAsc(true);
                      }
                    }}
                    className="gb-text-primary inline-flex cursor-pointer items-center gap-1 font-extrabold hover:text-blue-400"
                  >
                    <span>{h || `Col ${idx + 1}`}</span>
                    <ArrowUpDown className="h-3 w-3 opacity-60" />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="gb-divider divide-y">
            {visibleRows.map((r, rIdx) => (
              <tr key={rIdx} className="gb-row">
                <td className="gb-text-muted px-3 py-1.5 text-right text-[10px]">
                  {rIdx + 1}
                </td>
                {headers.map((_, cIdx) => (
                  <td key={cIdx} className="gb-text-secondary px-3 py-1.5">
                    {r[cIdx] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ============================================================================
 * 5. Interactive JSON Tree Explorer
 * ========================================================================== */
function JsonNode({
  name,
  val,
  depth,
  defaultOpenDepth,
}: {
  name?: string;
  val: unknown;
  depth: number;
  defaultOpenDepth: number;
}) {
  const [open, setOpen] = useState(depth < defaultOpenDepth);

  useEffect(() => {
    setOpen(depth < defaultOpenDepth);
  }, [depth, defaultOpenDepth]);

  const isArray = Array.isArray(val);
  const isObject = val !== null && typeof val === "object";

  if (!isObject) {
    let valNode: React.ReactNode;
    if (typeof val === "string") {
      valNode = <span className="text-emerald-400">&quot;{val}&quot;</span>;
    } else if (typeof val === "number") {
      valNode = <span className="text-amber-400">{val}</span>;
    } else if (typeof val === "boolean") {
      valNode = <span className="text-violet-400">{String(val)}</span>;
    } else {
      valNode = <span className="gb-text-muted">null</span>;
    }

    return (
      <div className="flex items-start gap-1.5 py-0.5 pl-5 font-mono text-xs">
        {name !== undefined && (
          <span className="shrink-0 font-bold text-sky-400">
            &quot;{name}&quot;:
          </span>
        )}
        <span className="break-all">{valNode}</span>
      </div>
    );
  }

  const entries = isArray
    ? (val as unknown[]).map((v, i) => [String(i), v] as const)
    : Object.entries(val as Record<string, unknown>);

  return (
    <div className="py-0.5 font-mono text-xs">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="gb-row inline-flex cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-left"
      >
        {open ? (
          <ChevronDown className="gb-text-muted h-3.5 w-3.5 shrink-0" />
        ) : (
          <ChevronRight className="gb-text-muted h-3.5 w-3.5 shrink-0" />
        )}
        {name !== undefined && (
          <span className="font-bold text-sky-400">&quot;{name}&quot;:</span>
        )}
        <span className="gb-text-muted">
          {isArray ? `[${entries.length}]` : `{${entries.length}}`}
        </span>
      </button>

      {open && (
        <div className="ml-3 border-l border-slate-700/60 pl-2">
          {entries.map(([k, v]) => (
            <JsonNode
              key={k}
              name={isArray ? undefined : k}
              val={v}
              depth={depth + 1}
              defaultOpenDepth={defaultOpenDepth}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function JsonTreeViewer({ content }: { content: string }) {
  const [openDepth, setOpenDepth] = useState(2);
  const [copied, setCopied] = useState(false);

  const parsed = useMemo(() => {
    try {
      return { ok: true as const, value: JSON.parse(content) };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : "Invalid JSON",
      };
    }
  }, [content]);

  async function copyPretty() {
    if (!parsed.ok) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(parsed.value, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* ignore */
    }
  }

  if (!parsed.ok) {
    return (
      <div className="m-4 flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-400">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <span>Invalid JSON: {parsed.error}</span>
      </div>
    );
  }

  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setOpenDepth(10)}
            className="gb-inset gb-text-secondary cursor-pointer rounded-xl px-3 py-1.5 text-[11px] font-bold hover:border-blue-500"
          >
            Expand All
          </button>
          <button
            type="button"
            onClick={() => setOpenDepth(1)}
            className="gb-inset gb-text-secondary cursor-pointer rounded-xl px-3 py-1.5 text-[11px] font-bold hover:border-blue-500"
          >
            Collapse
          </button>
        </div>
        <button
          type="button"
          onClick={() => void copyPretty()}
          className="gb-inset gb-text-primary inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold hover:border-emerald-500"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              Copy Formatted JSON
            </>
          )}
        </button>
      </div>

      <div className="gb-inset max-h-[60vh] overflow-auto rounded-2xl p-3">
        <JsonNode val={parsed.value} depth={0} defaultOpenDepth={openDepth} />
      </div>
    </div>
  );
}

/* ============================================================================
 * 6. Unified Export: RichFilePreview
 * ========================================================================== */
export function RichFilePreview({
  kind,
  content,
  filePath,
  owner,
  repo,
  branch,
  blobByPath,
  onNavigatePath,
}: {
  kind: Exclude<PreviewKind, null>;
  content: string;
  filePath: string;
  owner?: string;
  repo?: string;
  branch?: string;
  blobByPath?: Map<string, GitTreeItem>;
  onNavigatePath?: (targetPath: string) => void;
}) {
  if (kind === "markdown") {
    return (
      <div className="p-5 sm:p-8">
        <MarkdownReader
          content={content}
          filePath={filePath}
          owner={owner}
          repo={repo}
          branch={branch}
          blobByPath={blobByPath}
          onNavigatePath={onNavigatePath}
        />
      </div>
    );
  }
  if (kind === "svg") {
    return <SvgPreviewer content={content} filePath={filePath} />;
  }
  if (kind === "html") {
    return <HtmlSandboxRunner content={content} />;
  }
  if (kind === "js_runner") {
    return <JsSandboxRunner content={content} filePath={filePath} />;
  }
  if (kind === "csv") {
    return (
      <CsvTableViewer
        content={content}
        isTsv={filePath.toLowerCase().endsWith(".tsv")}
      />
    );
  }
  return <JsonTreeViewer content={content} />;
}
