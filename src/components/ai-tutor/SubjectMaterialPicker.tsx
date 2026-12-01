import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronRight,
  Eye,
  FileText,
  FolderOpen,
  Layers,
  Loader2,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { AiStudySession, Language, NavSection, StudyModeType, SubjectItem } from '../../types';

interface SubjectMaterialItem {
  id: number;
  title: string;
  description?: string;
  type: string;
  content_category: string;
  original_name?: string;
  file_size: number;
  url?: string;
  summary: string;
  unit_id: number | null;
  unit_title?: string;
  pages_count: number;
  created_at: string;
}

interface PreviewChunk {
  chunk_index: number;
  page_number: number;
  content: string;
}

interface SubjectMaterialPickerProps {
  lang: Language;
  subject: SubjectItem;
  initialTask?: { id: number; title: string; material_id?: number | null; unit_id?: number | null } | null;
  initialStudyMode: StudyModeType;
  onBack?: () => void;
  onNavigate: (nav: NavSection) => void;
  aiConfigured?: boolean;
  onSessionStarted: (session: AiStudySession, interactions: unknown[]) => void;
}

export const SubjectMaterialPicker: React.FC<SubjectMaterialPickerProps> = ({
  lang,
  subject,
  initialTask,
  initialStudyMode,
  onBack,
  onNavigate,
  aiConfigured,
  onSessionStarted,
}) => {
  const isAr = lang === 'ar';
  const [loading, setLoading] = useState(true);
  const [materials, setMaterials] = useState<SubjectMaterialItem[]>([]);
  const [units, setUnits] = useState<Array<{ id: number; title: string; node_type: string }>>([]);
  const [error, setError] = useState<string | null>(null);

  // Locate lesson prompt
  const [locateQuery, setLocateQuery] = useState(initialTask?.title || '');
  const [locating, setLocating] = useState(false);
  const [locateMessage, setLocateMessage] = useState<string | null>(null);
  const [locateNotFound, setLocateNotFound] = useState(false);

  // Selected material & preview
  const [selectedMaterialId, setSelectedMaterialId] = useState<number | null>(initialTask?.material_id || null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewChunks, setPreviewChunks] = useState<PreviewChunk[]>([]);
  const [availablePages, setAvailablePages] = useState<number[]>([]);
  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  const [lessonTitle, setLessonTitle] = useState(initialTask?.title || '');
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [starting, setStarting] = useState(false);

  const subjectLabel = isAr ? subject.name_ar || subject.name : subject.name;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiRequest<{ materials: SubjectMaterialItem[]; units: Array<{ id: number; title: string; node_type: string }> }>(
      `/api/ai-tutor/subjects/${subject.id}/materials`
    )
      .then((res) => {
        if (!active) return;
        setMaterials(res.materials);
        setUnits(res.units);
        if (initialTask?.material_id && res.materials.some((m) => m.id === initialTask.material_id)) {
          setSelectedMaterialId(initialTask.material_id);
        } else if (res.materials.length > 0 && !selectedMaterialId) {
          setSelectedMaterialId(res.materials[0].id);
          if (!lessonTitle) setLessonTitle(res.materials[0].title);
        }
      })
      .catch((err) => {
        if (active) setError(getLocalizedError(err, lang));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [subject.id]);

  useEffect(() => {
    if (!selectedMaterialId) {
      setPreviewChunks([]);
      setAvailablePages([]);
      return;
    }
    let active = true;
    setPreviewLoading(true);
    apiRequest<{ material: SubjectMaterialItem; chunks: PreviewChunk[]; pages: number[] }>(
      `/api/ai-tutor/materials/${selectedMaterialId}/preview`
    )
      .then((res) => {
        if (!active) return;
        setPreviewChunks(res.chunks);
        setAvailablePages(res.pages);
        setSelectedPages([]);
        if (!initialTask?.title) {
          setLessonTitle(res.material.title);
        }
      })
      .catch(() => {
        if (active) {
          setPreviewChunks([]);
          setAvailablePages([]);
        }
      })
      .finally(() => {
        if (active) setPreviewLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedMaterialId]);

  const handleLocateLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locateQuery.trim() || locating) return;
    setLocating(true);
    setLocateMessage(null);
    setLocateNotFound(false);
    setError(null);
    try {
      const res = await apiRequest<{
        found: boolean;
        materialId: number | null;
        suggestedLessonTitle: string;
        suggestedPages: number[];
        message: string;
      }>('/api/ai-tutor/locate-lesson', {
        method: 'POST',
        body: JSON.stringify({ subjectId: subject.id, query: locateQuery.trim(), language: lang }),
      });

      setLocateMessage(res.message);
      setLocateNotFound(!res.found);
      if (res.found && res.materialId) {
        setSelectedMaterialId(res.materialId);
        if (res.suggestedLessonTitle) setLessonTitle(res.suggestedLessonTitle);
        if (res.suggestedPages.length > 0) {
          setTimeout(() => setSelectedPages(res.suggestedPages), 250);
        }
      }
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLocating(false);
    }
  };

  const togglePage = (p: number) => {
    setSelectedPages((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p].sort((a, b) => a - b)));
  };

  const handleStartSession = async () => {
    if (!selectedMaterialId || starting) return;
    setStarting(true);
    setError(null);
    try {
      const res = await apiRequest<{ session: AiStudySession; interactions: unknown[] }>('/api/ai-tutor/sessions', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: subject.id,
          materialId: selectedMaterialId,
          taskId: initialTask?.id || null,
          unitId: initialTask?.unit_id || null,
          lessonTitle: lessonTitle.trim() || undefined,
          selectedPages,
          studyMode: initialStudyMode,
          language: lang,
        }),
      });
      onSessionStarted(res.session, res.interactions);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setStarting(false);
    }
  };

  const selectedMat = materials.find((m) => m.id === selectedMaterialId) || null;

  return (
    <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-5 sm:p-6 shadow-2xl space-y-5 text-white">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-indigo-100 cursor-pointer"
              aria-label={isAr ? 'رجوع' : 'Back'}
            >
              {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
            </button>
          )}
          <div>
            <div className="text-xs text-indigo-200/80 flex items-center gap-1.5">
              <span>{isAr ? 'موادي الدراسية' : 'My Materials'}</span>
              <ChevronRight className="w-3.5 h-3.5" />
              <span>{subjectLabel}</span>
            </div>
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-white mt-0.5">
              {isAr ? `اختار الدرس والملف في ${subjectLabel}` : `Pick a lesson & file from ${subjectLabel}`}
            </h2>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('materials')}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-indigo-100 cursor-pointer whitespace-nowrap"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>{isAr ? 'إدارة أو رفع ملفات' : 'Manage / Upload Files'}</span>
        </button>
      </div>

      {/* Ask AI to locate lesson inside subject's real files */}
      <form onSubmit={handleLocateLesson} className="space-y-2.5">
        <label className="block text-xs font-semibold text-indigo-100/90">
          {isAr
            ? 'عايز تذاكر درس معين؟ اكتب اسمه أو رقم الفصل والذكاء الاصطناعي هيدور جوه ملفاتك:'
            : 'Looking for a specific lesson or chapter? Describe it and AI will search your uploaded files:'}
        </label>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-indigo-300 absolute start-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={locateQuery}
              onChange={(e) => setLocateQuery(e.target.value)}
              placeholder={isAr ? 'مثال: عايز أذاكر الفصل التالت الدرس التاني أو المعادلات التربيعية...' : 'e.g. Chapter 3 Lesson 2 or Quadratic Functions...'}
              className="w-full ps-10 pe-4 py-2.5 rounded-xl bg-[#0F0C2E]/80 border border-violet-300/25 text-sm text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-violet-400"
            />
          </div>
          <button
            type="submit"
            disabled={locating || !locateQuery.trim()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            {locating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{isAr ? 'دور في ملفاتي' : 'Find in My Files'}</span>
          </button>
        </div>

        {locateMessage && (
          <div
            className={`p-3 rounded-xl text-xs leading-relaxed border ${
              locateNotFound
                ? 'bg-amber-500/10 border-amber-400/30 text-amber-100'
                : 'bg-emerald-500/10 border-emerald-400/30 text-emerald-100'
            }`}
          >
            {locateMessage}
          </div>
        )}
      </form>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-100">
          {error}
        </div>
      )}

      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-sm text-indigo-200">
          <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
          <span>{isAr ? 'بنحمل مكتبة المادة من موادي الدراسية...' : 'Loading subject materials...'}</span>
        </div>
      ) : materials.length === 0 ? (
        <div className="p-8 rounded-2xl bg-[#110D33]/80 border border-white/10 text-center space-y-3">
          <FolderOpen className="w-10 h-10 text-violet-300 mx-auto" />
          <div className="text-sm font-bold text-white">
            {isAr ? `لسه مفيش ملفات مرفوعة في ${subjectLabel}` : `No files uploaded yet in ${subjectLabel}`}
          </div>
          <p className="text-xs text-indigo-200/80 max-w-md mx-auto">
            {isAr
              ? 'ارفع كتاب أو ملخص PDF أو ملاحظاتك في موادي الدراسية عشان أقدر أشرحلك منها خطوة بخطوة بدون تأليف.'
              : 'Upload a book, PDF, worksheet, or notes in My Materials first so I can teach directly from your real curriculum.'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('materials')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs font-bold text-white shadow-lg cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>{isAr ? 'ارفع ملف في موادي الدراسية' : 'Upload in My Materials'}</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Subject files list */}
          <div className="lg:col-span-6 space-y-2.5 max-h-[380px] overflow-y-auto pe-1">
            <div className="text-xs font-bold text-indigo-200/90 flex items-center justify-between">
              <span>{isAr ? `الملفات المتاحة (${materials.length})` : `Available Materials (${materials.length})`}</span>
              {units.length > 0 && (
                <span className="text-[11px] text-indigo-300/80">
                  {units.length} {isAr ? 'وحدة/فصل' : 'units'}
                </span>
              )}
            </div>

            {materials.map((m) => {
              const active = m.id === selectedMaterialId;
              return (
                <div
                  key={m.id}
                  className={`p-3.5 rounded-2xl border transition-all cursor-pointer ${
                    active
                      ? 'bg-violet-600/25 border-violet-400 shadow-[0_0_20px_rgba(139,92,246,0.28)]'
                      : 'bg-[#120E36]/75 border-white/10 hover:border-violet-400/40'
                  }`}
                  onClick={() => setSelectedMaterialId(m.id)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-violet-500/20 border border-violet-400/30 flex items-center justify-center shrink-0 mt-0.5">
                        <FileText className="w-4 h-4 text-violet-200" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white truncate">{m.title}</div>
                        <div className="text-[11px] text-indigo-200/75 mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span>{m.content_category || m.type}</span>
                          {m.unit_title && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate max-w-[160px]">{m.unit_title}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {Math.max(1, m.pages_count || 1)} {isAr ? 'صفحة/قسم' : 'pages'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedMaterialId(m.id);
                        setShowPreviewModal(true);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-indigo-100 inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <Eye className="w-3 h-3" />
                      <span>{isAr ? 'معاينة' : 'Preview'}</span>
                    </button>
                  </div>
                  {m.summary && (
                    <p className="text-[11px] text-indigo-100/70 mt-2 line-clamp-2 leading-relaxed">{m.summary}</p>
                  )}
                </div>
              );
            })}
          </div>

          {/* Right: Pages/Lesson configuration & Launch */}
          <div className="lg:col-span-6 p-4 rounded-2xl bg-[#110D33]/85 border border-white/10 flex flex-col justify-between gap-4">
            {!selectedMat ? (
              <div className="py-10 text-center text-xs text-indigo-200/70">
                {isAr ? 'اختار ملف من القائمة عشان نجهز جلسة المذاكرة.' : 'Select a file from the list to prepare your session.'}
              </div>
            ) : (
              <>
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-indigo-200 mb-1.5">
                      {isAr ? 'اسم الدرس في الجلسة' : 'Lesson Title'}
                    </label>
                    <input
                      type="text"
                      value={lessonTitle}
                      onChange={(e) => setLessonTitle(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl bg-[#0B0824] border border-white/15 text-sm text-white focus:outline-none focus:border-violet-400"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-indigo-200 flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-violet-300" />
                        <span>{isAr ? 'الصفحات / الأقسام المختارة' : 'Pages / Sections Scope'}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedPages([])}
                        className="text-[11px] text-violet-300 hover:text-white cursor-pointer"
                      >
                        {selectedPages.length === 0
                          ? isAr
                            ? 'الكل محدد'
                            : 'All selected'
                          : isAr
                            ? 'تحديد كل الملف'
                            : 'Select full material'}
                      </button>
                    </div>

                    {previewLoading ? (
                      <div className="text-xs text-indigo-200/70 flex items-center gap-2 py-2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>{isAr ? 'بنقرأ صفحات الملف...' : 'Inspecting pages...'}</span>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {availablePages.map((p) => {
                          const checked = selectedPages.includes(p);
                          return (
                            <button
                              key={p}
                              type="button"
                              onClick={() => togglePage(p)}
                              className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer tabular-nums inline-flex items-center gap-1 ${
                                checked
                                  ? 'bg-violet-600 border-violet-400 text-white'
                                  : 'bg-white/5 border-white/15 text-indigo-100 hover:bg-white/10'
                              }`}
                            >
                              {checked && <Check className="w-3 h-3" />}
                              <span>
                                {isAr ? `صفحة ${p}` : `Page ${p}`}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {previewChunks[0] && (
                    <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                      <div className="flex items-center justify-between text-[11px] text-indigo-200/80 mb-1">
                        <span>{isAr ? 'مقتطف من المحتوى الأصلي:' : 'Original material excerpt:'}</span>
                        <button
                          type="button"
                          onClick={() => setShowPreviewModal(true)}
                          className="text-violet-300 hover:underline cursor-pointer"
                        >
                          {isAr ? 'قراءة النص كامل' : 'Read full text'}
                        </button>
                      </div>
                      <p className="text-xs text-indigo-100/85 line-clamp-3 leading-relaxed">
                        {previewChunks[0].content}
                      </p>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={starting || !selectedMaterialId || aiConfigured === false}
                  title={aiConfigured === false ? (isAr ? 'المساعد الذكي مش متاح دلوقتي' : 'AI helper is not available right now') : undefined}
                  onClick={handleStartSession}
                  className="w-full py-3 px-5 rounded-2xl bg-gradient-to-r from-[#8B5CF6] via-[#7C3AED] to-[#6366F1] hover:brightness-110 text-sm font-extrabold text-white shadow-[0_6px_26px_rgba(124,58,237,0.45)] inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {starting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{isAr ? 'الذكاء الاصطناعي بيقرأ الدرس ويقسمه...' : 'AI is reading & structuring lesson...'}</span>
                    </>
                  ) : (
                    <>
                      <BookOpen className="w-4 h-4" />
                      <span>{isAr ? 'ابدأ المذاكرة خطوة بخطوة' : 'Start Step-by-Step Study Session'}</span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Original Material Text Preview Modal */}
      {showPreviewModal && selectedMat && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-2xl w-full max-h-[82vh] rounded-3xl bg-[#181343] border border-violet-300/25 shadow-2xl flex flex-col overflow-hidden text-white">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-extrabold truncate">{selectedMat.title}</h3>
                <div className="text-xs text-indigo-200/75">
                  {isAr ? 'معاينة المحتوى الأصلي من موادي الدراسية' : 'Original Material Content Preview'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPreviewModal(false)}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {previewChunks.length === 0 ? (
                <p className="text-sm text-indigo-200/80">
                  {selectedMat.summary || (isAr ? 'لا يوجد نص مستخرج متاح للمعاينة.' : 'No extracted text available.')}
                </p>
              ) : (
                previewChunks.map((ch, idx) => (
                  <div key={idx} className="p-4 rounded-2xl bg-[#100C2E] border border-white/10 space-y-1.5">
                    <div className="text-[11px] font-bold text-violet-300 tabular-nums">
                      {isAr ? `صفحة / جزء ${ch.page_number}` : `Page / Section ${ch.page_number}`}
                    </div>
                    <p className="text-xs sm:text-sm text-indigo-100/90 leading-relaxed whitespace-pre-wrap">{ch.content}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
