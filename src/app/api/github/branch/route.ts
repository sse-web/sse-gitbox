// @route-desc: Step 1 — Create or reset a working branch (default: sse-gitbox) from a base branch.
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

const branchSchema = z.object({
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  baseBranch: z.string().trim().min(1).max(120),
  branchName: z.string().trim().min(1).max(120).default("sse-gitbox"),
  resetIfExists: z.boolean().optional().default(false),
});

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = branchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid branch payload." },
      { status: 400 }
    );
  }

  const { owner, repo, baseBranch, branchName, resetIfExists } = parsed.data;
  if (
    !isValidRepoSegment(owner) ||
    !isValidRepoSegment(repo) ||
    !isValidBranchName(baseBranch) ||
    !isValidBranchName(branchName)
  ) {
    return NextResponse.json(
      { error: "Invalid repository or branch name." },
      { status: 400 }
    );
  }

  const guard = await requireWriteGuard(owner, repo);
  if (!guard.ok) return guard.response;

  // 1. Read base branch head SHA
  const baseRes = await ghFetch(
    `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(baseBranch)}`,
    { token: guard.token }
  );
  if (!baseRes.ok) {
    const err = await readGitHubError(baseRes);
    return NextResponse.json(
      { error: `Could not read base branch "${baseBranch}": ${err}` },
      { status: baseRes.status }
    );
  }
  const baseData = (await baseRes.json()) as { object?: { sha?: string } };
  const baseSha = baseData.object?.sha;
  if (!baseSha) {
    return NextResponse.json(
      { error: `Could not resolve commit SHA for "${baseBranch}".` },
      { status: 500 }
    );
  }

  // 2. Check if target branch already exists
  const existingRes = await ghFetch(
    `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branchName)}`,
    { token: guard.token }
  );

  if (existingRes.ok) {
    const existingData = (await existingRes.json()) as {
      object?: { sha?: string };
    };
    if (resetIfExists && branchName !== baseBranch) {
      const resetRes = await ghFetch(
        `/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(branchName)}`,
        {
          method: "PATCH",
          token: guard.token,
          body: { sha: baseSha, force: true },
        }
      );
      if (!resetRes.ok) {
        const err = await readGitHubError(resetRes);
        return NextResponse.json(
          { error: `Could not reset branch "${branchName}": ${err}` },
          { status: resetRes.status }
        );
      }
      return NextResponse.json({
        ok: true,
        action: "reset",
        branch: branchName,
        sha: baseSha,
        branchUrl: `https://github.com/${owner}/${repo}/tree/${encodeURIComponent(
          branchName
        )}`,
      });
    }

    return NextResponse.json({
      ok: true,
      action: "existing",
      branch: branchName,
      sha: existingData.object?.sha || baseSha,
      branchUrl: `https://github.com/${owner}/${repo}/tree/${encodeURIComponent(
        branchName
      )}`,
    });
  }

  // 3. Create new branch ref
  const createRes = await ghFetch(`/repos/${owner}/${repo}/git/refs`, {
    method: "POST",
    token: guard.token,
    body: {
      ref: `refs/heads/${branchName}`,
      sha: baseSha,
    },
  });
  if (!createRes.ok) {
    const err = await readGitHubError(createRes);
    return NextResponse.json(
      { error: `Could not create branch "${branchName}": ${err}` },
      { status: createRes.status }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      action: "created",
      branch: branchName,
      sha: baseSha,
      branchUrl: `https://github.com/${owner}/${repo}/tree/${encodeURIComponent(
        branchName
      )}`,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}
