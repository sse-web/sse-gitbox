import { getGitHubInstallationsCollection, isMongoConfigured } from "./mongodb";
import type { GitHubInstallationSummary, GitHubUserSummary } from "./types";

export interface PersistedGitHubConnection {
  sseUserId: string;
  token: string;
  refreshToken: string | null;
  tokenExpiresAt: number | null;
  user: GitHubUserSummary;
  installationIds: number[];
  installations: GitHubInstallationSummary[];
  updatedAt: number;
}

interface CryptoCodec {
  encrypt: (data: unknown) => string;
  decrypt: <T>(raw: string) => T | null;
}

export async function saveGitHubInstallationRecord(
  params: {
    sseUserId: string;
    sseEmail?: string | null;
    token: string;
    refreshToken?: string | null;
    tokenExpiresAt?: number | null;
    user: GitHubUserSummary;
    installationId?: number | null;
    installations?: GitHubInstallationSummary[];
  },
  codec: CryptoCodec
): Promise<boolean> {
  if (!isMongoConfigured() || !params.sseUserId.trim()) return false;

  try {
    const col = await getGitHubInstallationsCollection();
    const now = new Date();
    const encryptedToken = codec.encrypt({ v: params.token });
    const encryptedRefreshToken = params.refreshToken
      ? codec.encrypt({ v: params.refreshToken })
      : null;

    const setFields: Record<string, unknown> = {
      sseUserId: params.sseUserId.trim(),
      githubUser: {
        id: params.user.id,
        login: params.user.login,
        name: params.user.name,
        avatarUrl: params.user.avatarUrl,
        htmlUrl: params.user.htmlUrl,
      },
      encryptedToken,
      encryptedRefreshToken,
      tokenExpiresAt: params.tokenExpiresAt ?? null,
      updatedAt: now,
    };

    if (params.sseEmail) {
      setFields.sseEmail = params.sseEmail;
    }

    if (Array.isArray(params.installations)) {
      setFields.installations = params.installations;
      setFields.installationIds = Array.from(
        new Set(params.installations.map((i) => Number(i.id)).filter(Boolean))
      );
    }

    const updateOp: Record<string, unknown> = {
      $set: setFields,
      $setOnInsert: {
        connectedAt: now,
      },
    };

    if (
      !Array.isArray(params.installations) &&
      params.installationId &&
      Number.isFinite(params.installationId)
    ) {
      updateOp.$addToSet = {
        installationIds: Number(params.installationId),
      };
    }

    await col.updateOne(
      { sseUserId: params.sseUserId.trim() },
      updateOp,
      { upsert: true }
    );
    return true;
  } catch (err) {
    console.error("[gitbox-mongo] saveGitHubInstallationRecord failed:", err);
    return false;
  }
}

export async function loadGitHubInstallationRecord(
  sseUserId: string,
  codec: CryptoCodec
): Promise<PersistedGitHubConnection | null> {
  if (!isMongoConfigured() || !sseUserId.trim()) return null;

  try {
    const col = await getGitHubInstallationsCollection();
    const doc = await col.findOne({ sseUserId: sseUserId.trim() });
    if (!doc || typeof doc.encryptedToken !== "string") return null;

    const decToken = codec.decrypt<{ v?: string }>(doc.encryptedToken);
    if (!decToken?.v) return null;

    let refreshToken: string | null = null;
    if (typeof doc.encryptedRefreshToken === "string" && doc.encryptedRefreshToken) {
      const decRef = codec.decrypt<{ v?: string }>(doc.encryptedRefreshToken);
      refreshToken = decRef?.v || null;
    }

    const gh = (doc.githubUser || {}) as Record<string, unknown>;
    if (!gh.login) return null;

    return {
      sseUserId: String(doc.sseUserId),
      token: decToken.v,
      refreshToken,
      tokenExpiresAt:
        typeof doc.tokenExpiresAt === "number" ? doc.tokenExpiresAt : null,
      user: {
        id: Number(gh.id || 0),
        login: String(gh.login),
        name: String(gh.name || gh.login),
        avatarUrl: typeof gh.avatarUrl === "string" ? gh.avatarUrl : null,
        htmlUrl:
          typeof gh.htmlUrl === "string"
            ? gh.htmlUrl
            : `https://github.com/${String(gh.login)}`,
      },
      installationIds: Array.isArray(doc.installationIds)
        ? doc.installationIds.map(Number).filter(Boolean)
        : [],
      installations: Array.isArray(doc.installations)
        ? (doc.installations as GitHubInstallationSummary[])
        : [],
      updatedAt: doc.updatedAt
        ? new Date(doc.updatedAt as string | Date).getTime()
        : Date.now(),
    };
  } catch (err) {
    console.error("[gitbox-mongo] loadGitHubInstallationRecord failed:", err);
    return null;
  }
}

export async function syncInstallationsCacheInDb(
  sseUserId: string,
  installations: GitHubInstallationSummary[]
): Promise<void> {
  if (!isMongoConfigured() || !sseUserId.trim()) return;
  try {
    const col = await getGitHubInstallationsCollection();
    await col.updateOne(
      { sseUserId: sseUserId.trim() },
      {
        $set: {
          installations,
          installationIds: Array.from(
            new Set(installations.map((i) => Number(i.id)).filter(Boolean))
          ),
          updatedAt: new Date(),
        },
      }
    );
  } catch {
    /* non-fatal cache sync */
  }
}

export async function recordInstallationIdInDb(
  sseUserId: string,
  installationId: number
): Promise<void> {
  if (!isMongoConfigured() || !sseUserId.trim() || !installationId) return;
  try {
    const col = await getGitHubInstallationsCollection();
    await col.updateOne(
      { sseUserId: sseUserId.trim() },
      {
        $addToSet: { installationIds: Number(installationId) },
        $set: { updatedAt: new Date() },
      }
    );
  } catch {
    /* non-fatal */
  }
}

export async function deleteGitHubInstallationRecord(
  sseUserId: string
): Promise<void> {
  if (!isMongoConfigured() || !sseUserId.trim()) return;
  try {
    const col = await getGitHubInstallationsCollection();
    await col.deleteOne({ sseUserId: sseUserId.trim() });
  } catch (err) {
    console.error("[gitbox-mongo] deleteGitHubInstallationRecord failed:", err);
  }
}
