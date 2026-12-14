// @route-desc: Commit one or multiple predefined GitHub Action workflow YAML files into .github/workflows/ atomically.
import { NextResponse } from "next/server";
import { z } from "zod";
import { normalizeWorkflowFilename } from "@/lib/actions-catalog";
import { combineCommitMessage } from "@/lib/commit-context";
import {
  ghFetch,
  isValidBranchName,
  isValidRepoSegment,
  readGitHubError,
} from "@/lib/github-api";
import { requireWriteGuard } from "@/lib/github-session";
import { getActionsCollection, isMongoConfigured } from "@/lib/mongodb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const installSchema = z.object({
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  branch: z.string().trim().min(1).max(120),
  files: z
    .array(
      z.object({
        filename: z.string().trim().min(3).max(120),
        yaml: z.string().min(10).max(50_000),
        actionSlug: z.string().trim().max(64).optional(),
      })
    )
    .min(1, "Select at least one workflow action to add.")
    .max(15),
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
  const raw = await req.json().catch(() => null);
  const parsed = installSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid workflow install payload." },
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

  // 1. Resolve current branch HEAD commit & base tree
  const refRes = await ghFetch(
    `/repos/${encodeURIComponent(d.owner)}/${encodeURIComponent(
      d.repo
    )}/git/ref/heads/${encodeURIComponent(d.branch)}`,
    { token }
  );
  if (!refRes.ok) {
    return NextResponse.json(
      { error: `Could not read branch "${d.branch}": ${await readGitHubError(refRes)}` },
      { status: refRes.status, headers: { "Cache-Control": "no-store" } }
    );
  }
  const refJson = (await refRes.json()) as { object?: { sha?: string } };
  const parentSha = refJson.object?.sha;
  if (!parentSha) {
    return NextResponse.json(
      { error: "Could not resolve parent commit SHA." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  const commitRes = await ghFetch(
    `/repos/${encodeURIComponent(d.owner)}/${encodeURIComponent(
      d.repo
    )}/git/commits/${parentSha}`,
    { token }
  );
  if (!commitRes.ok) {
    return NextResponse.json(
      { error: await readGitHubError(commitRes) },
      { status: commitRes.status, headers: { "Cache-Control": "no-store" } }
    );
  }
  const commitJson = (await commitRes.json()) as { tree?: { sha?: string } };
  const baseTreeSha = commitJson.tree?.sha;
  if (!baseTreeSha) {
    return NextResponse.json(
      { error: "Could not resolve base tree SHA." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  // 2. Create Git blobs for each .github/workflows/<filename>
  const treeEntries: Array<{
    path: string;
    mode: string;
    type: "blob";
    sha: string;
  }> = [];
  const installedPaths: string[] = [];

  for (const item of d.files) {
    const cleanFilename = normalizeWorkflowFilename(item.filename);
    const fullPath = `.github/workflows/${cleanFilename}`;
    const content = item.yaml.endsWith("\n") ? item.yaml : `${item.yaml}\n`;
    const blobRes = await ghFetch(
      `/repos/${encodeURIComponent(d.owner)}/${encodeURIComponent(
        d.repo
      )}/git/blobs`,
      {
        method: "POST",
        token,
        body: {
          content: Buffer.from(content, "utf8").toString("base64"),
          encoding: "base64",
        },
      }
    );
    if (!blobRes.ok) {
      return NextResponse.json(
        { error: `Failed uploading ${fullPath}: ${await readGitHubError(blobRes)}` },
        { status: blobRes.status, headers: { "Cache-Control": "no-store" } }
      );
    }
    const blobJson = (await blobRes.json()) as { sha?: string };
    if (!blobJson.sha) {
      return NextResponse.json(
        { error: `GitHub did not return blob SHA for ${fullPath}.` },
        { status: 500, headers: { "Cache-Control": "no-store" } }
      );
    }
    treeEntries.push({
      path: fullPath,
      mode: "100644",
      type: "blob",
      sha: blobJson.sha,
    });
    installedPaths.push(fullPath);
  }

  // 3. Create tree + commit + update branch ref
  const treeRes = await ghFetch(
    `/repos/${encodeURIComponent(d.owner)}/${encodeURIComponent(
      d.repo
    )}/git/trees`,
    {
      method: "POST",
      token,
      body: { base_tree: baseTreeSha, tree: treeEntries },
    }
  );
  if (!treeRes.ok) {
    return NextResponse.json(
      { error: await readGitHubError(treeRes) },
      { status: treeRes.status, headers: { "Cache-Control": "no-store" } }
    );
  }
  const treeJson = (await treeRes.json()) as { sha?: string };

  const defaultTitle =
    installedPaths.length === 1
      ? `ci: add ${installedPaths[0].split("/").pop()} workflow`
      : `ci: add ${installedPaths.length} GitHub Actions workflows`;

  const fullMessage = combineCommitMessage(
    d.commitTitle || defaultTitle,
    installedPaths.map((p) => `- Add \`${p}\``).join("\n"),
    defaultTitle,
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
        message: fullMessage,
        tree: treeJson.sha,
        parents: [parentSha],
      },
    }
  );
  if (!newCommitRes.ok) {
    return NextResponse.json(
      { error: await readGitHubError(newCommitRes) },
      { status: newCommitRes.status, headers: { "Cache-Control": "no-store" } }
    );
  }
  const newCommitJson = (await newCommitRes.json()) as {
    sha?: string;
    html_url?: string;
  };
  if (!newCommitJson.sha) {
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
      body: { sha: newCommitJson.sha, force: false },
    }
  );
  if (!updateRefRes.ok) {
    const err = await readGitHubError(updateRefRes);
    return NextResponse.json(
      {
        error: `Could not push workflow commit (ensure GitHub App has Workflows: Read & Write permission): ${err}`,
      },
      { status: updateRefRes.status, headers: { "Cache-Control": "no-store" } }
    );
  }

  // Increment install counts in MongoDB (non-blocking best-effort)
  const slugs = d.files
    .map((f) => f.actionSlug)
    .filter((s): s is string => Boolean(s));
  if (slugs.length > 0 && isMongoConfigured()) {
    try {
      const col = await getActionsCollection();
      await col.updateMany(
        { slug: { $in: slugs } },
        { $inc: { installCount: 1 } }
      );
    } catch {
      /* ignore telemetry error */
    }
  }

  return NextResponse.json(
    {
      ok: true,
      commitSha: newCommitJson.sha,
      commitUrl:
        newCommitJson.html_url ||
        `https://github.com/${d.owner}/${d.repo}/commit/${newCommitJson.sha}`,
      installedPaths,
    },
    { status: 201, headers: { "Cache-Control": "no-store" } }
  );
}
