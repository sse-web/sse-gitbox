import type { ActionCategory } from "./types";

export const ACTION_CATEGORIES: Array<{
  id: ActionCategory;
  label: string;
  accent: string;
}> = [
  { id: "mobile", label: "Mobile & Android", accent: "#10b981" },
  { id: "deploy", label: "Deploy & Hosting", accent: "#38bdf8" },
  { id: "release", label: "Release & Changelog", accent: "#8b5cf6" },
  { id: "ci", label: "CI & Testing", accent: "#3b82f6" },
  { id: "automation", label: "Automation & Triage", accent: "#f59e0b" },
  { id: "security", label: "Security & Signing", accent: "#ec4899" },
  { id: "other", label: "Other", accent: "#94a3b8" },
];

export const COMMON_ACTION_LANGUAGES = [
  "React Native",
  "Expo",
  "Kotlin",
  "Android",
  "Java",
  "Next.js",
  "Vercel",
  "TypeScript",
  "JavaScript",
  "Node.js",
  "React",
  "Python",
  "Docker",
  "iOS",
  "Universal",
] as const;

export function slugifyAction(raw: string): string {
  return (raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function normalizeWorkflowFilename(
  raw: string,
  fallbackSlug = "workflow"
): string {
  const base = (raw || fallbackSlug)
    .trim()
    .replace(/^\.github\/workflows\//i, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!base) return `${fallbackSlug}.yml`;
  return /\.(yml|yaml)$/i.test(base) ? base : `${base}.yml`;
}
