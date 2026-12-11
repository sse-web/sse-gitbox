// @route-desc: Step 4 — Merge working branch (e.g. sse-gitbox) into base branch (e.g. main) and optionally delete it.
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ghFetch,
  isValidBranchName,
  isValidRepoSegment,
  readGitHubError,
} from "@/lib/github-api";
import { requireWriteGuard } from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const mergeSchema = z.object({
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  base: z.string().trim().min(1).max(120),
  head: z.string().trim().min(1).max(120).default("sse-gitbox"),
  commitMessage: z.string().trim().max(4000).optional(),
  deleteHeadBranch: z.boolean().optional().default(false),
});

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = mergeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid merge payload." },
      { status: 400 }
    );
  }

  const { owner, repo, base, head, commitMessage, deleteHeadBranch } = parsed.data;
  if (
    !isValidRepoSegment(owner) ||
    !isValidRepoSegment(repo) ||
    !isValidBranchName(base) ||
    !isValidBranchName(head)
  ) {
    return NextResponse.json(
      { error: "Invalid repository or branch name." },
      { status: 400 }
    );
  }
  if (base === head) {
    return NextResponse.json(
      { error: "Base and head branch must be different." },
      { status: 400 }
    );
  }

  const guard = await requireWriteGuard(owner, repo);
  if (!guard.ok) return guard.response;

  const mergeRes = await ghFetch(`/repos/${owner}/${repo}/merges`, {
    method: "POST",
    token: guard.token,
    body: {
      base,
      head,
      commit_message:
        commitMessage?.trim() || `Merge ${head} into ${base} via SSE GitBox`,
    },
  });

  if (mergeRes.status === 204) {
    return NextResponse.json({
      ok: true,
      alreadyUpToDate: true,
      base,
      head,
    });
  }

  if (!mergeRes.ok) {
    const err = await readGitHubError(mergeRes);
    return NextResponse.json(
      { error: `Could not merge "${head}" into "${base}": ${err}` },
      { status: mergeRes.status }
    );
  }

  const mergeData = (await mergeRes.json()) as {
    sha?: string;
    html_url?: string;
  };

  let headDeleted = false;
  if (deleteHeadBranch) {
    const delRes = await ghFetch(
      `/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(head)}`,
      { method: "DELETE", token: guard.token }
    );
    headDeleted = delRes.ok;
  }

  return NextResponse.json(
    {
      ok: true,
      base,
      head,
      headDeleted,
      commitSha: mergeData.sha || "",
      commitUrl:
        mergeData.html_url ||
        `https://github.com/${owner}/${repo}/tree/${encodeURIComponent(base)}`,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
