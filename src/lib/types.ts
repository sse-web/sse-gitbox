export interface GitHubUserSummary {
  id: number;
  login: string;
  name: string;
  avatarUrl: string | null;
  htmlUrl: string;
  authMethod: "oauth" | "pat";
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
  truncated: boolean;
  commitSha: string | null;
  emptyRepo: boolean;
  branches: string[];
  items: GitTreeItem[];
}

export interface StagedUploadFile {
  id: string;
  /** Relative path inside the target folder (e.g. "src/app/page.tsx") */
  relativePath: string;
  size: number;
  file: File | Blob;
  included: boolean;
}
