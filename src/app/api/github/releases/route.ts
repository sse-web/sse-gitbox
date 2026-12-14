// @route-desc: Inspect previous GitHub releases, tags, and changes since last release (GET), and publish approved releases + CHANGELOG.md updates (POST).
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAiQuotaStatus } from "@/lib/ai-rate-limit";
import { suggestNextVersions } from "@/lib/ai-release-pr";
import { combineCommitMessage } from "@/lib/commit-context";
import {
  ghFetch,
  isValidBranchName,
  isValidRepoSegment,
  readGitHubError,
} from "@/lib/github-api";
import {
  isUserLoggedIn,
  requireWriteGuard,
  resolveReadToken,
} from "@/lib/github-session";
import type {
  GitHubReleaseSummary,
  ReleaseChangeCommit,
  ReleaseContextResponse,
} from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function decodeBase64Utf8(b64: string): string {
  return Buffer.from(b64.replace(/\s+/g, ""), "base64").toString("utf8");
}

function encodeBase64Utf8(text: string): string {
  return Buffer.from(text, "utf8").toString("base64");
}

async function fetchRepoFileText(params: {
  owner: string;
  repo: string;
  path: string;
  branch: string;
  token: string | null;
}): Promise<{ exists: boolean; content: string; sha: string | null }> {
  const res = await ghFetch(
    `/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(
      params.repo
    )}/contents/${params.path
      .split("/")
      .map(encodeURIComponent)
      .join("/")}?ref=${encodeURIComponent(params.branch)}`,
    { token: params.token }
  );
  if (!res.ok) return { exists: false, content: "", sha: null };
  const j = (await res.json()) as {
    content?: string;
    encoding?: string;
    sha?: string;
  };
  if (typeof j.content === "string" && j.encoding === "base64") {
    return {
      exists: true,
      content: decodeBase64Utf8(j.content),
      sha: j.sha || null,
    };
  }
  return { exists: true, content: "", sha: j.sha || null };
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const owner = (searchParams.get("owner") || "").trim();
  const repo = (searchParams.get("repo") || "").trim();
  const branch = (searchParams.get("branch") || "main").trim();

  if (!isValidRepoSegment(owner) || !isValidRepoSegment(repo)) {
    return NextResponse.json(
      { error: "Valid owner and repo are required." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const [token, { loggedIn, sseSession }] = await Promise.all([
    resolveReadToken(),
    isUserLoggedIn(),
  ]);

  const userId = sseSession?.user?.sub || "guest";
  const isAdmin = Boolean(sseSession?.user?.isAdmin);

  const [releasesRes, tagsRes, pkgFile, clFile, relQuota, clQuota] =
    await Promise.all([
      ghFetch(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
          repo
        )}/releases?per_page=25`,
        { token }
      ),
      ghFetch(
        `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
          repo
        )}/tags?per_page=30`,
        { token }
      ),
      fetchRepoFileText({ owner, repo, path: "package.json", branch, token }),
      fetchRepoFileText({ owner, repo, path: "CHANGELOG.md", branch, token }),
      loggedIn
        ? getAiQuotaStatus({ userId, isAdmin, feature: "release" })
        : getAiQuotaStatus({ userId: "guest", isAdmin: false, feature: "release" }),
      loggedIn
        ? getAiQuotaStatus({ userId, isAdmin, feature: "changelog" })
        : getAiQuotaStatus({
            userId: "guest",
            isAdmin: false,
            feature: "changelog",
          }),
    ]);

  const releases: GitHubReleaseSummary[] = [];
  if (releasesRes.ok) {
    const raw = (await releasesRes.json()) as Array<Record<string, unknown>>;
    for (const r of Array.isArray(raw) ? raw : []) {
      const author = r.author as
        | { login?: string; avatar_url?: string }
        | undefined;
      releases.push({
        id: Number(r.id || 0),
        tagName: String(r.tag_name || ""),
        name: String(r.name || r.tag_name || ""),
        body: String(r.body || ""),
        draft: Boolean(r.draft),
        prerelease: Boolean(r.prerelease),
        createdAt: String(r.created_at || ""),
        publishedAt: typeof r.published_at === "string" ? r.published_at : null,
        htmlUrl: String(
          r.html_url ||
            `https://github.com/${owner}/${repo}/releases/tag/${encodeURIComponent(
              String(r.tag_name || "")
            )}`
        ),
        authorLogin: author?.login || null,
        authorAvatar: author?.avatar_url || null,
      });
    }
  }

  const tags: string[] = [];
  if (tagsRes.ok) {
    const rawTags = (await tagsRes.json()) as Array<{ name?: string }>;
    for (const t of Array.isArray(rawTags) ? rawTags : []) {
      if (t.name) tags.push(String(t.name));
    }
  }

  const latestPublishedRelease = releases.find((r) => !r.draft);
  const latestTag = latestPublishedRelease?.tagName || tags[0] || null;

  let packageVersion: string | null = null;
  if (pkgFile.exists && pkgFile.content) {
    try {
      const pj = JSON.parse(pkgFile.content) as { version?: unknown };
      if (typeof pj.version === "string" && pj.version.trim()) {
        packageVersion = pj.version.trim();
      }
    } catch {
      /* ignore invalid package.json */
    }
  }

  let commitsSinceLast: ReleaseChangeCommit[] = [];
  let changedFiles: ReleaseContextResponse["changedFiles"] = [];
  let compareUrl: string | null = null;
  let totalAdditions = 0;
  let totalDeletions = 0;

  if (latestTag) {
    const compRes = await ghFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/compare/${encodeURIComponent(latestTag)}...${encodeURIComponent(branch)}`,
      { token }
    );
    if (compRes.ok) {
      const cj = (await compRes.json()) as {
        html_url?: string;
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
        }>;
      };
      compareUrl = cj.html_url || null;
      commitsSinceLast = (cj.commits || [])
        .filter((c) => Boolean(c.sha))
        .reverse()
        .map((c) => {
          const sha = String(c.sha || "");
          const msg = String(c.commit?.message || "").replace(/\r\n/g, "\n");
          const [first, ...rest] = msg.split("\n");
          return {
            sha,
            shortSha: sha.slice(0, 7),
            title: (first || "").trim(),
            body: rest.join("\n").trim(),
            authorName: String(
              c.commit?.author?.name || c.author?.login || "Unknown"
            ),
            date: String(c.commit?.author?.date || ""),
          };
        });
      changedFiles = (cj.files || [])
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
          };
        });
    }
  }

  if (commitsSinceLast.length === 0 && !latestTag) {
    const commitsRes = await ghFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(
        repo
      )}/commits?sha=${encodeURIComponent(branch)}&per_page=30`,
      { token }
    );
    if (commitsRes.ok) {
      const rawCommits = (await commitsRes.json()) as Array<{
        sha?: string;
        commit?: {
          message?: string;
          author?: { name?: string; date?: string };
        };
        author?: { login?: string } | null;
      }>;
      commitsSinceLast = (Array.isArray(rawCommits) ? rawCommits : [])
        .filter((c) => Boolean(c.sha))
        .map((c) => {
          const sha = String(c.sha || "");
          const msg = String(c.commit?.message || "").replace(/\r\n/g, "\n");
          const [first, ...rest] = msg.split("\n");
          return {
            sha,
            shortSha: sha.slice(0, 7),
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

  const suggestedTags = suggestNextVersions({
    latestTag,
    packageVersion,
    existingTags: tags,
  });

  const payload: ReleaseContextResponse = {
    owner,
    repo,
    branch,
    releases,
    tags,
    latestTag,
    packageVersion,
    hasPackageJson: pkgFile.exists,
    hasChangelog: clFile.exists,
    existingChangelog: clFile.content,
    compareUrl,
    commitsSinceLast,
    changedFiles,
    totalAdditions,
    totalDeletions,
    suggestedTags: {
      current: suggestedTags.current,
      currentReleased: suggestedTags.currentReleased,
      defaultTag: suggestedTags.defaultTag,
      patch: suggestedTags.patch,
      minor: suggestedTags.minor,
      major: suggestedTags.major,
    },
    quotas: {
      release: relQuota,
      changelog: clQuota,
    },
    isAdmin,
  };

  return NextResponse.json(payload, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}

const publishReleaseSchema = z.object({
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  branch: z.string().trim().min(1).max(120),
  action: z.enum(["publish_release", "commit_changelog_only"]).default("publish_release"),
  tagName: z.string().trim().min(1).max(80),
  releaseTitle: z.string().trim().min(1).max(160),
  releaseBody: z.string().max(40_000).default(""),
  draft: z.boolean().optional().default(false),
  prerelease: z.boolean().optional().default(false),
  updateChangelog: z.boolean().optional().default(true),
  fullChangelogContent: z.string().max(250_000).optional(),
  bumpPackageJson: z.boolean().optional().default(false),
  commitTitle: z.string().trim().max(200).optional(),
  coAuthors: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(100),
        email: z.string().trim().email().max(160),
      })
    )
    .max(10)
    .optional()
    .default([]),
});

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = publishReleaseSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid release payload." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const d = parsed.data;
  if (
    !isValidRepoSegment(d.owner) ||
    !isValidRepoSegment(d.repo) ||
    !isValidBranchName(d.branch)
  ) {
    return NextResponse.json(
      { error: "Invalid repository or branch name." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const guard = await requireWriteGuard(d.owner, d.repo);
  if (!guard.ok) return guard.response;
  const token = guard.token;

  let changelogCommitSha: string | null = null;
  let changelogCommitUrl: string | null = null;

  const shouldCommitFiles =
    (d.updateChangelog && Boolean(d.fullChangelogContent?.trim())) ||
    d.bumpPackageJson;

  if (shouldCommitFiles) {
    const refRes = await ghFetch(
      `/repos/${encodeURIComponent(d.owner)}/${encodeURIComponent(
        d.repo
      )}/git/ref/heads/${encodeURIComponent(d.branch)}`,
      { token }
    );
    if (!refRes.ok) {
      const err = await readGitHubError(refRes);
      return NextResponse.json(
        { error: `Could not read branch "${d.branch}": ${err}` },
        { status: refRes.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    const refData = (await refRes.json()) as { object?: { sha?: string } };
    const parentCommitSha = refData.object?.sha;
    if (!parentCommitSha) {
      return NextResponse.json(
        { error: "Could not resolve parent commit SHA." },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    const parentRes = await ghFetch(
      `/repos/${encodeURIComponent(d.owner)}/${encodeURIComponent(
        d.repo
      )}/git/commits/${parentCommitSha}`,
      { token }
    );
    if (!parentRes.ok) {
      return NextResponse.json(
        { error: await readGitHubError(parentRes) },
        { status: parentRes.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    const parentData = (await parentRes.json()) as { tree?: { sha?: string } };
    const baseTreeSha = parentData.tree?.sha;
    if (!baseTreeSha) {
      return NextResponse.json(
        { error: "Could not resolve base tree SHA." },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }

    const filesToCommit: Array<{ path: string; content: string }> = [];
    if (d.updateChangelog && d.fullChangelogContent?.trim()) {
      filesToCommit.push({
        path: "CHANGELOG.md",
        content: d.fullChangelogContent.endsWith("\n")
          ? d.fullChangelogContent
          : `${d.fullChangelogContent}\n`,
      });
    }

    if (d.bumpPackageJson) {
      const pkg = await fetchRepoFileText({
        owner: d.owner,
        repo: d.repo,
        path: "package.json",
        branch: d.branch,
        token,
      });
      if (pkg.exists && pkg.content) {
        try {
          const parsedPkg = JSON.parse(pkg.content) as Record<string, unknown>;
          const cleanVer = d.tagName.replace(/^v/i, "");
          if (/^\d+\.\d+\.\d+/.test(cleanVer)) {
            parsedPkg.version = cleanVer;
            filesToCommit.push({
              path: "package.json",
              content: `${JSON.stringify(parsedPkg, null, 2)}\n`,
            });
          }
        } catch {
          /* skip invalid package.json */
        }
      }
    }

    if (filesToCommit.length > 0) {
      const treeEntries: Array<{
        path: string;
        mode: string;
        type: "blob";
        sha: string;
      }> = [];

      for (const f of filesToCommit) {
        const blobRes = await ghFetch(
          `/repos/${encodeURIComponent(d.owner)}/${encodeURIComponent(
            d.repo
          )}/git/blobs`,
          {
            method: "POST",
            token,
            body: {
              content: encodeBase64Utf8(f.content),
              encoding: "base64",
            },
          }
        );
        if (!blobRes.ok) {
          return NextResponse.json(
            {
              error: `Failed creating blob for ${f.path}: ${await readGitHubError(
                blobRes
              )}`,
            },
            { status: blobRes.status, headers: { "Cache-Control": "no-store" } }
          );
        }
        const blobJson = (await blobRes.json()) as { sha?: string };
        if (!blobJson.sha) {
          return NextResponse.json(
            { error: `GitHub did not return a blob SHA for ${f.path}.` },
            { status: 500, headers: { "Cache-Control": "no-store" } }
          );
        }
        treeEntries.push({
          path: f.path,
          mode: "100644",
          type: "blob",
          sha: blobJson.sha,
        });
      }

      const newTreeRes = await ghFetch(
        `/repos/${encodeURIComponent(d.owner)}/${encodeURIComponent(
          d.repo
        )}/git/trees`,
        {
          method: "POST",
          token,
          body: { base_tree: baseTreeSha, tree: treeEntries },
        }
      );
      if (!newTreeRes.ok) {
        return NextResponse.json(
          { error: await readGitHubError(newTreeRes) },
          { status: newTreeRes.status, headers: { "Cache-Control": "no-store" } }
        );
      }
      const newTreeData = (await newTreeRes.json()) as { sha?: string };

      const commitMessage = combineCommitMessage(
        d.commitTitle || `chore(release): prepare ${d.tagName}`,
        filesToCommit.map((f) => `- Update \`${f.path}\` for ${d.tagName}`).join("\n"),
        `chore(release): prepare ${d.tagName}`,
        d.coAuthors
      );

      const newCommitRes = await ghFetch(
        `/repos/${encodeURIComponent(d.owner)}/${encodeURIComponent(
          d.repo
        )}/git/commits`,
        {
          method: "POST",
          token,
          body: {
            message: commitMessage,
            tree: newTreeData.sha,
            parents: [parentCommitSha],
          },
        }
      );
      if (!newCommitRes.ok) {
        return NextResponse.json(
          { error: await readGitHubError(newCommitRes) },
          {
            status: newCommitRes.status,
            headers: { "Cache-Control": "no-store" },
          }
        );
      }
      const newCommitData = (await newCommitRes.json()) as {
        sha?: string;
        html_url?: string;
      };
      if (!newCommitData.sha) {
        return NextResponse.json(
          { error: "GitHub did not return commit SHA." },
          { status: 500, headers: { "Cache-Control": "no-store" } }
        );
      }

      const updateRefRes = await ghFetch(
        `/repos/${encodeURIComponent(d.owner)}/${encodeURIComponent(
          d.repo
        )}/git/refs/heads/${encodeURIComponent(d.branch)}`,
        {
          method: "PATCH",
          token,
          body: { sha: newCommitData.sha, force: false },
        }
      );
      if (!updateRefRes.ok) {
        return NextResponse.json(
          { error: await readGitHubError(updateRefRes) },
          {
            status: updateRefRes.status,
            headers: { "Cache-Control": "no-store" },
          }
        );
      }

      changelogCommitSha = newCommitData.sha;
      changelogCommitUrl =
        newCommitData.html_url ||
        `https://github.com/${d.owner}/${d.repo}/commit/${newCommitData.sha}`;
    }
  }

  if (d.action === "commit_changelog_only") {
    return NextResponse.json(
      {
        ok: true,
        action: "commit_changelog_only",
        changelogCommitSha,
        changelogCommitUrl,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  }

  const createRelRes = await ghFetch(
    `/repos/${encodeURIComponent(d.owner)}/${encodeURIComponent(
      d.repo
    )}/releases`,
    {
      method: "POST",
      token,
      body: {
        tag_name: d.tagName,
        target_commitish: changelogCommitSha || d.branch,
        name: d.releaseTitle,
        body: d.releaseBody,
        draft: d.draft,
        prerelease: d.prerelease,
        make_latest: d.draft || d.prerelease ? "false" : "true",
      },
    }
  );

  if (!createRelRes.ok) {
    const err = await readGitHubError(createRelRes);
    return NextResponse.json(
      {
        error: changelogCommitSha
          ? `CHANGELOG updated (${changelogCommitSha.slice(
              0,
              7
            )}), but creating GitHub Release failed: ${err}`
          : `Failed creating GitHub Release: ${err}`,
      },
      { status: createRelRes.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  const relJson = (await createRelRes.json()) as {
    id?: number;
    tag_name?: string;
    name?: string;
    html_url?: string;
  };

  return NextResponse.json(
    {
      ok: true,
      action: "publish_release",
      release: {
        id: Number(relJson.id || 0),
        tagName: String(relJson.tag_name || d.tagName),
        name: String(relJson.name || d.releaseTitle),
        htmlUrl: String(
          relJson.html_url ||
            `https://github.com/${d.owner}/${d.repo}/releases/tag/${encodeURIComponent(
              d.tagName
            )}`
        ),
      },
      changelogCommitSha,
      changelogCommitUrl,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}
