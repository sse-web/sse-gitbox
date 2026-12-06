// @route-desc: Health check endpoint for SSE GitBox.
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(
    { ok: true, service: "SSE GitBox", version: "2.0.0" },
    { headers: { "Cache-Control": "no-store" } }
  );
}
