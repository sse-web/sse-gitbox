// @route-desc: Download raw blobs for ZIP/preview (public) and create Git blobs for uploads (GitHub App guarded).
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getRetryAfterSeconds,
  ghFetch,
  ghFetchWithRetry,
  isRetryableGitHubError,
  isValidGitSha,
  isValidRepoSegment,
  readGitHubError,
  sanitizeRepoPath,
} from "@/lib/github-api";
import { requireWriteGuard, resolveReadToken } from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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
  // Keep concurrency gentle (2) so large multi-hundred-file uploads don't trigger
  // GitHub's secondary rate limit (abuse detection) on mutating POST /git/blobs calls.
  const CONCURRENCY = 2;

  for (let i = 0; i < validFiles.length; i += CONCURRENCY) {
    if (i > 0) {
      await sleep(100);
    }
    const chunk = validFiles.slice(i, i + CONCURRENCY);
    const settled = await Promise.all(
      chunk.map(async (f) => {
        try {
          const blobRes = await ghFetchWithRetry(
            `/repos/${owner}/${repo}/git/blobs`,
            {
              method: "POST",
              token: guard.token,
              body: {
                content: f.contentBase64,
                encoding: "base64",
              },
              timeoutMs: 25_000,
              maxRetries: 2,
              maxInlineWaitMs: 4_000,
            }
          );

          if (!blobRes.ok) {
            const retryAfterSec = getRetryAfterSeconds(blobRes);
            const err = await readGitHubError(blobRes);
            const retryable = isRetryableGitHubError(
              blobRes.status,
              err,
              retryAfterSec !== null
            );
            return {
              ok: false as const,
              status: blobRes.status,
              error: `Failed uploading ${f.cleanPath}: ${err}`,
              retryable,
              retryAfterSec: retryAfterSec ?? (retryable ? 10 : null),
            };
          }

          const blobData = (await blobRes.json()) as { sha?: string };
          if (!blobData.sha) {
            return {
              ok: false as const,
              status: 500,
              error: `GitHub did not return a blob SHA for ${f.cleanPath}.`,
              retryable: true,
              retryAfterSec: 5,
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
        } catch (err) {
          return {
            ok: false as const,
            status: 504,
            error: `Network/timeout uploading ${f.cleanPath}: ${
              err instanceof Error ? err.message : "Request timed out"
            }`,
            retryable: true,
            retryAfterSec: 6,
          };
        }
      })
    );

    let firstFailure: {
      status: number;
      error: string;
      retryable: boolean;
      retryAfterSec: number | null;
    } | null = null;

    for (const item of settled) {
      if (item.ok) {
        results.push(item.blob);
      } else if (!firstFailure) {
        firstFailure = {
          status: item.status,
          error: item.error,
          retryable: item.retryable,
          retryAfterSec: item.retryAfterSec,
        };
      }
    }

    if (firstFailure) {
      return NextResponse.json(
        {
          ok: false,
          error: firstFailure.error,
          retryable: firstFailure.retryable,
          ...(firstFailure.retryAfterSec !== null
            ? { retryAfterSec: firstFailure.retryAfterSec }
            : {}),
          // Return any blobs that already succeeded so the client can cache and skip them on retry
          blobs: results,
        },
        { status: firstFailure.status, headers: { "Cache-Control": "no-store" } }
      );
    }
  }

  return NextResponse.json(
    { ok: true, blobs: results },
    { headers: { "Cache-Control": "no-store" } }
  );
}
