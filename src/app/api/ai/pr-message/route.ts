// @route-desc: Generate a Pull Request title and Markdown description from branch commits & Git diffs (unlimited for all users).
import { NextResponse } from "next/server";
import { z } from "zod";
import { generateAiPullRequest } from "@/lib/ai-release-pr";
import {
  ghFetch,
  isValidBranchName,
  isValidRepoSegment,
  readGitHubError,
} from "@/lib/github-api";
import { isUserLoggedIn, resolveReadToken } from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const prGenSchema = z.object({
  owner: z.string().trim().min(1).max(100),
  repo: z.string().trim().min(1).max(120),
  base: z.string().trim().min(1).max(120),
  head: z.string().trim().min(1).max(120),
});

export async function POST(req: Request) {
  const { loggedIn } = await isUserLoggedIn();
  if (!loggedIn) {
    return NextResponse.json(
      { error: "Sign in required to generate PR titles and descriptions." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = prGenSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid PR generation request." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { owner, repo, base, head } = parsed.data;
  if (
    !isValidRepoSegment(owner) ||
    !isValidRepoSegment(repo) ||
    !isValidBranchName(base) ||
    !isValidBranchName(head)
  ) {
    return NextResponse.json(
      { error: "Invalid repository or branch name." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (base === head) {
    return NextResponse.json(
      { error: "Base branch and head branch must be different." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const token = await resolveReadToken();
  const compRes = await ghFetch(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo
    )}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`,
    { token }
  );

  if (!compRes.ok) {
    return NextResponse.json(
      { error: await readGitHubError(compRes) },
      { status: compRes.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const comp = (await compRes.json()) as {
    ahead_by?: number;
    commits?: Array<{
      sha?: string;
      commit?: { message?: string };
    }>;
    files?: Array<{
      filename?: string;
      status?: string;
      additions?: number;
      deletions?: number;
      patch?: string;
    }>;
  };

  const commits = (comp.commits || [])
    .filter((c) => Boolean(c.sha))
    .map((c) => {
      const msg = String(c.commit?.message || "").replace(/\r\n/g, "\n");
      const [first, ...rest] = msg.split("\n");
      return {
        shortSha: String(c.sha || "").slice(0, 7),
        title: (first || "").trim(),
        body: rest.join("\n").trim(),
      };
    });

  let totalAdditions = 0;
  let totalDeletions = 0;
  const changedFiles = (comp.files || [])
    .filter((f) => Boolean(f.filename))
    .map((f) => {
      const additions = Number(f.additions || 0);
      const deletions = Number(f.deletions || 0);
      totalAdditions += additions;
      totalDeletions += deletions;
      return {
        filename: String(f.filename),
        status: String(f.status || "modified"),
        additions,
        deletions,
        patch: typeof f.patch === "string" ? f.patch : undefined,
      };
    });

  const result = await generateAiPullRequest({
    owner,
    repo,
    base,
    head,
    commits,
    changedFiles,
    totalAdditions,
    totalDeletions,
  });

  return NextResponse.json(
    {
      ok: true,
      ...result,
      aheadBy: Number(comp.ahead_by || commits.length),
      commitsCount: commits.length,
      filesCount: changedFiles.length,
      totalAdditions,
      totalDeletions,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
