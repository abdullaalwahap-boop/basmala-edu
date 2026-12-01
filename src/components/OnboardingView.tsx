import React, { useEffect, useState } from 'react';
import { Check, Globe, LogOut, Sparkles } from 'lucide-react';
import { apiRequest, getLocalizedError } from '../api';
import { getTranslations } from '../i18n/translations';
import { DashboardSnapshot, Language } from '../types';
import { SmartEduLogo } from './Logo';

interface OnboardingViewProps {
  lang: Language;
  onToggleLang: () => void;
  onLogout?: () => void;
  onCompleted: (snapshot: DashboardSnapshot) => void;
}

interface SystemRow {
  id: number;
  code: string;
  name_en: string;
  name_ar: string;
}

interface GradeRow {
  id: number;
  system_id: number;
  code: string;
  name_en: string;
  name_ar: string;
}

interface AtsSchoolTypeItem {
  id: number;
  nameAr: string;
  governorates: string;
  provisional: boolean;
}
interface AtsSchoolDetail {
  id: number;
  nameAr: string;
  provisional: boolean;
  cultural: string[];
  year1Extra: string[];
  specializations: Array<{ id: number; nameAr: string; nameEn: string; groupCode: string }>;
}

const ATS_CULTURAL_EN: Array<[string, string, string]> = [
  ['العربية', 'Arabic', 'اللغة العربية'],
  ['الإنجليزية', 'English', 'اللغة الإنجليزية'],
  ['الرياضيات', 'Mathematics', 'الرياضيات'],
  ['الفيزياء', 'Physics', 'الفيزياء'],
  ['الدينية', 'Religion', 'التربية الدينية'],
  ['ريادة', 'Entrepreneurship', 'ريادة الأعمال والابتكار'],
  ['الاجتماعية', 'Social Studies', 'الدراسات الاجتماعية'],
  ['الاقتصاد', 'Economics', 'الاقتصاد'],
];
const ATS_SKIP_CULTURAL = ['الرياضية', 'التوجيه', 'مهارات شخصية'];

function atsCulturalSubjects(cultural: string[]): Array<{ en: string; ar: string }> {
  const out: Array<{ en: string; ar: string }> = [];
  for (const c of cultural) {
    if (ATS_SKIP_CULTURAL.some((k) => c.includes(k))) continue;
    const hit = ATS_CULTURAL_EN.find(([k]) => c.includes(k));
    const item = hit ? { en: hit[1], ar: hit[2] } : { en: c, ar: c };
    if (!out.some((o) => o.en === item.en)) out.push(item);
  }
  return out;
}

const QUICK_SUBJECTS = [
  { en: 'Physics', ar: 'الفيزياء' },
  { en: 'Mathematics', ar: 'الرياضيات' },
  { en: 'Chemistry', ar: 'الكيمياء' },
  { en: 'Biology', ar: 'الأحياء' },
  { en: 'English', ar: 'اللغة الإنجليزية' },
  { en: 'Arabic', ar: 'اللغة العربية' },
  { en: 'Geography', ar: 'الجغرافيا' },
  { en: 'Psychology', ar: 'علم النفس' },
  { en: 'Programming', ar: 'البرمجة' },
  { en: 'History', ar: 'التاريخ' },
];

const THANAWIYA_STREAMS = [
  {
    id: 'general',
    ar: 'ثانوية عامة / عام (الصف الأول والثاني)',
    en: 'General Thanawiya (Grade 10 / 11)',
    subjects: ['Arabic', 'English', 'Physics', 'Mathematics', 'Chemistry'],
  },
  {
    id: 'science_bio',
    ar: 'ثالثة ثانوي — علمي علوم',
    en: 'Thanawiya Grade 12 — Science (Biology)',
    subjects: ['Arabic', 'English', 'Biology', 'Chemistry', 'Physics'],
  },
  {
    id: 'science_math',
    ar: 'ثالثة ثانوي — علمي رياضة',
    en: 'Thanawiya Grade 12 — Science (Math)',
    subjects: ['Arabic', 'English', 'Mathematics', 'Physics', 'Chemistry'],
  },
  {
    id: 'literary',
    ar: 'ثالثة ثانوي — أدبي',
    en: 'Thanawiya Grade 12 — Literary',
    subjects: ['Arabic', 'English', 'History', 'Geography', 'Psychology'],
  },
];

const APPLIED_TECH_SUBJECTS = [
  { en: 'PLC & Industrial Control', ar: 'التحكم الآلي PLC' },
  { en: 'Embedded Systems', ar: 'الأنظمة المدمجة' },
  { en: 'Python & AI', ar: 'البرمجة والذكاء الاصطناعي' },
  { en: 'Technical Drawing', ar: 'الرسم الهندسي والفني' },
  { en: 'Networks & Telecom', ar: 'الشبكات والاتصالات' },
  { en: 'Workshop Safety', ar: 'السلامة المهنية والورش' },
  { en: 'Applied Physics', ar: 'الفيزياء التطبيقية' },
  { en: 'Technical English', ar: 'الإنجليزية التقنية' },
];


export const OnboardingView: React.FC<OnboardingViewProps> = ({ lang, onToggleLang, onLogout, onCompleted }) => {
  const t = getTranslations(lang);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [systems, setSystems] = useState<SystemRow[]>([]);
  const [grades, setGrades] = useState<GradeRow[]>([]);

  const [systemId, setSystemId] = useState<number>(0);
  const [gradeId, setGradeId] = useState<number>(0);
  const [specialty, setSpecialty] = useState<string>('programming_ai');
  const [atsSchools, setAtsSchools] = useState<AtsSchoolTypeItem[]>([]);
  const [atsSearch, setAtsSearch] = useState('');
  const [schoolTypeId, setSchoolTypeId] = useState<number>(0);
  const [schoolDetail, setSchoolDetail] = useState<AtsSchoolDetail | null>(null);
  const [specializationId, setSpecializationId] = useState<number>(0);
  const [customSchoolName, setCustomSchoolName] = useState('');
  const [thanawiyaStream, setThanawiyaStream] = useState<string>('general');
  const [targetScoreGoal, setTargetScoreGoal] = useState<number>(304);
  const [targetCollege, setTargetCollege] = useState<string>('');
  const [selectedSubjects, setSelectedSubjects] = useState<string[]>(['Physics', 'Mathematics']);
  const [customSubjectInput, setCustomSubjectInput] = useState('');

  const [weeklyGoalTitle, setWeeklyGoalTitle] = useState('');
  const [examTitle, setExamTitle] = useState('');
  const [examSubject, setExamSubject] = useState('Physics');
  const [examDate, setExamDate] = useState(new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10));

  const [dailyMinutes, setDailyMinutes] = useState(120);
  const [availableWindows, setAvailableWindows] = useState('16:00-18:30, 19:30-21:00');
  const [unavailableWindows, setUnavailableWindows] = useState('08:00-14:30');
  const [personalActivities, setPersonalActivities] = useState('');
  const [studyStyle, setStudyStyle] = useState('active_recall');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTaxonomy = async (attempt = 0) => {
    try {
      const res = await apiRequest<{ systems?: SystemRow[]; grades?: GradeRow[] }>('/api/taxonomy');
      const nextSystems = Array.isArray(res?.systems) ? res.systems : [];
      const nextGrades = Array.isArray(res?.grades) ? res.grades : [];
      if (nextSystems.length === 0 && attempt < 2) {
        setTimeout(() => loadTaxonomy(attempt + 1), 800);
        return;
      }
      setSystems(nextSystems);
      setGrades(nextGrades);
      if (nextSystems[0]) {
        setSystemId(nextSystems[0].id);
        const firstGrade = nextGrades.find((g) => g.system_id === nextSystems[0].id);
        if (firstGrade) setGradeId(firstGrade.id);
      }
    } catch {
      if (attempt < 2) {
        setTimeout(() => loadTaxonomy(attempt + 1), 800);
      } else {
        setError(lang === 'ar' ? 'تعذّر تحميل الأنظمة التعليمية، أعد المحاولة.' : 'Could not load educational tracks. Please refresh.');
      }
    }
  };

  useEffect(() => {
    loadTaxonomy();
  }, []);

  const safeSystems = Array.isArray(systems) ? systems : [];
  const safeGrades = Array.isArray(grades) ? grades : [];
  const filteredGrades = safeGrades.filter((g) => g.system_id === systemId);
  const selectedSystem = safeSystems.find((s) => s.id === systemId);
  const isAppliedTech = selectedSystem?.code === 'applied_tech';
  const isThanawiya = selectedSystem?.code === 'thanawiya';
  useEffect(() => {
    if (!isAppliedTech || atsSchools.length > 0) return;
    apiRequest<{ schoolTypes: AtsSchoolTypeItem[] }>('/api/ats/school-types')
      .then((r) => setAtsSchools(r.schoolTypes || []))
      .catch(() => setAtsSchools([]));
  }, [isAppliedTech, atsSchools.length]);

  const handleSchoolTypeChange = async (id: number) => {
    setSchoolTypeId(id);
    setSpecializationId(0);
    setSchoolDetail(null);
    if (!id) {
      setSelectedSubjects(['Arabic', 'English', 'Mathematics', 'Physics']);
      return;
    }
    try {
      const d = await apiRequest<AtsSchoolDetail>(`/api/ats/school-types/${id}`);
      setSchoolDetail(d);
      setSelectedSubjects(atsCulturalSubjects(d.cultural).map((x) => x.en));
    } catch {
      setSchoolDetail(null);
    }
  };

  const handleSpecializationChange = (id: number) => {
    setSpecializationId(id);
    if (!schoolDetail) return;
    const spec = schoolDetail.specializations.find((x) => x.id === id);
    const base = atsCulturalSubjects(schoolDetail.cultural).map((x) => x.en);
    if (spec) {
      setSpecialty(spec.groupCode === 'other' ? 'programming_ai' : spec.groupCode);
      setSelectedSubjects([spec.nameAr, ...base]);
    } else {
      setSelectedSubjects(base);
    }
  };

  const atsCatalog = (() => {
    if (!schoolDetail) return APPLIED_TECH_SUBJECTS;
    const spec = schoolDetail.specializations.find((x) => x.id === specializationId);
    const list = atsCulturalSubjects(schoolDetail.cultural);
    if (spec) list.push({ en: spec.nameAr, ar: spec.nameAr });
    return list;
  })();
  const subjectCatalog = isAppliedTech ? atsCatalog : QUICK_SUBJECTS;
  const selectedGrade = safeGrades.find((g) => g.id === gradeId);
  const isFinalYear = selectedGrade?.code === 'g12';
  const visibleStreams = THANAWIYA_STREAMS.filter((st) => (isFinalYear ? st.id !== 'general' : st.id === 'general'));

  // Keep the stream consistent with the grade: grade 10/11 = general, grade 12 = pick a stream.
  const applyGradeChange = (nextGradeId: number) => {
    setGradeId(nextGradeId);
    const g = safeGrades.find((x) => x.id === nextGradeId);
    if (!isThanawiya || !g) return;
    if (g.code === 'g12') {
      const st = THANAWIYA_STREAMS.find((x) => x.id === 'science_bio')!;
      setThanawiyaStream(st.id);
      setSelectedSubjects(st.subjects);
      setExamSubject(st.subjects[0] || 'Physics');
    } else {
      const st = THANAWIYA_STREAMS[0];
      setThanawiyaStream(st.id);
      setSelectedSubjects(st.subjects);
      setExamSubject(st.subjects[0] || 'Physics');
    }
  };

  const toggleSubject = (name: string) => {
    setSelectedSubjects((prev) =>
      prev.includes(name) ? prev.filter((s) => s !== name) : [...prev, name]
    );
  };

  const handleNext = () => {
    setError(null);
    if (step === 1) {
      const extra = customSubjectInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const totalSubjects = Array.from(new Set([...selectedSubjects, ...extra]));
      if (!systemId || !gradeId) {
        setError(lang === 'ar' ? 'يرجى اختيار النظام التعليمي والصف.' : 'Please select your educational system and grade.');
        return;
      }
      if (totalSubjects.length === 0) {
        setError(lang === 'ar' ? 'يرجى اختيار مادة واحدة على الأقل.' : 'Please choose at least one subject.');
        return;
      }
      setSelectedSubjects(totalSubjects);
      setCustomSubjectInput('');
      setStep(2);
      return;
    }
    if (step === 2) {
      setStep(3);
    }
  };

  const handleFinish = async (useQuickDefaults = false) => {
    setError(null);
    if (isAppliedTech && schoolTypeId && !specializationId && (schoolDetail?.specializations.length || 0) > 0 && selectedGrade && selectedGrade.code !== 'at1') {
      setError(lang === 'ar' ? 'اختار تخصصك عشان نجهز موادك.' : 'Please choose your specialization.');
      return;
    }
    setLoading(true);
    try {
      const defaultSubjects = isAppliedTech
        ? ['Arabic', 'English', 'Mathematics', 'Physics']
        : ['Physics', 'Mathematics'];
      const activeSubjects = selectedSubjects.length > 0 ? selectedSubjects : defaultSubjects;
      const allKnownSubjects = [...QUICK_SUBJECTS, ...APPLIED_TECH_SUBJECTS, ...atsCatalog];
      const subjectsPayload = activeSubjects.map((s) => {
        const match = allKnownSubjects.find((q) => q.en.toLowerCase() === s.toLowerCase() || q.ar === s);
        return { name: match ? match.en : s, nameAr: match ? match.ar : s };
      });

      const resolvedGoal =
        (!useQuickDefaults && weeklyGoalTitle.trim()) ||
        (isAppliedTech
          ? lang === 'ar'
            ? 'إتقان جدارات التخصص وتوثيق ساعات التدريب العملي'
            : 'Master technical competencies and factory training'
          : lang === 'ar'
            ? 'تنظيم المذاكرة وبناء عادة يومية'
            : 'Build steady weekly study progress');

      const res = await apiRequest<{ snapshot: DashboardSnapshot }>('/api/onboarding', {
        method: 'POST',
        body: JSON.stringify({
          educationalSystemId: systemId || 1,
          gradeId: gradeId || 1,
          specialty: isAppliedTech ? specialty : undefined,
          schoolTypeId: isAppliedTech && schoolTypeId ? schoolTypeId : undefined,
          specializationId: isAppliedTech && specializationId ? specializationId : undefined,
          customSchoolName: isAppliedTech && !schoolTypeId ? customSchoolName.trim() : undefined,
          thanawiyaStream: isThanawiya ? thanawiyaStream : 'general',
          targetScoreGoal: isThanawiya ? Math.max(100, Math.min(320, Number(targetScoreGoal) || 304)) : undefined,
          targetScoreTotal: isThanawiya ? 320 : undefined,
          targetCollege: isThanawiya ? targetCollege.trim() : '',
          dayMode: 'school_day',
          preferredLanguage: lang,
          studyStyle,
          dailyAvailableMinutes: dailyMinutes,
          availableWindows: availableWindows.split(',').map((w) => w.trim()).filter(Boolean),
          unavailableWindows: unavailableWindows.split(',').map((w) => w.trim()).filter(Boolean),
          personalActivities: personalActivities.split(',').map((a) => a.trim()).filter(Boolean),
          subjects: subjectsPayload,
          weeklyGoalTitle: resolvedGoal,
          upcomingExam: !useQuickDefaults && examTitle.trim()
            ? { subject: examSubject, title: examTitle.trim(), date: examDate }
            : null,
        }),
      });
      onCompleted(res.snapshot);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  };

  const inputCls =
    'w-full px-3.5 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-cyan-400/70 transition-colors';

  return (
    <div
      className="min-h-screen text-white py-8 px-4 sm:px-6 relative overflow-x-hidden"
      style={{
        background:
          'radial-gradient(900px 450px at 80% 10%, rgba(124, 58, 237, 0.25), transparent), radial-gradient(700px 380px at 15% 85%, rgba(34, 211, 238, 0.12), transparent), linear-gradient(155deg, #0D0A2B 0%, #171246 55%, #0D0A2B 100%)',
      }}
    >
      <div className="relative z-10 max-w-3xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-7">
          <SmartEduLogo variant="cosmic" label={t.brand} />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => handleFinish(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-cyan-200 bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/35 rounded-full cursor-pointer transition-colors disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'تخطي والدخول مباشرة' : 'Skip & Start Studying'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold text-indigo-100 bg-white/10 hover:bg-white/15 border border-white/15 rounded-full cursor-pointer transition-colors"
            >
              <Globe className="w-3.5 h-3.5 text-cyan-300" />
              <span>{t.sidebar.switchLang}</span>
            </button>
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-200 hover:text-white bg-white/5 hover:bg-white/10 border border-white/15 rounded-full cursor-pointer transition-colors"
                title={t.sidebar.logout}
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t.sidebar.logout}</span>
              </button>
            )}
          </div>
        </div>

        <div className="bg-[#181343]/95 backdrop-blur-xl border border-violet-300/25 rounded-3xl p-6 sm:p-8 shadow-[0_24px_60px_rgba(7,5,24,0.6)]">
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white mb-2">
            {t.onboarding.title}
          </h1>
          <p className="text-sm text-indigo-200/85 mb-6">{t.onboarding.subtitle}</p>

          {/* Step Indicators */}
          <div className="grid grid-cols-3 gap-3 mb-7 pb-5 border-b border-white/10 text-xs font-bold">
            {[
              { n: 1, label: t.onboarding.step1 },
              { n: 2, label: t.onboarding.step2 },
              { n: 3, label: t.onboarding.step3 },
            ].map((s) => (
              <div
                key={s.n}
                className={`py-2.5 px-3 rounded-xl border text-center transition-colors ${
                  step === s.n
                    ? 'bg-gradient-to-r from-violet-600/45 to-indigo-600/45 border-violet-400/70 text-white shadow-[0_0_18px_rgba(139,92,246,0.35)]'
                    : step > s.n
                      ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                      : 'bg-[#100C2E]/70 border-white/10 text-indigo-300/70'
                }`}
              >
                {s.label}
              </div>
            ))}
          </div>

          {error && (
            <div className="mb-5 p-3.5 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs font-semibold text-rose-200">
              {error}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-indigo-200 mb-1.5">
                    {t.onboarding.system}
                  </label>
                  <select
                    value={systemId}
                    onChange={(e) => {
                      const nextId = Number(e.target.value);
                      setSystemId(nextId);
                      const first = safeGrades.find((g) => g.system_id === nextId);
                      if (first) setGradeId(first.id);
                      const sysObj = safeSystems.find((s) => s.id === nextId);
                      if (sysObj?.code === 'applied_tech') {
                        setSelectedSubjects(['Arabic', 'English', 'Mathematics', 'Physics']);
                        setExamSubject('Arabic');
                        setSchoolTypeId(0);
                        setSchoolDetail(null);
                        setSpecializationId(0);
                        setUnavailableWindows('07:30-16:30');
                        setAvailableWindows('17:30-21:00');
                      } else {
                        setSelectedSubjects(['Physics', 'Mathematics']);
                        setExamSubject('Physics');
                        setUnavailableWindows('08:00-14:30');
                        setAvailableWindows('16:00-18:30, 19:30-21:00');
                      }
                    }}
                    className={inputCls}
                  >
                    {safeSystems.map((sys) => (
                      <option key={sys.id} value={sys.id} className="bg-[#100C2E] text-white">
                        {lang === 'ar' ? sys.name_ar : sys.name_en}
                        {sys.code === 'thanawiya' || sys.code === 'applied_tech' ? '' : lang === 'ar' ? ' (قريباً)' : ' (coming soon)'}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-indigo-200 mb-1.5">
                    {t.onboarding.grade}
                  </label>
                  <select
                    value={gradeId}
                    onChange={(e) => applyGradeChange(Number(e.target.value))}
                    className={inputCls}
                  >
                    {filteredGrades.map((g) => (
                      <option key={g.id} value={g.id} className="bg-[#100C2E] text-white">
                        {lang === 'ar' ? g.name_ar : g.name_en}
                      </option>
                    ))}
                  </select>
                  {isAppliedTech && (
                    <p className="mt-1.5 text-[11px] text-indigo-200/80 leading-relaxed">
                      {lang === 'ar'
                        ? 'اختار سنتك الدراسية الحالية. بيها بنظبط لك المواد والخطة والجدارات المناسبة، وتقدر تغيّرها بعدين من الإعدادات.'
                        : 'Pick your current year. It tunes your subjects, plan and competencies, and you can change it later in Settings.'}
                    </p>
                  )}
                </div>
              </div>

              {isThanawiya && (
                <div className="p-4 rounded-2xl bg-violet-500/10 border border-violet-400/35 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="block text-xs font-extrabold text-violet-200">
                      {isFinalYear ? (lang === 'ar' ? 'شعبة الثانوية العامة والهدف الدراسي' : 'Thanawiya Stream & Target Score') : (lang === 'ar' ? 'هدفك الدراسي' : 'Your Study Goal')}
                    </label>
                    <span className="text-[11px] font-bold text-cyan-300">
                      {lang === 'ar' ? 'النظام الجديد / 320 درجة' : 'New System / 320 Marks'}
                    </span>
                  </div>
                  {isFinalYear && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {visibleStreams.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          setThanawiyaStream(st.id);
                          setSelectedSubjects(st.subjects);
                          setExamSubject(st.subjects[0] || 'Physics');
                        }}
                        className={`p-2.5 rounded-xl border text-start text-xs font-bold transition-all cursor-pointer ${
                          thanawiyaStream === st.id
                            ? 'bg-violet-600/45 border-cyan-300/70 text-white shadow-[0_0_12px_rgba(139,92,246,0.4)]'
                            : 'bg-[#100C2E] border-white/15 text-indigo-200 hover:border-violet-300/40'
                        }`}
                      >
                        {lang === 'ar' ? st.ar : st.en}
                      </button>
                    ))}
                  </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-bold text-indigo-200 mb-1">
                        {lang === 'ar' ? 'المجموع المستهدف (من 320)' : 'Target Score Goal (out of 320)'}
                      </label>
                      <input
                        type="number"
                        min={160}
                        max={320}
                        value={targetScoreGoal}
                        onChange={(e) => setTargetScoreGoal(Number(e.target.value))}
                        className={`${inputCls} tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-indigo-200 mb-1">
                        {lang === 'ar' ? 'الكلية أو الحلم المستهدف (اختياري)' : 'Target College / Goal (Optional)'}
                      </label>
                      <input
                        type="text"
                        value={targetCollege}
                        onChange={(e) => setTargetCollege(e.target.value)}
                        placeholder={lang === 'ar' ? 'مثال: طب بشري / هندسة / ألسن' : 'e.g., Medicine / Engineering'}
                        className={inputCls}
                      />
                    </div>
                  </div>
                </div>
              )}

              {isAppliedTech && (
                <div className="p-4 rounded-2xl bg-cyan-500/10 border border-cyan-400/35 space-y-3">
                  <label className="block text-xs font-extrabold text-cyan-200">
                    {lang === 'ar' ? 'مدرستك (نوع مدرسة التكنولوجيا التطبيقية)' : 'Your school (Applied Technology school type)'}
                  </label>
                  <input
                    type="text"
                    value={atsSearch}
                    onChange={(e) => setAtsSearch(e.target.value)}
                    placeholder={lang === 'ar' ? 'ابحث باسم المدرسة أو المحافظة' : 'Search by school name or governorate'}
                    className={inputCls}
                  />
                  <select
                    value={schoolTypeId}
                    onChange={(e) => handleSchoolTypeChange(Number(e.target.value))}
                    className={inputCls}
                  >
                    <option value={0} className="bg-[#100C2E] text-white">
                      {lang === 'ar' ? 'مدرستي مش في القائمة / لسه مختارتش' : 'My school is not listed / not chosen yet'}
                    </option>
                    {atsSchools
                      .filter((x) => !atsSearch.trim() || x.nameAr.includes(atsSearch.trim()) || x.governorates.includes(atsSearch.trim()))
                      .map((x) => (
                        <option key={x.id} value={x.id} className="bg-[#100C2E] text-white">
                          {x.nameAr}
                          {x.governorates ? ` - ${x.governorates.length > 50 ? `${x.governorates.slice(0, 50)}...` : x.governorates}` : ''}
                        </option>
                      ))}
                  </select>
                  {!schoolTypeId && (
                    <input
                      type="text"
                      value={customSchoolName}
                      onChange={(e) => setCustomSchoolName(e.target.value)}
                      placeholder={lang === 'ar' ? 'اكتب اسم مدرستك (اختياري)' : 'Type your school name (optional)'}
                      className={inputCls}
                    />
                  )}
                  {schoolDetail && (
                    <>
                      <label className="block text-xs font-extrabold text-cyan-200">
                        {lang === 'ar'
                          ? selectedGrade && selectedGrade.code !== 'at1'
                            ? 'التخصص'
                            : 'التخصص (اختياري في السنة الأولى)'
                          : selectedGrade && selectedGrade.code !== 'at1'
                            ? 'Specialization'
                            : 'Specialization (optional in year 1)'}
                      </label>
                      <select
                        value={specializationId}
                        onChange={(e) => handleSpecializationChange(Number(e.target.value))}
                        className={inputCls}
                      >
                        <option value={0} className="bg-[#100C2E] text-white">
                          {lang === 'ar' ? 'لسه مختارتش' : 'Not chosen yet'}
                        </option>
                        {schoolDetail.specializations.map((sp) => (
                          <option key={sp.id} value={sp.id} className="bg-[#100C2E] text-white">
                            {sp.nameAr}
                          </option>
                        ))}
                      </select>
                      {schoolDetail.specializations.length === 0 && (
                        <p className="text-[11px] text-cyan-200/90">
                          {lang === 'ar'
                            ? 'مفيش تخصصات مسجلة للمدرسة دي لسه. هنجهزلك المواد الوزارية، وتقدر تضيف مادة تخصصك بنفسك بعد كده.'
                            : 'No specializations listed for this school yet. We will set up the ministry subjects and you can add your own later.'}
                        </p>
                      )}
                      {schoolDetail.provisional && (
                        <p className="text-[11px] text-amber-200/90">
                          {lang === 'ar'
                            ? 'بيانات مبدئية: التخصصات والمواد دي مأخوذة من قوائم 2025/2026 وممكن تتغير. تقدر تعدّل موادك بنفسك تحت.'
                            : 'Provisional data: these specializations and subjects come from the 2025/2026 lists and may change. You can edit your subjects below.'}
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-indigo-200 mb-2">
                  {t.onboarding.subjectsLabel}
                </label>
                {(() => {
                  const renderChip = (subj: { en: string; ar: string }) => {
                    const active = selectedSubjects.includes(subj.en);
                    return (
                      <button
                        type="button"
                        key={subj.en}
                        onClick={() => toggleSubject(subj.en)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold rounded-xl border transition-all cursor-pointer ${
                          active
                            ? 'bg-[#5B21B6] text-white border-violet-300/80 shadow-[0_0_12px_rgba(91,33,182,0.5)]'
                            : 'bg-[#100C2E] text-indigo-200 border-white/15 hover:border-violet-300/40 hover:text-white'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5 text-cyan-200" />}
                        <span>{lang === 'ar' ? subj.ar : subj.en}</span>
                      </button>
                    );
                  };
                  const specName = isAppliedTech ? schoolDetail?.specializations.find((x) => x.id === specializationId)?.nameAr : undefined;
                  const specItem = specName ? subjectCatalog.find((x) => x.en === specName) : undefined;
                  if (isAppliedTech && specItem) {
                    const rest = subjectCatalog.filter((x) => x !== specItem);
                    return (
                      <div className="space-y-3 mb-3">
                        <div>
                          <div className="text-[11px] font-bold text-cyan-200 mb-1.5">{lang === 'ar' ? 'مادة تخصصك (الأهم)' : 'Your specialty subject (most important)'}</div>
                          <div className="flex flex-wrap gap-2">{renderChip(specItem)}</div>
                        </div>
                        <div>
                          <div className="text-[11px] font-bold text-indigo-200 mb-1.5">
                            {lang === 'ar' ? 'مواد المدرسة (عربي وإنجليزي ورياضيات وغيرها، دي مواد وزارية عامة)' : 'School subjects (general ministry subjects)'}
                          </div>
                          <div className="flex flex-wrap gap-2">{rest.map(renderChip)}</div>
                        </div>
                      </div>
                    );
                  }
                  return <div className="flex flex-wrap gap-2 mb-3">{subjectCatalog.map(renderChip)}</div>;
                })()}
                <input
                  type="text"
                  value={customSubjectInput}
                  onChange={(e) => setCustomSubjectInput(e.target.value)}
                  placeholder={t.onboarding.addSubjectPlaceholder}
                  className={inputCls}
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-5">
              <div>
                <label className="block text-xs font-bold text-indigo-200 mb-1.5">
                  {t.onboarding.weeklyGoal}
                </label>
                <input
                  type="text"
                  value={weeklyGoalTitle}
                  onChange={(e) => setWeeklyGoalTitle(e.target.value)}
                  placeholder={t.onboarding.weeklyGoalPlaceholder}
                  className={inputCls}
                />
              </div>

              <div className="pt-4 border-t border-white/10 space-y-4">
                <label className="block text-xs font-bold text-indigo-200">{t.onboarding.examTitle}</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    value={examTitle}
                    onChange={(e) => setExamTitle(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: اختبار الفيزياء النصفي' : 'e.g., Physics Midterm'}
                    className={`sm:col-span-1 ${inputCls}`}
                  />
                  <select
                    value={examSubject}
                    onChange={(e) => setExamSubject(e.target.value)}
                    className={inputCls}
                  >
                    {selectedSubjects.map((s) => {
                      const matched = [...QUICK_SUBJECTS, ...APPLIED_TECH_SUBJECTS, ...atsCatalog].find(
                        (item) => item.en.toLowerCase() === s.toLowerCase() || item.ar === s
                      );
                      const displayLabel = matched ? (lang === 'ar' ? matched.ar : matched.en) : s;
                      return (
                        <option key={s} value={s} className="bg-[#100C2E] text-white">
                          {displayLabel}
                        </option>
                      );
                    })}
                  </select>
                  <input
                    type="date"
                    value={examDate}
                    onChange={(e) => setExamDate(e.target.value)}
                    className={`${inputCls} tabular-nums`}
                  />
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-indigo-200 mb-1.5">
                    {t.onboarding.dailyMinutes}
                  </label>
                  <input
                    type="number"
                    min={30}
                    max={480}
                    value={dailyMinutes}
                    onChange={(e) => setDailyMinutes(Number(e.target.value))}
                    className={`${inputCls} tabular-nums`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-indigo-200 mb-1.5">
                    {t.onboarding.studyStyle}
                  </label>
                  <select
                    value={studyStyle}
                    onChange={(e) => setStudyStyle(e.target.value)}
                    className={inputCls}
                  >
                    {Object.entries(t.onboarding.styles).map(([key, label]) => (
                      <option key={key} value={key} className="bg-[#100C2E] text-white">
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-indigo-200 mb-1.5">
                  {t.onboarding.availableWindows}
                </label>
                <input
                  type="text"
                  value={availableWindows}
                  onChange={(e) => setAvailableWindows(e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-indigo-200 mb-1.5">
                  {t.onboarding.unavailableWindows}
                </label>
                <input
                  type="text"
                  value={unavailableWindows}
                  onChange={(e) => setUnavailableWindows(e.target.value)}
                  className={`${inputCls} font-mono`}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-indigo-200 mb-1.5">
                  {t.onboarding.personalActivities}
                </label>
                <input
                  type="text"
                  value={personalActivities}
                  onChange={(e) => setPersonalActivities(e.target.value)}
                  placeholder={lang === 'ar' ? 'اختياري: تدريب سباحة الثلاثاء 18:00' : 'Optional: Club practice Tue 18:00'}
                  className={inputCls}
                />
              </div>
            </div>
          )}

          <div className="mt-8 pt-6 border-t border-white/10 flex items-center justify-between gap-3">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStep((step - 1) as 1 | 2);
                }}
                className="px-4 py-2.5 text-sm font-bold text-indigo-100 bg-white/10 hover:bg-white/15 border border-white/15 rounded-xl cursor-pointer transition-colors"
              >
                {t.onboarding.back}
              </button>
            ) : (
              <button
                type="button"
                disabled={loading}
                onClick={() => handleFinish(true)}
                className="text-xs font-semibold text-indigo-300 hover:text-cyan-200 underline underline-offset-4 cursor-pointer disabled:opacity-50"
              >
                {lang === 'ar' ? 'تخطي الإعداد الآن' : 'Skip for now'}
              </button>
            )}

            {step < 3 ? (
              <button
                type="button"
                onClick={handleNext}
                className="px-6 py-2.5 text-sm font-extrabold text-white bg-[#6D28D9] hover:bg-[#5B21B6] border border-violet-300/40 rounded-xl shadow-[0_0_20px_rgba(109,40,217,0.45)] cursor-pointer transition-all"
              >
                {t.onboarding.next}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleFinish(false)}
                disabled={loading}
                className="px-6 py-2.5 text-sm font-extrabold text-white bg-[#6D28D9] hover:bg-[#5B21B6] border border-cyan-300/50 rounded-xl shadow-[0_0_22px_rgba(109,40,217,0.5)] disabled:opacity-60 cursor-pointer transition-all"
              >
                {loading ? '...' : t.onboarding.finish}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
