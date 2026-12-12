// @route-desc: List recent commits on a branch (with optional file path filter and pagination).
import { NextResponse } from "next/server";
import {
  ghFetch,
  isValidRepoSegment,
  readGitHubError,
  sanitizeRepoPath,
} from "@/lib/github-api";
import { resolveReadToken } from "@/lib/github-session";
import type { RepoCommitSummary } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface RawCommitItem {
  sha?: string;
  html_url?: string;
  parents?: Array<{ sha?: string }>;
  author?: { login?: string; avatar_url?: string | null } | null;
  commit?: {
    message?: string;
    author?: { name?: string; date?: string };
    committer?: { name?: string; date?: string };
    verification?: { verified?: boolean };
  };
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const owner = (searchParams.get("owner") || "").trim();
  const repo = (searchParams.get("repo") || "").trim();
  const branch = (searchParams.get("branch") || "").trim();
  const pathFilter = sanitizeRepoPath(searchParams.get("path") || "");
  const page = Math.max(1, Math.min(50, Number(searchParams.get("page") || 1) || 1));
  const perPage = Math.max(
    1,
    Math.min(50, Number(searchParams.get("per_page") || 25) || 25)
  );

  if (!isValidRepoSegment(owner) || !isValidRepoSegment(repo)) {
    return NextResponse.json(
      { error: "Valid GitHub owner and repository name are required." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const token = await resolveReadToken();
  const qs = new URLSearchParams({
    per_page: String(perPage),
    page: String(page),
  });
  if (branch) qs.set("sha", branch);
  if (pathFilter) qs.set("path", pathFilter);

  const res = await ghFetch(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo
    )}/commits?${qs.toString()}`,
    { token }
  );

  if (!res.ok) {
    // Empty repos return 409 from GitHub commits endpoint
    if (res.status === 409) {
      return NextResponse.json(
        { commits: [], page, hasMore: false },
        { status: 200, headers: { "Cache-Control": "no-store" } }
      );
    }
    const err = await readGitHubError(res);
    return NextResponse.json(
      { error: err },
      { status: res.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const raw = (await res.json()) as RawCommitItem[];
  const commits: RepoCommitSummary[] = (Array.isArray(raw) ? raw : [])
    .filter((c) => Boolean(c.sha))
    .map((c) => {
      const sha = String(c.sha || "");
      const fullMsg = String(c.commit?.message || "").replace(/\r\n/g, "\n");
      const [firstLine, ...restLines] = fullMsg.split("\n");
      return {
        sha,
        shortSha: sha.slice(0, 7),
        title: (firstLine || "(no commit message)").trim(),
        description: restLines.join("\n").trim(),
        authorName: String(
          c.commit?.author?.name || c.author?.login || "Unknown"
        ),
        authorLogin: c.author?.login || null,
        authorAvatar: c.author?.avatar_url || null,
        date: String(
          c.commit?.author?.date ||
            c.commit?.committer?.date ||
            new Date().toISOString()
        ),
        htmlUrl:
          c.html_url ||
          `https://github.com/${owner}/${repo}/commit/${sha}`,
        verified: Boolean(c.commit?.verification?.verified),
        parentCount: Array.isArray(c.parents) ? c.parents.length : 0,
      };
    });

  return NextResponse.json(
    {
      commits,
      page,
      hasMore: commits.length === perPage,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
