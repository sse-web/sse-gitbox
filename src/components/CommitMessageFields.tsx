"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Loader2,
  Plus,
  Sparkles,
  UserPlus,
  X,
} from "lucide-react";
import type { CommitStyle } from "@/lib/ai-commit";
import type { CommitCoAuthor } from "@/lib/types";

const RECENT_COAUTHORS_KEY = "sse_gitbox_recent_coauthors";

function loadRecentCoAuthors(): CommitCoAuthor[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(RECENT_COAUTHORS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is CommitCoAuthor =>
          Boolean(x) &&
          typeof (x as CommitCoAuthor).name === "string" &&
          typeof (x as CommitCoAuthor).email === "string"
      )
      .slice(0, 6);
  } catch {
    return [];
  }
}

function saveRecentCoAuthor(ca: CommitCoAuthor): CommitCoAuthor[] {
  const prev = loadRecentCoAuthors();
  const filtered = prev.filter(
    (x) => x.email.toLowerCase() !== ca.email.toLowerCase()
  );
  const next = [ca, ...filtered].slice(0, 6);
  try {
    window.localStorage.setItem(RECENT_COAUTHORS_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}

export function CommitMessageFields({
  titleLabel = "Commit Title",
  title,
  description,
  titlePlaceholder = "feat: summarize your change in one line",
  descriptionPlaceholder = "Optional extended description (bullet points, details)...",
  disabled = false,
  canGenerate = true,
  coAuthors,
  onTitleChange,
  onDescriptionChange,
  onCoAuthorsChange,
  onGenerate,
}: {
  titleLabel?: string;
  title: string;
  description: string;
  titlePlaceholder?: string;
  descriptionPlaceholder?: string;
  disabled?: boolean;
  canGenerate?: boolean;
  coAuthors?: CommitCoAuthor[];
  onTitleChange: (val: string) => void;
  onDescriptionChange: (val: string) => void;
  onCoAuthorsChange?: (next: CommitCoAuthor[]) => void;
  onGenerate: (style: CommitStyle) => Promise<{
    title: string;
    description: string;
    provider: string;
    model: string;
    fallback: boolean;
  }>;
}) {
  const [style, setStyle] = useState<CommitStyle>("conventional");
  const [generating, setGenerating] = useState(false);
  const [metaBadge, setMetaBadge] = useState<{
    label: string;
    fallback: boolean;
  } | null>(null);
  const [genError, setGenError] = useState<string | null>(null);

  const [coAuthorOpen, setCoAuthorOpen] = useState(false);
  const [caName, setCaName] = useState("");
  const [caEmail, setCaEmail] = useState("");
  const [caError, setCaError] = useState<string | null>(null);
  const [recentCoAuthors, setRecentCoAuthors] = useState<CommitCoAuthor[]>([]);

  useEffect(() => {
    setRecentCoAuthors(loadRecentCoAuthors());
  }, []);

  const supportsCoAuthors = Boolean(onCoAuthorsChange);
  const activeCoAuthors = coAuthors ?? [];

  async function handleGenerateClick() {
    if (generating || disabled || !canGenerate) return;
    setGenerating(true);
    setGenError(null);
    try {
      const res = await onGenerate(style);
      onTitleChange(res.title);
      onDescriptionChange(res.description);
      setMetaBadge({
        label: res.fallback
          ? "Smart Summary (add GEMINI_API_KEY for AI)"
          : `${res.model}`,
        fallback: res.fallback,
      });
    } catch (err) {
      setGenError(
        err instanceof Error ? err.message : "Could not generate commit message."
      );
    } finally {
      setGenerating(false);
    }
  }

  function addCoAuthor(nameRaw: string, emailRaw: string) {
    if (!onCoAuthorsChange) return;
    const name = nameRaw.trim().replace(/[<>\r\n]+/g, "");
    let email = emailRaw.trim().replace(/[<>\r\n\s]+/g, "");
    if (!name) {
      setCaError("Enter co-author name.");
      return;
    }
    if (email.startsWith("@") && email.length > 1 && !email.includes(".", 1)) {
      email = `${email.slice(1)}@users.noreply.github.com`;
    }
    if (!email || !email.includes("@")) {
      setCaError(
        "Enter a valid email (or @github-username for GitHub noreply email)."
      );
      return;
    }
    if (
      activeCoAuthors.some(
        (x) => x.email.toLowerCase() === email.toLowerCase()
      )
    ) {
      setCaError("That co-author is already added.");
      return;
    }
    const nextEntry: CommitCoAuthor = { name, email };
    onCoAuthorsChange([...activeCoAuthors, nextEntry]);
    setRecentCoAuthors(saveRecentCoAuthor(nextEntry));
    setCaName("");
    setCaEmail("");
    setCaError(null);
  }

  function removeCoAuthor(email: string) {
    if (!onCoAuthorsChange) return;
    onCoAuthorsChange(
      activeCoAuthors.filter(
        (x) => x.email.toLowerCase() !== email.toLowerCase()
      )
    );
  }

  const titleLen = title.trim().length;

  return (
    <div className="gb-inset space-y-3 rounded-2xl p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <label className="gb-text-primary text-xs font-extrabold">
            {titleLabel}
          </label>
          <span
            className={`font-mono text-[10px] ${
              titleLen > 72 ? "text-amber-400" : "gb-text-muted"
            }`}
          >
            {titleLen}/72
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="gb-card inline-flex rounded-xl p-0.5 text-[10px] font-bold">
            <button
              type="button"
              disabled={generating || disabled}
              onClick={() => setStyle("conventional")}
              className={`rounded-lg px-2 py-1 transition ${
                style === "conventional"
                  ? "bg-blue-600 text-white"
                  : "gb-text-muted hover:text-blue-400"
              }`}
            >
              Conventional
            </button>
            <button
              type="button"
              disabled={generating || disabled}
              onClick={() => setStyle("plain")}
              className={`rounded-lg px-2 py-1 transition ${
                style === "plain"
                  ? "bg-blue-600 text-white"
                  : "gb-text-muted hover:text-blue-400"
              }`}
            >
              Plain
            </button>
          </div>

          <button
            type="button"
            disabled={generating || disabled || !canGenerate}
            onClick={() => void handleGenerateClick()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-blue-500/40 bg-blue-600/15 px-3 py-1.5 text-[11px] font-extrabold text-blue-400 transition hover:bg-blue-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
          >
            {generating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>{generating ? "Generating..." : "Generate with AI"}</span>
          </button>
        </div>
      </div>

      <input
        value={title}
        disabled={disabled}
        onChange={(e) => onTitleChange(e.target.value)}
        placeholder={titlePlaceholder}
        className="gb-input w-full rounded-xl px-3.5 py-2.5 text-xs font-semibold"
      />

      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="gb-text-muted text-[11px] font-semibold">
            Description (optional)
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {metaBadge && (
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${
                  metaBadge.fallback
                    ? "bg-amber-500/15 text-amber-400"
                    : "bg-emerald-500/15 text-emerald-400"
                }`}
              >
                <Sparkles className="h-2.5 w-2.5" />
                {metaBadge.label}
              </span>
            )}
            {supportsCoAuthors && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => setCoAuthorOpen((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10px] font-bold transition ${
                  coAuthorOpen || activeCoAuthors.length > 0
                    ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-400"
                    : "gb-card gb-text-muted hover:border-blue-500/50 hover:text-blue-400"
                }`}
              >
                <UserPlus className="h-3 w-3" />
                <span>
                  Co-Authors
                  {activeCoAuthors.length > 0
                    ? ` (${activeCoAuthors.length})`
                    : " (optional)"}
                </span>
              </button>
            )}
          </div>
        </div>
        <textarea
          rows={3}
          value={description}
          disabled={disabled}
          onChange={(e) => onDescriptionChange(e.target.value)}
          placeholder={descriptionPlaceholder}
          className="gb-input w-full resize-y rounded-xl px-3.5 py-2 font-mono text-[11.5px] leading-relaxed"
        />
      </div>

      {supportsCoAuthors && (coAuthorOpen || activeCoAuthors.length > 0) && (
        <div className="gb-card space-y-2.5 rounded-xl p-3">
          {activeCoAuthors.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {activeCoAuthors.map((ca) => (
                <span
                  key={ca.email}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-semibold text-emerald-300"
                >
                  <span className="font-mono text-[10px]">
                    {ca.name} &lt;{ca.email}&gt;
                  </span>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => removeCoAuthor(ca.email)}
                    aria-label={`Remove ${ca.name}`}
                    className="rounded hover:text-rose-400"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {coAuthorOpen && (
            <div className="space-y-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <input
                  value={caName}
                  disabled={disabled}
                  onChange={(e) => {
                    setCaName(e.target.value);
                    setCaError(null);
                  }}
                  placeholder="Co-author Name"
                  className="gb-input rounded-xl px-3 py-1.5 text-xs sm:col-span-4"
                />
                <input
                  value={caEmail}
                  disabled={disabled}
                  onChange={(e) => {
                    setCaEmail(e.target.value);
                    setCaError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addCoAuthor(caName, caEmail);
                    }
                  }}
                  placeholder="email@example.com or @github-user"
                  className="gb-input rounded-xl px-3 py-1.5 font-mono text-xs sm:col-span-6"
                />
                <button
                  type="button"
                  disabled={disabled || !caName.trim() || !caEmail.trim()}
                  onClick={() => addCoAuthor(caName, caEmail)}
                  className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-extrabold text-white transition hover:bg-emerald-500 disabled:opacity-45 sm:col-span-2"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </button>
              </div>

              {recentCoAuthors.filter(
                (rc) =>
                  !activeCoAuthors.some(
                    (a) => a.email.toLowerCase() === rc.email.toLowerCase()
                  )
              ).length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="gb-text-muted font-bold">Recent:</span>
                  {recentCoAuthors
                    .filter(
                      (rc) =>
                        !activeCoAuthors.some(
                          (a) =>
                            a.email.toLowerCase() === rc.email.toLowerCase()
                        )
                    )
                    .map((rc) => (
                      <button
                        key={rc.email}
                        type="button"
                        disabled={disabled}
                        onClick={() => addCoAuthor(rc.name, rc.email)}
                        className="gb-inset gb-text-secondary inline-flex items-center gap-1 rounded-lg px-2 py-0.5 font-semibold hover:border-emerald-500/50 hover:text-emerald-400"
                      >
                        <Plus className="h-2.5 w-2.5" />
                        {rc.name}
                      </button>
                    ))}
                </div>
              )}

              {caError && (
                <p className="text-[11px] text-rose-400">{caError}</p>
              )}

              <p className="gb-text-muted text-[10px]">
                Appends standard GitHub{" "}
                <code>Co-authored-by: Name &lt;email&gt;</code> trailers to the
                commit message. Tip: type <code>@username</code> in email to
                auto-use GitHub&apos;s noreply address.
              </p>
            </div>
          )}
        </div>
      )}

      {genError && (
        <div className="flex items-center gap-1.5 text-[11px] text-rose-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{genError}</span>
        </div>
      )}
    </div>
  );
}
