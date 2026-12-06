// @route-desc: Load a GitHub repository's branches and full recursive file/folder tree.
import { NextResponse } from "next/server";
import {
  ghFetch,
  isValidRepoSegment,
  readGitHubError,
} from "@/lib/github-api";
import { resolveReadToken } from "@/lib/github-session";
import type { GitTreeItem, RepoTreeResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const owner = (searchParams.get("owner") || "").trim();
  const repo = (searchParams.get("repo") || "").trim();
  const requestedBranch = (searchParams.get("branch") || "").trim();

  if (!isValidRepoSegment(owner) || !isValidRepoSegment(repo)) {
    return NextResponse.json(
      { error: "Valid GitHub owner and repository name are required." },
      { status: 400 }
    );
  }

  const token = await resolveReadToken();

  // 1. Fetch repository metadata
  const repoRes = await ghFetch(`/repos/${owner}/${repo}`, { token });
  if (!repoRes.ok) {
    const err = await readGitHubError(repoRes);
    const hint =
      repoRes.status === 404 && !token
        ? " If this is a private repo, connect your GitHub account or token first."
        : "";
    return NextResponse.json(
      { error: `${err}${hint}` },
      { status: repoRes.status }
    );
  }

  const repoMeta = (await repoRes.json()) as {
    default_branch?: string;
    private?: boolean;
    permissions?: { push?: boolean; admin?: boolean };
  };

  const defaultBranch = repoMeta.default_branch || "main";
  const branch = requestedBranch || defaultBranch;

  // 2. Fetch branches list (up to 100)
  const branchesRes = await ghFetch(
    `/repos/${owner}/${repo}/branches?per_page=100`,
    { token }
  );
  let branches: string[] = [];
  if (branchesRes.ok) {
    const bJson = (await branchesRes.json()) as Array<{ name?: string }>;
    branches = bJson.map((b) => String(b.name || "")).filter(Boolean);
  }

  // Empty repository case (0 commits / 0 branches)
  if (branches.length === 0) {
    const emptyPayload: RepoTreeResponse = {
      owner,
      repo,
      branch: defaultBranch,
      defaultBranch,
      private: Boolean(repoMeta.private),
      canPush: Boolean(repoMeta.permissions?.push || repoMeta.permissions?.admin),
      truncated: false,
      commitSha: null,
      emptyRepo: true,
      branches: [defaultBranch],
      items: [],
    };
    return NextResponse.json(emptyPayload, {
      headers: { "Cache-Control": "no-store" },
    });
  }

  const activeBranch = branches.includes(branch) ? branch : defaultBranch;

  // 3. Fetch branch head commit SHA
  const branchRes = await ghFetch(
    `/repos/${owner}/${repo}/branches/${encodeURIComponent(activeBranch)}`,
    { token }
  );
  if (!branchRes.ok) {
    const err = await readGitHubError(branchRes);
    return NextResponse.json({ error: err }, { status: branchRes.status });
  }
  const branchData = (await branchRes.json()) as {
    commit?: { sha?: string; commit?: { tree?: { sha?: string } } };
  };
  const commitSha = branchData.commit?.sha || null;
  const treeSha = branchData.commit?.commit?.tree?.sha || commitSha;

  if (!treeSha) {
    return NextResponse.json(
      { error: "Could not resolve Git tree SHA for this branch." },
      { status: 500 }
    );
  }

  // 4. Fetch full recursive tree
  const treeRes = await ghFetch(
    `/repos/${owner}/${repo}/git/trees/${encodeURIComponent(treeSha)}?recursive=1`,
    { token }
  );
  if (!treeRes.ok) {
    const err = await readGitHubError(treeRes);
    return NextResponse.json({ error: err }, { status: treeRes.status });
  }

  const treeJson = (await treeRes.json()) as {
    truncated?: boolean;
    tree?: Array<{
      path?: string;
      type?: string;
      sha?: string;
      size?: number;
      mode?: string;
    }>;
  };

  const items: GitTreeItem[] = (treeJson.tree || [])
    .filter((it) => (it.type === "blob" || it.type === "tree") && Boolean(it.path))
    .map((it) => ({
      path: String(it.path),
      type: it.type === "tree" ? "tree" : "blob",
      sha: String(it.sha || ""),
      size: Number(it.size || 0),
      mode: String(it.mode || (it.type === "tree" ? "040000" : "100644")),
    }));

  const payload: RepoTreeResponse = {
    owner,
    repo,
    branch: activeBranch,
    defaultBranch,
    private: Boolean(repoMeta.private),
    canPush: Boolean(repoMeta.permissions?.push || repoMeta.permissions?.admin),
    truncated: Boolean(treeJson.truncated),
    commitSha,
    emptyRepo: false,
    branches,
    items,
  };

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store" },
  });
}
