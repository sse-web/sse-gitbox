// @route-desc: Download raw blobs for ZIP/preview (public) and create Git blobs for uploads (GitHub App guarded).
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  ghFetch,
  isValidGitSha,
  isValidRepoSegment,
  readGitHubError,
  sanitizeRepoPath,
} from "@/lib/github-api";
import { requireWriteGuard, resolveReadToken } from "@/lib/github-session";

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
    !isValidGitSha(sha)
  ) {
    return NextResponse.json(
      { error: "Valid owner, repo, and Git blob sha are required." },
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

  const guard = await requireWriteGuard(owner, repo);
  if (!guard.ok) return guard.response;

  const validFiles = files
    .map((f) => ({ ...f, cleanPath: sanitizeRepoPath(f.path) }))
    .filter((f) => Boolean(f.cleanPath));

  const results: Array<{ path: string; sha: string; mode: string }> = [];
  const CONCURRENCY = 4;

  for (let i = 0; i < validFiles.length; i += CONCURRENCY) {
    const chunk = validFiles.slice(i, i + CONCURRENCY);
    const settled = await Promise.all(
      chunk.map(async (f) => {
        const blobRes = await ghFetch(`/repos/${owner}/${repo}/git/blobs`, {
          method: "POST",
          token: guard.token,
          body: {
            content: f.contentBase64,
            encoding: "base64",
          },
          timeoutMs: 30_000,
        });

        if (!blobRes.ok) {
          const err = await readGitHubError(blobRes);
          return {
            ok: false as const,
            status: blobRes.status,
            error: `Failed uploading ${f.cleanPath}: ${err}`,
          };
        }

        const blobData = (await blobRes.json()) as { sha?: string };
        if (!blobData.sha) {
          return {
            ok: false as const,
            status: 500,
            error: `GitHub did not return a blob SHA for ${f.cleanPath}.`,
          };
        }

        return {
          ok: true as const,
          blob: {
            path: f.cleanPath,
            sha: blobData.sha,
            mode: f.mode,
          },
        };
      })
    );

    for (const item of settled) {
      if (!item.ok) {
        return NextResponse.json(
          { error: item.error },
          { status: item.status }
        );
      }
      results.push(item.blob);
    }
  }

  return NextResponse.json(
    { ok: true, blobs: results },
    { headers: { "Cache-Control": "no-store" } }
  );
}
