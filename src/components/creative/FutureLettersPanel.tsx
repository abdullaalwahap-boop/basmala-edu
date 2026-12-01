import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Heart,
  Loader2,
  Lock,
  Mail,
  MailOpen,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { playSfx } from '../../utils/soundEngine';
import { SpeakAiButton } from '../SpeakAiButton';
import { DashboardSnapshot, FutureLetterItem, Language } from '../../types';

interface FutureLettersPanelProps {
  lang: Language;
  onRefreshSnapshot?: (next: DashboardSnapshot) => void;
}

export const FutureLettersPanel: React.FC<FutureLettersPanelProps> = ({ lang, onRefreshSnapshot }) => {
  const isAr = lang === 'ar';
  const [letters, setLetters] = useState<FutureLetterItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [moodTrigger, setMoodTrigger] = useState<'stressed' | 'exam' | 'date'>('stressed');
  const [unlockDate, setUnlockDate] = useState(() => {
    const d = new Date(Date.now() + 7 * 86400 * 1000);
    return d.toISOString().slice(0, 10);
  });
  const [saving, setSaving] = useState(false);
  const [openingId, setOpeningId] = useState<number | null>(null);
  const [activeLetter, setActiveLetter] = useState<FutureLetterItem | null>(null);

  const loadLetters = useCallback(async () => {
    try {
      const data = await apiRequest<{ letters: FutureLetterItem[] }>('/api/creative/letters');
      setLetters(data.letters || []);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    void loadLetters();
  }, [loadLetters]);

  const handleCreateLetter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim() || saving) return;
    setSaving(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{
        letter: FutureLetterItem;
        xpAwarded: number;
        snapshot?: DashboardSnapshot;
      }>('/api/creative/letters', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          body: body.trim(),
          moodTrigger,
          unlockDate: moodTrigger === 'date' ? unlockDate : null,
        }),
      });
      setLetters((prev) => [res.letter, ...prev]);
      setTitle('');
      setBody('');
      playSfx('success');
      if (res.snapshot && onRefreshSnapshot) onRefreshSnapshot(res.snapshot);
      setStatusMsg(
        isAr
          ? `💌 تم حفظ وختم رسالتك للمستقبل (+${res.xpAwarded} XP)!`
          : `💌 Time-capsule letter sealed (+${res.xpAwarded} XP)!`
      );
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setSaving(false);
    }
  };

  const handleOpenLetter = async (letter: FutureLetterItem, emergencyComfort = false) => {
    if (openingId) return;
    setOpeningId(letter.id);
    setError(null);
    try {
      const res = await apiRequest<{
        letter: FutureLetterItem;
        xpAwarded: number;
        snapshot?: DashboardSnapshot;
      }>(`/api/creative/letters/${letter.id}/open`, {
        method: 'POST',
        body: JSON.stringify({ emergencyComfort }),
      });
      setLetters((prev) => prev.map((l) => (l.id === res.letter.id ? res.letter : l)));
      setActiveLetter(res.letter);
      playSfx('xp');
      if (res.snapshot && onRefreshSnapshot) onRefreshSnapshot(res.snapshot);
      if (res.xpAwarded > 0) {
        setStatusMsg(
          isAr
            ? `فتحت رسالة دعم من نفسك (+${res.xpAwarded} XP)`
            : `Opened a letter from past you (+${res.xpAwarded} XP)`
        );
      }
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setOpeningId(null);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/creative/letters/${id}`, { method: 'DELETE' });
      playSfx('delete');
      setLetters((prev) => prev.filter((l) => l.id !== id));
      if (activeLetter?.id === id) setActiveLetter(null);
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    }
  };

  const handleQuickSosComfort = () => {
    const candidate =
      letters.find((l) => l.moodTrigger === 'stressed') ||
      letters.find((l) => !l.isSealed) ||
      letters[0];
    if (candidate) {
      void handleOpenLetter(candidate, true);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-gradient-to-r from-[#4C1D95]/85 via-[#281E6E]/90 to-[#161348]/95 border border-fuchsia-300/30 p-5 shadow-xl flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-fuchsia-400/20 border border-fuchsia-300/35 text-xs font-extrabold text-fuchsia-200">
            <Mail className="w-3.5 h-3.5" />
            <span>{isAr ? 'بنك الرسائل من مستقبلك ونفسك لنفسك' : 'Time-Capsule Letters to Future Me'}</span>
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
            {isAr ? 'اكتب كلمة تطمّنك وقت الخوف أو ليلة الامتحان' : 'Send Warm Courage Forward to Your Future Self'}
          </h2>
          <p className="text-xs sm:text-sm text-indigo-100/85 leading-relaxed">
            {isAr
              ? 'في لحظات هدوئك أو حماسك، اكتب رسالة صادقة لنفسك. تقدر تقفلها لتاريخ امتحان مهم أو تخليها "تُفتح وقت الضغط".'
              : 'On calm or confident days, seal a supportive note for stressful nights or exam mornings.'}
          </p>
        </div>

        {letters.length > 0 && (
          <button
            type="button"
            onClick={handleQuickSosComfort}
            className="px-4 min-h-[44px] rounded-2xl bg-gradient-to-r from-pink-500 to-violet-600 hover:brightness-110 text-xs sm:text-sm font-extrabold text-white shadow-[0_0_24px_rgba(236,72,153,0.45)] inline-flex items-center gap-2 cursor-pointer"
          >
            <Heart className="w-4 h-4 fill-white" />
            <span>{isAr ? 'محتاج رسالة دعم دلوقتي 💜' : 'Open a Comfort Letter Now'}</span>
          </button>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {statusMsg && (
        <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-xs font-bold text-emerald-100 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Opened Letter Spotlight */}
      {activeLetter && !activeLetter.isSealed && (
        <div className="rounded-3xl bg-gradient-to-br from-[#FDE68A]/15 via-[#3B2667]/90 to-[#1A1347]/95 border-2 border-amber-300/50 p-5 sm:p-6 shadow-2xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-amber-200 font-extrabold text-sm">
              <MailOpen className="w-5 h-5" />
              <span>{activeLetter.title}</span>
            </div>
            <div className="flex items-center gap-2">
              <SpeakAiButton
                id={`future-letter-${activeLetter.id}`}
                text={`${activeLetter.title}. ${activeLetter.body}`}
                lang={lang}
                compact
                labelAr="اسمع الرسالة"
                labelEn="Listen"
              />
              <button
                type="button"
                onClick={() => setActiveLetter(null)}
                className="px-3 py-1 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white cursor-pointer"
              >
                {isAr ? 'إغلاق الظرف' : 'Close Envelope'}
              </button>
            </div>
          </div>
          <p className="text-sm sm:text-base text-amber-50 whitespace-pre-wrap leading-relaxed bg-[#0E0A2A]/60 rounded-2xl p-4 border border-amber-200/20">
            {activeLetter.body}
          </p>
          <div className="text-[11px] text-amber-200/80">
            {isAr ? `كُتبت بتاريخ: ${activeLetter.createdAt.slice(0, 10)}` : `Written on ${activeLetter.createdAt.slice(0, 10)}`}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Composer */}
        <form
          onSubmit={handleCreateLetter}
          className="lg:col-span-5 rounded-3xl bg-[#181343]/95 border border-violet-300/25 p-5 shadow-xl space-y-3.5"
        >
          <div className="flex items-center gap-2 text-sm font-extrabold text-white">
            <Plus className="w-4 h-4 text-fuchsia-300" />
            <span>{isAr ? 'اختم رسالة جديدة للمستقبل' : 'Seal a New Letter'}</span>
          </div>

          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={isAr ? 'عنوان الظرف (مثال: لنفسي ليلة امتحان الفيزياء)' : 'Envelope title (e.g., For exam night)'}
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#0E0A2B] border border-white/15 text-xs sm:text-sm text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-fuchsia-400"
          />

          <textarea
            rows={5}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={
              isAr
                ? 'اكتب لنفسك هنا... فكر نفسك إنت تعبت قد إيه، وإنك عدّيت أصعب من كده بكتير...'
                : 'Remind future you how hard you worked, and tell yourself something deeply kind...'
            }
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#0E0A2B] border border-white/15 text-xs sm:text-sm text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-fuchsia-400 resize-none"
          />

          <div className="space-y-2">
            <div className="text-[11px] font-bold text-indigo-200">{isAr ? 'تُفتح إمتى؟' : 'When should it open?'}</div>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: 'stressed', labelAr: 'وقت الضغط', labelEn: 'When Stressed' },
                { id: 'exam', labelAr: 'قبل الامتحان', labelEn: 'Before Exam' },
                { id: 'date', labelAr: 'تاريخ محدد', labelEn: 'Specific Date' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMoodTrigger(opt.id as 'stressed' | 'exam' | 'date')}
                  className={`py-2 px-2 rounded-xl border text-[11px] font-extrabold cursor-pointer transition-all ${
                    moodTrigger === opt.id
                      ? 'bg-fuchsia-600/35 border-fuchsia-300 text-white'
                      : 'bg-white/5 border-white/10 text-indigo-200'
                  }`}
                >
                  {isAr ? opt.labelAr : opt.labelEn}
                </button>
              ))}
            </div>
          </div>

          {moodTrigger === 'date' && (
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-cyan-300 shrink-0" />
              <input
                type="date"
                value={unlockDate}
                onChange={(e) => setUnlockDate(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl bg-[#0E0A2B] border border-white/15 text-xs text-white"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={saving || !title.trim() || !body.trim()}
            className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#C026D3] to-[#7C3AED] hover:brightness-110 text-xs sm:text-sm font-extrabold text-white shadow-lg inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{isAr ? 'اختم واحفظ الرسالة (+10 XP)' : 'Seal Letter (+10 XP)'}</span>
          </button>
        </form>

        {/* Saved Envelopes Vault */}
        <div className="lg:col-span-7 space-y-3">
          {loading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-fuchsia-300" />
            </div>
          ) : letters.length === 0 ? (
            <div className="rounded-3xl bg-[#181343]/75 border border-white/10 p-8 text-center space-y-2">
              <Mail className="w-10 h-10 text-fuchsia-300/70 mx-auto" />
              <p className="text-sm font-bold text-white">
                {isAr ? 'صندوق الرسائل الزمنية لسه فاضي' : 'Your time-capsule vault is waiting'}
              </p>
              <p className="text-xs text-indigo-200/80">
                {isAr
                  ? 'اكتب أول رسالة دلوقتي، وهتلاقيها مستنياك وقت ما تحتاج طبطبة وتشجيع.'
                  : 'Seal your first encouraging letter on the left — it will be waiting when you need it.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {letters.map((letter) => (
                <div
                  key={letter.id}
                  className="rounded-2xl bg-[#181343]/95 border border-violet-300/25 p-4 flex flex-col justify-between gap-3 shadow-lg"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {letter.isSealed ? (
                          <Lock className="w-4 h-4 text-amber-300 shrink-0" />
                        ) : (
                          <MailOpen className="w-4 h-4 text-fuchsia-300 shrink-0" />
                        )}
                        <h4 className="font-display text-sm font-extrabold text-white truncate">{letter.title}</h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDelete(letter.id)}
                        className="p-1.5 rounded-lg text-indigo-300 hover:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                        aria-label="Delete letter"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="text-[11px] text-indigo-200/80">
                      {letter.moodTrigger === 'date' && letter.unlockDate
                        ? isAr
                          ? `مجدولة ليوم ${letter.unlockDate}`
                          : `Scheduled for ${letter.unlockDate}`
                        : letter.moodTrigger === 'exam'
                          ? isAr
                            ? 'رسالة قبل الامتحان'
                            : 'Pre-Exam Boost'
                          : isAr
                            ? 'تُفتح وقت الضغط'
                            : 'Open When Stressed'}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={openingId === letter.id}
                    onClick={() => handleOpenLetter(letter, letter.isSealed)}
                    className={`w-full min-h-[40px] rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                      letter.isSealed
                        ? 'bg-amber-500/20 border border-amber-300/40 text-amber-200 hover:bg-amber-500/30'
                        : 'bg-white/10 hover:bg-white/20 text-white'
                    }`}
                  >
                    {openingId === letter.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <MailOpen className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {letter.isSealed
                        ? isAr
                          ? 'فتح مبكر للدعم'
                          : 'Open Early for Comfort'
                        : isAr
                          ? 'اقرأ الرسالة'
                          : 'Read Letter'}
                    </span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
