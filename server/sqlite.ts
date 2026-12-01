// Thin wrapper over Node's built-in node:sqlite (Node 22.13+ / 24). No native compile step.
// Exposes the small API surface the app uses: prepare().get/all/run, exec, pragma, transaction, backup, close.
import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';

function normalize(args: unknown[]): unknown[] {
  if (args.length === 1 && Array.isArray(args[0])) return args[0] as unknown[];
  return args.map((a) => (typeof a === 'boolean' ? (a ? 1 : 0) : a));
}

class Statement {
  constructor(private stmt: any) {}
  get(...args: unknown[]): any { return this.stmt.get(...normalize(args)); }
  all(...args: unknown[]): any[] { return this.stmt.all(...normalize(args)); }
  run(...args: unknown[]): { changes: number; lastInsertRowid: number | bigint } {
    return this.stmt.run(...normalize(args));
  }
}

export class Database {
  private raw: DatabaseSync;
  private txDepth = 0;
  constructor(file: string) {
    this.raw = new DatabaseSync(file);
  }
  prepare(sql: string): Statement { return new Statement(this.raw.prepare(sql)); }
  exec(sql: string): void { this.raw.exec(sql); }
  pragma(text: string): any {
    const rows = this.raw.prepare(`PRAGMA ${text}`).all();
    return rows;
  }
  transaction<A extends unknown[], R>(fn: (...args: A) => R): ((...args: A) => R) & { immediate: (...args: A) => R; deferred: (...args: A) => R } {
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
  close(): void { this.raw.close(); }
}

export default Database;
