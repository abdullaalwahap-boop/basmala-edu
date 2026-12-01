import React, { useEffect, useState } from 'react';
import { CheckCircle2, Pause, Play, RotateCcw, Sparkles, Square, Wind } from 'lucide-react';
import { Language } from '../../types';

interface RelaxBreatheFeatureProps {
  lang: Language;
  onCompleteActivity: (payload: {
    featureType: 'breathe';
    activityKey: string;
    titleAr: string;
    titleEn: string;
    durationSeconds: number;
  }) => Promise<void>;
}

type BreathePattern = 'calm_444' | 'deep_426';
type BreathPhase = 'ready' | 'inhale' | 'hold' | 'exhale' | 'done';

export const RelaxBreatheFeature: React.FC<RelaxBreatheFeatureProps> = ({ lang, onCompleteActivity }) => {
  const isAr = lang === 'ar';

  const [durationMins, setDurationMins] = useState<number>(2);
  const [pattern, setPattern] = useState<BreathePattern>('calm_444');
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [phase, setPhase] = useState<BreathPhase>('ready');
  const [phaseSecLeft, setPhaseSecLeft] = useState(4);
  const [totalSecLeft, setTotalSecLeft] = useState(durationMins * 60);
  const [cyclesDone, setCyclesDone] = useState(0);
  const [savingDone, setSavingDone] = useState(false);
  const [completedBanner, setCompletedBanner] = useState<string | null>(null);

  const durations =
    pattern === 'calm_444'
      ? { inhale: 4, hold: 4, exhale: 4 }
      : { inhale: 4, hold: 2, exhale: 6 };

  useEffect(() => {
    if (!running || paused) return;

    const timer = window.setInterval(() => {
      setTotalSecLeft((prevTotal) => {
        if (prevTotal <= 1) {
          setRunning(false);
          setPaused(false);
          setPhase('done');
          return 0;
        }
        return prevTotal - 1;
      });

      setPhaseSecLeft((prevPhase) => {
        if (prevPhase > 1) return prevPhase - 1;

        setPhase((current) => {
          if (current === 'inhale') {
            setPhaseSecLeft(durations.hold);
            return 'hold';
          }
          if (current === 'hold') {
            setPhaseSecLeft(durations.exhale);
            return 'exhale';
          }
          setCyclesDone((c) => c + 1);
          setPhaseSecLeft(durations.inhale);
          return 'inhale';
        });
        return 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [running, paused, durations.inhale, durations.hold, durations.exhale]);

  const finishAndLog = async (elapsedSecs: number) => {
    setRunning(false);
    setPaused(false);
    setPhase('done');
    if (elapsedSecs < 10) return;

    setSavingDone(true);
    try {
      await onCompleteActivity({
        featureType: 'breathe',
        activityKey: pattern,
        titleAr: `أكملت تمرين تنفس هادي (${Math.max(1, Math.round(elapsedSecs / 60))} د)`,
        titleEn: `Completed guided breathing (${Math.max(1, Math.round(elapsedSecs / 60))} min)`,
        durationSeconds: elapsedSecs,
      });
      setCompletedBanner(
        isAr
          ? 'عاش! دقيقة راحة وتنفس هادي بتجدد طاقتك وتصفّي بالك'
          : 'Nicely done! A calm breathing pause refreshes your mind'
      );
    } finally {
      setSavingDone(false);
    }
  };

  // Auto log when timer naturally hits zero
  useEffect(() => {
    if (phase === 'done' && totalSecLeft === 0 && !completedBanner && !savingDone) {
      void finishAndLog(durationMins * 60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, totalSecLeft]);

  const handleStart = () => {
    setCompletedBanner(null);
    setCyclesDone(0);
    setTotalSecLeft(durationMins * 60);
    setPhase('inhale');
    setPhaseSecLeft(durations.inhale);
    setPaused(false);
    setRunning(true);
  };

  const handleDurationChange = (mins: number) => {
    setRunning(false);
    setPaused(false);
    setPhase('ready');
    setCompletedBanner(null);
    setDurationMins(mins);
    setTotalSecLeft(mins * 60);
  };

  const phaseText =
    phase === 'inhale'
      ? isAr
        ? 'خد نفس عميق براحة...'
        : 'Breathe in gently...'
      : phase === 'hold'
        ? isAr
          ? 'اثبت ثواني بهدوء...'
          : 'Hold softly...'
        : phase === 'exhale'
          ? isAr
            ? 'طلّع النفس بهدوء...'
            : 'Breathe out slowly...'
          : phase === 'done'
            ? isAr
              ? 'خلصت التمرين براحة'
              : 'Session complete'
            : isAr
              ? 'جاهز تبدأ وقتك الهادي؟'
              : 'Ready for a calm pause?';

  const circleScale =
    phase === 'inhale'
      ? 'scale-125'
      : phase === 'hold'
        ? 'scale-125'
        : phase === 'exhale'
          ? 'scale-90'
          : 'scale-100';

  const mm = String(Math.floor(totalSecLeft / 60)).padStart(2, '0');
  const ss = String(totalSecLeft % 60).padStart(2, '0');

  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-[#161142]/90 border border-cyan-300/25 p-5 sm:p-7 shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-400/30 to-violet-500/30 border border-cyan-300/40 flex items-center justify-center">
              <Wind className="w-5 h-5 text-cyan-200" />
            </div>
            <div>
              <h2 className="font-display text-xl font-extrabold text-white">
                {isAr ? 'Relax & Breathe · استرخاء وتنفس هادي' : 'Relax & Breathe'}
              </h2>
              <p className="text-xs text-indigo-200/80">
                {isAr
                  ? 'امشي مع حركة الدائرة وخد دقيقة تريح أعصابك بدون أي استعجال.'
                  : 'Follow the calm circle rhythm and unwind at your own pace.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Pattern selector */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0F0B2E] border border-white/10">
              <button
                type="button"
                onClick={() => {
                  setPattern('calm_444');
                  if (!running) setPhase('ready');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  pattern === 'calm_444' ? 'bg-cyan-500/30 text-cyan-100 border border-cyan-300/40' : 'text-indigo-200'
                }`}
              >
                {isAr ? 'توازن 4-4-4' : 'Balance 4-4-4'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPattern('deep_426');
                  if (!running) setPhase('ready');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  pattern === 'deep_426' ? 'bg-cyan-500/30 text-cyan-100 border border-cyan-300/40' : 'text-indigo-200'
                }`}
              >
                {isAr ? 'هدوء عميق 4-2-6' : 'Deep Calm 4-2-6'}
              </button>
            </div>

            {/* Duration pills */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0F0B2E] border border-white/10">
              {[1, 2, 3, 5].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleDurationChange(m)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold tabular-nums cursor-pointer ${
                    durationMins === m ? 'bg-violet-600 text-white' : 'text-indigo-200 hover:bg-white/10'
                  }`}
                >
                  {isAr ? `${m} د` : `${m}m`}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Breathing Circle Stage */}
        <div className="py-10 flex flex-col items-center justify-center space-y-7">
          <div className="relative flex items-center justify-center w-64 h-64 sm:w-72 sm:h-72">
            {/* Soft outer ambient aura */}
            <div
              className={`absolute inset-4 rounded-full bg-gradient-to-br from-cyan-400/20 via-violet-500/20 to-indigo-500/15 blur-xl transition-transform duration-[2800ms] ease-in-out motion-reduce:transition-none ${circleScale}`}
            />
            <div
              className={`relative w-44 h-44 sm:w-48 sm:h-48 rounded-full border-2 border-cyan-300/55 bg-gradient-to-br from-[#232066] via-[#311F7A] to-[#172554] shadow-[0_0_55px_rgba(56,189,248,0.35)] flex flex-col items-center justify-center text-center px-4 transition-transform duration-[2800ms] ease-in-out motion-reduce:transition-none ${circleScale}`}
            >
              <div className="font-mono text-2xl sm:text-3xl font-extrabold text-cyan-200 tabular-nums">
                {running && !paused ? phaseSecLeft : `${mm}:${ss}`}
              </div>
              <div className="text-xs sm:text-sm font-bold text-white mt-1.5 leading-snug">{phaseText}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-indigo-200/85 tabular-nums">
            <span>
              {isAr ? `الوقت المتبقي: ${mm}:${ss}` : `Time remaining: ${mm}:${ss}`}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {isAr ? `الدورات المكتملة: ${cyclesDone}` : `Completed cycles: ${cyclesDone}`}
            </span>
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            {!running ? (
              <button
                type="button"
                onClick={handleStart}
                className="px-6 py-3 rounded-2xl bg-gradient-to-r from-[#06B6D4] via-[#6366F1] to-[#8B5CF6] hover:brightness-110 text-sm font-extrabold text-white shadow-[0_0_24px_rgba(56,189,248,0.4)] inline-flex items-center gap-2 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>{phase === 'done' ? (isAr ? 'ابدأ جولة تانية' : 'Start Another Round') : isAr ? 'ابدأ التمرين' : 'Start Breathing'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setPaused((p) => !p)}
                  className="px-5 py-2.5 rounded-2xl bg-violet-600 hover:bg-violet-500 text-sm font-bold text-white inline-flex items-center gap-2 cursor-pointer"
                >
                  {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                  <span>{paused ? (isAr ? 'كمّل' : 'Resume') : isAr ? 'إيقاف مؤقت' : 'Pause'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => finishAndLog(Math.max(15, durationMins * 60 - totalSecLeft))}
                  className="px-5 py-2.5 rounded-2xl bg-emerald-600/85 hover:bg-emerald-500 text-sm font-bold text-white inline-flex items-center gap-2 cursor-pointer"
                >
                  <Square className="w-4 h-4" />
                  <span>{isAr ? 'إنهاء وحفظ الراحة' : 'Finish & Save'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDurationChange(durationMins)}
                  className="px-4 py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-sm font-semibold text-indigo-100 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{isAr ? 'إعادة' : 'Reset'}</span>
                </button>
              </>
            )}
          </div>

          {completedBanner && (
            <div className="max-w-lg w-full p-4 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-100 text-sm font-bold flex items-center justify-center gap-2.5 text-center">
              <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0" />
              <span>{completedBanner}</span>
            </div>
          )}

          {!completedBanner && (
            <div className="flex items-center gap-2 text-xs text-indigo-300/75">
              <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
              <span>
                {isAr
                  ? 'نشاط استرخاء يومي لطيف — خد وقتك براحتك بدون أي ضغط.'
                  : 'Everyday gentle relaxation — take your time with zero pressure.'}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
