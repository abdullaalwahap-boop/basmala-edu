import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Atom,
  BookmarkPlus,
  CheckCircle2,
  FlaskConical,
  Pause,
  Play,
  RotateCcw,
  Sigma,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { Language, SubjectItem } from '../../types';

interface StemSimulationsTabProps {
  lang: Language;
  subjects: SubjectItem[];
}

type SimDomain = 'physics' | 'math' | 'chemistry';

export const StemSimulationsTab: React.FC<StemSimulationsTabProps> = ({ lang, subjects }) => {
  const isAr = lang === 'ar';
  const [domain, setDomain] = useState<SimDomain>('physics');
  const [savedBanner, setSavedBanner] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // ---------- 1. PHYSICS PENDULUM STATE ----------
  const [pendulumLength, setPendulumLength] = useState(1.6); // meters
  const [gravity, setGravity] = useState(9.81); // m/s^2
  const [initialAngleDeg, setInitialAngleDeg] = useState(28);
  const [pendulumPlaying, setPendulumPlaying] = useState(true);
  const [simTime, setSimTime] = useState(0);
  const lastFrameRef = useRef<number | null>(null);

  useEffect(() => {
    if (domain !== 'physics' || !pendulumPlaying) {
      lastFrameRef.current = null;
      return;
    }
    let rafId = 0;
    const step = (now: number) => {
      if (lastFrameRef.current !== null) {
        const dt = Math.min(0.05, (now - lastFrameRef.current) / 1000);
        setSimTime((t) => t + dt);
      }
      lastFrameRef.current = now;
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [domain, pendulumPlaying]);

  const omega = Math.sqrt(gravity / pendulumLength);
  const periodSec = (2 * Math.PI) / omega;
  const maxThetaRad = (initialAngleDeg * Math.PI) / 180;
  const currentThetaRad = maxThetaRad * Math.cos(omega * simTime);
  const currentOmega = -maxThetaRad * omega * Math.sin(omega * simTime);

  const potentialRatio = Math.pow(Math.sin(currentThetaRad) / Math.max(0.01, Math.sin(maxThetaRad)), 2);
  const kineticRatio = Math.max(0, 1 - potentialRatio);
  const pivotX = 180;
  const pivotY = 26;
  const ropePx = 70 + pendulumLength * 48;
  const bobX = pivotX + ropePx * Math.sin(currentThetaRad);
  const bobY = pivotY + ropePx * Math.cos(currentThetaRad);

  // ---------- 2. MATH FUNCTION EXPLORER STATE ----------
  const [coeffA, setCoeffA] = useState(1);
  const [coeffB, setCoeffB] = useState(0);
  const [coeffC, setCoeffC] = useState(-4);
  const [waveMode, setWaveMode] = useState<'quadratic' | 'trig'>('quadratic');

  const mathAnalysis = useMemo(() => {
    const pts: string[] = [];
    for (let px = 0; px <= 360; px += 4) {
      const xVal = (px - 180) / 24; // [-7.5, +7.5]
      const yVal =
        waveMode === 'quadratic'
          ? coeffA * xVal * xVal + coeffB * xVal + coeffC
          : coeffA * 2.5 * Math.sin((coeffB || 1) * xVal) + coeffC;
      const py = 130 - yVal * 18;
      if (py >= -20 && py <= 280) {
        pts.push(`${px},${py.toFixed(1)}`);
      }
    }

    const vertexX = coeffA !== 0 ? -coeffB / (2 * coeffA) : 0;
    const vertexY = coeffA * vertexX * vertexX + coeffB * vertexX + coeffC;
    const disc = coeffB * coeffB - 4 * coeffA * coeffC;
    let rootsLabel = isAr ? 'لا توجد جذور حقيقية' : 'No real roots';
    if (coeffA === 0) {
      rootsLabel = coeffB !== 0 ? `x = ${(-coeffC / coeffB).toFixed(2)}` : isAr ? 'دالة ثابتة' : 'Constant';
    } else if (disc > 0) {
      const r1 = ((-coeffB - Math.sqrt(disc)) / (2 * coeffA)).toFixed(2);
      const r2 = ((-coeffB + Math.sqrt(disc)) / (2 * coeffA)).toFixed(2);
      rootsLabel = `x₁ = ${r1}, x₂ = ${r2}`;
    } else if (Math.abs(disc) < 1e-6) {
      rootsLabel = `x = ${vertexX.toFixed(2)}`;
    }
    return { pathPoints: pts.join(' '), vertexX, vertexY, disc, rootsLabel };
  }, [coeffA, coeffB, coeffC, isAr, waveMode]);

  // ---------- 3. CHEMISTRY pH LAB STATE ----------
  const [phValue, setPhValue] = useState(7.0);
  const phState = useMemo(() => {
    if (phValue < 6.5) {
      return {
        labelEn: '▲ ACIDIC SOLUTION',
        labelAr: '▲ وسط حمضي (تركيز H⁺ مرتفع)',
        color: phValue < 3 ? '#EF4444' : '#F97316',
        badgeCls: 'bg-rose-500/20 border-rose-400/40 text-rose-200',
      };
    }
    if (phValue > 7.5) {
      return {
        labelEn: '▼ ALKALINE / BASIC',
        labelAr: '▼ وسط قلوي / قاعدي (تركيز OH⁻ مرتفع)',
        color: phValue > 11 ? '#7C3AED' : '#0EA5E9',
        badgeCls: 'bg-sky-500/20 border-sky-400/40 text-sky-200',
      };
    }
    return {
      labelEn: '● NEUTRAL EQUILIBRIUM',
      labelAr: '● وسط متعادل (توازن الأيونات)',
      color: '#10B981',
      badgeCls: 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200',
    };
  }, [phValue]);

  const hPct = Math.round(((14 - phValue) / 14) * 100);
  const ohPct = 100 - hPct;

  const handleSaveObservationNote = async () => {
    const title =
      domain === 'physics'
        ? isAr
          ? `ملاحظة مختبر الفيزياء: البندول (T = ${periodSec.toFixed(2)}s)`
          : `Physics Lab Note: Pendulum (T = ${periodSec.toFixed(2)}s)`
        : domain === 'math'
        ? isAr
          ? `ملاحظة مختبر الرياضيات: ${waveMode === 'quadratic' ? `${coeffA}x² + ${coeffB}x + ${coeffC}` : 'دالة جيبية'}`
          : `Math Lab Note: ${waveMode === 'quadratic' ? `${coeffA}x^2 + ${coeffB}x + ${coeffC}` : 'Sine Wave'}`
        : isAr
        ? `ملاحظة مختبر الكيمياء: قياس pH = ${phValue.toFixed(1)}`
        : `Chemistry Lab Note: pH = ${phValue.toFixed(1)}`;

    const content =
      domain === 'physics'
        ? `Length L = ${pendulumLength.toFixed(2)}m, Gravity g = ${gravity.toFixed(2)}m/s², Period T = ${periodSec.toFixed(2)}s. Increasing L increases period T proportional to √L.`
        : domain === 'math'
        ? `Parameters: a=${coeffA}, b=${coeffB}, c=${coeffC}. Vertex: (${mathAnalysis.vertexX.toFixed(2)}, ${mathAnalysis.vertexY.toFixed(2)}). ${mathAnalysis.rootsLabel}`
        : `Tested solution at pH ${phValue.toFixed(1)} (${phState.labelEn}). Relative H+ = ${hPct}%, OH- = ${ohPct}%.`;

    setSaveError(null);
    try {
      await apiRequest('/api/notes', {
        method: 'POST',
        body: JSON.stringify({
          title,
          content,
          subjectId: subjects[0]?.id || null,
          saveToMaterials: true,
        }),
      });
      setSavedBanner(
        isAr ? 'تم حفظ ملاحظة التجربة في دفتر ملاحظاتك ومكتبة المواد!' : 'Lab observation saved to your Notes & Materials Library!'
      );
      window.setTimeout(() => setSavedBanner(null), 3200);
    } catch (err) {
      setSaveError(getLocalizedError(err, lang));
    }
  };

  return (
    <div className="space-y-4">
      {/* Domain Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#16113D] border border-white/15 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'physics', labelEn: 'Physics · Pendulum Lab', labelAr: 'فيزياء · محاكاة البندول', icon: Atom },
              { id: 'math', labelEn: 'Math · Function Grapher', labelAr: 'رياضيات · راسم الدوال', icon: Sigma },
              { id: 'chemistry', labelEn: 'Chemistry · pH & Ions', labelAr: 'كيمياء · مقياس pH', icon: FlaskConical },
            ] as const
          ).map((d) => {
            const Icon = d.icon;
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => setDomain(d.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  domain === d.id
                    ? 'bg-gradient-to-r from-[#7C3AED] to-[#06B6D4] text-white shadow'
                    : 'text-indigo-200 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{isAr ? d.labelAr : d.labelEn}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleSaveObservationNote}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-bold text-cyan-200 cursor-pointer whitespace-nowrap"
        >
          <BookmarkPlus className="w-4 h-4" />
          <span>{isAr ? 'حفظ الملاحظة في دفتري' : 'Save Observation to Notes'}</span>
        </button>
      </div>

      {savedBanner && (
        <div className="p-3 rounded-2xl bg-emerald-500/20 border border-emerald-400/35 text-xs font-bold text-emerald-100 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{savedBanner}</span>
        </div>
      )}

      {saveError && (
        <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-400/35 text-xs font-bold text-rose-100">
          {saveError}
        </div>
      )}

      {/* Why This Experiment & Live Guided Missions */}
      <div className="rounded-3xl bg-gradient-to-r from-[#161D4C]/95 to-[#0E243D]/95 border border-cyan-300/25 p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 max-w-2xl">
            <div className="text-xs font-extrabold text-cyan-300">
              {domain === 'physics'
                ? isAr
                  ? '💡 فائدة تجربة البندول: فهم الفرق بين طاقة الحركة وطاقة الوضع والزمن الدوري'
                  : '💡 Why This Physics Lab: See Potential vs Kinetic Energy & Period Live'
                : domain === 'math'
                  ? isAr
                    ? '💡 فائدة راسم الدوال: فهم شكل القطع المكافئ والمميز Δ وتأثير كل رقم على الرسم'
                    : '💡 Why This Math Lab: Watch how a, b, c & Δ change curve shape and roots'
                  : isAr
                    ? '💡 فائدة مختبر pH: رؤية العلاقة العكسية بين أيونات الحمض [H⁺] والقاعدة [OH⁻]'
                    : '💡 Why This Chemistry Lab: Watch [H⁺] vs [OH⁻] ion balance across the pH scale'}
            </div>
            <p className="text-xs text-indigo-100/90 leading-relaxed">
              {domain === 'physics'
                ? isAr
                  ? 'حرّك الأشرطة على الشمال: كل ما تزوّد طول الخيط (L) البندول بياخد وقت أطول (T) في الرايح والجاي. عند أقصى ارتفاع طاقة الوضع = 100%، وفي المنتصف طاقة الحركة = 100%.'
                  : 'Move the sliders: longer rope L increases swing time T. At highest ends PE peaks; at bottom KE peaks.'
                : domain === 'math'
                  ? isAr
                    ? 'غيّر قيمة a و b و c: لو Δ أكبر من صفر المنحنى يقطع محور X في نقطتين (جذرين). لو a سالب ينقلب المنحنى لتحت!'
                    : 'Adjust a, b, c: Δ > 0 means two real x-intercepts. Negative a flips the parabola downward!'
                  : isAr
                    ? 'اختر أي سائل أو حرّك مؤشر pH: الأرقام تحت 7 أحماض (H⁺ عالي)، 7 متعادل مثل الماء، وفوق 7 قلويات (OH⁻ عالي).'
                    : 'Slide pH below 7 for acidic [H⁺] dominance, 7 for pure water neutrality, above 7 for basic [OH⁻].'}
            </p>
          </div>

          <div className="flex flex-wrap gap-2 text-[11px] font-bold">
            {domain === 'physics' ? (
              <>
                <span
                  className={`px-2.5 py-1 rounded-xl border ${
                    gravity < 2
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-white/5 border-white/15 text-indigo-200'
                  }`}
                >
                  {gravity < 2 ? '✓ ' : '○ '}
                  {isAr ? 'جرّب جاذبية القمر' : 'Try Moon Gravity'}
                </span>
                <span
                  className={`px-2.5 py-1 rounded-xl border ${
                    pendulumLength >= 2.2
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-white/5 border-white/15 text-indigo-200'
                  }`}
                >
                  {pendulumLength >= 2.2 ? '✓ ' : '○ '}
                  {isAr ? 'أطِل الخيط فوق 2.2م' : 'Extend L ≥ 2.2m'}
                </span>
              </>
            ) : domain === 'math' ? (
              <>
                <span
                  className={`px-2.5 py-1 rounded-xl border ${
                    coeffA < 0
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-white/5 border-white/15 text-indigo-200'
                  }`}
                >
                  {coeffA < 0 ? '✓ ' : '○ '}
                  {isAr ? 'اقلب المنحنى (a سالب)' : 'Flip Curve (a < 0)'}
                </span>
                <span
                  className={`px-2.5 py-1 rounded-xl border ${
                    mathAnalysis.disc < 0
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-white/5 border-white/15 text-indigo-200'
                  }`}
                >
                  {mathAnalysis.disc < 0 ? '✓ ' : '○ '}
                  {isAr ? 'اجعل المميز سالب Δ<0' : 'Test Δ < 0'}
                </span>
              </>
            ) : (
              <>
                <span
                  className={`px-2.5 py-1 rounded-xl border ${
                    phValue <= 3
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-white/5 border-white/15 text-indigo-200'
                  }`}
                >
                  {phValue <= 3 ? '✓ ' : '○ '}
                  {isAr ? 'اختبر حمض قوي ≤ 3' : 'Test Strong Acid ≤ 3'}
                </span>
                <span
                  className={`px-2.5 py-1 rounded-xl border ${
                    phValue >= 11
                      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                      : 'bg-white/5 border-white/15 text-indigo-200'
                  }`}
                >
                  {phValue >= 11 ? '✓ ' : '○ '}
                  {isAr ? 'اختبر قلوي قوي ≥ 11' : 'Test Strong Base ≥ 11'}
                </span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Two-Zone Sandbox Layout (65% Stage | 35% Control Deck) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Interactive Stage */}
        <div className="lg:col-span-7 rounded-3xl bg-[#0F172A] border border-cyan-300/20 p-4 sm:p-5 flex flex-col justify-between shadow-2xl">
          {domain === 'physics' && (
            <>
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10 text-xs">
                <span className="font-extrabold text-white">
                  {isAr ? 'محاكاة البندول البسيط والطاقة الميكانيكية' : 'Simple Harmonic Pendulum & Energy'}
                </span>
                <span className="font-mono tabular-nums text-cyan-300 font-bold">
                  T = 2π√(L/g) = {periodSec.toFixed(2)}s
                </span>
              </div>

              <div className="flex-1 flex items-center justify-center py-2">
                <svg viewBox="0 0 360 250" className="w-full max-w-[380px] h-auto">
                  {/* Reference grid & arc */}
                  <line x1="60" y1={pivotY} x2="300" y2={pivotY} stroke="#334155" strokeWidth="4" strokeLinecap="round" />
                  <line x1={pivotX} y1={pivotY} x2={pivotX} y2="235" stroke="#1E293B" strokeDasharray="4 4" strokeWidth="1.5" />

                  {/* Rope */}
                  <line x1={pivotX} y1={pivotY} x2={bobX} y2={bobY} stroke="#38BDF8" strokeWidth="3" />
                  <circle cx={pivotX} cy={pivotY} r="5" fill="#F8FAFC" />

                  {/* Bob */}
                  <circle cx={bobX} cy={bobY} r="16" fill="url(#bobGrad)" stroke="#E0F2FE" strokeWidth="2" />
                  <defs>
                    <radialGradient id="bobGrad" cx="35%" cy="35%" r="70%">
                      <stop offset="0%" stopColor="#38BDF8" />
                      <stop offset="100%" stopColor="#6366F1" />
                    </radialGradient>
                  </defs>
                </svg>
              </div>

              {/* Real-time Energy Bars */}
              <div className="grid grid-cols-2 gap-3 pt-3 border-t border-white/10 text-xs">
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-sky-300 font-bold">{isAr ? 'طاقة الحركة (KE)' : 'Kinetic Energy'}</span>
                    <span className="font-mono tabular-nums text-white">{Math.round(kineticRatio * 100)}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div className="h-full bg-sky-400 transition-all duration-75" style={{ width: `${Math.round(kineticRatio * 100)}%` }} />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-amber-300 font-bold">{isAr ? 'طاقة الوضع (PE)' : 'Potential Energy'}</span>
                    <span className="font-mono tabular-nums text-white">{Math.round(potentialRatio * 100)}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div className="h-full bg-amber-400 transition-all duration-75" style={{ width: `${Math.round(potentialRatio * 100)}%` }} />
                  </div>
                </div>
              </div>
            </>
          )}

          {domain === 'math' && (
            <>
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10 text-xs">
                <span className="font-extrabold text-white">
                  {waveMode === 'quadratic'
                    ? `f(x) = ${coeffA}x² ${coeffB >= 0 ? '+' : '-'} ${Math.abs(coeffB)}x ${coeffC >= 0 ? '+' : '-'} ${Math.abs(coeffC)}`
                    : `f(x) = ${(coeffA * 2.5).toFixed(1)}·sin(${coeffB || 1}x) ${coeffC >= 0 ? '+' : '-'} ${Math.abs(coeffC)}`}
                </span>
                {waveMode === 'quadratic' && (
                  <span className="font-mono tabular-nums text-cyan-300 font-bold">{mathAnalysis.rootsLabel}</span>
                )}
              </div>

              <div className="flex-1 flex items-center justify-center py-2">
                <svg viewBox="0 0 360 260" className="w-full max-w-[440px] h-auto bg-[#0B1224] rounded-2xl border border-slate-800">
                  {/* Grid lines */}
                  {Array.from({ length: 15 }, (_, i) => i * 24 + 12).map((gx) => (
                    <line key={`vx-${gx}`} x1={gx} y1="0" x2={gx} y2="260" stroke="#1E293B" strokeWidth="1" />
                  ))}
                  {Array.from({ length: 14 }, (_, i) => i * 18 + 4).map((gy) => (
                    <line key={`hy-${gy}`} x1="0" y1={gy} x2="360" y2={gy} stroke="#1E293B" strokeWidth="1" />
                  ))}
                  {/* Coordinate Axes */}
                  <line x1="0" y1="130" x2="360" y2="130" stroke="#64748B" strokeWidth="1.5" />
                  <line x1="180" y1="0" x2="180" y2="260" stroke="#64748B" strokeWidth="1.5" />

                  {/* Function Curve */}
                  {mathAnalysis.pathPoints && (
                    <polyline
                      fill="none"
                      stroke="#38BDF8"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={mathAnalysis.pathPoints}
                    />
                  )}

                  {/* Vertex Highlight */}
                  {waveMode === 'quadratic' && coeffA !== 0 && (
                    <circle
                      cx={180 + mathAnalysis.vertexX * 24}
                      cy={130 - mathAnalysis.vertexY * 18}
                      r="5.5"
                      fill="#FBBF24"
                      stroke="#0F172A"
                      strokeWidth="1.5"
                    />
                  )}
                </svg>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10 text-xs text-slate-300 font-mono tabular-nums">
                {waveMode === 'quadratic' ? (
                  <>
                    <span>
                      {isAr ? 'رأس المنحنى:' : 'Vertex:'} ({mathAnalysis.vertexX.toFixed(2)}, {mathAnalysis.vertexY.toFixed(2)})
                    </span>
                    <span>Δ = {mathAnalysis.disc.toFixed(1)}</span>
                  </>
                ) : (
                  <span>{isAr ? 'موجة جيبية تفاعلية مستمرة' : 'Continuous sinusoidal wave explorer'}</span>
                )}
              </div>
            </>
          )}

          {domain === 'chemistry' && (
            <>
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10 text-xs">
                <span className="font-extrabold text-white">
                  {isAr ? 'مختبر مقياس الأس الهيدروجيني والأيونات' : 'Interactive pH Scale & Ion Equilibrium'}
                </span>
                <span className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-extrabold ${phState.badgeCls}`}>
                  {isAr ? phState.labelAr : phState.labelEn}
                </span>
              </div>

              <div className="flex-1 flex flex-col items-center justify-center gap-4 py-4">
                {/* Beaker Visual */}
                <div className="relative w-36 h-40 rounded-b-3xl rounded-t-lg border-2 border-slate-400/50 bg-slate-900/70 overflow-hidden flex items-end shadow-inner">
                  <div
                    className="w-full transition-all duration-300 flex items-center justify-center font-mono text-2xl font-black text-white shadow-inner"
                    style={{
                      height: '68%',
                      backgroundColor: `${phState.color}CC`,
                    }}
                  >
                    pH {phValue.toFixed(1)}
                  </div>
                </div>

                {/* Spectrum Bar 0-14 */}
                <div className="w-full max-w-md space-y-1.5">
                  <div
                    className="h-3.5 w-full rounded-full relative"
                    style={{
                      background:
                        'linear-gradient(90deg, #EF4444 0%, #F97316 25%, #10B981 50%, #0EA5E9 75%, #7C3AED 100%)',
                    }}
                  >
                    <div
                      className="absolute top-1/2 -translate-y-1/2 w-4 h-5 rounded-md bg-white border-2 border-slate-900 shadow-lg"
                      style={{ left: `calc(${(phValue / 14) * 100}% - 8px)` }}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                    <span>0 ({isAr ? 'حامضي قوي' : 'Strong Acid'})</span>
                    <span>7 ({isAr ? 'متعادل' : 'Neutral'})</span>
                    <span>14 ({isAr ? 'قلوي قوي' : 'Strong Base'})</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-3 border-t border-white/10 text-xs">
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-rose-300 font-bold">[H⁺] {isAr ? 'أيونات الهيدروجين' : 'Ions'}</span>
                    <span className="font-mono tabular-nums text-white">{hPct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div className="h-full bg-rose-500 transition-all" style={{ width: `${hPct}%` }} />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-sky-300 font-bold">[OH⁻] {isAr ? 'أيونات الهيدروكسيد' : 'Ions'}</span>
                    <span className="font-mono tabular-nums text-white">{ohPct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                    <div className="h-full bg-sky-400 transition-all" style={{ width: `${ohPct}%` }} />
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Control & Concept Deck */}
        <div className="lg:col-span-5 rounded-3xl bg-[#181343]/90 border border-violet-300/25 p-5 flex flex-col justify-between gap-4 shadow-xl">
          {domain === 'physics' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-extrabold text-white">
                  {isAr ? 'عناصر التحكم في البندول' : 'Pendulum Controls'}
                </h3>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPendulumPlaying((p) => !p)}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-300/35 text-xs font-bold text-cyan-100 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {pendulumPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{pendulumPlaying ? (isAr ? 'إيقاف' : 'Pause') : isAr ? 'تشغيل' : 'Play'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimTime(0)}
                    className="p-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-indigo-100 cursor-pointer"
                    aria-label="Reset"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <div className="flex justify-between font-bold text-indigo-100 mb-1">
                    <span>{isAr ? 'طول الخيط (L)' : 'Rope Length (L)'}</span>
                    <span className="font-mono tabular-nums text-cyan-300">{pendulumLength.toFixed(2)} m</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={2.6}
                    step={0.1}
                    value={pendulumLength}
                    onChange={(e) => setPendulumLength(Number(e.target.value))}
                    className="w-full accent-cyan-400 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between font-bold text-indigo-100 mb-1">
                    <span>{isAr ? 'الجاذبية (g)' : 'Gravity (g)'}</span>
                    <span className="font-mono tabular-nums text-cyan-300">{gravity.toFixed(2)} m/s²</span>
                  </div>
                  <input
                    type="range"
                    min={1.6}
                    max={20}
                    step={0.2}
                    value={gravity}
                    onChange={(e) => setGravity(Number(e.target.value))}
                    className="w-full accent-violet-400 cursor-pointer"
                  />
                  <div className="flex gap-1.5 mt-2">
                    {[
                      { label: isAr ? 'القمر (1.62)' : 'Moon (1.62)', g: 1.62 },
                      { label: isAr ? 'المريخ (3.71)' : 'Mars (3.71)', g: 3.71 },
                      { label: isAr ? 'الأرض (9.81)' : 'Earth (9.81)', g: 9.81 },
                    ].map((planet) => (
                      <button
                        key={planet.label}
                        type="button"
                        onClick={() => setGravity(planet.g)}
                        className="flex-1 py-1.5 px-2 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-bold text-indigo-100 cursor-pointer"
                      >
                        {planet.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex justify-between font-bold text-indigo-100 mb-1">
                    <span>{isAr ? 'زاوية الإطلاق (θ)' : 'Initial Angle (θ)'}</span>
                    <span className="font-mono tabular-nums text-cyan-300">{initialAngleDeg}°</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={55}
                    step={1}
                    value={initialAngleDeg}
                    onChange={(e) => setInitialAngleDeg(Number(e.target.value))}
                    className="w-full accent-amber-400 cursor-pointer"
                  />
                </div>
              </div>

              <div className="rounded-2xl bg-[#0F0B2E] border border-white/10 p-3.5 text-xs text-indigo-200 space-y-1">
                <div className="font-extrabold text-white">{isAr ? 'الاستنتاج العلمي:' : 'Key Concept:'}</div>
                <p>
                  {isAr
                    ? `الزمن الدوري T لا يعتمد على كتلة الجسم، بل يزداد بزيادة طول الخيط L ويقل بزيادة الجاذبية g. السرعة الزاوية الحالية: ${currentOmega.toFixed(2)} rad/s.`
                    : `Period T depends on length L and gravity g—not bob mass. Current angular velocity: ${currentOmega.toFixed(2)} rad/s.`}
                </p>
              </div>
            </div>
          )}

          {domain === 'math' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-base font-extrabold text-white">
                  {isAr ? 'معاملات الدالة' : 'Function Parameters'}
                </h3>
                <div className="flex gap-1 p-1 rounded-lg bg-white/10 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setWaveMode('quadratic')}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${waveMode === 'quadratic' ? 'bg-violet-500 text-white' : 'text-indigo-200'}`}
                  >
                    ax²+bx+c
                  </button>
                  <button
                    type="button"
                    onClick={() => setWaveMode('trig')}
                    className={`px-2.5 py-1 rounded-md font-bold cursor-pointer ${waveMode === 'trig' ? 'bg-violet-500 text-white' : 'text-indigo-200'}`}
                  >
                    sin(kx)
                  </button>
                </div>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <div className="flex justify-between font-bold text-indigo-100 mb-1">
                    <span>{waveMode === 'quadratic' ? 'a (Curvature / الاتجاه)' : 'Amplitude (السعة)'}</span>
                    <span className="font-mono tabular-nums text-cyan-300">{coeffA}</span>
                  </div>
                  <input type="range" min={-3} max={3} step={0.5} value={coeffA} onChange={(e) => setCoeffA(Number(e.target.value))} className="w-full accent-cyan-400 cursor-pointer" />
                </div>

                <div>
                  <div className="flex justify-between font-bold text-indigo-100 mb-1">
                    <span>{waveMode === 'quadratic' ? 'b (Shift / الإزاحة)' : 'Frequency k (التردد)'}</span>
                    <span className="font-mono tabular-nums text-cyan-300">{coeffB}</span>
                  </div>
                  <input type="range" min={-6} max={6} step={0.5} value={coeffB} onChange={(e) => setCoeffB(Number(e.target.value))} className="w-full accent-violet-400 cursor-pointer" />
                </div>

                <div>
                  <div className="flex justify-between font-bold text-indigo-100 mb-1">
                    <span>c (y-intercept / الجزء المقطوع)</span>
                    <span className="font-mono tabular-nums text-cyan-300">{coeffC}</span>
                  </div>
                  <input type="range" min={-6} max={6} step={0.5} value={coeffC} onChange={(e) => setCoeffC(Number(e.target.value))} className="w-full accent-amber-400 cursor-pointer" />
                </div>
              </div>

              <div className="rounded-2xl bg-[#0F0B2E] border border-white/10 p-3.5 text-xs text-indigo-200">
                <div className="font-extrabold text-white mb-1">{isAr ? 'تفسير الرسم البياني:' : 'Live Analysis:'}</div>
                <p>
                  {waveMode === 'quadratic'
                    ? isAr
                      ? `المميز Δ = b² - 4ac يحدد عدد نقاط التقاطع مع محور السينات. عند a > 0 ينفتح القطع المكافئ لأعلى.`
                      : `Discriminant Δ = b² - 4ac controls real x-intercepts. Positive 'a' opens upward.`
                    : isAr
                    ? `تغيير التردد k يضغط أو يمدد الموجة أفقياً، بينما c يرفعها أو يخفضها رأسياً.`
                    : `Changing frequency k compresses the wave horizontally, while c shifts it vertically.`}
                </p>
              </div>
            </div>
          )}

          {domain === 'chemistry' && (
            <div className="space-y-4">
              <h3 className="font-display text-base font-extrabold text-white">
                {isAr ? 'ضبط المحلول والتركيز' : 'Solution & Concentration Control'}
              </h3>

              <div className="text-xs space-y-2">
                <div className="flex justify-between font-bold text-indigo-100">
                  <span>{isAr ? 'قيمة الأس الهيدروجيني (pH)' : 'pH Level'}</span>
                  <span className="font-mono tabular-nums text-cyan-300">{phValue.toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={14}
                  step={0.2}
                  value={phValue}
                  onChange={(e) => setPhValue(Number(e.target.value))}
                  className="w-full accent-emerald-400 cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                {[
                  { label: isAr ? 'عصير ليمون (2.2)' : 'Lemon Juice (2.2)', ph: 2.2 },
                  { label: isAr ? 'ماء نقي (7.0)' : 'Pure Water (7.0)', ph: 7.0 },
                  { label: isAr ? 'بيكربونات (8.5)' : 'Baking Soda (8.5)', ph: 8.5 },
                  { label: isAr ? 'صابون مركز (12.0)' : 'Soapy Bleach (12.0)', ph: 12.0 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setPhValue(preset.ph)}
                    className="py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 font-bold text-indigo-100 text-start cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="rounded-2xl bg-[#0F0B2E] border border-white/10 p-3.5 text-xs text-indigo-200">
                <div className="font-extrabold text-white mb-1">{isAr ? 'العلاقة العكسية للأيونات:' : 'Ion Balance Rule:'}</div>
                <p>
                  {isAr
                    ? 'كلما قلّت قيمة pH زاد تركيز أيونات الهيدروجين [H⁺] وزادت الحمضية، وعند pH = 7 يتساوى [H⁺] مع [OH⁻].'
                    : 'Lower pH reflects exponentially higher [H⁺] acidity; at pH = 7.0, [H⁺] and [OH⁻] ions are perfectly balanced.'}
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
