// Thin wrapper over Node's built-in node:sqlite (Node 22.13+ / 24). No native compile step.
// Exposes the small API surface the app uses: prepare().get/all/run, exec, pragma, transaction, backup, close.
import fs from 'fs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire } from 'node:module';

// ---------- Query accounting ----------
// Every statement the app runs costs one round trip to the database (on Vercel the
// database is Turso over HTTPS, so a round trip is ~100-300ms). Counting them per
// request is what makes "is this endpoint cheap?" answerable, and the X-DB-Queries /
// Server-Timing headers expose it on every API response.
export interface DbStats {
  queries: number;
  dbMs: number;
}

const dbStatsStore = new AsyncLocalStorage<DbStats>();
let instanceQueryCount = 0;

export function runWithDbStats<T>(stats: DbStats, fn: () => T): T {
  return dbStatsStore.run(stats, fn);
}

export function currentDbStats(): DbStats | undefined {
  return dbStatsStore.getStore();
}

/** Statements executed since this process started (one serverless instance). */
export function instanceQueries(): number {
  return instanceQueryCount;
}

function recordQuery(ms: number): void {
  instanceQueryCount += 1;
  const stats = dbStatsStore.getStore();
  if (stats) {
    stats.queries += 1;
    stats.dbMs += ms;
  }
}

// Hosted mode (Vercel): set TURSO_DATABASE_URL (+ TURSO_AUTH_TOKEN). The app then uses an embedded libSQL replica in /tmp
// that syncs with the Turso cloud database, so data survives restarts and redeploys. Without it, local node:sqlite is used.
// FORCE_LIBSQL=1 uses libSQL on a plain local file (for testing the libSQL path without a cloud database).
export const USING_TURSO = !!process.env.TURSO_DATABASE_URL;
const USE_LIBSQL = USING_TURSO || process.env.FORCE_LIBSQL === '1';
function openRaw(file: string): any {
  const req = createRequire(import.meta.url);
  if (!USE_LIBSQL) { const { DatabaseSync } = req('node:sqlite'); return new DatabaseSync(file); }
  const Libsql = req('libsql');
  if (USING_TURSO) {
    // Connect to the Turso cloud database directly. An embedded replica + sync
    // loses transaction state between calls (BEGIN/COMMIT over hrana), which
    // crashed schema seeding on cold boot; the remote client keeps it.
    return new Libsql(process.env.TURSO_DATABASE_URL, { authToken: process.env.TURSO_AUTH_TOKEN || '' });
  }
  return new Libsql(file);
}

function normalize(args: unknown[]): unknown[] {
  if (args.length === 1 && Array.isArray(args[0])) return args[0] as unknown[];
  return args.map((a) => (typeof a === 'boolean' ? (a ? 1 : 0) : a));
}

class Statement {
  constructor(private stmt: any) {}
  get(...args: unknown[]): any {
    const started = Date.now();
    try {
      return this.stmt.get(...normalize(args));
    } finally {
      recordQuery(Date.now() - started);
    }
  }
  all(...args: unknown[]): any[] {
    const started = Date.now();
    try {
      return this.stmt.all(...normalize(args));
    } finally {
      recordQuery(Date.now() - started);
    }
  }
  run(...args: unknown[]): { changes: number; lastInsertRowid: number | bigint } {
    const started = Date.now();
    try {
      return this.stmt.run(...normalize(args));
    } finally {
      recordQuery(Date.now() - started);
    }
  }
  /** Result column names. Metadata only: no database round trip. */
  columns(): Array<{ name: string }> {
    try {
      const cols = typeof this.stmt.columns === 'function' ? this.stmt.columns() : [];
      return (cols as Array<{ name?: string }>).map((c) => ({ name: String(c?.name ?? '') })).filter((c) => c.name);
    } catch {
      return [];
    }
  }
}

export class Database {
  private raw: any;
  private txDepth = 0;
  constructor(file: string) {
    this.raw = openRaw(file);
  }
  // Prepared statements are cached per SQL text. On Turso, prepare() is itself a
  // network round trip (~150-300ms), so without this cache every query costs two:
  // one to prepare, one to run. Reusing the prepared statement makes repeats cost one.
  private statementCache = new Map<string, Statement>();

  prepare(sql: string): Statement {
    const cached = this.statementCache.get(sql);
    if (cached) return cached;
    const statement = new Statement(this.raw.prepare(sql));
    if (this.statementCache.size >= 800) this.statementCache.clear();
    this.statementCache.set(sql, statement);
    return statement;
  }
  exec(sql: string): void {
    const started = Date.now();
    try {
      this.raw.exec(sql);
    } finally {
      recordQuery(Date.now() - started);
    }
  }
  pragma(text: string): any {
    const started = Date.now();
    try {
      const rows = this.raw.prepare(`PRAGMA ${text}`).all();
      return rows;
    } finally {
      recordQuery(Date.now() - started);
    }
  }
  transaction<A extends unknown[], R>(fn: (...args: A) => R): ((...args: A) => R) & { immediate: (...args: A) => R; deferred: (...args: A) => R } {
    // Remote libSQL (Turso over HTTP) cannot hold an interactive transaction across
    // separate requests (BEGIN state is lost, COMMIT fails). Run the body directly;
    // statements autocommit individually. Local node:sqlite keeps real transactions.
    if (USE_LIBSQL) {
      const run = (...args: A): R => fn(...args);
      const wrapped: any = run;
      wrapped.immediate = run;
      wrapped.deferred = run;
      return wrapped;
    }
    const run = (...args: A): R => {
      const outer = this.txDepth === 0;
      const sp = `sp_${this.txDepth}`;
      this.raw.exec(outer ? 'BEGIN' : `SAVEPOINT ${sp}`);
      this.txDepth++;
      try {
        const result = fn(...args);
        this.txDepth--;
        this.raw.exec(outer ? 'COMMIT' : `RELEASE ${sp}`);
        return result;
      } catch (err) {
        this.txDepth--;
        try { this.raw.exec(outer ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`); } catch { /* ignore */ }
        throw err;
      }
    };
    const wrapped: any = run;
    wrapped.immediate = run;
    wrapped.deferred = run;
    return wrapped;
  }
  // Safe online copy of the database into a new file.
  async backup(target: string): Promise<void> {
    const tmp = `${target}.tmp`;
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    this.raw.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    fs.renameSync(tmp, target); // replaces an older backup from the same minute
  }
  /** Pull the latest changes from the Turso cloud database (no-op without Turso). */
  sync(): void { if (USING_TURSO && typeof this.raw.sync === 'function') this.raw.sync(); }
  close(): void { this.raw.close(); }
}

export default Database;
