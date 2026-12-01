import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarPlus,
  CheckCircle2,
  Feather,
  Loader2,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { playSfx } from '../../utils/soundEngine';
import { DashboardSnapshot, Language, MicroStepSuggestion, SubjectItem } from '../../types';

interface WorryShredderPanelProps {
  lang: Language;
  subjects?: SubjectItem[];
  onRefreshSnapshot?: (next: DashboardSnapshot) => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  color: string;
}

export const WorryShredderPanel: React.FC<WorryShredderPanelProps> = ({
  lang,
  subjects = [],
  onRefreshSnapshot,
}) => {
  const isAr = lang === 'ar';

  // Left: Cosmic Worry Dissolver Canvas (zero persistence for privacy)
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const animRef = useRef<number | null>(null);

  const [worryInput, setWorryInput] = useState('');
  const [releasedCount, setReleasedCount] = useState(0);
  const [justReleasedMsg, setJustReleasedMsg] = useState(false);

  // Right: Mountain-to-Microsteps Breaker
  const [mountainInput, setMountainInput] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(subjects[0]?.id ? String(subjects[0].id) : '');
  const [steps, setSteps] = useState<MicroStepSuggestion[]>([]);
  const [breaking, setBreaking] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const renderFrame = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const list = particlesRef.current;
      for (let i = list.length - 1; i >= 0; i--) {
        const p = list[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vy -= 0.03; // gentle upward cosmic lift
        p.alpha -= 0.012;
        if (p.alpha <= 0) {
          list.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      if (list.length > 0) {
        animRef.current = requestAnimationFrame(renderFrame);
      } else {
        animRef.current = null;
      }
    };

    if (particlesRef.current.length > 0 && !animRef.current) {
      animRef.current = requestAnimationFrame(renderFrame);
    }

    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
      animRef.current = null;
    };
  }, [releasedCount]);

  const handleReleaseToCosmos = () => {
    if (!worryInput.trim()) return;
    const canvas = canvasRef.current;
    const colors = ['#38BDF8', '#C084FC', '#FDE68A', '#F472B6', '#6EE7B7'];
    if (canvas) {
      const w = canvas.width;
      const h = canvas.height;
      for (let i = 0; i < 65; i++) {
        particlesRef.current.push({
          x: w * (0.2 + Math.random() * 0.6),
          y: h * (0.45 + Math.random() * 0.3),
          vx: (Math.random() - 0.5) * 3.2,
          vy: -(0.6 + Math.random() * 2.5),
          radius: 1.5 + Math.random() * 3,
          alpha: 1,
          color: colors[i % colors.length],
        });
      }
    }
    setWorryInput('');
    setReleasedCount((c) => c + 1);
    playSfx('shred');
    setJustReleasedMsg(true);
    setTimeout(() => setJustReleasedMsg(false), 4500);
  };

  const handleBreakMountain = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetText = mountainInput.trim() || worryInput.trim();
    if (!targetText || breaking) return;
    setBreaking(true);
    setError(null);
    setStatusMsg(null);
    playSfx('aiSend');
    try {
      const res = await apiRequest<{ steps: MicroStepSuggestion[] }>('/api/creative/destress/micro-steps', {
        method: 'POST',
        body: JSON.stringify({
          worryText: targetText,
          subjectId: selectedSubjectId ? Number(selectedSubjectId) : null,
          language: lang,
          addToPlan: false,
        }),
      });
      setSteps(res.steps || []);
      playSfx('aiReady');
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setBreaking(false);
    }
  };

  const handleAddStepsToToday = async () => {
    if (steps.length === 0 || scheduling) return;
    setScheduling(true);
    setError(null);
    try {
      const res = await apiRequest<{ addedCount: number; snapshot: DashboardSnapshot }>(
        '/api/creative/destress/schedule',
        {
          method: 'POST',
          body: JSON.stringify({
            steps,
            subjectId: selectedSubjectId ? Number(selectedSubjectId) : null,
          }),
        }
      );
      if (res.snapshot && onRefreshSnapshot) onRefreshSnapshot(res.snapshot);
      playSfx('success');
      setStatusMsg(
        isAr
          ? `✅ تم إضافة ${res.addedCount} خطوات هادئة إلى خطتك النهارده!`
          : `✅ Added ${res.addedCount} calm micro-steps to today's plan!`
      );
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setScheduling(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-gradient-to-r from-[#0F766E]/80 via-[#1E3A8A]/90 to-[#181343]/95 border border-cyan-300/30 p-5 shadow-xl space-y-1.5">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-400/20 border border-cyan-300/35 text-xs font-extrabold text-cyan-200">
          <Feather className="w-3.5 h-3.5" />
          <span>{isAr ? 'مفرمة القلق الكونية + تفتيت الضغط لـ 3 خطوات' : 'Cosmic Worry Dissolver + 3-Step Mountain Breaker'}</span>
        </div>
        <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
          {isAr ? 'فضّي دماغك من التوتر، وحوّل الجبل لـ 3 خطوات صغيرة' : 'Dissolve Overwhelm into Starlight & 3 Tiny 10-Min Wins'}
        </h2>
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        {/* Left: Cosmic Worry Dissolver (Privacy-first Canvas) */}
        <div className="relative rounded-3xl bg-[#130E38]/95 border border-violet-300/25 p-5 shadow-xl overflow-hidden flex flex-col justify-between gap-4">
          <canvas
            ref={canvasRef}
            width={480}
            height={280}
            className="pointer-events-none absolute inset-0 w-full h-full"
          />

          <div className="relative z-10 space-y-2">
            <h3 className="font-display text-base font-extrabold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>{isAr ? '1. أطلق الفكرة المقلقة للسماء' : '1. Release the Anxious Thought'}</span>
            </h3>
            <p className="text-xs text-indigo-200/85 leading-relaxed">
              {isAr
                ? 'اكتب اللي موترك هنا — لن يُحفظ في أي قاعدة بيانات، وبضغطة واحدة هيتفتت لنجوم خفيفة وتتنفس براحة.'
                : 'Type whatever is weighing on you. Nothing is stored — tap release to dissolve it into cosmic stardust.'}
            </p>
          </div>

          <div className="relative z-10 space-y-3">
            <textarea
              rows={4}
              value={worryInput}
              onChange={(e) => setWorryInput(e.target.value)}
              placeholder={
                isAr
                  ? 'مثال: حاسس إني متأخر في الفيزياء وخايف ما ألحقش أراجع...'
                  : 'e.g., I feel overwhelmed by how much calculus is left...'
              }
              className="w-full px-4 py-3 rounded-2xl bg-[#0B0823]/90 border border-white/15 text-xs sm:text-sm text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-cyan-400 resize-none"
            />

            {justReleasedMsg && (
              <div className="p-3 rounded-xl bg-cyan-500/20 border border-cyan-300/40 text-xs font-bold text-cyan-100 text-center">
                {isAr
                  ? 'خلاص، أطلقتها للسماء... خد نفس عميق وابدأ صفحة هادية.'
                  : 'Released into the cosmos — take one slow breath.'}
              </div>
            )}

            <button
              type="button"
              disabled={!worryInput.trim()}
              onClick={handleReleaseToCosmos}
              className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#8B5CF6] via-[#EC4899] to-[#38BDF8] hover:brightness-110 text-xs sm:text-sm font-extrabold text-white shadow-lg inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
            >
              <Feather className="w-4 h-4" />
              <span>{isAr ? 'أطلق التوتر للسماء' : 'Dissolve Into Starlight'}</span>
            </button>
          </div>
        </div>

        {/* Right: Mountain-to-Microsteps Breaker */}
        <div className="rounded-3xl bg-[#181343]/95 border border-cyan-300/25 p-5 shadow-xl flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <h3 className="font-display text-base font-extrabold text-white flex items-center gap-2">
              <Wand2 className="w-4 h-4 text-cyan-300" />
              <span>{isAr ? '2. فتّت الدرس التقيل لـ 3 خطوات بسيطة' : '2. Break Any Scary Topic Into 3 Micro-Wins'}</span>
            </h3>

            <form onSubmit={handleBreakMountain} className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  value={mountainInput}
                  onChange={(e) => setMountainInput(e.target.value)}
                  placeholder={isAr ? 'اسم الفصل أو الموضوع اللي مضايقك...' : 'Topic / Chapter name...'}
                  className="sm:col-span-2 px-3.5 py-2.5 rounded-xl bg-[#0D0A2B] border border-white/15 text-xs sm:text-sm text-white placeholder:text-indigo-300/50"
                />
                <select
                  value={selectedSubjectId}
                  onChange={(e) => setSelectedSubjectId(e.target.value)}
                  className="px-3 py-2.5 rounded-xl bg-[#0D0A2B] border border-white/15 text-xs text-white"
                >
                  <option value="">{isAr ? 'المادة (اختياري)' : 'Subject'}</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {isAr ? s.name_ar || s.name : s.name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={breaking || (!mountainInput.trim() && !worryInput.trim())}
                className="w-full min-h-[42px] rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-500 hover:brightness-110 text-xs font-extrabold text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {breaking ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                <span>{isAr ? 'حوّله لـ 3 خطوات هادية (10-15 دقيقة)' : 'Shrink Into 3 Gentle Steps'}</span>
              </button>
            </form>
          </div>

          {steps.length > 0 ? (
            <div className="space-y-2.5 pt-2 border-t border-white/10">
              {steps.map((st, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-2xl bg-[#100C2E] border border-cyan-300/20 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-white">
                      {idx + 1}. {st.title}
                    </span>
                    <span className="text-[10.5px] font-mono font-bold px-2 py-0.5 rounded-lg bg-cyan-500/20 text-cyan-200 shrink-0 tabular-nums">
                      {st.durationMinutes}m
                    </span>
                  </div>
                  <p className="text-[11px] text-indigo-200/80">{st.calmNote}</p>
                </div>
              ))}

              <button
                type="button"
                disabled={scheduling}
                onClick={handleAddStepsToToday}
                className="w-full min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-extrabold text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55"
              >
                {scheduling ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarPlus className="w-4 h-4" />}
                <span>{isAr ? 'أضف الـ 3 خطوات لجدول النهارده' : 'Schedule All 3 in Today’s Plan'}</span>
              </button>
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10 text-xs text-indigo-200/80 text-center">
              {isAr
                ? 'هتظهر هنا 3 خطوات صغيرة ومش مرعبة، تقدر تضيفها لجدول النهارده بضغطة واحدة.'
                : '3 tiny 10-minute steps will appear here — ready to add to today’s study plan with 1 click.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
