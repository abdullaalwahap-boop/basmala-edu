import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, DatabaseBackup, Download } from 'lucide-react';
import { apiRequest, getAuthToken } from '../api';

interface Status {
  dbPath: string;
  keep: number;
  backups: Array<{ name: string; sizeBytes: number; createdAt: string }>;
  lastBackupAt: string | null;
  storage: { ephemeral: boolean; reasonAr: string; reasonEn: string };
}

/** Owner panel: storage warning + safe daily SQLite backups. */
export const BackupCard: React.FC<{ isAr: boolean }> = ({ isAr }) => {
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(() => {
    apiRequest<Status>('/api/admin/backup/status').then(setSt).catch(() => setSt(null));
  }, []);
  useEffect(load, [load]);

  const runNow = async () => {
    setBusy(true);
    setMsg('');
    try {
      await apiRequest('/api/admin/backup/run', { method: 'POST' });
      setMsg(isAr ? 'تم عمل نسخة احتياطية جديدة.' : 'New backup created.');
      load();
    } catch {
      setMsg(isAr ? 'فشل النسخ الاحتياطي.' : 'Backup failed.');
    } finally {
      setBusy(false);
    }
  };

  const download = async () => {
    setBusy(true);
    setMsg('');
    try {
      const token = getAuthToken();
      const res = await fetch('/api/admin/backup/download', {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) throw new Error('x');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `smart_edu-backup-${new Date().toISOString().slice(0, 10)}.db`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      load();
    } catch {
      setMsg(isAr ? 'تعذر تحميل النسخة.' : 'Could not download the backup.');
    } finally {
      setBusy(false);
    }
  };

  if (!st) return null;
  return (
    <div className="space-y-3" data-testid="backup-card">
      {st.storage.ephemeral && (
        <div className="rounded-2xl border border-rose-400/50 bg-rose-500/15 p-4 flex gap-3 text-rose-100 text-sm leading-6" role="alert">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <div className="font-extrabold">{isAr ? 'تحذير: خطر ضياع البيانات' : 'Warning: data-loss risk'}</div>
            <div>{isAr ? st.storage.reasonAr : st.storage.reasonEn}</div>
          </div>
        </div>
      )}
      <div className="rounded-2xl border border-white/10 bg-[#161240] p-4 text-sm text-indigo-100 space-y-2">
        <div className="flex items-center gap-2 font-extrabold text-cyan-200">
          <DatabaseBackup className="w-4 h-4" />
          <span>{isAr ? 'النسخ الاحتياطي التلقائي' : 'Automatic backups'}</span>
        </div>
        <p className="text-xs text-indigo-200/80 leading-6">
          {isAr
            ? `نسخة آمنة من قاعدة البيانات كل يوم، بنحتفظ بآخر ${st.keep} نسخ جنب القاعدة نفسها. آخر نسخة: ${st.lastBackupAt ? new Date(st.lastBackupAt).toLocaleString('ar-EG') : 'لسه ما اتعملتش'}.`
            : `A safe database copy every day; the last ${st.keep} are kept next to the database. Last backup: ${st.lastBackupAt ? new Date(st.lastBackupAt).toLocaleString() : 'none yet'}.`}
        </p>
        <p className="text-[11px] text-indigo-300/70" dir="ltr">{st.dbPath}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={runNow} disabled={busy} className="min-h-[40px] px-3 rounded-lg bg-white/10 border border-white/15 text-xs font-bold hover:bg-white/15 cursor-pointer disabled:opacity-60">
            {isAr ? 'نسخة احتياطية الآن' : 'Back up now'}
          </button>
          <button type="button" onClick={download} disabled={busy} className="min-h-[40px] px-3 rounded-lg bg-gradient-to-r from-[#7C3AED] to-[#06B6D4] text-white text-xs font-bold cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5">
            <Download className="w-3.5 h-3.5" />
            <span>{isAr ? 'تحميل نسخة قاعدة البيانات (.db)' : 'Download database copy (.db)'}</span>
          </button>
        </div>
        {msg && <div className="text-xs text-emerald-300">{msg}</div>}
      </div>
    </div>
  );
};
