import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { DashboardSnapshot, FeynmanSessionItem, Language, MaterialItem, SubjectItem } from '../../types';
import {
  createVoiceDictation,
  isVoiceInputSupported,
  stopTts,
} from '../../utils/speechAndAudio';
import { getSoundPreferences, playAiVoice, playSfx } from '../../utils/soundEngine';
import { SpeakAiButton } from '../SpeakAiButton';

interface FeynmanStudioTabProps {
  lang: Language;
  subjects: SubjectItem[];
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
}

function parseListSafe(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export const FeynmanStudioTab: React.FC<FeynmanStudioTabProps> = ({
  lang,
  subjects,
  onRefreshSnapshot,
}) => {
  const isAr = lang === 'ar';
  const [topicTitle, setTopicTitle] = useState('');
  const [explanation, setExplanation] = useState('');
  const [referenceNotes, setReferenceNotes] = useState('');
  const [subjectId, setSubjectId] = useState<string>('');
  const [materialId, setMaterialId] = useState<string>('');
  const [materials, setMaterials] = useState<MaterialItem[]>([]);
  const [sessions, setSessions] = useState<FeynmanSessionItem[]>([]);
  const [activeSession, setActiveSession] = useState<FeynmanSessionItem | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [listening, setListening] = useState(false);
  const voiceRef = useRef<{ start: () => void; stop: () => void } | null>(null);

  const loadData = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const [sessRes, matRes] = await Promise.all([
        apiRequest<{ sessions: FeynmanSessionItem[] }>('/api/feynman/sessions'),
        apiRequest<{ materials: MaterialItem[] }>('/api/materials').catch(() => ({ materials: [] })),
      ]);
      setSessions(sessRes.sessions || []);
      setMaterials(matRes.materials || []);
      if (sessRes.sessions?.length > 0 && !activeSession) {
        setActiveSession(sessRes.sessions[0]);
      }
    } catch {
      // ignore non-fatal history load
    } finally {
      setLoadingHistory(false);
    }
  }, [activeSession]);

  useEffect(() => {
    loadData();
    return () => {
      voiceRef.current?.stop();
      stopTts();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleToggleVoiceInput = () => {
    if (listening) {
      voiceRef.current?.stop();
      setListening(false);
      return;
    }
    const controller = createVoiceDictation(lang, {
      onTranscript: (text) => {
        setExplanation((prev) => (prev ? `${prev.trim()} ${text}` : text));
      },
      onEnd: () => setListening(false),
      onError: () => {
        setListening(false);
        setError(
          isAr
            ? 'تعذر الوصول للميكروفون في هذا المتصفح. يمكنك الكتابة مباشرة.'
            : 'Microphone dictation unavailable here. You can type your explanation directly.'
        );
      },
    });
    if (!controller) return;
    voiceRef.current = controller;
    setError(null);
    setListening(true);
    controller.start();
  };

  const handleEvaluate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    playSfx('aiSend');
    try {
      const res = await apiRequest<{
        session: FeynmanSessionItem;
        xpAwarded: number;
        snapshot: DashboardSnapshot;
      }>('/api/feynman/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          topicTitle,
          explanation,
          referenceNotes: referenceNotes.trim() || undefined,
          subjectId: subjectId ? Number(subjectId) : null,
          materialId: materialId ? Number(materialId) : null,
          language: lang,
        }),
      });
      setActiveSession(res.session);
      setSessions((prev) => [res.session, ...prev]);
      onRefreshSnapshot(res.snapshot);
      playSfx('xp');
      if (getSoundPreferences().autoSpeakAi && res.session.coach_feedback) {
        playAiVoice(res.session.coach_feedback, lang, { id: `feynman-${res.session.id}` });
      }
      setTopicTitle('');
      setExplanation('');
      setReferenceNotes('');
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteSession = async (id: number) => {
    try {
      await apiRequest(`/api/feynman/${id}`, { method: 'DELETE' });
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (activeSession?.id === id) setActiveSession(null);
    } catch {
      // ignore
    }
  };

  const activeCovered = activeSession ? parseListSafe(activeSession.covered_points_json) : [];
  const activeMissing = activeSession ? parseListSafe(activeSession.missing_points_json) : [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Left/Top: Input Studio */}
      <form
        onSubmit={handleEvaluate}
        className="lg:col-span-6 rounded-3xl bg-[#181343]/90 border border-violet-300/25 p-5 shadow-xl space-y-4"
      >
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-extrabold text-white">
              {isAr ? 'اشرح المعلومة بطريقتك (تقنية فاينمان)' : 'Explain-It-Back Studio (Feynman Technique)'}
            </h2>
            <button
              type="button"
              onClick={() => {
                setTopicTitle(isAr ? 'قانون نيوتن الثاني' : "Newton's Second Law");
                setExplanation(
                  isAr
                    ? 'قانون نيوتن الثاني يعني إن القوة بتساوي الكتلة مضروبة في العجلة، يعني كل ما نزود القوة تزيد سرعة تسارع الجسم، زي مثلاً لما تزق عربية فاضية بسهولة غير لما تزق عربية تقيلة.'
                    : 'Newton second law means force equals mass times acceleration, because heavier objects need more push to speed up, like pushing a full cart vs an empty one.'
                );
              }}
              className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-300/35 text-[11px] font-bold text-cyan-100 cursor-pointer"
            >
              {isAr ? 'ملء مثال للتجربة' : 'Fill Sample'}
            </button>
          </div>
          <p className="text-xs text-indigo-200/85 leading-relaxed">
            {isAr
              ? 'يحلل المعلم الذكي شرحك بناءً على: (1) وضوح التسلسل وبساطة التعبير، (2) ذكر السبب أو مثال عملي، (3) مطابقة المفاهيم مع ملفك أو الفقرة المرجعية.'
              : 'Our AI coach scores your explanation on: (1) clarity & simplicity in your own words, (2) causal reasoning or concrete examples, and (3) concept accuracy against your linked material.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-indigo-200 mb-1">
              {isAr ? 'المادة (اختياري)' : 'Subject (Optional)'}
            </label>
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#0F0B2E] border border-white/15 text-xs text-white"
            >
              <option value="">{isAr ? 'مفهوم عام' : 'General Topic'}</option>
              {subjects.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {isAr ? s.name_ar || s.name : s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-indigo-200 mb-1">
              {isAr ? 'ربط بملف مرفوع (اختياري)' : 'Ground on Material (Optional)'}
            </label>
            <select
              value={materialId}
              onChange={(e) => setMaterialId(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl bg-[#0F0B2E] border border-white/15 text-xs text-white"
            >
              <option value="">{isAr ? 'بدون ربط بملف محدد' : 'No specific file'}</option>
              {materials.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {m.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-indigo-200 mb-1">
            {isAr ? 'اسم الدرس أو المفهوم' : 'Concept or Lesson Title'}
          </label>
          <input
            type="text"
            value={topicTitle}
            onChange={(e) => setTopicTitle(e.target.value)}
            placeholder={isAr ? 'مثال: قانون نيوتن الثاني أو البناء الضوئي' : 'e.g., Newton Second Law or Photosynthesis'}
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#0F0B2E] border border-white/15 text-sm text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-cyan-400"
            required
          />
        </div>

        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label className="text-xs font-bold text-indigo-200">
              {isAr ? 'شرحك البسيط للمفهوم' : 'Your Simple Explanation'}
            </label>
            {isVoiceInputSupported() && (
              <button
                type="button"
                onClick={handleToggleVoiceInput}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                  listening
                    ? 'bg-rose-500/30 border border-rose-400 text-rose-100'
                    : 'bg-white/10 hover:bg-white/15 text-cyan-200'
                }`}
              >
                {listening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>{listening ? (isAr ? 'إيقاف الإملاء' : 'Stop Mic') : isAr ? 'اشرح بالصوت' : 'Dictate'}</span>
              </button>
            )}
          </div>
          <textarea
            rows={5}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder={
              isAr
                ? 'اكتب أو أمْلِ شرحك هنا بأسلوب سهل مع ذكر السبب أو مثال من الواقع...'
                : 'Explain it here as if teaching a friend, including why it happens or a real example...'
            }
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#0F0B2E] border border-white/15 text-sm text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-cyan-400"
            required
          />
        </div>

        <div>
          <label className="block text-[11px] font-bold text-indigo-200/85 mb-1">
            {isAr
              ? 'الصق فقرة من الكتاب نقيّم شرحك قصادها (اختياري — مفيد لو معندكش ملف مرفوع)'
              : 'Optional: Paste a textbook excerpt to check coverage against'}
          </label>
          <textarea
            rows={2}
            value={referenceNotes}
            onChange={(e) => setReferenceNotes(e.target.value)}
            placeholder={isAr ? 'اختياري: الصق نص الدرس المرجعي هنا...' : 'Optional reference notes...'}
            className="w-full px-3.5 py-2 rounded-xl bg-[#0F0B2E] border border-white/10 text-xs text-white placeholder:text-indigo-300/45 focus:outline-none focus:border-cyan-400"
          />
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#06B6D4] hover:brightness-110 text-sm font-extrabold text-white shadow-lg inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
        >
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          <span>{isAr ? 'قيّم فهمي واحفظ الجلسة (+25 XP)' : 'Evaluate My Understanding (+25 XP)'}</span>
        </button>
      </form>

      {/* Right/Bottom: Evaluation Report & History */}
      <div className="lg:col-span-6 space-y-4">
        {activeSession ? (
          <div className="rounded-3xl bg-[#181343]/90 border border-cyan-300/25 p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-cyan-300">
                  {isAr ? 'تحليل استوديو فاينمان' : 'Feynman Clarity Report'}
                </div>
                <h3 className="font-display text-lg font-extrabold text-white truncate">
                  {activeSession.topic_title}
                </h3>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <SpeakAiButton
                  id={`feynman-${activeSession.id}`}
                  text={activeSession.coach_feedback}
                  lang={lang}
                  compact
                  labelAr="اسمع التقييم"
                  labelEn="Listen Feedback"
                />
                <div className="px-3 py-1.5 rounded-xl bg-gradient-to-br from-emerald-500/25 to-cyan-500/25 border border-cyan-300/35 text-sm font-black text-white tabular-nums">
                  {activeSession.clarity_score}%
                </div>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-indigo-100 leading-relaxed bg-[#0F0B2E] border border-white/10 rounded-2xl p-3.5">
              {activeSession.coach_feedback}
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-2xl bg-emerald-500/10 border border-emerald-400/25 p-3 space-y-1.5">
                <div className="font-extrabold text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isAr ? 'نقاط شرحتها بنجاح' : 'What You Nailed'}</span>
                </div>
                {activeCovered.length === 0 ? (
                  <p className="text-indigo-200/75">{isAr ? 'تابع التبسيط وإضافة الأمثلة.' : 'Keep simplifying concepts.'}</p>
                ) : (
                  <ul className="space-y-1 text-indigo-100 list-disc ps-4">
                    {activeCovered.map((pt, i) => (
                      <li key={i}>{pt}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-2xl bg-amber-500/10 border border-amber-400/25 p-3 space-y-1.5">
                <div className="font-extrabold text-amber-300 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  <span>{isAr ? 'نقاط ترفع إتقانك' : 'Gaps to Strengthen'}</span>
                </div>
                {activeMissing.length === 0 ? (
                  <p className="text-emerald-200">{isAr ? 'تغطية شاملة وممتازة!' : 'Comprehensive coverage!'}</p>
                ) : (
                  <ul className="space-y-1 text-indigo-100 list-disc ps-4">
                    {activeMissing.map((pt, i) => (
                      <li key={i}>{pt}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-3xl bg-[#16113D]/80 border border-violet-300/20 p-6 text-center text-xs text-indigo-200/80">
            {isAr
              ? 'اكتب شرحك لأي درس على اليمين واضغط تقييم عشان يظهر تقرير الوضوح والفهم هنا.'
              : 'Submit your explanation to see your clarity breakdown and saved coaching report.'}
          </div>
        )}

        {/* Saved Sessions List */}
        <div className="rounded-3xl bg-[#16113D]/85 border border-white/10 p-4 space-y-2.5">
          <div className="text-xs font-extrabold text-indigo-200">
            {isAr ? 'جلسات فاينمان السابقة' : 'Saved Explanation History'}
          </div>
          {loadingHistory ? (
            <div className="py-4 text-center text-xs text-indigo-300">...</div>
          ) : sessions.length === 0 ? (
            <div className="py-4 text-center text-xs text-indigo-300/75">
              {isAr ? 'لا توجد جلسات محفوظة بعد.' : 'No saved sessions yet.'}
            </div>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {sessions.slice(0, 8).map((s) => (
                <div
                  key={s.id}
                  className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-colors ${
                    activeSession?.id === s.id
                      ? 'bg-violet-500/20 border-violet-300/40'
                      : 'bg-white/5 border-white/10 hover:bg-white/10'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveSession(s)}
                    className="flex-1 min-w-0 text-start cursor-pointer"
                  >
                    <div className="text-xs font-bold text-white truncate">{s.topic_title}</div>
                    <div className="text-[11px] text-indigo-200/70 truncate">{s.student_explanation}</div>
                  </button>
                  <span className="px-2 py-0.5 rounded-lg bg-cyan-500/20 text-cyan-200 text-[11px] font-bold tabular-nums shrink-0">
                    {s.clarity_score}%
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteSession(s.id)}
                    className="p-1 text-indigo-300/70 hover:text-rose-300 cursor-pointer shrink-0"
                    aria-label="Delete session"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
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
