import type {
  DetectedRepoActionRecommendation,
  WorkflowActionTemplate,
} from "./types";

export interface RepoDetectionInput {
  paths: string[];
  packageJsonText?: string | null;
}

export function extractRepoSignals(input: RepoDetectionInput): {
  detectedLanguages: string[];
  detectedPackages: string[];
  installedWorkflows: string[];
} {
  const lowerPaths = input.paths.map((p) => p.toLowerCase());
  const packages = new Set<string>();
  const langs = new Set<string>();
  const installedWorkflows: string[] = [];

  for (const rawPath of input.paths) {
    const low = rawPath.toLowerCase();
    if (
      low.startsWith(".github/workflows/") &&
      (low.endsWith(".yml") || low.endsWith(".yaml"))
    ) {
      const base = rawPath.slice(".github/workflows/".length);
      if (base && !base.includes("/")) {
        installedWorkflows.push(base);
      }
    }
    if (low.endsWith(".kt") || low.endsWith(".kts")) {
      langs.add("Kotlin");
      langs.add("Android");
    }
    if (
      low.includes("android/build.gradle") ||
      low.includes("android/app/build.gradle") ||
      low.endsWith("androidmanifest.xml")
    ) {
      langs.add("Android");
    }
    if (low.endsWith(".java")) langs.add("Java");
    if (low.endsWith(".ts") || low.endsWith(".tsx") || low === "tsconfig.json") {
      langs.add("TypeScript");
    }
    if (low.endsWith(".js") || low.endsWith(".jsx")) {
      langs.add("JavaScript");
    }
    if (low.endsWith(".py") || low === "requirements.txt" || low === "pyproject.toml") {
      langs.add("Python");
    }
    if (low === "vercel.json") langs.add("Vercel");
    if (low.startsWith("next.config.")) {
      langs.add("Next.js");
      langs.add("Vercel");
    }
    if (low === "dockerfile" || low.endsWith("/dockerfile")) langs.add("Docker");
    if (low === "changelog.md") langs.add("Changelog");
    if (low === "package.json") langs.add("Node.js");
    if (low.endsWith(".swift") || low.includes("ios/podfile")) langs.add("iOS");
  }

  if (input.packageJsonText) {
    try {
      const pj = JSON.parse(input.packageJsonText) as {
        dependencies?: Record<string, unknown>;
        devDependencies?: Record<string, unknown>;
      };
      for (const pkg of [
        ...Object.keys(pj.dependencies || {}),
        ...Object.keys(pj.devDependencies || {}),
      ]) {
        const clean = pkg.trim().toLowerCase();
        if (!clean) continue;
        packages.add(clean);
      }

      if (packages.has("react-native")) {
        langs.add("React Native");
        langs.add("Android");
      }
      if (packages.has("expo")) {
        langs.add("Expo");
        langs.add("React Native");
        langs.add("Android");
      }
      if (packages.has("next")) {
        langs.add("Next.js");
        langs.add("Vercel");
      }
      if (packages.has("react")) langs.add("React");
      if (packages.has("typescript")) langs.add("TypeScript");
      if (packages.has("vercel") || packages.has("@vercel/functions")) {
        langs.add("Vercel");
      }
    } catch {
      /* ignore invalid package.json */
    }
  }

  // Also check if any nested package.json mentions react-native / expo via path hints
  if (
    lowerPaths.some(
      (p) =>
        p.endsWith("/app.json") ||
        p.endsWith("eas.json") ||
        p.includes("metro.config.")
    )
  ) {
    langs.add("React Native");
    langs.add("Expo");
    langs.add("Android");
  }

  return {
    detectedLanguages: Array.from(langs).sort(),
    detectedPackages: Array.from(packages).sort(),
    installedWorkflows: Array.from(new Set(installedWorkflows)).sort(),
  };
}

export function matchActionsForRepo(params: {
  actions: WorkflowActionTemplate[];
  paths: string[];
  detectedLanguages: string[];
  detectedPackages: string[];
  installedWorkflows: string[];
}): DetectedRepoActionRecommendation[] {
  const lowerPaths = params.paths.map((p) => p.toLowerCase());
  const pkgSet = new Set(params.detectedPackages.map((p) => p.toLowerCase()));
  const langSet = new Set(params.detectedLanguages.map((l) => l.toLowerCase()));
  const installedSet = new Set(
    params.installedWorkflows.map((f) => f.toLowerCase())
  );

  const scored = params.actions.map((action) => {
    const reasons: string[] = [];
    let score = 0;

    // 1. Package matches (highest signal: e.g. react-native, expo, next, vercel)
    for (const pkg of action.detectPackages || []) {
      const k = pkg.trim().toLowerCase();
      if (k && pkgSet.has(k)) {
        score += 50;
        reasons.push(`Package: ${pkg}`);
      }
    }

    // 2. File / extension matches (e.g. .kt, vercel.json, android/build.gradle, CHANGELOG.md)
    for (const rule of action.detectFiles || []) {
      const r = rule.trim().toLowerCase();
      if (!r) continue;
      const matched = r.startsWith(".")
        ? lowerPaths.some((p) => p.endsWith(r))
        : lowerPaths.some((p) => p === r || p.endsWith(`/${r}`) || p.includes(r));
      if (matched) {
        score += r === "package.json" ? 15 : 40;
        reasons.push(`File: ${rule}`);
      }
    }

    // 3. Language matches
    for (const lang of action.languages || []) {
      const l = lang.trim().toLowerCase();
      if (l && l !== "universal" && langSet.has(l)) {
        score += 20;
        if (!reasons.some((x) => x.toLowerCase().includes(l))) {
          reasons.push(`Stack: ${lang}`);
        }
      }
    }

    // 4. Universal workflows (Release, Changelog, Auto Assignee, PR Labeler)
    if (action.universal) {
      score += 12;
      if (reasons.length === 0) {
        reasons.push("Universal workflow");
      }
    }

    const installed = installedSet.has(action.filename.toLowerCase());
    const recommended = score >= 12;

    return {
      action,
      recommended,
      score,
      reasons: reasons.slice(0, 3),
      installed,
    };
  });

  return scored.sort((a, b) => {
    if (a.recommended !== b.recommended) return a.recommended ? -1 : 1;
    if (b.score !== a.score) return b.score - a.score;
    return a.action.name.localeCompare(b.action.name);
  });
}
