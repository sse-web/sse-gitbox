// @route-desc: List the logged-in user's personal and organisation repositories with write-allowlist status.
import { NextResponse } from "next/server";
import { ghFetch, readGitHubError } from "@/lib/github-api";
import {
  getRepoAccessPolicy,
  isRepoAllowedByPolicy,
  isUserLoggedIn,
} from "@/lib/github-session";
import type { GitHubRepoSummary } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { loggedIn, githubSession } = await isUserLoggedIn();
  if (!loggedIn || !githubSession?.token) {
    return NextResponse.json(
      { error: "Sign in and connect GitHub to list your repositories." },
      { status: 401 }
    );
  }

  const [res, policy] = await Promise.all([
    ghFetch(
      "/user/repos?per_page=100&sort=pushed&direction=desc&affiliation=owner,collaborator,organization_member",
      { token: githubSession.token }
    ),
    getRepoAccessPolicy(),
  ]);

  if (!res.ok) {
    const msg = await readGitHubError(res);
    return NextResponse.json({ error: msg }, { status: res.status });
  }

  const raw = (await res.json()) as Array<{
    id: number;
    name: string;
    full_name: string;
    owner?: { login?: string; avatar_url?: string | null };
    private?: boolean;
    default_branch?: string;
    description?: string | null;
    html_url?: string;
    updated_at?: string;
    pushed_at?: string | null;
    permissions?: { push?: boolean; admin?: boolean };
  }>;

  const repos: GitHubRepoSummary[] = raw.map((r) => {
    const owner = r.owner?.login || r.full_name.split("/")[0] || "";
    const canPush = Boolean(r.permissions?.push || r.permissions?.admin);
    return {
      id: r.id,
      name: r.name,
      fullName: r.full_name,
      owner,
      ownerAvatar: r.owner?.avatar_url || null,
      private: Boolean(r.private),
      defaultBranch: r.default_branch || "main",
      description: r.description || null,
      htmlUrl: r.html_url || `https://github.com/${r.full_name}`,
      updatedAt: r.updated_at || new Date().toISOString(),
      pushedAt: r.pushed_at || null,
      canPush,
      writeAllowed: canPush && isRepoAllowedByPolicy(policy, owner, r.name),
    };
  });

  return NextResponse.json(
    { repos, policy },
    { headers: { "Cache-Control": "no-store" } }
  );
}
