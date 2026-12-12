// @route-desc: Fetch all repositories for a GitHub organization or user (public + authorized private repos).
import { NextResponse } from "next/server";
import {
  ghFetch,
  isValidRepoSegment,
  readGitHubError,
} from "@/lib/github-api";
import {
  fetchUserInstalledRepositories,
  getGitHubAppInstallUrl,
} from "@/lib/github-app";
import { isUserLoggedIn, resolveReadToken } from "@/lib/github-session";
import type {
  OwnerProfileSummary,
  OwnerRepoSummary,
  OwnerReposResponse,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RawGhRepo {
  id?: number;
  name?: string;
  full_name?: string;
  private?: boolean;
  archived?: boolean;
  fork?: boolean;
  default_branch?: string;
  description?: string | null;
  language?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  html_url?: string;
  updated_at?: string;
  pushed_at?: string | null;
  permissions?: { push?: boolean; admin?: boolean };
  owner?: { login?: string; avatar_url?: string | null };
}

function normalizeBlogUrl(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ username: string }> }
) {
  const { username: rawUsername } = await context.params;
  const username = decodeURIComponent(rawUsername || "")
    .trim()
    .replace(/^@+/, "");

  if (!isValidRepoSegment(username)) {
    return NextResponse.json(
      { error: "Valid GitHub username or organization name is required." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const [token, { loggedIn, githubSession }] = await Promise.all([
    resolveReadToken(),
    isUserLoggedIn(),
  ]);

  // 1. Resolve profile (works for both GitHub Users and Organizations)
  const profileRes = await ghFetch(`/users/${encodeURIComponent(username)}`, {
    token,
  });
  if (!profileRes.ok) {
    const err = await readGitHubError(profileRes);
    return NextResponse.json(
      { error: err },
      { status: profileRes.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const profileJson = (await profileRes.json()) as {
    login?: string;
    name?: string | null;
    type?: string;
    avatar_url?: string | null;
    bio?: string | null;
    blog?: string | null;
    location?: string | null;
    html_url?: string;
    public_repos?: number;
    followers?: number;
  };

  const login = String(profileJson.login || username);
  const isOrg = String(profileJson.type || "").toLowerCase() === "organization";

  const ownerSummary: OwnerProfileSummary = {
    login,
    name: String(profileJson.name || login),
    type: isOrg ? "Organization" : "User",
    avatarUrl: profileJson.avatar_url || null,
    bio: profileJson.bio || null,
    blog: normalizeBlogUrl(profileJson.blog),
    location: profileJson.location || null,
    htmlUrl: profileJson.html_url || `https://github.com/${encodeURIComponent(login)}`,
    publicRepos: Number(profileJson.public_repos || 0),
    followers: Number(profileJson.followers || 0),
  };

  // 2. Fetch repositories via GitHub Org or User REST endpoint + merge installed GitHub App repos
  const reposEndpoint = isOrg
    ? `/orgs/${encodeURIComponent(login)}/repos?type=all&sort=updated&per_page=100`
    : `/users/${encodeURIComponent(login)}/repos?type=owner&sort=updated&per_page=100`;

  const [publicReposRes, installedResult] = await Promise.all([
    ghFetch(reposEndpoint, { token }),
    loggedIn && githubSession?.token
      ? fetchUserInstalledRepositories(githubSession.token).catch(() => null)
      : Promise.resolve(null),
  ]);

  const installedByFullName = new Map<
    string,
    { canPush: boolean; repo: OwnerRepoSummary }
  >();

  if (installedResult) {
    const loginLower = login.toLowerCase();
    for (const r of installedResult.repos) {
      if (r.owner.toLowerCase() !== loginLower) continue;
      installedByFullName.set(r.fullName.toLowerCase(), {
        canPush: r.canPush,
        repo: {
          id: r.id,
          name: r.name,
          fullName: r.fullName,
          owner: r.owner,
          ownerAvatar: r.ownerAvatar,
          private: r.private,
          archived: false,
          fork: false,
          defaultBranch: r.defaultBranch,
          description: r.description,
          language: null,
          stars: 0,
          forks: 0,
          htmlUrl: r.htmlUrl,
          updatedAt: r.updatedAt,
          pushedAt: r.pushedAt,
          appInstalled: true,
          canPush: r.canPush,
        },
      });
    }
  }

  const repoMap = new Map<string, OwnerRepoSummary>();

  if (publicReposRes.ok) {
    const rawRepos = (await publicReposRes.json()) as RawGhRepo[];
    for (const r of Array.isArray(rawRepos) ? rawRepos : []) {
      if (!r.name || !r.full_name) continue;
      const key = r.full_name.toLowerCase();
      const inst = installedByFullName.get(key);
      repoMap.set(key, {
        id: Number(r.id || 0),
        name: r.name,
        fullName: r.full_name,
        owner: r.owner?.login || login,
        ownerAvatar: r.owner?.avatar_url || ownerSummary.avatarUrl,
        private: Boolean(r.private),
        archived: Boolean(r.archived),
        fork: Boolean(r.fork),
        defaultBranch: r.default_branch || "main",
        description: r.description || null,
        language: r.language || null,
        stars: Number(r.stargazers_count || 0),
        forks: Number(r.forks_count || 0),
        htmlUrl: r.html_url || `https://github.com/${r.full_name}`,
        updatedAt: r.updated_at || new Date().toISOString(),
        pushedAt: r.pushed_at || null,
        appInstalled: Boolean(inst),
        canPush: Boolean(
          inst?.canPush || r.permissions?.push || r.permissions?.admin
        ),
      });
    }
  }

  // Ensure any private repos granted to the GitHub App that weren't in the public listing are included
  for (const [key, inst] of installedByFullName.entries()) {
    if (!repoMap.has(key)) {
      repoMap.set(key, inst.repo);
    }
  }

  const repos = Array.from(repoMap.values()).sort((a, b) => {
    const ta = new Date(a.pushedAt || a.updatedAt).getTime();
    const tb = new Date(b.pushedAt || b.updatedAt).getTime();
    return tb - ta;
  });

  const payload: OwnerReposResponse = {
    owner: ownerSummary,
    repos,
    totalCount: repos.length,
    privateCount: repos.filter((r) => r.private).length,
    appInstalledCount: repos.filter((r) => r.appInstalled).length,
    viewerLoggedIn: Boolean(loggedIn && githubSession?.token),
    installUrl: getGitHubAppInstallUrl(),
  };

  return NextResponse.json(payload, {
    status: 200,
    headers: {
      "Cache-Control":
        loggedIn && githubSession?.token
          ? "private, no-store"
          : "public, s-maxage=60, stale-while-revalidate=300",
    },
  });
}
