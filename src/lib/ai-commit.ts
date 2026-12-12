export type CommitOperation =
  | "upload"
  | "clean_replace"
  | "delete"
  | "wipe"
  | "merge";

export type CommitStyle = "conventional" | "plain";

export interface CommitCodeSnippet {
  path: string;
  status: "added" | "modified";
  content: string;
  isDiff?: boolean;
  additions?: number;
  deletions?: number;
}

export interface GenerateCommitInput {
  owner: string;
  repo: string;
  branch: string;
  operation: CommitOperation;
  style: CommitStyle;
  addedPaths: string[];
  modifiedPaths: string[];
  deletedPaths: string[];
  snippets: CommitCodeSnippet[];
  totalAdditions?: number;
  totalDeletions?: number;
  archiveName?: string;
  targetFolder?: string;
  headBranch?: string;
  baseBranch?: string;
  deletedCount?: number;
}

export interface GenerateCommitResult {
  title: string;
  description: string;
  fullMessage: string;
  provider: "gemini" | "openai" | "groq" | "openrouter" | "smart-fallback";
  model: string;
  fallback: boolean;
}

const SYSTEM_PROMPT = `You are an expert software engineer generating Git commit messages like GitHub and VS Code Source Control.
Analyze the changed file paths, operation type, and unified git diffs (- removed lines, + added lines) carefully.

Rules:
1. Return ONLY a JSON object with keys "title" (string) and "description" (string).
2. "title":
   - Maximum 72 characters, single line, imperative mood, no trailing period.
   - Base the headline directly on the ACTUAL added/removed diff hunks and new files — not generic boilerplate.
   - If style is "conventional", start with a valid Conventional Commit prefix: feat, fix, chore, refactor, docs, style, perf, test, build, or ci (with an optional short scope like feat(diff): ...).
   - If style is "plain", write a concise, natural GitHub-style headline without a prefix.
   - If package.json or CHANGELOG.md diff shows a version bump, you may mention it concisely.
3. "description":
   - Write 2 to 5 short, concrete bullet points starting with "- " summarizing the exact changes seen in the diffs and new files.
   - Mention specific filenames, API routes, functions, components, or bug fixes directly observed in the diff lines.
   - Never invent files, features, or bug fixes not supported by the provided diffs or file list.
   - Keep total description under 650 characters.`;

function buildUserPrompt(input: GenerateCommitInput): string {
  const sections: string[] = [
    `Repository: ${input.owner}/${input.repo}`,
    `Branch: ${input.branch}`,
    `Operation: ${input.operation}`,
    `Style: ${input.style}`,
  ];

  if (input.archiveName) sections.push(`Source archive: ${input.archiveName}`);
  if (input.targetFolder) sections.push(`Target folder: /${input.targetFolder}`);
  if (input.headBranch && input.baseBranch) {
    sections.push(`Merge: ${input.headBranch} -> ${input.baseBranch}`);
  }
  if (typeof input.deletedCount === "number" && input.deletedCount > 0) {
    sections.push(`Cleared files count: ${input.deletedCount}`);
  }

  if (input.addedPaths.length > 0) {
    const shown = input.addedPaths.slice(0, 60);
    const extra = input.addedPaths.length - shown.length;
    sections.push(
      `Added files (${input.addedPaths.length}):\n${shown
        .map((p) => `+ ${p}`)
        .join("\n")}${extra > 0 ? `\n...and ${extra} more added files` : ""}`
    );
  }

  if (input.modifiedPaths.length > 0) {
    const shown = input.modifiedPaths.slice(0, 60);
    const extra = input.modifiedPaths.length - shown.length;
    sections.push(
      `Modified files (${input.modifiedPaths.length}):\n${shown
        .map((p) => `~ ${p}`)
        .join("\n")}${extra > 0 ? `\n...and ${extra} more modified files` : ""}`
    );
  }

  if (input.deletedPaths.length > 0) {
    const shown = input.deletedPaths.slice(0, 60);
    const extra = input.deletedPaths.length - shown.length;
    sections.push(
      `Deleted files (${input.deletedPaths.length}):\n${shown
        .map((p) => `- ${p}`)
        .join("\n")}${extra > 0 ? `\n...and ${extra} more deleted files` : ""}`
    );
  }

  if (
    typeof input.totalAdditions === "number" ||
    typeof input.totalDeletions === "number"
  ) {
    sections.push(
      `Diff stats: +${input.totalAdditions ?? 0} additions, -${input.totalDeletions ?? 0} deletions`
    );
  }

  if (input.snippets.length > 0) {
    sections.push(
      `Unified Git diffs & new file excerpts:\n${input.snippets
        .slice(0, 8)
        .map((s) => {
          const statTag =
            typeof s.additions === "number" || typeof s.deletions === "number"
              ? ` (+${s.additions ?? 0} / -${s.deletions ?? 0})`
              : "";
          const kindTag = s.isDiff ? "unified git diff" : s.status;
          return `=== ${s.path} [${kindTag}]${statTag} ===\n${s.content.slice(0, 2200)}`;
        })
        .join("\n\n")}`
    );
  }

  return sections.join("\n\n");
}

function cleanCommitParts(rawTitle: string, rawDescription: string): {
  title: string;
  description: string;
  fullMessage: string;
} {
  let title = (rawTitle || "")
    .replace(/[\r\n]+/g, " ")
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/\.+$/, "")
    .trim();
  if (title.length > 72) {
    title = `${title.slice(0, 69).trimEnd()}...`;
  }
  if (!title) {
    title = "chore: update repository files";
  }

  const description = (rawDescription || "")
    .replace(/\r\n/g, "\n")
    .trim()
    .slice(0, 2000);

  const fullMessage = description ? `${title}\n\n${description}` : title;
  return { title, description, fullMessage };
}

function parseJsonFromModelText(text: string): {
  title?: string;
  description?: string;
} | null {
  const cleaned = text.trim();
  const candidates = [cleaned];

  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) candidates.unshift(fenceMatch[1].trim());

  const braceStart = cleaned.indexOf("{");
  const braceEnd = cleaned.lastIndexOf("}");
  if (braceStart !== -1 && braceEnd > braceStart) {
    candidates.push(cleaned.slice(braceStart, braceEnd + 1));
  }

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand) as Record<string, unknown>;
      if (parsed && typeof parsed.title === "string") {
        return {
          title: parsed.title,
          description:
            typeof parsed.description === "string" ? parsed.description : "",
        };
      }
    } catch {
      /* try next candidate */
    }
  }
  return null;
}

async function callGemini(
  apiKey: string,
  model: string,
  userPrompt: string
): Promise<{ title: string; description: string; model: string } | null> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  // Omit deprecated sampling params (temperature/topP/topK) for Gemini 3.5+ / 4 models
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: SYSTEM_PROMPT }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: userPrompt }],
        },
      ],
      generationConfig: {
        maxOutputTokens: 512,
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          properties: {
            title: { type: "STRING" },
            description: { type: "STRING" },
          },
          required: ["title", "description"],
        },
      },
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) return null;

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const rawText =
    data.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || "")
      .join("")
      .trim() || "";

  const parsed = parseJsonFromModelText(rawText);
  if (!parsed?.title) return null;
  return {
    title: parsed.title,
    description: parsed.description || "",
    model,
  };
}

async function callOpenAiCompatible(params: {
  endpoint: string;
  apiKey: string;
  model: string;
  userPrompt: string;
  useMaxCompletionTokens?: boolean;
  extraHeaders?: Record<string, string>;
}): Promise<{ title: string; description: string; model: string } | null> {
  const bodyPayload: Record<string, unknown> = {
    model: params.model,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: params.userPrompt },
    ],
  };

  if (params.useMaxCompletionTokens) {
    bodyPayload.max_completion_tokens = 512;
  } else {
    bodyPayload.max_tokens = 512;
    bodyPayload.temperature = 0.25;
  }

  const res = await fetch(params.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${params.apiKey}`,
      ...(params.extraHeaders || {}),
    },
    body: JSON.stringify(bodyPayload),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) return null;
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawText = data.choices?.[0]?.message?.content?.trim() || "";
  const parsed = parseJsonFromModelText(rawText);
  if (!parsed?.title) return null;
  return {
    title: parsed.title,
    description: parsed.description || "",
    model: params.model,
  };
}

/**
 * Deterministic fallback so the Generate button always produces a clean,
 * structured commit message even when no AI API key is set yet.
 */
function buildSmartFallback(input: GenerateCommitInput): GenerateCommitResult {
  const conv = input.style === "conventional";
  const allTouched = [
    ...input.addedPaths,
    ...input.modifiedPaths,
    ...input.deletedPaths,
  ];

  let detectedVersion = "";
  for (const s of input.snippets) {
    if (s.path.toLowerCase().endsWith("package.json")) {
      const m = s.content.match(/"version"\s*:\s*"([^"]+)"/);
      if (m?.[1]) detectedVersion = `v${m[1]}`;
    }
  }

  let title = "";
  const bullets: string[] = [];

  if (input.operation === "merge") {
    const head = input.headBranch || "sse-gitbox";
    const base = input.baseBranch || "main";
    title = conv
      ? `chore: merge ${head} into ${base}${detectedVersion ? ` (${detectedVersion})` : ""}`
      : `Merge ${head} into ${base}${detectedVersion ? ` (${detectedVersion})` : ""}`;
    bullets.push(`- Merge updates from \`${head}\` into \`${base}\``);
    if (input.addedPaths.length + input.modifiedPaths.length > 0) {
      bullets.push(
        `- Include ${input.addedPaths.length + input.modifiedPaths.length} staged file update(s)`
      );
    }
  } else if (input.operation === "wipe") {
    const scope = input.targetFolder ? `/${input.targetFolder}` : input.branch;
    title = conv
      ? `chore: clear existing files on ${scope}`
      : `Clear existing files on ${scope}`;
    bullets.push(
      `- Remove existing files on \`${scope}\` prior to fresh upload`
    );
    if (input.deletedCount) {
      bullets.push(`- Cleared ${input.deletedCount} file(s)`);
    }
  } else if (input.operation === "delete") {
    const count = input.deletedPaths.length;
    const singleName =
      count === 1 ? input.deletedPaths[0].split("/").pop() : "";
    title =
      count === 1 && singleName
        ? conv
          ? `chore: remove ${singleName}`
          : `Remove ${singleName}`
        : conv
          ? `chore: delete ${count} file${count === 1 ? "" : "s"}`
          : `Delete ${count} file${count === 1 ? "" : "s"}`;
    for (const p of input.deletedPaths.slice(0, 5)) {
      bullets.push(`- Delete \`${p}\``);
    }
    if (count > 5) {
      bullets.push(`- Remove ${count - 5} additional file(s)`);
    }
  } else {
    const total = input.addedPaths.length + input.modifiedPaths.length;
    const onlyAdded =
      input.addedPaths.length > 0 && input.modifiedPaths.length === 0;
    const prefix = onlyAdded ? "feat" : "chore";

    if (total === 1) {
      const onlyFile = (input.addedPaths[0] || input.modifiedPaths[0])
        .split("/")
        .pop();
      title = conv
        ? `${prefix}: ${onlyAdded ? "add" : "update"} ${onlyFile}`
        : `${onlyAdded ? "Add" : "Update"} ${onlyFile}`;
    } else if (input.targetFolder) {
      title = conv
        ? `${prefix}: update ${input.targetFolder} (${total} files)${detectedVersion ? ` ${detectedVersion}` : ""}`
        : `Update ${input.targetFolder} (${total} files)${detectedVersion ? ` ${detectedVersion}` : ""}`;
    } else if (input.archiveName) {
      const cleanArc = input.archiveName.replace(/\.zip$/i, "");
      title = conv
        ? `${prefix}: apply ${cleanArc}${detectedVersion ? ` (${detectedVersion})` : ""}`
        : `Apply ${cleanArc}${detectedVersion ? ` (${detectedVersion})` : ""}`;
    } else {
      title = conv
        ? `${prefix}: ${onlyAdded ? "add" : "update"} ${total} file${total === 1 ? "" : "s"}${detectedVersion ? ` (${detectedVersion})` : ""}`
        : `${onlyAdded ? "Add" : "Update"} ${total} file${total === 1 ? "" : "s"}${detectedVersion ? ` (${detectedVersion})` : ""}`;
    }

    if (input.addedPaths.length > 0) {
      bullets.push(
        `- Add ${input.addedPaths.length} file${input.addedPaths.length === 1 ? "" : "s"}: ${input.addedPaths
          .slice(0, 3)
          .map((p) => `\`${p}\``)
          .join(", ")}${input.addedPaths.length > 3 ? ", ..." : ""}`
      );
    }
    if (input.modifiedPaths.length > 0) {
      const diffLineStats =
        (input.totalAdditions ?? 0) > 0 || (input.totalDeletions ?? 0) > 0
          ? ` (+${input.totalAdditions ?? 0} / -${input.totalDeletions ?? 0} lines)`
          : "";
      bullets.push(
        `- Update ${input.modifiedPaths.length} file${input.modifiedPaths.length === 1 ? "" : "s"}${diffLineStats}: ${input.modifiedPaths
          .slice(0, 3)
          .map((p) => `\`${p}\``)
          .join(", ")}${input.modifiedPaths.length > 3 ? ", ..." : ""}`
      );
    }
    if (allTouched.length === 0) {
      bullets.push(`- Update repository files on \`${input.branch}\``);
    }
  }

  const cleaned = cleanCommitParts(title, bullets.join("\n"));
  return {
    ...cleaned,
    provider: "smart-fallback",
    model: "heuristic",
    fallback: true,
  };
}

export async function generateAiCommitMessage(
  input: GenerateCommitInput
): Promise<GenerateCommitResult> {
  const userPrompt = buildUserPrompt(input);
  const preferred = (process.env.AI_COMMIT_PROVIDER || "auto")
    .trim()
    .toLowerCase();

  const geminiKey = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_AI_API_KEY ||
    ""
  ).trim();
  const openaiKey = (process.env.OPENAI_API_KEY || "").trim();
  const groqKey = (process.env.GROQ_API_KEY || "").trim();
  const openrouterKey = (process.env.OPENROUTER_API_KEY || "").trim();

  const geminiPrimary = (
    process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"
  ).trim();
  const geminiSecondary = "gemini-3.8-flash";
  const openaiModel = (process.env.OPENAI_MODEL || "gpt-5-mini").trim();
  const groqModel = (process.env.GROQ_MODEL || "openai/gpt-oss-20b").trim();
  const openrouterModel = (
    process.env.OPENROUTER_MODEL || "openrouter/free"
  ).trim();

  type AiProvider = "gemini" | "openai" | "groq" | "openrouter";

  const tryProvider = async (
    name: AiProvider
  ): Promise<GenerateCommitResult | null> => {
    try {
      if (name === "gemini" && geminiKey) {
        const first = await callGemini(geminiKey, geminiPrimary, userPrompt);
        if (first) {
          return {
            ...cleanCommitParts(first.title, first.description),
            provider: "gemini",
            model: first.model,
            fallback: false,
          };
        }
        if (geminiPrimary !== geminiSecondary) {
          const second = await callGemini(
            geminiKey,
            geminiSecondary,
            userPrompt
          );
          if (second) {
            return {
              ...cleanCommitParts(second.title, second.description),
              provider: "gemini",
              model: second.model,
              fallback: false,
            };
          }
        }
      }

      if (name === "openai" && openaiKey) {
        const isReasoningTier = /^(gpt-5|o1|o3|o4)/i.test(openaiModel);
        const res = await callOpenAiCompatible({
          endpoint: "https://api.openai.com/v1/chat/completions",
          apiKey: openaiKey,
          model: openaiModel,
          userPrompt,
          useMaxCompletionTokens: isReasoningTier,
        });
        if (res) {
          return {
            ...cleanCommitParts(res.title, res.description),
            provider: "openai",
            model: res.model,
            fallback: false,
          };
        }
      }

      if (name === "groq" && groqKey) {
        const res = await callOpenAiCompatible({
          endpoint: "https://api.groq.com/openai/v1/chat/completions",
          apiKey: groqKey,
          model: groqModel,
          userPrompt,
        });
        if (res) {
          return {
            ...cleanCommitParts(res.title, res.description),
            provider: "groq",
            model: res.model,
            fallback: false,
          };
        }
      }

      if (name === "openrouter" && openrouterKey) {
        const res = await callOpenAiCompatible({
          endpoint: "https://openrouter.ai/api/v1/chat/completions",
          apiKey: openrouterKey,
          model: openrouterModel,
          userPrompt,
          extraHeaders: {
            "HTTP-Referer": (
              process.env.NEXT_PUBLIC_APP_URL || "https://sse-gitbox.vercel.app"
            ).trim(),
            "X-Title": "SSE GitBox",
          },
        });
        if (res) {
          return {
            ...cleanCommitParts(res.title, res.description),
            provider: "openrouter",
            model: res.model,
            fallback: false,
          };
        }
      }
    } catch {
      /* move to next fallback provider */
    }
    return null;
  };

  const defaultOrder: AiProvider[] = [
    "gemini",
    "openai",
    "groq",
    "openrouter",
  ];
  const order: AiProvider[] =
    preferred === "gemini" ||
    preferred === "openai" ||
    preferred === "groq" ||
    preferred === "openrouter"
      ? [preferred, ...defaultOrder.filter((p) => p !== preferred)]
      : defaultOrder;

  for (const prov of order) {
    const out = await tryProvider(prov);
    if (out) return out;
  }

  return buildSmartFallback(input);
}
