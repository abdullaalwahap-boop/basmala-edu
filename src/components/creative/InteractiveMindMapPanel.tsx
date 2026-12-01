import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  GitBranch,
  Info,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import {
  DashboardSnapshot,
  Language,
  MaterialItem,
  MindMapBranch,
  MindMapItem,
  SubjectItem,
} from '../../types';

interface InteractiveMindMapPanelProps {
  lang: Language;
  subjects: SubjectItem[];
  onRefreshSnapshot?: (next: DashboardSnapshot) => void;
}

const QUICK_SAMPLE_TOPICS = [
  { ar: 'قوانين نيوتن للحركة', en: "Newton's Laws of Motion" },
  { ar: 'الحث الكهرومغناطيسي', en: 'Electromagnetic Induction' },
  { ar: 'المعادلة التربيعية والمميز', en: 'Quadratic Equations & Discriminant' },
  { ar: 'الأس الهيدروجيني pH', en: 'pH Scale, Acids & Bases' },
  { ar: 'قانون أوم والكهرباء', en: "Ohm's Law & Circuits" },
  { ar: 'البناء الضوئي', en: 'Photosynthesis Process' },
];

export const InteractiveMindMapPanel: React.FC<InteractiveMindMapPanelProps> = ({
  lang,
  subjects,
  onRefreshSnapshot,
}) => {
  const isAr = lang === 'ar';
  const [maps, setMaps] = useState<MindMapItem[]>([]);
  const [materials, setMaterials] = useState<MaterialItem[]>([]);
  const [activeMap, setActiveMap] = useState<MindMapItem | null>(null);
  const [loading, setLoading] = useState(true);

  const [topicTitle, setTopicTitle] = useState('');
  const [sourceNotes, setSourceNotes] = useState('');
  const [showNotesBox, setShowNotesBox] = useState(false);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(subjects[0]?.id ? String(subjects[0].id) : '');
  const [selectedMaterialId, setSelectedMaterialId] = useState<string>('');
  const [generating, setGenerating] = useState(false);
  const [savingEdits, setSavingEdits] = useState(false);

  const [newBranchTitle, setNewBranchTitle] = useState('');
  const [newChildInputs, setNewChildInputs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [mapsRes, matsRes] = await Promise.all([
        apiRequest<{ mindMaps: MindMapItem[] }>('/api/creative/mind-maps'),
        apiRequest<{ materials: MaterialItem[] }>('/api/materials').catch(() => ({ materials: [] })),
      ]);
      const loaded = mapsRes.mindMaps || [];
      setMaps(loaded);
      setMaterials(matsRes.materials || []);
      if (loaded.length > 0 && !activeMap) {
        setActiveMap(loaded[0]);
      }
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const generateMapWithTopic = async (overrideTopic?: string) => {
    const finalTopic = (overrideTopic ?? topicTitle).trim();
    if ((!finalTopic && !selectedMaterialId) || generating) return;
    setGenerating(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        mindMap: MindMapItem;
        xpAwarded: number;
        snapshot?: DashboardSnapshot;
      }>('/api/creative/mind-maps/generate', {
        method: 'POST',
        body: JSON.stringify({
          topicTitle: finalTopic,
          sourceNotes: sourceNotes.trim(),
          subjectId: selectedSubjectId ? Number(selectedSubjectId) : null,
          materialId: selectedMaterialId ? Number(selectedMaterialId) : null,
          language: lang,
        }),
      });
      setMaps((prev) => [res.mindMap, ...prev]);
      setActiveMap(res.mindMap);
      if (!overrideTopic) {
        setTopicTitle('');
        setSourceNotes('');
      }
      if (res.snapshot && onRefreshSnapshot) onRefreshSnapshot(res.snapshot);
      setFeedback(
        isAr
          ? `🗺️ تم رسم الخريطة الذهنية بنجاح (+${res.xpAwarded} XP)! تقدر تضيف فروع أو تعدّل أي نقطة تحت.`
          : `🗺️ Visual Mind Map built (+${res.xpAwarded} XP)! Edit or add branches below.`
      );
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    void generateMapWithTopic();
  };

  const handleAddBranch = () => {
    if (!activeMap || !newBranchTitle.trim()) return;
    const palette = ['#8B5CF6', '#06B6D4', '#EC4899', '#10B981', '#F59E0B', '#38BDF8'];
    const branch: MindMapBranch = {
      id: `b_${Date.now()}`,
      title: newBranchTitle.trim(),
      color: palette[activeMap.nodes.branches.length % palette.length],
      children: [],
    };
    const updated: MindMapItem = {
      ...activeMap,
      nodes: {
        ...activeMap.nodes,
        branches: [...activeMap.nodes.branches, branch],
      },
    };
    setActiveMap(updated);
    setNewBranchTitle('');
  };

  const handleAddChildNode = (branchId: string) => {
    if (!activeMap) return;
    const text = (newChildInputs[branchId] || '').trim();
    if (!text) return;
    const updated: MindMapItem = {
      ...activeMap,
      nodes: {
        ...activeMap.nodes,
        branches: activeMap.nodes.branches.map((b) =>
          b.id === branchId ? { ...b, children: [...b.children, text] } : b
        ),
      },
    };
    setActiveMap(updated);
    setNewChildInputs((prev) => ({ ...prev, [branchId]: '' }));
  };

  const handleRemoveChild = (branchId: string, childIdx: number) => {
    if (!activeMap) return;
    const updated: MindMapItem = {
      ...activeMap,
      nodes: {
        ...activeMap.nodes,
        branches: activeMap.nodes.branches.map((b) =>
          b.id === branchId ? { ...b, children: b.children.filter((_, i) => i !== childIdx) } : b
        ),
      },
    };
    setActiveMap(updated);
  };

  const handleSaveChanges = async () => {
    if (!activeMap || savingEdits) return;
    setSavingEdits(true);
    setError(null);
    try {
      await apiRequest(`/api/creative/mind-maps/${activeMap.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: activeMap.title,
          nodes: activeMap.nodes,
        }),
      });
      setMaps((prev) => prev.map((m) => (m.id === activeMap.id ? activeMap : m)));
      setFeedback(isAr ? 'تم حفظ تعديلات الخريطة الذهنية بنجاح ✓' : 'Mind map edits saved ✓');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSavingEdits(false);
    }
  };

  const handleDeleteMap = async (id: number) => {
    try {
      await apiRequest(`/api/creative/mind-maps/${id}`, { method: 'DELETE' });
      const remaining = maps.filter((m) => m.id !== id);
      setMaps(remaining);
      if (activeMap?.id === id) setActiveMap(remaining[0] || null);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  return (
    <div className="space-y-5">
      {/* How It Works Clear Explainer */}
      <div className="rounded-3xl bg-gradient-to-r from-[#1E1654]/95 to-[#13294B]/90 border border-cyan-300/25 p-4 flex items-start gap-3 text-xs text-indigo-100">
        <Info className="w-5 h-5 text-cyan-300 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <div className="font-extrabold text-white">
            {isAr ? 'بتتبني الخريطة الذهنية بناءً على إيه؟' : 'How Your Mind Map Is Built'}
          </div>
          <p className="text-indigo-200/90 leading-relaxed">
            {isAr
              ? 'يستخدم الذكاء الاصطناعي الحقيقي لتحليل (1) ملفك المرفوع، أو (2) نص الدرس الذي تلصقه، أو (3) اسم الموضوع مباشرةً لإنشاء فروع منظمة، ويمكنك بعدها تعديل أو إضافة أي فرع يدوياً وحفظه.'
              : 'Uses real AI to structure branches from (1) your uploaded material, (2) pasted lesson notes, or (3) your topic title—then lets you freely add, remove, and save branches manually.'}
          </p>
        </div>
      </div>

      {/* Generator Bar */}
      <form
        onSubmit={handleGenerate}
        className="rounded-3xl bg-[#181343]/95 border border-violet-300/25 p-5 shadow-xl space-y-3.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitBranch className="w-5 h-5 text-cyan-300" />
            <h2 className="font-display text-base sm:text-lg font-extrabold text-white">
              {isAr ? 'اصنع خريطتك الذهنية البصرية' : 'Build Your Visual Mind Map'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowNotesBox((v) => !v)}
            className="text-xs font-extrabold text-cyan-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>
              {showNotesBox
                ? isAr
                  ? 'إخفاء خانة لصق الدرس'
                  : 'Hide Lesson Text Box'
                : isAr
                  ? '+ الصق نص الدرس أو ملخصك هنا (بدل رفع ملف)'
                  : '+ Paste Lesson Notes Directly'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
          <input
            type="text"
            value={topicTitle}
            onChange={(e) => setTopicTitle(e.target.value)}
            placeholder={isAr ? 'اكتب اسم الدرس (مثال: قوانين نيوتن، الحث، المعادلة التربيعية)...' : 'Enter lesson title...'}
            className="md:col-span-5 px-3.5 py-2.5 rounded-xl bg-[#0D0A2B] border border-white/15 text-xs sm:text-sm text-white placeholder:text-indigo-300/50"
          />

          <select
            value={selectedSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
            className="md:col-span-2 px-3 py-2.5 rounded-xl bg-[#0D0A2B] border border-white/15 text-xs text-white"
          >
            <option value="">{isAr ? 'المادة (اختياري)' : 'Subject'}</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {isAr ? s.name_ar || s.name : s.name}
              </option>
            ))}
          </select>

          <select
            value={selectedMaterialId}
            onChange={(e) => setSelectedMaterialId(e.target.value)}
            className="md:col-span-3 px-3 py-2.5 rounded-xl bg-[#0D0A2B] border border-white/15 text-xs text-white"
          >
            <option value="">{isAr ? 'من ملفاتي المرفوعة (اختياري)' : 'From uploaded file (optional)'}</option>
            {materials.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>

          <button
            type="submit"
            disabled={generating || (!topicTitle.trim() && !selectedMaterialId)}
            className="md:col-span-2 min-h-[42px] rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] hover:brightness-110 text-xs font-extrabold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            <span>{isAr ? 'ارسم الخريطة' : 'Build Map'}</span>
          </button>
        </div>

        {showNotesBox && (
          <textarea
            rows={4}
            value={sourceNotes}
            onChange={(e) => setSourceNotes(e.target.value)}
            placeholder={
              isAr
                ? 'الصق هنا نقاط الدرس أو القوانين أو الملخص اللي عايز تطلّع منه الخريطة الذهنية (مثال: تعريف القانون: ... — العوامل: ... — ملاحظة: ...) '
                : 'Paste your lesson paragraphs or bullet points here to turn them into real map branches...'
            }
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#0D0A2B] border border-cyan-300/30 text-xs sm:text-sm text-white placeholder:text-indigo-300/50 resize-none"
          />
        )}

        {/* Quick Click-to-Try Real Lesson Samples */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-[11px] font-bold text-indigo-200/80 me-1">
            {isAr ? 'جرّب خريطة علمية جاهزة بضغطة:' : 'Quick real examples:'}
          </span>
          {QUICK_SAMPLE_TOPICS.map((sample) => (
            <button
              key={sample.en}
              type="button"
              disabled={generating}
              onClick={() => void generateMapWithTopic(isAr ? sample.ar : sample.en)}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-cyan-500/25 border border-white/10 hover:border-cyan-300/40 text-[11px] font-bold text-cyan-100 cursor-pointer transition-all"
            >
              {isAr ? sample.ar : sample.en}
            </button>
          ))}
        </div>
      </form>

      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {feedback && (
        <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-xs font-bold text-emerald-100 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Saved Maps Sidebar */}
        <div className="lg:col-span-3 rounded-3xl bg-[#16113D]/95 border border-violet-300/20 p-4 space-y-2.5">
          <div className="text-xs font-extrabold text-indigo-100 flex items-center justify-between">
            <span>{isAr ? 'خرائطك المحفوظة' : 'Saved Mind Maps'}</span>
            <span className="font-mono text-cyan-300">{maps.length}</span>
          </div>

          {loading ? (
            <div className="py-6 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-cyan-300" />
            </div>
          ) : maps.length === 0 ? (
            <p className="text-xs text-indigo-200/75 py-3">
              {isAr ? 'اختر مثالاً سريعاً فوق أو الصق نص درسك لرسم أول خريطة.' : 'Pick a quick example above or paste notes to build your first map.'}
            </p>
          ) : (
            <div className="space-y-2 max-h-[380px] overflow-y-auto">
              {maps.map((m) => (
                <div
                  key={m.id}
                  className={`p-3 rounded-2xl border flex items-center justify-between gap-2 transition-all ${
                    activeMap?.id === m.id
                      ? 'bg-violet-600/30 border-cyan-300 text-white'
                      : 'bg-[#100C2E] border-white/10 text-indigo-200 hover:border-violet-400/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveMap(m)}
                    className="min-w-0 flex-1 text-start cursor-pointer"
                  >
                    <div className="text-xs font-bold truncate">{m.title}</div>
                    <div className="text-[10.5px] opacity-75 truncate">
                      {m.nodes.branches.length} {isAr ? 'فروع' : 'branches'}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteMap(m.id)}
                    className="p-1.5 rounded-lg hover:bg-rose-500/20 text-indigo-300 hover:text-rose-300 cursor-pointer shrink-0"
                    aria-label="Delete map"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Visual Connected Mind-Map Canvas */}
        <div className="lg:col-span-9 rounded-3xl bg-gradient-to-br from-[#130E3B] via-[#1B1554] to-[#0E0B2D] border border-violet-300/30 p-5 sm:p-6 shadow-2xl space-y-4">
          {!activeMap ? (
            <div className="py-16 text-center space-y-3">
              <GitBranch className="w-12 h-12 text-cyan-300/60 mx-auto" />
              <div className="font-display text-lg font-extrabold text-white">
                {isAr ? 'جرّب أحد الأمثلة العلمية الجاهزة فوق!' : 'Try a Quick STEM Mind Map Above!'}
              </div>
              <p className="text-xs text-indigo-200/80 max-w-md mx-auto">
                {isAr
                  ? 'اضغط على "قوانين نيوتن للحركة" أو "الحث الكهرومغناطيسي" فوق، أو الصق فقرة من مذكرتك لترى الخريطة متصلة بالكامل.'
                  : 'Click one of the built-in topics above or paste your own notes to see the full visual map.'}
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
                <div className="min-w-0 space-y-1">
                  <div className="text-[11px] font-bold text-cyan-300">
                    {activeMap.subjectNameAr || activeMap.subjectName || (isAr ? 'خريطة بصرية' : 'Concept Canvas')}
                  </div>
                  <h3 className="font-display text-lg sm:text-xl font-extrabold text-white truncate">
                    {activeMap.nodes.center || activeMap.title}
                  </h3>
                  {activeMap.nodes.sourceBasis && (
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-300/30 text-[11px] font-bold text-cyan-100">
                      <Info className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {isAr ? `بناءً على: ${activeMap.nodes.sourceBasis}` : `Source: ${activeMap.nodes.sourceBasis}`}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newBranchTitle}
                      onChange={(e) => setNewBranchTitle(e.target.value)}
                      placeholder={isAr ? 'أضف فرع رئيسي...' : 'New branch...'}
                      className="px-3 py-1.5 rounded-xl bg-[#0C0926] border border-white/15 text-xs text-white w-36 sm:w-44"
                    />
                    <button
                      type="button"
                      onClick={handleAddBranch}
                      disabled={!newBranchTitle.trim()}
                      className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer disabled:opacity-45"
                      title={isAr ? 'إضافة فرع' : 'Add branch'}
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={savingEdits}
                    onClick={handleSaveChanges}
                    className="px-4 min-h-[38px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {savingEdits ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>{isAr ? 'حفظ التعديلات' : 'Save Map'}</span>
                  </button>
                </div>
              </div>

              {/* Central Concept Hub + SVG Curved Tree Connectors */}
              <div className="flex flex-col items-center">
                <div className="px-6 py-3.5 rounded-2xl bg-gradient-to-r from-[#7C3AED] via-[#6366F1] to-[#06B6D4] border-2 border-white/45 shadow-[0_0_28px_rgba(124,58,237,0.55)] text-center">
                  <div className="text-[10px] font-bold text-indigo-100 uppercase tracking-wider">
                    {isAr ? 'الفكرة المحورية' : 'Central Concept'}
                  </div>
                  <div className="font-display text-base sm:text-lg font-extrabold text-white">
                    {activeMap.nodes.center || activeMap.title}
                  </div>
                </div>

                {/* SVG Branching Wires connecting Center to Grid Cards */}
                <svg viewBox="0 0 400 44" className="w-full max-w-[560px] h-9 hidden md:block" preserveAspectRatio="none">
                  <path d="M 200 0 C 200 24, 95 16, 95 44" fill="none" stroke="#8B5CF6" strokeWidth="2.2" opacity="0.8" />
                  <path d="M 200 0 C 200 24, 305 16, 305 44" fill="none" stroke="#06B6D4" strokeWidth="2.2" opacity="0.8" />
                  <circle cx="200" cy="4" r="3.5" fill="#F8FAFC" />
                  <circle cx="95" cy="41" r="3" fill="#8B5CF6" />
                  <circle cx="305" cy="41" r="3" fill="#06B6D4" />
                </svg>
              </div>

              {/* Color-Coded Radial Branch Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {activeMap.nodes.branches.map((branch, idx) => (
                  <div
                    key={branch.id}
                    className="rounded-2xl bg-[#100C30]/95 border-2 p-4 space-y-3 shadow-lg"
                    style={{ borderColor: `${branch.color}80` }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-3.5 h-3.5 rounded-full shrink-0"
                          style={{ backgroundColor: branch.color, boxShadow: `0 0 12px ${branch.color}` }}
                        />
                        <h4 className="font-display text-sm font-extrabold text-white truncate">
                          {idx + 1}. {branch.title}
                        </h4>
                      </div>
                      <span className="text-[10.5px] font-mono text-indigo-300">{branch.children.length}</span>
                    </div>

                    <div className="space-y-1.5 ps-3 border-s-2" style={{ borderColor: `${branch.color}66` }}>
                      {branch.children.map((child, cIdx) => (
                        <div
                          key={cIdx}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-indigo-50"
                        >
                          <span className="leading-snug">{child}</span>
                          <button
                            type="button"
                            onClick={() => handleRemoveChild(branch.id, cIdx)}
                            className="text-indigo-300/60 hover:text-rose-300 text-xs cursor-pointer shrink-0"
                            aria-label="Remove note"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5 pt-1">
                      <input
                        type="text"
                        value={newChildInputs[branch.id] || ''}
                        onChange={(e) =>
                          setNewChildInputs((prev) => ({ ...prev, [branch.id]: e.target.value }))
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddChildNode(branch.id);
                          }
                        }}
                        placeholder={isAr ? 'أضف ملاحظة أو قانون هنا...' : 'Add sub-note...'}
                        className="flex-1 px-3 py-1.5 rounded-xl bg-[#0A0720] border border-white/10 text-xs text-white placeholder:text-indigo-300/45"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddChildNode(branch.id)}
                        className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
