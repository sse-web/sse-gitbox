"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Building2,
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitFork,
  Globe,
  Link2,
  Loader2,
  Lock,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  User,
} from "lucide-react";
import { useGitBoxAuth } from "@/components/AuthProvider";
import { parseGitHubInput, parseGitHubOwnerInput } from "@/lib/github-api";
import type {
  GitHubInstallationSummary,
  OwnerReposResponse,
} from "@/lib/types";

const LANG_COLORS: Record<string, string> = {
  TypeScript: "#3178c6",
  JavaScript: "#f1e05a",
  Python: "#3572A5",
  HTML: "#e34c26",
  CSS: "#563d7c",
  Go: "#00ADD8",
  Rust: "#dea584",
  Java: "#b07219",
  Kotlin: "#A97BFF",
  "C++": "#f34b7d",
  C: "#555555",
  Shell: "#89e051",
  Dart: "#00B4AB",
  PHP: "#4F5D95",
  Vue: "#41b883",
  Svelte: "#ff3e00",
};

export function OwnerReposClient({ username }: { username: string }) {
  const router = useRouter();
  const { auth } = useGitBoxAuth();

  const [data, setData] = useState<OwnerReposResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [jumpInput, setJumpInput] = useState("");
  const [jumpError, setJumpError] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [visibility, setVisibility] = useState<
    "all" | "public" | "private" | "app"
  >("all");
  const [language, setLanguage] = useState("all");
  const [sortBy, setSortBy] = useState<"updated" | "stars" | "name">("updated");
  const [myOrgs, setMyOrgs] = useState<GitHubInstallationSummary[]>([]);

  const loadOwnerRepos = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/github/owner/${encodeURIComponent(username)}`,
        {
          cache: "no-store",
          credentials: "include",
        }
      );
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || `Could not load repositories for "${username}".`);
        setData(null);
        return;
      }
      setData(j as OwnerReposResponse);
    } catch {
      setError("Network error while fetching GitHub repositories.");
    } finally {
      setLoading(false);
    }
  }, [username]);

  useEffect(() => {
    void loadOwnerRepos();
  }, [loadOwnerRepos]);

  useEffect(() => {
    if (!auth?.loggedIn || !auth.githubUser) return;
    fetch("/api/github/installations", {
      cache: "no-store",
      credentials: "include",
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (Array.isArray(j?.installations)) {
          setMyOrgs(j.installations as GitHubInstallationSummary[]);
        }
      })
      .catch(() => {});
  }, [auth?.loggedIn, auth?.githubUser]);

  function handleOwnerJump(e: React.FormEvent) {
    e.preventDefault();
    setJumpError(null);
    const repoParsed = parseGitHubInput(jumpInput);
    if (repoParsed) {
      router.push(
        `/repo/${encodeURIComponent(repoParsed.owner)}/${encodeURIComponent(
          repoParsed.repo
        )}`
      );
      return;
    }
    const ownerParsed = parseGitHubOwnerInput(jumpInput);
    if (!ownerParsed) {
      setJumpError("Enter a GitHub org/username (e.g. sse-web) or owner/repo.");
      return;
    }
    setJumpInput("");
    router.push(`/repos/${encodeURIComponent(ownerParsed)}`);
  }

  const languages = useMemo(() => {
    if (!data) return [];
    const set = new Set<string>();
    for (const r of data.repos) {
      if (r.language) set.add(r.language);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [data]);

  const filteredRepos = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    const list = data.repos.filter((r) => {
      if (visibility === "public" && r.private) return false;
      if (visibility === "private" && !r.private) return false;
      if (visibility === "app" && !r.appInstalled) return false;
      if (language !== "all" && (r.language || "") !== language) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.fullName.toLowerCase().includes(q) ||
        (r.description || "").toLowerCase().includes(q) ||
        (r.language || "").toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === "stars") return b.stars - a.stars;
      if (sortBy === "name") return a.name.localeCompare(b.name);
      const ta = new Date(a.pushedAt || a.updatedAt).getTime();
      const tb = new Date(b.pushedAt || b.updatedAt).getTime();
      return tb - ta;
    });
  }, [data, search, visibility, language, sortBy]);

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6 px-4 pb-16 pt-6 sm:px-6 lg:px-8">
      {/* Top Bar: Back Home + Quick Switch Org/User */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="flex items-center gap-2">
          <Link
            href="/"
            className="gb-inset gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition hover:border-blue-500/60 hover:text-blue-400"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Home
          </Link>
          <span className="gb-text-muted font-mono text-xs">
            /repos/<strong className="gb-text-primary">{username}</strong>
          </span>
        </div>

        <form onSubmit={handleOwnerJump} className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Building2 className="gb-text-muted pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5" />
            <input
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value)}
              placeholder="Switch org or user (e.g. sse-web)..."
              className="gb-input w-full rounded-xl py-2 pl-8 pr-3 font-mono text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={!jumpInput.trim()}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-extrabold text-white transition hover:bg-blue-500 disabled:opacity-45"
          >
            Go
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </form>
      </div>

      {jumpError && (
        <div className="flex items-center gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-400">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{jumpError}</span>
        </div>
      )}

      {/* Quick Org Chips for Logged-In User's GitHub App Orgs */}
      {myOrgs.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="gb-text-muted text-[11px] font-bold">Your Orgs:</span>
          {myOrgs.map((org) => {
            const active =
              org.accountLogin.toLowerCase() === username.toLowerCase();
            return (
              <Link
                key={org.id}
                href={`/repos/${encodeURIComponent(org.accountLogin)}`}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition ${
                  active
                    ? "border-blue-500 bg-blue-600 text-white"
                    : "gb-card gb-text-secondary hover:border-blue-500/60"
                }`}
              >
                {org.accountType === "Organization" ? (
                  <Building2 className="h-3 w-3" />
                ) : (
                  <User className="h-3 w-3" />
                )}
                {org.accountLogin}
              </Link>
            );
          })}
        </div>
      )}

      {loading ? (
        <div className="gb-card flex items-center justify-center gap-2.5 rounded-3xl py-20 text-xs font-bold text-blue-400">
          <Loader2 className="h-5 w-5 animate-spin" />
          Fetching repositories for @{username}...
        </div>
      ) : error || !data ? (
        <div className="gb-card mx-auto max-w-lg space-y-3 rounded-3xl p-8 text-center">
          <AlertTriangle className="mx-auto h-9 w-9 text-rose-400" />
          <h1 className="gb-text-primary text-lg font-black">
            Could Not Load Repositories
          </h1>
          <p className="gb-text-muted text-xs">
            {error || `GitHub user or organization "${username}" was not found.`}
          </p>
          <div className="flex justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => void loadOwnerRepos()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-500"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
            <Link
              href="/"
              className="gb-inset gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold"
            >
              Back Home
            </Link>
          </div>
        </div>
      ) : (
        <>
          {/* Owner / Org Profile Card */}
          <section className="gb-card flex flex-col justify-between gap-5 rounded-3xl p-5 sm:flex-row sm:items-center sm:p-6">
            <div className="flex items-start gap-4">
              {data.owner.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={data.owner.avatarUrl}
                  alt={data.owner.login}
                  className="h-16 w-16 shrink-0 rounded-2xl border border-slate-700/80 object-cover"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-blue-500/15 text-blue-400">
                  {data.owner.type === "Organization" ? (
                    <Building2 className="h-8 w-8" />
                  ) : (
                    <User className="h-8 w-8" />
                  )}
                </div>
              )}

              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="gb-text-primary text-xl font-black tracking-tight sm:text-2xl">
                    {data.owner.name}
                  </h1>
                  <span className="gb-text-muted font-mono text-xs">
                    @{data.owner.login}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                      data.owner.type === "Organization"
                        ? "bg-blue-500/15 text-blue-400"
                        : "bg-emerald-500/15 text-emerald-400"
                    }`}
                  >
                    {data.owner.type === "Organization" ? (
                      <Building2 className="h-3 w-3" />
                    ) : (
                      <User className="h-3 w-3" />
                    )}
                    {data.owner.type}
                  </span>
                </div>

                {data.owner.bio && (
                  <p className="gb-text-secondary max-w-2xl text-xs leading-relaxed">
                    {data.owner.bio}
                  </p>
                )}

                <div className="gb-text-muted flex flex-wrap items-center gap-3 text-[11px]">
                  <span className="font-semibold">
                    <strong className="gb-text-primary">
                      {data.totalCount}
                    </strong>{" "}
                    repos loaded
                  </span>
                  {data.privateCount > 0 && (
                    <span className="font-semibold text-amber-400">
                      {data.privateCount} private
                    </span>
                  )}
                  {data.appInstalledCount > 0 && (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-400">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {data.appInstalledCount} GitHub App enabled
                    </span>
                  )}
                  {data.owner.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3" />
                      {data.owner.location}
                    </span>
                  )}
                  {data.owner.blog && (
                    <a
                      href={data.owner.blog}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-blue-400 hover:underline"
                    >
                      <Link2 className="h-3 w-3" />
                      Website
                    </a>
                  )}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadOwnerRepos()}
                className="gb-inset gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold hover:border-blue-500"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
              {data.viewerLoggedIn && data.installUrl && (
                <a
                  href={data.installUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white hover:bg-emerald-500"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Grant Private Access
                </a>
              )}
              <a
                href={data.owner.htmlUrl}
                target="_blank"
                rel="noreferrer"
                className="gb-inset gb-text-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold hover:border-blue-500"
              >
                GitHub
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </section>

          {/* Search, Visibility, Language & Sort Controls */}
          <section className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { id: "all" as const, label: `All (${data.totalCount})` },
                  {
                    id: "public" as const,
                    label: `Public (${data.totalCount - data.privateCount})`,
                  },
                  ...(data.privateCount > 0
                    ? [
                        {
                          id: "private" as const,
                          label: `Private (${data.privateCount})`,
                        },
                      ]
                    : []),
                  ...(data.appInstalledCount > 0
                    ? [
                        {
                          id: "app" as const,
                          label: `GitHub App (${data.appInstalledCount})`,
                        },
                      ]
                    : []),
                ]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setVisibility(tab.id)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                    visibility === tab.id
                      ? "bg-blue-600 text-white"
                      : "gb-card gb-text-secondary hover:border-blue-500/60"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:w-56">
                <Search className="gb-text-muted pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter repositories..."
                  className="gb-input w-full rounded-xl py-2 pl-8 pr-3 text-xs"
                />
              </div>

              {languages.length > 0 && (
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="gb-input rounded-xl px-3 py-2 text-xs font-semibold"
                >
                  <option value="all">All Languages</option>
                  {languages.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              )}

              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as "updated" | "stars" | "name")
                }
                className="gb-input rounded-xl px-3 py-2 text-xs font-semibold"
              >
                <option value="updated">Recently Updated</option>
                <option value="stars">Most Stars</option>
                <option value="name">Name (A–Z)</option>
              </select>
            </div>
          </section>

          {/* Repository Grid */}
          {filteredRepos.length === 0 ? (
            <div className="gb-card rounded-3xl p-10 text-center">
              <FolderGit2 className="mx-auto mb-2.5 h-8 w-8 text-blue-400" />
              <div className="gb-text-primary text-sm font-extrabold">
                No Matching Repositories
              </div>
              <p className="gb-text-muted mt-1 text-xs">
                {data.repos.length === 0
                  ? `No public repositories found for @${data.owner.login}. If they are private, sign in and install the SSE GitBox GitHub App on @${data.owner.login}.`
                  : "Try clearing your search or visibility filters."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
              {filteredRepos.map((repo) => {
                const langDot = repo.language
                  ? LANG_COLORS[repo.language] || "#60a5fa"
                  : null;
                return (
                  <div
                    key={repo.fullName}
                    className="gb-card group flex flex-col justify-between gap-4 rounded-2xl p-4 transition hover:border-blue-500/60"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <Link
                          href={`/repo/${encodeURIComponent(
                            repo.owner
                          )}/${encodeURIComponent(repo.name)}`}
                          className="flex min-w-0 items-center gap-2"
                        >
                          <FolderGit2 className="h-4 w-4 shrink-0 text-blue-400" />
                          <span className="gb-text-primary truncate font-mono text-xs font-extrabold group-hover:text-blue-400">
                            {repo.name}
                          </span>
                        </Link>

                        <div className="flex shrink-0 items-center gap-1">
                          {repo.archived && (
                            <span
                              title="Archived"
                              className="rounded-full bg-slate-500/20 px-1.5 py-0.5 text-[9px] font-bold text-slate-400"
                            >
                              <Archive className="h-2.5 w-2.5" />
                            </span>
                          )}
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-bold ${
                              repo.private
                                ? "bg-amber-500/15 text-amber-400"
                                : "bg-emerald-500/15 text-emerald-400"
                            }`}
                          >
                            {repo.private ? (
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
                      </div>

                      <p className="gb-text-muted line-clamp-2 min-h-[2rem] text-[11px] leading-relaxed">
                        {repo.description || "No repository description."}
                      </p>

                      <div className="gb-text-muted flex flex-wrap items-center gap-3 text-[10px]">
                        {repo.language && langDot && (
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: langDot }}
                            />
                            {repo.language}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 font-mono">
                          <GitBranch className="h-3 w-3" />
                          {repo.defaultBranch}
                        </span>
                        {repo.stars > 0 && (
                          <span className="inline-flex items-center gap-0.5">
                            <Star className="h-3 w-3 text-amber-400" />
                            {repo.stars}
                          </span>
                        )}
                        {repo.forks > 0 && (
                          <span className="inline-flex items-center gap-0.5">
                            <GitFork className="h-3 w-3" />
                            {repo.forks}
                          </span>
                        )}
                        {repo.appInstalled && (
                          <span className="inline-flex items-center gap-0.5 font-bold text-blue-400">
                            <ShieldCheck className="h-3 w-3" />
                            App
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="gb-divider flex items-center justify-between gap-2 border-t pt-3">
                      <a
                        href={repo.htmlUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="gb-text-muted inline-flex items-center gap-1 text-[11px] font-semibold hover:text-blue-400"
                      >
                        GitHub
                        <ExternalLink className="h-3 w-3" />
                      </a>

                      <Link
                        href={`/repo/${encodeURIComponent(
                          repo.owner
                        )}/${encodeURIComponent(repo.name)}`}
                        className="inline-flex items-center gap-1 rounded-xl bg-blue-600/15 px-3 py-1.5 text-[11px] font-extrabold text-blue-400 transition hover:bg-blue-600 hover:text-white"
                      >
                        Open Files
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </main>
  );
}
