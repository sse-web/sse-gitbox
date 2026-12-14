"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckSquare,
  Copy,
  Flame,
  Info,
  Lightbulb,
  Square,
  Terminal,
} from "lucide-react";
import {
  escapePlainCodeLines,
  highlightCodeBlockLines,
  resolveLanguageByHint,
} from "@/lib/syntax-highlight";
import type { GitTreeItem } from "@/lib/types";

type AlertKind = "note" | "tip" | "important" | "warning" | "caution";

type MdBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4; text: string; id: string }
  | { type: "code"; lang: string; code: string }
  | { type: "hr" }
  | { type: "blockquote"; lines: string[]; alert?: AlertKind }
  | {
      type: "list";
      ordered: boolean;
      items: Array<{ text: string; checked?: boolean }>;
    }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "paragraph"; text: string };

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_~[\]()]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function resolveRepoRelativePath(baseFilePath: string, rawTarget: string): string {
  const cleanTarget = rawTarget.split("#")[0].split("?")[0].trim();
  if (!cleanTarget) return "";
  if (cleanTarget.startsWith("/")) {
    return cleanTarget.replace(/^\/+/, "");
  }
  const baseParts = baseFilePath.split("/").slice(0, -1);
  const segs = [...baseParts, ...cleanTarget.split("/")];
  const out: string[] = [];
  for (const s of segs) {
    if (!s || s === ".") continue;
    if (s === "..") out.pop();
    else out.push(s);
  }
  return out.join("/");
}

function parseMarkdownBlocks(raw: string): MdBlock[] {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const blocks: MdBlock[] = [];
  let i = 0;

  const isTableSeparator = (line: string) =>
    /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);

  const splitTableRow = (line: string) =>
    line
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((cell) => cell.trim());

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code blocks (``` or ~~~)
    const fenceMatch = trimmed.match(/^(`{3,}|~{3,})(.*)$/);
    if (fenceMatch) {
      const fenceChar = fenceMatch[1][0];
      const fenceLen = fenceMatch[1].length;
      const lang = (fenceMatch[2] || "").trim().split(/\s+/)[0] || "text";
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const curTrim = lines[i].trim();
        if (
          curTrim.startsWith(fenceChar.repeat(fenceLen)) &&
          curTrim.replace(new RegExp(`^${fenceChar}+`), "").trim() === ""
        ) {
          i += 1;
          break;
        }
        codeLines.push(lines[i]);
        i += 1;
      }
      blocks.push({ type: "code", lang, code: codeLines.join("\n") });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Headings (# to ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+?)(?:\s+#+)?$/);
    if (headingMatch) {
      const level = Math.min(4, headingMatch[1].length) as 1 | 2 | 3 | 4;
      const text = headingMatch[2].trim();
      blocks.push({ type: "heading", level, text, id: slugifyHeading(text) });
      i += 1;
      continue;
    }

    // Blockquotes & GitHub Callout Alerts (> [!NOTE], > [!TIP], etc.)
    if (trimmed.startsWith(">")) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        qLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      let alert: AlertKind | undefined;
      const firstAlert = qLines[0]?.match(
        /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]$/i
      );
      if (firstAlert) {
        alert = firstAlert[1].toLowerCase() as AlertKind;
        qLines.shift();
      }
      blocks.push({ type: "blockquote", lines: qLines, alert });
      continue;
    }

    // GFM Tables
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Unordered & Checklist lists
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: Array<{ text: string; checked?: boolean }> = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const body = lines[i].trim().replace(/^[-*+]\s+/, "");
        const chk = body.match(/^\[( |x|X)\]\s+(.*)$/);
        if (chk) {
          items.push({ checked: chk[1].toLowerCase() === "x", text: chk[2] });
        } else {
          items.push({ text: body });
        }
        i += 1;
      }
      blocks.push({ type: "list", ordered: false, items });
      continue;
    }

    // Ordered lists
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: Array<{ text: string }> = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push({ text: lines[i].trim().replace(/^\d+\.\s+/, "") });
        i += 1;
      }
      blocks.push({ type: "list", ordered: true, items });
      continue;
    }

    // Paragraph
    const pLines: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        /^(`{3,}|~{3,})/.test(cur) ||
        /^#{1,4}\s+/.test(cur) ||
        cur.startsWith(">") ||
        /^[-*+]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(cur) ||
        (cur.includes("|") &&
          i + 1 < lines.length &&
          isTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      pLines.push(cur);
      i += 1;
    }
    if (pLines.length > 0) {
      blocks.push({ type: "paragraph", text: pLines.join(" ") });
    }
  }

  return blocks;
}

function ShikiMarkdownCodeBlock({
  code,
  lang,
}: {
  code: string;
  lang: string;
}) {
  const [linesHtml, setLinesHtml] = useState<string[] | null>(null);
  const [langLabel, setLangLabel] = useState(() => resolveLanguageByHint(lang).label);
  const [copied, setCopied] = useState(false);

  const plainFallback = useMemo(() => escapePlainCodeLines(code), [code]);

  useEffect(() => {
    let active = true;
    void highlightCodeBlockLines(code, lang).then((res) => {
      if (!active) return;
      setLinesHtml(res.linesHtml);
      setLangLabel(res.languageLabel);
    });
    return () => {
      active = false;
    };
  }, [code, lang]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* ignore */
    }
  }

  const lines = linesHtml || plainFallback;

  return (
    <div className="gb-divider my-3.5 overflow-hidden rounded-2xl border">
      <div className="gb-inset gb-divider flex items-center justify-between gap-2 border-b px-3.5 py-2 text-[10px]">
        <span className="gb-text-muted inline-flex items-center gap-1.5 font-mono font-bold uppercase tracking-wider">
          <Terminal className="h-3 w-3 text-blue-400" />
          {langLabel}
          <span className="opacity-60">· {lines.length} lines</span>
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="gb-text-secondary inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-0.5 font-bold transition hover:bg-blue-500/15 hover:text-blue-400"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              <span className="text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>

      <div className="gb-code-view overflow-x-auto">
        <table className="shiki w-full border-collapse font-mono text-[12px] leading-[1.6]">
          <tbody>
            {lines.map((lineHtml, idx) => (
              <tr key={idx} className="gb-code-row">
                <td
                  className={`gb-code-gutter w-10 select-none px-2.5 text-right align-top text-[10px] ${
                    idx === 0 ? "pt-2.5" : ""
                  } ${idx === lines.length - 1 ? "pb-2.5" : ""}`}
                >
                  {idx + 1}
                </td>
                <td
                  className={`whitespace-pre px-3.5 align-top ${
                    idx === 0 ? "pt-2.5" : ""
                  } ${idx === lines.length - 1 ? "pb-2.5" : ""}`}
                  dangerouslySetInnerHTML={{ __html: lineHtml || "&#8203;" }}
                />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const ALERT_STYLES: Record<
  AlertKind,
  { label: string; border: string; bg: string; text: string; icon: typeof Info }
> = {
  note: {
    label: "Note",
    border: "border-blue-500/50",
    bg: "bg-blue-500/10",
    text: "text-blue-400",
    icon: Info,
  },
  tip: {
    label: "Tip",
    border: "border-emerald-500/50",
    bg: "bg-emerald-500/10",
    text: "text-emerald-400",
    icon: Lightbulb,
  },
  important: {
    label: "Important",
    border: "border-violet-500/50",
    bg: "bg-violet-500/10",
    text: "text-violet-400",
    icon: AlertCircle,
  },
  warning: {
    label: "Warning",
    border: "border-amber-500/50",
    bg: "bg-amber-500/10",
    text: "text-amber-400",
    icon: AlertTriangle,
  },
  caution: {
    label: "Caution",
    border: "border-rose-500/50",
    bg: "bg-rose-500/10",
    text: "text-rose-400",
    icon: Flame,
  },
};

export function MarkdownReader({
  content,
  filePath = "README.md",
  owner,
  repo,
  branch,
  blobByPath,
  onNavigatePath,
  className = "",
}: {
  content: string;
  filePath?: string;
  owner?: string;
  repo?: string;
  branch?: string;
  blobByPath?: Map<string, GitTreeItem>;
  onNavigatePath?: (targetPath: string) => void;
  className?: string;
}) {
  const blocks = useMemo(
    () => (content?.trim() ? parseMarkdownBlocks(content) : []),
    [content]
  );

  function resolveImageSrc(rawUrl: string): string {
    const clean = rawUrl.trim();
    if (/^(https?:\/\/|data:image\/)/i.test(clean)) return clean;
    const resolved = resolveRepoRelativePath(filePath, clean);
    if (resolved && owner && repo) {
      const hit = blobByPath?.get(resolved);
      if (hit?.sha) {
        return `/api/github/blob?owner=${encodeURIComponent(
          owner
        )}&repo=${encodeURIComponent(repo)}&sha=${encodeURIComponent(hit.sha)}`;
      }
      if (branch) {
        return `https://raw.githubusercontent.com/${encodeURIComponent(
          owner
        )}/${encodeURIComponent(repo)}/${encodeURIComponent(branch)}/${resolved
          .split("/")
          .map(encodeURIComponent)
          .join("/")}`;
      }
    }
    return clean;
  }

  function renderInline(text: string): React.ReactNode[] {
    const nodes: React.ReactNode[] = [];
    const tokenRe =
      /(`[^`]+`|!\[[^\]]*\]\([^)]+\)|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;

    let lastIdx = 0;
    let match: RegExpExecArray | null;
    let k = 0;

    while ((match = tokenRe.exec(text)) !== null) {
      if (match.index > lastIdx) {
        nodes.push(text.slice(lastIdx, match.index));
      }
      const token = match[0];

      if (token.startsWith("`") && token.endsWith("`")) {
        nodes.push(
          <code
            key={`c-${k++}`}
            className="rounded-md border border-blue-500/25 bg-blue-500/10 px-1.5 py-0.5 font-mono text-[0.85em] font-semibold text-blue-400"
          >
            {token.slice(1, -1)}
          </code>
        );
      } else if (token.startsWith("![")) {
        const im = token.match(/^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/);
        if (im) {
          const alt = im[1] || "Image";
          const src = resolveImageSrc(im[2]);
          nodes.push(
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={`img-${k++}`}
              src={src}
              alt={alt}
              loading="lazy"
              className="my-2 inline-block max-h-96 max-w-full rounded-xl border border-slate-700/60 align-middle"
            />
          );
        } else {
          nodes.push(token);
        }
      } else if (
        (token.startsWith("**") && token.endsWith("**")) ||
        (token.startsWith("__") && token.endsWith("__"))
      ) {
        nodes.push(
          <strong key={`b-${k++}`} className="gb-text-primary font-extrabold">
            {renderInline(token.slice(2, -2))}
          </strong>
        );
      } else if (token.startsWith("~~") && token.endsWith("~~")) {
        nodes.push(
          <del key={`s-${k++}`} className="gb-text-muted line-through">
            {renderInline(token.slice(2, -2))}
          </del>
        );
      } else if (token.startsWith("*") && token.endsWith("*")) {
        nodes.push(
          <em key={`i-${k++}`} className="italic">
            {renderInline(token.slice(1, -1))}
          </em>
        );
      } else if (token.startsWith("[")) {
        const lm = token.match(/^\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/);
        if (lm) {
          const label = lm[1];
          const href = lm[2];
          if (/^https?:\/\//i.test(href)) {
            nodes.push(
              <a
                key={`a-${k++}`}
                href={href}
                target="_blank"
                rel="noreferrer"
                className="font-bold text-blue-400 underline decoration-blue-500/40 underline-offset-2 transition hover:text-blue-300"
              >
                {renderInline(label)}
              </a>
            );
          } else if (href.startsWith("#")) {
            nodes.push(
              <a
                key={`h-${k++}`}
                href={href}
                className="font-bold text-blue-400 underline decoration-blue-500/40 underline-offset-2"
              >
                {renderInline(label)}
              </a>
            );
          } else if (!/^javascript:/i.test(href)) {
            const resolved = resolveRepoRelativePath(filePath, href);
            if (onNavigatePath && resolved) {
              nodes.push(
                <button
                  key={`nav-${k++}`}
                  type="button"
                  onClick={() => onNavigatePath(resolved)}
                  className="cursor-pointer font-bold text-blue-400 underline decoration-blue-500/40 underline-offset-2 transition hover:text-blue-300"
                >
                  {renderInline(label)}
                </button>
              );
            } else {
              nodes.push(
                <span key={`txt-${k++}`} className="font-semibold text-blue-400">
                  {renderInline(label)}
                </span>
              );
            }
          } else {
            nodes.push(label);
          }
        } else {
          nodes.push(token);
        }
      } else {
        nodes.push(token);
      }

      lastIdx = match.index + token.length;
    }

    if (lastIdx < text.length) {
      nodes.push(text.slice(lastIdx));
    }
    return nodes;
  }

  if (blocks.length === 0) {
    return (
      <div className="gb-text-muted py-10 text-center text-xs italic">
        Empty Markdown document.
      </div>
    );
  }

  return (
    <article
      className={`mx-auto max-w-4xl space-y-3.5 text-[13.5px] leading-7 sm:text-sm ${className}`}
    >
      {blocks.map((block, idx) => {
        if (block.type === "heading") {
          if (block.level === 1) {
            return (
              <h1
                key={idx}
                id={block.id}
                className="gb-text-primary gb-divider mt-5 border-b pb-2 text-2xl font-black tracking-tight first:mt-0 sm:text-3xl"
              >
                {renderInline(block.text)}
              </h1>
            );
          }
          if (block.level === 2) {
            return (
              <h2
                key={idx}
                id={block.id}
                className="gb-text-primary gb-divider mt-6 border-b pb-1.5 text-lg font-black tracking-tight first:mt-0 sm:text-xl"
              >
                {renderInline(block.text)}
              </h2>
            );
          }
          if (block.level === 3) {
            return (
              <h3
                key={idx}
                id={block.id}
                className="gb-text-primary mt-4 text-base font-extrabold first:mt-0"
              >
                {renderInline(block.text)}
              </h3>
            );
          }
          return (
            <h4
              key={idx}
              id={block.id}
              className="gb-text-primary mt-3 text-sm font-extrabold uppercase tracking-wide"
            >
              {renderInline(block.text)}
            </h4>
          );
        }

        if (block.type === "hr") {
          return <hr key={idx} className="gb-divider my-5 border-t" />;
        }

        if (block.type === "blockquote") {
          if (block.alert) {
            const cfg = ALERT_STYLES[block.alert];
            const Icon = cfg.icon;
            return (
              <div
                key={idx}
                className={`my-3 space-y-1.5 rounded-2xl border-l-4 px-4 py-3 text-xs leading-relaxed ${cfg.border} ${cfg.bg}`}
              >
                <div className={`flex items-center gap-1.5 font-extrabold ${cfg.text}`}>
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{cfg.label}</span>
                </div>
                <div className="gb-text-secondary space-y-1">
                  {block.lines.map((ql, qIdx) => (
                    <p key={qIdx}>{renderInline(ql)}</p>
                  ))}
                </div>
              </div>
            );
          }
          return (
            <blockquote
              key={idx}
              className="gb-inset gb-text-secondary my-3 space-y-1 rounded-xl border-l-4 border-blue-500/70 px-4 py-3 text-xs leading-relaxed"
            >
              {block.lines.map((ql, qIdx) => (
                <p key={qIdx}>{renderInline(ql)}</p>
              ))}
            </blockquote>
          );
        }

        if (block.type === "code") {
          return (
            <ShikiMarkdownCodeBlock
              key={idx}
              code={block.code}
              lang={block.lang}
            />
          );
        }

        if (block.type === "table") {
          return (
            <div
              key={idx}
              className="gb-inset my-3.5 overflow-x-auto rounded-2xl"
            >
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="gb-divider border-b bg-blue-500/8">
                    {block.headers.map((h, hIdx) => (
                      <th
                        key={hIdx}
                        className="gb-text-primary px-3.5 py-2.5 font-extrabold"
                      >
                        {renderInline(h)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="gb-divider divide-y">
                  {block.rows.map((row, rIdx) => (
                    <tr key={rIdx} className="gb-row">
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className="gb-text-secondary px-3.5 py-2"
                        >
                          {renderInline(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }

        if (block.type === "list") {
          if (block.ordered) {
            return (
              <ol
                key={idx}
                className="gb-text-secondary list-decimal space-y-1.5 pl-6"
              >
                {block.items.map((item, lIdx) => (
                  <li key={lIdx} className="leading-relaxed">
                    {renderInline(item.text)}
                  </li>
                ))}
              </ol>
            );
          }
          return (
            <ul key={idx} className="gb-text-secondary space-y-1.5 pl-1">
              {block.items.map((item, lIdx) => (
                <li key={lIdx} className="flex items-start gap-2.5 leading-relaxed">
                  {typeof item.checked === "boolean" ? (
                    item.checked ? (
                      <CheckSquare className="mt-1 h-4 w-4 shrink-0 text-emerald-400" />
                    ) : (
                      <Square className="gb-text-muted mt-1 h-4 w-4 shrink-0" />
                    )
                  ) : (
                    <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400" />
                  )}
                  <span className="min-w-0 flex-1">
                    {renderInline(item.text)}
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        return (
          <p key={idx} className="gb-text-secondary leading-7">
            {renderInline(block.text)}
          </p>
        );
      })}
    </article>
  );
}
