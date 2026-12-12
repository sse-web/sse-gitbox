import type { CommitCodeSnippet } from "@/lib/ai-commit";
import type { GitTreeItem, StagedUploadFile } from "@/lib/types";

const SKIP_SNIPPET_FILENAMES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lock",
  "bun.lockb",
  "cargo.lock",
  "poetry.lock",
  "composer.lock",
  "gemfile.lock",
]);

const TEXT_EXTENSIONS = new Set([
  "ts",
  "tsx",
  "mts",
  "cts",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "py",
  "json",
  "jsonc",
  "md",
  "mdx",
  "yml",
  "yaml",
  "css",
  "scss",
  "html",
  "xml",
  "svg",
  "sql",
  "sh",
  "bash",
  "toml",
  "ini",
  "env",
  "example",
  "txt",
  "go",
  "rs",
  "java",
  "kt",
  "c",
  "h",
  "cpp",
  "cs",
  "php",
  "rb",
  "swift",
  "dart",
  "prisma",
  "graphql",
  "dockerfile",
]);

export function combineCommitMessage(
  title: string,
  description: string,
  fallbackTitle: string
): string {
  const cleanTitle = title.trim() || fallbackTitle;
  const cleanDesc = description.trim();
  return cleanDesc ? `${cleanTitle}\n\n${cleanDesc}` : cleanTitle;
}

function isReadableTextFile(path: string, size: number): boolean {
  if (size <= 0 || size > 180_000) return false;
  const name = (path.split("/").pop() || "").toLowerCase();
  if (SKIP_SNIPPET_FILENAMES.has(name)) return false;
  if (
    name === "dockerfile" ||
    name === "makefile" ||
    name.startsWith(".env") ||
    name === ".gitignore"
  ) {
    return true;
  }
  const ext = name.includes(".") ? name.split(".").pop() || "" : "";
  return TEXT_EXTENSIONS.has(ext);
}

function snippetPriority(path: string): number {
  const lower = path.toLowerCase();
  if (lower === "package.json") return 0;
  if (lower === "changelog.md") return 1;
  if (lower === "readme.md") return 2;
  if (lower.startsWith("src/app/api/")) return 3;
  if (lower.startsWith("src/components/")) return 4;
  if (lower.startsWith("src/lib/")) return 5;
  if (lower.startsWith("src/")) return 6;
  return 7;
}

export async function extractStagedUploadContext(params: {
  stagedFiles: StagedUploadFile[];
  existingItems: GitTreeItem[];
  resolvePath: (relPath: string) => string;
  treatAllAsNew?: boolean;
}): Promise<{
  addedPaths: string[];
  modifiedPaths: string[];
  snippets: CommitCodeSnippet[];
}> {
  const existingSet = new Set(
    params.treatAllAsNew
      ? []
      : params.existingItems
          .filter((i) => i.type === "blob")
          .map((i) => i.path)
  );

  const addedPaths: string[] = [];
  const modifiedPaths: string[] = [];
  const candidates: Array<{
    path: string;
    status: "added" | "modified";
    file: File | Blob;
  }> = [];

  for (const sf of params.stagedFiles) {
    if (!sf.included) continue;
    if (!params.treatAllAsNew && sf.diffStatus === "unchanged") continue;
    const finalPath = params.resolvePath(sf.relativePath);
    const status: "added" | "modified" =
      sf.diffStatus === "new"
        ? "added"
        : sf.diffStatus === "modified"
          ? "modified"
          : existingSet.has(finalPath)
            ? "modified"
            : "added";
    if (status === "added") addedPaths.push(finalPath);
    else modifiedPaths.push(finalPath);

    if (isReadableTextFile(finalPath, sf.size)) {
      candidates.push({ path: finalPath, status, file: sf.file });
    }
  }

  candidates.sort((a, b) => snippetPriority(a.path) - snippetPriority(b.path));

  const snippets: CommitCodeSnippet[] = [];
  let totalChars = 0;
  const MAX_TOTAL_CHARS = 9500;

  for (const cand of candidates.slice(0, 8)) {
    if (totalChars >= MAX_TOTAL_CHARS) break;
    try {
      const raw = await cand.file.text();
      if (raw.slice(0, 256).includes("\u0000")) continue;
      const budget = Math.min(1400, MAX_TOTAL_CHARS - totalChars);
      const excerpt = raw.slice(0, budget).trim();
      if (!excerpt) continue;
      snippets.push({
        path: cand.path,
        status: cand.status,
        content: excerpt,
      });
      totalChars += excerpt.length;
    } catch {
      /* skip unreadable file */
    }
  }

  return {
    addedPaths: addedPaths.slice(0, 200),
    modifiedPaths: modifiedPaths.slice(0, 200),
    snippets,
  };
}
