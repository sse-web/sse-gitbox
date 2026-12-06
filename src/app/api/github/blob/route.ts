// @route-desc: Download a raw GitHub blob (for ZIP packing or preview) and create Git blobs for uploads.
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ghFetch,
  isValidRepoSegment,
  readGitHubError,
  sanitizeRepoPath,
} from "@/lib/github-api";
import { getGitHubSession, resolveReadToken } from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const owner = (searchParams.get("owner") || "").trim();
  const repo = (searchParams.get("repo") || "").trim();
  const sha = (searchParams.get("sha") || "").trim();

  if (
    !isValidRepoSegment(owner) ||
    !isValidRepoSegment(repo) ||
    !/^[a-f0-9]{40}$/i.test(sha)
  ) {
    return NextResponse.json(
      { error: "Valid owner, repo, and 40-char blob sha are required." },
      { status: 400 }
    );
  }

  const token = await resolveReadToken();
  const res = await ghFetch(`/repos/${owner}/${repo}/git/blobs/${sha}`, {
    token,
    accept: "application/vnd.github.raw+json",
    timeoutMs: 30_000,
  });

  if (!res.ok) {
    const msg = await readGitHubError(res);
    return NextResponse.json({ error: msg }, { status: res.status });
  }

  const bytes = await res.arrayBuffer();
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "private, max-age=300",
    },
  });
}

const createBlobSchema = z.object({
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  files: z
    .array(
      z.object({
        path: z.string().trim().min(1).max(500),
        contentBase64: z.string(),
        mode: z.enum(["100644", "100755"]).optional().default("100644"),
      })
    )
    .min(1)
    .max(20),
});

export async function POST(req: Request) {
  const session = await getGitHubSession();
  if (!session) {
    return NextResponse.json(
      { error: "Connect your GitHub account or token to upload files." },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = createBlobSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid blob payload." },
      { status: 400 }
    );
  }

  const { owner, repo, files } = parsed.data;
  if (!isValidRepoSegment(owner) || !isValidRepoSegment(repo)) {
    return NextResponse.json({ error: "Invalid owner or repo." }, { status: 400 });
  }

  const results: Array<{ path: string; sha: string; mode: string }> = [];

  for (const f of files) {
    const cleanPath = sanitizeRepoPath(f.path);
    if (!cleanPath) continue;

    const blobRes = await ghFetch(`/repos/${owner}/${repo}/git/blobs`, {
      method: "POST",
      token: session.token,
      body: {
        content: f.contentBase64,
        encoding: "base64",
      },
      timeoutMs: 30_000,
    });

    if (!blobRes.ok) {
      const err = await readGitHubError(blobRes);
      return NextResponse.json(
        { error: `Failed uploading ${cleanPath}: ${err}` },
        { status: blobRes.status }
      );
    }

    const blobData = (await blobRes.json()) as { sha?: string };
    if (!blobData.sha) {
      return NextResponse.json(
        { error: `GitHub did not return a blob SHA for ${cleanPath}.` },
        { status: 500 }
      );
    }

    results.push({
      path: cleanPath,
      sha: blobData.sha,
      mode: f.mode,
    });
  }

  return NextResponse.json(
    { ok: true, blobs: results },
    { headers: { "Cache-Control": "no-store" } }
  );
}
