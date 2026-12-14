"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ExternalLink,
  Folder,
  FolderGit2,
  FolderUp,
  GitCommitHorizontal,
  GitPullRequest,
  Github,
  Globe,
  Lock,
  RefreshCw,
  Rocket,
  Settings2,
  ShieldCheck,
  Trash2,
  Zap,
} from "lucide-react";
import { useGitBoxAuth } from "@/components/AuthProvider";
import { BranchDropdown } from "@/components/BranchDropdown";
import { CommitHistoryPanel } from "@/components/CommitHistoryPanel";
import { DeleteWizard } from "@/components/DeleteWizard";
import { PullRequestPanel } from "@/components/PullRequestPanel";
import { ReleasePanel } from "@/components/ReleasePanel";
import { RepoActionsPanel } from "@/components/RepoActionsPanel";
import { RepoFileManager } from "@/components/RepoFileManager";
import { UploadWizard } from "@/components/UploadWizard";
import type { RepoTreeResponse } from "@/lib/types";

type RepoTab =
  | "files"
  | "commits"
  | "actions"
  | "releases"
  | "prs"
  | "upload"
  | "delete";

const VALID_REPO_TABS: readonly RepoTab[] = [
  "files",
  "commits",
  "actions",
  "releases",
  "prs",
  "upload",
  "delete",
];

function parseRepoTab(raw: string | null): RepoTab {
  const clean = (raw || "").trim().toLowerCase();
  return (VALID_REPO_TABS as readonly string[]).includes(clean)
    ? (clean as RepoTab)
    : "files";
}

function RepoWorkspaceInner() {
  const params = useParams<{ owner: string; repo: string }>();
  const router = useRouter();
  const sp = useSearchParams();
  const { auth } = useGitBoxAuth();

  const owner = decodeURIComponent(params.owner || "");
  const repo = decodeURIComponent(params.repo || "");
  const initialBranch = sp.get("branch") || "";
  const initialPath = sp.get("path") || "";
  const urlTab = parseRepoTab(sp.get("tab"));

  const [repoData, setRepoData] = useState<RepoTreeResponse | null>(null);
  const [currentDir, setCurrentDir] = useState(initialPath);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(sp.get("error"));

  const [activeTab, setActiveTab] = useState<RepoTab>(urlTab);
  const [pendingDeletePaths, setPendingDeletePaths] = useState<string[]>([]);
  const [commitHistoryPath, setCommitHistoryPath] = useState<string>("");
  const [prInitialHead, setPrInitialHead] = useState<string>("");
  const loadedTreeKeyRef = useRef<string>("");

  const loadTree = useCallback(
    async (targetBranch?: string, targetPath?: string) => {
      const requestKey = `${owner}/${repo}@${targetBranch || ""}`;
      loadedTreeKeyRef.current = requestKey;
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ owner, repo });
        if (targetBranch) qs.set("branch", targetBranch);
        const res = await fetch(`/api/github/tree?${qs.toString()}`, {
          cache: "no-store",
          credentials: "include",
        });
        const j = await res.json();
        if (!res.ok) {
          setError(j.error || "Could not load repository.");
          return;
        }
        const data = j as RepoTreeResponse;
        loadedTreeKeyRef.current = `${owner}/${repo}@${
          data.branch === data.defaultBranch ? "" : data.branch
        }`;
        setRepoData(data);
        if (targetPath !== undefined) {
          setCurrentDir(targetPath);
        }

        try {
          const raw = window.localStorage.getItem("sse_gitbox_recent_repos");
          const prev = raw
            ? (JSON.parse(raw) as Array<{
                owner: string;
                repo: string;
                openedAt: number;
              }>)
            : [];
          const filtered = prev.filter(
            (r) =>
              !(
                r.owner.toLowerCase() === owner.toLowerCase() &&
                r.repo.toLowerCase() === repo.toLowerCase()
              )
          );
          filtered.unshift({ owner, repo, openedAt: Date.now() });
          window.localStorage.setItem(
            "sse_gitbox_recent_repos",
            JSON.stringify(filtered.slice(0, 6))
          );
        } catch {
          /* ignore */
        }
      } catch {
        setError("Network error while loading repository.");
      } finally {
        setLoading(false);
      }
    },
    [owner, repo]
  );

  // Fetch GitHub tree ONLY when owner, repo, or branch actually changes (never on ?path= folder navigation!)
  useEffect(() => {
    const targetKey = `${owner}/${repo}@${initialBranch}`;
    if (loadedTreeKeyRef.current === targetKey) {
      return;
    }
    void loadTree(initialBranch || undefined, initialPath);
  }, [owner, repo, initialBranch, initialPath, loadTree]);

  // Keep currentDir & activeTab synced with URL query params for reload / Back / Forward
  useEffect(() => {
    setCurrentDir(initialPath);
  }, [initialPath]);

  useEffect(() => {
    setActiveTab(urlTab);
  }, [urlTab]);

  const syncUrl = useCallback(
    (branch: string, dir: string, tab: RepoTab = activeTab) => {
      const qs = new URLSearchParams();
      if (branch && repoData && branch !== repoData.defaultBranch) {
        qs.set("branch", branch);
      }
      if (dir) qs.set("path", dir);
      if (tab && tab !== "files") qs.set("tab", tab);
      const query = qs.toString() ? `?${qs.toString()}` : "";
      router.replace(
        `/repo/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${query}`,
        { scroll: false }
      );
    },
    [activeTab, owner, repo, repoData, router]
  );

  const selectTab = useCallback(
    (nextTab: RepoTab) => {
      setActiveTab(nextTab);
      syncUrl(repoData?.branch || initialBranch, currentDir, nextTab);
    },
    [currentDir, initialBranch, repoData?.branch, syncUrl]
  );

  useEffect(() => {
    if (
      auth &&
      !auth.loggedIn &&
      activeTab !== "files" &&
      activeTab !== "commits" &&
      activeTab !== "actions" &&
      activeTab !== "releases"
    ) {
      selectTab("files");
    }
  }, [auth, activeTab, selectTab]);

  const isLoggedIn = Boolean(auth?.loggedIn);
  const canWrite = Boolean(
    isLoggedIn && auth?.githubUser && repoData?.canPush && repoData?.appInstalled
  );
  const currentRepoQuery = (() => {
    const qs = new URLSearchParams();
    if (repoData && repoData.branch !== repoData.defaultBranch) {
      qs.set("branch", repoData.branch);
    }
    if (currentDir) qs.set("path", currentDir);
    if (activeTab !== "files") qs.set("tab", activeTab);
    return qs.toString() ? `?${qs.toString()}` : "";
  })();
  const currentRepoUrl = `/repo/${encodeURIComponent(owner)}/${encodeURIComponent(
    repo
  )}${currentRepoQuery}`;
  const installActionUrl =
    repoData?.installationManageUrl || auth?.githubAppInstallUrl || null;

  return (
    <div className="min-h-[calc(100vh-3.5rem)]">
      {/* Sub-header Bar (inspired by 54086.jpg clean underline + pill navigation) */}
      <div className="gb-divider border-b bg-[var(--gb-bg-subtle)]">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          {/* Row 1: Repo identity + Portal Branch Dropdown */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Link
                href="/"
                title="Repositories Home"
                className="gb-inset gb-text-secondary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl transition hover:border-blue-500/60 hover:text-blue-400"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>

              <div className="flex min-w-0 items-center gap-1.5 font-mono text-sm font-bold sm:text-[15px]">
                <FolderGit2 className="h-4 w-4 shrink-0 text-blue-400" />
                <Link
                  href={`/repos/${encodeURIComponent(owner)}`}
                  title={`Browse all repositories for @${owner}`}
                  className="gb-text-muted truncate transition hover:text-blue-400 hover:underline"
                >
                  {owner}
                </Link>
                <span className="gb-text-muted">/</span>
                <span className="gb-text-primary truncate">{repo}</span>
              </div>

              {repoData && (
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
              )}

              {canWrite && (
                <span className="hidden items-center gap-1 rounded-full bg-blue-500/15 px-2.5 py-0.5 text-[10px] font-bold text-blue-400 sm:inline-flex">
                  <ShieldCheck className="h-3 w-3" />
                  GitHub App
                </span>
              )}
            </div>

            {repoData && (
              <div className="flex flex-wrap items-center gap-2">
                <BranchDropdown
                  branches={repoData.branches}
                  activeBranch={repoData.branch}
                  defaultBranch={repoData.defaultBranch}
                  onSelect={(nextBranch) => {
                    syncUrl(nextBranch, "");
                    void loadTree(nextBranch, "");
                  }}
                />

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void loadTree(repoData.branch, currentDir)}
                  title="Refresh branch tree"
                  className="gb-inset gb-text-secondary inline-flex h-8 w-8 items-center justify-center rounded-xl transition hover:border-blue-500/60 hover:text-blue-400"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                  />
                </button>

                <a
                  href={`https://github.com/${owner}/${repo}/tree/${encodeURIComponent(
                    repoData.branch
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  title="Open on GitHub"
                  className="gb-inset gb-text-secondary inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-xs font-semibold transition hover:border-blue-500/60 hover:text-blue-400"
                >
                  <span className="hidden sm:inline">GitHub</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            )}
          </div>

          {/* Row 2: Clean Sub-Nav Pills (Files + Commits for all; Upload + Delete when logged in) */}
          {repoData && (
            <div className="flex items-center gap-2 overflow-x-auto pb-3 pt-0.5 no-scrollbar">
              <button
                type="button"
                onClick={() => selectTab("files")}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  activeTab === "files"
                    ? "bg-blue-500/15 text-blue-400 ring-1 ring-inset ring-blue-500/35"
                    : "gb-text-muted hover:text-[var(--gb-text-primary)]"
                }`}
              >
                <Folder className="h-3.5 w-3.5" />
                Files
              </button>

              <button
                type="button"
                onClick={() => {
                  setCommitHistoryPath(currentDir);
                  selectTab("commits");
                }}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  activeTab === "commits"
                    ? "bg-blue-500/15 text-blue-400 ring-1 ring-inset ring-blue-500/35"
                    : "gb-text-muted hover:text-[var(--gb-text-primary)]"
                }`}
              >
                <GitCommitHorizontal className="h-3.5 w-3.5" />
                Commits
              </button>

              <button
                type="button"
                onClick={() => selectTab("actions")}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  activeTab === "actions"
                    ? "bg-blue-500/15 text-blue-400 ring-1 ring-inset ring-blue-500/35"
                    : "gb-text-muted hover:text-[var(--gb-text-primary)]"
                }`}
              >
                <Zap className="h-3.5 w-3.5" />
                Actions
              </button>

              <button
                type="button"
                onClick={() => selectTab("releases")}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                  activeTab === "releases"
                    ? "bg-blue-500/15 text-blue-400 ring-1 ring-inset ring-blue-500/35"
                    : "gb-text-muted hover:text-[var(--gb-text-primary)]"
                }`}
              >
                <Rocket className="h-3.5 w-3.5" />
                Releases
              </button>

              {isLoggedIn && (
                <>
                  <button
                    type="button"
                    onClick={() => selectTab("prs")}
                    className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                      activeTab === "prs"
                        ? "bg-blue-500/15 text-blue-400 ring-1 ring-inset ring-blue-500/35"
                        : "gb-text-muted hover:text-[var(--gb-text-primary)]"
                    }`}
                  >
                    <GitPullRequest className="h-3.5 w-3.5" />
                    Pull Requests
                  </button>

                  <button
                    type="button"
                    onClick={() => selectTab("upload")}
                    className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                      activeTab === "upload"
                        ? "bg-blue-500/15 text-blue-400 ring-1 ring-inset ring-blue-500/35"
                        : "gb-text-muted hover:text-[var(--gb-text-primary)]"
                    }`}
                  >
                    <FolderUp className="h-3.5 w-3.5" />
                    Upload Steps
                  </button>

                  <button
                    type="button"
                    onClick={() => selectTab("delete")}
                    className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                      activeTab === "delete"
                        ? "bg-rose-500/15 text-rose-400 ring-1 ring-inset ring-rose-500/35"
                        : "gb-text-muted hover:text-[var(--gb-text-primary)]"
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Steps
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <main className="mx-auto w-full max-w-7xl px-4 pb-16 pt-5 sm:px-6 lg:px-8">
        {loading && !repoData ? (
          <div className="space-y-3">
            <div className="gb-card h-11 animate-pulse rounded-xl" />
            <div className="gb-card h-96 animate-pulse rounded-2xl" />
          </div>
        ) : error && !repoData ? (
          <div className="gb-card mx-auto mt-6 max-w-lg space-y-4 rounded-2xl p-8 text-center">
            <AlertTriangle className="mx-auto h-10 w-10 text-amber-400" />
            <h2 className="gb-text-primary text-base font-extrabold">
              Unable to Open Repository
            </h2>
            <p className="gb-text-muted text-xs leading-relaxed">{error}</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Link
                href="/"
                className="gb-inset gb-text-primary rounded-xl px-4 py-2 text-xs font-bold"
              >
                Back to Home
              </Link>
              {!isLoggedIn && (
                <Link
                  href={`/sign-in?next=${encodeURIComponent(currentRepoUrl)}`}
                  className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-extrabold text-white"
                >
                  Sign In for Private Repos
                </Link>
              )}
            </div>
          </div>
        ) : repoData ? (
          <>
            {activeTab === "files" && (
              <RepoFileManager
                key={`${repoData.owner}/${repoData.repo}@${repoData.branch}@${repoData.commitSha || "empty"}`}
                repoData={repoData}
                currentDir={currentDir}
                canWrite={canWrite}
                onChangeDir={(nextDir) => {
                  setCurrentDir(nextDir);
                  syncUrl(repoData.branch, nextDir);
                }}
                onOpenUpload={canWrite ? () => selectTab("upload") : undefined}
                onDeletePathsRequest={
                  canWrite
                    ? (paths) => {
                        setPendingDeletePaths(paths);
                        selectTab("delete");
                      }
                    : undefined
                }
                onRepoMutated={() => void loadTree(repoData.branch, currentDir)}
                onViewFileHistory={(filePath) => {
                  setCommitHistoryPath(filePath);
                  selectTab("commits");
                }}
              />
            )}

            {activeTab === "commits" && (
              <CommitHistoryPanel
                key={`commits-${repoData.owner}/${repoData.repo}@${repoData.branch}@${commitHistoryPath}`}
                owner={repoData.owner}
                repo={repoData.repo}
                branch={repoData.branch}
                initialPathFilter={commitHistoryPath}
              />
            )}

            {activeTab === "actions" && (
              <RepoActionsPanel
                key={`act-${repoData.owner}/${repoData.repo}@${repoData.branch}`}
                repoData={repoData}
                canWrite={canWrite}
                onInstalled={() => void loadTree(repoData.branch, currentDir)}
              />
            )}

            {activeTab === "releases" && (
              <ReleasePanel
                key={`rel-${repoData.owner}/${repoData.repo}@${repoData.branch}`}
                owner={repoData.owner}
                repo={repoData.repo}
                branch={repoData.branch}
                canWrite={canWrite}
                onPublished={() => void loadTree(repoData.branch, currentDir)}
              />
            )}

            {isLoggedIn && activeTab === "prs" && (
              <PullRequestPanel
                key={`pr-${repoData.owner}/${repoData.repo}@${prInitialHead}`}
                repoData={repoData}
                canWrite={canWrite}
                initialHeadBranch={prInitialHead || undefined}
              />
            )}

            {isLoggedIn && (activeTab === "upload" || activeTab === "delete") && (
              !auth?.githubUser ? (
                <div className="gb-card mx-auto mt-4 max-w-lg space-y-4 rounded-2xl p-8 text-center">
                  <Github className="mx-auto h-10 w-10 text-blue-400" />
                  <h2 className="gb-text-primary text-base font-extrabold">
                    Connect the SSE GitBox GitHub App
                  </h2>
                  <p className="gb-text-muted text-xs leading-relaxed">
                    Authorize the GitHub App to upload folders or delete files
                    in{" "}
                    <code>
                      {owner}/{repo}
                    </code>
                    .
                  </p>
                  <a
                    href={`/api/auth/github/login?next=${encodeURIComponent(
                      currentRepoUrl
                    )}`}
                    className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-blue-500"
                  >
                    <Github className="h-4 w-4" />
                    Connect GitHub App
                  </a>
                </div>
              ) : !repoData.appInstalled ? (
                <div className="gb-card mx-auto mt-4 max-w-lg space-y-4 rounded-2xl border-amber-500/35 p-8 text-center">
                  <Settings2 className="mx-auto h-10 w-10 text-amber-400" />
                  <h2 className="gb-text-primary text-base font-extrabold">
                    Install GitHub App on {owner}/{repo}
                  </h2>
                  <p className="gb-text-muted text-xs leading-relaxed">
                    The SSE GitBox GitHub App does not have access to{" "}
                    <code>
                      {owner}/{repo}
                    </code>{" "}
                    yet. Grant repository access on GitHub, then click{" "}
                    <strong>Refresh Status</strong>.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    {installActionUrl && (
                      <a
                        href={installActionUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-extrabold text-white hover:bg-blue-500"
                      >
                        Grant Access on GitHub
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => void loadTree(repoData.branch, currentDir)}
                      className="gb-inset gb-text-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold hover:border-blue-500"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Refresh Status
                    </button>
                  </div>
                </div>
              ) : !repoData.canPush ? (
                <div className="gb-card mx-auto mt-4 max-w-lg space-y-3 rounded-2xl p-8 text-center">
                  <AlertTriangle className="mx-auto h-9 w-9 text-amber-400" />
                  <h2 className="gb-text-primary text-base font-extrabold">
                    Read-Only Access
                  </h2>
                  <p className="gb-text-muted text-xs">
                    Your GitHub account (<code>@{auth.githubUser.login}</code>)
                    does not have write permission on{" "}
                    <code>
                      {owner}/{repo}
                    </code>
                    .
                  </p>
                </div>
              ) : activeTab === "upload" ? (
                <UploadWizard
                  key={`up-${repoData.owner}/${repoData.repo}`}
                  repoData={repoData}
                  initialTargetDir={currentDir}
                  onCommitSuccess={(nextBranch) => {
                    const b = nextBranch || repoData.branch;
                    syncUrl(b, "");
                    void loadTree(b, "");
                  }}
                  onOpenPullRequestTab={(headBranch) => {
                    setPrInitialHead(headBranch);
                    selectTab("prs");
                  }}
                />
              ) : (
                <DeleteWizard
                  key={`del-${repoData.owner}/${repoData.repo}`}
                  repoData={repoData}
                  initialSelectedPaths={pendingDeletePaths}
                  onDeleteComplete={(nextBranch) => {
                    setPendingDeletePaths([]);
                    const b = nextBranch || repoData.branch;
                    syncUrl(b, "");
                    void loadTree(b, "");
                  }}
                  onGoToUpload={() => selectTab("upload")}
                />
              )
            )}
          </>
        ) : null}
      </main>
    </div>
  );
}

export default function RepoPage() {
  return (
    <Suspense
      fallback={
        <div className="gb-text-muted py-24 text-center text-sm">
          Loading file manager...
        </div>
      }
    >
      <RepoWorkspaceInner />
    </Suspense>
  );
}
