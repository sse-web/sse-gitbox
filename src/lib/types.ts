export interface SseUserSummary {
  sub: string;
  name: string;
  username: string | null;
  email: string;
  image: string | null;
  discordId: string | null;
  sseRole: string;
}

export interface GitHubUserSummary {
  id: number;
  login: string;
  name: string;
  avatarUrl: string | null;
  htmlUrl: string;
  authMethod: "oauth" | "pat";
}

export type AccessPolicyMode = "none" | "selected" | "all";

export interface RepoAccessPolicy {
  mode: AccessPolicyMode;
  /** GitHub org or personal logins where ALL repos are allowed (lowercased) */
  allowedOrgs: string[];
  /** Specific "owner/repo" slugs allowed (lowercased) */
  allowedRepos: string[];
  updatedAt: string | null;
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
  canPush: boolean;
  writeAllowed: boolean;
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
  private: boolean;
  canPush: boolean;
  writeAllowed: boolean;
  truncated: boolean;
  commitSha: string | null;
  emptyRepo: boolean;
  branches: string[];
  items: GitTreeItem[];
}

export interface StagedUploadFile {
  id: string;
  relativePath: string;
  size: number;
  file: File | Blob;
  included: boolean;
}

export interface AuthStateResponse {
  loggedIn: boolean;
  sseUser: SseUserSummary | null;
  githubUser: GitHubUserSummary | null;
  sseOAuthConfigured: boolean;
  githubOAuthConfigured: boolean;
  accessPolicy: RepoAccessPolicy;
  accountsUrl: string;
  appUrl: string;
}
