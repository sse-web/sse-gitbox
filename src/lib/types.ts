export interface SseUserSummary {
  sub: string;
  name: string;
  username: string | null;
  email: string;
  image: string | null;
  discordId: string | null;
  sseRole: string;
  sseRoles?: string[];
  ssePermissions?: string[];
  isAdmin?: boolean;
}

export interface CommitCoAuthor {
  name: string;
  email: string;
}

export type LimitedAiFeature = "release" | "changelog";

export interface AiQuotaStatus {
  feature: LimitedAiFeature;
  unlimited: boolean;
  limit: number;
  used: number;
  remaining: number;
  resetAt: string;
}

export interface GitHubUserSummary {
  id: number;
  login: string;
  name: string;
  avatarUrl: string | null;
  htmlUrl: string;
}

export interface GitHubInstallationSummary {
  id: number;
  accountLogin: string;
  accountType: "User" | "Organization";
  accountAvatar: string | null;
  repositorySelection: "all" | "selected";
  manageUrl: string;
}

export interface GitHubRepoSummary {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  ownerAvatar: string | null;
  private: boolean;
  defaultBranch: string;
  description: string | null;
  htmlUrl: string;
  updatedAt: string;
  pushedAt: string | null;
  installationId: number;
  canPush: boolean;
  appInstalled: boolean;
}

export interface GitTreeItem {
  path: string;
  type: "blob" | "tree";
  sha: string;
  size: number;
  mode: string;
}

export interface RepoTreeResponse {
  owner: string;
  repo: string;
  branch: string;
  defaultBranch: string;
  description: string | null;
  private: boolean;
  canPush: boolean;
  appInstalled: boolean;
  installationManageUrl: string | null;
  truncated: boolean;
  commitSha: string | null;
  emptyRepo: boolean;
  branches: string[];
  items: GitTreeItem[];
}

export type UploadDiffStatus = "new" | "modified" | "unchanged";

export interface StagedUploadFile {
  id: string;
  relativePath: string;
  size: number;
  file: File | Blob;
  included: boolean;
  gitSha?: string;
  lfGitSha?: string;
  diffStatus?: UploadDiffStatus;
  existingSha?: string;
}

export interface AuthStateResponse {
  loggedIn: boolean;
  isAdmin: boolean;
  autoSsoEligible: boolean;
  sseUser: SseUserSummary | null;
  githubUser: GitHubUserSummary | null;
  sseOAuthConfigured: boolean;
  githubAppConfigured: boolean;
  githubAppSlug: string;
  githubAppInstallUrl: string | null;
  accountsUrl: string;
  appUrl: string;
}

export interface LauncherAppItem {
  id: string;
  name: string;
  href: string;
  domain: string;
  description: string;
  badge: string | null;
  icon: string | null;
  iconKind: "svg" | "url" | "text";
  accent: string;
}

export interface LauncherAppsResponse {
  apps: LauncherAppItem[];
  totalCount: number;
  accountsUrl: string;
  directoryUrl: string;
  source: "sse-accounts" | "fallback";
}

export interface OwnerProfileSummary {
  login: string;
  name: string;
  type: "User" | "Organization";
  avatarUrl: string | null;
  bio: string | null;
  blog: string | null;
  location: string | null;
  htmlUrl: string;
  publicRepos: number;
  followers: number;
}

export interface OwnerRepoSummary {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  ownerAvatar: string | null;
  private: boolean;
  archived: boolean;
  fork: boolean;
  defaultBranch: string;
  description: string | null;
  language: string | null;
  stars: number;
  forks: number;
  htmlUrl: string;
  updatedAt: string;
  pushedAt: string | null;
  appInstalled: boolean;
  canPush: boolean;
}

export interface OwnerReposResponse {
  owner: OwnerProfileSummary;
  repos: OwnerRepoSummary[];
  totalCount: number;
  privateCount: number;
  appInstalledCount: number;
  viewerLoggedIn: boolean;
  installUrl: string | null;
}

export interface RepoCommitSummary {
  sha: string;
  shortSha: string;
  title: string;
  description: string;
  authorName: string;
  authorLogin: string | null;
  authorAvatar: string | null;
  date: string;
  htmlUrl: string;
  verified: boolean;
  parentCount: number;
}

export interface RepoCommitFileDiff {
  filename: string;
  previousFilename: string | null;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch: string | null;
  blobUrl: string | null;
}

export interface RepoCommitDetail {
  sha: string;
  shortSha: string;
  title: string;
  description: string;
  authorName: string;
  authorLogin: string | null;
  authorAvatar: string | null;
  date: string;
  htmlUrl: string;
  verified: boolean;
  stats: {
    total: number;
    additions: number;
    deletions: number;
  };
  files: RepoCommitFileDiff[];
}

export interface GitHubReleaseSummary {
  id: number;
  tagName: string;
  name: string;
  body: string;
  draft: boolean;
  prerelease: boolean;
  createdAt: string;
  publishedAt: string | null;
  htmlUrl: string;
  authorLogin: string | null;
  authorAvatar: string | null;
}

export interface ReleaseChangeCommit {
  sha: string;
  shortSha: string;
  title: string;
  body: string;
  authorName: string;
  date: string;
}

export interface ReleaseContextResponse {
  owner: string;
  repo: string;
  branch: string;
  releases: GitHubReleaseSummary[];
  tags: string[];
  latestTag: string | null;
  packageVersion: string | null;
  hasPackageJson: boolean;
  hasChangelog: boolean;
  existingChangelog: string;
  compareUrl: string | null;
  commitsSinceLast: ReleaseChangeCommit[];
  changedFiles: Array<{
    filename: string;
    status: string;
    additions: number;
    deletions: number;
  }>;
  totalAdditions: number;
  totalDeletions: number;
  suggestedTags: {
    current: string;
    currentReleased: boolean;
    defaultTag: string;
    patch: string;
    minor: string;
    major: string;
  };
  quotas: {
    release: AiQuotaStatus;
    changelog: AiQuotaStatus;
  };
  isAdmin: boolean;
}

export type ActionCategory =
  | "mobile"
  | "release"
  | "deploy"
  | "ci"
  | "automation"
  | "security"
  | "other";

export type ActionStatus = "approved" | "recommended";

export interface WorkflowActionTemplate {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: ActionCategory;
  filename: string;
  yaml: string;
  languages: string[];
  detectPackages: string[];
  detectFiles: string[];
  universal: boolean;
  requiredSecrets: string[];
  accent: string;
  status: ActionStatus;
  builtin: boolean;
  upvotes: number;
  viewerUpvoted?: boolean;
  installCount: number;
  createdBy: {
    sub: string;
    name: string;
    username: string | null;
    isAdmin: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

export interface DetectedRepoActionRecommendation {
  action: WorkflowActionTemplate;
  recommended: boolean;
  score: number;
  reasons: string[];
  installed: boolean;
}

export interface RepoActionsDetectResponse {
  owner: string;
  repo: string;
  branch: string;
  detectedLanguages: string[];
  detectedPackages: string[];
  installedWorkflows: string[];
  recommendations: DetectedRepoActionRecommendation[];
}
