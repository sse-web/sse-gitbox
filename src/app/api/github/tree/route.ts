// @route-desc: Load branches and full recursive file tree for /repo/[owner]/[repo].
import { NextResponse } from "next/server";
import {
  ghFetch,
  isValidRepoSegment,
  readGitHubError,
} from "@/lib/github-api";
import { checkRepoAppInstallation } from "@/lib/github-app";
import { isUserLoggedIn, resolveReadToken } from "@/lib/github-session";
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

  const [token, { loggedIn, githubSession }] = await Promise.all([
    resolveReadToken(),
    isUserLoggedIn(),
  ]);

  const repoRes = await ghFetch(`/repos/${owner}/${repo}`, { token });
  if (!repoRes.ok) {
    const err = await readGitHubError(repoRes);
    const hint =
      repoRes.status === 404 && !token
        ? " If this is a private repository, sign in and install the SSE GitBox GitHub App on it first."
        : "";
    return NextResponse.json(
      { error: `${err}${hint}` },
      { status: repoRes.status }
    );
  }

  const repoMeta = (await repoRes.json()) as {
    default_branch?: string;
    description?: string | null;
    private?: boolean;
    permissions?: { push?: boolean; admin?: boolean };
  };

  const defaultBranch = repoMeta.default_branch || "main";
  const branch = requestedBranch || defaultBranch;

  const canPush =
    loggedIn &&
    Boolean(githubSession?.token) &&
    Boolean(repoMeta.permissions?.push || repoMeta.permissions?.admin);

  let appInstalled = false;
  let installationManageUrl: string | null = null;
  if (loggedIn && githubSession?.token) {
    const inst = await checkRepoAppInstallation(githubSession.token, owner, repo);
    appInstalled = inst.installed;
    installationManageUrl = inst.manageUrl;
  }

  const branchesRes = await ghFetch(
    `/repos/${owner}/${repo}/branches?per_page=100`,
    { token }
  );
  let branches: string[] = [];
  if (branchesRes.ok) {
    const bJson = (await branchesRes.json()) as Array<{ name?: string }>;
    branches = bJson.map((b) => String(b.name || "")).filter(Boolean);
  }

  if (branches.length === 0) {
    const emptyPayload: RepoTreeResponse = {
      owner,
      repo,
      branch: defaultBranch,
      defaultBranch,
      description: repoMeta.description || null,
      private: Boolean(repoMeta.private),
      canPush,
      appInstalled,
      installationManageUrl,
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
    description: repoMeta.description || null,
    private: Boolean(repoMeta.private),
    canPush,
    appInstalled,
    installationManageUrl,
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
