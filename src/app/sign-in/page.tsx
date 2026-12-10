"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  FolderGit2,
  Github,
  LogIn,
  ShieldCheck,
} from "lucide-react";
import { useGitBoxAuth } from "@/components/AuthProvider";

function SignInInner() {
  const sp = useSearchParams();
  const { auth } = useGitBoxAuth();
  const error = sp.get("error");
  const next = sp.get("next") || "/";

  const sseConfigured = auth ? auth.sseOAuthConfigured : true;

  return (
    <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-md flex-col items-center justify-center px-4 py-10">
      <div className="gb-card w-full space-y-5 rounded-3xl p-7 text-center shadow-2xl">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-sky-500 text-white shadow-lg shadow-blue-500/30">
          <FolderGit2 className="h-7 w-7" />
        </div>

        <div className="space-y-1.5">
          <h1 className="gb-text-primary text-2xl font-black">
            Sign in to SSE GitBox
          </h1>
          <p className="gb-text-muted text-xs leading-relaxed">
            Anyone can open <code>/repo/owner/name</code> and download files or
            folders as ZIP without signing in. Sign in with{" "}
            <strong>SSE Accounts</strong> and connect the{" "}
            <strong>GitHub App</strong> to unlock guided uploads and deletions.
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
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 py-3.5 text-xs font-extrabold text-white shadow-lg shadow-blue-600/25 transition hover:bg-blue-500"
          >
            <LogIn className="h-4 w-4" />
            Continue with SSE Accounts
          </a>
        ) : (
          <a
            href={`/api/auth/github/login?next=${encodeURIComponent(next)}`}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 py-3.5 text-xs font-extrabold text-white shadow-lg shadow-blue-600/25 transition hover:bg-blue-500"
          >
            <Github className="h-4 w-4" />
            Continue with GitHub App
          </a>
        )}

        <div className="gb-inset gb-text-muted flex items-center justify-center gap-2 rounded-2xl px-3.5 py-2.5 text-[11px]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>OAuth 2.1 PKCE · GitHub App installation security</span>
        </div>

        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-400 hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Public ZIP Downloader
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
