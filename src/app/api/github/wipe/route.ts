// @route-desc: Step 2 — Delete all files (or a target folder) on a branch and push a clean delete commit.
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ghFetch,
  isValidBranchName,
  isValidRepoSegment,
  readGitHubError,
  sanitizeRepoPath,
} from "@/lib/github-api";
import { CLEAN_MARKER_PATH, requireWriteGuard } from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const wipeSchema = z.object({
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  branch: z.string().trim().min(1).max(120),
  targetFolder: z.string().trim().max(400).optional().default(""),
  keepPrefixes: z.array(z.string().trim().max(200)).max(20).optional().default([]),
  message: z
    .string()
    .trim()
    .min(1)
    .max(4000)
    .default("chore: clear existing files on sse-gitbox before upload"),
});

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = wipeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid wipe payload." },
      { status: 400 }
    );
  }

  const { owner, repo, branch, targetFolder, keepPrefixes, message } = parsed.data;
  if (
    !isValidRepoSegment(owner) ||
    !isValidRepoSegment(repo) ||
    !isValidBranchName(branch)
  ) {
    return NextResponse.json(
      { error: "Invalid repository or branch name." },
      { status: 400 }
    );
  }

  const guard = await requireWriteGuard(owner, repo);
  if (!guard.ok) return guard.response;
  const token = guard.token;

  // 1. Read branch head commit
  const refRes = await ghFetch(
    `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`,
    { token }
  );
  if (!refRes.ok) {
    const err = await readGitHubError(refRes);
    return NextResponse.json(
      { error: `Branch "${branch}" not found. Run Step 1 first. (${err})` },
      { status: refRes.status }
    );
  }
  const refData = (await refRes.json()) as { object?: { sha?: string } };
  const parentSha = refData.object?.sha;
  if (!parentSha) {
    return NextResponse.json(
      { error: "Could not resolve parent commit SHA." },
      { status: 500 }
    );
  }

  const commitRes = await ghFetch(
    `/repos/${owner}/${repo}/git/commits/${parentSha}`,
    { token }
  );
  if (!commitRes.ok) {
    const err = await readGitHubError(commitRes);
    return NextResponse.json({ error: err }, { status: commitRes.status });
  }
  const commitData = (await commitRes.json()) as { tree?: { sha?: string } };
  const baseTreeSha = commitData.tree?.sha;
  if (!baseTreeSha) {
    return NextResponse.json(
      { error: "Could not resolve base tree SHA." },
      { status: 500 }
    );
  }

  // 2. Fetch all blobs currently in the branch tree
  const treeRes = await ghFetch(
    `/repos/${owner}/${repo}/git/trees/${baseTreeSha}?recursive=1`,
    { token }
  );
  if (!treeRes.ok) {
    const err = await readGitHubError(treeRes);
    return NextResponse.json({ error: err }, { status: treeRes.status });
  }
  const treeJson = (await treeRes.json()) as {
    tree?: Array<{ path?: string; type?: string; sha?: string; mode?: string }>;
  };

  const allBlobs = (treeJson.tree || []).filter(
    (it) => it.type === "blob" && Boolean(it.path) && Boolean(it.sha)
  );

  const cleanFolder = sanitizeRepoPath(targetFolder);
  const folderPrefix = cleanFolder ? `${cleanFolder}/` : "";
  const cleanedKeeps = keepPrefixes
    .map((p) => sanitizeRepoPath(p))
    .filter(Boolean);

  const keptEntries: Array<{
    path: string;
    mode: string;
    type: "blob";
    sha: string;
  }> = [];
  let deletedCount = 0;

  for (const b of allBlobs) {
    const p = String(b.path);
    const inTargetScope = !folderPrefix || p.startsWith(folderPrefix);
    const matchesKeep = cleanedKeeps.some(
      (k) => p === k || p.startsWith(`${k}/`)
    );

    if (!inTargetScope || matchesKeep) {
      keptEntries.push({
        path: p,
        mode: String(b.mode || "100644"),
        type: "blob",
        sha: String(b.sha),
      });
    } else {
      deletedCount += 1;
    }
  }

  if (deletedCount === 0) {
    return NextResponse.json({
      ok: true,
      alreadyClean: true,
      branch,
      deletedCount: 0,
      commitSha: parentSha,
      commitUrl: `https://github.com/${owner}/${repo}/commit/${parentSha}`,
    });
  }

  // GitHub's POST /git/trees rejects a 0-item tree with 422.
  // If deleting ALL files leaves 0 entries, place a tiny `.gitbox-clean` marker
  // that Step 3 automatically removes when the fresh files are committed!
  let usedCleanMarker = false;
  if (keptEntries.length === 0) {
    const markerBlobRes = await ghFetch(`/repos/${owner}/${repo}/git/blobs`, {
      method: "POST",
      token,
      body: {
        content: `Cleared by SSE GitBox on ${new Date().toISOString()} — ready for fresh upload.\n`,
        encoding: "utf-8",
      },
    });
    if (!markerBlobRes.ok) {
      const err = await readGitHubError(markerBlobRes);
      return NextResponse.json(
        { error: `Could not create clean marker blob: ${err}` },
        { status: markerBlobRes.status }
      );
    }
    const markerData = (await markerBlobRes.json()) as { sha?: string };
    if (!markerData.sha) {
      return NextResponse.json(
        { error: "GitHub did not return clean marker SHA." },
        { status: 500 }
      );
    }
    keptEntries.push({
      path: CLEAN_MARKER_PATH,
      mode: "100644",
      type: "blob",
      sha: markerData.sha,
    });
    usedCleanMarker = true;
  }

  // 3. Create brand-new tree (WITHOUT base_tree so every omitted blob is deleted!)
  const newTreeRes = await ghFetch(`/repos/${owner}/${repo}/git/trees`, {
    method: "POST",
    token,
    body: { tree: keptEntries },
    timeoutMs: 30_000,
  });
  if (!newTreeRes.ok) {
    const err = await readGitHubError(newTreeRes);
    return NextResponse.json(
      { error: `Failed creating clean Git tree: ${err}` },
      { status: newTreeRes.status }
    );
  }
  const newTreeData = (await newTreeRes.json()) as { sha?: string };
  if (!newTreeData.sha) {
    return NextResponse.json(
      { error: "GitHub did not return new tree SHA." },
      { status: 500 }
    );
  }

  // 4. Create the delete commit
  const newCommitRes = await ghFetch(`/repos/${owner}/${repo}/git/commits`, {
    method: "POST",
    token,
    body: {
      message,
      tree: newTreeData.sha,
      parents: [parentSha],
    },
  });
  if (!newCommitRes.ok) {
    const err = await readGitHubError(newCommitRes);
    return NextResponse.json(
      { error: `Failed creating delete commit: ${err}` },
      { status: newCommitRes.status }
    );
  }
  const newCommitData = (await newCommitRes.json()) as {
    sha?: string;
    html_url?: string;
  };
  if (!newCommitData.sha) {
    return NextResponse.json(
      { error: "GitHub did not return delete commit SHA." },
      { status: 500 }
    );
  }

  // 5. Move branch pointer to the delete commit
  const updateRefRes = await ghFetch(
    `/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branch)}`,
    {
      method: "PATCH",
      token,
      body: { sha: newCommitData.sha, force: false },
    }
  );
  if (!updateRefRes.ok) {
    const err = await readGitHubError(updateRefRes);
    return NextResponse.json(
      { error: `Could not push delete commit to "${branch}": ${err}` },
      { status: updateRefRes.status }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      branch,
      deletedCount,
      keptCount: usedCleanMarker ? 0 : keptEntries.length,
      usedCleanMarker,
      commitSha: newCommitData.sha,
      commitUrl:
        newCommitData.html_url ||
        `https://github.com/${owner}/${repo}/commit/${newCommitData.sha}`,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
