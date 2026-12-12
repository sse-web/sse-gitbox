// @route-desc: Generate an AI commit title and description from staged file changes (Gemini / OpenAI / Groq / OpenRouter).
import { NextResponse } from "next/server";
import { z } from "zod";
import { generateAiCommitMessage } from "@/lib/ai-commit";
import { isUserLoggedIn } from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const commitGenSchema = z.object({
  owner: z.string().trim().min(1).max(100),
  repo: z.string().trim().min(1).max(120),
  branch: z.string().trim().min(1).max(120),
  operation: z
    .enum(["upload", "clean_replace", "delete", "wipe", "merge"])
    .default("upload"),
  style: z.enum(["conventional", "plain"]).default("conventional"),
  addedPaths: z.array(z.string().trim().max(500)).max(200).optional().default([]),
  modifiedPaths: z.array(z.string().trim().max(500)).max(200).optional().default([]),
  deletedPaths: z.array(z.string().trim().max(500)).max(200).optional().default([]),
  snippets: z
    .array(
      z.object({
        path: z.string().trim().min(1).max(500),
        status: z.enum(["added", "modified"]),
        content: z.string().max(3000),
        isDiff: z.boolean().optional(),
        additions: z.number().int().min(0).max(500_000).optional(),
        deletions: z.number().int().min(0).max(500_000).optional(),
      })
    )
    .max(10)
    .optional()
    .default([]),
  totalAdditions: z.number().int().min(0).max(1_000_000).optional(),
  totalDeletions: z.number().int().min(0).max(1_000_000).optional(),
  archiveName: z.string().trim().max(200).optional(),
  targetFolder: z.string().trim().max(300).optional(),
  headBranch: z.string().trim().max(120).optional(),
  baseBranch: z.string().trim().max(120).optional(),
  deletedCount: z.number().int().min(0).max(50_000).optional(),
});

export async function POST(req: Request) {
  const { loggedIn } = await isUserLoggedIn();
  if (!loggedIn) {
    return NextResponse.json(
      { error: "Sign in required to generate AI commit messages." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = commitGenSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ||
          "Invalid commit generation request.",
      },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  const result = await generateAiCommitMessage(parsed.data);
  return NextResponse.json(
    { ok: true, ...result },
    { headers: { "Cache-Control": "no-store" } }
  );
}
