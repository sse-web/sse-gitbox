// @route-desc: Health and optional MongoDB installation-store connectivity check for SSE GitBox.
import { NextResponse } from "next/server";
import { getDb, isMongoConfigured } from "@/lib/mongodb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!isMongoConfigured()) {
    return NextResponse.json(
      {
        ok: true,
        service: "SSE GitBox",
        version: "3.6.0",
        db: "not_configured",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const db = await getDb();
    await db.command({ ping: 1 });
    return NextResponse.json(
      {
        ok: true,
        service: "SSE GitBox",
        version: "3.6.0",
        db: "connected",
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        service: "SSE GitBox",
        version: "3.6.0",
        db: "error",
        error: err instanceof Error ? err.message : "Database error",
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
