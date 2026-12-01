import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Brain,
  CheckCircle2,
  Flame,
  Globe,
  Layers,
  Lightbulb,
  Loader2,
  Menu,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../api';
import { playSfx } from '../utils/soundEngine';
import { SpeakAiButton } from './SpeakAiButton';
import { SoundControlsPill } from './SoundControlsPill';
import {
  DashboardSnapshot,
  FlashcardDeckItem,
  FlashcardStats,
  Language,
  NavSection,
  SubjectItem,
  WeaknessItem,
} from '../types';

interface FlashcardsViewProps {
  lang: Language;
  snapshot: DashboardSnapshot;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  onNavigate: (nav: NavSection) => void;
  onToggleLang: () => void;
  onOpenMobileMenu: () => void;
  onBuddyEvent: (msgEn: string, msgAr: string) => void;
}

interface FlashcardMaterialOpt {
  id: number;
  title: string;
  subject_id: number | null;
}

export const FlashcardsView: React.FC<FlashcardsViewProps> = ({
  lang,
  snapshot,
  onRefreshSnapshot,
  onNavigate,
  onToggleLang,
  onOpenMobileMenu,
  onBuddyEvent,
}) => {
  const isAr = lang === 'ar';

  const [cards, setCards] = useState<FlashcardDeckItem[]>([]);
  const [stats, setStats] = useState<FlashcardStats>({
    total: 0,
    dueNow: 0,
    masteredCount: 0,
    accuracyPct: 0,
  });
  const [subjects, setSubjects] = useState<SubjectItem[]>(snapshot.subjects || []);
  const [materials, setMaterials] = useState<FlashcardMaterialOpt[]>([]);
  const [weaknesses, setWeaknesses] = useState<WeaknessItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [dueOnly, setDueOnly] = useState(false);
  const [activeTab, setActiveTab] = useState<'review' | 'manage'>('review');

  // Review state
  const [reviewIdx, setReviewIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);

  // Generator state
  const [genMode, setGenMode] = useState<'topic' | 'material' | 'weakness'>('topic');
  const [genSubjectId, setGenSubjectId] = useState<string>(
    snapshot.subjects?.[0]?.id ? String(snapshot.subjects[0].id) : ''
  );
  const [genMaterialId, setGenMaterialId] = useState<string>('');
  const [genWeaknessId, setGenWeaknessId] = useState<string>('');
  const [genTopic, setGenTopic] = useState('');
  const [genCount, setGenCount] = useState(4);
  const [generating, setGenerating] = useState(false);
  const [importingStarter, setImportingStarter] = useState(false);

  // Manual create state
  const [manSubjectId, setManSubjectId] = useState<string>(
    snapshot.subjects?.[0]?.id ? String(snapshot.subjects[0].id) : ''
  );
  const [manTopic, setManTopic] = useState('');
  const [manFront, setManFront] = useState('');
  const [manBack, setManBack] = useState('');
  const [manHint, setManHint] = useState('');
  const [creatingManual, setCreatingManual] = useState(false);

  const loadDeck = useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (subjectFilter !== 'all') params.set('subjectId', subjectFilter);
      if (dueOnly) params.set('dueOnly', '1');

      const res = await apiRequest<{
        cards: FlashcardDeckItem[];
        stats: FlashcardStats;
        subjects: SubjectItem[];
        materials: FlashcardMaterialOpt[];
        weaknesses: WeaknessItem[];
      }>(`/api/flashcards${params.toString() ? `?${params.toString()}` : ''}`);

      setCards(res.cards || []);
      setStats(res.stats || { total: 0, dueNow: 0, masteredCount: 0, accuracyPct: 0 });
      if (res.subjects?.length) setSubjects(res.subjects);
      setMaterials(res.materials || []);
      setWeaknesses(res.weaknesses || []);
      setReviewIdx(0);
      setFlipped(false);
      setShowHint(false);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  }, [subjectFilter, dueOnly, lang]);

  useEffect(() => {
    loadDeck();
  }, [loadDeck]);

  const reviewQueue = useMemo(() => {
    const dueCards = cards.filter((c) => c.is_due);
    return dueCards.length > 0 ? dueCards : cards;
  }, [cards]);

  const currentCard = reviewQueue[reviewIdx] || reviewQueue[0] || null;

  const handleRateCard = async (rating: 'again' | 'hard' | 'good' | 'easy') => {
    if (!currentCard || submittingReview) return;
    setSubmittingReview(true);
    setError(null);
    try {
      const res = await apiRequest<{
        card: FlashcardDeckItem;
        stats: FlashcardStats;
        nextIntervalDays: number;
        snapshot: DashboardSnapshot;
      }>(`/api/flashcards/${currentCard.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ rating }),
      });

      setStats(res.stats);
      onRefreshSnapshot(res.snapshot);
      playSfx(rating === 'again' ? 'wrong' : rating === 'easy' || rating === 'good' ? 'xp' : 'success');
      setCards((prev) => prev.map((c) => (c.id === currentCard.id ? res.card || c : c)));
      setFlipped(false);
      setShowHint(false);
      setReviewIdx((idx) => (reviewQueue.length > 1 ? (idx + 1) % reviewQueue.length : 0));
      setStatusMsg(
        isAr
          ? `تم حفظ التقييم — المراجعة القادمة بعد ${res.nextIntervalDays} ${res.nextIntervalDays === 1 ? 'يوم' : 'أيام'}${rating !== 'again' ? ' (+5 XP)' : ''}`
          : `Saved review — Next interval: ${res.nextIntervalDays} day${res.nextIntervalDays === 1 ? '' : 's'}${rating !== 'again' ? ' (+5 XP)' : ''}`
      );
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleGenerateCards = async (e: React.FormEvent) => {
    e.preventDefault();
    if (genMode === 'topic' && genTopic.trim().length < 2) {
      setError(
        isAr
          ? 'اكتب اسم الدرس أو المفهوم أولاً (حرفين على الأقل) لتوليد البطاقات.'
          : 'Please enter a lesson or topic name (at least 2 characters) first.'
      );
      return;
    }
    setGenerating(true);
    setError(null);
    setStatusMsg(null);
    try {
      const payload: Record<string, unknown> = {
        count: genCount,
        language: lang,
      };
      if (genMode === 'material' && genMaterialId) payload.materialId = Number(genMaterialId);
      else if (genMode === 'weakness' && genWeaknessId) payload.weaknessId = Number(genWeaknessId);
      else {
        if (genSubjectId) payload.subjectId = Number(genSubjectId);
        payload.topicName = genTopic.trim();
      }

      const res = await apiRequest<{
        createdCount: number;
        cards: FlashcardDeckItem[];
        stats: FlashcardStats;
      }>('/api/flashcards/generate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setGenTopic('');
      await loadDeck();
      setActiveTab('review');
      setStatusMsg(
        isAr
          ? `تم توليد ${res.createdCount} بطاقات مراجعة جديدة بنجاح!`
          : `Generated ${res.createdCount} new spaced-repetition flashcards!`
      );
      onBuddyEvent(
        `Created ${res.createdCount} smart flashcards to strengthen memory.`,
        `تم إنشاء ${res.createdCount} بطاقات مراجعة ذكية لتثبيت معلوماتك.`
      );
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setGenerating(false);
    }
  };

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manFront.trim() || !manBack.trim()) return;
    setCreatingManual(true);
    setError(null);
    try {
      await apiRequest('/api/flashcards', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: manSubjectId ? Number(manSubjectId) : null,
          topicName: manTopic.trim() || 'General',
          front: manFront.trim(),
          back: manBack.trim(),
          hint: manHint.trim(),
        }),
      });
      setManFront('');
      setManBack('');
      setManHint('');
      setManTopic('');
      await loadDeck();
      setStatusMsg(isAr ? 'تمت إضافة البطاقة إلى مجموعتك.' : 'Flashcard added to your deck.');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setCreatingManual(false);
    }
  };

  const handleDeleteCard = async (cardId: number) => {
    setError(null);
    try {
      await apiRequest(`/api/flashcards/${cardId}`, { method: 'DELETE' });
      await loadDeck();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleImportStarterPack = async () => {
    setImportingStarter(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{
        createdCount?: number;
        added?: number;
        cards: FlashcardDeckItem[];
        stats: FlashcardStats;
        snapshot: DashboardSnapshot;
      }>('/api/flashcards/starter-pack', {
        method: 'POST',
        body: JSON.stringify({ stream: snapshot.profile.thanawiya_stream || 'general' }),
      });
      const count = res.createdCount ?? res.added ?? 0;
      setCards(res.cards || []);
      setStats(res.stats);
      onRefreshSnapshot(res.snapshot);
      setActiveTab('review');
      playSfx('xp');
      setStatusMsg(
        count > 0
          ? isAr
            ? `تمت إضافة ${count} بطاقة مراجعة جاهزة لمسارك!`
            : `Loaded ${count} starter flashcards for your track!`
          : isAr
          ? 'بطاقات المراجعة الجاهزة لمسارك موجودة بالفعل في مجموعتك!'
          : 'Starter revision flashcards are already in your deck!'
      );
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setImportingStarter(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full text-white relative overflow-x-hidden"
      style={{
        background:
          'radial-gradient(880px 440px at 78% 8%, rgba(139, 92, 246, 0.24), transparent), radial-gradient(640px 380px at 14% 26%, rgba(6, 182, 212, 0.14), transparent), linear-gradient(155deg, #0D0A2B 0%, #191348 52%, #100C33 100%)',
      }}
    >
      <div className="relative z-10 max-w-[1380px] mx-auto px-3.5 sm:px-6 py-4 space-y-5">
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="sm:hidden p-2 rounded-xl bg-white/10 text-white cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#8B5CF6] to-[#06B6D4] flex items-center justify-center shadow-[0_0_22px_rgba(139,92,246,0.45)]">
              <Layers className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white">
                {isAr ? 'بطاقات المراجعة الذكية (SRS)' : 'Smart Flashcards · Spaced Repetition'}
              </h1>
              <p className="text-xs text-indigo-200/80">
                {isAr
                  ? 'مراجعة ذكية بخوارزمية التباعد الزمني SM-2 — ولّد بطاقات من ملفاتك أو نقاط ضعفك.'
                  : 'Master concepts faster with SM-2 spaced repetition — generate cards from your materials or weak spots.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={importingStarter}
              onClick={handleImportStarterPack}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-teal-500 hover:brightness-110 text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {importingStarter
                  ? isAr
                    ? 'جاري الإضافة...'
                    : 'Loading...'
                  : snapshot.profile.system_code === 'applied_tech'
                  ? isAr
                    ? 'حزمة بطاقات التخصص العملي'
                    : 'Applied Tech Starter Deck'
                  : snapshot.profile.system_code === 'thanawiya'
                  ? isAr
                    ? 'حزمة المراجعة النهائية الجاهزة'
                    : 'Thanawiya Starter Deck'
                  : isAr
                  ? 'حزمة بطاقات المراجعة الأساسية'
                  : 'Academic Starter Deck'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab(activeTab === 'review' ? 'manage' : 'review')}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              {activeTab === 'review' ? <Plus className="w-3.5 h-3.5" /> : <Brain className="w-3.5 h-3.5" />}
              <span>
                {activeTab === 'review'
                  ? isAr
                    ? 'إضافة / توليد بطاقات'
                    : 'Generate & Manage'
                  : isAr
                  ? 'ابدأ المراجعة'
                  : 'Review Queue'}
              </span>
            </button>
            <button
              type="button"
              onClick={onToggleLang}
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-indigo-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isAr ? 'English' : 'العربية'}</span>
            </button>
            <SoundControlsPill lang={lang} />
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-indigo-100 cursor-pointer"
              aria-label="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="rounded-2xl bg-[#181343]/90 border border-violet-300/25 p-4 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold text-indigo-200/80">{isAr ? 'إجمالي البطاقات' : 'Total Cards'}</div>
              <div className="font-display text-2xl font-black text-white tabular-nums mt-0.5">{stats.total}</div>
            </div>
            <div className="w-9 h-9 rounded-xl bg-violet-500/20 flex items-center justify-center text-violet-300">
              <Layers className="w-4 h-4" />
            </div>
          </div>

          <div className="rounded-2xl bg-[#181343]/90 border border-cyan-400/25 p-4 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold text-cyan-200/85">{isAr ? 'مستحقة للمراجعة' : 'Due for Review'}</div>
              <div className="font-display text-2xl font-black text-cyan-300 tabular-nums mt-0.5">{stats.dueNow}</div>
            </div>
            <div className="w-9 h-9 rounded-xl bg-cyan-500/20 flex items-center justify-center text-cyan-300">
              <Flame className="w-4 h-4" />
            </div>
          </div>

          <div className="rounded-2xl bg-[#181343]/90 border border-emerald-400/25 p-4 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold text-emerald-200/85">{isAr ? 'بطاقات متقنة' : 'Mastered'}</div>
              <div className="font-display text-2xl font-black text-emerald-300 tabular-nums mt-0.5">{stats.masteredCount}</div>
            </div>
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 flex items-center justify-center text-emerald-300">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>

          <div className="rounded-2xl bg-[#181343]/90 border border-amber-400/25 p-4 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-semibold text-amber-200/85">{isAr ? 'دقة التذكر' : 'Recall Accuracy'}</div>
              <div className="font-display text-2xl font-black text-amber-300 tabular-nums mt-0.5">{stats.accuracyPct}%</div>
            </div>
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 flex items-center justify-center text-amber-300">
              <Sparkles className="w-4 h-4" />
            </div>
          </div>
        </div>

        {/* Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#16113D]/85 border border-white/10 p-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('review')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                activeTab === 'review' ? 'bg-violet-600 text-white' : 'bg-white/5 text-indigo-200 hover:bg-white/10'
              }`}
            >
              {isAr ? 'جلسة المراجعة' : 'Study Session'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('manage')}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                activeTab === 'manage' ? 'bg-violet-600 text-white' : 'bg-white/5 text-indigo-200 hover:bg-white/10'
              }`}
            >
              {isAr ? 'توليد وإدارة البطاقات' : 'Create & AI Deck Builder'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="px-3 py-2 rounded-xl bg-[#0D0A28] border border-white/15 text-xs text-white"
            >
              <option value="all">{isAr ? 'كل المواد' : 'All Subjects'}</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {isAr ? s.name_ar || s.name : s.name}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-2 text-xs text-indigo-100 cursor-pointer px-3 py-2 rounded-xl bg-[#0D0A28] border border-white/10">
              <input
                type="checkbox"
                checked={dueOnly}
                onChange={(e) => setDueOnly(e.target.checked)}
                className="accent-cyan-400"
              />
              <span>{isAr ? 'المستحقة فقط' : 'Due Only'}</span>
            </label>
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {statusMsg && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-xs text-emerald-100 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {loading ? (
          <div className="py-16 flex items-center justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-violet-300" />
          </div>
        ) : activeTab === 'review' ? (
          currentCard ? (
            <div className="max-w-3xl mx-auto space-y-5">
              {/* Queue indicator */}
              <div className="flex items-center justify-between text-xs text-indigo-200/80">
                <span>
                  {isAr
                    ? `البطاقة ${reviewIdx + 1} من ${reviewQueue.length}`
                    : `Card ${reviewIdx + 1} of ${reviewQueue.length}`}
                </span>
                <span className="text-cyan-300 font-semibold">
                  {currentCard.is_due
                    ? isAr
                      ? 'مستحقة للمراجعة الآن'
                      : 'Due for review'
                    : isAr
                    ? `الفاصل الحالي: ${currentCard.interval_days} يوم`
                    : `Current interval: ${currentCard.interval_days}d`}
                </span>
              </div>

              {/* Flip Card */}
              <div
                onClick={() => {
                  setFlipped((f) => !f);
                  playSfx('flip');
                }}
                className="rounded-3xl bg-gradient-to-br from-[#231B5B] via-[#171243] to-[#110C35] border border-violet-300/35 p-6 sm:p-10 min-h-[290px] flex flex-col justify-between shadow-[0_24px_60px_rgba(8,6,30,0.6)] cursor-pointer transition-all hover:border-cyan-300/50"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-cyan-300">
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>
                      {isAr
                        ? currentCard.subject_name_ar || currentCard.subject_name || 'عام'
                        : currentCard.subject_name || 'General'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-violet-200">{currentCard.topic_name}</span>
                  </div>
                  <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    <SpeakAiButton
                      id={`flashcard-${currentCard.id}-${flipped ? 'back' : 'front'}`}
                      text={flipped ? currentCard.back : currentCard.front}
                      lang={lang}
                      compact
                      labelAr="نطق البطاقة"
                      labelEn="Speak"
                    />
                    <span className="text-[11px] font-bold text-indigo-200/80">
                      {flipped ? (isAr ? 'الإجابة' : 'ANSWER') : isAr ? 'السؤال — اضغط للقلب' : 'QUESTION — CLICK TO FLIP'}
                    </span>
                  </div>
                </div>

                <div className="py-6 text-center space-y-4">
                  <div className="font-display text-lg sm:text-2xl font-extrabold text-white leading-relaxed">
                    {flipped ? currentCard.back : currentCard.front}
                  </div>
                  {!flipped && currentCard.hint && (
                    <div>
                      {showHint ? (
                        <div className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-400/30 text-xs text-amber-200">
                          <Lightbulb className="w-3.5 h-3.5 shrink-0" />
                          <span>{currentCard.hint}</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowHint(true);
                          }}
                          className="text-xs font-semibold text-amber-300 hover:text-amber-200 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Lightbulb className="w-3.5 h-3.5" />
                          <span>{isAr ? 'إظهار تلميح' : 'Show Hint'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between text-[11px] text-indigo-300/75 pt-3 border-t border-white/10">
                  <span className="inline-flex items-center gap-1">
                    <RotateCcw className="w-3 h-3" />
                    <span>{isAr ? 'اضغط على البطاقة لقلبها' : 'Click card to flip'}</span>
                  </span>
                  <span className="tabular-nums">
                    {isAr
                      ? `مراجعات سابقة: ${currentCard.total_reviews}`
                      : `Reviews: ${currentCard.total_reviews}`}
                  </span>
                </div>
              </div>

              {/* SM-2 Rating Controls */}
              {flipped ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <button
                    type="button"
                    disabled={submittingReview}
                    onClick={() => handleRateCard('again')}
                    className="p-3 rounded-2xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-center cursor-pointer"
                  >
                    <div className="text-xs font-extrabold text-rose-200">{isAr ? 'نسيتها (أعد)' : 'Again'}</div>
                    <div className="text-[10.5px] text-rose-200/75 mt-0.5">{isAr ? 'غداً (1 يوم)' : '1 day'}</div>
                  </button>
                  <button
                    type="button"
                    disabled={submittingReview}
                    onClick={() => handleRateCard('hard')}
                    className="p-3 rounded-2xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-center cursor-pointer"
                  >
                    <div className="text-xs font-extrabold text-amber-200">{isAr ? 'صعبة (+5 XP)' : 'Hard (+5 XP)'}</div>
                    <div className="text-[10.5px] text-amber-200/75 mt-0.5">{isAr ? 'فترة أقصر' : 'Shorter interval'}</div>
                  </button>
                  <button
                    type="button"
                    disabled={submittingReview}
                    onClick={() => handleRateCard('good')}
                    className="p-3 rounded-2xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-center cursor-pointer"
                  >
                    <div className="text-xs font-extrabold text-cyan-200">{isAr ? 'جيدة (+5 XP)' : 'Good (+5 XP)'}</div>
                    <div className="text-[10.5px] text-cyan-200/75 mt-0.5">{isAr ? 'تباعد قياسي' : 'Standard SM-2'}</div>
                  </button>
                  <button
                    type="button"
                    disabled={submittingReview}
                    onClick={() => handleRateCard('easy')}
                    className="p-3 rounded-2xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-center cursor-pointer"
                  >
                    <div className="text-xs font-extrabold text-emerald-200">{isAr ? 'سهلة جداً (+5 XP)' : 'Easy (+5 XP)'}</div>
                    <div className="text-[10.5px] text-emerald-200/75 mt-0.5">{isAr ? 'فاصل أطول' : 'Boosted interval'}</div>
                  </button>
                </div>
              ) : (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={() => setFlipped(true)}
                    className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs sm:text-sm font-extrabold text-white shadow-lg cursor-pointer"
                  >
                    {isAr ? 'اكشف الإجابة الآن' : 'Show Answer'}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/25 p-10 text-center space-y-4">
              <Layers className="w-10 h-10 text-violet-300 mx-auto" />
              <h2 className="font-display text-lg font-extrabold text-white">
                {isAr ? 'لا توجد بطاقات تطابق التصفية الحالية' : 'No Flashcards Match This Filter'}
              </h2>
              <p className="text-xs text-indigo-200/80 max-w-md mx-auto">
                {isAr
                  ? 'ولّد بطاقات مراجعة فورية بالذكاء الاصطناعي من موادك الدراسية أو أضف بطاقاتك الخاصة.'
                  : 'Generate instant spaced-repetition flashcards from your uploaded materials, weaknesses, or any study topic.'}
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('manage')}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-xs font-extrabold text-white cursor-pointer"
              >
                {isAr ? 'توليد بطاقات الآن' : 'Create or Generate Cards'}
              </button>
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* AI Generator + Manual Form */}
            <div className="lg:col-span-5 space-y-5">
              <form
                onSubmit={handleGenerateCards}
                className="rounded-3xl bg-[#181343]/95 border border-violet-300/30 p-5 space-y-3.5 shadow-xl"
              >
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-cyan-300" />
                  <h2 className="font-display text-sm font-extrabold text-white">
                    {isAr ? 'توليد بطاقات ذكية بالـ AI' : 'AI Flashcard Generator'}
                  </h2>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['topic', isAr ? 'موضوع' : 'Topic'],
                      ['material', isAr ? 'من ملفاتي' : 'Material'],
                      ['weakness', isAr ? 'نقاط ضعفي' : 'Weakness'],
                    ] as const
                  ).map(([mId, mLabel]) => (
                    <button
                      key={mId}
                      type="button"
                      onClick={() => setGenMode(mId)}
                      className={`py-2 rounded-xl text-xs font-bold cursor-pointer ${
                        genMode === mId ? 'bg-violet-600 text-white' : 'bg-[#100C31] text-indigo-200 hover:bg-white/10'
                      }`}
                    >
                      {mLabel}
                    </button>
                  ))}
                </div>

                {genMode === 'topic' && (
                  <>
                    <select
                      value={genSubjectId}
                      onChange={(e) => setGenSubjectId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                    >
                      <option value="">{isAr ? 'اختر المادة' : 'Select Subject'}</option>
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {isAr ? s.name_ar || s.name : s.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={genTopic}
                      onChange={(e) => setGenTopic(e.target.value)}
                      placeholder={isAr ? 'اكتب الدرس أو المفهوم...' : 'Enter lesson or concept...'}
                      className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                    />
                  </>
                )}

                {genMode === 'material' && (
                  <select
                    value={genMaterialId}
                    onChange={(e) => setGenMaterialId(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                  >
                    <option value="">{isAr ? 'اختر ملفاً أو ملخصاً من موادك...' : 'Select a study material...'}</option>
                    {materials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title}
                      </option>
                    ))}
                  </select>
                )}

                {genMode === 'weakness' && (
                  <select
                    value={genWeaknessId}
                    onChange={(e) => setGenWeaknessId(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                  >
                    <option value="">{isAr ? 'اختر نقطة ضعف...' : 'Select a detected weakness...'}</option>
                    {weaknesses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.topic_name} ({w.average_score}%)
                      </option>
                    ))}
                  </select>
                )}

                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs text-indigo-200">{isAr ? 'عدد البطاقات' : 'Card count'}</span>
                  <select
                    value={genCount}
                    onChange={(e) => setGenCount(Number(e.target.value))}
                    className="px-3 py-1.5 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white tabular-nums"
                  >
                    {[3, 4, 5, 6, 8].map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={generating}
                  className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-xs font-extrabold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  <span>{generating ? (isAr ? 'جاري التوليد...' : 'Generating...') : isAr ? 'توليد البطاقات' : 'Generate Flashcards'}</span>
                </button>
              </form>

              <form
                onSubmit={handleCreateManual}
                className="rounded-3xl bg-[#181343]/95 border border-violet-300/25 p-5 space-y-3 shadow-xl"
              >
                <h2 className="font-display text-sm font-extrabold text-white flex items-center gap-2">
                  <Plus className="w-4 h-4 text-violet-300" />
                  <span>{isAr ? 'إضافة بطاقة يدوياً' : 'Create Custom Card'}</span>
                </h2>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={manSubjectId}
                    onChange={(e) => setManSubjectId(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                  >
                    <option value="">{isAr ? 'المادة' : 'Subject'}</option>
                    {subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {isAr ? s.name_ar || s.name : s.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={manTopic}
                    onChange={(e) => setManTopic(e.target.value)}
                    placeholder={isAr ? 'الموضوع' : 'Topic'}
                    className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                  />
                </div>
                <textarea
                  rows={2}
                  required
                  value={manFront}
                  onChange={(e) => setManFront(e.target.value)}
                  placeholder={isAr ? 'السؤال (الوجه الأمامي)...' : 'Question / Prompt (Front)...'}
                  className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                />
                <textarea
                  rows={2}
                  required
                  value={manBack}
                  onChange={(e) => setManBack(e.target.value)}
                  placeholder={isAr ? 'الإجابة (الوجه الخلفي)...' : 'Answer (Back)...'}
                  className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                />
                <input
                  type="text"
                  value={manHint}
                  onChange={(e) => setManHint(e.target.value)}
                  placeholder={isAr ? 'تلميح اختياري...' : 'Optional hint...'}
                  className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                />
                <button
                  type="submit"
                  disabled={creatingManual}
                  className="w-full py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-extrabold text-white cursor-pointer"
                >
                  {creatingManual ? '...' : isAr ? 'حفظ البطاقة' : 'Save Flashcard'}
                </button>
              </form>
            </div>

            {/* Cards Deck Grid */}
            <div className="lg:col-span-7 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-extrabold text-white">
                  {isAr ? `بطاقاتك المحفوظة (${cards.length})` : `Your Flashcards (${cards.length})`}
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {cards.map((card) => (
                  <div
                    key={card.id}
                    className="rounded-2xl bg-[#181343]/90 border border-violet-300/20 p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-cyan-300 truncate">
                          {isAr ? card.subject_name_ar || card.subject_name || 'عام' : card.subject_name || 'General'} · {card.topic_name}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteCard(card.id)}
                          className="text-indigo-300/70 hover:text-rose-300 cursor-pointer"
                          title={isAr ? 'حذف' : 'Delete'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="text-xs font-bold text-white leading-relaxed">{card.front}</div>
                      <div className="text-[11.5px] text-indigo-100/80 border-t border-white/10 pt-1.5 leading-relaxed">
                        {card.back}
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-[10.5px] text-indigo-300/80 tabular-nums">
                      <span>
                        {card.is_due ? (isAr ? 'مستحقة الآن' : 'Due now') : `${isAr ? 'بعد' : 'Interval'} ${card.interval_days}d`}
                      </span>
                      <span>
                        {isAr ? `مراجعات: ${card.total_reviews}` : `Reviews: ${card.total_reviews}`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
