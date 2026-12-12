export interface DiffLine {
  type: "context" | "add" | "del";
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export interface DiffHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  header: string;
  lines: DiffLine[];
}

export interface FileDiffResult {
  path: string;
  isBinary: boolean;
  truncated: boolean;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
  allLines: DiffLine[];
  unifiedPatch: string;
}

const BINARY_EXTS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "ico",
  "bmp",
  "pdf",
  "zip",
  "gz",
  "tar",
  "7z",
  "rar",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "eot",
  "mp3",
  "mp4",
  "wav",
  "mov",
  "avi",
  "webm",
  "exe",
  "dll",
  "so",
  "dylib",
  "apk",
  "wasm",
  "sqlite",
  "db",
  "bin",
]);

export function isBinaryPath(path: string): boolean {
  const name = (path.split("/").pop() || "").toLowerCase();
  const ext = name.includes(".") ? name.split(".").pop() || "" : "";
  return BINARY_EXTS.has(ext);
}

export function isProbablyBinaryBytes(bytes: Uint8Array): boolean {
  const checkLen = Math.min(bytes.length, 4096);
  for (let i = 0; i < checkLen; i++) {
    if (bytes[i] === 0) return true;
  }
  return false;
}

function splitNormalizedLines(text: string): string[] {
  if (!text) return [];
  const normalized = text.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

/**
 * Pure TypeScript Myers / LCS line-level diff engine with prefix/suffix trimming
 * and safe line-count bounds so large files stay fast on mobile browsers.
 */
function diffLineArrays(
  oldLines: string[],
  newLines: string[]
): { ops: DiffLine[]; truncated: boolean } {
  // Trim matching prefix & suffix first (dramatically reduces DP matrix size)
  let prefix = 0;
  const minLen = Math.min(oldLines.length, newLines.length);
  while (prefix < minLen && oldLines[prefix] === newLines[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < minLen - prefix &&
    oldLines[oldLines.length - 1 - suffix] ===
      newLines[newLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  const oldMid = oldLines.slice(prefix, oldLines.length - suffix);
  const newMid = newLines.slice(prefix, newLines.length - suffix);

  const ops: DiffLine[] = [];

  for (let i = 0; i < prefix; i++) {
    ops.push({
      type: "context",
      oldLine: i + 1,
      newLine: i + 1,
      text: oldLines[i],
    });
  }

  const m = oldMid.length;
  const n = newMid.length;
  let truncated = false;

  if (m === 0 && n === 0) {
    // identical
  } else if (m === 0) {
    for (let j = 0; j < n; j++) {
      ops.push({
        type: "add",
        oldLine: null,
        newLine: prefix + j + 1,
        text: newMid[j],
      });
    }
  } else if (n === 0) {
    for (let i = 0; i < m; i++) {
      ops.push({
        type: "del",
        oldLine: prefix + i + 1,
        newLine: null,
        text: oldMid[i],
      });
    }
  } else if (m * n <= 650_000) {
    // Exact LCS DP over the changed middle window
    const width = n + 1;
    const dp = new Int32Array((m + 1) * width);

    for (let i = m - 1; i >= 0; i--) {
      const rowOff = i * width;
      const nextRowOff = (i + 1) * width;
      const oi = oldMid[i];
      for (let j = n - 1; j >= 0; j--) {
        if (oi === newMid[j]) {
          dp[rowOff + j] = dp[nextRowOff + j + 1] + 1;
        } else {
          const down = dp[nextRowOff + j];
          const right = dp[rowOff + j + 1];
          dp[rowOff + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (oldMid[i] === newMid[j]) {
        ops.push({
          type: "context",
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
          text: oldMid[i],
        });
        i++;
        j++;
      } else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) {
        ops.push({
          type: "del",
          oldLine: prefix + i + 1,
          newLine: null,
          text: oldMid[i],
        });
        i++;
      } else {
        ops.push({
          type: "add",
          oldLine: null,
          newLine: prefix + j + 1,
          text: newMid[j],
        });
        j++;
      }
    }
    while (i < m) {
      ops.push({
        type: "del",
        oldLine: prefix + i + 1,
        newLine: null,
        text: oldMid[i],
      });
      i++;
    }
    while (j < n) {
      ops.push({
        type: "add",
        oldLine: null,
        newLine: prefix + j + 1,
        text: newMid[j],
      });
      j++;
    }
  } else {
    // Fast bounded fallback for massive diffs (>650k cell matrix)
    truncated = true;
    const MAX_CAP = 400;
    for (let i = 0; i < Math.min(m, MAX_CAP); i++) {
      ops.push({
        type: "del",
        oldLine: prefix + i + 1,
        newLine: null,
        text: oldMid[i],
      });
    }
    for (let j = 0; j < Math.min(n, MAX_CAP); j++) {
      ops.push({
        type: "add",
        oldLine: null,
        newLine: prefix + j + 1,
        text: newMid[j],
      });
    }
  }

  for (let k = 0; k < suffix; k++) {
    const oldIdx = oldLines.length - suffix + k;
    const newIdx = newLines.length - suffix + k;
    ops.push({
      type: "context",
      oldLine: oldIdx + 1,
      newLine: newIdx + 1,
      text: oldLines[oldIdx],
    });
  }

  return { ops, truncated };
}

function groupIntoHunks(ops: DiffLine[], contextLines: number): DiffHunk[] {
  const changeIndices: number[] = [];
  for (let i = 0; i < ops.length; i++) {
    if (ops[i].type !== "context") changeIndices.push(i);
  }
  if (changeIndices.length === 0) return [];

  const ranges: Array<[number, number]> = [];
  let start = Math.max(0, changeIndices[0] - contextLines);
  let end = Math.min(ops.length - 1, changeIndices[0] + contextLines);

  for (let k = 1; k < changeIndices.length; k++) {
    const nextStart = Math.max(0, changeIndices[k] - contextLines);
    const nextEnd = Math.min(ops.length - 1, changeIndices[k] + contextLines);
    if (nextStart <= end + 1) {
      end = Math.max(end, nextEnd);
    } else {
      ranges.push([start, end]);
      start = nextStart;
      end = nextEnd;
    }
  }
  ranges.push([start, end]);

  return ranges.map(([rStart, rEnd]) => {
    const slice = ops.slice(rStart, rEnd + 1);
    const firstOld = slice.find((l) => l.oldLine !== null)?.oldLine ?? 0;
    const firstNew = slice.find((l) => l.newLine !== null)?.newLine ?? 0;
    const oldCount = slice.filter((l) => l.type !== "add").length;
    const newCount = slice.filter((l) => l.type !== "del").length;
    const oldStart = oldCount === 0 ? Math.max(0, firstOld) : firstOld;
    const newStart = newCount === 0 ? Math.max(0, firstNew) : firstNew;
    const header = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`;
    return { oldStart, oldCount, newStart, newCount, header, lines: slice };
  });
}

export function computeUnifiedDiff(params: {
  path: string;
  oldText: string | null;
  newText: string;
  contextLines?: number;
  maxPatchChars?: number;
}): FileDiffResult {
  const contextLines = params.contextLines ?? 3;
  const maxPatchChars = params.maxPatchChars ?? 2200;

  if (
    isBinaryPath(params.path) ||
    params.newText.slice(0, 512).includes("\u0000") ||
    (params.oldText && params.oldText.slice(0, 512).includes("\u0000"))
  ) {
    return {
      path: params.path,
      isBinary: true,
      truncated: false,
      additions: 0,
      deletions: 0,
      hunks: [],
      allLines: [],
      unifiedPatch: `Binary file ${params.path} changed`,
    };
  }

  const oldLines = params.oldText !== null ? splitNormalizedLines(params.oldText) : [];
  const newLines = splitNormalizedLines(params.newText);
  const { ops, truncated } = diffLineArrays(oldLines, newLines);

  let additions = 0;
  let deletions = 0;
  for (const op of ops) {
    if (op.type === "add") additions++;
    else if (op.type === "del") deletions++;
  }

  const hunks = groupIntoHunks(ops, contextLines);

  const patchLines: string[] = [
    `--- ${params.oldText === null ? "/dev/null" : `a/${params.path}`}`,
    `+++ b/${params.path}`,
  ];
  let patchChars = patchLines.join("\n").length;

  for (const hunk of hunks) {
    if (patchChars + hunk.header.length + 2 > maxPatchChars) break;
    patchLines.push(hunk.header);
    patchChars += hunk.header.length + 1;
    for (const line of hunk.lines) {
      const prefix =
        line.type === "add" ? "+" : line.type === "del" ? "-" : " ";
      const formatted = `${prefix}${line.text}`;
      if (patchChars + formatted.length + 1 > maxPatchChars) {
        patchLines.push("... (diff truncated)");
        patchChars = maxPatchChars + 1;
        break;
      }
      patchLines.push(formatted);
      patchChars += formatted.length + 1;
    }
    if (patchChars > maxPatchChars) break;
  }

  return {
    path: params.path,
    isBinary: false,
    truncated,
    additions,
    deletions,
    hunks,
    allLines: ops,
    unifiedPatch: patchLines.join("\n"),
  };
}

export async function fetchRemoteBlobText(params: {
  owner: string;
  repo: string;
  sha: string;
  cache?: Map<string, string | null>;
}): Promise<string | null> {
  const key = `${params.owner}/${params.repo}:${params.sha}`;
  if (params.cache && params.cache.has(key)) {
    return params.cache.get(key) ?? null;
  }

  try {
    const res = await fetch(
      `/api/github/blob?owner=${encodeURIComponent(
        params.owner
      )}&repo=${encodeURIComponent(params.repo)}&sha=${encodeURIComponent(
        params.sha
      )}`,
      { credentials: "include" }
    );
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (isProbablyBinaryBytes(bytes)) {
      params.cache?.set(key, null);
      return null;
    }
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    params.cache?.set(key, text);
    return text;
  } catch {
    return null;
  }
}
