"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  FolderGit2,
  KeyRound,
  LogIn,
  ShieldCheck,
} from "lucide-react";

function SignInInner() {
  const sp = useSearchParams();
  const error = sp.get("error");
  const next = sp.get("next") || "/";
  const [sseConfigured, setSseConfigured] = useState(true);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) setSseConfigured(Boolean(d.sseOAuthConfigured));
      })
      .catch(() => {});
  }, []);

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center px-4 py-10">
      <div className="gb-card w-full space-y-5 rounded-3xl p-7 text-center shadow-2xl">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-emerald-400 text-white shadow-lg shadow-indigo-500/30">
          <FolderGit2 className="h-7 w-7" />
        </div>

        <div>
          <h1 className="gb-text-primary text-2xl font-black">
            Sign in to SSE GitBox
          </h1>
          <p className="gb-text-muted mt-1.5 text-xs leading-relaxed">
            Anyone can download files and folders as ZIP without signing in.
            Sign in to unlock <strong>GitHub Org/Repo Access Control</strong>,{" "}
            <strong>Step-by-Step `sse-gitbox` Clean Uploads</strong>, and{" "}
            <strong>Direct Folder Uploads</strong>.
          </p>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3 text-left text-xs text-rose-400">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {sseConfigured ? (
          <a
            href={`/api/auth/sse/login?next=${encodeURIComponent(next)}`}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 py-3.5 text-xs font-extrabold text-white shadow-lg shadow-indigo-600/25 transition hover:bg-indigo-500"
          >
            <LogIn className="h-4 w-4" />
            Continue with SSE Accounts
          </a>
        ) : (
          <div className="space-y-2.5">
            <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-3 text-left text-[11px] text-amber-300">
              <code>SSE_CLIENT_ID</code> is not set in Vercel yet. Add your SSE
              Accounts OAuth client to enable SSE SSO, or return to the workspace
              to connect directly with GitHub.
            </div>
            <Link
              href="/?connect_github=1"
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 py-3 text-xs font-extrabold text-white hover:bg-indigo-500"
            >
              <KeyRound className="h-4 w-4" />
              Connect GitHub Directly
            </Link>
          </div>
        )}

        <div className="gb-inset gb-text-muted flex items-center justify-center gap-2 rounded-2xl px-3.5 py-2.5 text-[11px]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>OAuth 2.1 PKCE · Encrypted HttpOnly session cookies</span>
        </div>

        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-400 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Continue to Public ZIP Downloader
        </Link>
      </div>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense
      fallback={
        <div className="gb-text-muted py-24 text-center text-sm">
          Loading sign-in...
        </div>
      }
    >
      <SignInInner />
    </Suspense>
  );
}
