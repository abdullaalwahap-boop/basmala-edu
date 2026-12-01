import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  BrainCircuit,
  Check,
  Clock,
  FileText,
  GraduationCap,
  Layers,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { Language, QuizzesOverviewPayload, QuizSourceKind } from '../../types';

interface QuizCreatorModalProps {
  lang: Language;
  mode: Exclude<QuizSourceKind, 'ai_session' | 'mistakes_practice'>;
  overview: QuizzesOverviewPayload;
  onClose: () => void;
  onQuizCreated: (quizId: number) => void;
}

interface PreviewChunk {
  chunk_index: number;
  page_number: number;
  content: string;
}

export const QuizCreatorModal: React.FC<QuizCreatorModalProps> = ({
  lang,
  mode,
  overview,
  onClose,
  onQuizCreated,
}) => {
  const isAr = lang === 'ar';

  const [subjectId, setSubjectId] = useState<string>(
    mode === 'self_study' ? '' : overview.subjects[0]?.id ? String(overview.subjects[0].id) : ''
  );
  const [topicName, setTopicName] = useState('');
  const [gradeLabel, setGradeLabel] = useState(
    (isAr ? overview.profile?.grade_name_ar : overview.profile?.grade_name_en) || ''
  );
  const [systemLabel, setSystemLabel] = useState(
    (isAr ? overview.profile?.system_name_ar : overview.profile?.system_name_en) || ''
  );

  // Materials selection & page-level browsing
  const [selectedMaterialIds, setSelectedMaterialIds] = useState<number[]>([]);
  const [previewMaterialId, setPreviewMaterialId] = useState<number | null>(null);
  const [previewPages, setPreviewPages] = useState<number[]>([]);
  const [previewChunks, setPreviewChunks] = useState<PreviewChunk[]>([]);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [selectedPages, setSelectedPages] = useState<number[]>([]);

  // Quiz configuration
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [customCount, setCustomCount] = useState<string>('');
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard' | 'mixed'>('medium');
  const [questionTypes, setQuestionTypes] = useState<Array<'mcq' | 'tf' | 'short'>>(['mcq', 'tf']);
  const [quizMode, setQuizMode] = useState<'practice' | 'assessment'>('assessment');
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<number>(0);
  const [quizLang, setQuizLang] = useState<Language>(lang);

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredMaterials = overview.materials.filter((m) => {
    if (!subjectId) return true;
    return String(m.subject_id || '') === subjectId;
  });

  // Load material preview pages when single material focused in Card 2
  useEffect(() => {
    if (mode !== 'material' || selectedMaterialIds.length === 0) {
      setPreviewMaterialId(null);
      setPreviewPages([]);
      setPreviewChunks([]);
      setSelectedPages([]);
      return;
    }
    const targetId = selectedMaterialIds[0];
    setPreviewMaterialId(targetId);
    setPreviewLoading(true);
    apiRequest<{ pages: number[]; chunks: PreviewChunk[] }>(`/api/ai-tutor/materials/${targetId}/preview`)
      .then((res) => {
        setPreviewPages(res.pages || []);
        setPreviewChunks(res.chunks || []);
        setSelectedPages([]);
      })
      .catch(() => {
        setPreviewPages([]);
        setPreviewChunks([]);
      })
      .finally(() => setPreviewLoading(false));
  }, [mode, selectedMaterialIds.join(',')]);

  const toggleQuestionType = (qt: 'mcq' | 'tf' | 'short') => {
    setQuestionTypes((prev) => {
      if (prev.includes(qt)) {
        return prev.length > 1 ? prev.filter((x) => x !== qt) : prev;
      }
      return [...prev, qt];
    });
  };

  const togglePage = (p: number) => {
    setSelectedPages((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p].sort((a, b) => a - b)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const resolvedCount = customCount.trim() ? Math.min(20, Math.max(3, Number(customCount) || 5)) : questionCount;

    if (mode === 'material' && selectedMaterialIds.length === 0) {
      setError(isAr ? 'اختار ملف واحد على الأقل من موادي الدراسية.' : 'Please select at least one processed material.');
      return;
    }
    if ((mode === 'ai_curriculum' || mode === 'self_study') && !topicName.trim()) {
      setError(isAr ? 'اكتب اسم الدرس أو الموضوع اللي عايز تمتحن فيه.' : 'Please enter a lesson or topic name.');
      return;
    }

    setGenerating(true);
    try {
      const res = await apiRequest<{ quizId: number }>('/api/quizzes/generate', {
        method: 'POST',
        body: JSON.stringify({
          sourceType: mode,
          subjectId: subjectId ? Number(subjectId) : null,
          materialIds: selectedMaterialIds,
          materialId: selectedMaterialIds[0] || null,
          selectedPages,
          topicName: topicName.trim(),
          gradeLabel: gradeLabel.trim(),
          systemLabel: systemLabel.trim(),
          difficulty,
          questionCount: resolvedCount,
          questionTypes,
          quizMode,
          timeLimitMinutes,
          language: quizLang,
        }),
      });
      onQuizCreated(res.quizId);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setGenerating(false);
    }
  };

  const modeHeader = {
    ai_curriculum: {
      title: isAr ? 'إنشاء كويز ذكي من المنهج' : 'AI Generated Curriculum Quiz',
      desc: isAr
        ? 'اختار المادة والدرس والمستوى، والـ AI هيجهزلك أسئلة متنوعة تقيس الفهم والتطبيق.'
        : 'Select subject, grade, curriculum level, and topic for AI-crafted diagnostic questions.',
      icon: Sparkles,
      badge: 'from-violet-600 to-indigo-600',
    },
    material: {
      title: isAr ? 'كويز من ملفاتي الدراسية (My Materials)' : 'Quiz From My Materials',
      desc: isAr
        ? 'الأسئلة هتطلع حصرياً من الملفات والصفحات اللي هتختارها، مع رقم الصفحة الأصلي لكل سؤال.'
        : 'Generate source-grounded questions strictly from your uploaded files and selected pages.',
      icon: FileText,
      badge: 'from-cyan-500 to-blue-600',
    },
    self_study: {
      title: isAr ? 'كويز تدريب حر (Self-Study)' : 'Self-Study Practice Quiz',
      desc: isAr
        ? 'اختبر نفسك في أي موضوع حتى لو معندكش ملفات مرفوعة — تدريب تعليمي عام.'
        : 'Practice any educational topic freely using general academic knowledge, even without uploaded files.',
      icon: GraduationCap,
      badge: 'from-fuchsia-500 to-purple-600',
    },
  }[mode];

  const ModeIcon = modeHeader.icon;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="max-w-3xl w-full rounded-3xl bg-gradient-to-b from-[#1A1446] to-[#100C2E] border border-violet-300/25 shadow-[0_24px_70px_rgba(8,5,30,0.85)] text-white overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-10 h-10 rounded-2xl bg-gradient-to-br ${modeHeader.badge} flex items-center justify-center shadow-lg shrink-0`}>
              <ModeIcon className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg font-extrabold truncate">{modeHeader.title}</h2>
              <p className="text-xs text-indigo-200/80 truncate">{modeHeader.desc}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-indigo-100 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto flex-1">
          {mode === 'self_study' && (
            <div className="p-3.5 rounded-2xl bg-cyan-500/10 border border-cyan-400/30 text-xs text-cyan-100 flex items-start gap-2.5">
              <GraduationCap className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
              <span>
                {isAr
                  ? 'ملاحظة: أسئلة Self-Study مبنية على المعرفة التعليمية العامة للتدريب الحر، ومش متاخدة من كتبك أو ملفاتك المرفوعة إلا لو اخترتها.'
                  : 'Note: Self-Study quizzes are labeled as General Educational Practice and do not claim to quote your uploaded textbooks.'}
              </span>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Subject + Topic / Grade / System */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-indigo-100 mb-1.5">
                {isAr ? (mode === 'self_study' ? 'المادة (اختياري)' : 'اختار المادة') : 'Subject'}
              </label>
              <select
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setSelectedMaterialIds([]);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0D0A26] border border-violet-300/25 text-sm text-white"
              >
                <option value="">{isAr ? '— عام / بدون تحديد مادة —' : '— General / Any —'}</option>
                {overview.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {isAr ? s.name_ar || s.name : s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-indigo-100 mb-1.5">
                {mode === 'material'
                  ? isAr
                    ? 'عنوان أو تركيز الكويز (اختياري)'
                    : 'Quiz Focus / Topic (Optional)'
                  : isAr
                    ? 'الدرس أو الموضوع المطلوب'
                    : 'Lesson / Topic'}
              </label>
              <input
                type="text"
                value={topicName}
                onChange={(e) => setTopicName(e.target.value)}
                placeholder={
                  mode === 'self_study'
                    ? isAr
                      ? 'مثال: قوانين نيوتن، التفاضل، البناء الضوئي...'
                      : 'e.g., Newton Laws, Photosynthesis, Calculus...'
                    : isAr
                      ? 'مثال: الدالة التربيعية / الفصل الثالث...'
                      : 'e.g., Quadratic Functions, Chapter 3...'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0D0A26] border border-violet-300/25 text-sm text-white placeholder:text-indigo-300/45"
              />
            </div>
          </div>

          {(mode === 'ai_curriculum' || mode === 'self_study') && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-indigo-100 mb-1.5">
                  {isAr ? 'الصف الدراسي (اختياري)' : 'Grade / Level (Optional)'}
                </label>
                <input
                  type="text"
                  value={gradeLabel}
                  onChange={(e) => setGradeLabel(e.target.value)}
                  placeholder={isAr ? 'مثال: الصف الثاني الثانوي' : 'e.g., Grade 11'}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#0D0A26] border border-violet-300/20 text-xs text-white"
                />
              </div>
              {mode === 'ai_curriculum' && (
                <div>
                  <label className="block text-xs font-bold text-indigo-100 mb-1.5">
                    {isAr ? 'النظام التعليمي / المنهج (اختياري)' : 'Curriculum System (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={systemLabel}
                    onChange={(e) => setSystemLabel(e.target.value)}
                    placeholder={isAr ? 'مثال: الثانوية العامة / IGCSE' : 'e.g., IGCSE / National'}
                    className="w-full px-3.5 py-2 rounded-xl bg-[#0D0A26] border border-violet-300/20 text-xs text-white"
                  />
                </div>
              )}
            </div>
          )}

          {/* Material File Picker + Page Selector (Card 2, and optional boost in Card 1) */}
          {(mode === 'material' || (mode === 'ai_curriculum' && filteredMaterials.length > 0)) && (
            <div className="p-4 rounded-2xl bg-[#110D33]/90 border border-violet-300/20 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-violet-200 flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4" />
                  <span>
                    {mode === 'material'
                      ? isAr
                        ? 'اختار الملفات المعالجة من موادي الدراسية:'
                        : 'Select Processed Files from My Materials:'
                      : isAr
                        ? 'اربطه بملف من موادي (اختياري لدقة أعلى):'
                        : 'Link Material from My Materials (Optional):'}
                  </span>
                </div>
                <span className="text-[11px] text-indigo-300/75">
                  {selectedMaterialIds.length} {isAr ? 'مختار' : 'selected'}
                </span>
              </div>

              {filteredMaterials.length === 0 ? (
                <div className="p-4 rounded-xl bg-white/5 text-center text-xs text-indigo-200/80">
                  {isAr
                    ? 'مفيش ملفات مرفوعة للمادة دي لسه. ارفع ملف في My Materials أو جرب Self-Study Quiz!'
                    : 'No files uploaded for this subject yet. Upload files in My Materials or try Self-Study Quiz.'}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pe-1">
                  {filteredMaterials.map((m) => {
                    const isReady = !m.status || m.status === 'ready';
                    const isPicked = selectedMaterialIds.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        disabled={!isReady}
                        onClick={() =>
                          setSelectedMaterialIds((prev) =>
                            isPicked ? prev.filter((x) => x !== m.id) : [...prev, m.id]
                          )
                        }
                        className={`p-3 rounded-xl border text-start transition-all flex items-center justify-between gap-2 ${
                          !isReady
                            ? 'bg-rose-950/20 border-rose-400/20 text-indigo-300/50 cursor-not-allowed'
                            : isPicked
                              ? 'bg-violet-600/35 border-violet-300 text-white shadow-sm cursor-pointer'
                              : 'bg-white/5 border-white/10 text-indigo-100 hover:border-violet-400/50 cursor-pointer'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{m.title}</div>
                          <div className="text-[10px] text-indigo-200/70 mt-0.5">
                            {isReady
                              ? `${m.page_count || 1} ${isAr ? 'صفحة' : 'page(s)'} · v${m.current_version}`
                              : isAr
                                ? `غير متاح (${m.status === 'failed' ? 'فشلت المعالجة' : 'قيد المعالجة'})`
                                : `Unavailable (${m.status})`}
                          </div>
                        </div>
                        {isReady && (
                          <div
                            className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                              isPicked ? 'bg-violet-500 border-violet-300' : 'border-white/25'
                            }`}
                          >
                            {isPicked && <Check className="w-3 h-3 text-white" />}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Page-level selector when Material mode selected */}
              {mode === 'material' && previewMaterialId && (
                <div className="pt-2 border-t border-white/10 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-cyan-200">
                      {isAr
                        ? 'اختار صفحات أو أجزاء محددة (سيبه فاضي لكل الصفحات):'
                        : 'Select specific pages (leave empty for entire file):'}
                    </span>
                    {selectedPages.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedPages([])}
                        className="text-[11px] text-violet-300 hover:underline cursor-pointer"
                      >
                        {isAr ? 'تحديد الكل' : 'Use all pages'}
                      </button>
                    )}
                  </div>

                  {previewLoading ? (
                    <div className="text-xs text-indigo-200 flex items-center gap-1.5">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{isAr ? 'بنحمل صفحات الملف...' : 'Loading pages...'}</span>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap gap-1.5">
                        {previewPages.map((p) => {
                          const active = selectedPages.includes(p);
                          return (
                            <button
                              key={p}
                              type="button"
                              onClick={() => togglePage(p)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer tabular-nums ${
                                active
                                  ? 'bg-cyan-500/30 border-cyan-300 text-cyan-100'
                                  : 'bg-white/5 border-white/10 text-indigo-200 hover:bg-white/10'
                              }`}
                            >
                              {isAr ? `صفحة ${p}` : `Page ${p}`}
                            </button>
                          );
                        })}
                      </div>
                      {previewChunks.length > 0 && (
                        <div className="p-2.5 rounded-xl bg-[#0A0820] border border-white/10 text-[11px] text-indigo-200/80 max-h-20 overflow-y-auto">
                          {(selectedPages.length > 0
                            ? previewChunks.filter((c) => selectedPages.includes(c.page_number))
                            : previewChunks.slice(0, 1)
                          )
                            .map((c) => `[P${c.page_number}] ${c.content.slice(0, 220)}...`)
                            .join('  ')}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Question Count, Difficulty, Types */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Count */}
            <div className="p-3.5 rounded-2xl bg-[#110D33]/80 border border-white/10 space-y-2">
              <div className="text-xs font-bold text-indigo-100">{isAr ? 'عدد الأسئلة' : 'Number of Questions'}</div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[5, 10, 15, 20].map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => {
                      setQuestionCount(num);
                      setCustomCount('');
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-extrabold tabular-nums border cursor-pointer ${
                      !customCount && questionCount === num
                        ? 'bg-violet-600 border-violet-300 text-white'
                        : 'bg-white/5 border-white/10 text-indigo-200 hover:bg-white/10'
                    }`}
                  >
                    {num}
                  </button>
                ))}
                <input
                  type="number"
                  min={3}
                  max={20}
                  value={customCount}
                  onChange={(e) => setCustomCount(e.target.value)}
                  placeholder={isAr ? 'مخصص' : 'Custom'}
                  className="w-20 px-2.5 py-1.5 rounded-xl bg-[#0D0A26] border border-white/15 text-xs text-white tabular-nums"
                />
              </div>
            </div>

            {/* Difficulty */}
            <div className="p-3.5 rounded-2xl bg-[#110D33]/80 border border-white/10 space-y-2">
              <div className="text-xs font-bold text-indigo-100">{isAr ? 'مستوى الصعوبة' : 'Difficulty Level'}</div>
              <div className="grid grid-cols-4 gap-1.5">
                {([
                  { id: 'easy', label: isAr ? 'سهل' : 'Easy' },
                  { id: 'medium', label: isAr ? 'متوسط' : 'Medium' },
                  { id: 'hard', label: isAr ? 'صعب' : 'Hard' },
                  { id: 'mixed', label: isAr ? 'متنوع' : 'Mixed' },
                ] as const).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setDifficulty(d.id)}
                    className={`py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                      difficulty === d.id
                        ? 'bg-violet-600 border-violet-300 text-white'
                        : 'bg-white/5 border-white/10 text-indigo-200 hover:bg-white/10'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Question Types, Assessment vs Practice Mode, Timer & Language */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-2xl bg-[#110D33]/80 border border-white/10 space-y-2">
              <div className="text-xs font-bold text-indigo-100 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-violet-300" />
                <span>{isAr ? 'أنواع الأسئلة' : 'Question Types'}</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {([
                  { id: 'mcq', label: isAr ? 'اختيار من متعدد' : 'MCQ' },
                  { id: 'tf', label: isAr ? 'صح وغلط' : 'True/False' },
                  { id: 'short', label: isAr ? 'إجابة قصيرة' : 'Short Answer' },
                ] as const).map((qt) => {
                  const active = questionTypes.includes(qt.id);
                  return (
                    <button
                      key={qt.id}
                      type="button"
                      onClick={() => toggleQuestionType(qt.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                        active
                          ? 'bg-cyan-500/25 border-cyan-300 text-cyan-100'
                          : 'bg-white/5 border-white/10 text-indigo-200/75'
                      }`}
                    >
                      {active ? '✓ ' : ''}
                      {qt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#110D33]/80 border border-white/10 space-y-2">
              <div className="text-xs font-bold text-indigo-100">{isAr ? 'نظام الحل' : 'Quiz Mode'}</div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setQuizMode('practice')}
                  className={`py-1.5 px-2 rounded-xl text-[11px] font-bold border cursor-pointer ${
                    quizMode === 'practice'
                      ? 'bg-emerald-500/25 border-emerald-300 text-emerald-100'
                      : 'bg-white/5 border-white/10 text-indigo-200'
                  }`}
                >
                  {isAr ? 'تدريب (تصحيح فوري)' : 'Practice'}
                </button>
                <button
                  type="button"
                  onClick={() => setQuizMode('assessment')}
                  className={`py-1.5 px-2 rounded-xl text-[11px] font-bold border cursor-pointer ${
                    quizMode === 'assessment'
                      ? 'bg-violet-600 border-violet-300 text-white'
                      : 'bg-white/5 border-white/10 text-indigo-200'
                  }`}
                >
                  {isAr ? 'امتحان (النتيجة في الآخر)' : 'Assessment'}
                </button>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#110D33]/80 border border-white/10 space-y-2">
              <div className="text-xs font-bold text-indigo-100 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-cyan-300" />
                <span>{isAr ? 'الوقت واللغة' : 'Timer & Language'}</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={timeLimitMinutes}
                  onChange={(e) => setTimeLimitMinutes(Number(e.target.value))}
                  className="px-2 py-1.5 rounded-xl bg-[#0D0A26] border border-white/15 text-[11px] text-white"
                >
                  <option value={0}>{isAr ? 'بدون وقت' : 'No Limit'}</option>
                  <option value={5}>{isAr ? '5 دقائق' : '5 mins'}</option>
                  <option value={10}>{isAr ? '10 دقائق' : '10 mins'}</option>
                  <option value={15}>{isAr ? '15 دقيقة' : '15 mins'}</option>
                  <option value={30}>{isAr ? '30 دقيقة' : '30 mins'}</option>
                </select>
                <select
                  value={quizLang}
                  onChange={(e) => setQuizLang(e.target.value as Language)}
                  className="px-2 py-1.5 rounded-xl bg-[#0D0A26] border border-white/15 text-[11px] text-white"
                >
                  <option value="ar">العربية</option>
                  <option value="en">English</option>
                </select>
              </div>
            </div>
          </div>

          {/* Submit */}
          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-indigo-100 cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={generating || !overview.aiConfigured}
              title={!overview.aiConfigured ? (isAr ? 'المساعد الذكي مش متاح دلوقتي' : 'AI helper is not available right now') : undefined}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-xs sm:text-sm font-extrabold text-white shadow-[0_0_24px_rgba(139,92,246,0.65)] inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {generating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isAr ? 'بنجهز الكويز وبنراجع الأسئلة...' : 'Generating & Validating Quiz...'}</span>
                </>
              ) : (
                <>
                  <BrainCircuit className="w-4 h-4" />
                  <span>{isAr ? 'أنشئ الكويز وابدأ دلوقتي' : 'Create & Start Quiz'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
