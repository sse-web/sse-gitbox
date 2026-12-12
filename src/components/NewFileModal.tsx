"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  FilePlus2,
  Loader2,
  Save,
  X,
} from "lucide-react";
import { CommitMessageFields } from "@/components/CommitMessageFields";
import { ShikiCodeEditor } from "@/components/ShikiCodeEditor";
import type { CommitStyle } from "@/lib/ai-commit";
import { combineCommitMessage } from "@/lib/commit-context";
import type { CommitCoAuthor } from "@/lib/types";

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

export function NewFileModal({
  open,
  owner,
  repo,
  branch,
  currentDir,
  emptyRepo,
  onClose,
  onCreated,
}: {
  open: boolean;
  owner: string;
  repo: string;
  branch: string;
  currentDir: string;
  emptyRepo: boolean;
  onClose: () => void;
  onCreated: (createdPath: string) => void;
}) {
  const [fileName, setFileName] = useState(
    currentDir ? `${currentDir}/` : ""
  );
  const [content, setContent] = useState("");
  const [commitTitle, setCommitTitle] = useState("");
  const [commitDesc, setCommitDesc] = useState("");
  const [coAuthors, setCoAuthors] = useState<CommitCoAuthor[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open || typeof document === "undefined") return null;

  const cleanPath = fileName
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");

  async function handleGenerateAi(style: CommitStyle) {
    const targetPath = cleanPath || "new-file.txt";
    const lineCount = content.replace(/\r\n/g, "\n").split("\n").length;
    const res = await fetch("/api/ai/commit-message", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        owner,
        repo,
        branch,
        operation: "upload",
        style,
        addedPaths: [targetPath],
        modifiedPaths: [],
        deletedPaths: [],
        totalAdditions: lineCount,
        totalDeletions: 0,
        snippets: content.trim()
          ? [
              {
                path: targetPath,
                status: "added",
                content: content.slice(0, 2000),
                isDiff: false,
                additions: lineCount,
                deletions: 0,
              },
            ]
          : [],
      }),
    });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error || "Could not generate commit message.");
    return {
      title: String(j.title || ""),
      description: String(j.description || ""),
      provider: String(j.provider || ""),
      model: String(j.model || ""),
      fallback: Boolean(j.fallback),
    };
  }

  async function handleCreateCommit(e: React.FormEvent) {
    e.preventDefault();
    if (!cleanPath || cleanPath.endsWith("/")) {
      setError("Enter a valid file path (for example: src/lib/helper.ts).");
      return;
    }
    setSaving(true);
    setError(null);

    try {
      const contentBase64 = utf8ToBase64(content);
      const fullMessage = combineCommitMessage(
        commitTitle,
        commitDesc,
        `feat: create ${cleanPath.split("/").pop() || cleanPath}`,
        coAuthors
      );

      if (emptyRepo) {
        const res = await fetch("/api/github/commit", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            owner,
            repo,
            branch,
            message: fullMessage,
            blobs: [],
            emptyRepoBootstrap: {
              path: cleanPath,
              contentBase64,
            },
          }),
        });
        const j = await res.json();
        if (!res.ok) throw new Error(j.error || "Could not create file.");
      } else {
        const blobRes = await fetch("/api/github/blob", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            owner,
            repo,
            files: [{ path: cleanPath, contentBase64, mode: "100644" }],
          }),
        });
        const blobJson = await blobRes.json();
        if (!blobRes.ok || !blobJson.blobs?.[0]?.sha) {
          throw new Error(blobJson.error || "Could not upload new file blob.");
        }

        const commitRes = await fetch("/api/github/commit", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            owner,
            repo,
            branch,
            message: fullMessage,
            blobs: [
              {
                path: cleanPath,
                sha: blobJson.blobs[0].sha,
                mode: "100644",
              },
            ],
          }),
        });
        const commitJson = await commitRes.json();
        if (!commitRes.ok) {
          throw new Error(commitJson.error || "Commit failed.");
        }
      }

      onCreated(cleanPath);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create file.");
    } finally {
      setSaving(false);
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form
        onSubmit={handleCreateCommit}
        className="gb-card flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl shadow-2xl"
      >
        <div className="gb-divider flex items-center justify-between border-b px-5 py-3.5">
          <div className="flex items-center gap-2">
            <FilePlus2 className="h-4 w-4 text-emerald-400" />
            <h2 className="gb-text-primary text-sm font-black">
              Create New File on <code>{branch}</code>
            </h2>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="gb-inset gb-text-secondary inline-flex h-8 w-8 items-center justify-center rounded-xl hover:text-rose-400"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {error && (
            <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="gb-text-secondary mb-1 block text-xs font-bold">
              File Path (nested folders are created automatically)
            </label>
            <input
              required
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              placeholder="e.g. src/lib/notes.md"
              className="gb-input w-full rounded-xl px-3.5 py-2.5 font-mono text-xs"
            />
          </div>

          <div>
            <label className="gb-text-secondary mb-1.5 block text-xs font-bold">
              File Content (Live Shiki Syntax Highlighting)
            </label>
            <ShikiCodeEditor
              value={content}
              filePath={cleanPath || "file.ts"}
              disabled={saving}
              minHeight={270}
              placeholder="Write your code, JSON, or Markdown here..."
              onChange={setContent}
            />
          </div>

          <CommitMessageFields
            titleLabel="Commit Title"
            title={commitTitle}
            description={commitDesc}
            titlePlaceholder={`feat: create ${cleanPath.split("/").pop() || "file"}`}
            disabled={saving}
            canGenerate={Boolean(cleanPath)}
            coAuthors={coAuthors}
            onTitleChange={setCommitTitle}
            onDescriptionChange={setCommitDesc}
            onCoAuthorsChange={setCoAuthors}
            onGenerate={handleGenerateAi}
          />
        </div>

        <div className="gb-divider flex items-center justify-end gap-2 border-t px-5 py-3.5">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="gb-inset gb-text-secondary rounded-xl px-4 py-2 text-xs font-bold"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || !cleanPath}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-extrabold text-white shadow-md shadow-emerald-600/20 hover:bg-emerald-500 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            {saving ? "Committing..." : "Create & Commit File"}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
