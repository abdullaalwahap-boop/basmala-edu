import React, { useMemo, useState } from 'react';
import { Cpu, Sun, Zap, Network, Code2, RotateCcw } from 'lucide-react';
import { playSfx } from '../../utils/soundEngine';

/**
 * Offline (no AI) specialty labs for Applied Technology students.
 * Every lab teaches one real skill and gives instant feedback.
 */

const card = 'rounded-3xl bg-[#15113B] border border-cyan-400/25 p-5 sm:p-6 space-y-4';
const inner = 'rounded-2xl bg-[#0D0A2B] border border-white/10 p-4';
const btn = 'px-3.5 py-2 rounded-xl border text-xs font-extrabold cursor-pointer transition-colors min-h-[40px]';

function Title({ icon, text, sub }: { icon: React.ReactNode; text: string; sub: string }) {
  return (
    <div>
      <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
        {icon}
        <span>{text}</span>
      </h3>
      <p className="text-xs text-indigo-200/80 mt-0.5">{sub}</p>
    </div>
  );
}

function Slider({ label, v, set, min, max, step, unit }: { label: string; v: number; set: (n: number) => void; min: number; max: number; step: number; unit: string }) {
  return (
    <div>
      <div className="flex justify-between text-xs font-bold mb-1">
        <span className="text-indigo-200">{label}</span>
        <span className="font-mono text-amber-300">{v} {unit}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => set(Number(e.target.value))} className="w-full accent-amber-400 cursor-pointer" />
    </div>
  );
}

/* ---------------------------------------------------------------- PLC ladder */
export const LadderLab: React.FC = () => {
  const [motor, setMotor] = useState(false);
  const [overload, setOverload] = useState(false);
  const [log, setLog] = useState<string>('');
  const [done, setDone] = useState<Record<string, boolean>>({});
  const mark = (k: string, msg: string) => {
    setDone((d) => ({ ...d, [k]: true }));
    setLog(msg);
  };
  const start = () => {
    playSfx('tap');
    if (overload) {
      setLog('الأوفر لود فاصل: المحرك مش هيشتغل لحد ما تصلّح العطل.');
      return;
    }
    setMotor(true);
    mark('start', 'ضغطت Start: المحرك اشتغل. سيب الزرار وهيفضل شغال، لأن «التلامس الحافظ» (Seal-in) ماسك الدائرة.');
  };
  const stop = () => {
    playSfx('tap');
    setMotor(false);
    mark('stop', 'ضغطت Stop: الدائرة اتقطعت والمحرك وقف.');
  };
  const toggleOverload = () => {
    playSfx('tap');
    const next = !overload;
    setOverload(next);
    if (next) {
      setMotor(false);
      mark('ovl', 'الأوفر لود فصل المحرك تلقائي. ده بيحميه من الحرق.');
    } else {
      setLog('صلّحت العطل. لازم تضغط Start تاني.');
    }
  };
  const wire = (on: boolean) => (on ? '#22D3EE' : '#475569');
  const steps: Array<[string, string]> = [
    ['start', 'اضغط Start وشغّل المحرك'],
    ['stop', 'اضغط Stop وأوقفه'],
    ['ovl', 'جرّب «فصل الأوفر لود» وشوف الحماية'],
  ];
  return (
    <section className={card} data-testid="ladder-lab">
      <Title
        icon={<Zap className="w-5 h-5 text-amber-300" />}
        text="محاكي تشغيل وإيقاف محرك (Ladder)"
        sub="دي أشهر دائرة في الـ PLC. اضغط الأزرار وشوف الدائرة بتشتغل إزاي."
      />
      <div className={inner}>
        <svg viewBox="0 0 360 120" className="w-full h-32" style={{ direction: "ltr" }}>
          <line x1="20" y1="10" x2="20" y2="110" stroke="#94A3B8" strokeWidth="3" />
          <line x1="340" y1="10" x2="340" y2="110" stroke="#94A3B8" strokeWidth="3" />
          <line x1="20" y1="40" x2="70" y2="40" stroke={wire(!overload)} strokeWidth="3" />
          <rect x="70" y="28" width="50" height="24" rx="5" fill="#1E1B4B" stroke="#34D399" />
          <text x="95" y="44" textAnchor="middle" fill="#fff" fontSize="10" fontFamily="monospace">START</text>
          <line x1="120" y1="40" x2="150" y2="40" stroke={wire(motor)} strokeWidth="3" />
          <rect x="150" y="28" width="50" height="24" rx="5" fill="#1E1B4B" stroke="#F87171" />
          <text x="175" y="44" textAnchor="middle" fill="#fff" fontSize="10" fontFamily="monospace">STOP</text>
          <line x1="200" y1="40" x2="252" y2="40" stroke={wire(motor)} strokeWidth="3" />
          <circle cx="270" cy="40" r="18" fill={motor ? '#22D3EE' : '#1E293B'} stroke={wire(motor)} strokeWidth="3" />
          <text x="270" y="44" textAnchor="middle" fill={motor ? '#082F49' : '#94A3B8'} fontSize="10" fontWeight="bold" fontFamily="monospace">M1</text>
          <line x1="288" y1="40" x2="340" y2="40" stroke={wire(motor)} strokeWidth="3" />
          <line x1="70" y1="40" x2="70" y2="82" stroke={wire(motor)} strokeWidth="3" />
          <rect x="70" y="70" width="50" height="24" rx="5" fill="#1E1B4B" stroke="#FBBF24" />
          <text x="95" y="86" textAnchor="middle" fill="#fff" fontSize="9" fontFamily="monospace">SEAL-IN</text>
          <line x1="120" y1="82" x2="135" y2="82" stroke={wire(motor)} strokeWidth="3" />
          <line x1="135" y1="82" x2="135" y2="40" stroke={wire(motor)} strokeWidth="3" />
          <text x="22" y="118" fill="#94A3B8" fontSize="10">L1</text>
          <text x="326" y="118" fill="#94A3B8" fontSize="10">N</text>
        </svg>
        <div className="flex flex-wrap gap-2 pt-2">
          <button type="button" onClick={start} className={`${btn} bg-emerald-500/20 border-emerald-400 text-emerald-200`}>Start (تشغيل)</button>
          <button type="button" onClick={stop} className={`${btn} bg-rose-500/20 border-rose-400 text-rose-200`}>Stop (إيقاف)</button>
          <button type="button" onClick={toggleOverload} className={`${btn} ${overload ? 'bg-amber-400 text-slate-950 border-amber-300' : 'bg-white/5 border-white/15 text-slate-200'}`}>
            {overload ? 'صلّح الأوفر لود' : 'فصل الأوفر لود (عطل)'}
          </button>
          <span className={`ms-auto text-xs font-extrabold self-center ${motor ? 'text-cyan-300' : 'text-slate-400'}`}>
            {motor ? '● المحرك شغال' : '○ المحرك واقف'}
          </span>
        </div>
      </div>
      <ul className="grid sm:grid-cols-3 gap-2 text-xs">
        {steps.map(([k, t]) => (
          <li key={k} className={`rounded-xl px-3 py-2 border ${done[k] ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200' : 'bg-white/5 border-white/10 text-indigo-100'}`}>
            {done[k] ? '✓ ' : '○ '}
            {t}
          </li>
        ))}
      </ul>
      {log && <p className="text-xs text-cyan-100 bg-cyan-500/10 border border-cyan-400/25 rounded-xl px-3 py-2">{log}</p>}
    </section>
  );
};

/* ---------------------------------------------------------------- Motor lab */
export const MotorLab: React.FC = () => {
  const [dir, setDir] = useState<'stop' | 'fwd' | 'rev'>('stop');
  const [speed, setSpeed] = useState(50);
  const [estop, setEstop] = useState(false);
  const [msg, setMsg] = useState('اضغط «أمام» عشان تشغّل المحرك.');
  const run = (d: 'fwd' | 'rev') => {
    playSfx('tap');
    if (estop) {
      setMsg('زر الطوارئ مضغوط. اعمل «إعادة تهيئة» الأول.');
      return;
    }
    if (dir !== 'stop' && dir !== d) {
      setMsg('تنبيه (Interlock): مينفعش تعكس الاتجاه والمحرك شغال. اضغط «إيقاف» الأول، وبعدها اختار الاتجاه التاني. ده بيحمي الترس والمحرك.');
      return;
    }
    setDir(d);
    setMsg(d === 'fwd' ? 'المحرك بيلف أمام.' : 'المحرك بيلف عكس.');
  };
  const rpm = dir === 'stop' || estop ? 0 : Math.round(speed * 30);
  const dur = rpm === 0 ? 0 : Math.max(0.25, (60 / rpm) * 3);
  return (
    <section className={card} data-testid="motor-lab">
      <Title icon={<Cpu className="w-5 h-5 text-cyan-300" />} text="محاكي محرك وتحكم (ميكاترونيكس)" sub="شغّل محرك، غيّر السرعة والاتجاه، وجرّب زر الطوارئ." />
      <div className={`${inner} flex flex-wrap items-center gap-5`}>
        <svg viewBox="0 0 100 100" className="w-24 h-24" aria-label="motor">
          <circle cx="50" cy="50" r="44" fill="#1E1B4B" stroke={estop ? '#F43F5E' : '#22D3EE'} strokeWidth="3" />
          <g style={{ transformOrigin: '50px 50px', animation: dur ? `mspin ${dur}s linear infinite ${dir === 'rev' ? 'reverse' : 'normal'}` : 'none' }}>
            <rect x="46" y="10" width="8" height="40" rx="3" fill="#FBBF24" />
            <rect x="46" y="50" width="8" height="40" rx="3" fill="#A78BFA" />
          </g>
          <circle cx="50" cy="50" r="6" fill="#fff" />
        </svg>
        <style>{'@keyframes mspin{to{transform:rotate(360deg)}}'}</style>
        <div className="flex-1 min-w-[220px] space-y-3">
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => run('fwd')} className={`${btn} ${dir === 'fwd' ? 'bg-emerald-500 text-slate-950 border-emerald-300' : 'bg-white/5 border-white/15 text-slate-200'}`}>أمام</button>
            <button type="button" onClick={() => run('rev')} className={`${btn} ${dir === 'rev' ? 'bg-violet-500 text-white border-violet-300' : 'bg-white/5 border-white/15 text-slate-200'}`}>عكس</button>
            <button type="button" onClick={() => { playSfx('tap'); setDir('stop'); setMsg('المحرك وقف.'); }} className={`${btn} bg-white/5 border-white/15 text-slate-200`}>إيقاف</button>
            <button type="button" onClick={() => { playSfx('tap'); setEstop(true); setDir('stop'); setMsg('طوارئ! كل حاجة اتقطعت. اعمل «إعادة تهيئة» بعد ما تتأكد إن المكان آمن.'); }} className={`${btn} bg-rose-600 border-rose-400 text-white`}>⛔ طوارئ</button>
            {estop && (
              <button type="button" onClick={() => { setEstop(false); setMsg('اتعملت إعادة تهيئة. تقدر تشغّل تاني.'); }} className={`${btn} bg-amber-400 text-slate-950 border-amber-300 inline-flex items-center gap-1`}>
                <RotateCcw className="w-3.5 h-3.5" />
                إعادة تهيئة
              </button>
            )}
          </div>
          <Slider label="السرعة" v={speed} set={setSpeed} min={10} max={100} step={5} unit={`% · ${rpm} RPM`} />
        </div>
      </div>
      <p className="text-xs text-cyan-100 bg-cyan-500/10 border border-cyan-400/25 rounded-xl px-3 py-2">{msg}</p>
    </section>
  );
};

/* ---------------------------------------------------------------- Solar lab */
export const SolarLab: React.FC = () => {
  const [series, setSeries] = useState(2);
  const [parallel, setParallel] = useState(1);
  const [irr, setIrr] = useState(800);
  const [shade, setShade] = useState(0);
  const [load, setLoad] = useState(60);
  const [hours, setHours] = useState(5);
  const r = useMemo(() => {
    const vmp = 18 * series;
    const imp = 5 * parallel * (irr / 1000) * (1 - shade / 100);
    const p = vmp * imp;
    const wh = load * hours;
    const ah = wh / 12 / 0.5;
    const panelsNeeded = Math.max(1, Math.ceil(wh / (90 * 5 * 0.75)));
    return { vmp, imp, p, wh, ah, panelsNeeded };
  }, [series, parallel, irr, shade, load, hours]);
  return (
    <section className={card} data-testid="solar-lab">
      <Title icon={<Sun className="w-5 h-5 text-amber-300" />} text="محاكي الألواح الشمسية" sub="كل لوح 90 وات (18 فولت، 5 أمبير). غيّر التوصيل والشمس والظل وشوف الناتج." />
      <div className={`${inner} grid sm:grid-cols-2 gap-4`}>
        <Slider label="ألواح على التوالي (بتزوّد الفولت)" v={series} set={setSeries} min={1} max={4} step={1} unit="لوح" />
        <Slider label="ألواح على التوازي (بتزوّد التيار)" v={parallel} set={setParallel} min={1} max={4} step={1} unit="لوح" />
        <Slider label="شدة الشمس" v={irr} set={setIrr} min={100} max={1000} step={50} unit="W/m²" />
        <Slider label="ظل على الألواح" v={shade} set={setShade} min={0} max={80} step={5} unit="%" />
      </div>
      <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
        <div className={inner}><div className="text-[11px] text-indigo-300">الجهد</div><div className="font-mono font-extrabold text-amber-300">{r.vmp.toFixed(0)} V</div></div>
        <div className={inner}><div className="text-[11px] text-indigo-300">التيار</div><div className="font-mono font-extrabold text-emerald-300">{r.imp.toFixed(1)} A</div></div>
        <div className={inner}><div className="text-[11px] text-indigo-300">القدرة</div><div className="font-mono font-extrabold text-cyan-300">{r.p.toFixed(0)} W</div></div>
      </div>
      <div className={`${inner} space-y-3`}>
        <div className="text-xs font-extrabold text-cyan-300">احسب نظام صغير (بطارية 12 فولت)</div>
        <div className="grid sm:grid-cols-2 gap-4">
          <Slider label="الحمل" v={load} set={setLoad} min={10} max={500} step={10} unit="W" />
          <Slider label="ساعات التشغيل يومياً" v={hours} set={setHours} min={1} max={12} step={1} unit="ساعة" />
        </div>
        <p className="text-xs text-indigo-100 leading-relaxed">
          الطاقة اليومية {r.wh} Wh. البطارية المطلوبة حوالي <b className="text-amber-300">{Math.ceil(r.ah)} Ah</b> (مع تفريغ 50% بس عشان تعيش). محتاج على الأقل <b className="text-emerald-300">{r.panelsNeeded}</b> لوح 90 وات (بمتوسط 5 ساعات شمس وفاقد 25%).
        </p>
      </div>
    </section>
  );
};

/* ---------------------------------------------------------------- Network practice */
export const SubnetPractice: React.FC = () => {
  const gen = () => {
    const bits = [24, 25, 26, 27, 28, 29, 30][Math.floor(Math.random() * 7)];
    const oct = [10, 172, 192][Math.floor(Math.random() * 3)];
    return { bits, ip: `${oct}.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 200)}.${Math.floor(Math.random() * 250) + 1}` };
  };
  const [q, setQ] = useState(gen);
  const [ans, setAns] = useState('');
  const [res, setRes] = useState<null | boolean>(null);
  const [score, setScore] = useState({ ok: 0, total: 0 });
  const correct = Math.pow(2, 32 - q.bits) - 2;
  const check = () => {
    if (!ans.trim()) return;
    const ok = Number(ans) === correct;
    setRes(ok);
    setScore((s) => ({ ok: s.ok + (ok ? 1 : 0), total: s.total + 1 }));
    playSfx(ok ? 'xp' : 'tap');
  };
  return (
    <section className={card} data-testid="subnet-practice">
      <Title icon={<Network className="w-5 h-5 text-cyan-300" />} text="تمرين: كام جهاز في الشبكة؟" sub="حلّ السؤال ثم جرّب غيره. استخدم الحاسبة اللي فوق للتأكد." />
      <div className={`${inner} space-y-3`}>
        <p className="text-sm text-white" dir="ltr">
          Network <span className="font-mono text-cyan-300">{q.ip}/{q.bits}</span>
        </p>
        <p className="text-xs text-indigo-100">كام جهاز تقدر توصّله بالشبكة دي (Usable hosts)؟ تلميح: 2 أُس (32 − {q.bits}) ناقص 2.</p>
        <div className="flex gap-2">
          <input value={ans} onChange={(e) => { setAns(e.target.value); setRes(null); }} inputMode="numeric" dir="ltr" className="w-32 px-3 py-2 rounded-xl bg-[#161240] border border-white/15 text-sm font-mono text-white" />
          <button type="button" onClick={check} className={`${btn} bg-cyan-500 text-slate-950 border-cyan-300`}>تأكيد</button>
          <button type="button" onClick={() => { setQ(gen()); setAns(''); setRes(null); }} className={`${btn} bg-white/5 border-white/15 text-slate-200`}>سؤال تاني</button>
        </div>
        {res !== null && <p className={`text-xs font-bold ${res ? 'text-emerald-300' : 'text-rose-300'}`}>{res ? 'صح! ✓' : `غلط. الإجابة الصحيحة ${correct}.`}</p>}
        <p className="text-[11px] text-indigo-300">النتيجة: {score.ok} / {score.total}</p>
      </div>
    </section>
  );
};

/* ---------------------------------------------------------------- Code practice */
const CODE_QUESTIONS: Array<{ code: string; options: string[]; answer: number; why: string }> = [
  { code: 'x = 3\ny = 4\nprint(x + y)', options: ['34', '7', 'x + y'], answer: 1, why: 'الـ + بتجمع الأرقام، فالناتج 7.' },
  { code: 'print("Hi" * 3)', options: ['HiHiHi', 'Hi 3', 'خطأ'], answer: 0, why: 'ضرب النص في رقم بيكرره.' },
  { code: 'for i in range(3):\n    print(i)', options: ['1 2 3', '0 1 2', '0 1 2 3'], answer: 1, why: 'range(3) بتبدأ من 0 وتقف قبل 3.' },
  { code: 'nums = [5, 8, 2]\nprint(len(nums))', options: ['3', '15', '2'], answer: 0, why: 'len بترجّع عدد العناصر.' },
  { code: 'age = 17\nif age >= 18:\n    print("A")\nelse:\n    print("B")', options: ['A', 'B', 'مفيش ناتج'], answer: 1, why: '17 أقل من 18 فيتنفذ else.' },
  { code: 'name = "Ali"\nprint(name[0])', options: ['Ali', 'A', 'i'], answer: 1, why: 'الفهرس 0 هو أول حرف.' },
  { code: 'print(10 // 3, 10 % 3)', options: ['3.33 1', '3 1', '3 3'], answer: 1, why: '// قسمة صحيحة (3) و % باقي القسمة (1).' },
  { code: 'd = {"a": 1}\nd["b"] = 2\nprint(len(d))', options: ['1', '2', 'خطأ'], answer: 1, why: 'القاموس بقى فيه مفتاحين.' },
];
export const CodePractice: React.FC = () => {
  const [i, setI] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const [ok, setOk] = useState(0);
  const q = CODE_QUESTIONS[i % CODE_QUESTIONS.length];
  const answered = pick !== null;
  return (
    <section className={card} data-testid="code-practice">
      <Title icon={<Code2 className="w-5 h-5 text-cyan-300" />} text="تمرين بايثون: إيه الناتج؟" sub="اقرأ الكود وخمّن اللي هيطبعه. إجابة فورية بدون إنترنت." />
      <div className={`${inner} space-y-3`}>
        <pre dir="ltr" className="p-3 rounded-xl bg-[#07051A] border border-white/10 text-xs font-mono text-cyan-200 overflow-x-auto">{q.code}</pre>
        <div className="flex flex-wrap gap-2">
          {q.options.map((o, idx) => (
            <button
              key={o}
              type="button"
              disabled={answered}
              onClick={() => {
                setPick(idx);
                if (idx === q.answer) {
                  setOk((n) => n + 1);
                  playSfx('xp');
                }
              }}
              className={`${btn} font-mono ${answered ? (idx === q.answer ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100' : idx === pick ? 'bg-rose-500/25 border-rose-400 text-rose-100' : 'bg-white/5 border-white/10 text-slate-400') : 'bg-white/5 border-white/15 text-slate-100 hover:bg-white/10'}`}
              dir="ltr"
            >
              {o}
            </button>
          ))}
        </div>
        {answered && (
          <p className="text-xs text-indigo-100">
            {pick === q.answer ? '✓ صح. ' : '✗ غلط. '}
            {q.why}
          </p>
        )}
        <div className="flex items-center justify-between text-[11px] text-indigo-300">
          <span>سؤال {(i % CODE_QUESTIONS.length) + 1} من {CODE_QUESTIONS.length} · صح: {ok}</span>
          {answered && (
            <button type="button" onClick={() => { setI(i + 1); setPick(null); }} className={`${btn} bg-cyan-500 text-slate-950 border-cyan-300`}>
              السؤال اللي بعده
            </button>
          )}
        </div>
      </div>
    </section>
  );
};

/* ---------------------------------------------------------------- dispatcher */
export const SpecialtyLabs: React.FC<{ group: string }> = ({ group }) => {
  switch (group) {
    case 'plc_electrical':
      return <LadderLab />;
    case 'mechatronics':
      return <MotorLab />;
    case 'renewable_energy':
      return <SolarLab />;
    case 'networks_telecom':
      return <SubnetPractice />;
    case 'programming_ai':
      return <CodePractice />;
    default:
      return <CodePractice />;
  }
};

export const LAB_HEADLINE: Record<string, string> = {
  programming_ai: 'ابدأ من هنا (برمجة): تمرين الكود ← البوابات المنطقية ← مشخّص الأكواد',
  plc_electrical: 'ابدأ من هنا (كهرباء وPLC): محاكي المحرك ← البوابات ← قانون أوم',
  mechatronics: 'ابدأ من هنا (ميكاترونيكس): محاكي المحرك ← البوابات ← قانون أوم',
  networks_telecom: 'ابدأ من هنا (شبكات): حاسبة الـ Subnet ← تمرين الشبكات ← مشخّص الأعطال',
  renewable_energy: 'ابدأ من هنا (طاقة متجددة): محاكي الألواح الشمسية ← قانون أوم',
};
