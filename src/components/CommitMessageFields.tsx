"use client";

import { useState } from "react";
import { AlertTriangle, Loader2, Sparkles } from "lucide-react";
import type { CommitStyle } from "@/lib/ai-commit";

export function CommitMessageFields({
  titleLabel = "Commit Title",
  title,
  description,
  titlePlaceholder = "feat: summarize your change in one line",
  descriptionPlaceholder = "Optional extended description (bullet points, details)...",
  disabled = false,
  canGenerate = true,
  onTitleChange,
  onDescriptionChange,
  onGenerate,
}: {
  titleLabel?: string;
  title: string;
  description: string;
  titlePlaceholder?: string;
  descriptionPlaceholder?: string;
  disabled?: boolean;
  canGenerate?: boolean;
  onTitleChange: (val: string) => void;
  onDescriptionChange: (val: string) => void;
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
        <div className="flex items-center justify-between gap-2">
          <label className="gb-text-muted text-[11px] font-semibold">
            Description (optional)
          </label>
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

      {genError && (
        <div className="flex items-center gap-1.5 text-[11px] text-rose-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{genError}</span>
        </div>
      )}
    </div>
  );
}
