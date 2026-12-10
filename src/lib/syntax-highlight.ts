import hljs from "highlight.js/lib/common";

const EXT_TO_LANG: Record<string, { lang: string; label: string }> = {
  py: { lang: "python", label: "Python" },
  pyw: { lang: "python", label: "Python" },
  ts: { lang: "typescript", label: "TypeScript" },
  tsx: { lang: "typescript", label: "TSX" },
  mts: { lang: "typescript", label: "TypeScript" },
  cts: { lang: "typescript", label: "TypeScript" },
  js: { lang: "javascript", label: "JavaScript" },
  jsx: { lang: "javascript", label: "JSX" },
  mjs: { lang: "javascript", label: "JavaScript" },
  cjs: { lang: "javascript", label: "JavaScript" },
  json: { lang: "json", label: "JSON" },
  jsonc: { lang: "json", label: "JSON" },
  yml: { lang: "yaml", label: "YAML" },
  yaml: { lang: "yaml", label: "YAML" },
  md: { lang: "markdown", label: "Markdown" },
  mdx: { lang: "markdown", label: "MDX" },
  html: { lang: "xml", label: "HTML" },
  htm: { lang: "xml", label: "HTML" },
  xml: { lang: "xml", label: "XML" },
  svg: { lang: "xml", label: "SVG" },
  css: { lang: "css", label: "CSS" },
  scss: { lang: "scss", label: "SCSS" },
  less: { lang: "less", label: "LESS" },
  sh: { lang: "bash", label: "Shell" },
  bash: { lang: "bash", label: "Bash" },
  zsh: { lang: "bash", label: "Zsh" },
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
  ini: { lang: "ini", label: "INI" },
  toml: { lang: "ini", label: "TOML" },
  env: { lang: "bash", label: "ENV" },
  dockerfile: { lang: "dockerfile", label: "Dockerfile" },
  makefile: { lang: "makefile", label: "Makefile" },
  diff: { lang: "diff", label: "Diff" },
  patch: { lang: "diff", label: "Patch" },
  graphql: { lang: "graphql", label: "GraphQL" },
  gql: { lang: "graphql", label: "GraphQL" },
  txt: { lang: "plaintext", label: "Plain Text" },
};

export function detectLanguageFromPath(filePath: string): {
  lang: string | null;
  label: string;
} {
  const filename = (filePath.split("/").pop() || "").toLowerCase();
  if (filename === "dockerfile") return { lang: "dockerfile", label: "Dockerfile" };
  if (filename === "makefile") return { lang: "makefile", label: "Makefile" };
  if (filename.startsWith(".env")) return { lang: "bash", label: "ENV" };
  if (filename === ".gitignore" || filename === ".dockerignore") {
    return { lang: "plaintext", label: "Ignore Rules" };
  }

  const ext = filename.includes(".") ? filename.split(".").pop() || "" : "";
  const hit = EXT_TO_LANG[ext];
  if (hit) return hit;
  return { lang: null, label: ext ? ext.toUpperCase() : "Text" };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Splits highlight.js HTML across newlines while balancing open `<span>` tags
 * on every line so multi-line strings, Python docstrings, and block comments
 * keep their exact syntax color on every single line-numbered row.
 */
function splitHighlightedHtmlByLines(html: string): string[] {
  const rawLines = html.split("\n");
  const openTags: string[] = [];
  const result: string[] = [];
  const tagRe = /<\/?span\b[^>]*>/gi;

  for (const rawLine of rawLines) {
    const prefix = openTags.join("");
    let match: RegExpExecArray | null;
    tagRe.lastIndex = 0;

    while ((match = tagRe.exec(rawLine)) !== null) {
      const tag = match[0];
      if (tag.startsWith("</")) {
        openTags.pop();
      } else {
        openTags.push(tag);
      }
    }

    const suffix = "</span>".repeat(openTags.length);
    result.push(`${prefix}${rawLine}${suffix}`);
  }

  return result;
}

export function highlightCodeLines(
  code: string,
  filePath: string
): { linesHtml: string[]; languageLabel: string } {
  const normalized = code.replace(/\r\n/g, "\n");
  const detected = detectLanguageFromPath(filePath);

  // Skip heavy AST highlighting on huge files (> 250 KB) to keep mobile UI instant
  if (normalized.length > 250_000 || detected.lang === "plaintext") {
    return {
      linesHtml: normalized.split("\n").map(escapeHtml),
      languageLabel: detected.label,
    };
  }

  try {
    let highlighted = "";
    if (detected.lang && hljs.getLanguage(detected.lang)) {
      highlighted = hljs.highlight(normalized, {
        language: detected.lang,
        ignoreIllegals: true,
      }).value;
    } else {
      const auto = hljs.highlightAuto(normalized);
      highlighted = auto.value;
    }
    return {
      linesHtml: splitHighlightedHtmlByLines(highlighted),
      languageLabel: detected.label,
    };
  } catch {
    return {
      linesHtml: normalized.split("\n").map(escapeHtml),
      languageLabel: detected.label,
    };
  }
}
