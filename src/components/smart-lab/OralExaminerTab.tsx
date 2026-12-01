import React, { useEffect, useRef, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Volume2,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { DashboardSnapshot, Language, SubjectItem } from '../../types';
import { playAiVoice, playSfx, stopAiVoice } from '../../utils/soundEngine';

interface OralExaminerTabProps {
  lang: Language;
  subjects: SubjectItem[];
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
}

interface OralSession {
  id: number;
  subjectId: number | null;
  topic: string;
  difficulty: string;
  question: string;
  transcript: string;
  score: number;
  coveredPoints: string[];
  missingPoints: string[];
  feedback: string;
  followUpQuestion: string;
  createdAt?: string;
}

type SpeechRecInstance = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

export const OralExaminerTab: React.FC<OralExaminerTabProps> = ({
  lang,
  subjects,
  onRefreshSnapshot,
}) => {
  const isAr = lang === 'ar';
  const [topic, setTopic] = useState('');
  const [subjectId, setSubjectId] = useState<string>('');
  const [difficulty, setDifficulty] = useState<'easy' | 'standard' | 'boss'>('standard');
  const [question, setQuestion] = useState<string>('');
  const [expectedHint, setExpectedHint] = useState<string>('');
  const [transcript, setTranscript] = useState<string>('');
  const [listening, setListening] = useState<boolean>(false);
  const [asking, setAsking] = useState<boolean>(false);
  const [evaluating, setEvaluating] = useState<boolean>(false);
  const [result, setResult] = useState<OralSession | null>(null);
  const [history, setHistory] = useState<OralSession[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const recRef = useRef<SpeechRecInstance | null>(null);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown })
        .SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
    );

  useEffect(() => {
    apiRequest<{ sessions: OralSession[] }>('/api/creative/oral-exam')
      .then((res) => setHistory(res.sessions || []))
      .catch(() => {});
    return () => {
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
      stopAiVoice();
    };
  }, []);

  const handleAskQuestion = async (overrideTopic?: string) => {
    const activeTopic = (overrideTopic ?? topic).trim();
    if (activeTopic.length < 2) {
      setErrorMsg(isAr ? 'اكتب اسم الدرس أو المفهوم أولاً.' : 'Enter a topic or concept first.');
      return;
    }
    setErrorMsg(null);
    setAsking(true);
    setResult(null);
    playSfx('aiSend');
    try {
      const res = await apiRequest<{ question: string; expectedHint: string }>('/api/creative/oral-exam/ask', {
        method: 'POST',
        body: JSON.stringify({
          topic: activeTopic,
          subjectId: subjectId ? Number(subjectId) : null,
          difficulty,
          lang,
        }),
      });
      setQuestion(res.question);
      setExpectedHint(res.expectedHint);
      playSfx('aiReady');
      playAiVoice(res.question, lang, { id: 'oral-question-voice', force: true }).catch(() => {});
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
      playSfx('error');
    } finally {
      setAsking(false);
    }
  };

  const toggleMic = () => {
    if (!speechSupported) {
      setErrorMsg(
        isAr
          ? 'المتصفح لا يدعم التسجيل الصوتي المباشر، يمكنك كتابة إجابتك في الصندوق بالأسفل.'
          : 'Live speech recognition is unavailable in this browser; type your answer below.'
      );
      return;
    }
    if (listening) {
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      playSfx('toggleOff');
      return;
    }

    setErrorMsg(null);
    stopAiVoice();
    const SpeechRecCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecInstance }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecInstance }).webkitSpeechRecognition;
    if (!SpeechRecCtor) return;

    try {
      const rec = new SpeechRecCtor();
      rec.lang = isAr ? 'ar-EG' : 'en-US';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (ev) => {
        const parts: string[] = [];
        for (let i = 0; i < ev.results.length; i++) {
          const item = ev.results[i]?.[0];
          if (item?.transcript) parts.push(item.transcript);
        }
        setTranscript(parts.join(' ').trim());
      };
      rec.onerror = () => {
        setListening(false);
      };
      rec.onend = () => {
        setListening(false);
      };
      recRef.current = rec;
      rec.start();
      setListening(true);
      playSfx('toggleOn');
    } catch {
      setListening(false);
    }
  };

  const handleEvaluate = async () => {
    if (transcript.trim().length < 6) {
      setErrorMsg(
        isAr
          ? 'سجّل إجابتك بالمايك أو اكتب جملة قصيرة ليتم تقييمها.'
          : 'Speak into the mic or type a short explanation to evaluate.'
      );
      return;
    }
    if (listening) {
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
    }
    setErrorMsg(null);
    setEvaluating(true);
    playSfx('aiSend');

    try {
      const res = await apiRequest<{
        session: OralSession;
        xpAwarded: number;
        snapshot: DashboardSnapshot;
      }>('/api/creative/oral-exam/evaluate', {
        method: 'POST',
        body: JSON.stringify({
          topic: topic.trim() || (isAr ? 'مفهوم دراسي' : 'Study Concept'),
          question: question || topic,
          transcript: transcript.trim(),
          difficulty,
          subjectId: subjectId ? Number(subjectId) : null,
          lang,
        }),
      });
      setResult(res.session);
      setHistory((prev) => [res.session, ...prev.slice(0, 14)]);
      onRefreshSnapshot(res.snapshot);
      playSfx(res.session.score >= 75 ? 'xp' : 'success');
      playAiVoice(res.session.feedback, lang, { id: 'oral-feedback-voice', force: true }).catch(() => {});
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
      playSfx('error');
    } finally {
      setEvaluating(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left/Main Oral Exam Arena (8 cols) */}
      <div className="lg:col-span-8 space-y-4">
        <div className="rounded-3xl bg-[#16113D] border border-violet-300/25 p-5 sm:p-6 space-y-4 shadow-xl">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-fuchsia-500/20 border border-fuchsia-300/35 text-[11px] font-extrabold text-fuchsia-200 mb-2">
                <Mic className="w-3.5 h-3.5" />
                <span>{isAr ? 'تحدي اللجنة الشفهي التفاعلي' : 'Live AI Oral Defense Arena'}</span>
              </span>
              <h2 className="font-display text-lg sm:text-xl font-black text-white">
                {isAr ? 'اختبر فهمك بصوتك أمام المُمتحِن الذكي' : 'Defend Your Answer Out Loud to the AI Examiner'}
              </h2>
              <p className="text-xs text-indigo-200/85 mt-1">
                {isAr
                  ? 'المُمتحِن يسألك بصوت واضح، وإنت تجاوب بالمايك أو الكتابة، فيحلل فهمك ويطلع النقط اللي نسيتها فوراً.'
                  : 'The AI examiner asks out loud, listens to your explanation, grades conceptual depth, and highlights gaps.'}
              </p>
            </div>
          </div>

          {/* Setup Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              type="text"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={isAr ? 'اكتب الدرس أو المفهوم (مثلاً: التنفس الخلوي / قانون أوم)...' : 'Enter lesson or concept (e.g., Photosynthesis / Ohm Law)...'}
              className="sm:col-span-6 rounded-xl bg-[#0D0A2B] border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder:text-indigo-200/50 focus:outline-none focus:border-cyan-400"
            />
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="sm:col-span-3 rounded-xl bg-[#0D0A2B] border border-white/15 px-3 py-2.5 text-xs text-white focus:outline-none focus:border-cyan-400"
            >
              <option value="">{isAr ? 'كل المواد' : 'Any Subject'}</option>
              {subjects.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {isAr ? s.name_ar : s.name}
                </option>
              ))}
            </select>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as 'easy' | 'standard' | 'boss')}
              className="sm:col-span-3 rounded-xl bg-[#0D0A2B] border border-white/15 px-3 py-2.5 text-xs text-white focus:outline-none focus:border-cyan-400"
            >
              <option value="easy">{isAr ? 'مستوى ميسّر' : 'Warm-Up'}</option>
              <option value="standard">{isAr ? 'مستوى الامتحان' : 'Exam Level'}</option>
              <option value="boss">{isAr ? 'تحدي اللجنة 🔥' : 'Panel Boss 🔥'}</option>
            </select>
          </div>

          {/* Quick Demo Topics + Ask Button */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(isAr
                ? ['البناء الضوئي', 'قانون نيوتن الثاني', 'الذكاء الاصطناعي التوليدي']
                : ['Cellular Respiration', 'Newton Second Law', 'Neural Networks']
              ).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setTopic(preset);
                    playSfx('tap');
                  }}
                  className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-[11px] font-bold text-indigo-100 cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => handleAskQuestion()}
              disabled={asking}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] hover:brightness-110 text-xs font-extrabold text-white shadow-lg cursor-pointer disabled:opacity-60"
            >
              {asking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Volume2 className="w-4 h-4" />}
              <span>{isAr ? 'اسألني بصوتك الآن' : 'Ask Me Out Loud'}</span>
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-rose-500/20 border border-rose-400/40 px-3.5 py-2.5 text-xs text-rose-100 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Question Stage */}
          {question && (
            <div className="rounded-2xl bg-gradient-to-br from-[#231B60] to-[#171244] border border-cyan-300/35 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-extrabold text-cyan-300">
                  {isAr ? 'سؤال اللجنة الشفهي:' : 'Examiner Question:'}
                </span>
                <button
                  type="button"
                  onClick={() => playAiVoice(question, lang, { id: 'oral-question-replay', force: true })}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 hover:bg-white/25 text-[11px] font-bold text-white cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5 text-amber-300" />
                  <span>{isAr ? 'إعادة سماع السؤال' : 'Replay Voice'}</span>
                </button>
              </div>
              <p className="text-sm sm:text-base font-extrabold text-white leading-relaxed">{question}</p>
              {expectedHint && (
                <p className="text-[11px] text-indigo-200/85">
                  💡 {expectedHint}
                </p>
              )}
            </div>
          )}

          {/* Mic + Transcript Answer Box */}
          <div className="rounded-2xl bg-[#0F0C2E] border border-white/15 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={toggleMic}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-extrabold cursor-pointer transition-all ${
                  listening
                    ? 'bg-rose-500 text-white shadow-[0_0_20px_rgba(244,63,94,0.6)] animate-pulse'
                    : 'bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200'
                }`}
              >
                {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                <span>
                  {listening
                    ? isAr
                      ? 'جاري الاستماع لإجابتك... اضغط للإيقاف'
                      : 'Listening... Click to Stop'
                    : isAr
                    ? 'اضغط وتكلّم إجابتك بالمايك'
                    : 'Tap Mic & Speak Answer'}
                </span>
              </button>

              <span className="text-[11px] text-indigo-200/70">
                {isAr ? 'أو عدّل النص مباشرة قبل التقييم' : 'Or type / edit transcript below'}
              </span>
            </div>

            <textarea
              rows={3}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder={
                isAr
                  ? 'إجابتك ستظهر هنا تلقائياً أثناء الكلام، أو يمكنك كتابتها مباشرة...'
                  : 'Your spoken answer appears here automatically, or type your explanation...'
              }
              className="w-full rounded-xl bg-[#16113D] border border-white/15 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-violet-400"
            />

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleEvaluate}
                disabled={evaluating}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-amber-400 hover:bg-amber-300 text-[#1E1B4B] text-xs font-extrabold shadow-lg cursor-pointer disabled:opacity-60"
              >
                {evaluating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{isAr ? 'قيّم إجابتي الشفهية (+XP)' : 'Grade My Oral Defense (+XP)'}</span>
              </button>
            </div>
          </div>

          {/* Evaluation Result Card */}
          {result && (
            <div className="rounded-3xl bg-gradient-to-br from-[#1C1650] to-[#130E3A] border border-emerald-400/35 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-400 to-cyan-500 text-[#0F0B2D] font-mono text-xl font-black flex items-center justify-center shadow-lg">
                    {result.score}%
                  </div>
                  <div>
                    <div className="text-sm font-black text-white">
                      {result.score >= 85
                        ? isAr
                          ? 'إقناع متميز أمام اللجنة!'
                          : 'Panel-Ready Defense!'
                        : isAr
                        ? 'إجابة جيدة — قريبة من الامتياز'
                        : 'Solid Defense — Almost Mastery'}
                    </div>
                    <div className="text-xs text-emerald-300 font-bold flex items-center gap-1 mt-0.5">
                      <Award className="w-3.5 h-3.5" />
                      <span>{isAr ? 'تمت إضافة نقاط خبرة إلى رصيدك' : 'XP rewarded to your profile'}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => playAiVoice(result.feedback, lang, { id: 'oral-feedback-replay', force: true })}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 text-xs font-bold text-white cursor-pointer"
                >
                  <Volume2 className="w-3.5 h-3.5 text-cyan-300" />
                  <span>{isAr ? 'اسمع التقييم' : 'Hear Feedback'}</span>
                </button>
              </div>

              <p className="text-xs sm:text-sm text-indigo-50 leading-relaxed bg-white/10 rounded-xl p-3">
                {result.feedback}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/30 p-3.5 space-y-1.5">
                  <div className="text-xs font-extrabold text-emerald-300">
                    {isAr ? 'نقاط قوية غطّيتها:' : 'Strengths Covered:'}
                  </div>
                  {result.coveredPoints.map((pt, i) => (
                    <div key={i} className="text-xs text-emerald-50 flex items-start gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300 shrink-0 mt-0.5" />
                      <span>{pt}</span>
                    </div>
                  ))}
                </div>

                <div className="rounded-2xl bg-amber-500/15 border border-amber-400/30 p-3.5 space-y-1.5">
                  <div className="text-xs font-extrabold text-amber-300">
                    {isAr ? 'نقاط تُكمل الدرجة النهائية:' : 'Gaps to Tighten:'}
                  </div>
                  {result.missingPoints.map((pt, i) => (
                    <div key={i} className="text-xs text-amber-50 flex items-start gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                      <span>{pt}</span>
                    </div>
                  ))}
                </div>
              </div>

              {result.followUpQuestion && (
                <div className="rounded-2xl bg-violet-500/15 border border-violet-300/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-indigo-100 font-semibold flex-1">{result.followUpQuestion}</div>
                  <button
                    type="button"
                    onClick={() => {
                      setQuestion(result.followUpQuestion);
                      setTranscript('');
                      setResult(null);
                      playAiVoice(result.followUpQuestion, lang, { id: 'oral-followup', force: true }).catch(() => {});
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-violet-500 hover:bg-violet-400 text-xs font-extrabold text-white cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{isAr ? 'جاوب سؤال المتابعة' : 'Answer Follow-Up'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right Sidebar: Recent Oral Defense History (4 cols) */}
      <div className="lg:col-span-4 space-y-3">
        <div className="rounded-3xl bg-[#16113D] border border-violet-300/25 p-4 space-y-3">
          <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-300" />
            <span>{isAr ? 'سجل امتحاناتك الشفهية' : 'Recent Oral Defenses'}</span>
          </h3>
          {history.length === 0 ? (
            <p className="text-xs text-indigo-200/70 py-4 text-center">
              {isAr
                ? 'ابدأ أول اختبار شفهي بالمايك الآن وسيتم حفظ نتيجتك هنا.'
                : 'Complete your first oral defense to build your track record.'}
            </p>
          ) : (
            <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
              {history.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setTopic(s.topic);
                    setQuestion(s.question);
                    setTranscript(s.transcript);
                    setResult(s);
                    playSfx('tap');
                  }}
                  className="w-full text-start rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 p-3 space-y-1 cursor-pointer transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-white truncate">{s.topic}</span>
                    <span className="font-mono text-xs font-black text-emerald-300">{s.score}%</span>
                  </div>
                  <p className="text-[11px] text-indigo-200/75 line-clamp-2">{s.feedback}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
