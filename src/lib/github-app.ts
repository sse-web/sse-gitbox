import crypto from "crypto";
import { ghFetch } from "./github-api";
import type { GitHubInstallationSummary, GitHubRepoSummary } from "./types";

export function getGitHubAppSlug(): string {
  return (process.env.GITHUB_APP_SLUG || "").trim();
}

export function getGitHubAppClientId(): string {
  return (
    process.env.GITHUB_APP_CLIENT_ID ||
    process.env.GITHUB_CLIENT_ID ||
    ""
  ).trim();
}

export function getGitHubAppClientSecret(): string {
  return (
    process.env.GITHUB_APP_CLIENT_SECRET ||
    process.env.GITHUB_CLIENT_SECRET ||
    ""
  ).trim();
}

export function getGitHubAppId(): string {
  return (process.env.GITHUB_APP_ID || "").trim();
}

function normalizePrivateKeyPem(): string | null {
  const raw = (process.env.GITHUB_APP_PRIVATE_KEY || "").trim();
  if (!raw) return null;

  // Support standard escaped newlines (from Vercel env) or raw multi-line PEM
  const withNewlines = raw.replace(/\\n/g, "\n");
  if (withNewlines.includes("BEGIN") && withNewlines.includes("PRIVATE KEY")) {
    return withNewlines;
  }

  // Support base64-encoded PEM
  try {
    const decoded = Buffer.from(raw, "base64").toString("utf8");
    if (decoded.includes("BEGIN") && decoded.includes("PRIVATE KEY")) {
      return decoded;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function isGitHubAppConfigured(): boolean {
  return Boolean(getGitHubAppClientId() && getGitHubAppClientSecret());
}

export function getGitHubAppInstallUrl(): string | null {
  const slug = getGitHubAppSlug();
  if (!slug) return null;
  return `https://github.com/apps/${encodeURIComponent(slug)}/installations/new`;
}

export function buildInstallationManageUrl(
  installationId: number,
  accountLogin: string,
  accountType: "User" | "Organization"
): string {
  if (accountType === "Organization") {
    return `https://github.com/organizations/${encodeURIComponent(
      accountLogin
    )}/settings/installations/${installationId}`;
  }
  return `https://github.com/settings/installations/${installationId}`;
}

/**
 * Signs a short-lived RS256 GitHub App JWT using Node's native crypto module.
 * Only used when GITHUB_APP_ID and GITHUB_APP_PRIVATE_KEY are provided.
 */
export function createGitHubAppJwt(): string | null {
  const appId = getGitHubAppId();
  const pem = normalizePrivateKeyPem();
  if (!appId || !pem) return null;

  try {
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(
      JSON.stringify({ alg: "RS256", typ: "JWT" })
    ).toString("base64url");
    const payload = Buffer.from(
      JSON.stringify({
        iat: now - 60,
        exp: now + 9 * 60,
        iss: appId,
      })
    ).toString("base64url");
    const signingInput = `${header}.${payload}`;
    const signer = crypto.createSign("RSA-SHA256");
    signer.update(signingInput);
    signer.end();
    const signature = signer.sign(pem).toString("base64url");
    return `${signingInput}.${signature}`;
  } catch {
    return null;
  }
}

/**
 * Lists all GitHub App installations accessible by this authenticated user.
 */
export async function fetchUserAppInstallations(
  userToken: string
): Promise<GitHubInstallationSummary[]> {
  const res = await ghFetch("/user/installations?per_page=100", {
    token: userToken,
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    installations?: Array<{
      id: number;
      account?: {
        login?: string;
        type?: string;
        avatar_url?: string | null;
      };
      repository_selection?: string;
      html_url?: string;
    }>;
  };

  return (data.installations || [])
    .filter((inst) => Boolean(inst?.id && inst?.account?.login))
    .map((inst) => {
      const accountLogin = String(inst.account?.login || "");
      const accountType: "User" | "Organization" =
        inst.account?.type === "Organization" ? "Organization" : "User";
      return {
        id: Number(inst.id),
        accountLogin,
        accountType,
        accountAvatar: inst.account?.avatar_url || null,
        repositorySelection:
          inst.repository_selection === "all" ? "all" : "selected",
        manageUrl:
          inst.html_url ||
          buildInstallationManageUrl(Number(inst.id), accountLogin, accountType),
      };
    });
}

/**
 * Lists all repositories granted to the GitHub App across the user's installations.
 */
export async function fetchUserInstalledRepositories(
  userToken: string
): Promise<{
  installations: GitHubInstallationSummary[];
  repos: GitHubRepoSummary[];
}> {
  const installations = await fetchUserAppInstallations(userToken);
  if (installations.length === 0) {
    return { installations: [], repos: [] };
  }

  const perInstallation = await Promise.all(
    installations.map(async (inst) => {
      const res = await ghFetch(
        `/user/installations/${inst.id}/repositories?per_page=100`,
        { token: userToken }
      );
      if (!res.ok) return [] as GitHubRepoSummary[];
      const json = (await res.json()) as {
        repositories?: Array<{
          id: number;
          name: string;
          full_name: string;
          owner?: { login?: string; avatar_url?: string | null };
          private?: boolean;
          default_branch?: string;
          description?: string | null;
          html_url?: string;
          updated_at?: string;
          pushed_at?: string | null;
          permissions?: { push?: boolean; admin?: boolean };
        }>;
      };
      return (json.repositories || []).map((r) => ({
        id: r.id,
        name: r.name,
        fullName: r.full_name,
        owner: r.owner?.login || inst.accountLogin,
        ownerAvatar: r.owner?.avatar_url || inst.accountAvatar,
        private: Boolean(r.private),
        defaultBranch: r.default_branch || "main",
        description: r.description || null,
        htmlUrl: r.html_url || `https://github.com/${r.full_name}`,
        updatedAt: r.updated_at || new Date().toISOString(),
        pushedAt: r.pushed_at || null,
        installationId: inst.id,
        canPush: Boolean(r.permissions?.push || r.permissions?.admin),
        appInstalled: true,
      }));
    })
  );

  // Deduplicate by repo ID and sort by most recently pushed
  const repoMap = new Map<number, GitHubRepoSummary>();
  for (const list of perInstallation) {
    for (const r of list) {
      repoMap.set(r.id, r);
    }
  }

  const repos = Array.from(repoMap.values()).sort((a, b) => {
    const tA = new Date(a.pushedAt || a.updatedAt).getTime();
    const tB = new Date(b.pushedAt || b.updatedAt).getTime();
    return tB - tA;
  });

  return { installations, repos };
}

/**
 * Checks whether the GitHub App is installed and authorized on `owner/repo`
 * for this user. Uses fast App JWT check when configured, or falls back to
 * scanning the user's installation repositories.
 */
export async function checkRepoAppInstallation(
  userToken: string,
  owner: string,
  repo: string
): Promise<{
  installed: boolean;
  installationId: number | null;
  manageUrl: string | null;
}> {
  const ownerLower = owner.trim().toLowerCase();
  const fullLower = `${ownerLower}/${repo.trim().toLowerCase()}`;

  // Fast path: check installation directly via GitHub App JWT if private key is set
  const appJwt = createGitHubAppJwt();
  if (appJwt) {
    const instRes = await ghFetch(
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/installation`,
      { token: appJwt }
    );
    if (instRes.ok) {
      const inst = (await instRes.json()) as {
        id?: number;
        account?: { login?: string; type?: string };
        html_url?: string;
      };
      const id = Number(inst.id || 0);
      const login = String(inst.account?.login || owner);
      const type: "User" | "Organization" =
        inst.account?.type === "Organization" ? "Organization" : "User";
      return {
        installed: true,
        installationId: id || null,
        manageUrl:
          inst.html_url ||
          (id ? buildInstallationManageUrl(id, login, type) : getGitHubAppInstallUrl()),
      };
    }
    if (instRes.status === 404) {
      return {
        installed: false,
        installationId: null,
        manageUrl: getGitHubAppInstallUrl(),
      };
    }
  }

  // Standard path (no private key required): verify via user's GitHub App installations
  const installations = await fetchUserAppInstallations(userToken);
  const matchingInst = installations.find(
    (inst) => inst.accountLogin.toLowerCase() === ownerLower
  );

  // Check matching org/user installation first, then any other installation (e.g. collaborator)
  const ordered = matchingInst
    ? [matchingInst, ...installations.filter((i) => i.id !== matchingInst.id)]
    : installations;

  for (const inst of ordered) {
    const res = await ghFetch(
      `/user/installations/${inst.id}/repositories?per_page=100`,
      { token: userToken }
    );
    if (!res.ok) continue;
    const json = (await res.json()) as {
      repositories?: Array<{ full_name?: string }>;
    };
    const found = (json.repositories || []).some(
      (r) => String(r.full_name || "").toLowerCase() === fullLower
    );
    if (found) {
      return {
        installed: true,
        installationId: inst.id,
        manageUrl: inst.manageUrl,
      };
    }
  }

  return {
    installed: false,
    installationId: matchingInst?.id ?? null,
    manageUrl: matchingInst?.manageUrl || getGitHubAppInstallUrl(),
  };
}
