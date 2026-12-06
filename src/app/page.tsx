"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  ExternalLink,
  FolderGit2,
  FolderUp,
  GitBranch,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Moon,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { ConnectGitHubModal } from "@/components/ConnectGitHubModal";
import { FolderUploader } from "@/components/FolderUploader";
import { RepoExplorer } from "@/components/RepoExplorer";
import { useThemeMode } from "@/components/ThemeProvider";
import { parseGitHubInput } from "@/lib/github-api";
import type {
  GitHubRepoSummary,
  GitHubUserSummary,
  RepoTreeResponse,
} from "@/lib/types";

function GitBoxWorkspace() {
  const sp = useSearchParams();
  const { mode, toggleMode } = useThemeMode();

  const [user, setUser] = useState<GitHubUserSummary | null>(null);
  const [oauthConfigured, setOauthConfigured] = useState(false);
  const [accountsUrl, setAccountsUrl] = useState("https://sse-account.vercel.app");
  const [connectOpen, setConnectOpen] = useState(false);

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
    fetch("/api/auth/me", { cache: "no-store", credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setOauthConfigured(Boolean(d.oauthConfigured));
        if (d.accountsUrl) setAccountsUrl(d.accountsUrl);
        if (d.authenticated && d.user) {
          setUser(d.user);
          void loadMyRepos();
        }
      })
      .catch(() => {});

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
  }, [loadMyRepos, loadRepoTree, sp]);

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

  async function handleLogout() {
    await fetch("/api/auth/logout", {
      method: "POST",
      credentials: "include",
    }).catch(() => {});
    setUser(null);
    setRepos([]);
    setRepoData(null);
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

  return (
    <div className="min-h-screen">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-indigo-500/15 bg-[#070b14]/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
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
                  ZIP &amp; Folder Push
                </span>
              </div>
              <div className="truncate text-[10px] text-slate-400">
                GitHub Selective Download &amp; Upload
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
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

            <a
              href={accountsUrl}
              target="_blank"
              rel="noreferrer"
              className="hidden items-center gap-1 rounded-xl border border-slate-800 bg-slate-900/90 px-3 py-2 text-xs font-bold text-slate-300 hover:border-indigo-500 sm:inline-flex"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              SSE Accounts
            </a>

            {user ? (
              <div className="flex items-center gap-1.5">
                <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/90 py-1.5 pl-1.5 pr-2.5 text-xs font-bold text-white">
                  {user.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={user.avatarUrl}
                      alt={user.login}
                      className="h-6 w-6 rounded-lg object-cover"
                    />
                  ) : (
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-indigo-600 text-[10px]">
                      {user.login.slice(0, 2).toUpperCase()}
                    </span>
                  )}
                  <span className="hidden max-w-[110px] truncate sm:inline">
                    @{user.login}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  title="Disconnect GitHub"
                  className="rounded-xl border border-rose-500/35 bg-rose-500/10 p-2 text-rose-400 hover:bg-rose-500/20"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConnectOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-extrabold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Connect GitHub
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl space-y-6 px-4 pb-16 pt-6 sm:px-6 lg:px-8">
        {/* Hero / Quick URL Loader */}
        <section className="gb-card space-y-4 rounded-3xl p-5 sm:p-7">
          <div className="space-y-1">
            <h1 className="gb-text-primary text-xl font-black sm:text-2xl">
              Download specific GitHub files/folders as ZIP — or upload folders
              &amp; ZIPs in 1 commit
            </h1>
            <p className="gb-text-muted text-xs">
              Paste any GitHub repository or folder URL below, or connect your
              GitHub account to access private repos &amp; push folders from
              mobile or desktop.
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
            {/* Repo Header + Branch Picker + Mode Tabs */}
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

              {/* Switch Between Selective ZIP Download & Folder/ZIP Upload */}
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
                  Browse &amp; Download ZIP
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
                  <FolderUp className="h-3.5 w-3.5" />
                  Upload Folder / ZIP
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
                key={`up-${repoData.owner}/${repoData.repo}@${repoData.branch}`}
                user={user}
                repoData={repoData}
                initialTargetDir={currentDir}
                onOpenConnect={() => setConnectOpen(true)}
                onCommitSuccess={() =>
                  void loadRepoTree(
                    repoData.owner,
                    repoData.repo,
                    repoData.branch,
                    currentDir
                  )
                }
              />
            )}
          </section>
        )}

        {/* Connected User's Repositories & Orgs (e.g. sse-web, sse-bots) */}
        <section className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="gb-text-primary text-base font-black">
                {user
                  ? `Your Repositories & Organisations (${repos.length})`
                  : "Connect GitHub for Private Repos & Uploads"}
              </h2>
              <p className="gb-text-muted text-xs">
                {user
                  ? "Tap any personal or organisation repo (like sse-web or sse-bots) to browse, download ZIPs, or push folders."
                  : "You can already download files from any public repo above, or connect GitHub to list your private repos and upload folders."}
              </p>
            </div>

            {user && (
              <div className="flex flex-wrap items-center gap-2">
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
                <div className="relative sm:w-56">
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

          {!user ? (
            <div className="gb-card flex flex-col items-center justify-between gap-4 rounded-3xl p-6 sm:flex-row">
              <div className="space-y-1 text-center sm:text-left">
                <div className="gb-text-primary text-sm font-extrabold">
                  Want 1-tap access to all your <code>sse-web</code> and{" "}
                  <code>sse-bots</code> repos?
                </div>
                <p className="gb-text-muted text-xs">
                  Connect your GitHub Personal Access Token or OAuth account —
                  takes 15 seconds and unlocks private ZIP downloads + folder
                  pushes.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConnectOpen(true)}
                className="inline-flex shrink-0 items-center gap-2 rounded-2xl bg-indigo-600 px-5 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-indigo-600/25 hover:bg-indigo-500"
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
                    <span>
                      {r.canPush ? "Read & Upload" : "Read Only"}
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
        oauthConfigured={oauthConfigured}
        onClose={() => setConnectOpen(false)}
        onConnected={(nextUser) => {
          setUser(nextUser);
          void loadMyRepos();
          if (repoData) {
            void loadRepoTree(
              repoData.owner,
              repoData.repo,
              repoData.branch,
              currentDir
            );
          }
        }}
      />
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
