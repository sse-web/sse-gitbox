// @route-desc: Auto-discovered list of all SSE GitBox v3.10 API URLs and HTTP methods.
import { NextResponse } from "next/server";
import { discoverGitBoxEndpoints } from "@/lib/auto-route-finder";
import { getAppBaseUrl } from "@/lib/github-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Cache-Control": "no-store, no-cache, must-revalidate",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET() {
  const { mode, endpoints } = discoverGitBoxEndpoints();
  return NextResponse.json(
    {
      ok: true,
      service: "SSE GitBox",
      version: "3.10.0",
      discoveryMode: mode,
      baseUrl: getAppBaseUrl(),
      totalEndpoints: endpoints.length,
      endpoints,
    },
    { status: 200, headers: CORS_HEADERS }
  );
}
