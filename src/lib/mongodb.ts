import { MongoClient, type Collection, type Db, type Document } from "mongodb";
import { attachDatabasePool } from "@vercel/functions";

const dbName = (process.env.MONGODB_DB_NAME || "sse_gitbox").trim();

declare global {
  // eslint-disable-next-line no-var
  var _sseGitBoxMongoClient: MongoClient | undefined;
  // eslint-disable-next-line no-var
  var _sseGitBoxMongoPromise: Promise<MongoClient> | undefined;
  // eslint-disable-next-line no-var
  var _sseGitBoxIndexesReady: Promise<void> | undefined;
  // eslint-disable-next-line no-var
  var _sseGitBoxAiUsageIndexesReady: Promise<void> | undefined;
  // eslint-disable-next-line no-var
  var _sseGitBoxActionsIndexesReady: Promise<void> | undefined;
  // eslint-disable-next-line no-var
  var _sseGitBoxSchemasIndexesReady: Promise<void> | undefined;
}

function getNormalizedMongoUri(): string | null {
  const raw = (process.env.MONGODB_URI || "")
    .trim()
    .replace(/^MONGODB_URI=/i, "")
    .replace(/^["']|["']$/g, "")
    .trim();

  if (!raw || !/^mongodb(\+srv)?:\/\//i.test(raw)) {
    return null;
  }
  return raw;
}

export function isMongoConfigured(): boolean {
  return Boolean(getNormalizedMongoUri());
}

function getOrCreateClient(): MongoClient {
  if (!globalThis._sseGitBoxMongoClient) {
    const uri = getNormalizedMongoUri();
    if (!uri) {
      throw new Error(
        'MONGODB_URI is not configured or does not start with "mongodb://" or "mongodb+srv://".'
      );
    }
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      minPoolSize: 0,
      maxIdleTimeMS: 10_000,
      serverSelectionTimeoutMS: 12_000,
      connectTimeoutMS: 10_000,
      socketTimeoutMS: 25_000,
      appName: "SSE-GitBox-Web",
    });
    attachDatabasePool(client);
    globalThis._sseGitBoxMongoClient = client;
  }
  return globalThis._sseGitBoxMongoClient;
}

export async function getMongoClient(): Promise<MongoClient> {
  const client = getOrCreateClient();
  if (!globalThis._sseGitBoxMongoPromise) {
    globalThis._sseGitBoxMongoPromise = client.connect().catch((err) => {
      globalThis._sseGitBoxMongoPromise = undefined;
      throw err;
    });
  }
  return globalThis._sseGitBoxMongoPromise;
}

export async function getDb(): Promise<Db> {
  const client = await getMongoClient();
  return client.db(dbName);
}

export async function getGitHubInstallationsCollection(): Promise<
  Collection<Document>
> {
  const db = await getDb();
  const col = db.collection<Document>("github_installations");

  if (!globalThis._sseGitBoxIndexesReady) {
    globalThis._sseGitBoxIndexesReady = Promise.all([
      col.createIndex({ sseUserId: 1 }, { unique: true }),
      col.createIndex({ "githubUser.id": 1 }),
    ])
      .then(() => undefined)
      .catch(() => undefined);
  }

  return col;
}

export async function getAiUsageCollection(): Promise<Collection<Document>> {
  const db = await getDb();
  const col = db.collection<Document>("ai_usage_limits");

  if (!globalThis._sseGitBoxAiUsageIndexesReady) {
    globalThis._sseGitBoxAiUsageIndexesReady = Promise.all([
      col.createIndex({ userId: 1, feature: 1, dayKey: 1 }, { unique: true }),
      col.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ])
      .then(() => undefined)
      .catch(() => undefined);
  }

  return col;
}

export async function getActionsCollection(): Promise<Collection<Document>> {
  const db = await getDb();
  const col = db.collection<Document>("gitbox_actions");

  if (!globalThis._sseGitBoxActionsIndexesReady) {
    globalThis._sseGitBoxActionsIndexesReady = Promise.all([
      col.createIndex({ slug: 1 }, { unique: true }),
      col.createIndex({ status: 1, category: 1 }),
      col.createIndex({ languages: 1 }),
    ])
      .then(() => undefined)
      .catch(() => undefined);
  }

  return col;
}

export async function getJsonSchemasCollection(): Promise<Collection<Document>> {
  const db = await getDb();
  const col = db.collection<Document>("gitbox_json_schemas");

  if (!globalThis._sseGitBoxSchemasIndexesReady) {
    globalThis._sseGitBoxSchemasIndexesReady = col
      .createIndex({ slug: 1 }, { unique: true })
      .then(() => undefined)
      .catch(() => undefined);
  }

  return col;
}
