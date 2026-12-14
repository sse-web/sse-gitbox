// @route-desc: List predefined & custom JSON Schema presets (GET), add custom schemas (POST), or delete custom schemas (DELETE).
import { NextResponse } from "next/server";
import { z } from "zod";
import { isUserLoggedIn } from "@/lib/github-session";
import {
  PREDEFINED_JSON_SCHEMAS,
  slugifySchema,
  type JsonSchemaNode,
  type JsonSchemaPreset,
} from "@/lib/json-schema-catalog";
import { getJsonSchemasCollection, isMongoConfigured } from "@/lib/mongodb";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_CACHE = { "Cache-Control": "no-store" };

const createSchemaBody = z.object({
  name: z.string().trim().min(2, "Schema name must be at least 2 characters.").max(80),
  description: z.string().trim().max(300).optional().default(""),
  fileMatch: z
    .array(z.string().trim().min(1).max(80))
    .min(1, "Provide at least one filename match (e.g. my-config.json).")
    .max(10),
  schemaUrl: z.string().trim().url().optional().or(z.literal("")),
  inlineSchemaJson: z.string().trim().max(250_000).optional().default(""),
  defaultJson: z.string().trim().max(50_000).optional().default(""),
});

export async function GET() {
  let custom: JsonSchemaPreset[] = [];
  if (isMongoConfigured()) {
    try {
      const col = await getJsonSchemasCollection();
      const docs = await col.find({}).sort({ updatedAt: -1 }).limit(60).toArray();
      custom = docs.map((d) => ({
        slug: String(d.slug || ""),
        name: String(d.name || "Custom Schema"),
        description: String(d.description || ""),
        fileMatch: Array.isArray(d.fileMatch)
          ? d.fileMatch.map(String).filter(Boolean)
          : [],
        schemaUrl: typeof d.schemaUrl === "string" && d.schemaUrl ? d.schemaUrl : null,
        fallbackSchema:
          d.fallbackSchema && typeof d.fallbackSchema === "object"
            ? (d.fallbackSchema as JsonSchemaNode)
            : null,
        defaultJson: String(d.defaultJson || "{\n}\n"),
        builtin: false,
        createdBySub:
          typeof d.createdBySub === "string" ? d.createdBySub : null,
      }));
    } catch {
      custom = [];
    }
  }

  return NextResponse.json(
    {
      predefined: PREDEFINED_JSON_SCHEMAS,
      custom,
      schemas: [...custom, ...PREDEFINED_JSON_SCHEMAS],
    },
    { status: 200, headers: NO_CACHE }
  );
}

export async function POST(req: Request) {
  const { loggedIn, sseSession } = await isUserLoggedIn();
  if (!loggedIn || !sseSession?.user?.sub) {
    return NextResponse.json(
      { error: "Sign in with SSE Accounts to save custom schemas to the cloud." },
      { status: 401, headers: NO_CACHE }
    );
  }

  const raw = await req.json().catch(() => null);
  const parsed = createSchemaBody.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid schema payload." },
      { status: 400, headers: NO_CACHE }
    );
  }

  const d = parsed.data;
  if (!d.schemaUrl && !d.inlineSchemaJson) {
    return NextResponse.json(
      { error: "Provide either a Schema URL (https://...) or paste an inline JSON Schema." },
      { status: 400, headers: NO_CACHE }
    );
  }

  let fallbackSchema: JsonSchemaNode | null = null;
  if (d.inlineSchemaJson) {
    try {
      const obj = JSON.parse(d.inlineSchemaJson);
      if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
        throw new Error("Inline schema must be a JSON object.");
      }
      fallbackSchema = obj as JsonSchemaNode;
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? `Invalid inline JSON Schema: ${err.message}`
              : "Invalid inline JSON Schema.",
        },
        { status: 400, headers: NO_CACHE }
      );
    }
  }

  let defaultJson = d.defaultJson;
  if (defaultJson) {
    try {
      defaultJson = `${JSON.stringify(JSON.parse(defaultJson), null, 2)}\n`;
    } catch {
      return NextResponse.json(
        { error: "Default JSON template must be valid JSON." },
        { status: 400, headers: NO_CACHE }
      );
    }
  } else if (d.schemaUrl) {
    defaultJson = `${JSON.stringify({ $schema: d.schemaUrl }, null, 2)}\n`;
  } else {
    defaultJson = "{\n}\n";
  }

  const slug = `${slugifySchema(d.name)}-${Date.now().toString(36).slice(-4)}`;
  const preset: JsonSchemaPreset = {
    slug,
    name: d.name,
    description: d.description || `Custom JSON Schema for ${d.fileMatch.join(", ")}`,
    fileMatch: d.fileMatch,
    schemaUrl: d.schemaUrl || null,
    fallbackSchema,
    defaultJson,
    builtin: false,
    createdBySub: sseSession.user.sub,
  };

  if (isMongoConfigured()) {
    const col = await getJsonSchemasCollection();
    const now = new Date();
    await col.insertOne({ ...preset, createdAt: now, updatedAt: now });
  }

  return NextResponse.json({ ok: true, schema: preset }, { status: 201, headers: NO_CACHE });
}

export async function DELETE(req: Request) {
  const { loggedIn, sseSession } = await isUserLoggedIn();
  if (!loggedIn || !sseSession?.user?.sub) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_CACHE });
  }
  const { searchParams } = new URL(req.url);
  const slug = (searchParams.get("slug") || "").trim();
  if (!slug) {
    return NextResponse.json({ error: "slug is required." }, { status: 400, headers: NO_CACHE });
  }
  if (!isMongoConfigured()) {
    return NextResponse.json({ ok: true }, { headers: NO_CACHE });
  }
  const col = await getJsonSchemasCollection();
  const doc = await col.findOne({ slug });
  if (!doc) {
    return NextResponse.json({ ok: true }, { headers: NO_CACHE });
  }
  if (!sseSession.user.isAdmin && doc.createdBySub !== sseSession.user.sub) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403, headers: NO_CACHE });
  }
  await col.deleteOne({ slug });
  return NextResponse.json({ ok: true }, { headers: NO_CACHE });
}
