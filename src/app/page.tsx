"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  Check,
  ExternalLink,
  FolderGit2,
  FolderUp,
  GitBranch,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Moon,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
} from "lucide-react";
import { ConnectGitHubModal } from "@/components/ConnectGitHubModal";
import { FolderUploader } from "@/components/FolderUploader";
import { RepoAccessModal } from "@/components/RepoAccessModal";
import { RepoExplorer } from "@/components/RepoExplorer";
import { useThemeMode } from "@/components/ThemeProvider";
import { parseGitHubInput } from "@/lib/github-api";
import type {
  AuthStateResponse,
  GitHubRepoSummary,
  RepoAccessPolicy,
  RepoTreeResponse,
} from "@/lib/types";

function GitBoxWorkspace() {
  const sp = useSearchParams();
  const { mode, toggleMode } = useThemeMode();

  const [authState, setAuthState] = useState<AuthStateResponse | null>(null);
  const [connectOpen, setConnectOpen] = useState(
    sp.get("connect_github") === "1"
  );
  const [accessOpen, setAccessOpen] = useState(sp.get("setup_access") === "1");

  const [repos, setRepos] = useState<GitHubRepoSummary[]>([]);
  const [reposLoading, setReposLoading] = useState(false);
  const [repoFilter, setRepoFilter] = useState("");
  const [ownerFilter, setOwnerFilter] = useState("all");

  const [urlInput, setUrlInput] = useState(sp.get("repo") || "");
  const [repoData, setRepoData] = useState<RepoTreeResponse | null>(null);
  const [currentDir, setCurrentDir] = useState(sp.get("path") || "");
  const [loadingTree, setLoadingTree] = useState(false);
  const [activeTab, setActiveTab] = useState<"download" | "upload">("download");
  const [error, setError] = useState<string | null>(sp.get("error"));

  const loadMyRepos = useCallback(async () => {
    setReposLoading(true);
    try {
      const res = await fetch("/api/github/repos", {
        cache: "no-store",
        credentials: "include",
      });
      if (res.ok) {
        const j = await res.json();
        setRepos(j.repos || []);
      }
    } finally {
      setReposLoading(false);
    }
  }, []);

  const loadAuthState = useCallback(async () => {
    const res = await fetch("/api/auth/me", {
      cache: "no-store",
      credentials: "include",
    });
    if (!res.ok) return;
    const data = (await res.json()) as AuthStateResponse;
    setAuthState(data);
    if (data.loggedIn && data.githubUser) {
      void loadMyRepos();
    } else {
      setRepos([]);
    }
  }, [loadMyRepos]);

  const loadRepoTree = useCallback(
    async (
      owner: string,
      repo: string,
      branch?: string,
      subPath?: string
    ) => {
      setLoadingTree(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ owner, repo });
        if (branch) qs.set("branch", branch);
        const res = await fetch(`/api/github/tree?${qs.toString()}`, {
          cache: "no-store",
          credentials: "include",
        });
        const j = await res.json();
        if (!res.ok) {
          setError(j.error || "Could not load repository.");
          return;
        }
        setRepoData(j as RepoTreeResponse);
        setUrlInput(`${owner}/${repo}`);
        setCurrentDir(subPath || "");
      } catch {
        setError("Network error while loading repository tree.");
      } finally {
        setLoadingTree(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadAuthState();
    const initialRepo = sp.get("repo");
    if (initialRepo) {
      const parsed = parseGitHubInput(initialRepo);
      if (parsed) {
        void loadRepoTree(
          parsed.owner,
          parsed.repo,
          sp.get("branch") || parsed.branch,
          sp.get("path") || parsed.subPath
        );
      }
    }
  }, [loadAuthState, loadRepoTree, sp]);

  function handleUrlSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = parseGitHubInput(urlInput);
    if (!parsed) {
      setError(
        "Enter a valid GitHub URL or owner/repo (e.g. sse-web/sse-support-web or https://github.com/owner/repo)."
      );
      return;
    }
    void loadRepoTree(parsed.owner, parsed.repo, parsed.branch, parsed.subPath);
  }

  async function handleQuickAllow(scope: "repo" | "org") {
    if (!repoData || !authState) return;
    const current = authState.accessPolicy;
    const ownerLower = repoData.owner.toLowerCase();
    const fullLower = `${ownerLower}/${repoData.repo.toLowerCase()}`;

    const nextOrgs =
      scope === "org"
        ? Array.from(new Set([...current.allowedOrgs, ownerLower]))
        : current.allowedOrgs;
    const nextRepos =
      scope === "repo"
        ? Array.from(new Set([...current.allowedRepos, fullLower]))
        : current.allowedRepos;

    const res = await fetch("/api/github/access", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: current.mode === "all" ? "all" : "selected",
        allowedOrgs: nextOrgs,
        allowedRepos: nextRepos,
      }),
    });
    if (res.ok) {
      const j = (await res.json()) as { policy: RepoAccessPolicy };
      setAuthState((prev) => (prev ? { ...prev, accessPolicy: j.policy } : prev));
      await Promise.all([
        loadMyRepos(),
        loadRepoTree(repoData.owner, repoData.repo, repoData.branch, currentDir),
      ]);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target: "all" }),
    }).catch(() => {});
    setAuthState((prev) =>
      prev
        ? {
            ...prev,
            loggedIn: false,
            sseUser: null,
            githubUser: null,
            accessPolicy: {
              mode: "none",
              allowedOrgs: [],
              allowedRepos: [],
              updatedAt: null,
            },
          }
        : null
    );
    setRepos([]);
    setActiveTab("download");
    if (repoData) {
      void loadRepoTree(repoData.owner, repoData.repo, repoData.branch, currentDir);
    }
  }

  const owners = useMemo(
    () => Array.from(new Set(repos.map((r) => r.owner))),
    [repos]
  );

  const filteredRepos = useMemo(() => {
    const q = repoFilter.trim().toLowerCase();
    return repos.filter((r) => {
      if (ownerFilter !== "all" && r.owner !== ownerFilter) return false;
      if (!q) return true;
      return (
        r.fullName.toLowerCase().includes(q) ||
        (r.description || "").toLowerCase().includes(q)
      );
    });
  }, [repos, ownerFilter, repoFilter]);

  const accessSummaryLabel = useMemo(() => {
    const p = authState?.accessPolicy;
    if (!p || p.mode === "none") return "0 Repos Allowed";
    if (p.mode === "all") return "All Repos Allowed";
    const parts: string[] = [];
    if (p.allowedOrgs.length > 0) parts.push(`${p.allowedOrgs.length} org`);
    if (p.allowedRepos.length > 0) parts.push(`${p.allowedRepos.length} repo`);
    return `${parts.join(" + ")} allowed`;
  }, [authState?.accessPolicy]);

  return (
    <div className="min-h-screen">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-indigo-500/15 bg-[#070b14]/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-emerald-400 text-white shadow-lg shadow-indigo-500/25">
              <FolderGit2 className="h-5 w-5" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-sm font-black tracking-tight text-white">
                  SSE GITBOX
                </span>
                <span className="hidden rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-[9px] font-bold uppercase text-emerald-300 sm:inline-block">
                  v2.0
                </span>
              </div>
              <div className="truncate text-[10px] text-slate-400">
                Public ZIP Download · Login-Gated Upload
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={toggleMode}
              aria-label="Toggle theme"
              className="rounded-xl border border-slate-800 bg-slate-900/90 p-2 text-slate-300 hover:border-indigo-500/60"
            >
              {mode === "dark" ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-indigo-400" />
              )}
            </button>

            {authState?.loggedIn ? (
              <>
                {authState.githubUser ? (
                  <button
                    type="button"
                    onClick={() => setAccessOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-2 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/20"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{accessSummaryLabel}</span>
                    <span className="sm:hidden">Access</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConnectOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-bold text-amber-300 hover:bg-amber-500/25"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Connect GitHub
                  </button>
                )}

                <div className="hidden items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/90 py-1.5 pl-2 pr-2.5 text-xs font-bold text-white md:flex">
                  <ShieldCheck className="h-3.5 w-3.5 text-indigo-400" />
                  <span className="max-w-[110px] truncate">
                    {authState.sseUser?.name ||
                      `@${authState.githubUser?.login || "user"}`}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  title="Sign Out"
                  className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-2 text-rose-400 hover:bg-rose-500/20"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            ) : (
              <Link
                href="/sign-in"
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl space-y-6 px-4 pb-16 pt-6 sm:px-6 lg:px-8">
        {/* Hero / Quick URL Loader */}
        <section className="gb-card space-y-4 rounded-3xl p-5 sm:p-7">
          <div className="space-y-1">
            <h1 className="gb-text-primary text-xl font-black sm:text-2xl">
              Download GitHub files/folders as ZIP — or sign in for safe{" "}
              <code>sse-gitbox</code> uploads
            </h1>
            <p className="gb-text-muted text-xs leading-relaxed">
              <strong>Download is open to everyone</strong> (paste any public
              GitHub link below).{" "}
              <strong>Upload &amp; Delete require login</strong> plus approving
              which GitHub organisations or repositories are allowed.
            </p>
          </div>

          <form
            onSubmit={handleUrlSubmit}
            className="flex flex-col gap-2.5 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search className="gb-text-muted pointer-events-none absolute left-3.5 top-3 h-4 w-4" />
              <input
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Paste GitHub URL or owner/repo (e.g. sse-web/sse-support-web)"
                className="gb-input w-full rounded-2xl py-2.5 pl-10 pr-4 font-mono text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={loadingTree || !urlInput.trim()}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-6 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500 disabled:opacity-50"
            >
              {loadingTree ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FolderGit2 className="h-4 w-4" />
              )}
              Open Repository
            </button>
          </form>

          {error && (
            <div className="flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </section>

        {/* Active Repository Workspace */}
        {repoData && (
          <section className="space-y-4">
            <div className="gb-card flex flex-col justify-between gap-4 rounded-3xl p-4 sm:flex-row sm:items-center sm:p-5">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="gb-text-primary text-base font-black">
                    {repoData.owner}/{repoData.repo}
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      repoData.private
                        ? "bg-amber-500/15 text-amber-400"
                        : "bg-emerald-500/15 text-emerald-400"
                    }`}
                  >
                    {repoData.private ? (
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

                  {authState?.loggedIn && authState.githubUser && repoData.canPush && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        repoData.writeAllowed
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {repoData.writeAllowed ? (
                        <>
                          <Check className="h-2.5 w-2.5" />
                          Write Allowed
                        </>
                      ) : (
                        <>
                          <Lock className="h-2.5 w-2.5" />
                          Write Locked
                        </>
                      )}
                    </span>
                  )}

                  <a
                    href={`https://github.com/${repoData.owner}/${repoData.repo}/tree/${encodeURIComponent(
                      repoData.branch
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-400 hover:underline"
                  >
                    GitHub
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="gb-inset inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs">
                    <GitBranch className="h-3.5 w-3.5 text-indigo-400" />
                    <select
                      value={repoData.branch}
                      onChange={(e) =>
                        void loadRepoTree(
                          repoData.owner,
                          repoData.repo,
                          e.target.value,
                          ""
                        )
                      }
                      className="bg-transparent font-mono text-xs font-bold focus:outline-none"
                    >
                      {repoData.branches.map((b) => (
                        <option key={b} value={b} className="bg-slate-900 text-white">
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={loadingTree}
                    onClick={() =>
                      void loadRepoTree(
                        repoData.owner,
                        repoData.repo,
                        repoData.branch,
                        currentDir
                      )
                    }
                    className="gb-inset gb-text-secondary inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold hover:border-indigo-500"
                  >
                    <RefreshCw
                      className={`h-3 w-3 ${loadingTree ? "animate-spin" : ""}`}
                    />
                    Refresh
                  </button>
                </div>
              </div>

              {/* Tab Switcher: Download (Always Public) vs Upload / Replace (Login-Gated) */}
              <div className="gb-inset inline-flex self-start rounded-2xl p-1 sm:self-center">
                <button
                  type="button"
                  onClick={() => setActiveTab("download")}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                    activeTab === "download"
                      ? "bg-indigo-600 text-white shadow"
                      : "gb-text-muted hover:text-white"
                  }`}
                >
                  <Archive className="h-3.5 w-3.5" />
                  Download ZIP
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("upload")}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
                    activeTab === "upload"
                      ? "bg-emerald-600 text-white shadow"
                      : "gb-text-muted hover:text-white"
                  }`}
                >
                  {authState?.loggedIn ? (
                    <FolderUp className="h-3.5 w-3.5" />
                  ) : (
                    <Lock className="h-3.5 w-3.5" />
                  )}
                  Upload / Replace
                </button>
              </div>
            </div>

            {activeTab === "download" ? (
              <RepoExplorer
                key={`${repoData.owner}/${repoData.repo}@${repoData.branch}@${repoData.commitSha || "empty"}`}
                repoData={repoData}
                currentDir={currentDir}
                onChangeDir={setCurrentDir}
                onRefreshTree={() =>
                  void loadRepoTree(
                    repoData.owner,
                    repoData.repo,
                    repoData.branch,
                    currentDir
                  )
                }
              />
            ) : (
              <FolderUploader
                key={`up-${repoData.owner}/${repoData.repo}@${repoData.branch}@${repoData.writeAllowed}`}
                authState={authState}
                repoData={repoData}
                initialTargetDir={currentDir}
                onOpenConnectGitHub={() => setConnectOpen(true)}
                onOpenAccessModal={() => setAccessOpen(true)}
                onQuickAllowRepo={(scope) => void handleQuickAllow(scope)}
                onCommitSuccess={(nextBranch) =>
                  void loadRepoTree(
                    repoData.owner,
                    repoData.repo,
                    nextBranch || repoData.branch,
                    ""
                  )
                }
              />
            )}
          </section>
        )}

        {/* Bottom Section: Logged-in User's Repositories & Access Manager */}
        <section className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="gb-text-primary text-base font-black">
                {authState?.loggedIn && authState.githubUser
                  ? `Your Repositories & Organisations (${repos.length})`
                  : "Upload, Delete & Private Repos"}
              </h2>
              <p className="gb-text-muted text-xs">
                {authState?.loggedIn && authState.githubUser
                  ? "Configure which orgs or repos are allowed for uploads & deletions, then open any repo."
                  : "Sign in with SSE Accounts, connect GitHub, and allow your preferred orgs/repos (like sse-web)."}
              </p>
            </div>

            {authState?.loggedIn && authState.githubUser && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAccessOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-extrabold text-emerald-300 hover:bg-emerald-500/20"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Configure Allowed Orgs/Repos
                </button>
                <select
                  value={ownerFilter}
                  onChange={(e) => setOwnerFilter(e.target.value)}
                  className="gb-input rounded-xl px-3 py-2 text-xs font-semibold"
                >
                  <option value="all">All Owners / Orgs</option>
                  {owners.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
                <div className="relative sm:w-52">
                  <Search className="gb-text-muted pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5" />
                  <input
                    value={repoFilter}
                    onChange={(e) => setRepoFilter(e.target.value)}
                    placeholder="Filter repos..."
                    className="gb-input w-full rounded-xl py-2 pl-8 pr-3 text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          {!authState?.loggedIn ? (
            <div className="gb-card flex flex-col items-center justify-between gap-4 rounded-3xl p-6 sm:flex-row">
              <div className="space-y-1 text-center sm:text-left">
                <div className="gb-text-primary text-sm font-extrabold">
                  Sign in to unlock Uploads, Deletions &amp; Org Access Control
                </div>
                <p className="gb-text-muted text-xs">
                  1. Sign in with SSE Accounts → 2. Connect GitHub → 3. Choose
                  allowed orgs/repos (like <code>sse-web</code>) → 4. Upload via{" "}
                  <code>sse-gitbox</code> branch or directly.
                </p>
              </div>
              <Link
                href="/sign-in"
                className="inline-flex shrink-0 items-center gap-2 rounded-2xl bg-indigo-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500"
              >
                <LogIn className="h-4 w-4" />
                Sign In
              </Link>
            </div>
          ) : !authState.githubUser ? (
            <div className="gb-card flex flex-col items-center justify-between gap-4 rounded-3xl p-6 sm:flex-row">
              <div className="space-y-1 text-center sm:text-left">
                <div className="gb-text-primary text-sm font-extrabold">
                  Connect GitHub to select allowed organisations &amp; repos
                </div>
                <p className="gb-text-muted text-xs">
                  Connect via GitHub OAuth or a Personal Access Token to browse
                  your <code>sse-web</code> and <code>sse-bots</code> repos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConnectOpen(true)}
                className="inline-flex shrink-0 items-center gap-2 rounded-2xl bg-indigo-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-indigo-500"
              >
                <KeyRound className="h-4 w-4" />
                Connect GitHub
              </button>
            </div>
          ) : reposLoading ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <div key={n} className="gb-card h-24 animate-pulse rounded-2xl" />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredRepos.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => {
                    void loadRepoTree(r.owner, r.name, r.defaultBranch, "");
                    window.scrollTo({ top: 0, behavior: "smooth" });
                  }}
                  className="gb-card flex flex-col justify-between gap-2 rounded-2xl p-4 text-left transition hover:border-indigo-500/60"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="gb-text-primary truncate text-xs font-extrabold">
                        {r.fullName}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${
                          r.private
                            ? "bg-amber-500/15 text-amber-400"
                            : "bg-emerald-500/15 text-emerald-400"
                        }`}
                      >
                        {r.private ? "Private" : "Public"}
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
                      <GitBranch className="h-3 w-3 text-indigo-400" />
                      {r.defaultBranch}
                    </span>
                    <span
                      className={
                        r.writeAllowed
                          ? "font-bold text-emerald-400"
                          : "text-slate-500"
                      }
                    >
                      {r.writeAllowed
                        ? "Upload Allowed"
                        : r.canPush
                          ? "Locked (Allow to Upload)"
                          : "Read Only"}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </main>

      <ConnectGitHubModal
        open={connectOpen}
        oauthConfigured={Boolean(authState?.githubOAuthConfigured)}
        onClose={() => setConnectOpen(false)}
        onConnected={async () => {
          await loadAuthState();
          setAccessOpen(true);
        }}
      />

      {authState && (
        <RepoAccessModal
          open={accessOpen}
          repos={repos}
          currentPolicy={authState.accessPolicy}
          onClose={() => setAccessOpen(false)}
          onSaved={async (policy) => {
            setAuthState((prev) => (prev ? { ...prev, accessPolicy: policy } : prev));
            await loadMyRepos();
            if (repoData) {
              await loadRepoTree(
                repoData.owner,
                repoData.repo,
                repoData.branch,
                currentDir
              );
            }
          }}
        />
      )}
    </div>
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
      <GitBoxWorkspace />
    </Suspense>
  );
}
