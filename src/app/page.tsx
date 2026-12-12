"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Github,
  Globe,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
} from "lucide-react";
import { useGitBoxAuth } from "@/components/AuthProvider";
import { parseGitHubInput, parseGitHubOwnerInput } from "@/lib/github-api";
import type {
  GitHubInstallationSummary,
  GitHubRepoSummary,
} from "@/lib/types";

interface RecentRepo {
  owner: string;
  repo: string;
  openedAt: number;
}

function HomeLauncherInner() {
  const router = useRouter();
  const sp = useSearchParams();
  const { auth, loading: authLoading } = useGitBoxAuth();

  const [urlInput, setUrlInput] = useState("");
  const [error, setError] = useState<string | null>(sp.get("error"));
  const [notice, setNotice] = useState<string | null>(
    sp.get("github_app_updated") === "1"
      ? "GitHub App installation synced! Your authorized repositories are ready below."
      : null
  );

  const [recentRepos, setRecentRepos] = useState<RecentRepo[]>([]);
  const [installations, setInstallations] = useState<GitHubInstallationSummary[]>([]);
  const [repos, setRepos] = useState<GitHubRepoSummary[]>([]);
  const [installUrl, setInstallUrl] = useState<string | null>(null);
  const [reposLoading, setReposLoading] = useState(false);

  const [ownerFilter, setOwnerFilter] = useState("all");
  const [repoSearch, setRepoSearch] = useState("");

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("sse_gitbox_recent_repos");
      if (raw) {
        const parsed = JSON.parse(raw) as RecentRepo[];
        if (Array.isArray(parsed)) setRecentRepos(parsed.slice(0, 6));
      }
    } catch {
      /* ignore */
    }
  }, []);

  const loadInstalledRepos = useCallback(async () => {
    setReposLoading(true);
    try {
      const res = await fetch("/api/github/installations", {
        cache: "no-store",
        credentials: "include",
      });
      if (res.ok) {
        const j = await res.json();
        setInstallations(j.installations || []);
        setRepos(j.repos || []);
        setInstallUrl(j.installUrl || null);
      }
    } finally {
      setReposLoading(false);
    }
  }, []);

  useEffect(() => {
    if (auth?.loggedIn && auth.githubUser) {
      void loadInstalledRepos();
    } else {
      setInstallations([]);
      setRepos([]);
    }
  }, [auth?.loggedIn, auth?.githubUser, loadInstalledRepos]);

  function openRepositoryUrl(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = parseGitHubInput(urlInput);
    if (parsed) {
      const qs = new URLSearchParams();
      if (parsed.branch) qs.set("branch", parsed.branch);
      if (parsed.subPath) qs.set("path", parsed.subPath);
      const query = qs.toString() ? `?${qs.toString()}` : "";
      router.push(
        `/repo/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(
          parsed.repo
        )}${query}`
      );
      return;
    }

    const ownerOnly = parseGitHubOwnerInput(urlInput);
    if (ownerOnly) {
      router.push(`/repos/${encodeURIComponent(ownerOnly)}`);
      return;
    }

    setError(
      "Enter a GitHub repository (owner/repo), organization or username (e.g. sse-web), or GitHub URL."
    );
  }

  const filteredRepos = useMemo(() => {
    const q = repoSearch.trim().toLowerCase();
    return repos.filter((r) => {
      if (ownerFilter !== "all" && r.owner.toLowerCase() !== ownerFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.fullName.toLowerCase().includes(q) ||
        (r.description || "").toLowerCase().includes(q)
      );
    });
  }, [repos, ownerFilter, repoSearch]);

  const effectiveInstallUrl = installUrl || auth?.githubAppInstallUrl || null;

  return (
    <main className="mx-auto w-full max-w-6xl space-y-8 px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      {notice && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-xs font-semibold text-emerald-400">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[11px] font-bold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Hero Launcher Card */}
      <section className="gb-card relative overflow-hidden rounded-3xl p-6 sm:p-10">
        <div className="mx-auto max-w-3xl space-y-5 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-500/35 bg-blue-500/10 px-3.5 py-1 text-[11px] font-bold uppercase tracking-wider text-blue-400">
            <Sparkles className="h-3.5 w-3.5" />
            GitHub File Manager &amp; Selective ZIP Tool
          </span>

          <h1 className="gb-text-primary text-3xl font-black tracking-tight sm:text-4xl">
            Open any GitHub repository as a{" "}
            <span className="bg-gradient-to-r from-blue-400 via-sky-400 to-emerald-400 bg-clip-text text-transparent">
              fast file manager
            </span>
          </h1>

          <p className="gb-text-muted mx-auto max-w-2xl text-xs leading-relaxed sm:text-sm">
            Paste any GitHub <code>owner/repo</code> or an{" "}
            <strong>organization / username</strong> (e.g. <code>sse-web</code>)
            to list all org repositories, inspect Git diffs, and download
            selected files as a <strong>.ZIP</strong> immediately.
            {auth?.loggedIn
              ? " Connect the SSE GitBox GitHub App to manage your private repos and push step-by-step updates."
              : ""}
          </p>

          <form
            onSubmit={openRepositoryUrl}
            className="mx-auto flex max-w-2xl flex-col gap-2.5 pt-1 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search className="gb-text-muted pointer-events-none absolute left-4 top-3.5 h-4 w-4" />
              <input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="sse-web  or  sse-web/sse-gitbox  or  github.com/org"
                className="gb-input w-full rounded-2xl py-3 pl-11 pr-4 font-mono text-xs sm:text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={!urlInput.trim()}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-blue-600 px-6 py-3 text-xs font-extrabold text-white shadow-lg shadow-blue-600/25 transition hover:bg-blue-500 disabled:opacity-50"
            >
              Open File Manager
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {error && (
            <div className="mx-auto flex max-w-2xl items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3 text-left text-xs text-rose-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Quick Feature Highlights */}
          <div className="grid grid-cols-1 gap-3 pt-4 text-left sm:grid-cols-3">
            <div className="gb-inset rounded-2xl p-3.5">
              <Archive className="h-4 w-4 text-blue-400" />
              <div className="gb-text-primary mt-2 text-xs font-extrabold">
                Selective ZIP Download
              </div>
              <p className="gb-text-muted mt-0.5 text-[11px]">
                Pick individual files or nested folders and pack them cleanly in
                your browser.
              </p>
            </div>
            <div className="gb-inset rounded-2xl p-3.5">
              <FolderGit2 className="h-4 w-4 text-emerald-400" />
              <div className="gb-text-primary mt-2 text-xs font-extrabold">
                Dedicated `/repo` Explorer
              </div>
              <p className="gb-text-muted mt-0.5 text-[11px]">
                Shareable direct links with folder tree sidebar, Grid/List
                views, and code preview.
              </p>
            </div>
            <div className="gb-inset rounded-2xl p-3.5">
              <Layers className="h-4 w-4 text-violet-400" />
              <div className="gb-text-primary mt-2 text-xs font-extrabold">
                GitHub App Stepper
              </div>
              <p className="gb-text-muted mt-0.5 text-[11px]">
                Signed-in users manage exact repos via GitHub App with guided
                upload &amp; delete steps.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Recently Opened Repositories */}
      {recentRepos.length > 0 && (
        <section className="space-y-3">
          <h2 className="gb-text-primary flex items-center gap-2 text-sm font-black">
            <Clock className="h-4 w-4 text-blue-400" />
            Recently Opened
          </h2>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {recentRepos.map((item) => (
              <Link
                key={`${item.owner}/${item.repo}`}
                href={`/repo/${encodeURIComponent(
                  item.owner
                )}/${encodeURIComponent(item.repo)}`}
                className="gb-card gb-row flex items-center justify-between gap-3 rounded-2xl px-4 py-3 transition hover:border-blue-500/60"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <FolderGit2 className="h-4 w-4 shrink-0 text-blue-400" />
                  <span className="gb-text-primary truncate font-mono text-xs font-bold">
                    {item.owner}/{item.repo}
                  </span>
                </div>
                <ArrowRight className="gb-text-muted h-3.5 w-3.5 shrink-0" />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Logged-in Only: GitHub App Installations & Authorized Repositories */}
      {!authLoading && auth?.loggedIn && (
        <section className="space-y-4">
          {!auth.githubUser ? (
            <div className="gb-card flex flex-col items-center justify-between gap-4 rounded-3xl p-6 sm:flex-row">
              <div className="flex items-start gap-3.5">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-blue-500/15 text-blue-400">
                  <Github className="h-6 w-6" />
                </span>
                <div>
                  <h2 className="gb-text-primary text-sm font-black">
                    Connect the SSE GitBox GitHub App
                  </h2>
                  <p className="gb-text-muted mt-0.5 text-xs leading-relaxed">
                    Authorize the GitHub App to browse your private repos and
                    choose exactly which organisations or repositories allow
                    step-by-step uploads &amp; deletions (no access tokens
                    needed).
                  </p>
                </div>
              </div>
              <a
                href="/api/auth/github/login?next=/"
                className="inline-flex shrink-0 items-center gap-2 rounded-2xl bg-blue-600 px-5 py-3 text-xs font-extrabold text-white shadow-lg shadow-blue-600/25 hover:bg-blue-500"
              >
                <Github className="h-4 w-4" />
                Connect GitHub App
              </a>
            </div>
          ) : (
            <>
              {/* Installations Bar */}
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <h2 className="gb-text-primary flex items-center gap-2 text-base font-black">
                    <Github className="h-5 w-5 text-blue-400" />
                    GitHub App Repositories ({repos.length})
                  </h2>
                  <p className="gb-text-muted text-xs">
                    Showing only repositories granted to the SSE GitBox GitHub
                    App. Click any repository to open its File Manager.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {effectiveInstallUrl && (
                    <a
                      href={effectiveInstallUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-md shadow-emerald-600/20 hover:bg-emerald-500"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Install / Add Orgs
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={reposLoading}
                    onClick={() => void loadInstalledRepos()}
                    className="gb-inset gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold hover:border-blue-500"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        reposLoading ? "animate-spin" : ""
                      }`}
                    />
                    Sync
                  </button>
                </div>
              </div>

              {/* Installation Chips (Filter by Org + Direct Configure Link on GitHub) */}
              {installations.length > 0 && (
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setOwnerFilter("all")}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                        ownerFilter === "all"
                          ? "bg-blue-600 text-white"
                          : "gb-card gb-text-secondary hover:border-blue-500"
                      }`}
                    >
                      All ({repos.length})
                    </button>
                    {installations.map((inst) => {
                      const active =
                        ownerFilter === inst.accountLogin.toLowerCase();
                      return (
                        <div
                          key={inst.id}
                          className={`inline-flex items-center overflow-hidden rounded-xl border text-xs font-bold transition ${
                            active
                              ? "border-blue-500 bg-blue-600 text-white"
                              : "gb-card gb-text-secondary"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setOwnerFilter(inst.accountLogin.toLowerCase())
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5"
                          >
                            <Building2 className="h-3 w-3" />
                            {inst.accountLogin}
                          </button>
                          <Link
                            href={`/repos/${encodeURIComponent(inst.accountLogin)}`}
                            title={`Open /repos/${inst.accountLogin} directory`}
                            className={`border-l px-2 py-1.5 ${
                              active
                                ? "border-white/20 hover:bg-blue-500"
                                : "gb-divider hover:text-blue-400"
                            }`}
                          >
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                          <a
                            href={inst.manageUrl}
                            target="_blank"
                            rel="noreferrer"
                            title={`Configure ${inst.accountLogin} repos on GitHub`}
                            className={`border-l px-2 py-1.5 ${
                              active
                                ? "border-white/20 hover:bg-blue-500"
                                : "gb-divider hover:text-blue-400"
                            }`}
                          >
                            <Settings2 className="h-3 w-3" />
                          </a>
                        </div>
                      );
                    })}
                  </div>

                  <div className="relative sm:w-56">
                    <Search className="gb-text-muted pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5" />
                    <input
                      value={repoSearch}
                      onChange={(e) => setRepoSearch(e.target.value)}
                      placeholder="Filter repositories..."
                      className="gb-input w-full rounded-xl py-2 pl-8 pr-3 text-xs"
                    />
                  </div>
                </div>
              )}

              {/* Repositories Grid */}
              {reposLoading ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {[0, 1, 2, 3, 4, 5].map((n) => (
                    <div
                      key={n}
                      className="gb-card h-28 animate-pulse rounded-2xl"
                    />
                  ))}
                </div>
              ) : repos.length === 0 ? (
                <div className="gb-card space-y-3 rounded-3xl p-8 text-center">
                  <Github className="mx-auto h-10 w-10 text-blue-400" />
                  <h3 className="gb-text-primary text-sm font-black">
                    No Repositories Installed Yet
                  </h3>
                  <p className="gb-text-muted mx-auto max-w-md text-xs">
                    Install the SSE GitBox GitHub App on your personal account
                    or an organisation (like <code>sse-web</code>) and pick the
                    repositories you want to manage.
                  </p>
                  {effectiveInstallUrl && (
                    <a
                      href={effectiveInstallUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 rounded-2xl bg-emerald-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-emerald-500"
                    >
                      Install GitHub App on GitHub
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredRepos.map((r) => (
                    <Link
                      key={r.id}
                      href={`/repo/${encodeURIComponent(
                        r.owner
                      )}/${encodeURIComponent(r.name)}`}
                      className="gb-card gb-row group flex flex-col justify-between gap-3 rounded-2xl p-4 transition hover:border-blue-500/60"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <span className="gb-text-primary truncate font-mono text-xs font-extrabold group-hover:text-blue-400">
                            {r.fullName}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${
                              r.private
                                ? "bg-amber-500/15 text-amber-400"
                                : "bg-emerald-500/15 text-emerald-400"
                            }`}
                          >
                            {r.private ? (
                              <>
                                <Lock className="h-2.5 w-2.5" />
                                Private
                              </>
                            ) : (
                              <>
                                <Globe className="h-2.5 w-2.5" />
                                Public
                              </>
                            )}
                          </span>
                        </div>
                        {r.description && (
                          <p className="gb-text-muted line-clamp-2 text-[11px]">
                            {r.description}
                          </p>
                        )}
                      </div>

                      <div className="gb-text-muted flex items-center justify-between text-[10px]">
                        <span className="inline-flex items-center gap-1 font-mono">
                          <GitBranch className="h-3 w-3 text-blue-400" />
                          {r.defaultBranch}
                        </span>
                        <span className="inline-flex items-center gap-1 font-bold text-emerald-400">
                          Open Files
                          <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      )}
    </main>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="gb-text-muted py-24 text-center text-sm">
          Loading SSE GitBox...
        </div>
      }
    >
      <HomeLauncherInner />
    </Suspense>
  );
}
