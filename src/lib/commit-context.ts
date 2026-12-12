import type { CommitCodeSnippet } from "@/lib/ai-commit";
import {
  computeUnifiedDiff,
  fetchRemoteBlobText,
  isBinaryPath,
} from "@/lib/git-diff";
import type {
  CommitCoAuthor,
  GitTreeItem,
  StagedUploadFile,
} from "@/lib/types";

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

export function formatCoAuthorTrailers(
  coAuthors?: CommitCoAuthor[] | null
): string {
  if (!Array.isArray(coAuthors) || coAuthors.length === 0) return "";
  const seen = new Set<string>();
  const lines: string[] = [];

  for (const ca of coAuthors) {
    const name = String(ca?.name || "")
      .replace(/[\r\n<>]+/g, " ")
      .trim();
    const email = String(ca?.email || "")
      .replace(/[\r\n<>\s]+/g, "")
      .trim();
    if (!name || !email || !email.includes("@")) continue;
    const key = `${name.toLowerCase()}|${email.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push(`Co-authored-by: ${name} <${email}>`);
  }

  return lines.join("\n");
}

export function combineCommitMessage(
  title: string,
  description: string,
  fallbackTitle: string,
  coAuthors?: CommitCoAuthor[] | null
): string {
  const cleanTitle = title.trim() || fallbackTitle;
  const cleanDesc = description.trim();
  const trailers = formatCoAuthorTrailers(coAuthors);

  const parts: string[] = [cleanTitle];
  if (cleanDesc) parts.push(cleanDesc);
  if (trailers) parts.push(trailers);
  return parts.join("\n\n");
}

function isReadableTextFile(path: string, size: number): boolean {
  if (size <= 0 || size > 240_000) return false;
  if (isBinaryPath(path)) return false;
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
  owner?: string;
  repo?: string;
  blobTextCache?: Map<string, string | null>;
}): Promise<{
  addedPaths: string[];
  modifiedPaths: string[];
  snippets: CommitCodeSnippet[];
  totalAdditions: number;
  totalDeletions: number;
}> {
  const existingShaByPath = new Map<string, string>();
  if (!params.treatAllAsNew) {
    for (const item of params.existingItems) {
      if (item.type === "blob" && item.path) {
        existingShaByPath.set(item.path, item.sha);
      }
    }
  }

  const addedPaths: string[] = [];
  const modifiedPaths: string[] = [];
  const candidates: Array<{
    path: string;
    status: "added" | "modified";
    file: File | Blob;
    existingSha?: string;
  }> = [];

  for (const sf of params.stagedFiles) {
    if (!sf.included) continue;
    if (!params.treatAllAsNew && sf.diffStatus === "unchanged") continue;
    const finalPath = params.resolvePath(sf.relativePath);
    const existingSha = sf.existingSha || existingShaByPath.get(finalPath);
    const status: "added" | "modified" =
      sf.diffStatus === "new"
        ? "added"
        : sf.diffStatus === "modified"
          ? "modified"
          : existingSha
            ? "modified"
            : "added";
    if (status === "added") addedPaths.push(finalPath);
    else modifiedPaths.push(finalPath);

    if (isReadableTextFile(finalPath, sf.size)) {
      candidates.push({
        path: finalPath,
        status,
        file: sf.file,
        existingSha: status === "modified" ? existingSha : undefined,
      });
    }
  }

  // Prefer modified files with real diffs + high-signal app files
  candidates.sort((a, b) => {
    const prioDiff = snippetPriority(a.path) - snippetPriority(b.path);
    if (prioDiff !== 0) return prioDiff;
    if (a.status !== b.status) return a.status === "modified" ? -1 : 1;
    return a.path.localeCompare(b.path);
  });

  const topCandidates = candidates.slice(0, 8);

  // Fetch existing remote blobs in parallel for modified files so we can compute exact unified git diffs
  const remoteTexts = await Promise.all(
    topCandidates.map(async (cand) => {
      if (
        cand.status === "modified" &&
        cand.existingSha &&
        params.owner &&
        params.repo
      ) {
        return fetchRemoteBlobText({
          owner: params.owner,
          repo: params.repo,
          sha: cand.existingSha,
          cache: params.blobTextCache,
        });
      }
      return null;
    })
  );

  const snippets: CommitCodeSnippet[] = [];
  let totalChars = 0;
  let totalAdditions = 0;
  let totalDeletions = 0;
  const MAX_TOTAL_CHARS = 12_000;

  for (let i = 0; i < topCandidates.length; i++) {
    if (totalChars >= MAX_TOTAL_CHARS) break;
    const cand = topCandidates[i];
    const oldText = remoteTexts[i];

    try {
      const rawNew = await cand.file.text();
      if (rawNew.slice(0, 256).includes("\u0000")) continue;
      const budget = Math.min(2000, MAX_TOTAL_CHARS - totalChars);

      if (cand.status === "modified" && oldText !== null) {
        const diff = computeUnifiedDiff({
          path: cand.path,
          oldText,
          newText: rawNew,
          contextLines: 2,
          maxPatchChars: budget,
        });
        totalAdditions += diff.additions;
        totalDeletions += diff.deletions;

        const patch = diff.unifiedPatch.trim();
        if (!patch) continue;
        snippets.push({
          path: cand.path,
          status: "modified",
          content: patch,
          isDiff: true,
          additions: diff.additions,
          deletions: diff.deletions,
        });
        totalChars += patch.length;
      } else {
        const lineCount = rawNew.replace(/\r\n/g, "\n").split("\n").length;
        if (cand.status === "added") {
          totalAdditions += lineCount;
        }
        const excerpt = rawNew.slice(0, Math.min(1400, budget)).trim();
        if (!excerpt) continue;
        snippets.push({
          path: cand.path,
          status: cand.status,
          content: excerpt,
          isDiff: false,
          additions: cand.status === "added" ? lineCount : undefined,
          deletions: cand.status === "added" ? 0 : undefined,
        });
        totalChars += excerpt.length;
      }
    } catch {
      /* skip unreadable file */
    }
  }

  return {
    addedPaths: addedPaths.slice(0, 200),
    modifiedPaths: modifiedPaths.slice(0, 200),
    snippets,
    totalAdditions,
    totalDeletions,
  };
}
