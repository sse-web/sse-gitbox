// @route-desc: List the connected user's personal and organisation GitHub repositories.
import { NextResponse } from "next/server";
import { ghFetch, readGitHubError } from "@/lib/github-api";
import { getGitHubSession } from "@/lib/github-session";
import type { GitHubRepoSummary } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getGitHubSession();
  if (!session) {
    return NextResponse.json(
      { error: "Connect your GitHub account or token first." },
      { status: 401 }
    );
  }

  const res = await ghFetch(
    "/user/repos?per_page=100&sort=pushed&direction=desc&affiliation=owner,collaborator,organization_member",
    { token: session.token }
  );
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

  const repos: GitHubRepoSummary[] = raw.map((r) => ({
    id: r.id,
    name: r.name,
    fullName: r.full_name,
    owner: r.owner?.login || r.full_name.split("/")[0] || "",
    ownerAvatar: r.owner?.avatar_url || null,
    private: Boolean(r.private),
    defaultBranch: r.default_branch || "main",
    description: r.description || null,
    htmlUrl: r.html_url || `https://github.com/${r.full_name}`,
    updatedAt: r.updated_at || new Date().toISOString(),
    pushedAt: r.pushed_at || null,
    canPush: Boolean(r.permissions?.push || r.permissions?.admin),
  }));

  return NextResponse.json(
    { repos },
    { headers: { "Cache-Control": "no-store" } }
  );
}
