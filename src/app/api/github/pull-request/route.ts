// @route-desc: List open Pull Requests (GET) or create a Pull Request between two branches on GitHub (POST).
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ghFetch,
  isValidBranchName,
  isValidRepoSegment,
  readGitHubError,
} from "@/lib/github-api";
import { requireWriteGuard, resolveReadToken } from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const owner = (searchParams.get("owner") || "").trim();
  const repo = (searchParams.get("repo") || "").trim();

  if (!isValidRepoSegment(owner) || !isValidRepoSegment(repo)) {
    return NextResponse.json(
      { error: "Valid owner and repo are required." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const token = await resolveReadToken();
  const res = await ghFetch(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
      repo
    )}/pulls?state=open&per_page=20`,
    { token }
  );

  if (!res.ok) {
    return NextResponse.json(
      { error: await readGitHubError(res) },
      { status: res.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const raw = (await res.json()) as Array<{
    number?: number;
    title?: string;
    state?: string;
    draft?: boolean;
    html_url?: string;
    created_at?: string;
    head?: { ref?: string };
    base?: { ref?: string };
    user?: { login?: string; avatar_url?: string | null };
  }>;

  const pulls = (Array.isArray(raw) ? raw : []).map((p) => ({
    number: Number(p.number || 0),
    title: String(p.title || ""),
    state: String(p.state || "open"),
    draft: Boolean(p.draft),
    htmlUrl: String(p.html_url || ""),
    createdAt: String(p.created_at || ""),
    head: String(p.head?.ref || ""),
    base: String(p.base?.ref || ""),
    authorLogin: p.user?.login || null,
    authorAvatar: p.user?.avatar_url || null,
  }));

  return NextResponse.json(
    { pulls },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}

const createPrSchema = z.object({
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  base: z.string().trim().min(1).max(120),
  head: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1, "PR title is required.").max(250),
  body: z.string().max(30_000).optional().default(""),
  draft: z.boolean().optional().default(false),
});

export async function POST(req: Request) {
  const rawBody = await req.json().catch(() => null);
  const parsed = createPrSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid PR payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const d = parsed.data;
  if (
    !isValidRepoSegment(d.owner) ||
    !isValidRepoSegment(d.repo) ||
    !isValidBranchName(d.base) ||
    !isValidBranchName(d.head)
  ) {
    return NextResponse.json(
      { error: "Invalid repository or branch name." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  if (d.base === d.head) {
    return NextResponse.json(
      { error: "Head branch and base branch must be different." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const guard = await requireWriteGuard(d.owner, d.repo);
  if (!guard.ok) return guard.response;

  const res = await ghFetch(
    `/repos/${encodeURIComponent(d.owner)}/${encodeURIComponent(d.repo)}/pulls`,
    {
      method: "POST",
      token: guard.token,
      body: {
        title: d.title,
        body: d.body,
        head: d.head,
        base: d.base,
        draft: d.draft,
      },
    }
  );

  if (!res.ok) {
    const err = await readGitHubError(res);
    return NextResponse.json(
      { error: `Could not create Pull Request: ${err}` },
      { status: res.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const pr = (await res.json()) as {
    number?: number;
    html_url?: string;
    title?: string;
  };

  return NextResponse.json(
    {
      ok: true,
      number: Number(pr.number || 0),
      title: String(pr.title || d.title),
      htmlUrl: String(pr.html_url || ""),
    },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}
