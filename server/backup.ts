import fs from 'fs';
import path from 'path';
import { db, dbPath } from './db.ts';

const KEEP = Math.max(1, Number(process.env.BACKUP_KEEP) || 7);
const backupDir = path.join(path.dirname(dbPath), 'backups');

function stamp(d = new Date()): string {
  return d.toISOString().replace(/[:T]/g, '-').slice(0, 16);
}

export function listBackups(): Array<{ name: string; sizeBytes: number; createdAt: string }> {
  if (!fs.existsSync(backupDir)) return [];
  return fs
    .readdirSync(backupDir)
    .filter((f) => /^smart_edu-.*\.db$/.test(f))
    .map((f) => {
      const st = fs.statSync(path.join(backupDir, f));
      return { name: f, sizeBytes: st.size, createdAt: st.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function prune(): void {
  for (const old of listBackups().slice(KEEP)) {
    try {
      fs.unlinkSync(path.join(backupDir, old.name));
    } catch {
      // ignore
    }
  }
}

/** Safe online backup (SQLite backup API): consistent even while students are using the app. */
export async function runBackup(): Promise<string> {
  fs.mkdirSync(backupDir, { recursive: true });
  const target = path.join(backupDir, `smart_edu-${stamp()}.db`);
  await db.backup(target);
  prune();
  return target;
}

/** True when the database most likely sits on a disk that is wiped on redeploy. */
export function getStorageWarning(): { ephemeral: boolean; reasonAr: string; reasonEn: string } {
  if (String(process.env.DATA_IS_PERSISTENT || '') === '1') return { ephemeral: false, reasonAr: '', reasonEn: '' };
  const inContainer =
    fs.existsSync('/.dockerenv') ||
    Boolean(process.env.K_SERVICE || process.env.RENDER || process.env.RAILWAY_ENVIRONMENT || process.env.FLY_APP_NAME);
  const onVolume = dbPath.startsWith('/data/') || dbPath.startsWith('/var/data/');
  if (inContainer && !onVolume) {
    return {
      ephemeral: true,
      reasonAr: `قاعدة البيانات (${dbPath}) على قرص مؤقت. أي إعادة نشر أو تشغيل هتمسح كل الحسابات والملفات. اربط قرص دائم (Disk/Volume) واضبط DATABASE_PATH عليه. شوف دليل النشر في README.`,
      reasonEn: `The database (${dbPath}) is on a temporary disk. Every redeploy or restart wipes all accounts and files. Mount a persistent disk/volume and point DATABASE_PATH at it (see README).`,
    };
  }
  return { ephemeral: false, reasonAr: '', reasonEn: '' };
}

export function getBackupStatus() {
  const backups = listBackups();
  return { dbPath, backupDir, keep: KEEP, backups, lastBackupAt: backups[0]?.createdAt || null, storage: getStorageWarning() };
}

export function startBackupScheduler(): void {
  if (process.env.VERCEL || process.env.BACKUPS_DISABLED === '1' || process.env.NODE_ENV === 'test') return;
  const DAY = 24 * 3600 * 1000;
  const tick = () => {
    const last = listBackups()[0];
    if (!last || Date.now() - new Date(last.createdAt).getTime() > DAY - 3600 * 1000) {
      runBackup().catch((e) => console.error('Backup failed:', e instanceof Error ? e.message : e));
    }
  };
  setTimeout(tick, 15_000);
  setInterval(tick, 3600 * 1000).unref();
  const w = getStorageWarning();
  if (w.ephemeral) console.warn('WARNING: ' + w.reasonEn);
}
