"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  X,
} from "lucide-react";
import type { GitHubUserSummary } from "@/lib/types";

export function ConnectGitHubModal({
  open,
  oauthConfigured,
  onClose,
  onConnected,
}: {
  open: boolean;
  oauthConfigured: boolean;
  onClose: () => void;
  onConnected: (user: GitHubUserSummary) => void;
}) {
  const [token, setToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleTokenSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/auth/token", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.trim() }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || "Could not verify GitHub token.");
        return;
      }
      setToken("");
      onConnected(j.user as GitHubUserSummary);
      onClose();
    } catch {
      setError("Network error while verifying token.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="gb-card w-full max-w-md space-y-5 rounded-3xl p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-500/20 text-indigo-400">
              <KeyRound className="h-5 w-5" />
            </span>
            <div>
              <h2 className="gb-text-primary text-base font-black">
                Connect GitHub Account
              </h2>
              <p className="gb-text-muted text-[11px]">
                Unlock private repos, folder uploads, and 5,000 req/hr.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="gb-text-muted rounded-xl p-1.5 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {oauthConfigured && (
          <div className="space-y-2">
            <a
              href="/api/auth/github/login"
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-white py-3 text-xs font-black text-slate-950 transition hover:bg-slate-200"
            >
              Sign in with GitHub OAuth
            </a>
            <div className="gb-text-muted text-center text-[10px] font-bold uppercase tracking-wider">
              or connect with Personal Access Token
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-400">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleTokenSubmit} className="space-y-3">
          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label className="gb-text-secondary text-xs font-bold">
                GitHub Personal Access Token (PAT)
              </label>
              <a
                href="https://github.com/settings/tokens/new?scopes=repo,read:user,read:org&description=SSE%20GitBox"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-400 hover:underline"
              >
                Create Token
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <input
              type="password"
              required
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="ghp_... or github_pat_..."
              className="gb-input w-full rounded-xl px-3.5 py-2.5 font-mono text-xs"
            />
            <p className="gb-text-muted mt-1.5 text-[11px] leading-relaxed">
              Use a <strong>Classic Token</strong> with <code>repo</code> scope,
              or a <strong>Fine-Grained Token</strong> with{" "}
              <code>Contents: Read &amp; Write</code> on your repositories.
            </p>
          </div>

          <button
            type="submit"
            disabled={saving || token.trim().length < 10}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 py-3 text-xs font-extrabold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Lock className="h-4 w-4" />
            )}
            Connect Securely
          </button>
        </form>

        <div className="gb-inset gb-text-muted flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-[11px]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            Encrypted with AES-256-GCM inside an HttpOnly cookie. Never stored
            in any database or localStorage.
          </span>
        </div>
      </div>
    </div>
  );
}
