// @route-desc: Health check endpoint for SSE GitBox.
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    { ok: true, service: "SSE GitBox", timestamp: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } }
  );
}
