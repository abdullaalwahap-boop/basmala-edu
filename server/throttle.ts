// ---------------------------------------------------------------------------
// Per-user throttling for reconcilers that run on read paths.
//
// Several endpoints "sync" derived rows before answering (quest board missions,
// improvement areas). Those syncs are idempotent but not free: they run dozens of
// statements, and on Turso each statement is a network round trip. Running them at
// most once every N seconds per user per instance keeps the first paint cheap
// without changing what the student sees.
// ---------------------------------------------------------------------------
const lastRunAt = new Map<string, number>();
const MAX_ENTRIES = 5000;

/** True when this key has not run within minIntervalMs (and records the run). */
export function shouldRun(key: string, minIntervalMs: number): boolean {
  const now = Date.now();
  const last = lastRunAt.get(key) ?? 0;
  if (now - last < minIntervalMs) return false;
  if (lastRunAt.size > MAX_ENTRIES) {
    for (const [k, at] of lastRunAt) {
      if (now - at > 10 * 60_000) lastRunAt.delete(k);
    }
  }
  lastRunAt.set(key, now);
  return true;
}

/** Forget the throttle for a key so the next call runs immediately. */
export function clearThrottle(key: string): void {
  lastRunAt.delete(key);
}
