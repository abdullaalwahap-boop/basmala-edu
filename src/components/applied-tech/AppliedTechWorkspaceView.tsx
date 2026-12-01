import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Bot,
  Briefcase,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Cpu,
  Factory,
  Globe,
  Loader2,
  Menu,
  Pencil,
  Plus,
  School,
  Send,
  ShieldCheck,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import appliedTechHero from '../../assets/images/applied_tech_workshop_hero_1795267560081.jpg';
import appliedTechCircuitLab from '../../assets/images/applied_tech_circuit_lab_1795267545151.jpg';
import { apiRequest, getLocalizedError } from '../../api';
import { DashboardSnapshot, Language, NavSection } from '../../types';
import { NotificationsBell } from '../NotificationsBell';
import { SoundControlsPill } from '../SoundControlsPill';
import { playSfx } from '../../utils/soundEngine';
import { AppliedSnippetItem, AppliedTechLabPanel } from './AppliedTechLabPanel';

interface CompetencyItem {
  id: number;
  specialty: string;
  unit_code: string;
  title_en: string;
  title_ar: string;
  category: 'hardware' | 'software' | 'safety' | 'diagnostic' | string;
  status: 'not_started' | 'practicing' | 'mastered' | string;
  evidence_note: string;
}

interface TrainingLogItem {
  id: number;
  log_date: string;
  site_name: string;
  hours_logged: number;
  skills_practiced: string;
  mentor_feedback: string;
  day_type: 'factory' | 'workshop' | 'school' | string;
}

interface AppliedTechOverviewPayload {
  specialty: string;
  dayMode: 'school_day' | 'factory_day';
  systemCode: string;
  gradeNameAr: string;
  gradeNameEn: string;
  competencies: CompetencyItem[];
  trainingLogs: TrainingLogItem[];
  totalTrainingHours: number;
  snippets?: AppliedSnippetItem[];
}

interface AppliedTechWorkspaceViewProps {
  lang: Language;
  snapshot: DashboardSnapshot;
  onToggleLang: () => void;
  onOpenMobileMenu: () => void;
  onNavigate: (nav: NavSection) => void;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  onBuddyEvent: (msgEn: string, msgAr: string) => void;
  onQuickAiPrompt?: (prompt: string) => void;
}

const SPECIALTY_OPTIONS = [
  { id: 'programming_ai', ar: 'البرمجة والذكاء الاصطناعي', en: 'Programming & AI' },
  { id: 'plc_electrical', ar: 'الكهرباء والتحكم الآلي PLC', en: 'Electrical & PLC Control' },
  { id: 'mechatronics', ar: 'الميكاترونيكس والروبوتات', en: 'Mechatronics & Robotics' },
  { id: 'networks_telecom', ar: 'الشبكات والاتصالات', en: 'Networks & Telecom' },
  { id: 'renewable_energy', ar: 'الطاقة المتجددة', en: 'Renewable Energy' },
];

const CAT_AR: Record<string, string> = { hardware: 'تنفيذ عملي', software: 'برمجة وتوثيق', diagnostic: 'قياس وتشخيص', safety: 'سلامة مهنية' };

const GROUP_HERO: Record<string, { school: string; schoolDesc: string }> = {
  programming_ai: { school: 'يوم مدرسة ومعمل: اكتب كودك وجرّبه', schoolDesc: 'جرّب البوابات المنطقية، وشغّل أكواد بسيطة في المعمل، وتابع جداراتك.' },
  plc_electrical: { school: 'يوم مدرسة ومعمل: جرّب دوائرك ولوحة الـ PLC', schoolDesc: 'جرّب محاكي الـ Ladder وقانون أوم، وتابع جداراتك وسجّل تدريبك.' },
  mechatronics: { school: 'يوم مدرسة ومعمل: جرّب المحرك والتحكم', schoolDesc: 'شغّل محاكي المحرك والبوابات المنطقية، وتابع جداراتك وسجّل تدريبك.' },
  networks_telecom: { school: 'يوم مدرسة ومعمل: اشتغل على عناوين الشبكة', schoolDesc: 'استخدم حاسبة الشبكات وتمارين الـ Subnet، وتابع جداراتك.' },
  renewable_energy: { school: 'يوم مدرسة ومعمل: احسب طاقة اللوح الشمسي', schoolDesc: 'جرّب محاكي اللوح الشمسي وقانون أوم، وتابع جداراتك وسجّل تدريبك.' },
};

export const AppliedTechWorkspaceView: React.FC<AppliedTechWorkspaceViewProps> = ({
  lang,
  snapshot,
  onToggleLang,
  onOpenMobileMenu,
  onNavigate,
  onRefreshSnapshot,
  onBuddyEvent,
  onQuickAiPrompt,
}) => {
  const isAr = lang === 'ar';
  const [activeTab, setActiveTab] = useState<'hub' | 'lab' | 'competencies'>('hub');
  const [overview, setOverview] = useState<AppliedTechOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingMode, setSavingMode] = useState(false);

  // Training Log Form
  const [siteName, setSiteName] = useState('');
  const [hoursLogged, setHoursLogged] = useState(6);
  const [dayType, setDayType] = useState<'factory' | 'workshop' | 'school'>('factory');
  const [skillsPracticed, setSkillsPracticed] = useState('');
  const [mentorFeedback, setMentorFeedback] = useState('');
  const [loggingTraining, setLoggingTraining] = useState(false);

  // Quick Task & Quick AI Tutor State (Hub)
  const [quickTaskTitle, setQuickTaskTitle] = useState('');
  const [taskBusyId, setTaskBusyId] = useState<string | number | null>(null);
  const [quickAiInput, setQuickAiInput] = useState('');

  // New Competency & Evidence Note State
  const [newCompTitle, setNewCompTitle] = useState('');
  const [newCompCode, setNewCompCode] = useState('LAB-01');
  const [newCompCategory, setNewCompCategory] = useState<'hardware' | 'software' | 'safety' | 'diagnostic'>('hardware');
  const [addingComp, setAddingComp] = useState(false);
  const [editingCompId, setEditingCompId] = useState<number | null>(null);
  const [evidenceDraft, setEvidenceDraft] = useState('');

  const loadOverview = useCallback(async () => {
    try {
      setError(null);
      const data = await apiRequest<AppliedTechOverviewPayload>('/api/applied-tech/overview');
      setOverview(data);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleModeChange = async (nextDayMode?: 'school_day' | 'factory_day', nextSpecialty?: string) => {
    setSavingMode(true);
    playSfx('select');
    try {
      const res = await apiRequest<AppliedTechOverviewPayload & { snapshot?: DashboardSnapshot }>('/api/applied-tech/mode', {
        method: 'PATCH',
        body: JSON.stringify({ dayMode: nextDayMode, specialty: nextSpecialty }),
      });
      setOverview(res);
      if (res.snapshot) onRefreshSnapshot(res.snapshot);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSavingMode(false);
    }
  };

  const handleLogTraining = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siteName.trim() || !skillsPracticed.trim() || loggingTraining) return;
    setLoggingTraining(true);
    try {
      const res = await apiRequest<AppliedTechOverviewPayload & { snapshot?: DashboardSnapshot }>(
        '/api/applied-tech/training-logs',
        {
          method: 'POST',
          body: JSON.stringify({
            siteName: siteName.trim(),
            hoursLogged,
            dayType,
            skillsPracticed: skillsPracticed.trim(),
            mentorFeedback: mentorFeedback.trim(),
          }),
        }
      );
      setOverview(res);
      setSiteName('');
      setSkillsPracticed('');
      setMentorFeedback('');
      if (res.snapshot) onRefreshSnapshot(res.snapshot);
      onBuddyEvent('Logged practical workshop hours! (+15 XP)', 'تم تسجيل ساعات التدريب العملي بنجاح! (+15 XP)');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoggingTraining(false);
    }
  };

  const handleToggleTodayTask = async (taskId: number, currentStatus: string) => {
    setError(null);
    setTaskBusyId(taskId);
    const nextStatus = currentStatus === 'completed' ? 'pending' : 'completed';
    try {
      const res = await apiRequest<{ snapshot: DashboardSnapshot }>(`/api/tasks/${taskId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      onRefreshSnapshot(res.snapshot);
      playSfx(nextStatus === 'completed' ? 'xp' : 'tap');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setTaskBusyId(null);
    }
  };

  const handleQuickAddTodayTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTaskTitle.trim() || taskBusyId === 'add') return;
    setError(null);
    setTaskBusyId('add');
    try {
      const res = await apiRequest<{ snapshot: DashboardSnapshot }>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: quickTaskTitle.trim(),
          subjectId: snapshot.subjects[0]?.id || undefined,
          scheduledDate: new Date().toISOString().slice(0, 10),
          durationMinutes: 40,
          category: 'study',
        }),
      });
      onRefreshSnapshot(res.snapshot);
      setQuickTaskTitle('');
      playSfx('success');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setTaskBusyId(null);
    }
  };

  const handleRebalanceOverdue = async () => {
    setError(null);
    setTaskBusyId('adapt');
    try {
      const res = await apiRequest<{ snapshot: DashboardSnapshot; messageEn: string; messageAr: string }>(
        '/api/study-plan/adapt',
        { method: 'POST', body: JSON.stringify({ reason: 'rebalance' }) }
      );
      onRefreshSnapshot(res.snapshot);
      onBuddyEvent(res.messageEn, res.messageAr);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setTaskBusyId(null);
    }
  };

  const handleSaveCompetencyEvidence = async (comp: CompetencyItem) => {
    setError(null);
    try {
      const res = await apiRequest<AppliedTechOverviewPayload & { snapshot?: DashboardSnapshot }>(
        `/api/applied-tech/competencies/${comp.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ evidenceNote: evidenceDraft.trim() }),
        }
      );
      setOverview(res);
      if (res.snapshot) onRefreshSnapshot(res.snapshot);
      setEditingCompId(null);
      setEvidenceDraft('');
      playSfx('success');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleDeleteLog = async (id: number) => {
    try {
      const res = await apiRequest<AppliedTechOverviewPayload>(`/api/applied-tech/training-logs/${id}`, {
        method: 'DELETE',
      });
      setOverview(res);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleAdvanceCompetency = async (comp: CompetencyItem) => {
    const nextStatus =
      comp.status === 'not_started' ? 'practicing' : comp.status === 'practicing' ? 'mastered' : 'not_started';
    try {
      const res = await apiRequest<AppliedTechOverviewPayload & { xpAwarded?: number; snapshot?: DashboardSnapshot }>(
        `/api/applied-tech/competencies/${comp.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      setOverview(res);
      if (res.snapshot) onRefreshSnapshot(res.snapshot);
      if (res.xpAwarded) {
        onBuddyEvent(`Competency mastered! (+${res.xpAwarded} XP)`, `أحسنت! أتقنت جدارة عملية جديدة (+${res.xpAwarded} XP)`);
      } else {
        playSfx('tap');
      }
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleAddCompetency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCompTitle.trim() || addingComp) return;
    setAddingComp(true);
    try {
      const res = await apiRequest<AppliedTechOverviewPayload>('/api/applied-tech/competencies', {
        method: 'POST',
        body: JSON.stringify({
          titleAr: newCompTitle.trim(),
          titleEn: newCompTitle.trim(),
          unitCode: newCompCode.trim() || 'PRAC',
          category: newCompCategory,
        }),
      });
      setOverview(res);
      setNewCompTitle('');
      playSfx('success');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setAddingComp(false);
    }
  };

  const competencies = overview?.competencies || [];
  const masteredCount = competencies.filter((c) => c.status === 'mastered').length;
  const dayMode = overview?.dayMode || 'school_day';
  const currentSpec = SPECIALTY_OPTIONS.find((s) => s.id === overview?.specialty) || SPECIALTY_OPTIONS[0];

  return (
    <div
      className="min-h-screen w-full text-white relative overflow-x-clip"
      style={{
        background:
          'radial-gradient(960px 440px at 85% 6%, rgba(6, 182, 212, 0.2), transparent), radial-gradient(700px 420px at 10% 80%, rgba(124, 58, 237, 0.22), transparent), linear-gradient(155deg, #0D0A2B 0%, #171243 52%, #0F0B2E 100%)',
      }}
    >
      <div className="relative z-10 max-w-[1380px] mx-auto px-3.5 sm:px-6 py-4 space-y-5">
        {/* Clean Single-Row Top Header */}
        <header className="no-print flex items-center justify-between gap-3 pb-3 border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="sm:hidden p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-white/10 text-white cursor-pointer shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-2xl font-extrabold text-white truncate">
                {isAr ? `مركز التكنولوجيا التطبيقية · ${snapshot.user.full_name}` : `Applied Tech Hub · ${snapshot.user.full_name}`}
              </h1>
              <div className="text-xs text-cyan-200/85 truncate flex items-center gap-1.5">
                <span>{isAr ? currentSpec.ar : currentSpec.en}</span>
                <span aria-hidden="true">·</span>
                <span>{isAr ? overview?.gradeNameAr || 'المسار التطبيقي' : overview?.gradeNameEn || 'Applied Tech Track'}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <SoundControlsPill lang={lang} />
            <NotificationsBell
              lang={lang}
              snapshot={snapshot}
              onRefreshSnapshot={onRefreshSnapshot}
              variant="square"
            />
            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-indigo-100 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5 text-cyan-300" />
              <span>{isAr ? 'English' : 'العربية'}</span>
            </button>
          </div>
        </header>

        {/* Illustrated Workshop Hero Banner */}
        <section className="no-print relative rounded-3xl overflow-hidden border border-cyan-400/25 bg-[#120D38]">
          <img
            src={appliedTechHero}
            alt={isAr ? 'ورشة ومسار التكنولوجيا التطبيقية الذكية' : 'Applied Technology Smart Engineering Workshop'}
            referrerPolicy="no-referrer"
            className="w-full h-[240px] sm:h-[270px] object-cover object-center select-none pointer-events-none rtl:-scale-x-100"
          />
          <div
            aria-hidden="true"
            className={`absolute inset-0 pointer-events-none ${
              isAr
                ? 'bg-gradient-to-l from-[#0B0826]/95 via-[#0B0826]/75 to-transparent'
                : 'bg-gradient-to-r from-[#0B0826]/95 via-[#0B0826]/75 to-transparent'
            }`}
          />
          <div className="absolute inset-0 p-5 sm:p-7 flex flex-col justify-between max-w-2xl">
            <div className="space-y-2">
              <div className="text-xs font-bold text-cyan-300">
                {isAr ? 'بيئة مخصصة لطلبة التكنولوجيا التطبيقية' : 'Dedicated Applied Technology Track'}
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-black text-white leading-tight">
                {dayMode === 'factory_day'
                  ? isAr
                    ? 'اليوم يوم تدريب مصنع/شركة — ركّز على العملي وسجل يوميتك'
                    : 'Factory Training Day — Log Practice & Keep Study Light'
                  : isAr
                  ? (GROUP_HERO[overview?.specialty || 'programming_ai'] || GROUP_HERO.programming_ai).school
                  : 'School & Lab Day — Build Circuits, Debug Code & Master Skills'}
              </h2>
              <p className="text-xs sm:text-sm text-indigo-100/90 max-w-xl">
                {dayMode === 'factory_day'
                  ? isAr
                    ? 'بعد يوم التدريب الطويل، وثّق ساعاتك في سجل المصنع وراجع بالدروس الصوتية أو ماسح الصور في 15 دقيقة.'
                    : 'Document your workshop hours and stick to quick audio/Snap & Solve micro-reviews.'
                  : isAr
                  ? (GROUP_HERO[overview?.specialty || 'programming_ai'] || GROUP_HERO.programming_ai).schoolDesc
                  : 'Simulate logic gates and circuits, diagnose code faults, and track your competencies.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Day Mode Toggle */}
              <div className="inline-flex items-center p-1 rounded-xl bg-[#0B0826]/90 border border-white/15">
                <button
                  type="button"
                  disabled={savingMode}
                  onClick={() => handleModeChange('school_day')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                    dayMode === 'school_day' ? 'bg-cyan-500 text-slate-950' : 'text-indigo-200 hover:text-white'
                  }`}
                >
                  <School className="w-3.5 h-3.5" />
                  <span>{isAr ? 'يوم مدرسة ومعمل' : 'School & Lab Day'}</span>
                </button>
                <button
                  type="button"
                  disabled={savingMode}
                  onClick={() => handleModeChange('factory_day')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                    dayMode === 'factory_day' ? 'bg-amber-400 text-slate-950' : 'text-indigo-200 hover:text-white'
                  }`}
                >
                  <Factory className="w-3.5 h-3.5" />
                  <span>{isAr ? 'يوم تدريب مصنع' : 'Factory Training Day'}</span>
                </button>
              </div>

              <div className="px-3 py-2 rounded-xl bg-[#0B0826]/90 border border-white/15 text-xs font-bold text-white max-w-[260px] truncate" title={isAr ? 'تخصصك (بيتغير من الإعدادات)' : 'Your specialization (change it in Settings)'}>
                {snapshot.profile.ats_specialization_name || (isAr ? currentSpec.ar : currentSpec.en)}
              </div>
            </div>
          </div>
        </section>

        {/* Full-Width 4-Column Tabular KPI Strip */}
        <section className="no-print grid grid-cols-2 lg:grid-cols-3 gap-3.5">
          <div className="rounded-2xl bg-[#161240] border border-white/10 p-4">
            <div className="text-xs text-indigo-200/80">{isAr ? 'الجدارات المُتقَنة' : 'Mastered Competencies'}</div>
            <div className="font-display text-2xl font-black text-emerald-300 mt-1 tabular-nums">
              {masteredCount} / {competencies.length}
            </div>
          </div>
          <div className="rounded-2xl bg-[#161240] border border-white/10 p-4">
            <div className="text-xs text-indigo-200/80">{isAr ? 'ساعات التدريب الميداني' : 'Factory Training Hours'}</div>
            <div className="font-display text-2xl font-black text-amber-300 mt-1 tabular-nums">
              {overview?.totalTrainingHours ?? 0} {isAr ? 'ساعة' : 'hrs'}
            </div>
          </div>
          <div className="rounded-2xl bg-[#161240] border border-white/10 p-4">
            <div className="text-xs text-indigo-200/80">{isAr ? 'نقاط الخبرة (XP)' : 'Unified XP'}</div>
            <div className="font-display text-2xl font-black text-violet-300 mt-1 tabular-nums">
              {snapshot.stats.totalPoints} XP
            </div>
          </div>
        </section>

        {/* Workspace Segmented Navigation Tabs */}
        <div className="no-print flex items-center gap-1.5 p-1.5 rounded-2xl bg-[#141038] border border-white/10 overflow-x-auto no-scrollbar">
          {[
            { id: 'hub' as const, icon: Briefcase, ar: 'سجل المصنع والانطلاق السريع', en: 'Factory Log & Quick Launch' },
            { id: 'lab' as const, icon: Cpu, ar: 'المختبر العملي والأكواد والدوائر', en: 'Circuits, Logic & AI Debugger' },
            { id: 'competencies' as const, icon: ClipboardCheck, ar: 'سجل الجدارات العملية', en: 'Competencies Checklist' },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  playSfx('select');
                  setActiveTab(tab.id);
                }}
                className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                  active ? 'bg-gradient-to-r from-[#06B6D4] to-[#6366F1] text-white' : 'text-indigo-200 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{isAr ? tab.ar : tab.en}</span>
              </button>
            );
          })}
        </div>

        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-200">{error}</div>
        )}

        {loading && !overview ? (
          <div className="py-16 flex items-center justify-center gap-2 text-sm text-indigo-200">
            <Loader2 className="w-5 h-5 animate-spin text-cyan-300" />
            <span>{isAr ? 'جاري تجهيز مركز التكنولوجيا التطبيقية...' : 'Loading Applied Tech workspace...'}</span>
          </div>
        ) : activeTab === 'hub' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Quick Access to Core Tools + Visual Lab Teaser */}
            <div className="lg:col-span-5 space-y-5">
              <div className="rounded-3xl bg-[#161240] border border-white/10 overflow-hidden">
                <img
                  src={appliedTechCircuitLab}
                  alt={isAr ? 'معمل الدوائر والأكواد العملي' : 'Electronics & Code Practical Workbench'}
                  referrerPolicy="no-referrer"
                  className="w-full h-44 object-cover"
                />
                <div className="p-5 space-y-3">
                  <h3 className="font-display text-lg font-extrabold text-white">
                    {isAr ? 'أدواتك العملية اليومية بدون بحث' : 'Direct Practical Tools'}
                  </h3>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => onNavigate('smart-lab')}
                      className="p-3 rounded-xl bg-[#0D0A2B] hover:bg-cyan-500/15 border border-white/10 text-start cursor-pointer transition-colors"
                    >
                      <Camera className="w-4 h-4 text-cyan-300 mb-1.5" />
                      <div className="text-xs font-extrabold text-white">{isAr ? 'ماسح المسائل والرسومات' : 'Snap & Solve'}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('lab')}
                      className="p-3 rounded-xl bg-[#0D0A2B] hover:bg-violet-500/15 border border-white/10 text-start cursor-pointer transition-colors"
                    >
                      <Wrench className="w-4 h-4 text-violet-300 mb-1.5" />
                      <div className="text-xs font-extrabold text-white">{isAr ? 'مُشخّص الأكواد والأعطال' : 'Code Debugger'}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('materials')}
                      className="p-3 rounded-xl bg-[#0D0A2B] hover:bg-emerald-500/15 border border-white/10 text-start cursor-pointer transition-colors"
                    >
                      <BookOpen className="w-4 h-4 text-emerald-300 mb-1.5" />
                      <div className="text-xs font-extrabold text-white">{isAr ? 'ملفاتي وملاحظاتي' : 'My Materials'}</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('study-plan')}
                      className="p-3 rounded-xl bg-[#0D0A2B] hover:bg-amber-500/15 border border-white/10 text-start cursor-pointer transition-colors"
                    >
                      <CalendarDays className="w-4 h-4 text-amber-300 mb-1.5" />
                      <div className="text-xs font-extrabold text-white">{isAr ? 'جدول المدرسة والمصنع' : 'My Study Plan'}</div>
                    </button>
                  </div>
                </div>
              </div>

              {/* Today's Study Tasks, Upcoming Exams & Quick AI Tutor */}
              <div className="rounded-3xl bg-[#161240] border border-white/10 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-base font-extrabold text-white flex items-center gap-2">
                    <Clock className="w-4 h-4 text-cyan-300" />
                    <span>{isAr ? 'مهام اليوم والامتحانات' : "Today's Tasks & Exams"}</span>
                  </h3>
                  {snapshot.stats.overdueCount > 0 && (
                    <button
                      type="button"
                      disabled={taskBusyId === 'adapt'}
                      onClick={handleRebalanceOverdue}
                      className="px-2.5 py-1 rounded-lg bg-amber-400/20 border border-amber-300/40 text-[11px] font-bold text-amber-200 cursor-pointer"
                    >
                      {isAr ? `إعادة جدولة (${snapshot.stats.overdueCount})` : `Rebalance (${snapshot.stats.overdueCount})`}
                    </button>
                  )}
                </div>

                <form onSubmit={handleQuickAddTodayTask} className="flex gap-2">
                  <input
                    type="text"
                    value={quickTaskTitle}
                    onChange={(e) => setQuickTaskTitle(e.target.value)}
                    placeholder={isAr ? 'أضف مهمة سريعة لليوم...' : 'Quick add task for today...'}
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#0D0A2B] border border-white/15 text-xs text-white"
                  />
                  <button
                    type="submit"
                    disabled={taskBusyId === 'add' || !quickTaskTitle.trim()}
                    className="px-3 py-2 rounded-xl bg-cyan-500 text-slate-950 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    +
                  </button>
                </form>

                {snapshot.todayTasks.length === 0 ? (
                  <p className="text-xs text-indigo-200/70">
                    {isAr ? 'لا توجد مهام مجدولة لليوم بعد — أضف مهمة أو افتح خطتك.' : 'No tasks scheduled today yet.'}
                  </p>
                ) : (
                  <div className="space-y-2 max-h-[190px] overflow-y-auto">
                    {snapshot.todayTasks.slice(0, 5).map((task) => {
                      const done = task.status === 'completed';
                      return (
                        <button
                          key={task.id}
                          type="button"
                          disabled={taskBusyId === task.id}
                          onClick={() => handleToggleTodayTask(task.id, task.status)}
                          className={`w-full text-start p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs cursor-pointer ${
                            done
                              ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-100'
                              : 'bg-[#0D0A2B] border-white/10 text-white hover:border-cyan-400/40'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <CheckCircle2 className={`w-4 h-4 shrink-0 ${done ? 'text-emerald-400' : 'text-slate-500'}`} />
                            <span className={`truncate font-semibold ${done ? 'line-through opacity-75' : ''}`}>
                              {task.title}
                            </span>
                          </div>
                          <span className="text-[10px] text-cyan-300 tabular-nums shrink-0">{task.duration_minutes}m</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {snapshot.stats.nearestExamDaysLeft !== null && snapshot.stats.nearestExamDaysLeft !== undefined && (
                  <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-300 tabular-nums">
                      {isAr
                        ? `التقييم / الامتحان القادم بعد ${snapshot.stats.nearestExamDaysLeft} يوم`
                        : `Next exam/assessment in ${snapshot.stats.nearestExamDaysLeft} days`}
                    </span>
                    <button
                      type="button"
                      onClick={() => onNavigate('study-plan')}
                      className="text-[11px] font-bold text-cyan-300 hover:underline cursor-pointer"
                    >
                      {isAr ? 'فتح الجدول' : 'View Plan'}
                    </button>
                  </div>
                )}

                {onQuickAiPrompt && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!quickAiInput.trim()) return;
                      onQuickAiPrompt(quickAiInput.trim());
                    }}
                    className="pt-2 border-t border-white/10 flex gap-2"
                  >
                    <input
                      type="text"
                      value={quickAiInput}
                      onChange={(e) => setQuickAiInput(e.target.value)}
                      placeholder={isAr ? 'اسأل المعلم الذكي عن تخصصك...' : 'Ask AI Tutor about your track...'}
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#0D0A2B] border border-violet-300/25 text-xs text-white"
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Bot className="w-3.5 h-3.5" />
                      <Send className="w-3 h-3" />
                    </button>
                  </form>
                )}
              </div>
            </div>

            {/* Right: Factory / Workshop Training Logbook */}
            <div className="lg:col-span-7 rounded-3xl bg-[#161240] border border-white/10 p-5 sm:p-6 space-y-5">
              <div>
                <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                  <Factory className="w-5 h-5 text-amber-300" />
                  <span>{isAr ? 'سجل التدريب الميداني بالمصنع والورشة (Logbook)' : 'Factory & Workshop Training Logbook'}</span>
                </h3>
                <p className="text-xs text-indigo-200/80 mt-0.5">
                  {isAr
                    ? 'اختياري: وثّق ساعات التدريب في الشركة أو الورشة والمهارة اللي طبقتها (+15 XP لكل يوم). الساعات الافتراضية 6، غيّرها لو مختلفة.'
                    : 'Record practical hours spent in partner companies or workshops (+15 XP per entry).'}
                </p>
              </div>

              <form onSubmit={handleLogTraining} className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-4 rounded-2xl bg-[#0D0A2B] border border-white/10">
                <input
                  type="text"
                  value={siteName}
                  onChange={(e) => setSiteName(e.target.value)}
                  placeholder={isAr ? 'اسم الشركة / المصنع / المعمل (مثال: مصنع العربي)' : 'Company / Factory / Lab name'}
                  className="sm:col-span-5 px-3 py-2.5 rounded-xl bg-[#161240] border border-white/15 text-xs text-white"
                />
                <select
                  value={dayType}
                  onChange={(e) => setDayType(e.target.value as 'factory' | 'workshop' | 'school')}
                  className="sm:col-span-4 px-3 py-2.5 rounded-xl bg-[#161240] border border-white/15 text-xs text-white"
                >
                  <option value="factory">{isAr ? 'تدريب مصنع / شركة' : 'Factory / Company'}</option>
                  <option value="workshop">{isAr ? 'ورشة / معمل عملي' : 'School Workshop'}</option>
                  <option value="school">{isAr ? 'تطبيق مشروع' : 'Project Lab'}</option>
                </select>
                <div className="sm:col-span-3 flex items-center gap-2">
                  <input
                    type="number"
                    min={0.5}
                    max={14}
                    step={0.5}
                    value={hoursLogged}
                    onChange={(e) => setHoursLogged(Number(e.target.value))}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#161240] border border-white/15 text-xs text-white tabular-nums"
                  />
                  <span className="text-xs text-indigo-200 shrink-0">{isAr ? 'س' : 'h'}</span>
                </div>
                <input
                  type="text"
                  value={skillsPracticed}
                  onChange={(e) => setSkillsPracticed(e.target.value)}
                  placeholder={isAr ? 'ماذا طبقت عملياً اليوم؟ (مثال: توصيل حساس تقارب وبرمجة المؤقت)' : 'Skills practiced today...'}
                  className="sm:col-span-12 px-3 py-2.5 rounded-xl bg-[#161240] border border-white/15 text-xs text-white"
                />
                <input
                  type="text"
                  value={mentorFeedback}
                  onChange={(e) => setMentorFeedback(e.target.value)}
                  placeholder={isAr ? 'ملاحظات المشرف الصناعي أو التقييم (اختياري)...' : 'Industry mentor / supervisor note (optional)...'}
                  className="sm:col-span-9 px-3 py-2.5 rounded-xl bg-[#161240] border border-white/15 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={loggingTraining || !siteName.trim() || !skillsPracticed.trim()}
                  className="sm:col-span-3 py-2.5 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-50 text-xs font-extrabold text-slate-950 inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {loggingTraining ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{isAr ? 'تسجيل' : 'Log Hours'}</span>
                </button>
              </form>

              <div className="space-y-2.5 max-h-[300px] overflow-y-auto">
                {overview?.trainingLogs.length === 0 ? (
                  <div className="py-8 text-center text-xs text-indigo-200/70">
                    {isAr ? 'لم تسجل ساعات تدريب ميداني بعد — أضف أول يوم تدريب بالأعلى.' : 'No factory/workshop logs yet.'}
                  </div>
                ) : (
                  overview?.trainingLogs.map((log) => (
                    <div
                      key={log.id}
                      className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#0D0A2B] border border-white/10"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-white truncate">{log.site_name}</div>
                        <div className="text-xs text-indigo-200/85 mt-0.5 line-clamp-1">{log.skills_practiced}</div>
                        {log.mentor_feedback && (
                          <div className="text-[11px] text-cyan-200/85 mt-0.5">
                            {isAr ? `ملاحظة المشرف: ${log.mentor_feedback}` : `Mentor note: ${log.mentor_feedback}`}
                          </div>
                        )}
                        <div className="text-[11px] text-indigo-300/75 mt-1 tabular-nums flex items-center gap-2">
                          <span>{log.log_date}</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-300 font-bold">{log.hours_logged} {isAr ? 'ساعات' : 'hrs'}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteLog(log.id)}
                        className="p-2 rounded-lg text-indigo-300 hover:text-rose-300 hover:bg-white/5 cursor-pointer shrink-0"
                        aria-label="Delete log"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        ) : activeTab === 'lab' ? (
          <AppliedTechLabPanel
            lang={lang}
            group={overview?.specialty || "programming_ai"}
            snippets={overview?.snippets || []}
            onRefreshSnapshot={onRefreshSnapshot}
            onDiagnosisSaved={loadOverview}
          />
        ) : activeTab === 'competencies' ? (
          <div className="space-y-5">
            <div className="rounded-3xl bg-[#161240] border border-white/10 p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-emerald-300" />
                    <span>{isAr ? 'قائمة الجدارات والمهارات العملية' : 'Practical Competencies (Jadarah) Log'}</span>
                  </h3>
                  <p className="text-xs text-indigo-200/80">
                    {isAr
                      ? 'الجدارة هي مهارة عملية لازم تثبت إنك نفذتها. اضغط على زر الحالة لتغييرها، واكتب «دليل التنفيذ»: صورة أو ملاحظة قصيرة تثبت إنك عملتها (+20 XP لما تتقنها).'
                      : 'Click any competency status button to advance progress and earn +20 XP on mastery.'}
                  </p>
                </div>
              </div>

              <form onSubmit={handleAddCompetency} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 p-3.5 rounded-2xl bg-[#0D0A2B] border border-white/10">
                <input
                  type="text"
                  value={newCompCode}
                  onChange={(e) => setNewCompCode(e.target.value)}
                  placeholder={isAr ? 'كود (اختياري)' : 'Code'}
                  className="sm:col-span-2 px-3 py-2 rounded-xl bg-[#161240] border border-white/15 text-xs font-mono text-white"
                />
                <input
                  type="text"
                  value={newCompTitle}
                  onChange={(e) => setNewCompTitle(e.target.value)}
                  placeholder={isAr ? 'أضف جدارة أو مهارة جديدة للتخصص...' : 'Add a new practical competency...'}
                  className="sm:col-span-6 px-3 py-2 rounded-xl bg-[#161240] border border-white/15 text-xs text-white"
                />
                <select
                  value={newCompCategory}
                  onChange={(e) => setNewCompCategory(e.target.value as typeof newCompCategory)}
                  className="sm:col-span-2 px-3 py-2 rounded-xl bg-[#161240] border border-white/15 text-xs text-white"
                >
                  <option value="hardware">{isAr ? 'تنفيذ عملي' : 'Hardware'}</option>
                  <option value="software">{isAr ? 'برمجة وتوثيق' : 'Software'}</option>
                  <option value="diagnostic">{isAr ? 'قياس وتشخيص' : 'Diagnostic'}</option>
                  <option value="safety">{isAr ? 'سلامة مهنية' : 'Safety'}</option>
                </select>
                <button
                  type="submit"
                  disabled={addingComp || newCompTitle.trim().length < 3}
                  className="sm:col-span-2 py-2 px-3 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-50 text-xs font-extrabold text-slate-950 cursor-pointer whitespace-nowrap"
                >
                  {isAr ? 'إضافة جدارة' : 'Add Skill'}
                </button>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {competencies.map((comp) => {
                  const statusLabel =
                    comp.status === 'mastered'
                      ? isAr
                        ? 'مُتقَنة ✓'
                        : 'Mastered ✓'
                      : comp.status === 'practicing'
                      ? isAr
                        ? 'قيد التدريب'
                        : 'Practicing'
                      : isAr
                      ? 'لم تبدأ'
                      : 'Not Started';

                  const statusCls =
                    comp.status === 'mastered'
                      ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                      : comp.status === 'practicing'
                      ? 'bg-amber-500/20 border-amber-400/45 text-amber-200'
                      : 'bg-white/5 border-white/15 text-indigo-200';

                  return (
                    <div
                      key={comp.id}
                      className="rounded-2xl bg-[#0D0A2B] border border-white/10 p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="text-[11px] text-cyan-300 font-mono">
                            {comp.unit_code} · {isAr ? CAT_AR[comp.category] || comp.category : comp.category}
                          </div>
                          <div className="text-sm font-bold text-white leading-snug">
                            {isAr ? comp.title_ar : comp.title_en}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAdvanceCompetency(comp)}
                          className={`px-3 py-2 rounded-xl border text-xs font-extrabold cursor-pointer shrink-0 whitespace-nowrap ${statusCls}`}
                        >
                          {statusLabel}
                        </button>
                      </div>

                      {editingCompId === comp.id ? (
                        <div className="flex items-center gap-2 pt-1">
                          <input
                            type="text"
                            value={evidenceDraft}
                            onChange={(e) => setEvidenceDraft(e.target.value)}
                            placeholder={isAr ? 'اكتب دليل التنفيذ العملي أو رابط المشروع...' : 'Add practical evidence note...'}
                            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#161240] border border-cyan-400/40 text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveCompetencyEvidence(comp)}
                            className="p-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 cursor-pointer"
                            title={isAr ? 'حفظ الدليل' : 'Save note'}
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCompId(null);
                              setEvidenceDraft('');
                            }}
                            className="p-1.5 rounded-lg bg-white/10 text-indigo-200 hover:bg-white/20 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-indigo-200/75">
                          <span className="truncate">
                            {comp.evidence_note
                              ? `${isAr ? 'دليل التنفيذ:' : 'Evidence:'} ${comp.evidence_note}`
                              : isAr
                              ? 'لا يوجد دليل عملي مسجل بعد'
                              : 'No practical evidence recorded yet'}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCompId(comp.id);
                              setEvidenceDraft(comp.evidence_note || '');
                            }}
                            className="inline-flex items-center gap-1 text-cyan-300 hover:underline shrink-0 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>{comp.evidence_note ? (isAr ? 'تعديل' : 'Edit') : isAr ? 'أضف دليل' : 'Add Note'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};
