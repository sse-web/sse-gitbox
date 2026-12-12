const GITHUB_API_BASE = "https://api.github.com";
const GITHUB_API_VERSION = "2022-11-28";

export function buildGitHubHeaders(
  token?: string | null,
  accept = "application/vnd.github+json"
): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: accept,
    "X-GitHub-Api-Version": GITHUB_API_VERSION,
    "User-Agent": "SSE-GitBox/3.10",
  };
  if (token && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

export async function ghFetch(
  endpoint: string,
  opts?: {
    method?: string;
    token?: string | null;
    accept?: string;
    body?: unknown;
    timeoutMs?: number;
  }
): Promise<Response> {
  const url = endpoint.startsWith("http")
    ? endpoint
    : `${GITHUB_API_BASE}${endpoint.startsWith("/") ? endpoint : `/${endpoint}`}`;

  const headers = buildGitHubHeaders(opts?.token, opts?.accept);
  if (opts?.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  return fetch(url, {
    method: opts?.method || "GET",
    headers,
    ...(opts?.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    cache: "no-store",
    signal: AbortSignal.timeout(opts?.timeoutMs ?? 25_000),
  });
}

export async function readGitHubError(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as {
      message?: string;
      errors?: Array<{ message?: string }>;
    };
    const detail = j.errors?.map((e) => e.message).filter(Boolean).join("; ");
    if (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0") {
      return "GitHub API rate limit reached (60/hr without sign-in). Sign in and connect the SSE GitBox GitHub App to unlock 5,000 requests/hr.";
    }
    if (j.message && detail) return `${j.message} (${detail})`;
    if (j.message) return j.message;
  } catch {
    /* ignore JSON parse error */
  }
  return `GitHub API returned HTTP ${res.status}.`;
}

export function isValidRepoSegment(val: string): boolean {
  return /^[a-zA-Z0-9._-]{1,100}$/.test(val.trim());
}

export function isValidBranchName(val: string): boolean {
  const b = val.trim();
  if (!b || b.length > 120) return false;
  if (b.startsWith("/") || b.endsWith("/") || b.endsWith(".lock")) return false;
  if (b.includes("..") || /[\s~^:?*[\]\\]/.test(b)) return false;
  return true;
}

export function isValidGitSha(val: string): boolean {
  return /^([a-f0-9]{40}|[a-f0-9]{64})$/i.test(val.trim());
}

export function parseGitHubInput(raw: string): {
  owner: string;
  repo: string;
  branch?: string;
  subPath?: string;
} | null {
  const input = (raw || "").trim().replace(/\.git$/i, "").replace(/\/+$/, "");
  if (!input) return null;

  const shortMatch = input.match(/^([a-zA-Z0-9._-]+)\/([a-zA-Z0-9._-]+)$/);
  if (shortMatch) {
    return { owner: shortMatch[1], repo: shortMatch[2] };
  }

  try {
    const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    if (!/(^|\.)github\.com$/i.test(url.hostname)) return null;
    const segs = url.pathname.split("/").filter(Boolean);
    if (segs.length < 2) return null;
    const owner = segs[0];
    const repo = segs[1].replace(/\.git$/i, "");
    if (!isValidRepoSegment(owner) || !isValidRepoSegment(repo)) return null;

    if ((segs[2] === "tree" || segs[2] === "blob") && segs.length >= 4) {
      const branch = decodeURIComponent(segs[3]);
      const subPath = segs
        .slice(4)
        .map((s) => decodeURIComponent(s))
        .join("/");
      return {
        owner,
        repo,
        branch,
        ...(subPath ? { subPath } : {}),
      };
    }

    return { owner, repo };
  } catch {
    return null;
  }
}

/**
 * Parses an organization or GitHub username input such as:
 * - `sse-web` or `@sse-web`
 * - `repos/sse-web` or `/repos/sse-web`
 * - `https://github.com/sse-web` or `github.com/orgs/sse-web/repositories`
 */
export function parseGitHubOwnerInput(raw: string): string | null {
  const input = (raw || "").trim().replace(/^@+/, "").replace(/\/+$/, "");
  if (!input) return null;

  // Bare username/org name
  if (isValidRepoSegment(input) && !input.includes(".")) {
    return input;
  }

  // Shorthand `repos/<username>` or `/repos/<username>`
  const reposMatch = input.match(/^\/?repos\/([a-zA-Z0-9._-]+)$/i);
  if (reposMatch && isValidRepoSegment(reposMatch[1])) {
    return reposMatch[1];
  }

  try {
    const url = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    if (!/(^|\.)github\.com$/i.test(url.hostname)) return null;
    const segs = url.pathname.split("/").filter(Boolean);
    if (segs.length === 1 && isValidRepoSegment(segs[0])) {
      return segs[0];
    }
    if (
      segs.length >= 2 &&
      segs[0].toLowerCase() === "orgs" &&
      isValidRepoSegment(segs[1])
    ) {
      return segs[1];
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function sanitizeRepoPath(raw: string): string {
  return (raw || "")
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .map((s) => s.trim())
    .filter((s) => Boolean(s) && s !== "." && s !== "..")
    .join("/");
}
