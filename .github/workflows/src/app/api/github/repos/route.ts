// @route-desc: List repositories granted to the SSE GitBox GitHub App across all installations.
import { NextResponse } from "next/server";
import {
  fetchUserInstalledRepositories,
  getGitHubAppInstallUrl,
} from "@/lib/github-app";
import { syncInstallationsCacheInDb } from "@/lib/github-installation-store";
import { isUserLoggedIn } from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const { loggedIn, sseSession, githubSession } = await isUserLoggedIn();
  if (!loggedIn || !githubSession?.token) {
    return NextResponse.json(
      { error: "Sign in and connect the SSE GitBox GitHub App first." },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const { installations, repos } = await fetchUserInstalledRepositories(
    githubSession.token
  );

  if (sseSession?.user?.sub) {
    await syncInstallationsCacheInDb(sseSession.user.sub, installations);
  }

  return NextResponse.json(
    {
      repos,
      installations,
      installUrl: getGitHubAppInstallUrl(),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
