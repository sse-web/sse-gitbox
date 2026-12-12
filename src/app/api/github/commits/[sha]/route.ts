// @route-desc: Fetch full commit details, stats, and per-file unified Git diff patches for a commit SHA.
import { NextResponse } from "next/server";
import {
  ghFetch,
  isValidGitSha,
  isValidRepoSegment,
  readGitHubError,
} from "@/lib/github-api";
import { resolveReadToken } from "@/lib/github-session";
import type { RepoCommitDetail, RepoCommitFileDiff } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  context: { params: Promise<{ sha: string }> }
) {
  const { sha: rawSha } = await context.params;
  const sha = decodeURIComponent(rawSha || "").trim();
  const { searchParams } = new URL(req.url);
  const owner = (searchParams.get("owner") || "").trim();
  const repo = (searchParams.get("repo") || "").trim();

  if (
    !isValidRepoSegment(owner) ||
    !isValidRepoSegment(repo) ||
    !isValidGitSha(sha)
  ) {
    return NextResponse.json(
      { error: "Valid owner, repo, and commit SHA are required." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const token = await resolveReadToken();
  const res = await ghFetch(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo
    )}/commits/${encodeURIComponent(sha)}`,
    { token }
  );

  if (!res.ok) {
    const err = await readGitHubError(res);
    return NextResponse.json(
      { error: err },
      { status: res.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const raw = (await res.json()) as {
    sha?: string;
    html_url?: string;
    author?: { login?: string; avatar_url?: string | null } | null;
    commit?: {
      message?: string;
      author?: { name?: string; date?: string };
      committer?: { name?: string; date?: string };
      verification?: { verified?: boolean };
    };
    stats?: { total?: number; additions?: number; deletions?: number };
    files?: Array<{
      filename?: string;
      previous_filename?: string;
      status?: string;
      additions?: number;
      deletions?: number;
      changes?: number;
      patch?: string;
      blob_url?: string;
    }>;
  };

  const fullSha = String(raw.sha || sha);
  const fullMsg = String(raw.commit?.message || "").replace(/\r\n/g, "\n");
  const [firstLine, ...restLines] = fullMsg.split("\n");

  const files: RepoCommitFileDiff[] = (Array.isArray(raw.files) ? raw.files : [])
    .filter((f) => Boolean(f.filename))
    .map((f) => ({
      filename: String(f.filename),
      previousFilename: f.previous_filename || null,
      status: String(f.status || "modified"),
      additions: Number(f.additions || 0),
      deletions: Number(f.deletions || 0),
      changes: Number(f.changes || 0),
      patch: typeof f.patch === "string" ? f.patch : null,
      blobUrl: f.blob_url || null,
    }));

  const detail: RepoCommitDetail = {
    sha: fullSha,
    shortSha: fullSha.slice(0, 7),
    title: (firstLine || "(no commit message)").trim(),
    description: restLines.join("\n").trim(),
    authorName: String(
      raw.commit?.author?.name || raw.author?.login || "Unknown"
    ),
    authorLogin: raw.author?.login || null,
    authorAvatar: raw.author?.avatar_url || null,
    date: String(
      raw.commit?.author?.date ||
        raw.commit?.committer?.date ||
        new Date().toISOString()
    ),
    htmlUrl:
      raw.html_url || `https://github.com/${owner}/${repo}/commit/${fullSha}`,
    verified: Boolean(raw.commit?.verification?.verified),
    stats: {
      total: Number(raw.stats?.total || 0),
      additions: Number(raw.stats?.additions || 0),
      deletions: Number(raw.stats?.deletions || 0),
    },
    files,
  };

  return NextResponse.json(
    { commit: detail },
    {
      status: 200,
      headers: { "Cache-Control": "private, max-age=60" },
    }
  );
}
