import { getAiUsageCollection, isMongoConfigured } from "@/lib/mongodb";
import type { AiQuotaStatus, LimitedAiFeature } from "@/lib/types";

declare global {
  // eslint-disable-next-line no-var
  var _sseGitBoxMemoryAiUsage: Map<string, number> | undefined;
}

function getMemoryStore(): Map<string, number> {
  if (!globalThis._sseGitBoxMemoryAiUsage) {
    globalThis._sseGitBoxMemoryAiUsage = new Map<string, number>();
  }
  return globalThis._sseGitBoxMemoryAiUsage;
}

export function getDailyLimitForFeature(feature: LimitedAiFeature): number {
  const raw =
    feature === "release"
      ? process.env.AI_RELEASE_DAILY_LIMIT
      : process.env.AI_CHANGELOG_DAILY_LIMIT;
  const fallback = feature === "release" ? 3 : 5;
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 500) {
    return Math.floor(parsed);
  }
  return fallback;
}

function getUtcDayWindow(): {
  dayKey: string;
  resetAt: string;
  expiresAt: Date;
} {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  const dayKey = `${y}-${m}-${d}`;
  const nextMidnight = new Date(Date.UTC(y, now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0));
  const expiresAt = new Date(nextMidnight.getTime() + 24 * 60 * 60 * 1000);
  return {
    dayKey,
    resetAt: nextMidnight.toISOString(),
    expiresAt,
  };
}

export async function getAiQuotaStatus(params: {
  userId: string;
  isAdmin: boolean;
  feature: LimitedAiFeature;
}): Promise<AiQuotaStatus> {
  const limit = getDailyLimitForFeature(params.feature);
  const { dayKey, resetAt } = getUtcDayWindow();

  if (params.isAdmin) {
    return {
      feature: params.feature,
      unlimited: true,
      limit: 0,
      used: 0,
      remaining: 999_999,
      resetAt,
    };
  }

  let used = 0;
  if (isMongoConfigured()) {
    try {
      const col = await getAiUsageCollection();
      const doc = await col.findOne({
        userId: params.userId,
        feature: params.feature,
        dayKey,
      });
      used = Number(doc?.count || 0);
    } catch {
      const memKey = `${params.userId}:${params.feature}:${dayKey}`;
      used = getMemoryStore().get(memKey) || 0;
    }
  } else {
    const memKey = `${params.userId}:${params.feature}:${dayKey}`;
    used = getMemoryStore().get(memKey) || 0;
  }

  return {
    feature: params.feature,
    unlimited: false,
    limit,
    used,
    remaining: Math.max(0, limit - used),
    resetAt,
  };
}

/**
 * Checks and consumes 1 daily unit for rate-limited AI generators (`release` & `changelog`).
 * Admins are NEVER limited. Commit & PR generators do NOT call this limiter.
 */
export async function consumeAiQuota(params: {
  userId: string;
  isAdmin: boolean;
  feature: LimitedAiFeature;
}): Promise<{ allowed: boolean; status: AiQuotaStatus }> {
  const limit = getDailyLimitForFeature(params.feature);
  const { dayKey, resetAt, expiresAt } = getUtcDayWindow();

  if (params.isAdmin) {
    return {
      allowed: true,
      status: {
        feature: params.feature,
        unlimited: true,
        limit: 0,
        used: 0,
        remaining: 999_999,
        resetAt,
      },
    };
  }

  const current = await getAiQuotaStatus(params);
  if (current.used >= limit) {
    return { allowed: false, status: current };
  }

  let nextUsed = current.used + 1;
  if (isMongoConfigured()) {
    try {
      const col = await getAiUsageCollection();
      const updated = await col.findOneAndUpdate(
        { userId: params.userId, feature: params.feature, dayKey },
        {
          $inc: { count: 1 },
          $set: { updatedAt: new Date(), expiresAt },
          $setOnInsert: {
            userId: params.userId,
            feature: params.feature,
            dayKey,
            createdAt: new Date(),
          },
        },
        { upsert: true, returnDocument: "after" }
      );
      if (updated && typeof updated.count === "number") {
        nextUsed = updated.count;
      }
    } catch {
      const memKey = `${params.userId}:${params.feature}:${dayKey}`;
      const store = getMemoryStore();
      nextUsed = (store.get(memKey) || 0) + 1;
      store.set(memKey, nextUsed);
    }
  } else {
    const memKey = `${params.userId}:${params.feature}:${dayKey}`;
    const store = getMemoryStore();
    nextUsed = (store.get(memKey) || 0) + 1;
    store.set(memKey, nextUsed);
  }

  return {
    allowed: nextUsed <= limit,
    status: {
      feature: params.feature,
      unlimited: false,
      limit,
      used: nextUsed,
      remaining: Math.max(0, limit - nextUsed),
      resetAt,
    },
  };
}
