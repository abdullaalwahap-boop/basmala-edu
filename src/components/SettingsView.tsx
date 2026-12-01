import React, { useEffect, useState } from 'react';
import {
  GraduationCap,
  KeyRound,
  MessageSquarePlus,
  RotateCcw,
  Save,
  Send,
  Settings2,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../api';
import { getTranslations } from '../i18n/translations';
import { DashboardSnapshot, Language } from '../types';
import { PWAInstallButton } from './PWAInstallButton';
import {
  AiVoiceName,
  getSoundPreferences,
  playAiVoice,
  playSfx,
  SoundPreferences,
  subscribeSoundPreferences,
  updateSoundPreferences,
} from '../utils/soundEngine';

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

interface SettingsViewProps {
  lang: Language;
  snapshot: DashboardSnapshot;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  onResetOnboarding?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  lang,
  snapshot,
  onRefreshSnapshot,
  onResetOnboarding,
}) => {
  const t = getTranslations(lang);
  const isAr = lang === 'ar';

  const [fullName, setFullName] = useState(snapshot.user.full_name);
  const [studyStyle, setStudyStyle] = useState(snapshot.profile.study_style || 'active_recall');
  const [dailyMinutes, setDailyMinutes] = useState(snapshot.profile.daily_available_minutes || 120);
  const [availableWindows, setAvailableWindows] = useState(() => {
    try {
      return (JSON.parse(snapshot.profile.available_windows_json || '[]') as string[]).join(', ');
    } catch {
      return '16:00-18:30, 19:30-21:00';
    }
  });
  const [unavailableWindows, setUnavailableWindows] = useState(() => {
    try {
      return (JSON.parse(snapshot.profile.unavailable_windows_json || '[]') as string[]).join(', ');
    } catch {
      return '08:00-14:30';
    }
  });
  const [resetSubjectsForSystem, setResetSubjectsForSystem] = useState(true);

  const [systems, setSystems] = useState<SystemRow[]>([]);
  const [grades, setGrades] = useState<GradeRow[]>([]);
  const [educationalSystemId, setEducationalSystemId] = useState<number>(
    snapshot.profile.educational_system_id || 0
  );
  const [gradeId, setGradeId] = useState<number>(snapshot.profile.grade_id || 0);
  const [specialty] = useState<string>(snapshot.profile.specialty || 'programming_ai');
  const [thanawiyaStream, setThanawiyaStream] = useState<string>(snapshot.profile.thanawiya_stream || 'general');
  const [targetScoreGoal, setTargetScoreGoal] = useState<number>(snapshot.profile.target_score_goal || 304);
  const [targetCollege, setTargetCollege] = useState<string>(snapshot.profile.target_college || '');
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [feedbackRating, setFeedbackRating] = useState(5);
  const [feedbackSending, setFeedbackSending] = useState(false);
  const [feedbackDone, setFeedbackDone] = useState<string | null>(null);
  const [feedbackErr, setFeedbackErr] = useState<string | null>(null);
  const [soundPrefs, setSoundPrefs] = useState<SoundPreferences>(() => getSoundPreferences());

  useEffect(() => subscribeSoundPreferences(setSoundPrefs), []);

  const [prefs, setPrefs] = useState({
    notify_tasks: true,
    notify_quizzes: true,
    notify_missed: true,
    notify_goals: true,
    notify_ai: true,
  });

  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Password Change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwErr, setPwErr] = useState<string | null>(null);

  // Onboarding reset state
  const [resettingOnboarding, setResettingOnboarding] = useState(false);

  useEffect(() => {
    apiRequest<{ preferences: Record<string, number> }>('/api/profile/preferences')
      .then((res) => {
        if (res.preferences) {
          setPrefs({
            notify_tasks: Boolean(res.preferences.notify_tasks),
            notify_quizzes: Boolean(res.preferences.notify_quizzes),
            notify_missed: Boolean(res.preferences.notify_missed),
            notify_goals: Boolean(res.preferences.notify_goals),
            notify_ai: Boolean(res.preferences.notify_ai),
          });
        }
      })
      .catch(() => {});

    apiRequest<{ systems?: SystemRow[]; grades?: GradeRow[] }>('/api/taxonomy')
      .then((res) => {
        const nextSystems = Array.isArray(res?.systems) ? res.systems : [];
        const nextGrades = Array.isArray(res?.grades) ? res.grades : [];
        setSystems(nextSystems);
        setGrades(nextGrades);
        setEducationalSystemId((prev) => prev || nextSystems[0]?.id || 0);
        setGradeId((prev) => {
          if (prev) return prev;
          const sys = snapshot.profile.educational_system_id || nextSystems[0]?.id;
          return nextGrades.find((g) => g.system_id === sys)?.id || 0;
        });
      })
      .catch(() => {});
  }, [snapshot.profile.educational_system_id]);

  const filteredGrades = grades.filter((g) => !educationalSystemId || g.system_id === educationalSystemId);

  const handleSystemChange = (nextSysId: number) => {
    setEducationalSystemId(nextSysId);
    const matching = grades.filter((g) => g.system_id === nextSysId);
    if (!matching.some((g) => g.id === gradeId)) {
      setGradeId(matching[0]?.id || 0);
    }
  };

  const selectedSystemCode =
    systems.find((s) => s.id === educationalSystemId)?.code || snapshot.profile.system_code || 'thanawiya';
  const isThanawiyaSelected = selectedSystemCode === 'thanawiya';
  const isAppliedTechSelected = selectedSystemCode === 'applied_tech';
  const [atsQuery, setAtsQuery] = useState('');
  const [atsSchools, setAtsSchools] = useState<Array<{ id: number; nameAr: string; governorates: string }>>([]);
  const [atsSchoolId, setAtsSchoolId] = useState<number>(0);
  const [atsSpecId, setAtsSpecId] = useState<number>(0);
  const [atsDetail, setAtsDetail] = useState<{ provisional: boolean; specializations: Array<{ id: number; nameAr: string }> } | null>(null);
  const loadAtsDetail = async (id: number) => {
    if (!id) {
      setAtsDetail(null);
      return;
    }
    try {
      setAtsDetail(await apiRequest(`/api/ats/school-types/${id}`));
    } catch {
      setAtsDetail(null);
    }
  };
  const handleAtsSchoolChange = (id: number) => {
    setAtsSchoolId(id);
    setAtsSpecId(0);
    void loadAtsDetail(id);
  };
  useEffect(() => {
    if (!isAppliedTechSelected) return;
    apiRequest<{ schoolTypes: Array<{ id: number; nameAr: string; governorates: string }> }>('/api/ats/school-types')
      .then((r) => setAtsSchools(r.schoolTypes || []))
      .catch(() => setAtsSchools([]));
    const cur = snapshot.profile as unknown as { ats_school_type_id?: number | null; ats_specialization_id?: number | null };
    setAtsSchoolId(Number(cur.ats_school_type_id || 0));
    setAtsSpecId(Number(cur.ats_specialization_id || 0));
    void loadAtsDetail(Number(cur.ats_school_type_id || 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAppliedTechSelected]);
  const hasSystemChanged = Boolean(
    educationalSystemId && snapshot.profile.educational_system_id && educationalSystemId !== snapshot.profile.educational_system_id
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    setSaving(true);
    try {
      const res = await apiRequest<{ snapshot: DashboardSnapshot }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: fullName.trim(),
          studyStyle,
          dailyAvailableMinutes: dailyMinutes,
          availableWindows: availableWindows
            .split(',')
            .map((w) => w.trim())
            .filter(Boolean),
          unavailableWindows: unavailableWindows
            .split(',')
            .map((w) => w.trim())
            .filter(Boolean),
          educationalSystemId: educationalSystemId || undefined,
          gradeId: gradeId || undefined,
          resetSubjectsForSystem: hasSystemChanged ? resetSubjectsForSystem : false,
          specialty: isAppliedTechSelected ? specialty : undefined,
          schoolTypeId: isAppliedTechSelected ? atsSchoolId : undefined,
          specializationId: isAppliedTechSelected ? atsSpecId : undefined,
          thanawiyaStream: isThanawiyaSelected ? thanawiyaStream : undefined,
          targetScoreGoal: isThanawiyaSelected
            ? Math.max(100, Math.min(320, Number(targetScoreGoal) || 304))
            : undefined,
          targetScoreTotal: isThanawiyaSelected ? 320 : undefined,
          targetCollege: isThanawiyaSelected ? targetCollege.trim() : undefined,
          preferences: prefs,
        }),
      });
      onRefreshSnapshot(res.snapshot);
      setMsg(isAr ? 'تم حفظ التعديلات بنجاح.' : 'Profile & preferences saved.');
    } catch (e2) {
      setErr(getLocalizedError(e2, lang));
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    setPwErr(null);

    if (!currentPassword) {
      setPwErr(isAr ? 'يرجى إدخال كلمة المرور الحالية.' : 'Please enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPwErr(
        isAr
          ? 'كلمة المرور الجديدة لازم تكون 8 أحرف على الأقل.'
          : 'New password must be at least 8 characters.'
      );
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPwErr(isAr ? 'كلمتا المرور غير متطابقتين.' : 'New passwords do not match.');
      return;
    }

    setPwSaving(true);
    try {
      const res = await apiRequest<{ ok: boolean; messageEn?: string; messageAr?: string }>(
        '/api/auth/change-password',
        {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        }
      );
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPwMsg(isAr ? res.messageAr || 'تم تحديث كلمة المرور بنجاح.' : res.messageEn || 'Password updated.');
    } catch (e2) {
      setPwErr(getLocalizedError(e2, lang));
    } finally {
      setPwSaving(false);
    }
  };

  const handleResetOnboarding = async () => {
    setResettingOnboarding(true);
    setErr(null);
    try {
      await apiRequest('/api/profile/reset-onboarding', { method: 'POST' });
      onResetOnboarding?.();
    } catch (e2) {
      setErr(getLocalizedError(e2, lang));
    } finally {
      setResettingOnboarding(false);
    }
  };

  const inputCls =
    'w-full px-3.5 py-2.5 text-sm bg-[#100C2E] border border-white/15 rounded-xl text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-cyan-400/70 transition-colors';

  return (
    <div className="min-h-full bg-[#0D0A2B] text-white space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="rounded-3xl bg-gradient-to-r from-[#1B144A] via-[#261B66] to-[#171240] border border-violet-300/25 p-5 sm:p-6 shadow-[0_14px_36px_rgba(10,6,34,0.45)] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-violet-500 to-cyan-500 flex items-center justify-center shadow-[0_0_24px_rgba(139,92,246,0.5)] shrink-0">
            <Settings2 className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white">
              {t.settingsPage.title}
            </h1>
            <p className="text-xs sm:text-sm text-indigo-200/85 mt-0.5">{t.settingsPage.subtitle}</p>
          </div>
        </div>
        <div className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 border border-violet-300/25 text-xs font-bold text-cyan-200">
          <Sparkles className="w-3.5 h-3.5 text-amber-300" />
          <span>{snapshot.user.email}</span>
        </div>
      </div>

      {err && (
        <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/40 text-sm text-rose-200 font-semibold">
          {err}
        </div>
      )}
      {msg && (
        <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 text-sm text-emerald-200 font-semibold">
          {msg}
        </div>
      )}

      {/* Profile, Academic Taxonomy & Notification Preferences */}
      <form
        onSubmit={handleSave}
        className="bg-[#181343]/95 border border-violet-300/25 rounded-3xl p-5 sm:p-6 space-y-6 shadow-[0_10px_28px_rgba(8,5,28,0.4)]"
      >
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-cyan-300" />
            <h2 className="font-display text-base font-extrabold text-white">
              {t.settingsPage.profileSection}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-indigo-200 mb-1.5">{t.auth.fullName}</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className={inputCls}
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
                {Object.entries(t.onboarding.styles).map(([k, v]) => (
                  <option key={k} value={k} className="bg-[#100C2E] text-white">
                    {v}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Educational System & Grade */}
          {systems.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-indigo-200 mb-1.5">
                  {t.onboarding.system}
                </label>
                <select
                  value={educationalSystemId}
                  onChange={(e) => handleSystemChange(Number(e.target.value))}
                  className={inputCls}
                >
                  {systems.map((sys) => (
                    <option
                      key={sys.id}
                      value={sys.id}
                      disabled={sys.code !== 'thanawiya' && sys.code !== 'applied_tech'}
                      className="bg-[#100C2E] text-white"
                    >
                      {isAr ? sys.name_ar : sys.name_en}
                      {sys.code === 'thanawiya' || sys.code === 'applied_tech' ? '' : isAr ? ' (قريباً)' : ' (coming soon)'}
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
                  onChange={(e) => setGradeId(Number(e.target.value))}
                  className={inputCls}
                >
                  {filteredGrades.map((gr) => (
                    <option key={gr.id} value={gr.id} className="bg-[#100C2E] text-white">
                      {isAr ? gr.name_ar : gr.name_en}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {hasSystemChanged && (
            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-cyan-500/10 border border-cyan-400/35 text-xs font-bold text-cyan-100 cursor-pointer">
              <input
                type="checkbox"
                checked={resetSubjectsForSystem}
                onChange={(e) => setResetSubjectsForSystem(e.target.checked)}
                className="w-4 h-4 accent-cyan-400"
              />
              <span>
                {isAr
                  ? 'استبدال المواد الافتراضية بمواد النظام التعليمي الجديد (يُترك أي مواد رفعت عليها ملفات)'
                  : 'Replace default starter subjects with the new track subjects (keeps subjects with uploaded materials)'}
              </span>
            </label>
          )}

          {isThanawiyaSelected && (
            <div className="p-4 rounded-2xl bg-violet-500/10 border border-violet-400/35 space-y-3">
              <label className="block text-xs font-extrabold text-violet-200">
                {isAr ? 'شعبة الثانوية العامة والمجموع المستهدف (/ 320)' : 'Thanawiya Stream & Target Score (/ 320)'}
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-indigo-200 mb-1">
                    {isAr ? 'الشعبة الدراسية' : 'Stream'}
                  </label>
                  <select
                    value={thanawiyaStream}
                    onChange={(e) => setThanawiyaStream(e.target.value)}
                    className={inputCls}
                  >
                    <option value="general" className="bg-[#100C2E] text-white">
                      {isAr ? 'ثانوية عامة (عام)' : 'General'}
                    </option>
                    <option value="science_bio" className="bg-[#100C2E] text-white">
                      {isAr ? 'علمي علوم' : 'Science (Biology)'}
                    </option>
                    <option value="science_math" className="bg-[#100C2E] text-white">
                      {isAr ? 'علمي رياضة' : 'Science (Math)'}
                    </option>
                    <option value="literary" className="bg-[#100C2E] text-white">
                      {isAr ? 'أدبي' : 'Literary'}
                    </option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-indigo-200 mb-1">
                    {isAr ? 'الهدف (من 320 درجة)' : 'Target Score (/ 320)'}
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
                    {isAr ? 'الكلية المستهدفة' : 'Target College'}
                  </label>
                  <input
                    type="text"
                    value={targetCollege}
                    onChange={(e) => setTargetCollege(e.target.value)}
                    placeholder={isAr ? 'مثال: طب / هندسة / حاسبات' : 'e.g., Medicine / Engineering'}
                    className={inputCls}
                  />
                </div>
              </div>
            </div>
          )}

          {isAppliedTechSelected && (
            <div className="p-4 rounded-2xl bg-cyan-500/10 border border-cyan-400/35 space-y-2">
              <label className="block text-xs font-extrabold text-cyan-200">
                {isAr ? 'مدرستك (نوع مدرسة التكنولوجيا التطبيقية)' : 'Your school (Applied Technology school type)'}
              </label>
              <input
                type="search"
                value={atsQuery}
                onChange={(e) => setAtsQuery(e.target.value)}
                placeholder={isAr ? 'ابحث باسم المدرسة أو الشركة أو المحافظة...' : 'Search by school, company or governorate...'}
                className={inputCls}
              />
              <select
                value={atsSchoolId}
                onChange={(e) => handleAtsSchoolChange(Number(e.target.value))}
                className={inputCls}
              >
                <option value={0} className="bg-[#100C2E] text-white">
                  {isAr ? 'مدرستي مش في القائمة / لسه مختارتش' : 'My school is not listed / not chosen yet'}
                </option>
                {atsSchools.filter((x) => !atsQuery.trim() || x.id === atsSchoolId || `${x.nameAr} ${x.governorates}`.toLowerCase().includes(atsQuery.trim().toLowerCase())).map((x) => (
                  <option key={x.id} value={x.id} className="bg-[#100C2E] text-white">
                    {x.nameAr}
                    {x.governorates ? ` - ${x.governorates.length > 50 ? `${x.governorates.slice(0, 50)}...` : x.governorates}` : ''}
                  </option>
                ))}
              </select>
              {atsSchoolId > 0 && atsDetail && (
                <>
                  <label className="block text-xs font-extrabold text-cyan-200">{isAr ? 'التخصص' : 'Specialization'}</label>
                  <select
                    value={atsSpecId}
                    onChange={(e) => setAtsSpecId(Number(e.target.value))}
                    className={inputCls}
                  >
                    <option value={0} className="bg-[#100C2E] text-white">
                      {isAr ? 'لسه مختارتش' : 'Not chosen yet'}
                    </option>
                    {atsDetail.specializations.map((sp) => (
                      <option key={sp.id} value={sp.id} className="bg-[#100C2E] text-white">
                        {sp.nameAr}
                      </option>
                    ))}
                  </select>
                  {atsDetail.provisional && (
                    <p className="text-[11px] text-amber-200/90">
                      {isAr ? 'بيانات مبدئية: ممكن تتغير بعد المراجعة.' : 'Provisional data: may change after review.'}
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
                placeholder="08:00-14:30"
                className={`${inputCls} font-mono`}
              />
            </div>
          </div>
        </div>

        <div className="pt-5 border-t border-white/10 space-y-3">
          <h2 className="font-display text-base font-extrabold text-white">
            {t.settingsPage.notifSection}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(
              [
                ['notify_tasks', t.settingsPage.notifyTasks],
                ['notify_quizzes', t.settingsPage.notifyQuizzes],
                ['notify_missed', t.settingsPage.notifyMissed],
                ['notify_goals', t.settingsPage.notifyGoals],
                ['notify_ai', t.settingsPage.notifyAi],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center gap-3 p-2.5 rounded-xl bg-[#100C2E]/80 border border-white/10 text-sm text-indigo-100 cursor-pointer hover:border-violet-400/40"
              >
                <input
                  type="checkbox"
                  checked={prefs[key]}
                  onChange={(e) => setPrefs({ ...prefs, [key]: e.target.checked })}
                  className="w-4 h-4 accent-[#8B5CF6]"
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-bold text-white bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:opacity-95 rounded-xl shadow-[0_0_20px_rgba(139,92,246,0.45)] cursor-pointer disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? '...' : t.settingsPage.saveProfile}</span>
        </button>
      </form>

      {/* Security / Change Password Card */}
      <form
        onSubmit={handleChangePassword}
        className="bg-[#181343]/95 border border-violet-300/25 rounded-3xl p-5 sm:p-6 space-y-4 shadow-[0_10px_28px_rgba(8,5,28,0.4)]"
      >
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-cyan-300" />
          <h2 className="font-display text-base font-extrabold text-white">
            {isAr ? 'تغيير كلمة المرور' : 'Change Password'}
          </h2>
        </div>

        {pwErr && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs font-semibold text-rose-200">
            {pwErr}
          </div>
        )}
        {pwMsg && (
          <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs font-semibold text-emerald-200">
            {pwMsg}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <label className="block text-xs font-bold text-indigo-200 mb-1.5">
              {isAr ? 'كلمة المرور الحالية' : 'Current Password'}
            </label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="••••••••"
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-indigo-200 mb-1.5">
              {isAr ? 'كلمة المرور الجديدة' : 'New Password'}
            </label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="••••••••"
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-indigo-200 mb-1.5">
              {isAr ? 'تأكيد كلمة المرور' : 'Confirm Password'}
            </label>
            <input
              type="password"
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              placeholder="••••••••"
              className={inputCls}
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={pwSaving}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-cyan-100 bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 rounded-xl cursor-pointer disabled:opacity-50"
        >
          <KeyRound className="w-4 h-4" />
          <span>
            {pwSaving
              ? isAr
                ? 'جاري التحديث...'
                : 'Updating...'
              : isAr
              ? 'تحديث كلمة المرور'
              : 'Update Password'}
          </span>
        </button>
      </form>

      {/* Interactive Sound & AI Voice Studio Preferences */}
      <div className="bg-[#181343]/95 border border-violet-300/25 rounded-3xl p-5 sm:p-6 space-y-4 shadow-[0_10px_28px_rgba(8,5,28,0.4)]">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-cyan-300" />
            <h2 className="font-display text-base font-extrabold text-white">
              {isAr ? 'الأصوات التفاعلية وصوت الذكاء الاصطناعي' : 'Interactive Sounds & AI Voice'}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => playSfx('xp', true)}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-amber-200 cursor-pointer"
            >
              {isAr ? 'تجربة النغمات' : 'Test SFX'}
            </button>
            <button
              type="button"
              onClick={() =>
                playAiVoice(
                  isAr
                    ? 'مرحباً! أنا صوت المعلم الذكي في سمارت إيديو، جاهز أساعدك في كل موادك!'
                    : 'Hello! This is your SmartEdu AI voice ready to guide every lesson!',
                  lang,
                  { id: 'settings-voice-test', toggleIfSame: true, force: true }
                )
              }
              className="px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white cursor-pointer"
            >
              {isAr ? 'اسمع صوت AI' : 'Test AI Voice'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#100C2E] border border-white/10 cursor-pointer">
            <div>
              <div className="text-xs font-bold text-white">
                {isAr ? 'تفعيل أصوات التفاعل والإشعارات' : 'Enable UI & Notification Chimes'}
              </div>
              <div className="text-[11px] text-indigo-200/75 mt-0.5">
                {isAr ? 'الأزرار، الإشعارات، الكويز، والبطاقات' : 'Clicks, alerts, quizzes & flashcards'}
              </div>
            </div>
            <input
              type="checkbox"
              checked={soundPrefs.sfxEnabled}
              onChange={(e) => {
                const next = updateSoundPreferences({ sfxEnabled: e.target.checked });
                if (next.sfxEnabled) playSfx('success', true);
              }}
              className="w-4 h-4 accent-cyan-400 cursor-pointer shrink-0"
            />
          </label>

          <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#100C2E] border border-white/10 cursor-pointer">
            <div>
              <div className="text-xs font-bold text-white">
                {isAr ? 'نطق ردود الذكاء الاصطناعي تلقائياً' : 'Auto-Speak AI Replies'}
              </div>
              <div className="text-[11px] text-indigo-200/75 mt-0.5">
                {isAr ? 'قراءة الشرح وردود المعلم بصوت AI مباشرة' : 'AI speaks explanations & feedback automatically'}
              </div>
            </div>
            <input
              type="checkbox"
              checked={soundPrefs.aiVoiceEnabled && soundPrefs.autoSpeakAi}
              onChange={(e) => {
                updateSoundPreferences({ aiVoiceEnabled: true, autoSpeakAi: e.target.checked });
                playSfx('tap');
              }}
              className="w-4 h-4 accent-violet-400 cursor-pointer shrink-0"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div>
            <label className="block text-xs font-bold text-indigo-200 mb-1.5">
              {isAr ? 'نبرة صوت الذكاء الاصطناعي' : 'AI Voice Persona'}
            </label>
            <select
              value={soundPrefs.aiVoiceName}
              onChange={(e) => {
                updateSoundPreferences({ aiVoiceName: e.target.value as AiVoiceName });
                playSfx('tap');
              }}
              className={inputCls}
            >
              <option value="Kore" className="bg-[#100C2E] text-white">
                {isAr ? 'Kore — صوت واضح وناعم' : 'Kore — Clear & Natural'}
              </option>
              <option value="Zephyr" className="bg-[#100C2E] text-white">
                {isAr ? 'Zephyr — صوت دافئ وهادئ' : 'Zephyr — Warm & Calm'}
              </option>
              <option value="Puck" className="bg-[#100C2E] text-white">
                {isAr ? 'Puck — صوت حيوي ومشجع' : 'Puck — Lively & Expressive'}
              </option>
            </select>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs font-bold text-indigo-200 mb-1.5">
              <span>{isAr ? 'مستوى الصوت العام' : 'Master Volume'}</span>
              <span className="tabular-nums">{Math.round(soundPrefs.volume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(soundPrefs.volume * 100)}
              onChange={(e) => updateSoundPreferences({ volume: Number(e.target.value) / 100 })}
              className="w-full accent-cyan-400 cursor-pointer mt-2"
            />
          </div>
        </div>
      </div>

      {/* Share Platform + Re-run Onboarding Row */}
      <div className="grid grid-cols-1 gap-5">
        <div className="bg-[#181343]/95 border border-violet-300/25 rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-[0_10px_28px_rgba(8,5,28,0.4)]">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <RotateCcw className="w-4 h-4 text-amber-300" />
              <h2 className="font-display text-base font-extrabold text-white">
                {isAr ? 'إعادة تشغيل معالج البداية (Onboarding)' : 'Re-run Onboarding Wizard'}
              </h2>
            </div>
            <p className="text-xs text-indigo-200/85 leading-relaxed">
              {isAr
                ? 'عايز تعدل نظامك الدراسي أو أهدافك الأسبوعية أو مواعيدك من البداية بخطوات سهلة؟'
                : 'Want to re-configure your educational track, weekly target, or availability windows step-by-step?'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={resettingOnboarding}
              onClick={handleResetOnboarding}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-300/40 text-xs sm:text-sm font-bold text-amber-200 cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className="w-4 h-4" />
              <span>
                {resettingOnboarding
                  ? isAr
                    ? 'جاري الفتح...'
                    : 'Opening...'
                  : isAr
                  ? 'إعادة ضبط معالج البداية'
                  : 'Launch Setup Wizard'}
              </span>
            </button>
            <PWAInstallButton lang={lang} />
          </div>
        </div>
      </div>

      {/* Student Feedback & Suggestions Card */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (feedbackMsg.trim().length < 3) return;
          setFeedbackSending(true);
          setFeedbackDone(null);
          setFeedbackErr(null);
          try {
            await apiRequest('/api/feedback', {
              method: 'POST',
              body: JSON.stringify({
                category: 'general',
                rating: feedbackRating,
                message: feedbackMsg.trim(),
              }),
            });
            setFeedbackMsg('');
            setFeedbackDone(
              isAr ? 'شكراً لملاحظاتك! تم إرسال تقييمك بنجاح.' : 'Thank you! Your feedback was submitted.'
            );
          } catch (e3) {
            setFeedbackErr(getLocalizedError(e3, lang));
          } finally {
            setFeedbackSending(false);
          }
        }}
        className="bg-[#181343]/95 border border-violet-300/25 rounded-3xl p-5 sm:p-6 space-y-3.5 shadow-[0_10px_28px_rgba(8,5,28,0.4)]"
      >
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <MessageSquarePlus className="w-4 h-4 text-cyan-300" />
            <h2 className="font-display text-base font-extrabold text-white">
              {isAr ? 'شاركنا رأيك واقتراحاتك' : 'Send Feedback & Suggestions'}
            </h2>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-indigo-200">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                onClick={() => setFeedbackRating(star)}
                className={`px-2 py-1 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                  feedbackRating >= star
                    ? 'bg-amber-400/25 border-amber-300/50 text-amber-200'
                    : 'bg-[#100C2E] border-white/10 text-indigo-300/60'
                }`}
              >
                ★ {star}
              </button>
            ))}
          </div>
        </div>

        {feedbackErr && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs font-semibold text-rose-200">
            {feedbackErr}
          </div>
        )}
        {feedbackDone && (
          <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs font-semibold text-emerald-200">
            {feedbackDone}
          </div>
        )}

        <textarea
          rows={2}
          value={feedbackMsg}
          onChange={(e) => setFeedbackMsg(e.target.value)}
          placeholder={
            isAr ? 'اكتب اقتراحك أو أي ميزة حابب إضافتها...' : 'Share a suggestion or feature idea...'
          }
          className={inputCls}
        />

        <button
          type="submit"
          disabled={feedbackSending || feedbackMsg.trim().length < 3}
          className="inline-flex items-center gap-2 px-5 py-2 text-xs sm:text-sm font-bold text-white bg-[#6D28D9] hover:bg-[#5B21B6] rounded-xl cursor-pointer disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{feedbackSending ? '...' : isAr ? 'إرسال الملاحظات' : 'Submit Feedback'}</span>
        </button>
      </form>
    </div>
  );
};
