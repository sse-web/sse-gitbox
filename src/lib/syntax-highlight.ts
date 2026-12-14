import {
  bundledLanguages,
  createHighlighter,
  type BundledLanguage,
  type Highlighter,
} from "shiki";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

export const SHIKI_DARK_THEME = "night-owl" as const;
export const SHIKI_LIGHT_THEME = "one-light" as const;

const EXT_TO_LANG: Record<string, { lang: string; label: string }> = {
  py: { lang: "python", label: "Python" },
  pyw: { lang: "python", label: "Python" },
  ts: { lang: "typescript", label: "TypeScript" },
  tsx: { lang: "tsx", label: "TSX" },
  mts: { lang: "typescript", label: "TypeScript" },
  cts: { lang: "typescript", label: "TypeScript" },
  js: { lang: "javascript", label: "JavaScript" },
  jsx: { lang: "jsx", label: "JSX" },
  mjs: { lang: "javascript", label: "JavaScript" },
  cjs: { lang: "javascript", label: "JavaScript" },
  json: { lang: "json", label: "JSON" },
  jsonc: { lang: "jsonc", label: "JSONC" },
  yml: { lang: "yaml", label: "YAML" },
  yaml: { lang: "yaml", label: "YAML" },
  md: { lang: "markdown", label: "Markdown" },
  mdx: { lang: "mdx", label: "MDX" },
  html: { lang: "html", label: "HTML" },
  htm: { lang: "html", label: "HTML" },
  xml: { lang: "xml", label: "XML" },
  svg: { lang: "xml", label: "SVG" },
  css: { lang: "css", label: "CSS" },
  scss: { lang: "scss", label: "SCSS" },
  less: { lang: "less", label: "LESS" },
  sh: { lang: "bash", label: "Shell" },
  bash: { lang: "bash", label: "Bash" },
  zsh: { lang: "bash", label: "Zsh" },
  ps1: { lang: "powershell", label: "PowerShell" },
  sql: { lang: "sql", label: "SQL" },
  java: { lang: "java", label: "Java" },
  kt: { lang: "kotlin", label: "Kotlin" },
  kts: { lang: "kotlin", label: "Kotlin" },
  go: { lang: "go", label: "Go" },
  rs: { lang: "rust", label: "Rust" },
  c: { lang: "c", label: "C" },
  h: { lang: "c", label: "C Header" },
  cpp: { lang: "cpp", label: "C++" },
  cc: { lang: "cpp", label: "C++" },
  hpp: { lang: "cpp", label: "C++" },
  cs: { lang: "csharp", label: "C#" },
  php: { lang: "php", label: "PHP" },
  rb: { lang: "ruby", label: "Ruby" },
  swift: { lang: "swift", label: "Swift" },
  dart: { lang: "dart", label: "Dart" },
  lua: { lang: "lua", label: "Lua" },
  vue: { lang: "vue", label: "Vue" },
  svelte: { lang: "svelte", label: "Svelte" },
  prisma: { lang: "prisma", label: "Prisma" },
  ini: { lang: "ini", label: "INI" },
  toml: { lang: "toml", label: "TOML" },
  env: { lang: "dotenv", label: "ENV" },
  dockerfile: { lang: "dockerfile", label: "Dockerfile" },
  makefile: { lang: "makefile", label: "Makefile" },
  diff: { lang: "diff", label: "Diff" },
  patch: { lang: "diff", label: "Patch" },
  graphql: { lang: "graphql", label: "GraphQL" },
  gql: { lang: "graphql", label: "GraphQL" },
  txt: { lang: "text", label: "Plain Text" },
};

function isBundledLanguage(lang: string): lang is BundledLanguage {
  return Object.prototype.hasOwnProperty.call(bundledLanguages, lang);
}

export function detectLanguageFromPath(filePath: string): {
  lang: BundledLanguage | "text";
  label: string;
} {
  const filename = (filePath.split("/").pop() || "").toLowerCase();
  if (filename === "dockerfile" || filename.startsWith("dockerfile.")) {
    return { lang: "dockerfile", label: "Dockerfile" };
  }
  if (filename === "makefile") {
    return { lang: "makefile", label: "Makefile" };
  }
  if (filename.startsWith(".env")) {
    return {
      lang: isBundledLanguage("dotenv") ? "dotenv" : "bash",
      label: "ENV",
    };
  }
  if (filename === ".gitignore" || filename === ".dockerignore") {
    return { lang: "text", label: "Ignore Rules" };
  }

  const ext = filename.includes(".") ? filename.split(".").pop() || "" : "";
  const hit = EXT_TO_LANG[ext];
  if (hit) {
    if (hit.lang !== "text" && isBundledLanguage(hit.lang)) {
      return { lang: hit.lang, label: hit.label };
    }
    return { lang: "text", label: hit.label };
  }
  return { lang: "text", label: ext ? ext.toUpperCase() : "Text" };
}

function normalizeCodeText(code: string): string {
  // Normalize CRLF -> LF and strip a single trailing EOF newline so 3-line files don't render a blank line 4
  return code.replace(/\r\n/g, "\n").replace(/\n$/, "");
}

export function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function escapePlainCodeLines(code: string): string[] {
  const normalized = normalizeCodeText(code);
  if (normalized.length === 0) return [];
  return normalized.split("\n").map(escapeHtmlText);
}

/**
 * Preserves exact line count (including trailing newlines) for synchronized
 * Shiki backdrop highlighting inside the live code editor.
 */
export function escapeEditorHtml(code: string): string {
  const normalized = code.replace(/\r\n/g, "\n");
  const escaped = escapeHtmlText(normalized);
  return normalized.endsWith("\n") || normalized.length === 0
    ? `${escaped} `
    : escaped;
}

let highlighterPromise: Promise<Highlighter> | null = null;
const loadingLangs = new Map<string, Promise<void>>();

async function getShikiHighlighter(): Promise<Highlighter> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighter({
      themes: [SHIKI_DARK_THEME, SHIKI_LIGHT_THEME],
      langs: [],
      engine: createJavaScriptRegexEngine({ forgiving: true }),
    }).catch((err) => {
      highlighterPromise = null;
      throw err;
    });
  }
  return highlighterPromise;
}

async function ensureLanguageLoaded(
  highlighter: Highlighter,
  lang: BundledLanguage
): Promise<void> {
  if (highlighter.getLoadedLanguages().includes(lang)) return;

  let inflight = loadingLangs.get(lang);
  if (!inflight) {
    inflight = highlighter.loadLanguage(lang).finally(() => {
      loadingLangs.delete(lang);
    });
    loadingLangs.set(lang, inflight);
  }
  await inflight;
}

function extractShikiLines(shikiHtml: string): string[] {
  if (typeof document !== "undefined") {
    const tpl = document.createElement("template");
    tpl.innerHTML = shikiHtml;
    const lineNodes = tpl.content.querySelectorAll("code > .line");
    if (lineNodes.length > 0) {
      return Array.from(lineNodes, (node) => node.innerHTML);
    }
  }

  const codeMatch = shikiHtml.match(/<code[^>]*>([\s\S]*?)<\/code>/i);
  if (!codeMatch) return [];
  const inner = codeMatch[1];
  const lines: string[] = [];
  const lineRe = /<span class="line">([\s\S]*?)<\/span>(?=\n|$)/g;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(inner)) !== null) {
    lines.push(m[1]);
  }
  return lines;
}

export async function highlightCodeLines(
  code: string,
  filePath: string
): Promise<{ linesHtml: string[]; languageLabel: string }> {
  const normalized = normalizeCodeText(code);
  const detected = detectLanguageFromPath(filePath);

  if (normalized.length === 0) {
    return {
      linesHtml: [],
      languageLabel: detected.label,
    };
  }

  // Skip heavy TextMate tokenization on huge files (> 250 KB) to keep mobile UI instant
  if (normalized.length > 250_000 || detected.lang === "text") {
    return {
      linesHtml: escapePlainCodeLines(normalized),
      languageLabel: detected.label,
    };
  }

  try {
    const highlighter = await getShikiHighlighter();
    await ensureLanguageLoaded(highlighter, detected.lang);

    const html = highlighter.codeToHtml(normalized, {
      lang: detected.lang,
      themes: {
        light: SHIKI_LIGHT_THEME,
        dark: SHIKI_DARK_THEME,
      },
      defaultColor: "light",
    });

    const lines = extractShikiLines(html);
    if (lines.length > 0) {
      return { linesHtml: lines, languageLabel: detected.label };
    }
  } catch {
    /* fallback cleanly to escaped plain text */
  }

  return {
    linesHtml: escapePlainCodeLines(normalized),
    languageLabel: detected.label,
  };
}

/**
 * Produces dual-theme Shiki HTML (Night Owl / One Light) preserving every newline
 * so an overlaid transparent <textarea> stays pixel-aligned with syntax tokens.
 */
export async function highlightCodeForEditor(
  code: string,
  filePath: string
): Promise<{ html: string; languageLabel: string }> {
  const normalized = code.replace(/\r\n/g, "\n");
  const detected = detectLanguageFromPath(filePath);

  if (normalized.length === 0) {
    return { html: " ", languageLabel: detected.label };
  }

  if (normalized.length > 200_000 || detected.lang === "text") {
    return {
      html: escapeEditorHtml(normalized),
      languageLabel: detected.label,
    };
  }

  try {
    const highlighter = await getShikiHighlighter();
    await ensureLanguageLoaded(highlighter, detected.lang);

    const shikiHtml = highlighter.codeToHtml(normalized, {
      lang: detected.lang,
      themes: {
        light: SHIKI_LIGHT_THEME,
        dark: SHIKI_DARK_THEME,
      },
      defaultColor: "light",
    });

    const lines = extractShikiLines(shikiHtml);
    if (lines.length > 0) {
      // Join with real newlines so <pre> matches <textarea> line-for-line
      const joined = lines.join("\n");
      return {
        html: normalized.endsWith("\n") ? `${joined}\n ` : joined,
        languageLabel: detected.label,
      };
    }
  } catch {
    /* fallback cleanly to escaped plain text */
  }

  return {
    html: escapeEditorHtml(normalized),
    languageLabel: detected.label,
  };
}

const LANG_HINT_ALIASES: Record<string, { lang: string; label: string }> = {
  ts: { lang: "typescript", label: "TypeScript" },
  typescript: { lang: "typescript", label: "TypeScript" },
  tsx: { lang: "tsx", label: "TSX" },
  js: { lang: "javascript", label: "JavaScript" },
  javascript: { lang: "javascript", label: "JavaScript" },
  jsx: { lang: "jsx", label: "JSX" },
  mjs: { lang: "javascript", label: "JavaScript" },
  cjs: { lang: "javascript", label: "JavaScript" },
  py: { lang: "python", label: "Python" },
  python: { lang: "python", label: "Python" },
  sh: { lang: "bash", label: "Shell" },
  bash: { lang: "bash", label: "Bash" },
  zsh: { lang: "bash", label: "Zsh" },
  shell: { lang: "bash", label: "Shell" },
  console: { lang: "bash", label: "Console" },
  ps1: { lang: "powershell", label: "PowerShell" },
  powershell: { lang: "powershell", label: "PowerShell" },
  pwsh: { lang: "powershell", label: "PowerShell" },
  json: { lang: "json", label: "JSON" },
  jsonc: { lang: "jsonc", label: "JSONC" },
  yml: { lang: "yaml", label: "YAML" },
  yaml: { lang: "yaml", label: "YAML" },
  md: { lang: "markdown", label: "Markdown" },
  markdown: { lang: "markdown", label: "Markdown" },
  mdx: { lang: "mdx", label: "MDX" },
  html: { lang: "html", label: "HTML" },
  xml: { lang: "xml", label: "XML" },
  svg: { lang: "xml", label: "SVG" },
  css: { lang: "css", label: "CSS" },
  scss: { lang: "scss", label: "SCSS" },
  sql: { lang: "sql", label: "SQL" },
  kt: { lang: "kotlin", label: "Kotlin" },
  kts: { lang: "kotlin", label: "Kotlin" },
  kotlin: { lang: "kotlin", label: "Kotlin" },
  java: { lang: "java", label: "Java" },
  go: { lang: "go", label: "Go" },
  golang: { lang: "go", label: "Go" },
  rs: { lang: "rust", label: "Rust" },
  rust: { lang: "rust", label: "Rust" },
  c: { lang: "c", label: "C" },
  cpp: { lang: "cpp", label: "C++" },
  "c++": { lang: "cpp", label: "C++" },
  cs: { lang: "csharp", label: "C#" },
  csharp: { lang: "csharp", label: "C#" },
  php: { lang: "php", label: "PHP" },
  rb: { lang: "ruby", label: "Ruby" },
  ruby: { lang: "ruby", label: "Ruby" },
  swift: { lang: "swift", label: "Swift" },
  dart: { lang: "dart", label: "Dart" },
  lua: { lang: "lua", label: "Lua" },
  vue: { lang: "vue", label: "Vue" },
  svelte: { lang: "svelte", label: "Svelte" },
  prisma: { lang: "prisma", label: "Prisma" },
  toml: { lang: "toml", label: "TOML" },
  ini: { lang: "ini", label: "INI" },
  env: { lang: "dotenv", label: "ENV" },
  dotenv: { lang: "dotenv", label: "ENV" },
  docker: { lang: "dockerfile", label: "Dockerfile" },
  dockerfile: { lang: "dockerfile", label: "Dockerfile" },
  diff: { lang: "diff", label: "Diff" },
  graphql: { lang: "graphql", label: "GraphQL" },
  gql: { lang: "graphql", label: "GraphQL" },
  groovy: { lang: "groovy", label: "Groovy" },
  gradle: { lang: "groovy", label: "Gradle" },
  text: { lang: "text", label: "Plain Text" },
  plaintext: { lang: "text", label: "Plain Text" },
  txt: { lang: "text", label: "Plain Text" },
};

export function resolveLanguageByHint(rawHint?: string | null): {
  lang: BundledLanguage | "text";
  label: string;
} {
  const cleaned = (rawHint || "")
    .trim()
    .toLowerCase()
    .replace(/^language-/, "")
    .split(/[\s{]/)[0];

  if (!cleaned) return { lang: "text", label: "Code" };
  const alias = LANG_HINT_ALIASES[cleaned] || EXT_TO_LANG[cleaned];
  if (alias) {
    if (alias.lang !== "text" && isBundledLanguage(alias.lang)) {
      return { lang: alias.lang, label: alias.label };
    }
    return { lang: "text", label: alias.label };
  }
  if (isBundledLanguage(cleaned)) {
    return { lang: cleaned, label: cleaned.toUpperCase() };
  }
  return { lang: "text", label: cleaned.toUpperCase() };
}

/**
 * Highlights a fenced Markdown code block using Shiki (Night Owl / One Light).
 */
export async function highlightCodeBlockLines(
  code: string,
  langHint?: string | null
): Promise<{ linesHtml: string[]; languageLabel: string }> {
  const normalized = normalizeCodeText(code);
  const resolved = resolveLanguageByHint(langHint);

  if (normalized.length === 0) {
    return { linesHtml: [], languageLabel: resolved.label };
  }

  if (normalized.length > 120_000 || resolved.lang === "text") {
    return {
      linesHtml: escapePlainCodeLines(normalized),
      languageLabel: resolved.label,
    };
  }

  try {
    const highlighter = await getShikiHighlighter();
    await ensureLanguageLoaded(highlighter, resolved.lang);

    const html = highlighter.codeToHtml(normalized, {
      lang: resolved.lang,
      themes: {
        light: SHIKI_LIGHT_THEME,
        dark: SHIKI_DARK_THEME,
      },
      defaultColor: "light",
    });

    const lines = extractShikiLines(html);
    if (lines.length > 0) {
      return { linesHtml: lines, languageLabel: resolved.label };
    }
  } catch {
    /* fallback cleanly to escaped plain text */
  }

  return {
    linesHtml: escapePlainCodeLines(normalized),
    languageLabel: resolved.label,
  };
}
