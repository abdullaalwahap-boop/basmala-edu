const CACHE_TTL_MS = 20_000;
const MAX_CACHE_ENTRIES = 500;

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const reportsOverviewCache = new Map<string, CacheEntry<unknown>>();
const questOverviewCache = new Map<number, CacheEntry<unknown>>();

function pruneIfNeeded<K>(map: Map<K, CacheEntry<unknown>>): void {
  const now = Date.now();
  if (map.size <= MAX_CACHE_ENTRIES) return;
  for (const [k, v] of map.entries()) {
    if (v.expiresAt <= now) {
      map.delete(k);
    }
  }
  if (map.size > MAX_CACHE_ENTRIES) {
    const excess = map.size - MAX_CACHE_ENTRIES;
    let deleted = 0;
    for (const k of map.keys()) {
      map.delete(k);
      deleted += 1;
      if (deleted >= excess) break;
    }
  }
}

export function getCachedReportsOverview<T>(cacheKey: string): T | null {
  const entry = reportsOverviewCache.get(cacheKey);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    reportsOverviewCache.delete(cacheKey);
    return null;
  }
  return entry.data as T;
}

export function setCachedReportsOverview<T>(cacheKey: string, data: T): void {
  pruneIfNeeded(reportsOverviewCache);
  reportsOverviewCache.set(cacheKey, { data, expiresAt: Date.now() + CACHE_TTL_MS });
}

export function invalidateReportsCache(userId: number): void {
  const prefix = `${userId}:`;
  for (const key of reportsOverviewCache.keys()) {
    if (key.startsWith(prefix)) {
      reportsOverviewCache.delete(key);
    }
  }
}

export function getCachedQuestOverview<T>(userId: number): T | null {
  const entry = questOverviewCache.get(userId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    questOverviewCache.delete(userId);
    return null;
  }
  return entry.data as T;
}

export function setCachedQuestOverview<T>(userId: number, data: T): void {
  pruneIfNeeded(questOverviewCache);
  questOverviewCache.set(userId, { data, expiresAt: Date.now() + CACHE_TTL_MS });
}

export function invalidateQuestCache(userId: number): void {
  questOverviewCache.delete(userId);
}

export function invalidateUserOverviewCaches(userId: number): void {
  invalidateReportsCache(userId);
  invalidateQuestCache(userId);
}
