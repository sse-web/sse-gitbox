// @route-desc: Step 3 / Direct Upload — Create a single atomic Git commit from uploaded blobs or file deletions.
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getRetryAfterSeconds,
  ghFetchWithRetry,
  isRetryableGitHubError,
  isValidBranchName,
  isValidGitSha,
  isValidRepoSegment,
  readGitHubError,
  sanitizeRepoPath,
} from "@/lib/github-api";
import { CLEAN_MARKER_PATH, requireWriteGuard } from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TREE_CHUNK_SIZE = 250;

const commitSchema = z.object({
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  branch: z.string().trim().min(1).max(120),
  newBranch: z.string().trim().max(120).optional().default(""),
  message: z.string().trim().min(1, "Commit message is required.").max(4000),
  blobs: z
    .array(
      z.object({
        path: z.string().trim().min(1).max(500),
        sha: z.string().refine(isValidGitSha, "Invalid Git SHA."),
        mode: z.enum(["100644", "100755"]).optional().default("100644"),
      })
    )
    .max(10000)
    .default([]),
  deletePaths: z
    .array(z.string().trim().min(1).max(500))
    .max(5000)
    .optional()
    .default([]),
  preservePaths: z
    .array(z.string().trim().min(1).max(500))
    .max(10000)
    .optional()
    .default([]),
  replaceFolder: z.string().trim().max(400).optional().default(""),
  removeCleanMarker: z.boolean().optional().default(true),
  emptyRepoBootstrap: z
    .object({
      path: z.string().trim().min(1),
      contentBase64: z.string(),
    })
    .optional(),
});

async function errorResponseFromGitHub(res: Response, prefix?: string) {
  const retryAfterSec = getRetryAfterSeconds(res);
  const err = await readGitHubError(res);
  const retryable = isRetryableGitHubError(
    res.status,
    err,
    retryAfterSec !== null
  );
  return NextResponse.json(
    {
      error: prefix ? `${prefix}: ${err}` : err,
      retryable,
      ...(retryAfterSec !== null ? { retryAfterSec } : {}),
    },
    { status: res.status, headers: { "Cache-Control": "no-store" } }
  );
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = commitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid commit payload." },
      { status: 400 }
    );
  }

  const {
    owner,
    repo,
    branch,
    newBranch,
    message,
    blobs,
    deletePaths,
    preservePaths,
    replaceFolder,
    removeCleanMarker,
    emptyRepoBootstrap,
  } = parsed.data;

  if (
    !isValidRepoSegment(owner) ||
    !isValidRepoSegment(repo) ||
    !isValidBranchName(branch) ||
    (newBranch.trim() && !isValidBranchName(newBranch))
  ) {
    return NextResponse.json(
      { error: "Invalid repository or branch name." },
      { status: 400 }
    );
  }

  if (
    blobs.length === 0 &&
    deletePaths.length === 0 &&
    !emptyRepoBootstrap &&
    !sanitizeRepoPath(replaceFolder)
  ) {
    return NextResponse.json(
      { error: "No files or deletions included in this commit." },
      { status: 400 }
    );
  }

  const guard = await requireWriteGuard(owner, repo);
  if (!guard.ok) return guard.response;
  const token = guard.token;

  const targetBranch = newBranch.trim() || branch;

  let refRes = await ghFetchWithRetry(
    `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`,
    { token }
  );

  // Empty repo initialization via Contents API
  if ((refRes.status === 404 || refRes.status === 409) && emptyRepoBootstrap) {
    const bootPath = sanitizeRepoPath(emptyRepoBootstrap.path);
    const putRes = await ghFetchWithRetry(
      `/repos/${owner}/${repo}/contents/${bootPath
        .split("/")
        .map(encodeURIComponent)
        .join("/")}`,
      {
        method: "PUT",
        token,
        body: {
          message: blobs.length <= 1 ? message : `Initialize repository (${bootPath})`,
          content: emptyRepoBootstrap.contentBase64,
          branch,
        },
      }
    );
    if (!putRes.ok) {
      return errorResponseFromGitHub(
        putRes,
        "Failed to initialize empty repository"
      );
    }
    const putData = (await putRes.json()) as {
      commit?: { sha?: string; html_url?: string };
    };
    if (blobs.length <= 1) {
      return NextResponse.json({
        ok: true,
        branch,
        commitSha: putData.commit?.sha || "",
        commitUrl:
          putData.commit?.html_url ||
          `https://github.com/${owner}/${repo}/tree/${encodeURIComponent(branch)}`,
        filesCommitted: 1,
        filesDeleted: 0,
      });
    }
    refRes = await ghFetchWithRetry(
      `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`,
      { token }
    );
  }

  if (!refRes.ok) {
    return errorResponseFromGitHub(refRes, `Could not read branch "${branch}"`);
  }

  const refData = (await refRes.json()) as { object?: { sha?: string } };
  const parentCommitSha = refData.object?.sha;
  if (!parentCommitSha) {
    return NextResponse.json(
      { error: "Could not resolve parent commit SHA." },
      { status: 500 }
    );
  }

  const parentRes = await ghFetchWithRetry(
    `/repos/${owner}/${repo}/git/commits/${parentCommitSha}`,
    { token }
  );
  if (!parentRes.ok) {
    return errorResponseFromGitHub(parentRes);
  }
  const parentData = (await parentRes.json()) as { tree?: { sha?: string } };
  const baseTreeSha = parentData.tree?.sha;
  if (!baseTreeSha) {
    return NextResponse.json(
      { error: "Could not resolve base tree SHA." },
      { status: 500 }
    );
  }

  const uploadedPathSet = new Set<string>();
  const preservedPathSet = new Set<string>();
  for (const pp of preservePaths) {
    const cleanPreserve = sanitizeRepoPath(pp);
    if (cleanPreserve) preservedPathSet.add(cleanPreserve);
  }

  const treeEntries: Array<{
    path: string;
    mode: string;
    type: "blob";
    sha: string | null;
  }> = [];

  for (const b of blobs) {
    const cleanPath = sanitizeRepoPath(b.path);
    if (!cleanPath) continue;
    uploadedPathSet.add(cleanPath);
    treeEntries.push({
      path: cleanPath,
      mode: b.mode,
      type: "blob",
      sha: b.sha,
    });
  }

  // Inspect existing tree if we need to strip `.gitbox-clean` or replace a subfolder
  const cleanReplaceFolder = sanitizeRepoPath(replaceFolder);
  if (cleanReplaceFolder || (removeCleanMarker && blobs.length > 0)) {
    const existingTreeRes = await ghFetchWithRetry(
      `/repos/${owner}/${repo}/git/trees/${baseTreeSha}?recursive=1`,
      { token }
    );
    if (existingTreeRes.ok) {
      const existingJson = (await existingTreeRes.json()) as {
        tree?: Array<{ path?: string; type?: string }>;
      };
      const prefix = cleanReplaceFolder ? `${cleanReplaceFolder}/` : "";
      for (const item of existingJson.tree || []) {
        if (item.type !== "blob" || !item.path) continue;
        if (
          removeCleanMarker &&
          blobs.length > 0 &&
          item.path === CLEAN_MARKER_PATH &&
          !uploadedPathSet.has(CLEAN_MARKER_PATH)
        ) {
          treeEntries.push({
            path: CLEAN_MARKER_PATH,
            mode: "100644",
            type: "blob",
            sha: null,
          });
          continue;
        }
        if (
          prefix &&
          item.path.startsWith(prefix) &&
          !uploadedPathSet.has(item.path) &&
          !preservedPathSet.has(item.path)
        ) {
          treeEntries.push({
            path: item.path,
            mode: "100644",
            type: "blob",
            sha: null,
          });
        }
      }
    }
  }

  for (const dp of deletePaths) {
    const cleanDel = sanitizeRepoPath(dp);
    if (!cleanDel || uploadedPathSet.has(cleanDel)) continue;
    treeEntries.push({
      path: cleanDel,
      mode: "100644",
      type: "blob",
      sha: null,
    });
  }

  if (treeEntries.length === 0) {
    return NextResponse.json(
      { error: "All selected files are already identical to the repository — nothing changed to commit." },
      { status: 400 }
    );
  }

  // Chain Git tree creation in chunks of TREE_CHUNK_SIZE so large commits (e.g. 500–2000+ entries)
  // never hit GitHub's single-request /git/trees payload or timeout limits.
  let currentTreeSha = baseTreeSha;
  for (let i = 0; i < treeEntries.length; i += TREE_CHUNK_SIZE) {
    const chunk = treeEntries.slice(i, i + TREE_CHUNK_SIZE);
    const newTreeRes = await ghFetchWithRetry(
      `/repos/${owner}/${repo}/git/trees`,
      {
        method: "POST",
        token,
        body: {
          base_tree: currentTreeSha,
          tree: chunk,
        },
        timeoutMs: 30_000,
        maxRetries: 2,
      }
    );
    if (!newTreeRes.ok) {
      return errorResponseFromGitHub(newTreeRes, "Failed creating Git tree");
    }
    const newTreeData = (await newTreeRes.json()) as { sha?: string };
    if (!newTreeData.sha) {
      return NextResponse.json(
        { error: "GitHub did not return a new tree SHA." },
        { status: 500 }
      );
    }
    currentTreeSha = newTreeData.sha;
  }

  const newCommitRes = await ghFetchWithRetry(
    `/repos/${owner}/${repo}/git/commits`,
    {
      method: "POST",
      token,
      body: {
        message,
        tree: currentTreeSha,
        parents: [parentCommitSha],
      },
    }
  );
  if (!newCommitRes.ok) {
    return errorResponseFromGitHub(newCommitRes, "Failed creating Git commit");
  }
  const newCommitData = (await newCommitRes.json()) as {
    sha?: string;
    html_url?: string;
  };
  if (!newCommitData.sha) {
    return NextResponse.json(
      { error: "GitHub did not return a commit SHA." },
      { status: 500 }
    );
  }

  if (newBranch.trim() && newBranch.trim() !== branch) {
    const createRefRes = await ghFetchWithRetry(
      `/repos/${owner}/${repo}/git/refs`,
      {
        method: "POST",
        token,
        body: {
          ref: `refs/heads/${newBranch.trim()}`,
          sha: newCommitData.sha,
        },
      }
    );
    if (!createRefRes.ok) {
      return errorResponseFromGitHub(
        createRefRes,
        `Commit created, but could not create branch "${newBranch.trim()}"`
      );
    }
  } else {
    const updateRefRes = await ghFetchWithRetry(
      `/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`,
      {
        method: "PATCH",
        token,
        body: {
          sha: newCommitData.sha,
          force: false,
        },
      }
    );
    if (!updateRefRes.ok) {
      return errorResponseFromGitHub(
        updateRefRes,
        `Could not update branch "${branch}"`
      );
    }
  }

  return NextResponse.json(
    {
      ok: true,
      branch: targetBranch,
      commitSha: newCommitData.sha,
      commitUrl:
        newCommitData.html_url ||
        `https://github.com/${owner}/${repo}/commit/${newCommitData.sha}`,
      filesCommitted: uploadedPathSet.size,
      filesDeleted: deletePaths.length,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
