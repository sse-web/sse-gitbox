// @route-desc: Return SSE login state, connected GitHub account, and allowed org/repo policy.
import { NextResponse } from "next/server";
import {
  getAccountsBaseUrl,
  getAppBaseUrl,
  getRepoAccessPolicy,
  isGitHubOAuthConfigured,
  isSseOAuthConfigured,
  isUserLoggedIn,
} from "@/lib/github-session";
import type { AuthStateResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const [{ loggedIn, sseSession, githubSession }, accessPolicy] =
    await Promise.all([isUserLoggedIn(), getRepoAccessPolicy()]);

  const payload: AuthStateResponse = {
    loggedIn,
    sseUser: sseSession?.user ?? null,
    githubUser: loggedIn ? githubSession?.user ?? null : null,
    sseOAuthConfigured: isSseOAuthConfigured(),
    githubOAuthConfigured: isGitHubOAuthConfigured(),
    accessPolicy: loggedIn
      ? accessPolicy
      : { mode: "none", allowedOrgs: [], allowedRepos: [], updatedAt: null },
    accountsUrl: getAccountsBaseUrl(),
    appUrl: getAppBaseUrl(),
  };

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store" },
  });
}
