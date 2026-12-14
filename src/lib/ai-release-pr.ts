export type AiProviderName =
  | "gemini"
  | "openai"
  | "groq"
  | "openrouter"
  | "smart-fallback";

export interface SemVerParts {
  major: number;
  minor: number;
  patch: number;
  prefix: string;
}

export function parseSemVer(raw?: string | null): SemVerParts | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  const m = cleaned.match(/^(v?)(\d+)\.(\d+)\.(\d+)/i);
  if (!m) return null;
  return {
    prefix: m[1] || "v",
    major: Number(m[2]),
    minor: Number(m[3]),
    patch: Number(m[4]),
  };
}

export function compareSemVer(a: string, b: string): number {
  const pa = parseSemVer(a);
  const pb = parseSemVer(b);
  if (!pa && !pb) return a.localeCompare(b);
  if (!pa) return -1;
  if (!pb) return 1;
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  return pa.patch - pb.patch;
}

export function suggestNextVersions(params: {
  latestTag: string | null;
  packageVersion: string | null;
  existingTags?: string[];
}): {
  current: string;
  currentReleased: boolean;
  defaultTag: string;
  patch: string;
  minor: string;
  major: string;
  baseVersion: string | null;
} {
  const pkgParsed = parseSemVer(params.packageVersion);
  const tagParsed = parseSemVer(params.latestTag);
  const prefix =
    params.latestTag?.trim().startsWith("v") || !params.latestTag ? "v" : "";

  const normalizedExisting = new Set<string>(
    [params.latestTag || "", ...(params.existingTags || [])]
      .map((t) => {
        const p = parseSemVer(t);
        return p ? `${p.major}.${p.minor}.${p.patch}` : "";
      })
      .filter(Boolean)
  );

  if (!pkgParsed && !tagParsed) {
    return {
      current: "v1.0.0",
      currentReleased: false,
      defaultTag: "v1.0.0",
      patch: "v1.0.1",
      minor: "v1.1.0",
      major: "v2.0.0",
      baseVersion: "1.0.0",
    };
  }

  // Pick the highest version between package.json and latest GitHub tag as the current version
  let top = pkgParsed || tagParsed!;
  if (pkgParsed && tagParsed) {
    const cmp = compareSemVer(
      `${pkgParsed.major}.${pkgParsed.minor}.${pkgParsed.patch}`,
      `${tagParsed.major}.${tagParsed.minor}.${tagParsed.patch}`
    );
    top = cmp >= 0 ? pkgParsed : tagParsed;
  }

  const bareCurrent = `${top.major}.${top.minor}.${top.patch}`;
  const current = `${prefix}${bareCurrent}`;
  const currentReleased = normalizedExisting.has(bareCurrent);
  const patch = `${prefix}${top.major}.${top.minor}.${top.patch + 1}`;
  const minor = `${prefix}${top.major}.${top.minor + 1}.0`;
  const major = `${prefix}${top.major + 1}.0.0`;

  // If the current package.json version (e.g. 1.1.0) hasn't been released on GitHub yet,
  // default to releasing Current (v1.1.0) instead of skipping to v1.2.0!
  const defaultTag = !currentReleased ? current : patch;

  return {
    current,
    currentReleased,
    defaultTag,
    patch,
    minor,
    major,
    baseVersion: bareCurrent,
  };
}

export function mergeChangelogContent(
  existingChangelog: string,
  newSection: string
): string {
  const cleanSection = newSection.trim();
  if (!cleanSection) return existingChangelog;

  if (!existingChangelog || !existingChangelog.trim()) {
    return `# Changelog\n\nAll notable changes to this project will be documented in this file.\n\nThe format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).\n\n---\n\n${cleanSection}\n`;
  }

  const normalized = existingChangelog.replace(/\r\n/g, "\n");
  const firstHeadingMatch = normalized.match(/^##\s+\[?v?\d+\.\d+\.\d+/m);
  if (firstHeadingMatch && typeof firstHeadingMatch.index === "number") {
    const idx = firstHeadingMatch.index;
    const before = normalized.slice(0, idx).trimEnd();
    const after = normalized.slice(idx);
    return `${before}\n\n${cleanSection}\n\n---\n\n${after}`;
  }

  return `${normalized.trimEnd()}\n\n---\n\n${cleanSection}\n`;
}

function parseJsonObject(text: string): Record<string, unknown> | null {
  const cleaned = text.trim();
  const candidates = [cleaned];
  const fence = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) candidates.unshift(fence[1].trim());
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(cleaned.slice(firstBrace, lastBrace + 1));
  }
  for (const cand of candidates) {
    try {
      const obj = JSON.parse(cand) as Record<string, unknown>;
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        return obj;
      }
    } catch {
      /* try next */
    }
  }
  return null;
}

async function runStructuredAiJson(params: {
  systemPrompt: string;
  userPrompt: string;
  requiredFields: string[];
  maxTokens?: number;
}): Promise<{
  data: Record<string, unknown>;
  provider: Exclude<AiProviderName, "smart-fallback">;
  model: string;
} | null> {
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
  const maxTokens = params.maxTokens ?? 1400;

  const hasRequired = (obj: Record<string, unknown> | null): obj is Record<string, unknown> => {
    if (!obj) return false;
    return params.requiredFields.every(
      (k) => typeof obj[k] === "string" && String(obj[k]).trim().length > 0
    );
  };

  const callGeminiJson = async (model: string) => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(geminiKey)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: params.systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: params.userPrompt }] }],
        generationConfig: {
          maxOutputTokens: maxTokens,
          responseMimeType: "application/json",
        },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(22_000),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw =
      j.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || "")
        .join("")
        .trim() || "";
    const parsed = parseJsonObject(raw);
    return hasRequired(parsed) ? { data: parsed, model } : null;
  };

  const callOpenAiCompat = async (opts: {
    endpoint: string;
    apiKey: string;
    model: string;
    useMaxCompletionTokens?: boolean;
    extraHeaders?: Record<string, string>;
  }) => {
    const body: Record<string, unknown> = {
      model: opts.model,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: params.systemPrompt },
        { role: "user", content: params.userPrompt },
      ],
    };
    if (opts.useMaxCompletionTokens) body.max_completion_tokens = maxTokens;
    else {
      body.max_tokens = maxTokens;
      body.temperature = 0.25;
    }
    const res = await fetch(opts.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${opts.apiKey}`,
        ...(opts.extraHeaders || {}),
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(22_000),
    });
    if (!res.ok) return null;
    const j = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = j.choices?.[0]?.message?.content?.trim() || "";
    const parsed = parseJsonObject(raw);
    return hasRequired(parsed) ? { data: parsed, model: opts.model } : null;
  };

  type Prov = Exclude<AiProviderName, "smart-fallback">;
  const defaultOrder: Prov[] = ["gemini", "openai", "groq", "openrouter"];
  const order: Prov[] =
    preferred === "gemini" ||
    preferred === "openai" ||
    preferred === "groq" ||
    preferred === "openrouter"
      ? [preferred, ...defaultOrder.filter((p) => p !== preferred)]
      : defaultOrder;

  for (const prov of order) {
    try {
      if (prov === "gemini" && geminiKey) {
        const r1 = await callGeminiJson(geminiPrimary);
        if (r1) return { ...r1, provider: "gemini" };
        if (geminiPrimary !== geminiSecondary) {
          const r2 = await callGeminiJson(geminiSecondary);
          if (r2) return { ...r2, provider: "gemini" };
        }
      }
      if (prov === "openai" && openaiKey) {
        const r = await callOpenAiCompat({
          endpoint: "https://api.openai.com/v1/chat/completions",
          apiKey: openaiKey,
          model: openaiModel,
          useMaxCompletionTokens: /^(gpt-5|o1|o3|o4)/i.test(openaiModel),
        });
        if (r) return { ...r, provider: "openai" };
      }
      if (prov === "groq" && groqKey) {
        const r = await callOpenAiCompat({
          endpoint: "https://api.groq.com/openai/v1/chat/completions",
          apiKey: groqKey,
          model: groqModel,
        });
        if (r) return { ...r, provider: "groq" };
      }
      if (prov === "openrouter" && openrouterKey) {
        const r = await callOpenAiCompat({
          endpoint: "https://openrouter.ai/api/v1/chat/completions",
          apiKey: openrouterKey,
          model: openrouterModel,
          extraHeaders: {
            "HTTP-Referer": (
              process.env.NEXT_PUBLIC_APP_URL || "https://sse-gitbox.vercel.app"
            ).trim(),
            "X-Title": "SSE GitBox",
          },
        });
        if (r) return { ...r, provider: "openrouter" };
      }
    } catch {
      /* fall through to next provider */
    }
  }
  return null;
}

export interface GenerateReleaseInput {
  owner: string;
  repo: string;
  branch: string;
  mode: "release" | "changelog" | "both";
  requestedTag?: string;
  latestTag: string | null;
  previousReleases: Array<{ tagName: string; name: string; body: string }>;
  packageVersion: string | null;
  existingChangelog: string;
  commits: Array<{
    shortSha: string;
    title: string;
    body: string;
    authorName: string;
    date: string;
  }>;
  changedFiles: Array<{
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    patch?: string;
  }>;
}

export interface GenerateReleaseResult {
  recommendedBump: "major" | "minor" | "patch";
  suggestedTag: string;
  releaseTitle: string;
  releaseBody: string;
  changelogSection: string;
  fullChangelogPreview: string;
  provider: AiProviderName;
  model: string;
  fallback: boolean;
}

const RELEASE_SYSTEM_PROMPT = `You are a senior release engineer drafting GitHub Releases and Keep-a-Changelog entries.
Analyze the previous releases, commits since the last release, and changed file diffs carefully.

Return ONLY a JSON object with keys:
- "recommendedBump": one of "major", "minor", or "patch"
- "releaseTitle": concise release title (e.g. "v3.10.0 — AI Releaser, PR Generator & Co-Authors")
- "releaseBody": clean GitHub Release Markdown with sections like "### Highlights", "### Added", "### Changed", "### Fixed" (include only sections backed by real commits/files; never invent changes)
- "changelogSection": Keep-a-Changelog Markdown starting with "## [<version>] - <YYYY-MM-DD>" using "### Added", "### Changed", "### Fixed" bullets referencing concrete files/features from the commits and diffs.`;

function buildFallbackRelease(
  input: GenerateReleaseInput,
  todayIso: string
): GenerateReleaseResult {
  const suggestions = suggestNextVersions({
    latestTag: input.latestTag,
    packageVersion: input.packageVersion,
  });

  const added: string[] = [];
  const fixed: string[] = [];
  const changed: string[] = [];
  let hasBreaking = false;

  for (const c of input.commits) {
    const t = c.title.trim();
    const low = t.toLowerCase();
    if (low.includes("breaking") || /^[a-z]+(\([^)]+\))?!:/.test(low)) {
      hasBreaking = true;
    }
    const line = `- ${t} (\`${c.shortSha}\`)`;
    if (/^feat(\([^)]+\))?!?:/i.test(t) || low.startsWith("add ")) {
      added.push(line);
    } else if (/^fix(\([^)]+\))?!?:/i.test(t) || low.startsWith("fix ")) {
      fixed.push(line);
    } else if (!/^merge /i.test(t)) {
      changed.push(line);
    }
  }

  const recommendedBump: "major" | "minor" | "patch" = hasBreaking
    ? "major"
    : added.length > 0
      ? "minor"
      : "patch";
  const tag =
    input.requestedTag?.trim() || suggestions[recommendedBump] || "v0.1.0";
  const bareVer = tag.replace(/^v/i, "");

  const sections: string[] = [];
  if (added.length > 0) sections.push(`### Added\n${added.slice(0, 12).join("\n")}`);
  if (changed.length > 0)
    sections.push(`### Changed\n${changed.slice(0, 12).join("\n")}`);
  if (fixed.length > 0) sections.push(`### Fixed\n${fixed.slice(0, 12).join("\n")}`);

  if (sections.length === 0) {
    const filesNote =
      input.changedFiles.length > 0
        ? `- Updated ${input.changedFiles.length} file(s): ${input.changedFiles
            .slice(0, 5)
            .map((f) => `\`${f.filename}\``)
            .join(", ")}`
        : `- Maintenance release from \`${input.branch}\``;
    sections.push(`### Changed\n${filesNote}`);
  }

  const compareFooter = input.latestTag
    ? `\n\n**Full Changelog**: https://github.com/${input.owner}/${input.repo}/compare/${encodeURIComponent(
        input.latestTag
      )}...${encodeURIComponent(tag)}`
    : "";

  const releaseBody = `${sections.join("\n\n")}${compareFooter}`;
  const changelogSection = `## [${bareVer}] - ${todayIso}\n\n${sections.join(
    "\n\n"
  )}`;

  return {
    recommendedBump,
    suggestedTag: tag,
    releaseTitle: `${tag} — ${input.repo} Release`,
    releaseBody,
    changelogSection,
    fullChangelogPreview: mergeChangelogContent(
      input.existingChangelog,
      changelogSection
    ),
    provider: "smart-fallback",
    model: "heuristic",
    fallback: true,
  };
}

export async function generateAiReleaseAndChangelog(
  input: GenerateReleaseInput
): Promise<GenerateReleaseResult> {
  const todayIso = new Date().toISOString().slice(0, 10);
  const suggestions = suggestNextVersions({
    latestTag: input.latestTag,
    packageVersion: input.packageVersion,
  });

  const promptParts: string[] = [
    `Repository: ${input.owner}/${input.repo}`,
    `Branch: ${input.branch}`,
    `Date (UTC): ${todayIso}`,
    `Mode: ${input.mode}`,
    `Latest release/tag: ${input.latestTag || "None (first release)"}`,
    `package.json version: ${input.packageVersion || "N/A"}`,
    `Requested tag override: ${input.requestedTag || "Auto-pick from patch/minor/major"}`,
    `Candidate tags -> patch: ${suggestions.patch}, minor: ${suggestions.minor}, major: ${suggestions.major}`,
  ];

  if (input.previousReleases.length > 0) {
    promptParts.push(
      `Previous releases (latest ${Math.min(5, input.previousReleases.length)}):\n${input.previousReleases
        .slice(0, 5)
        .map((r) => `- ${r.tagName}: ${r.name || r.tagName}`)
        .join("\n")}`
    );
  }

  if (input.commits.length > 0) {
    promptParts.push(
      `Commits since ${input.latestTag || "start"} (${input.commits.length}):\n${input.commits
        .slice(0, 50)
        .map(
          (c) =>
            `- [${c.shortSha}] ${c.title}${
              c.body ? `\n  ${c.body.slice(0, 200).replace(/\n/g, " ")}` : ""
            }`
        )
        .join("\n")}`
    );
  }

  if (input.changedFiles.length > 0) {
    promptParts.push(
      `Changed files (${input.changedFiles.length}):\n${input.changedFiles
        .slice(0, 45)
        .map(
          (f) =>
            `- ${f.status} ${f.filename} (+${f.additions}/-${f.deletions})`
        )
        .join("\n")}`
    );
    const patchExcerpts = input.changedFiles
      .filter((f) => Boolean(f.patch))
      .slice(0, 5)
      .map(
        (f) =>
          `=== ${f.filename} ===\n${String(f.patch || "").slice(0, 1200)}`
      );
    if (patchExcerpts.length > 0) {
      promptParts.push(`Sample diffs:\n${patchExcerpts.join("\n\n")}`);
    }
  }

  const ai = await runStructuredAiJson({
    systemPrompt: RELEASE_SYSTEM_PROMPT,
    userPrompt: promptParts.join("\n\n"),
    requiredFields: ["releaseTitle", "releaseBody", "changelogSection"],
    maxTokens: 1600,
  });

  if (!ai) {
    return buildFallbackRelease(input, todayIso);
  }

  const rawBump = String(ai.data.recommendedBump || "minor").toLowerCase();
  const recommendedBump: "major" | "minor" | "patch" =
    rawBump === "major" || rawBump === "patch" ? rawBump : "minor";

  const suggestedTag =
    input.requestedTag?.trim() || suggestions[recommendedBump] || "v0.1.0";
  const bareVer = suggestedTag.replace(/^v/i, "");

  let changelogSection = String(ai.data.changelogSection || "").trim();
  if (!/^##\s+/.test(changelogSection)) {
    changelogSection = `## [${bareVer}] - ${todayIso}\n\n${changelogSection}`;
  } else if (input.requestedTag?.trim()) {
    changelogSection = changelogSection.replace(
      /^##\s+\[?v?[^\]\s]+\]?/,
      `## [${bareVer}]`
    );
  }

  let releaseBody = String(ai.data.releaseBody || "").trim();
  if (
    input.latestTag &&
    !releaseBody.toLowerCase().includes("full changelog")
  ) {
    releaseBody += `\n\n**Full Changelog**: https://github.com/${input.owner}/${input.repo}/compare/${encodeURIComponent(
      input.latestTag
    )}...${encodeURIComponent(suggestedTag)}`;
  }

  return {
    recommendedBump,
    suggestedTag,
    releaseTitle: String(ai.data.releaseTitle || suggestedTag)
      .replace(/[\r\n]+/g, " ")
      .trim()
      .slice(0, 120),
    releaseBody,
    changelogSection,
    fullChangelogPreview: mergeChangelogContent(
      input.existingChangelog,
      changelogSection
    ),
    provider: ai.provider,
    model: ai.model,
    fallback: false,
  };
}

export interface GeneratePrInput {
  owner: string;
  repo: string;
  base: string;
  head: string;
  commits: Array<{ shortSha: string; title: string; body: string }>;
  changedFiles: Array<{
    filename: string;
    status: string;
    additions: number;
    deletions: number;
    patch?: string;
  }>;
  totalAdditions: number;
  totalDeletions: number;
}

export interface GeneratePrResult {
  title: string;
  description: string;
  provider: AiProviderName;
  model: string;
  fallback: boolean;
}

const PR_SYSTEM_PROMPT = `You are a senior software engineer writing a clear, review-ready GitHub Pull Request title and Markdown description.
Analyze the branch comparison commits, changed files, and unified git diffs.

Return ONLY a JSON object with keys:
- "title": single-line PR headline (max 72 chars, imperative mood, concise)
- "description": clean GitHub Pull Request Markdown with:
  "## Summary" (1-2 crisp sentences)
  "## Changes" (3-6 concrete bullet points naming real files/features from the diffs)
  "## Testing" (2-3 brief checklist items like "- [ ] ...")
Never invent features or files not supported by the provided commits and diffs.`;

function buildFallbackPr(input: GeneratePrInput): GeneratePrResult {
  const fileCount = input.changedFiles.length;
  const firstCommit = input.commits[0]?.title || "";
  const title =
    input.commits.length === 1 && firstCommit
      ? firstCommit.slice(0, 72)
      : `Merge ${input.head} into ${input.base} (${fileCount} file${
          fileCount === 1 ? "" : "s"
        })`.slice(0, 72);

  const commitBullets = input.commits
    .slice(0, 6)
    .map((c) => `- ${c.title} (\`${c.shortSha}\`)`);
  const fileBullets = input.changedFiles
    .slice(0, 6)
    .map(
      (f) =>
        `- \`${f.filename}\` (${f.status}, +${f.additions}/-${f.deletions})`
    );

  const description = [
    `## Summary`,
    `Merges \`${input.head}\` into \`${input.base}\` with ${input.commits.length} commit(s) touching ${fileCount} file(s) (+${input.totalAdditions} / -${input.totalDeletions}).`,
    ``,
    `## Changes`,
    ...(commitBullets.length > 0 ? commitBullets : fileBullets),
    ``,
    `## Testing`,
    `- [ ] Verified build & typecheck (\`npm run typecheck && npm run build\`)`,
    `- [ ] Reviewed changed file diffs before merge`,
  ].join("\n");

  return {
    title,
    description,
    provider: "smart-fallback",
    model: "heuristic",
    fallback: true,
  };
}

export async function generateAiPullRequest(
  input: GeneratePrInput
): Promise<GeneratePrResult> {
  const sections: string[] = [
    `Repository: ${input.owner}/${input.repo}`,
    `Pull Request: ${input.head} -> ${input.base}`,
    `Diff stats: ${input.commits.length} commit(s), ${input.changedFiles.length} file(s), +${input.totalAdditions} / -${input.totalDeletions}`,
  ];

  if (input.commits.length > 0) {
    sections.push(
      `Commits:\n${input.commits
        .slice(0, 30)
        .map(
          (c) =>
            `- [${c.shortSha}] ${c.title}${
              c.body ? ` — ${c.body.slice(0, 160).replace(/\n/g, " ")}` : ""
            }`
        )
        .join("\n")}`
    );
  }

  if (input.changedFiles.length > 0) {
    sections.push(
      `Changed files:\n${input.changedFiles
        .slice(0, 40)
        .map(
          (f) =>
            `- ${f.status} ${f.filename} (+${f.additions}/-${f.deletions})`
        )
        .join("\n")}`
    );
    const patches = input.changedFiles
      .filter((f) => Boolean(f.patch))
      .slice(0, 6)
      .map(
        (f) =>
          `=== ${f.filename} ===\n${String(f.patch || "").slice(0, 1400)}`
      );
    if (patches.length > 0) {
      sections.push(`Diff excerpts:\n${patches.join("\n\n")}`);
    }
  }

  const ai = await runStructuredAiJson({
    systemPrompt: PR_SYSTEM_PROMPT,
    userPrompt: sections.join("\n\n"),
    requiredFields: ["title", "description"],
    maxTokens: 1200,
  });

  if (!ai) {
    return buildFallbackPr(input);
  }

  const title = String(ai.data.title || "")
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 72);
  const description = String(ai.data.description || "").trim().slice(0, 6000);

  return {
    title: title || buildFallbackPr(input).title,
    description,
    provider: ai.provider,
    model: ai.model,
    fallback: false,
  };
}
