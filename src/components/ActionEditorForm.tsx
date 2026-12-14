"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Code2,
  KeyRound,
  Loader2,
  LogIn,
  Plus,
  Save,
  Send,
  Sparkles,
  Tag,
  X,
  Zap,
} from "lucide-react";
import { useGitBoxAuth } from "@/components/AuthProvider";
import { ShikiCodeEditor } from "@/components/ShikiCodeEditor";
import {
  ACTION_CATEGORIES,
  COMMON_ACTION_LANGUAGES,
  normalizeWorkflowFilename,
} from "@/lib/action-constants";
import type { ActionCategory, WorkflowActionTemplate } from "@/lib/types";

const ACCENT_SWATCHES = [
  "#3b82f6",
  "#10b981",
  "#8b5cf6",
  "#38bdf8",
  "#f59e0b",
  "#ec4899",
  "#f43f5e",
  "#6366f1",
];

const STARTER_YAML = `name: Custom Workflow

on:
  push:
    branches: [main]
  workflow_dispatch:

jobs:
  run:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v6

      - name: Run step
        run: echo "Hello from SSE GitBox Action!"
`;

export function ActionEditorForm({
  mode,
  editSlug,
}: {
  mode: "create" | "edit";
  editSlug?: string;
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const { auth, loading: authLoading } = useGitBoxAuth();

  const isEdit = mode === "edit" && Boolean(editSlug);
  const isAdmin = Boolean(auth?.isAdmin);
  const preferRecommend = sp.get("mode") === "recommend" || !isAdmin;

  const [loadingAction, setLoadingAction] = useState(isEdit);
  const [notFound, setNotFound] = useState(false);
  const [forbidden, setForbidden] = useState(false);

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [filename, setFilename] = useState("custom-workflow.yml");
  const [category, setCategory] = useState<ActionCategory>("ci");
  const [description, setDescription] = useState("");
  const [accent, setAccent] = useState("#3b82f6");
  const [languages, setLanguages] = useState<string[]>(["Universal"]);
  const [langInput, setLangInput] = useState("");
  const [detectPackages, setDetectPackages] = useState<string[]>([]);
  const [pkgInput, setPkgInput] = useState("");
  const [detectFiles, setDetectFiles] = useState<string[]>([]);
  const [fileInput, setFileInput] = useState("");
  const [requiredSecrets, setRequiredSecrets] = useState<string[]>([]);
  const [secretInput, setSecretInput] = useState("");
  const [universal, setUniversal] = useState(false);
  const [yaml, setYaml] = useState(STARTER_YAML);
  const [submitAsRecommendation, setSubmitAsRecommendation] =
    useState(preferRecommend);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isEdit) {
      setSubmitAsRecommendation(sp.get("mode") === "recommend" || !isAdmin);
    }
  }, [isEdit, isAdmin, sp]);

  useEffect(() => {
    if (!isEdit || !editSlug || authLoading) return;
    setLoadingAction(true);
    fetch(`/api/actions/${encodeURIComponent(editSlug)}`, {
      cache: "no-store",
      credentials: "include",
    })
      .then(async (r) => {
        if (r.status === 404) {
          setNotFound(true);
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then((d) => {
        if (!d?.action) return;
        if (!d.canEdit) {
          setForbidden(true);
          return;
        }
        const a = d.action as WorkflowActionTemplate;
        setName(a.name);
        setSlug(a.slug);
        setFilename(a.filename);
        setCategory(a.category);
        setDescription(a.description);
        setAccent(a.accent || "#3b82f6");
        setLanguages(a.languages.length > 0 ? a.languages : ["Universal"]);
        setDetectPackages(a.detectPackages || []);
        setDetectFiles(a.detectFiles || []);
        setRequiredSecrets(a.requiredSecrets || []);
        setUniversal(Boolean(a.universal));
        setYaml(a.yaml);
      })
      .catch(() => setError("Could not load workflow action."))
      .finally(() => setLoadingAction(false));
  }, [isEdit, editSlug, authLoading]);

  function toggleLanguage(lang: string) {
    setLanguages((prev) => {
      if (prev.includes(lang)) {
        const next = prev.filter((l) => l !== lang);
        return next.length > 0 ? next : ["Universal"];
      }
      const cleaned = lang === "Universal" ? ["Universal"] : prev.filter((l) => l !== "Universal");
      return [...cleaned, lang];
    });
  }

  function addCustomLanguage() {
    const clean = langInput.trim();
    if (!clean) return;
    if (!languages.some((l) => l.toLowerCase() === clean.toLowerCase())) {
      setLanguages((prev) => [
        ...prev.filter((l) => l !== "Universal"),
        clean,
      ]);
    }
    setLangInput("");
  }

  function addPackageTrigger() {
    const clean = pkgInput.trim().toLowerCase();
    if (!clean || detectPackages.includes(clean)) return;
    setDetectPackages((prev) => [...prev, clean]);
    setPkgInput("");
  }

  function addFileTrigger() {
    const clean = fileInput.trim();
    if (!clean || detectFiles.includes(clean)) return;
    setDetectFiles((prev) => [...prev, clean]);
    setFileInput("");
  }

  function addSecretTag() {
    const clean = secretInput
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]+/g, "_");
    if (!clean || requiredSecrets.includes(clean)) return;
    setRequiredSecrets((prev) => [...prev, clean]);
    setSecretInput("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const cleanFile = normalizeWorkflowFilename(filename, slug || name);
      const endpoint = isEdit
        ? `/api/actions/${encodeURIComponent(editSlug || slug)}`
        : "/api/actions";
      const res = await fetch(endpoint, {
        method: isEdit ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(isEdit ? { operation: "edit" } : { slug: slug.trim() || undefined }),
          name: name.trim(),
          description: description.trim(),
          category,
          filename: cleanFile,
          yaml,
          languages,
          detectPackages,
          detectFiles,
          universal,
          requiredSecrets,
          accent,
          ...(!isEdit ? { submitAsRecommendation } : {}),
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || "Could not save workflow action.");
        return;
      }
      const nextTab =
        !isEdit && (submitAsRecommendation || !isAdmin)
          ? "?tab=recommended"
          : "";
      router.push(`/actions${nextTab}`);
      router.refresh();
    } catch {
      setError("Network error while saving workflow action.");
    } finally {
      setSaving(false);
    }
  }

  if (authLoading || loadingAction) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 py-4">
        <div className="gb-card h-12 w-56 animate-pulse rounded-2xl" />
        <div className="gb-card h-96 animate-pulse rounded-3xl" />
      </div>
    );
  }

  if (!auth?.loggedIn) {
    const nextUrl = isEdit ? `/actions/${editSlug}/edit` : "/actions/new";
    return (
      <div className="gb-card mx-auto mt-10 max-w-md space-y-4 rounded-3xl p-8 text-center">
        <Zap className="mx-auto h-10 w-10 text-blue-400" />
        <h1 className="gb-text-primary text-lg font-black">
          Sign in to Create or Recommend Actions
        </h1>
        <p className="gb-text-muted text-xs leading-relaxed">
          Sign in with your SSE Account to create predefined GitHub Actions or
          submit community action recommendations.
        </p>
        <Link
          href={`/sign-in?next=${encodeURIComponent(nextUrl)}`}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-blue-500"
        >
          <LogIn className="h-4 w-4" />
          Sign In with SSE Accounts
        </Link>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="gb-card mx-auto mt-10 max-w-md space-y-4 rounded-3xl p-8 text-center">
        <AlertTriangle className="mx-auto h-9 w-9 text-amber-400" />
        <h1 className="gb-text-primary text-lg font-black">Action Not Found</h1>
        <Link
          href="/actions"
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Actions Dashboard
        </Link>
      </div>
    );
  }

  if (forbidden) {
    return (
      <div className="gb-card mx-auto mt-10 max-w-md space-y-4 rounded-3xl p-8 text-center">
        <AlertTriangle className="mx-auto h-9 w-9 text-rose-400" />
        <h1 className="gb-text-primary text-lg font-black">
          Permission Required
        </h1>
        <p className="gb-text-muted text-xs">
          Only admins (or the author of a pending community recommendation) can
          edit this action.
        </p>
        <Link
          href="/actions"
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Actions Dashboard
        </Link>
      </div>
    );
  }

  const isRecommendationMode = !isEdit && (!isAdmin || submitAsRecommendation);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/actions"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-blue-400 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Actions Dashboard
          </Link>
          <h1 className="gb-text-primary mt-1 text-2xl font-black tracking-tight">
            {isEdit
              ? `Edit Action · ${name || editSlug}`
              : isRecommendationMode
                ? "Recommend a New GitHub Action"
                : "Create Predefined GitHub Action"}
          </h1>
          <p className="gb-text-muted mt-0.5 text-xs">
            {isEdit
              ? "Update workflow metadata, target languages, auto-detection rules, and YAML template."
              : isRecommendationMode
                ? "Propose a reusable workflow template for the SSE GitBox community. Admins can approve it into the official predefined catalog."
                : "Create an official predefined workflow that automatically recommends itself when matching languages or files are detected."}
          </p>
        </div>

        {!isEdit && isAdmin && (
          <div className="gb-inset inline-flex rounded-xl p-1 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setSubmitAsRecommendation(false)}
              className={`cursor-pointer rounded-lg px-3 py-1.5 transition ${
                !submitAsRecommendation
                  ? "bg-blue-600 text-white"
                  : "gb-text-muted hover:text-blue-400"
              }`}
            >
              Publish Official Action
            </button>
            <button
              type="button"
              onClick={() => setSubmitAsRecommendation(true)}
              className={`cursor-pointer rounded-lg px-3 py-1.5 transition ${
                submitAsRecommendation
                  ? "bg-emerald-600 text-white"
                  : "gb-text-muted hover:text-emerald-400"
              }`}
            >
              Community Recommendation
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs font-semibold text-rose-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* 1. Identity & Category */}
        <section className="gb-card space-y-4 rounded-3xl p-5 sm:p-6">
          <div className="gb-text-primary flex items-center gap-2 text-xs font-black uppercase tracking-wider">
            <Zap className="h-4 w-4 text-blue-400" />
            1. Action Identity &amp; Filename
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <div>
              <label className="gb-text-secondary mb-1.5 block text-xs font-bold">
                Action Name *
              </label>
              <input
                required
                minLength={2}
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Android APK Builder"
                className="gb-input w-full rounded-xl px-3.5 py-2.5 text-xs font-semibold"
              />
            </div>

            <div>
              <label className="gb-text-secondary mb-1.5 block text-xs font-bold">
                Slug {isEdit ? "(locked)" : "(auto if blank)"}
              </label>
              <input
                disabled={isEdit}
                maxLength={64}
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="android-apk-builder"
                className="gb-input w-full rounded-xl px-3.5 py-2.5 font-mono text-xs disabled:opacity-55"
              />
            </div>

            <div>
              <label className="gb-text-secondary mb-1.5 block text-xs font-bold">
                Workflow Filename *
              </label>
              <input
                required
                value={filename}
                onChange={(e) => setFilename(e.target.value)}
                placeholder="android-build.yml"
                className="gb-input w-full rounded-xl px-3.5 py-2.5 font-mono text-xs"
              />
              <p className="gb-text-muted mt-1 font-mono text-[10px]">
                Target: .github/workflows/
                {normalizeWorkflowFilename(filename, slug || "workflow")}
              </p>
            </div>
          </div>

          <div>
            <label className="gb-text-secondary mb-1.5 block text-xs font-bold">
              Description *
            </label>
            <textarea
              required
              minLength={6}
              maxLength={400}
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explain what this GitHub Action automates..."
              className="gb-input w-full rounded-xl px-3.5 py-2.5 text-xs leading-relaxed"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="space-y-1.5 sm:col-span-8">
              <label className="gb-text-secondary block text-xs font-bold">
                Category
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ACTION_CATEGORIES.map((cat) => {
                  const active = category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategory(cat.id)}
                      className={`cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        active
                          ? "border-blue-500 bg-blue-500/15 text-blue-400"
                          : "gb-inset gb-text-secondary hover:border-blue-500/50"
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5 sm:col-span-4">
              <label className="gb-text-secondary block text-xs font-bold">
                Accent Colour
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => setAccent(hex)}
                    aria-label={`Color ${hex}`}
                    className={`h-6 w-6 cursor-pointer rounded-full border-2 transition ${
                      accent.toLowerCase() === hex
                        ? "scale-110 border-white"
                        : "border-transparent"
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 2. Languages & Smart Auto-Detection Rules */}
        <section className="gb-card space-y-4 rounded-3xl p-5 sm:p-6">
          <div className="gb-text-primary flex items-center gap-2 text-xs font-black uppercase tracking-wider">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            2. Target Languages &amp; Repo Auto-Detection
          </div>

          {/* Languages multi-select + custom input */}
          <div className="space-y-2">
            <label className="gb-text-secondary block text-xs font-bold">
              Languages / Frameworks (Define which stacks use this action)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {COMMON_ACTION_LANGUAGES.map((lang) => {
                const active = languages.includes(lang);
                return (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => toggleLanguage(lang)}
                    className={`inline-flex cursor-pointer items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition ${
                      active
                        ? "border-emerald-500 bg-emerald-500/15 text-emerald-400"
                        : "gb-inset gb-text-secondary hover:border-emerald-500/50"
                    }`}
                  >
                    <span>{lang}</span>
                    {active && <Check className="h-3 w-3" />}
                  </button>
                );
              })}
              {languages
                .filter(
                  (l) =>
                    !(COMMON_ACTION_LANGUAGES as readonly string[]).includes(l)
                )
                .map((customLang) => (
                  <span
                    key={customLang}
                    className="inline-flex items-center gap-1 rounded-xl border border-blue-500/45 bg-blue-500/15 px-2.5 py-1 text-[11px] font-bold text-blue-400"
                  >
                    {customLang}
                    <button
                      type="button"
                      onClick={() => toggleLanguage(customLang)}
                      className="hover:text-rose-400"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
            </div>

            <div className="flex gap-2 pt-1 sm:max-w-sm">
              <input
                value={langInput}
                onChange={(e) => setLangInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addCustomLanguage();
                  }
                }}
                placeholder="Add custom language (e.g. Flutter, Rust, Go)"
                className="gb-input flex-1 rounded-xl px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={addCustomLanguage}
                className="gb-inset gb-text-primary inline-flex cursor-pointer items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold hover:border-blue-500"
              >
                <Plus className="h-3.5 w-3.5 text-blue-400" />
                Add
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Auto-detect package.json packages */}
            <div className="gb-inset space-y-2 rounded-2xl p-4">
              <label className="gb-text-primary flex items-center gap-1.5 text-xs font-extrabold">
                <Tag className="h-3.5 w-3.5 text-blue-400" />
                Detect Packages in package.json
              </label>
              <p className="gb-text-muted text-[11px]">
                Recommend this action if any of these npm packages exist (e.g.{" "}
                <code>react-native</code>, <code>expo</code>, <code>next</code>
                ).
              </p>
              <div className="flex gap-2">
                <input
                  value={pkgInput}
                  onChange={(e) => setPkgInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addPackageTrigger();
                    }
                  }}
                  placeholder="react-native"
                  className="gb-input flex-1 rounded-xl px-3 py-1.5 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={addPackageTrigger}
                  className="gb-card gb-text-primary cursor-pointer rounded-xl px-3 py-1.5 text-xs font-bold hover:border-blue-500"
                >
                  Add
                </button>
              </div>
              {detectPackages.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {detectPackages.map((p) => (
                    <span
                      key={p}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-blue-400"
                    >
                      {p}
                      <button
                        type="button"
                        onClick={() =>
                          setDetectPackages((prev) =>
                            prev.filter((x) => x !== p)
                          )
                        }
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Auto-detect files / extensions */}
            <div className="gb-inset space-y-2 rounded-2xl p-4">
              <label className="gb-text-primary flex items-center gap-1.5 text-xs font-extrabold">
                <Code2 className="h-3.5 w-3.5 text-emerald-400" />
                Detect Files or Extensions
              </label>
              <p className="gb-text-muted text-[11px]">
                Recommend if repo contains these extensions or paths (e.g.{" "}
                <code>.kt</code>, <code>vercel.json</code>,{" "}
                <code>android/build.gradle</code>).
              </p>
              <div className="flex gap-2">
                <input
                  value={fileInput}
                  onChange={(e) => setFileInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addFileTrigger();
                    }
                  }}
                  placeholder=".kt or vercel.json"
                  className="gb-input flex-1 rounded-xl px-3 py-1.5 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={addFileTrigger}
                  className="gb-card gb-text-primary cursor-pointer rounded-xl px-3 py-1.5 text-xs font-bold hover:border-emerald-500"
                >
                  Add
                </button>
              </div>
              {detectFiles.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {detectFiles.map((f) => (
                    <span
                      key={f}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-400"
                    >
                      {f}
                      <button
                        type="button"
                        onClick={() =>
                          setDetectFiles((prev) => prev.filter((x) => x !== f))
                        }
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-center">
            <div className="space-y-1.5 sm:col-span-7">
              <label className="gb-text-secondary flex items-center gap-1.5 text-xs font-bold">
                <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                Required GitHub Secrets (optional)
              </label>
              <div className="flex gap-2">
                <input
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addSecretTag();
                    }
                  }}
                  placeholder="e.g. VERCEL_TOKEN or ANDROID_KEYSTORE_BASE64"
                  className="gb-input flex-1 rounded-xl px-3 py-1.5 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={addSecretTag}
                  className="gb-inset gb-text-primary cursor-pointer rounded-xl px-3 py-1.5 text-xs font-bold hover:border-amber-500"
                >
                  Add
                </button>
              </div>
              {requiredSecrets.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {requiredSecrets.map((s) => (
                    <span
                      key={s}
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-400"
                    >
                      {s}
                      <button
                        type="button"
                        onClick={() =>
                          setRequiredSecrets((prev) =>
                            prev.filter((x) => x !== s)
                          )
                        }
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="gb-inset rounded-2xl p-3.5 sm:col-span-5">
              <label className="gb-text-secondary flex cursor-pointer items-start gap-2.5 text-xs">
                <input
                  type="checkbox"
                  checked={universal}
                  onChange={(e) => setUniversal(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-blue-500"
                />
                <span>
                  <strong className="gb-text-primary">
                    Universal Workflow
                  </strong>
                  <span className="gb-text-muted mt-0.5 block text-[11px]">
                    Always show in Recommended for every repository (e.g.
                    Release, Changelog, Auto Assignee).
                  </span>
                </span>
              </label>
            </div>
          </div>
        </section>

        {/* 3. Shiki YAML Editor */}
        <section className="gb-card space-y-3 rounded-3xl p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="gb-text-primary flex items-center gap-2 text-xs font-black uppercase tracking-wider">
              <Code2 className="h-4 w-4 text-blue-400" />
              3. Workflow YAML Template *
            </div>
            <span className="gb-text-muted font-mono text-[11px]">
              .github/workflows/
              {normalizeWorkflowFilename(filename, slug || "workflow")}
            </span>
          </div>

          <ShikiCodeEditor
            value={yaml}
            filePath={normalizeWorkflowFilename(filename, "workflow")}
            minHeight={360}
            disabled={saving}
            placeholder="Write GitHub Actions workflow YAML here..."
            onChange={setYaml}
          />
        </section>

        {/* Submit Row */}
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <Link
            href="/actions"
            className="gb-inset gb-text-secondary rounded-xl px-5 py-2.5 text-xs font-bold"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-blue-600/25 transition hover:bg-blue-500 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : isEdit ? (
              <Save className="h-4 w-4" />
            ) : isRecommendationMode ? (
              <Send className="h-4 w-4" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            {saving
              ? "Saving..."
              : isEdit
                ? "Save Action Changes"
                : isRecommendationMode
                  ? "Submit Recommendation"
                  : "Create Predefined Action"}
          </button>
        </div>
      </form>
    </div>
  );
}
