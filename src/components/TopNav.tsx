"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowRight,
  ChevronDown,
  ExternalLink,
  FolderGit2,
  Github,
  LogIn,
  LogOut,
  Moon,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Sun,
  X,
  Zap,
} from "lucide-react";
import { AppLauncher } from "@/components/AppLauncher";
import { useGitBoxAuth } from "@/components/AuthProvider";
import { useThemeMode } from "@/components/ThemeProvider";
import { parseGitHubInput, parseGitHubOwnerInput } from "@/lib/github-api";

export function TopNav() {
  const pathname = usePathname();
  const router = useRouter();
  const { auth, loading, logout } = useGitBoxAuth();
  const { mode, toggleMode } = useThemeMode();

  const [menuOpen, setMenuOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpInput, setJumpInput] = useState("");
  const [jumpError, setJumpError] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setJumpOpen(false);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setJumpOpen((v) => !v);
      }
    }
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  function handleQuickJump(e: React.FormEvent) {
    e.preventDefault();
    setJumpError(null);
    const parsed = parseGitHubInput(jumpInput);
    if (parsed) {
      const qs = new URLSearchParams();
      if (parsed.branch) qs.set("branch", parsed.branch);
      if (parsed.subPath) qs.set("path", parsed.subPath);
      const q = qs.toString() ? `?${qs.toString()}` : "";
      setJumpOpen(false);
      setJumpInput("");
      router.push(
        `/repo/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(
          parsed.repo
        )}${q}`
      );
      return;
    }

    const ownerOnly = parseGitHubOwnerInput(jumpInput);
    if (ownerOnly) {
      setJumpOpen(false);
      setJumpInput("");
      router.push(`/repos/${encodeURIComponent(ownerOnly)}`);
      return;
    }

    setJumpError("Enter a GitHub org/username (e.g. sse-web), owner/repo, or GitHub URL.");
  }

  const currentPath =
    typeof window !== "undefined"
      ? `${window.location.pathname}${window.location.search}`
      : pathname || "/";

  const displayName =
    auth?.sseUser?.name ||
    (auth?.githubUser ? `@${auth.githubUser.login}` : "SSE User");
  const avatarUrl =
    auth?.sseUser?.image || auth?.githubUser?.avatarUrl || null;

  return (
    <>
      <header className="gb-nav sticky top-0 z-40">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          {/* Brand */}
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-md shadow-blue-600/25">
              <FolderGit2 className="h-4 w-4" />
            </div>
            <div className="min-w-0 leading-tight">
              <span className="gb-text-primary block truncate text-sm font-black tracking-tight">
                SSE GITBOX
              </span>
              <span className="gb-text-muted hidden text-[10px] sm:block">
                GitHub File Manager
              </span>
            </div>
          </Link>

          {/* Right Controls (Clean Wispbyte-inspired compact icons) */}
          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/actions"
              title="Predefined GitHub Actions Dashboard"
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-bold transition ${
                pathname?.startsWith("/actions")
                  ? "border-blue-500/50 bg-blue-500/15 text-blue-400"
                  : "gb-inset gb-text-secondary hover:border-blue-500/60 hover:text-blue-400"
              }`}
            >
              <Zap className="h-3.5 w-3.5 text-blue-400" />
              <span className="hidden sm:inline">Actions</span>
            </Link>

            <button
              type="button"
              onClick={() => {
                setJumpError(null);
                setJumpOpen(true);
              }}
              title="Open repository (Ctrl+K)"
              className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-blue-600 px-2.5 text-xs font-bold text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-500"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Open Repo</span>
            </button>

            <AppLauncher />

            <button
              type="button"
              onClick={toggleMode}
              aria-label="Toggle theme"
              className="gb-inset gb-text-secondary flex h-8 w-8 items-center justify-center rounded-xl transition hover:border-blue-500/60"
            >
              {mode === "dark" ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-blue-600" />
              )}
            </button>

            {loading ? (
              <div className="gb-inset h-8 w-16 animate-pulse rounded-xl" />
            ) : auth?.loggedIn ? (
              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  className="gb-inset gb-text-primary flex h-8 items-center gap-1.5 rounded-xl pl-1 pr-2 text-xs font-bold transition hover:border-blue-500/60"
                >
                  {avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={avatarUrl}
                      alt={displayName}
                      className="h-6 w-6 rounded-lg object-cover"
                    />
                  ) : (
                    <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-blue-600/20 text-[10px] font-black text-blue-400">
                      {displayName.slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="hidden max-w-[100px] truncate sm:inline">
                    {displayName}
                  </span>
                  <ChevronDown
                    className={`gb-text-muted h-3.5 w-3.5 transition-transform ${
                      menuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {menuOpen && (
                  <div className="gb-card absolute right-0 top-10 z-50 w-64 rounded-2xl p-2 shadow-2xl">
                    <div className="gb-divider border-b px-3 py-2.5">
                      <div className="gb-text-primary truncate text-xs font-extrabold">
                        {displayName}
                      </div>
                      {auth.sseUser?.email && (
                        <div className="gb-text-muted truncate text-[10px]">
                          {auth.sseUser.email}
                        </div>
                      )}
                      <div className="mt-1.5 flex items-center gap-1.5 text-[10px] font-semibold">
                        <Github className="h-3 w-3 text-blue-400" />
                        {auth.githubUser ? (
                          <span className="text-emerald-400">
                            GitHub App: @{auth.githubUser.login}
                          </span>
                        ) : (
                          <span className="text-amber-400">
                            GitHub App not connected
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-1.5 space-y-1">
                      <Link
                        href="/"
                        onClick={() => setMenuOpen(false)}
                        className="gb-row gb-text-secondary flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold"
                      >
                        <FolderGit2 className="h-3.5 w-3.5 text-blue-400" />
                        Repositories Home
                      </Link>

                      <Link
                        href="/actions"
                        onClick={() => setMenuOpen(false)}
                        className="gb-row gb-text-secondary flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold"
                      >
                        <Zap className="h-3.5 w-3.5 text-emerald-400" />
                        Actions Dashboard
                      </Link>

                      <Link
                        href="/actions/new"
                        onClick={() => setMenuOpen(false)}
                        className="gb-row gb-text-secondary flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold"
                      >
                        <Plus className="h-3.5 w-3.5 text-blue-400" />
                        New / Recommend Action
                      </Link>

                      {!auth.githubUser ? (
                        <a
                          href={`/api/auth/github/login?next=${encodeURIComponent(
                            currentPath
                          )}`}
                          onClick={() => setMenuOpen(false)}
                          className="gb-row flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold text-blue-400"
                        >
                          <Github className="h-3.5 w-3.5" />
                          Connect GitHub App
                        </a>
                      ) : auth.githubAppInstallUrl ? (
                        <a
                          href={auth.githubAppInstallUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => setMenuOpen(false)}
                          className="gb-row gb-text-secondary flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold"
                        >
                          <span className="flex items-center gap-2">
                            <Settings2 className="h-3.5 w-3.5 text-emerald-400" />
                            Manage App Repos
                          </span>
                          <ExternalLink className="gb-text-muted h-3 w-3" />
                        </a>
                      ) : null}

                      <a
                        href={`${auth.accountsUrl}/account`}
                        target="_blank"
                        rel="noreferrer"
                        onClick={() => setMenuOpen(false)}
                        className="gb-row gb-text-secondary flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold"
                      >
                        <span className="flex items-center gap-2">
                          <ShieldCheck className="h-3.5 w-3.5 text-blue-400" />
                          SSE Accounts
                        </span>
                        <ExternalLink className="gb-text-muted h-3 w-3" />
                      </a>

                      {auth.githubUser && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            void logout("github");
                          }}
                          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-amber-400 hover:bg-amber-500/10"
                        >
                          <Github className="h-3.5 w-3.5" />
                          Disconnect GitHub App
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          void logout("all");
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-rose-400 hover:bg-rose-500/10"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Sign Out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <Link
                href={`/sign-in?next=${encodeURIComponent(currentPath)}`}
                className="gb-inset gb-text-primary inline-flex h-8 items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition hover:border-blue-500"
              >
                <LogIn className="h-3.5 w-3.5 text-blue-400" />
                Sign In
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* Quick Open Repository Modal (triggered by blue `+` button or Ctrl+K) */}
      {jumpOpen && (
        <div
          className="fixed inset-0 z-[95] flex items-start justify-center bg-black/75 p-4 pt-20 backdrop-blur-sm"
          onClick={() => setJumpOpen(false)}
        >
          <div
            className="gb-card w-full max-w-lg space-y-3 rounded-2xl p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="gb-text-primary flex items-center gap-2 text-xs font-extrabold">
                <FolderGit2 className="h-4 w-4 text-blue-400" />
                Jump to GitHub Repository
              </span>
              <button
                type="button"
                onClick={() => setJumpOpen(false)}
                className="gb-text-muted rounded-lg p-1 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleQuickJump} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="gb-text-muted pointer-events-none absolute left-3 top-2.5 h-4 w-4" />
                <input
                  autoFocus
                  value={jumpInput}
                  onChange={(e) => setJumpInput(e.target.value)}
                  placeholder="owner/repo or https://github.com/owner/repo"
                  className="gb-input w-full rounded-xl py-2 pl-9 pr-3 font-mono text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={!jumpInput.trim()}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                Open
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </form>
            {jumpError && (
              <div className="text-xs text-rose-400">{jumpError}</div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
