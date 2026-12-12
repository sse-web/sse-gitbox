// @route-desc: Return SSE login state, silent auto-SSO eligibility, and GitHub App connection status.
import { NextResponse } from "next/server";
import {
  getGitHubAppInstallUrl,
  getGitHubAppSlug,
  isGitHubAppConfigured,
} from "@/lib/github-app";
import {
  getAccountsBaseUrl,
  getAppBaseUrl,
  hasRecentSsoCheck,
  isAutoSsoEnabled,
  isSseOAuthConfigured,
  isUserLoggedIn,
} from "@/lib/github-session";
import type { AuthStateResponse } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const [{ loggedIn, sseSession, githubSession }, checked] = await Promise.all([
    isUserLoggedIn(),
    hasRecentSsoCheck(),
  ]);

  const payload: AuthStateResponse = {
    loggedIn,
    isAdmin: Boolean(sseSession?.user?.isAdmin),
    autoSsoEligible: !loggedIn && isAutoSsoEnabled() && !checked,
    sseUser: sseSession?.user ?? null,
    githubUser: loggedIn ? githubSession?.user ?? null : null,
    sseOAuthConfigured: isSseOAuthConfigured(),
    githubAppConfigured: isGitHubAppConfigured(),
    githubAppSlug: getGitHubAppSlug(),
    githubAppInstallUrl: getGitHubAppInstallUrl(),
    accountsUrl: getAccountsBaseUrl(),
    appUrl: getAppBaseUrl(),
  };

  return NextResponse.json(payload, {
    headers: { "Cache-Control": "no-store" },
  });
}
