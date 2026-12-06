// @route-desc: Return active GitHub session status and OAuth availability.
import { NextResponse } from "next/server";
import {
  getAccountsBaseUrl,
  getAppBaseUrl,
  getGitHubSession,
  isGitHubOAuthConfigured,
} from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getGitHubSession();
  return NextResponse.json(
    {
      authenticated: Boolean(session),
      user: session?.user ?? null,
      oauthConfigured: isGitHubOAuthConfigured(),
      accountsUrl: getAccountsBaseUrl(),
      appUrl: getAppBaseUrl(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
