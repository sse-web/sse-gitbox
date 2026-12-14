// @route-desc: Inspect repository tree & package.json to detect languages/frameworks and recommend matching predefined GitHub Actions.
import { NextResponse } from "next/server";
import { z } from "zod";
import { extractRepoSignals, matchActionsForRepo } from "@/lib/action-detector";
import { listWorkflowActions } from "@/lib/actions-catalog";
import { ghFetch, isValidRepoSegment } from "@/lib/github-api";
import { isUserLoggedIn, resolveReadToken } from "@/lib/github-session";
import type { RepoActionsDetectResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const detectSchema = z.object({
  owner: z.string().trim().min(1),
  repo: z.string().trim().min(1),
  branch: z.string().trim().min(1).max(120).default("main"),
  paths: z.array(z.string()).max(6000).optional().default([]),
});

function decodeBase64Utf8(b64: string): string {
  return Buffer.from(b64.replace(/\s+/g, ""), "base64").toString("utf8");
}

async function fetchPackageJsonText(params: {
  owner: string;
  repo: string;
  branch: string;
  filePath: string;
  token: string | null;
}): Promise<string | null> {
  const res = await ghFetch(
    `/repos/${encodeURIComponent(params.owner)}/${encodeURIComponent(
      params.repo
    )}/contents/${params.filePath
      .split("/")
      .map(encodeURIComponent)
      .join("/")}?ref=${encodeURIComponent(params.branch)}`,
    { token: params.token }
  );
  if (!res.ok) return null;
  const j = (await res.json()) as { content?: string; encoding?: string };
  if (typeof j.content === "string" && j.encoding === "base64") {
    return decodeBase64Utf8(j.content);
  }
  return null;
}

export async function POST(req: Request) {
  const raw = await req.json().catch(() => null);
  const parsed = detectSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Valid owner, repo, and branch are required." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { owner, repo, branch, paths } = parsed.data;
  if (!isValidRepoSegment(owner) || !isValidRepoSegment(repo)) {
    return NextResponse.json(
      { error: "Invalid repository identifier." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const [token, { sseSession }] = await Promise.all([
    resolveReadToken(),
    isUserLoggedIn(),
  ]);

  // Check root package.json + up to 2 nested package.json files (e.g. mobile/package.json or apps/mobile/package.json)
  const pkgCandidates = paths
    .filter((p) => p.toLowerCase() === "package.json" || p.toLowerCase().endsWith("/package.json"))
    .filter((p) => !p.toLowerCase().includes("node_modules/"))
    .sort((a, b) => a.split("/").length - b.split("/").length)
    .slice(0, 3);

  const [approvedActions, pkgTexts] = await Promise.all([
    listWorkflowActions({
      status: "approved",
      viewerSub: sseSession?.user?.sub || null,
    }),
    Promise.all(
      pkgCandidates.map((filePath) =>
        fetchPackageJsonText({ owner, repo, branch, filePath, token }).catch(
          () => null
        )
      )
    ),
  ]);

  // Merge dependencies across root + monorepo/mobile package.json files
  const mergedDeps: Record<string, unknown> = {};
  for (const txt of pkgTexts) {
    if (!txt) continue;
    try {
      const pj = JSON.parse(txt) as {
        dependencies?: Record<string, unknown>;
        devDependencies?: Record<string, unknown>;
      };
      Object.assign(mergedDeps, pj.dependencies || {}, pj.devDependencies || {});
    } catch {
      /* ignore */
    }
  }
  const mergedPackageJsonText =
    Object.keys(mergedDeps).length > 0
      ? JSON.stringify({ dependencies: mergedDeps })
      : null;

  const { detectedLanguages, detectedPackages, installedWorkflows } =
    extractRepoSignals({
      paths,
      packageJsonText: mergedPackageJsonText,
    });

  const recommendations = matchActionsForRepo({
    actions: approvedActions,
    paths,
    detectedLanguages,
    detectedPackages,
    installedWorkflows,
  });

  const payload: RepoActionsDetectResponse = {
    owner,
    repo,
    branch,
    detectedLanguages,
    detectedPackages: detectedPackages.slice(0, 80),
    installedWorkflows,
    recommendations,
  };

  return NextResponse.json(payload, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
