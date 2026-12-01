import { subjectLabel } from '../../utils/subjectLabels';
import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Flag,
  FolderKanban,
  Loader2,
  Plus,
  Search,
  ThumbsUp,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import {
  HubChallengeItem,
  HubEventItem,
  HubProjectItem,
  HubResourceItem,
  Language,
} from '../../types';
import {
  CalendarEventSvg,
  HubAvatar,
  ResourceThumbArtwork,
  TrophyArtworkSvg,
} from './StudyHubArtwork';

// =========================================================================
// 1. CHALLENGE ARENA TAB (VERIFIED QUESTIONS + SERVER GRADING + EXPLANATIONS)
// =========================================================================
export const ChallengeArenaTab: React.FC<{
  lang: Language;
  initialChallengeId?: number | null;
  onClearInitial?: () => void;
  onOverviewChanged: () => void;
}> = ({ lang, initialChallengeId = null, onClearInitial, onOverviewChanged }) => {
  const isAr = lang === 'ar';
  const [challenges, setChallenges] = useState<HubChallengeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [activeChallenge, setActiveChallenge] = useState<HubChallengeItem | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{
    score: number;
    totalQuestions: number;
    percentage: number;
    passed: boolean;
    xpAwarded: number;
    review: Array<{
      questionId: string;
      prompt: string;
      userAnswer: string;
      correctAnswer: string;
      isCorrect: boolean;
      explanation: string;
    }>;
  } | null>(null);

  const loadChallenges = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiRequest<{ challenges: HubChallengeItem[] }>('/api/study-hub/challenges');
      setChallenges(res.challenges || []);
      if (initialChallengeId) {
        const found = (res.challenges || []).find((c) => c.id === initialChallengeId);
        if (found) {
          setActiveChallenge(found);
          setAnswers({});
          setResult(null);
        }
        onClearInitial?.();
      }
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    } finally {
      setLoading(false);
    }
  }, [initialChallengeId, lang, onClearInitial]);

  useEffect(() => {
    loadChallenges();
  }, [loadChallenges]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChallenge) return;
    setSubmitting(true);
    setErr(null);
    try {
      const res = await apiRequest<any>(`/api/study-hub/challenges/${activeChallenge.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({ answers }),
      });
      setResult(res);
      await loadChallenges();
      onOverviewChanged();
    } catch (e2) {
      setErr(getLocalizedError(e2, lang));
    } finally {
      setSubmitting(false);
    }
  };

  if (activeChallenge) {
    const qs = activeChallenge.questions || [];
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              setActiveChallenge(null);
              setResult(null);
            }}
            className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white cursor-pointer"
          >
            {isAr ? 'العودة إلى ساحة التحديات' : 'Back to Challenge Arena'}
          </button>
          <span className="text-xs font-bold text-amber-300 tabular-nums">
            +{activeChallenge.xp_reward} XP · {activeChallenge.time_limit_minutes} {isAr ? 'دقائق' : 'mins'}
          </span>
        </div>

        <div className="rounded-3xl bg-gradient-to-r from-[#2D1F6B] to-[#191445] border border-amber-300/30 p-6 flex items-center gap-4">
          <TrophyArtworkSvg className="w-14 h-14 shrink-0" />
          <div>
            <div className="text-xs text-cyan-300 font-bold">
              {subjectLabel(activeChallenge.subject_name, lang === 'ar')} · {activeChallenge.topic_name}
            </div>
            <h2 className="font-display text-xl font-extrabold text-white">
              {isAr ? activeChallenge.title_ar : activeChallenge.title_en}
            </h2>
            <p className="text-xs text-indigo-100/85 mt-1">
              {isAr ? activeChallenge.description_ar : activeChallenge.description_en}
            </p>
          </div>
        </div>

        {err && <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">{err}</div>}

        {result ? (
          <div className="space-y-4">
            <div
              className={`rounded-3xl p-6 border ${
                result.passed
                  ? 'bg-emerald-500/15 border-emerald-400/40'
                  : 'bg-amber-500/15 border-amber-400/40'
              } flex flex-wrap items-center justify-between gap-4`}
            >
              <div>
                <div className="font-display text-2xl font-black text-white tabular-nums">
                  {result.score} / {result.totalQuestions} ({result.percentage}%)
                </div>
                <div className="text-xs text-indigo-100 mt-1">
                  {result.passed
                    ? result.xpAwarded > 0
                      ? isAr
                        ? `أحسنت! تم توثيق الإنجاز ومنحك +${result.xpAwarded} نقطة XP في حسابك.`
                        : `Passed! Verified and awarded +${result.xpAwarded} XP to your unified SmartEdu score.`
                      : isAr
                      ? 'تم اجتياز التحدي بنجاح (سبق حصولك على مكافأة XP لهذا التحدي).'
                      : 'Challenge passed! (XP already awarded on your first pass.)'
                    : isAr
                    ? 'تحتاج إلى 60% فأكثر لاجتياز التحدي. راجع الشروحات أدناه ثم حاول مجدداً.'
                    : 'Score 60%+ to pass. Review the explanations below and retry!'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setAnswers({});
                }}
                className="px-4 py-2 rounded-xl bg-white text-[#1E1B4B] text-xs font-extrabold cursor-pointer"
              >
                {isAr ? 'إعادة المحاولة' : 'Try Again'}
              </button>
            </div>

            <div className="space-y-3">
              {result.review.map((r, idx) => (
                <div
                  key={r.questionId}
                  className={`rounded-2xl p-4 border ${
                    r.isCorrect ? 'bg-[#171242] border-emerald-400/35' : 'bg-[#1D133C] border-rose-400/40'
                  } space-y-2`}
                >
                  <div className="text-xs font-bold text-white">
                    {idx + 1}. {r.prompt}
                  </div>
                  <div className="text-xs flex flex-wrap gap-3">
                    <span className={r.isCorrect ? 'text-emerald-300' : 'text-rose-300'}>
                      {isAr ? 'إجابتك:' : 'Your answer:'} {r.userAnswer || (isAr ? 'بدون إجابة' : 'Skipped')}
                    </span>
                    {!r.isCorrect && (
                      <span className="text-emerald-300 font-bold">
                        {isAr ? 'الإجابة الصحيحة:' : 'Correct:'} {r.correctAnswer}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-cyan-200/90 bg-black/25 p-2.5 rounded-xl">{r.explanation}</p>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {qs.map((q, idx) => (
              <div key={q.id} className="rounded-3xl bg-[#191445]/95 border border-violet-300/20 p-5 space-y-3">
                <div className="text-sm font-bold text-white">
                  {idx + 1}. {q.prompt}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {q.options.map((opt) => {
                    const selected = answers[q.id] === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                        className={`p-3 rounded-2xl border text-start text-xs font-semibold cursor-pointer transition-all ${
                          selected
                            ? 'bg-violet-600/35 border-cyan-300 text-white'
                            : 'bg-[#110C33] border-white/10 text-indigo-100 hover:bg-white/5'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-3 rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-sm font-extrabold text-white cursor-pointer"
              >
                {submitting ? '...' : isAr ? 'تصحيح الإجابات وعرض النتيجة' : 'Submit & Grade Challenge'}
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-[#191445]/90 border border-violet-300/25 p-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
            <Trophy className="w-5 h-5 text-amber-300" />
            <span>{isAr ? 'ساحة التحديات التعليمية' : 'Educational Challenge Arena'}</span>
          </h2>
          <p className="text-xs text-indigo-200/85 mt-0.5">
            {isAr
              ? 'أسئلة موثقة بتصحيح فوري وشرح واضح للأخطاء ومكافآت XP موحدة مع ملفك في SmartEdu.'
              : 'Verified subject challenges with server grading, explanations, and unified SmartEdu XP rewards.'}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-violet-300" />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {challenges.map((ch) => (
            <div
              key={ch.id}
              className="rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 flex flex-col justify-between space-y-4 hover:border-amber-300/50 transition-all"
            >
              <div className="flex items-start gap-3.5">
                <TrophyArtworkSvg className="w-14 h-14 shrink-0" />
                <div className="space-y-1 min-w-0">
                  <div className="text-[11px] font-bold text-amber-300">
                    {subjectLabel(ch.subject_name, lang === 'ar')} · +{ch.xp_reward} XP
                  </div>
                  <h3 className="font-display text-base font-extrabold text-white">
                    {isAr ? ch.title_ar : ch.title_en}
                  </h3>
                  <p className="text-xs text-indigo-100/80 line-clamp-2">
                    {isAr ? ch.description_ar : ch.description_en}
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-2">
                <div className="text-[11px] text-indigo-200 tabular-nums">
                  {ch.passed ? (
                    <span className="text-emerald-300 font-bold">
                      {isAr ? `تم الاجتياز (${ch.myBestPercentage}%)` : `Passed (${ch.myBestPercentage}%)`}
                    </span>
                  ) : (
                    <span>
                      {(ch.questions || []).length} {isAr ? 'أسئلة' : 'questions'} · {ch.time_limit_minutes}m
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveChallenge(ch);
                    setAnswers({});
                    setResult(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs font-extrabold text-white cursor-pointer"
                >
                  {ch.passed ? (isAr ? 'إعادة التحدي' : 'Retry') : isAr ? 'ابدأ التحدي' : 'Start Challenge'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// =========================================================================
// 2. KNOWLEDGE LIBRARY TAB (+ ADD TO MY MATERIALS)
// =========================================================================
export const KnowledgeLibraryTab: React.FC<{
  lang: Language;
  currentUserId: number;
  subjectsList: string[];
  initialOpenShare?: boolean;
  onClearInitial?: () => void;
  onOpenProfile: (userId: number) => void;
  onOpenReport: (targetType: string, targetId: number, label: string) => void;
  onOpenMaterial?: (materialId: number) => void;
  onOverviewChanged: () => void;
}> = ({
  lang,
  currentUserId,
  subjectsList,
  initialOpenShare = false,
  onClearInitial,
  onOpenProfile,
  onOpenReport,
  onOpenMaterial,
  onOverviewChanged,
}) => {
  const isAr = lang === 'ar';
  const [resources, setResources] = useState<HubResourceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);

  const [searchQ, setSearchQ] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');

  const [showShare, setShowShare] = useState(initialOpenShare);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [subjectName, setSubjectName] = useState(subjectsList[0] || 'Physics');
  const [topicName, setTopicName] = useState('');
  const [resourceType, setResourceType] = useState('summary');
  const [contentText, setContentText] = useState('');
  const [externalUrl, setExternalUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [previewItem, setPreviewItem] = useState<HubResourceItem | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDesc, setEditDesc] = useState('');

  const loadResources = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams({
        subject: subjectFilter,
        type: typeFilter,
        q: searchQ.trim(),
      });
      const res = await apiRequest<{ resources: HubResourceItem[] }>(`/api/study-hub/resources?${params}`);
      setResources(res.resources || []);
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    } finally {
      setLoading(false);
    }
  }, [subjectFilter, typeFilter, searchQ, lang]);

  useEffect(() => {
    loadResources();
  }, [loadResources]);

  useEffect(() => {
    if (initialOpenShare) {
      setShowShare(true);
      onClearInitial?.();
    }
  }, [initialOpenShare, onClearInitial]);

  const handleCreateResource = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErr(null);
    try {
      await apiRequest('/api/study-hub/resources', {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          subjectName,
          topicName,
          resourceType,
          contentText,
          externalUrl,
        }),
      });
      setShowShare(false);
      setTitle('');
      setDescription('');
      setTopicName('');
      setContentText('');
      setExternalUrl('');
      await loadResources();
      onOverviewChanged();
    } catch (e2) {
      setErr(getLocalizedError(e2, lang));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyToMaterials = async (resource: HubResourceItem) => {
    setErr(null);
    try {
      const res = await apiRequest<{ materialId: number }>(`/api/study-hub/resources/${resource.id}/copy-to-materials`, {
        method: 'POST',
      });
      setCopiedMsg(
        isAr ? `تمت إضافة "${resource.title}" إلى موادي الدراسية!` : `Added "${resource.title}" to My Materials!`
      );
      if (onOpenMaterial) {
        onOpenMaterial(res.materialId);
      }
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search className="w-4 h-4 text-indigo-300 absolute top-1/2 -translate-y-1/2 start-3.5" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder={isAr ? 'ابحث في الملخصات والمصادر...' : 'Search summaries & resources...'}
              className="w-full ps-10 pe-3 py-2 rounded-xl bg-[#191445] border border-white/15 text-xs text-white"
            />
          </div>
          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[#191445] border border-white/15 text-xs text-white"
          >
            <option value="all">{isAr ? 'كل المواد' : 'All Subjects'}</option>
            {Array.from(new Set([...subjectsList, 'Physics', 'Mathematics', 'Chemistry', 'Biology'])).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-[#191445] border border-white/15 text-xs text-white"
          >
            <option value="all">{isAr ? 'جميع الأنواع' : 'All Types'}</option>
            <option value="summary">{isAr ? 'ملخص' : 'Summary'}</option>
            <option value="mindmap">{isAr ? 'خريطة ذهنية' : 'Mind Map'}</option>
            <option value="revision_sheet">{isAr ? 'مراجعة' : 'Revision Sheet'}</option>
            <option value="worksheet">{isAr ? 'نماذج وتمارين' : 'Practice Sheet'}</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => setShowShare((v) => !v)}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>{isAr ? 'مشاركة مصدر تعليمي' : 'Share Resource'}</span>
        </button>
      </div>

      {err && <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">{err}</div>}
      {copiedMsg && (
        <div className="p-3 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 text-xs text-emerald-100 flex items-center justify-between">
          <span>{copiedMsg}</span>
          <button type="button" onClick={() => setCopiedMsg(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {showShare && (
        <form onSubmit={handleCreateResource} className="rounded-3xl bg-[#191445]/95 border border-violet-300/30 p-5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isAr ? 'عنوان الملخص أو المصدر...' : 'Resource title...'}
              className="sm:col-span-2 px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
              required
            />
            <select
              value={resourceType}
              onChange={(e) => setResourceType(e.target.value)}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            >
              <option value="summary">{isAr ? 'ملخص درس' : 'Summary'}</option>
              <option value="mindmap">{isAr ? 'خريطة ذهنية' : 'Mind Map'}</option>
              <option value="revision_sheet">{isAr ? 'ورقة مراجعة' : 'Revision Sheet'}</option>
              <option value="worksheet">{isAr ? 'بنك أسئلة ونماذج' : 'Worksheet'}</option>
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            >
              {Array.from(new Set([...subjectsList, 'Physics', 'Mathematics', 'Chemistry', 'Biology'])).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={topicName}
              onChange={(e) => setTopicName(e.target.value)}
              placeholder={isAr ? 'الموضوع' : 'Topic'}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            />
            <input
              type="url"
              value={externalUrl}
              onChange={(e) => setExternalUrl(e.target.value)}
              placeholder={isAr ? 'رابط خارجي (اختياري https://...)' : 'Optional URL (https://...)'}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            />
          </div>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={isAr ? 'وصف مختصر لما يغطيه المصدر...' : 'Short description...'}
            className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
          />
          <textarea
            rows={4}
            value={contentText}
            onChange={(e) => setContentText(e.target.value)}
            placeholder={isAr ? 'اكتب الملخص أو القوانين أو نقاط المراجعة هنا...' : 'Write summary, formulas, or revision notes...'}
            className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowShare(false)} className="px-4 py-2 rounded-xl bg-white/10 text-xs text-white cursor-pointer">
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button type="submit" disabled={submitting} className="px-5 py-2 rounded-xl bg-violet-600 text-xs font-bold text-white cursor-pointer">
              {submitting ? '...' : isAr ? 'نشر في المكتبة المعرفية' : 'Publish to Library'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-violet-300" />
        </div>
      ) : resources.length === 0 ? (
        <div className="rounded-3xl bg-[#191445]/85 border border-dashed border-violet-300/30 p-8 text-center space-y-3">
          <BookOpen className="w-8 h-8 text-cyan-300 mx-auto" />
          <h3 className="font-display text-sm font-extrabold text-white">
            {isAr ? 'المكتبة المعرفية فارغة حالياً' : 'Knowledge Library is empty right now'}
          </h3>
          <p className="text-xs text-indigo-200/80 max-w-md mx-auto">
            {isAr
              ? 'كن أول من يشارك ملخصاً أو خريطة ذهنية أو ورقة مراجعة ليستفيد منها أصدقاؤك.'
              : 'Be the first to share a study summary, mind map, or revision sheet for friends to copy into their materials.'}
          </p>
          <button
            type="button"
            onClick={() => setShowShare(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-xs font-extrabold text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAr ? 'مشاركة مصدر تعليمي' : 'Share Resource'}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {resources.map((r) => {
            const isOwner = r.user_id === currentUserId;
            return (
              <div
                key={r.id}
                className="rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 flex flex-col justify-between space-y-3"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <ResourceThumbArtwork type={r.resource_type} className="w-12 h-12 shrink-0" />
                      <div>
                        <div className="text-[11px] font-bold text-cyan-300">
                          {r.subject_name} · {r.resource_type}
                        </div>
                        <h3 className="font-display text-sm font-extrabold text-white line-clamp-1">{r.title}</h3>
                      </div>
                    </div>
                    {isOwner ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(r.id);
                            setEditDesc(r.description);
                          }}
                          className="p-1 text-indigo-300 hover:text-white cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/study-hub/resources/${r.id}`, { method: 'DELETE' });
                            loadResources();
                          }}
                          className="p-1 text-indigo-300 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenReport('resource', r.id, r.title)}
                        className="p-1 text-indigo-300 hover:text-amber-300 cursor-pointer"
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {editingId === r.id ? (
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#100C31] border border-white/15 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/study-hub/resources/${r.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ description: editDesc }),
                          });
                          setEditingId(null);
                          loadResources();
                        }}
                        className="px-2.5 py-1 rounded-lg bg-emerald-500 text-white text-xs cursor-pointer"
                      >
                        {isAr ? 'حفظ' : 'Save'}
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-indigo-100/80 line-clamp-2">{r.description}</p>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenProfile(r.user_id)}
                    className="flex items-center gap-2 text-start cursor-pointer"
                  >
                    <HubAvatar avatarId={r.author_avatar} name={r.author_name} size="xs" />
                    <span className="text-[11px] text-indigo-200">{r.author_name}</span>
                  </button>
                </div>

                <div className="pt-3 border-t border-white/10 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/study-hub/resources/${r.id}/vote`, { method: 'POST' });
                        loadResources();
                      }}
                      className={`inline-flex items-center gap-1 cursor-pointer tabular-nums ${
                        r.i_voted ? 'text-cyan-300 font-bold' : 'text-indigo-200'
                      }`}
                    >
                      <ThumbsUp className="w-3.5 h-3.5" />
                      <span>{r.helpful_count}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPreviewItem(r)}
                      className="text-xs font-bold text-violet-300 hover:text-white cursor-pointer"
                    >
                      {isAr ? 'معاينة المحتوى' : 'Preview'}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopyToMaterials(r)}
                    className="w-full py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6]/80 to-[#06B6D4]/80 hover:from-[#8B5CF6] hover:to-[#06B6D4] text-xs font-extrabold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isAr ? 'إضافة إلى موادي (My Materials)' : 'Add to My Materials'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {previewItem && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-3xl bg-[#171242] border border-violet-300/30 p-6 text-white space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <div className="text-xs text-cyan-300 font-bold">
                  {previewItem.subject_name} · {previewItem.topic_name}
                </div>
                <h3 className="font-display text-lg font-extrabold">{previewItem.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="p-1.5 rounded-lg bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-indigo-200">{previewItem.description}</p>
            <div className="p-4 rounded-2xl bg-[#100C31] border border-white/10 text-xs sm:text-sm text-indigo-50 whitespace-pre-wrap max-h-64 overflow-y-auto leading-relaxed">
              {previewItem.content_text || previewItem.description}
            </div>
            {previewItem.external_url && (
              <a
                href={previewItem.external_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs text-cyan-300 hover:underline"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{previewItem.external_url}</span>
              </a>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => handleCopyToMaterials(previewItem)}
                className="px-4 py-2 rounded-xl bg-violet-600 text-xs font-bold text-white cursor-pointer"
              >
                {isAr ? 'حفظ في موادي الدراسية' : 'Copy to My Materials'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// =========================================================================
// 3. PROJECT COLLABORATION TAB
// =========================================================================
export const ProjectCollaborationTab: React.FC<{
  lang: Language;
  onOverviewChanged: () => void;
}> = ({ lang, onOverviewChanged }) => {
  const isAr = lang === 'ar';
  const [projects, setProjects] = useState<HubProjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [subjectName, setSubjectName] = useState('Physics');
  const [objective, setObjective] = useState('');
  const [deadline, setDeadline] = useState('');
  const [taskInputs, setTaskInputs] = useState<Record<number, string>>({});

  const loadProjects = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiRequest<{ projects: HubProjectItem[] }>('/api/study-hub/projects');
      setProjects(res.projects || []);
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/study-hub/projects', {
        method: 'POST',
        body: JSON.stringify({ title, subjectName, objective, deadline }),
      });
      setShowCreate(false);
      setTitle('');
      setObjective('');
      setDeadline('');
      await loadProjects();
      onOverviewChanged();
    } catch (e2) {
      setErr(getLocalizedError(e2, lang));
    }
  };

  const handleAddTask = async (projectId: number) => {
    const taskTitle = (taskInputs[projectId] || '').trim();
    if (!taskTitle) return;
    try {
      await apiRequest(`/api/study-hub/projects/${projectId}/tasks`, {
        method: 'POST',
        body: JSON.stringify({ title: taskTitle }),
      });
      setTaskInputs((prev) => ({ ...prev, [projectId]: '' }));
      await loadProjects();
      onOverviewChanged();
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    }
  };

  const handleStatusChange = async (projectId: number, taskId: number, status: 'todo' | 'in_progress' | 'done') => {
    try {
      await apiRequest(`/api/study-hub/projects/${projectId}/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await loadProjects();
      onOverviewChanged();
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
            <FolderKanban className="w-5 h-5 text-cyan-300" />
            <span>{isAr ? 'مشاريع التعلم التعاوني' : 'Collaborative Study Projects'}</span>
          </h2>
          <p className="text-xs text-indigo-200/85">
            {isAr
              ? 'إدارة المهام الجماعية وتوزيع الأدوار ومتابعة الإنجاز وسجل النشاط بدقة.'
              : 'Organize group tasks, track completed vs remaining milestones, and review team activity.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{isAr ? 'مشروع تعاوني جديد' : 'New Project'}</span>
        </button>
      </div>

      {err && <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">{err}</div>}

      {showCreate && (
        <form onSubmit={handleCreateProject} className="rounded-3xl bg-[#191445]/95 border border-violet-300/30 p-5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isAr ? 'اسم المشروع العلمي...' : 'Project title...'}
              className="sm:col-span-2 px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
              required
            />
            <input
              type="text"
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              placeholder={isAr ? 'المادة' : 'Subject'}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              placeholder={isAr ? 'الهدف النهائي للمشروع...' : 'Project objective...'}
              className="sm:col-span-2 px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            />
            <input
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-xl bg-white/10 text-xs text-white cursor-pointer">
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-violet-600 text-xs font-bold text-white cursor-pointer">
              {isAr ? 'إنشاء المشروع' : 'Create Project'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-violet-300" />
        </div>
      ) : projects.length === 0 ? (
        <div className="rounded-3xl bg-[#191445]/85 border border-dashed border-violet-300/30 p-8 text-center space-y-3">
          <FolderKanban className="w-8 h-8 text-cyan-300 mx-auto" />
          <h3 className="font-display text-sm font-extrabold text-white">
            {isAr ? 'لا توجد مشاريع تعاونية بعد' : 'No collaborative projects yet'}
          </h3>
          <p className="text-xs text-indigo-200/80 max-w-md mx-auto">
            {isAr
              ? 'أنشئ مشروعاً بحثياً أو دراسياً ووزّع المهام مع زملائك لمتابعة الإنجاز معاً.'
              : 'Create a collaborative study project to assign tasks and track milestone progress together.'}
          </p>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-xs font-extrabold text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAr ? 'مشروع تعاوني جديد' : 'New Project'}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {projects.map((pr) => (
            <div key={pr.id} className="rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-bold text-cyan-300">{pr.subject_name}</div>
                  <h3 className="font-display text-lg font-extrabold text-white">{pr.title}</h3>
                  {pr.objective && <p className="text-xs text-indigo-100/80 mt-0.5">{pr.objective}</p>}
                </div>

                <div className="flex items-center gap-4 text-xs tabular-nums">
                  <div className="text-center px-3 py-1.5 rounded-xl bg-white/5">
                    <div className="text-indigo-300 text-[10px]">{isAr ? 'الإجمالي' : 'Total'}</div>
                    <div className="font-extrabold text-white">{pr.totalTasks || 0}</div>
                  </div>
                  <div className="text-center px-3 py-1.5 rounded-xl bg-emerald-500/15">
                    <div className="text-emerald-200 text-[10px]">{isAr ? 'مكتمل' : 'Done'}</div>
                    <div className="font-extrabold text-emerald-300">{pr.completedTasks || 0}</div>
                  </div>
                  <div className="text-center px-3 py-1.5 rounded-xl bg-amber-500/15">
                    <div className="text-amber-200 text-[10px]">{isAr ? 'متبقي' : 'Remaining'}</div>
                    <div className="font-extrabold text-amber-300">{pr.remainingTasks || 0}</div>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-indigo-200 tabular-nums">
                  <span>{isAr ? 'نسبة الإنجاز' : 'Completion Progress'}</span>
                  <span className="font-extrabold text-cyan-300">{pr.progressPercent || 0}%</span>
                </div>
                <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#06B6D4] to-[#8B5CF6] transition-all"
                    style={{ width: `${pr.progressPercent || 0}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2">
                <div className="lg:col-span-7 space-y-2.5">
                  <div className="text-xs font-bold text-indigo-200">{isAr ? 'قائمة المهام' : 'Project Tasks'}</div>
                  {(pr.tasks || []).map((t) => (
                    <div
                      key={t.id}
                      className="p-3 rounded-2xl bg-[#110C33] border border-white/10 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className={`text-xs font-bold ${t.status === 'done' ? 'line-through text-indigo-300/60' : 'text-white'}`}>
                          {t.title}
                        </div>
                        <div className="text-[10px] text-indigo-300/80">
                          {t.assignee_name || pr.owner_name} {t.deadline ? `· ${t.deadline}` : ''}
                        </div>
                      </div>
                      <select
                        value={t.status}
                        onChange={(e) => handleStatusChange(pr.id, t.id, e.target.value as any)}
                        className="px-2.5 py-1 rounded-lg bg-[#1C1652] border border-white/15 text-[11px] text-white"
                      >
                        <option value="todo">{isAr ? 'قيد الانتظار' : 'To Do'}</option>
                        <option value="in_progress">{isAr ? 'جاري العمل' : 'In Progress'}</option>
                        <option value="done">{isAr ? 'مكتمل' : 'Done'}</option>
                      </select>
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={taskInputs[pr.id] || ''}
                      onChange={(e) => setTaskInputs((prev) => ({ ...prev, [pr.id]: e.target.value }))}
                      placeholder={isAr ? 'أضف مهمة جديدة للمشروع...' : 'Add a project task...'}
                      className="flex-1 px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddTask(pr.id)}
                      className="px-4 py-2 rounded-xl bg-violet-600 text-xs font-bold text-white cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-5 rounded-2xl bg-[#110C33] border border-white/10 p-3.5 space-y-2">
                  <div className="text-xs font-bold text-cyan-300">{isAr ? 'سجل نشاط المشروع' : 'Activity Timeline'}</div>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {(pr.activity || []).map((act) => (
                      <div key={act.id} className="text-[11px] text-indigo-100/90 border-b border-white/5 pb-1.5">
                        <span className="font-bold text-white">{act.display_name}: </span>
                        <span>{act.action_text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// =========================================================================
// 4. EVENTS & STUDY MEETUPS TAB (LOCAL TIMEZONE + REMINDERS + SUMMARIES)
// =========================================================================
export const EventsMeetupsTab: React.FC<{
  lang: Language;
  subjectsList: string[];
  onOverviewChanged: () => void;
}> = ({ lang, subjectsList, onOverviewChanged }) => {
  const isAr = lang === 'ar';
  const [events, setEvents] = useState<HubEventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [subjectName, setSubjectName] = useState(subjectsList[0] || 'Physics');
  const [topicName, setTopicName] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(60);

  const loadEvents = useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiRequest<{ events: HubEventItem[] }>('/api/study-hub/events');
      setEvents(res.events || []);
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/study-hub/events', {
        method: 'POST',
        body: JSON.stringify({
          title,
          description,
          subjectName,
          topicName,
          startsAt: startsAt ? new Date(startsAt).toISOString() : undefined,
          durationMinutes,
        }),
      });
      setShowCreate(false);
      setTitle('');
      setDescription('');
      setTopicName('');
      await loadEvents();
      onOverviewChanged();
    } catch (e2) {
      setErr(getLocalizedError(e2, lang));
    }
  };

  const handleToggleRegister = async (eventId: number) => {
    try {
      await apiRequest(`/api/study-hub/events/${eventId}/register`, { method: 'POST' });
      await loadEvents();
      onOverviewChanged();
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    }
  };

  const formatLocal = (iso: string) => {
    try {
      return new Date(iso).toLocaleString(isAr ? 'ar-EG' : 'en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
            <Calendar className="w-5 h-5 text-cyan-300" />
            <span>{isAr ? 'الفعاليات وجلسات المراجعة الجماعية' : 'Events & Study Meetups'}</span>
          </h2>
          <p className="text-xs text-indigo-200/85">
            {isAr
              ? 'جميع المواعيد معروضة تلقائياً بتوقيت جهازك المحلي مع تذكير داخل التطبيق عند التسجيل.'
              : 'All times are converted to your local browser timezone with instant in-app reminders upon registration.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{isAr ? 'تنظيم فعالية دراسية' : 'Host Meetup'}</span>
        </button>
      </div>

      {err && <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">{err}</div>}

      {showCreate && (
        <form onSubmit={handleCreateEvent} className="rounded-3xl bg-[#191445]/95 border border-violet-300/30 p-5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isAr ? 'عنوان الفعالية أو جلسة المراجعة' : 'Event title'}
              className="sm:col-span-2 px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
              required
            />
            <input
              type="text"
              value={subjectName}
              onChange={(e) => setSubjectName(e.target.value)}
              placeholder={isAr ? 'المادة' : 'Subject'}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            />
            <input
              type="number"
              min={15}
              max={180}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            />
            <input
              type="text"
              value={topicName}
              onChange={(e) => setTopicName(e.target.value)}
              placeholder={isAr ? 'المحور الدراسي' : 'Topic'}
              className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            />
          </div>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={isAr ? 'تفاصيل الجلسة وما سيتم مراجعته...' : 'Meetup agenda...'}
            className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-xl bg-white/10 text-xs text-white cursor-pointer">
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button type="submit" className="px-5 py-2 rounded-xl bg-violet-600 text-xs font-bold text-white cursor-pointer">
              {isAr ? 'نشر الفعالية' : 'Publish Meetup'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-violet-300" />
        </div>
      ) : events.length === 0 ? (
        <div className="rounded-3xl bg-[#191445]/85 border border-dashed border-violet-300/30 p-8 text-center space-y-3">
          <Calendar className="w-8 h-8 text-cyan-300 mx-auto" />
          <h3 className="font-display text-sm font-extrabold text-white">
            {isAr ? 'لا توجد فعاليات أو جلسات مجدولة حالياً' : 'No events or study meetups scheduled yet'}
          </h3>
          <p className="text-xs text-indigo-200/80 max-w-md mx-auto">
            {isAr
              ? 'نظم أول جلسة مراجعة جماعية وشارك الموعد مع زملائك.'
              : 'Host the first group revision meetup so friends can register and get reminders.'}
          </p>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-xs font-extrabold text-white cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{isAr ? 'تنظيم فعالية دراسية' : 'Host Meetup'}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {events.map((ev) => (
            <div
              key={ev.id}
              className="rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 flex flex-col justify-between space-y-4"
            >
              <div className="flex items-start gap-4">
                <CalendarEventSvg className="w-16 h-16 shrink-0" />
                <div className="space-y-1 min-w-0">
                  <div className="text-[11px] font-bold text-cyan-300 flex items-center gap-2">
                    <span>{ev.subject_name}</span>
                    <span aria-hidden="true">·</span>
                    <span>{ev.status === 'completed' ? (isAr ? 'منتهية' : 'Completed') : isAr ? 'قادمة' : 'Upcoming'}</span>
                  </div>
                  <h3 className="font-display text-base font-extrabold text-white">{ev.title}</h3>
                  <div className="text-xs text-amber-200 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" />
                    <span>{formatLocal(ev.starts_at)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{ev.duration_minutes}m</span>
                  </div>
                  <p className="text-xs text-indigo-100/80 pt-1">{ev.description}</p>
                  {ev.status === 'completed' && ev.summary_text && (
                    <div className="mt-2 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-400/25 text-[11px] text-emerald-200">
                      {isAr ? 'ملخص الفعالية:' : 'Summary:'} {ev.summary_text}
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-2">
                <span className="text-xs text-indigo-200 tabular-nums">
                  {ev.attendee_count} / {ev.participant_limit} {isAr ? 'مسجل' : 'registered'}
                </span>

                {ev.status === 'upcoming' && (
                  <button
                    type="button"
                    onClick={() => handleToggleRegister(ev.id)}
                    className={`px-4 py-2 rounded-xl text-xs font-extrabold cursor-pointer inline-flex items-center gap-1.5 ${
                      ev.is_registered
                        ? 'bg-emerald-500/25 border border-emerald-400/35 text-emerald-200'
                        : 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white'
                    }`}
                  >
                    {ev.is_registered ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{isAr ? 'تم التسجيل' : 'Registered'}</span>
                      </>
                    ) : (
                      <span>{isAr ? 'سجّل الآن' : 'Register Now'}</span>
                    )}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
