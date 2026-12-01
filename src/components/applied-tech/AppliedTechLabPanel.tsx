import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  Cpu,
  HelpCircle,
  Loader2,
  Sparkles,
  Wrench,
  Zap,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { DashboardSnapshot, Language } from '../../types';
import { playSfx } from '../../utils/soundEngine';
import { SpecialtyLabs } from './SpecialtyLabs';

export interface DiagnosticResult {
  rootCause: string;
  safetyWarning: string;
  fixSteps: string[];
  correctedSnippet: string;
  practiceQuestion: string;
}

export interface AppliedSnippetItem {
  id: number;
  title: string;
  language: string;
  code_text: string;
  created_at?: string;
  diagnosis: DiagnosticResult | null;
}

interface AppliedTechLabPanelProps {
  lang: Language;
  snippets?: AppliedSnippetItem[];
  onRefreshSnapshot?: (next: DashboardSnapshot) => void;
  onDiagnosisSaved?: () => void;
  group?: string;
}

type GateType = 'AND' | 'OR' | 'XOR' | 'NAND' | 'NOR';

function evalGate(gate: GateType, a: boolean, b: boolean): boolean {
  switch (gate) {
    case 'AND':
      return a && b;
    case 'OR':
      return a || b;
    case 'XOR':
      return a !== b;
    case 'NAND':
      return !(a && b);
    case 'NOR':
      return !(a || b);
  }
}

export const AppliedTechLabPanel: React.FC<AppliedTechLabPanelProps> = ({
  lang,
  snippets = [],
  onRefreshSnapshot,
  onDiagnosisSaved,
  group: groupProp = 'programming_ai',
}) => {
  const group = groupProp === 'other' ? 'programming_ai' : groupProp;
  const isAr = lang === 'ar';
  const showGates = group === 'programming_ai' || group === 'plc_electrical' || group === 'mechatronics';
  const showOhm = group === 'plc_electrical' || group === 'mechatronics' || group === 'renewable_energy';
  const showNet = group === 'networks_telecom';
  const [cidr, setCidr] = useState('192.168.10.37/26');
  const netInfo = useMemo(() => {
    const m = cidr.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/);
    if (!m) return null;
    const o = m.slice(1, 5).map(Number);
    const bits = Number(m[5]);
    if (o.some((x) => x > 255) || bits > 32) return null;
    const ip = ((o[0] << 24) | (o[1] << 16) | (o[2] << 8) | o[3]) >>> 0;
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    const net = (ip & mask) >>> 0;
    const bc = (net | (~mask >>> 0)) >>> 0;
    const fmt = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
    const hosts = bits >= 31 ? (bits === 32 ? 1 : 2) : Math.pow(2, 32 - bits) - 2;
    return {
      mask: fmt(mask),
      net: fmt(net),
      bc: fmt(bc),
      first: bits >= 31 ? fmt(net) : fmt(net + 1),
      last: bits >= 31 ? fmt(bc) : fmt(bc - 1),
      hosts,
    };
  }, [cidr]);

  // 1. Logic Gate Simulator State
  const [gate, setGate] = useState<GateType>('AND');
  const [inputA, setInputA] = useState<boolean>(true);
  const [inputB, setInputB] = useState<boolean>(false);
  const gateOut = evalGate(gate, inputA, inputB);

  // 2. Ohm's Law & DC Circuit Simulator State
  const [voltage, setVoltage] = useState<number>(12);
  const [resistance, setResistance] = useState<number>(220);

  const circuit = useMemo(() => {
    const currentAmps = voltage / resistance;
    const currentMa = currentAmps * 1000;
    const powerWatts = voltage * currentAmps;
    const overload = powerWatts > 1.5;
    return { currentAmps, currentMa, powerWatts, overload };
  }, [voltage, resistance]);

  // 3. AI Practical Troubleshooter & Code Debugger State
  const [domain, setDomain] = useState<'arduino_cpp' | 'python' | 'plc_ladder' | 'electrical_circuit' | 'networks'>(
    group === 'programming_ai' ? 'python' : group === 'plc_electrical' ? 'plc_ladder' : group === 'networks_telecom' ? 'networks' : group === 'renewable_energy' ? 'electrical_circuit' : 'arduino_cpp'
  );
  const [title, setTitle] = useState('');
  const [codeOrSymptom, setCodeOrSymptom] = useState('');
  const [saveToNotes, setSaveToNotes] = useState(true);
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagError, setDiagError] = useState<string | null>(null);
  const [diagnosis, setDiagnosis] = useState<DiagnosticResult | null>(null);

  const handleDiagnose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!codeOrSymptom.trim() || diagnosing) return;
    setDiagnosing(true);
    setDiagError(null);
    playSfx('aiSend');
    try {
      const res = await apiRequest<{
        ok: boolean;
        diagnosis: DiagnosticResult;
        snapshot?: DashboardSnapshot;
      }>('/api/applied-tech/diagnose', {
        method: 'POST',
        body: JSON.stringify({
          lang,
          domain,
          title: title.trim() || undefined,
          codeOrSymptom: codeOrSymptom.trim(),
          saveToNotes,
        }),
      });
      setDiagnosis(res.diagnosis);
      if (res.snapshot && onRefreshSnapshot) {
        onRefreshSnapshot(res.snapshot);
      }
      onDiagnosisSaved?.();
      playSfx('xp');
    } catch (err) {
      setDiagError(getLocalizedError(err, lang));
    } finally {
      setDiagnosing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Row 1: Two Interactive Offline Hardware/Electronics Simulators */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="lg:col-span-2"><SpecialtyLabs group={group} /></div>
        {showNet && (
          <section className="rounded-3xl bg-[#15113B] border border-cyan-400/25 p-5 sm:p-6 space-y-4 lg:col-span-2" data-testid="subnet-lab">
            <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
              <Cpu className="w-5 h-5 text-cyan-300" />
              <span>{isAr ? 'حاسبة الشبكات الفرعية (Subnet Lab)' : 'Subnet Calculator Lab'}</span>
            </h3>
            <p className="text-xs text-indigo-200/80">
              {isAr ? 'اكتب عنوان IP مع الـ prefix (مثال 192.168.10.37/26) وشوف الشبكة والبث وعدد الأجهزة.' : 'Enter an IP with prefix (e.g. 192.168.10.37/26) to see network, broadcast and host range.'}
            </p>
            <input
              value={cidr}
              onChange={(e) => setCidr(e.target.value)}
              dir="ltr"
              className="w-full sm:w-72 px-3 py-2 rounded-xl bg-[#100C2E] border border-white/15 text-sm font-mono text-cyan-100"
            />
            {netInfo ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs" dir="ltr">
                {[
                  ['Subnet mask', netInfo.mask],
                  ['Network', netInfo.net],
                  ['Broadcast', netInfo.bc],
                  ['First host', netInfo.first],
                  ['Last host', netInfo.last],
                  ['Usable hosts', String(netInfo.hosts)],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-xl bg-white/5 border border-white/10 px-3 py-2">
                    <div className="text-[10px] text-indigo-300">{k}</div>
                    <div className="font-mono font-bold text-white">{v}</div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-amber-200">{isAr ? 'صيغة غير صحيحة. مثال: 10.0.0.5/24' : 'Invalid format. Example: 10.0.0.5/24'}</p>
            )}
          </section>
        )}
        {/* Simulator A: Interactive Logic Gates */}
        {showGates && <section className="rounded-3xl bg-[#15113B] border border-cyan-400/25 p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                <Cpu className="w-5 h-5 text-cyan-300" />
                <span>{isAr ? 'محاكي البوابات المنطقية (Logic Gates)' : 'Interactive Logic Gates Simulator'}</span>
              </h3>
              <p className="text-xs text-indigo-200/80 mt-0.5">
                {isAr ? 'بدّل المداخل A و B وشاهد الخرج وجدول الحقيقة فوراً.' : 'Toggle inputs A & B to observe gate output and truth table.'}
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0D0A2B] border border-white/10">
              {(['AND', 'OR', 'XOR', 'NAND', 'NOR'] as GateType[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => {
                    playSfx('select');
                    setGate(g);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold cursor-pointer transition-colors whitespace-nowrap ${
                    gate === g ? 'bg-cyan-500 text-slate-950' : 'text-indigo-200 hover:text-white'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
            {/* Interactive Inputs & Output SVG */}
            <div className="sm:col-span-7 rounded-2xl bg-[#0D0A2B] border border-white/10 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    playSfx('tap');
                    setInputA((v) => !v);
                  }}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-mono font-extrabold cursor-pointer transition-all min-h-[40px] ${
                    inputA
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                      : 'bg-white/5 border-white/15 text-slate-300'
                  }`}
                >
                  A = {inputA ? '1 (HIGH)' : '0 (LOW)'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playSfx('tap');
                    setInputB((v) => !v);
                  }}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-mono font-extrabold cursor-pointer transition-all min-h-[40px] ${
                    inputB
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                      : 'bg-white/5 border-white/15 text-slate-300'
                  }`}
                >
                  B = {inputB ? '1 (HIGH)' : '0 (LOW)'}
                </button>
              </div>

              <svg viewBox="0 0 320 130" className="w-full h-32">
                {/* Input Wires */}
                <line
                  x1="20"
                  y1="42"
                  x2="115"
                  y2="42"
                  stroke={inputA ? '#10B981' : '#475569'}
                  strokeWidth="4"
                  strokeLinecap="round"
                />
                <line
                  x1="20"
                  y1="88"
                  x2="115"
                  y2="88"
                  stroke={inputB ? '#10B981' : '#475569'}
                  strokeWidth="4"
                  strokeLinecap="round"
                />
                <text x="12" y="34" fill="#CBD5E1" fontSize="11" fontFamily="monospace">
                  A:{inputA ? '1' : '0'}
                </text>
                <text x="12" y="106" fill="#CBD5E1" fontSize="11" fontFamily="monospace">
                  B:{inputB ? '1' : '0'}
                </text>

                {/* Gate Body */}
                <rect
                  x="115"
                  y="24"
                  width="92"
                  height="82"
                  rx="18"
                  fill="#1D1754"
                  stroke={gateOut ? '#22D3EE' : '#6366F1'}
                  strokeWidth="2.5"
                />
                <text
                  x="161"
                  y="70"
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="16"
                  fontWeight="bold"
                  fontFamily="monospace"
                >
                  {gate}
                </text>

                {/* Output Wire & LED */}
                <line
                  x1="207"
                  y1="65"
                  x2="275"
                  y2="65"
                  stroke={gateOut ? '#22D3EE' : '#475569'}
                  strokeWidth="4"
                  strokeLinecap="round"
                />
                <circle
                  cx="288"
                  cy="65"
                  r="14"
                  fill={gateOut ? '#22D3EE' : '#1E293B'}
                  stroke={gateOut ? '#A5F3FC' : '#475569'}
                  strokeWidth="3"
                />
                <text x="288" y="69" textAnchor="middle" fill={gateOut ? '#082F49' : '#94A3B8'} fontSize="11" fontWeight="bold" fontFamily="monospace">
                  {gateOut ? '1' : '0'}
                </text>
              </svg>

              <div className="flex items-center justify-between text-xs pt-1 border-t border-white/10">
                <span className="text-indigo-200">{isAr ? 'حالة الخرج (Output Q):' : 'Output State (Q):'}</span>
                <span className={`font-mono font-bold ${gateOut ? 'text-cyan-300' : 'text-slate-400'}`}>
                  {gateOut ? (isAr ? '● فعّال HIGH (1)' : '● ACTIVE HIGH (1)') : isAr ? '○ منطفئ LOW (0)' : '○ LOW (0)'}
                </span>
              </div>
            </div>

            {/* Truth Table */}
            <div className="sm:col-span-5 rounded-2xl bg-[#0D0A2B] border border-white/10 p-3.5">
              <div className="text-xs font-bold text-indigo-200 mb-2">
                {isAr ? 'جدول الحقيقة المباشر' : 'Live Truth Table'}
              </div>
              <table dir="ltr" className="w-full text-xs font-mono tabular-nums text-center">
                <thead>
                  <tr className="text-indigo-300 border-b border-white/10">
                    <th className="py-1.5">A</th>
                    <th className="py-1.5">B</th>
                    <th className="py-1.5">Q</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    [false, false],
                    [false, true],
                    [true, false],
                    [true, true],
                  ].map(([a, b], idx) => {
                    const activeRow = a === inputA && b === inputB;
                    const q = evalGate(gate, a, b);
                    return (
                      <tr
                        key={idx}
                        className={activeRow ? 'bg-cyan-500/20 text-cyan-200 font-bold' : 'text-indigo-100/75'}
                      >
                        <td className="py-1.5">{a ? '1' : '0'}</td>
                        <td className="py-1.5">{b ? '1' : '0'}</td>
                        <td className="py-1.5">{q ? '1' : '0'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>}

        {/* Simulator B: Interactive Ohm's Law & Power Circuit */}
        {showOhm && <section className="rounded-3xl bg-[#15113B] border border-violet-400/25 p-5 sm:p-6 space-y-5">
          <div>
            <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
              <Zap className="w-5 h-5 text-amber-300" />
              <span>{isAr ? 'مختبر قانون أوم والدائرة الكهربية (Ohm Lab)' : 'DC Circuit & Ohm’s Law Simulator'}</span>
            </h3>
            <p className="text-xs text-indigo-200/80 mt-0.5">
              {isAr
                ? 'اضبط الجهد والمقاومة لقياس شدة التيار والقدرة وحماية الدائرة من الحمل الزائد.'
                : 'Tune supply voltage and load resistance to compute live current (I) and thermal power (P).'}
            </p>
          </div>

          <div className="rounded-2xl bg-[#0D0A2B] border border-white/10 p-4">
            <svg viewBox="0 0 340 120" className="w-full h-28">
              <rect
                x="42"
                y="24"
                width="256"
                height="72"
                rx="14"
                fill="none"
                stroke={circuit.overload ? '#F43F5E' : '#22D3EE'}
                strokeWidth="3.5"
                strokeDasharray="10 6"
              />
              {/* Battery Source */}
              <rect x="20" y="38" width="46" height="44" rx="10" fill="#1E1B4B" stroke="#FBBF24" strokeWidth="2" />
              <text x="43" y="64" textAnchor="middle" fill="#FDE68A" fontSize="12" fontWeight="bold" fontFamily="monospace">
                {voltage}V
              </text>
              {/* Resistor Load */}
              <rect x="132" y="10" width="76" height="28" rx="8" fill="#1E1B4B" stroke="#A78BFA" strokeWidth="2" />
              <text x="170" y="28" textAnchor="middle" fill="#EDE9FE" fontSize="11" fontWeight="bold" fontFamily="monospace">
                {resistance} Ω
              </text>
              {/* Ammeter */}
              <rect
                x="272"
                y="38"
                width="54"
                height="44"
                rx="10"
                fill="#1E1B4B"
                stroke={circuit.overload ? '#FB7185' : '#34D399'}
                strokeWidth="2"
              />
              <text
                x="299"
                y="64"
                textAnchor="middle"
                fill={circuit.overload ? '#FDA4AF' : '#6EE7B7'}
                fontSize="11"
                fontWeight="bold"
                fontFamily="monospace"
              >
                {circuit.currentMa.toFixed(0)}mA
              </text>
            </svg>

            <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/10 text-center tabular-nums">
              <div>
                <div className="text-[11px] text-indigo-300">{isAr ? 'التيار (I = V/R)' : 'Current (I)'}</div>
                <div className="font-mono text-sm font-extrabold text-emerald-300">
                  {circuit.currentMa >= 1000
                    ? `${circuit.currentAmps.toFixed(2)} A`
                    : `${circuit.currentMa.toFixed(1)} mA`}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-indigo-300">{isAr ? 'القدرة (P = V×I)' : 'Power (P)'}</div>
                <div dir="ltr" className={`font-mono text-sm font-extrabold ${circuit.overload ? 'text-rose-300' : 'text-cyan-300'}`}>
                  {circuit.powerWatts.toFixed(2)} W
                </div>
              </div>
              <div>
                <div className="text-[11px] text-indigo-300">{isAr ? 'الحالة الحرارية' : 'Load State'}</div>
                <div className={`text-xs font-extrabold ${circuit.overload ? 'text-rose-300' : 'text-emerald-300'}`}>
                  {circuit.overload ? (isAr ? '▲ حمل زائد!' : '▲ OVERLOAD') : isAr ? '● آمن' : '● NOMINAL'}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex justify-between text-xs font-bold mb-1.5 tabular-nums">
                <span className="text-indigo-200">{isAr ? 'جهد المصدر (V)' : 'Supply Voltage (V)'}</span>
                <span dir="ltr" className="font-mono text-amber-300">{voltage} V</span>
              </div>
              <input
                type="range"
                min={1}
                max={24}
                step={1}
                value={voltage}
                onChange={(e) => setVoltage(Number(e.target.value))}
                className="w-full accent-amber-400 cursor-pointer"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs font-bold mb-1.5 tabular-nums">
                <span className="text-indigo-200">{isAr ? 'المقاومة (R)' : 'Resistance (R)'}</span>
                <span dir="ltr" className="font-mono text-violet-300">{resistance} Ω</span>
              </div>
              <input
                type="range"
                min={10}
                max={1000}
                step={10}
                value={resistance}
                onChange={(e) => setResistance(Number(e.target.value))}
                className="w-full accent-violet-400 cursor-pointer"
              />
            </div>
          </div>
        </section>}
      </div>

      {/* Row 2: AI Practical Code & Fault Troubleshooter */}
      <section className="rounded-3xl bg-[#15113B] border border-violet-300/25 p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg sm:text-xl font-extrabold text-white flex items-center gap-2">
              <Wrench className="w-5 h-5 text-cyan-300" />
              <span>
                {isAr
                  ? 'مُشخّص الأعطال والأكواد العملي (AI Lab Debugger)'
                  : 'Practical Fault & Code Troubleshooter'}
              </span>
            </h3>
            <p className="text-xs text-indigo-200/80 mt-0.5">
              {isAr
                ? 'الصق كود Arduino / Python / PLC أو اوصف عطل في الورشة — يكتشف السبب الجذري، ينبّهك للأمان، ويحفظه في ملاحظاتك (+20 XP).'
                : 'Paste Arduino/Python/PLC code or describe a workshop fault for root-cause steps, safety warning, and library saving (+20 XP).'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-indigo-300">جرّب مثال:</span>
          {[
            ['arduino_cpp', 'الموتور بيدور ثانية ويفصل', 'مثال: الموتور بيدور ثانية ويفصل لوحده والفيوز سليم'],
            ['python', 'كود بايثون بيدي IndexError', 'for i in range(5):\n    print(nums[i])  # nums فيها 3 عناصر بس'],
            ['networks', 'جهاز مش بيجيب إنترنت', 'الجهاز واخد IP يبدأ بـ 169.254 ومش بيفتح أي موقع'],
          ].map(([d, t, v]) => (
            <button key={t} type="button" onClick={() => { setDomain(d as typeof domain); setTitle(t); setCodeOrSymptom(v); }} className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/15 text-indigo-100 cursor-pointer hover:bg-white/10">{t}</button>
          ))}
        </div>
        <form onSubmit={handleDiagnose} className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-indigo-200 mb-1">
                  {isAr ? 'المجال التقني' : 'Technical Domain'}
                </label>
                <select
                  value={domain}
                  onChange={(e) => setDomain(e.target.value as typeof domain)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#0D0A2B] border border-white/15 text-xs font-bold text-white"
                >
                  <option value="arduino_cpp">Arduino / C++ Embedded</option>
                  <option value="python">Python / AI Script</option>
                  <option value="plc_ladder">PLC Ladder Logic</option>
                  <option value="electrical_circuit">{isAr ? 'أعطال كهرباء ودوائر' : 'Electrical Fault'}</option>
                  <option value="networks">{isAr ? 'شبكات واتصالات' : 'Networking / VLAN'}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-indigo-200 mb-1">
                  {isAr ? 'عنوان المشكلة / الكود' : 'Issue / Snippet Title'}
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={isAr ? 'مثال: حساس المسافة يقرأ صفر' : 'e.g. Ultrasonic sensor reads 0'}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#0D0A2B] border border-white/15 text-xs text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-indigo-200 mb-1">
                {isAr ? 'الكود البرمجي أو وصف العطل بالورشة' : 'Code Snippet or Workshop Fault Description'}
              </label>
              <textarea
                rows={6}
                value={codeOrSymptom}
                onChange={(e) => setCodeOrSymptom(e.target.value)}
                placeholder={
                  isAr
                    ? 'اكتب الكود هنا أو اشرح ما يحدث: مثلاً الموتور بيدور ثانية ويفصل أو كود Python بيدي IndexError...'
                    : 'Paste your code or describe the symptom here...'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0D0A2B] border border-white/15 text-xs font-mono text-cyan-100 placeholder:text-indigo-300/50"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-indigo-100 cursor-pointer">
              <input
                type="checkbox"
                checked={saveToNotes}
                onChange={(e) => setSaveToNotes(e.target.checked)}
                className="rounded accent-cyan-400"
              />
              <span>{isAr ? 'احفظ التشخيص والكود المصحح تلقائياً في ملاحظات موادي' : 'Save diagnosis & fixed snippet to My Materials notes'}</span>
            </label>

            {diagError && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200">
                {diagError}
              </div>
            )}

            <button
              type="submit"
              disabled={diagnosing || codeOrSymptom.trim().length < 5}
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#06B6D4] to-[#7C3AED] hover:opacity-95 disabled:opacity-50 text-sm font-extrabold text-white inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {diagnosing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{isAr ? 'تشخيص وإصلاح الآن (+20 XP)' : 'Diagnose & Fix Now (+20 XP)'}</span>
            </button>
            {codeOrSymptom.trim().length < 5 && (
              <p className="text-[11px] text-indigo-300">الزرار هيشتغل أول ما تكتب وصف العطل (5 حروف على الأقل). الميزة دي بتحتاج الذكاء الاصطناعي، ولو مش متاح هتظهرلك رسالة. المحاكيات اللي فوق شغالة دايماً.</p>
            )}
          </div>

          <div className="lg:col-span-7 rounded-2xl bg-[#0D0A2B] border border-white/10 p-5 flex flex-col justify-between">
            {!diagnosis ? (
              <div className="my-auto text-center space-y-2 py-8">
                <Wrench className="w-10 h-10 text-cyan-300/60 mx-auto" />
                <div className="text-sm font-bold text-white">
                  {isAr ? 'مساعدك الهندسي والبرمجي جاهز' : 'Your Lab & Code Troubleshooter is Ready'}
                </div>
                <p className="text-xs text-indigo-200/75 max-w-md mx-auto">
                  {isAr
                    ? 'اكتب أي كود (Python / Arduino / PLC) أو عطل عملي، وهتحصل على السبب الجذري وتنبيه السلامة المهنية والحل الصحيح.'
                    : 'Submit any code or practical fault to get root-cause analysis, safety alerts, fix steps, and a committee check question.'}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-400/35 text-xs text-amber-100 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-extrabold text-amber-200 mb-0.5">
                      {isAr ? 'تنبيه السلامة المهنية قبل الفحص:' : 'Workshop Safety Check:'}
                    </div>
                    <p>{diagnosis.safetyWarning}</p>
                  </div>
                </div>

                <div>
                  <div className="text-xs font-extrabold text-cyan-300 mb-1">
                    {isAr ? 'السبب الجذري للمشكلة:' : 'Root Cause:'}
                  </div>
                  <p className="text-xs sm:text-sm text-indigo-50 leading-relaxed">{diagnosis.rootCause}</p>
                </div>

                <div>
                  <div className="text-xs font-extrabold text-emerald-300 mb-1.5">
                    {isAr ? 'خطوات الإصلاح العملية:' : 'Practical Fix Steps:'}
                  </div>
                  <ul className="space-y-1.5">
                    {diagnosis.fixSteps.map((step, i) => (
                      <li key={i} className="text-xs text-indigo-100 flex items-start gap-2">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{step}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <div className="flex items-center justify-between text-xs font-extrabold text-violet-300 mb-1">
                    <span>{isAr ? 'الكود / المنطق المصحح:' : 'Corrected Code / Logic:'}</span>
                    {saveToNotes && (
                      <span className="inline-flex items-center gap-1 text-emerald-300">
                        <BookmarkCheck className="w-3.5 h-3.5" />
                        <span>{isAr ? 'محفوظ بملاحظاتك' : 'Saved to notes'}</span>
                      </span>
                    )}
                  </div>
                  <pre
                    dir="ltr"
                    className="p-3 rounded-xl bg-[#07051A] border border-white/10 text-[11px] font-mono text-cyan-200 overflow-x-auto leading-relaxed"
                  >
                    {diagnosis.correctedSnippet}
                  </pre>
                </div>

                <div className="p-3 rounded-xl bg-violet-500/15 border border-violet-400/30 text-xs text-indigo-100 flex items-start gap-2">
                  <HelpCircle className="w-4 h-4 text-violet-300 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold text-violet-200">
                      {isAr ? 'سؤال تقييم لجنة الجدارات: ' : 'Competency Review Question: '}
                    </span>
                    <span>{diagnosis.practiceQuestion}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
        </form>

        {snippets.length > 0 && (
          <div className="pt-4 border-t border-white/10 space-y-2.5">
            <div className="text-xs font-extrabold text-cyan-300">
              {isAr ? `سجل الأعطال والتشخيصات المحفوظة (${snippets.length})` : `Saved Diagnostic History (${snippets.length})`}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {snippets.map((sn) => (
                <button
                  key={sn.id}
                  type="button"
                  onClick={() => {
                    playSfx('tap');
                    setTitle(sn.title || '');
                    setCodeOrSymptom(sn.code_text || '');
                    if (
                      sn.language === 'arduino_cpp' ||
                      sn.language === 'python' ||
                      sn.language === 'plc_ladder' ||
                      sn.language === 'electrical_circuit' ||
                      sn.language === 'networks'
                    ) {
                      setDomain(sn.language);
                    }
                    if (sn.diagnosis) {
                      setDiagnosis(sn.diagnosis);
                    }
                  }}
                  className="text-start p-3 rounded-xl bg-[#0D0A2B] hover:bg-violet-500/15 border border-white/10 hover:border-cyan-400/40 transition-colors cursor-pointer space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white truncate">{sn.title || (isAr ? 'تشخيص عملي' : 'Lab Diagnostic')}</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-200 shrink-0">
                      {sn.language}
                    </span>
                  </div>
                  <div className="text-[11px] text-indigo-200/75 line-clamp-2">
                    {sn.diagnosis?.rootCause || sn.code_text}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
