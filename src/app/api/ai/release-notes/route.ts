// @route-desc: AI Release & Changelog generator (inspects previous releases & commits since last tag; daily limit for users, unlimited for admins).
import { NextResponse } from "next/server";
import { z } from "zod";
import { consumeAiQuota } from "@/lib/ai-rate-limit";
import { generateAiReleaseAndChangelog } from "@/lib/ai-release-pr";
import { ghFetch, isValidRepoSegment } from "@/lib/github-api";
import { isUserLoggedIn, resolveReadToken } from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const reqSchema = z.object({
  owner: z.string().trim().min(1).max(100),
  repo: z.string().trim().min(1).max(120),
  branch: z.string().trim().min(1).max(120).default("main"),
  mode: z.enum(["release", "changelog", "both"]).default("both"),
  requestedTag: z.string().trim().max(80).optional(),
});

function decodeBase64Utf8(b64: string): string {
  return Buffer.from(b64.replace(/\s+/g, ""), "base64").toString("utf8");
}

export async function POST(req: Request) {
  const { loggedIn, sseSession } = await isUserLoggedIn();
  if (!loggedIn || !sseSession?.user?.sub) {
    return NextResponse.json(
      { error: "Sign in with SSE Accounts to use the AI Release & Changelog Generator." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = reqSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid release generation request." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { owner, repo, branch, mode, requestedTag } = parsed.data;
  if (!isValidRepoSegment(owner) || !isValidRepoSegment(repo)) {
    return NextResponse.json(
      { error: "Invalid owner or repository name." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const quotaFeature = mode === "changelog" ? "changelog" : "release";
  const isAdmin = Boolean(sseSession.user.isAdmin);
  const quotaCheck = await consumeAiQuota({
    userId: sseSession.user.sub,
    isAdmin,
    feature: quotaFeature,
  });

  if (!quotaCheck.allowed) {
    return NextResponse.json(
      {
        error: `Daily ${
          quotaFeature === "release" ? "AI Release" : "AI Changelog"
        } generator limit reached (${quotaCheck.status.used}/${
          quotaCheck.status.limit
        } today). Resets at ${new Date(
          quotaCheck.status.resetAt
        ).toUTCString()}. Admins have unlimited access.`,
        quota: quotaCheck.status,
      },
      { status: 429, headers: { "Cache-Control": "no-store" } }
    );
  }

  const token = await resolveReadToken();
  const [releasesRes, tagsRes, pkgRes, clRes] = await Promise.all([
    ghFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/releases?per_page=20`,
      { token }
    ),
    ghFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/tags?per_page=20`,
      { token }
    ),
    ghFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/contents/package.json?ref=${encodeURIComponent(branch)}`,
      { token }
    ),
    ghFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/contents/CHANGELOG.md?ref=${encodeURIComponent(branch)}`,
      { token }
    ),
  ]);

  const previousReleases: Array<{ tagName: string; name: string; body: string }> =
    [];
  if (releasesRes.ok) {
    const raw = (await releasesRes.json()) as Array<{
      tag_name?: string;
      name?: string;
      body?: string;
      draft?: boolean;
    }>;
    for (const r of Array.isArray(raw) ? raw : []) {
      if (!r.tag_name || r.draft) continue;
      previousReleases.push({
        tagName: r.tag_name,
        name: r.name || r.tag_name,
        body: (r.body || "").slice(0, 600),
      });
    }
  }

  let firstTag: string | null = null;
  if (tagsRes.ok) {
    const rawTags = (await tagsRes.json()) as Array<{ name?: string }>;
    firstTag = rawTags?.[0]?.name || null;
  }

  const latestTag = previousReleases[0]?.tagName || firstTag;

  let packageVersion: string | null = null;
  if (pkgRes.ok) {
    const pj = (await pkgRes.json()) as { content?: string; encoding?: string };
    if (typeof pj.content === "string" && pj.encoding === "base64") {
      try {
        const parsedPkg = JSON.parse(decodeBase64Utf8(pj.content)) as {
          version?: unknown;
        };
        if (typeof parsedPkg.version === "string") {
          packageVersion = parsedPkg.version.trim();
        }
      } catch {
        /* ignore */
      }
    }
  }

  let existingChangelog = "";
  if (clRes.ok) {
    const cj = (await clRes.json()) as { content?: string; encoding?: string };
    if (typeof cj.content === "string" && cj.encoding === "base64") {
      existingChangelog = decodeBase64Utf8(cj.content);
    }
  }

  let commits: Array<{
    shortSha: string;
    title: string;
    body: string;
    authorName: string;
    date: string;
  }> = [];
  let changedFiles: Array<{
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    patch?: string;
  }> = [];

  if (latestTag) {
    const compRes = await ghFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/compare/${encodeURIComponent(latestTag)}...${encodeURIComponent(branch)}`,
      { token }
    );
    if (compRes.ok) {
      const comp = (await compRes.json()) as {
        commits?: Array<{
          sha?: string;
          commit?: {
            message?: string;
            author?: { name?: string; date?: string };
          };
          author?: { login?: string } | null;
        }>;
        files?: Array<{
          filename?: string;
          status?: string;
          additions?: number;
          deletions?: number;
          patch?: string;
        }>;
      };
      commits = (comp.commits || [])
        .filter((c) => Boolean(c.sha))
        .reverse()
        .map((c) => {
          const msg = String(c.commit?.message || "").replace(/\r\n/g, "\n");
          const [first, ...rest] = msg.split("\n");
          return {
            shortSha: String(c.sha || "").slice(0, 7),
            title: (first || "").trim(),
            body: rest.join("\n").trim(),
            authorName: String(
              c.commit?.author?.name || c.author?.login || "Unknown"
            ),
            date: String(c.commit?.author?.date || ""),
          };
        });
      changedFiles = (comp.files || [])
        .filter((f) => Boolean(f.filename))
        .map((f) => ({
          filename: String(f.filename),
          status: String(f.status || "modified"),
          additions: Number(f.additions || 0),
          deletions: Number(f.deletions || 0),
          patch: typeof f.patch === "string" ? f.patch : undefined,
        }));
    }
  } else {
    const cRes = await ghFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/commits?sha=${encodeURIComponent(branch)}&per_page=35`,
      { token }
    );
    if (cRes.ok) {
      const rawC = (await cRes.json()) as Array<{
        sha?: string;
        commit?: {
          message?: string;
          author?: { name?: string; date?: string };
        };
        author?: { login?: string } | null;
      }>;
      commits = (Array.isArray(rawC) ? rawC : [])
        .filter((c) => Boolean(c.sha))
        .map((c) => {
          const msg = String(c.commit?.message || "").replace(/\r\n/g, "\n");
          const [first, ...rest] = msg.split("\n");
          return {
            shortSha: String(c.sha || "").slice(0, 7),
            title: (first || "").trim(),
            body: rest.join("\n").trim(),
            authorName: String(
              c.commit?.author?.name || c.author?.login || "Unknown"
            ),
            date: String(c.commit?.author?.date || ""),
          };
        });
    }
  }

  const generated = await generateAiReleaseAndChangelog({
    owner,
    repo,
    branch,
    mode,
    requestedTag,
    latestTag,
    previousReleases,
    packageVersion,
    existingChangelog,
    commits,
    changedFiles,
  });

  return NextResponse.json(
    {
      ok: true,
      ...generated,
      latestTag,
      commitsAnalyzed: commits.length,
      filesAnalyzed: changedFiles.length,
      quota: quotaCheck.status,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
