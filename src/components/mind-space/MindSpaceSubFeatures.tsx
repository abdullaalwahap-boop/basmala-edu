import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BookHeart,
  CheckCircle2,
  Edit3,
  Headphones,
  Loader2,
  Lock,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Smile,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import {
  Language,
  MindAmbientSoundItem,
  MindFeatureView,
  MindJournalEntryItem,
  MindJournalPromptItem,
  MindMoodDefItem,
  MindMoodEntryItem,
  MindMoodKey,
  MindMotivationMessageItem,
  MindSpacePreferencesItem,
} from '../../types';
import { ambientAudio, AmbientSoundKey } from './ambientAudio';

// =========================================================================
// 1. MOOD CHECK-IN FULL VIEW
// =========================================================================

interface MoodCheckInFeatureProps {
  lang: Language;
  moodsCatalog: MindMoodDefItem[];
  latestMood: MindMoodEntryItem | null;
  history: MindMoodEntryItem[];
  onMoodSaved: (entry: MindMoodEntryItem, suggestion: MindMoodDefItem, history: MindMoodEntryItem[]) => void;
  onMoodDeleted: (history: MindMoodEntryItem[]) => void;
  onJumpToFeature: (f: MindFeatureView) => void;
}

export const MoodCheckInFeature: React.FC<MoodCheckInFeatureProps> = ({
  lang,
  moodsCatalog,
  latestMood,
  history,
  onMoodSaved,
  onMoodDeleted,
  onJumpToFeature,
}) => {
  const isAr = lang === 'ar';
  const [selectedKey, setSelectedKey] = useState<MindMoodKey>(latestMood?.mood_key || 'okay');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeSuggestion, setActiveSuggestion] = useState<MindMoodDefItem | null>(
    moodsCatalog.find((m) => m.key === latestMood?.mood_key) || null
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await apiRequest<{
        entry: MindMoodEntryItem;
        suggestion: MindMoodDefItem;
        history: MindMoodEntryItem[];
      }>('/api/mind-space-hub/mood', {
        method: 'POST',
        body: JSON.stringify({ moodKey: selectedKey, note: note.trim() }),
      });
      setNote('');
      setActiveSuggestion(res.suggestion);
      onMoodSaved(res.entry, res.suggestion, res.history);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      const res = await apiRequest<{ history: MindMoodEntryItem[] }>(`/api/mind-space-hub/mood/${id}`, {
        method: 'DELETE',
      });
      onMoodDeleted(res.history);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-[#161142]/90 border border-violet-300/25 p-5 sm:p-7 shadow-2xl space-y-5">
        <div className="flex items-center gap-3 pb-3 border-b border-white/10">
          <div className="w-11 h-11 rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center">
            <Smile className="w-6 h-6 text-amber-300" />
          </div>
          <div>
            <h2 className="font-display text-xl font-extrabold text-white">
              {isAr ? 'إنت حاسس بإيه النهارده؟' : 'Mood Check-in'}
            </h2>
            <p className="text-xs text-indigo-200/80">
              {isAr
                ? 'اختياري تماماً وبدون أي تقييم — بس عشان نقترحلك نشاط يريّحك النهارده.'
                : 'Completely optional & private — helps us suggest a relaxing activity.'}
            </p>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {moodsCatalog.map((m) => {
              const active = selectedKey === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setSelectedKey(m.key)}
                  className={`p-3 rounded-2xl border text-center transition-all cursor-pointer ${
                    active
                      ? 'bg-violet-600/45 border-amber-300 shadow-[0_0_20px_rgba(251,191,36,0.28)] scale-[1.02]'
                      : 'bg-[#100C33]/85 border-white/10 hover:border-violet-300/40'
                  }`}
                >
                  <div className="text-2xl mb-1">{m.emoji}</div>
                  <div className="text-xs font-extrabold text-white">{isAr ? m.labelAr : m.labelEn}</div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={250}
              placeholder={isAr ? 'تحب تضيف كلمة بسيطة عن يومك؟ (اختياري)' : 'Optional short note about your vibe...'}
              className="flex-1 px-4 py-2.5 rounded-xl bg-[#0D0A28] border border-white/15 text-xs sm:text-sm text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-violet-400"
            />
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-xs sm:text-sm font-extrabold text-white cursor-pointer shrink-0 disabled:opacity-60"
            >
              {saving ? (isAr ? 'بنحفظ...' : 'Saving...') : isAr ? 'سجّل مزاجك' : 'Save Check-in'}
            </button>
          </div>
        </form>

        {activeSuggestion && (
          <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-violet-600/25 via-indigo-600/20 to-cyan-500/15 border border-violet-300/30 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <div className="text-sm font-extrabold text-amber-200 flex items-center gap-1.5">
                <span>{activeSuggestion.emoji}</span>
                <span>{isAr ? activeSuggestion.toneAr : activeSuggestion.toneEn}</span>
              </div>
              <div className="text-xs font-bold text-white">
                {isAr ? activeSuggestion.suggestionTitleAr : activeSuggestion.suggestionTitleEn}
              </div>
              <p className="text-xs text-indigo-100/85">
                {isAr ? activeSuggestion.suggestionDescAr : activeSuggestion.suggestionDescEn}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onJumpToFeature(activeSuggestion.suggestedFeature)}
              className="px-4 py-2.5 rounded-xl bg-white text-[#1E1B4B] hover:bg-indigo-50 text-xs font-extrabold cursor-pointer shrink-0"
            >
              {isAr ? activeSuggestion.ctaAr : activeSuggestion.ctaEn}
            </button>
          </div>
        )}
      </div>

      {/* Mood Check-in History */}
      <div className="rounded-3xl bg-[#161142]/80 border border-white/10 p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-extrabold text-white">
            {isAr ? 'سجلاتك الخاصة السابقة' : 'Your Past Check-ins'}
          </h3>
          <span className="text-xs text-indigo-300/75 tabular-nums">{history.length}</span>
        </div>
        {history.length === 0 ? (
          <p className="text-xs text-indigo-200/70 py-3">
            {isAr ? 'لسه مسجلتش مزاجك. تقدر تختار أي شعور فوق وقت ما تحب.' : 'No mood check-ins saved yet.'}
          </p>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {history.map((h) => {
              const def = moodsCatalog.find((m) => m.key === h.mood_key);
              return (
                <div
                  key={h.id}
                  className="p-3 rounded-2xl bg-[#100C33] border border-white/10 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-xl shrink-0">{def?.emoji || '🙂'}</span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">
                        {isAr ? def?.labelAr || h.mood_key : def?.labelEn || h.mood_key}
                      </div>
                      {h.note && <p className="text-xs text-indigo-200/80 truncate">{h.note}</p>}
                      <div className="text-[10.5px] text-indigo-300/65 tabular-nums">{h.created_at.slice(0, 16)}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(h.id)}
                    className="p-2 rounded-lg text-indigo-300/70 hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                    aria-label="Delete mood entry"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

// =========================================================================
// 2. MY JOURNAL PRIVATE SPACE
// =========================================================================

interface MyJournalFeatureProps {
  lang: Language;
  prompts: MindJournalPromptItem[];
  onJournalMutated: () => void;
}

export const MyJournalFeature: React.FC<MyJournalFeatureProps> = ({ lang, prompts, onJournalMutated }) => {
  const isAr = lang === 'ar';
  const [entries, setEntries] = useState<MindJournalEntryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [promptUsed, setPromptUsed] = useState('');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);

  const loadJournal = useCallback(async () => {
    try {
      const res = await apiRequest<{ entries: MindJournalEntryItem[] }>('/api/mind-space-hub/journal');
      setEntries(res.entries || []);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    loadJournal();
  }, [loadJournal]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim()) return;
    setSaving(true);
    setError(null);
    try {
      if (editingId) {
        const res = await apiRequest<{ entry: MindJournalEntryItem }>(`/api/mind-space-hub/journal/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({ title: title.trim(), content: content.trim() }),
        });
        setEntries((prev) => prev.map((it) => (it.id === editingId ? res.entry : it)));
        setEditingId(null);
      } else {
        const res = await apiRequest<{ entry: MindJournalEntryItem }>('/api/mind-space-hub/journal', {
          method: 'POST',
          body: JSON.stringify({
            title: title.trim(),
            promptUsed: promptUsed.trim(),
            content: content.trim(),
          }),
        });
        setEntries((prev) => [res.entry, ...prev]);
        onJournalMutated();
      }
      setTitle('');
      setPromptUsed('');
      setContent('');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiRequest(`/api/mind-space-hub/journal/${id}`, { method: 'DELETE' });
      setEntries((prev) => prev.filter((e) => e.id !== id));
      if (editingId === id) {
        setEditingId(null);
        setTitle('');
        setContent('');
      }
      onJournalMutated();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Write Area */}
      <div className="lg:col-span-7 rounded-3xl bg-[#161142]/90 border border-cyan-300/25 p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-cyan-500/20 border border-cyan-300/40 flex items-center justify-center">
              <BookHeart className="w-5 h-5 text-cyan-200" />
            </div>
            <div>
              <h2 className="font-display text-lg font-extrabold text-white">
                {isAr ? 'My Journal · مفكرتك الخاصة' : 'My Journal'}
              </h2>
              <p className="text-[11px] text-cyan-200/85 inline-flex items-center gap-1">
                <Lock className="w-3 h-3" />
                <span>{isAr ? 'مساحتك الخاصة — محدش غيرك بيشوفها' : 'Private personal space — only visible to you'}</span>
              </p>
            </div>
          </div>

          {editingId && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setTitle('');
                setContent('');
              }}
              className="px-3 py-1.5 rounded-xl bg-white/10 text-xs font-bold text-white cursor-pointer"
            >
              {isAr ? 'إلغاء التعديل' : 'Cancel Edit'}
            </button>
          )}
        </div>

        {/* Clickable rotated writing prompts */}
        {!editingId && prompts.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-indigo-200/80">
              {isAr ? 'أفكار بسيطة تساعدك تبدأ (اختياري):' : 'Optional writing prompts:'}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {prompts.slice(0, 4).map((p) => {
                const label = isAr ? p.textAr : p.textEn;
                const active = promptUsed === label;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => setPromptUsed(active ? '' : label)}
                    className={`px-3 py-1.5 rounded-xl border text-[11px] font-semibold cursor-pointer transition-colors ${
                      active
                        ? 'bg-cyan-500/25 border-cyan-300 text-cyan-100'
                        : 'bg-[#100C33] border-white/10 text-indigo-200 hover:border-cyan-300/40'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100">{error}</div>
        )}

        <form onSubmit={handleSave} className="space-y-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={140}
            placeholder={isAr ? 'عنوان بسيط لتدوينتك (اختياري)' : 'Short title (optional)'}
            className="w-full px-4 py-2.5 rounded-xl bg-[#0D0A28] border border-white/15 text-xs sm:text-sm text-white placeholder:text-indigo-300/45 focus:outline-none focus:border-cyan-400"
          />

          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={7}
            required
            placeholder={
              promptUsed
                ? `${promptUsed}\n\n${isAr ? 'اكتب براحتك هنا...' : 'Write freely here...'}`
                : isAr
                  ? 'اكتب أي حاجة في بالك بحرية وهدوء...'
                  : 'Write whatever is on your mind comfortably...'
            }
            className="w-full px-4 py-3 rounded-2xl bg-[#0D0A28] border border-white/15 text-sm text-white leading-relaxed placeholder:text-indigo-300/45 focus:outline-none focus:border-cyan-400"
          />

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving || !content.trim()}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#06B6D4] to-[#6366F1] hover:brightness-110 text-xs sm:text-sm font-extrabold text-white inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>{editingId ? (isAr ? 'حفظ التعديل' : 'Update Entry') : isAr ? 'احفظ في مفكرتك' : 'Save Entry'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Saved Entries Timeline */}
      <div className="lg:col-span-5 rounded-3xl bg-[#161142]/80 border border-white/10 p-5 space-y-3">
        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <h3 className="font-display text-sm font-extrabold text-white">
            {isAr ? 'تدويناتك السابقة' : 'Saved Entries'}
          </h3>
          <span className="text-xs text-indigo-300/75 tabular-nums">{entries.length}</span>
        </div>

        {loading ? (
          <div className="py-8 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-cyan-300" />
          </div>
        ) : entries.length === 0 ? (
          <p className="text-xs text-indigo-200/75 py-6 text-center leading-relaxed">
            {isAr
              ? 'مفكرتك لسه فاضية. اكتب أول فكرة أو لحظة حلوة النهارده واحفظها بخصوصية.'
              : 'Your journal is empty. Write your first private reflection anytime.'}
          </p>
        ) : (
          <div className="space-y-3 max-h-[470px] overflow-y-auto pe-1">
            {entries.map((entry) => (
              <div key={entry.id} className="p-4 rounded-2xl bg-[#100C33] border border-white/10 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-white truncate">
                      {entry.title || (isAr ? 'تدوينة خاصة' : 'Private Reflection')}
                    </div>
                    <div className="text-[10.5px] text-cyan-200/80 tabular-nums">{entry.entry_date}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(entry.id);
                        setTitle(entry.title);
                        setContent(entry.content);
                      }}
                      className="p-1.5 rounded-lg text-indigo-200 hover:text-white hover:bg-white/10 cursor-pointer"
                      aria-label="Edit entry"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(entry.id)}
                      className="p-1.5 rounded-lg text-indigo-200 hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                      aria-label="Delete entry"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                {entry.prompt_used && (
                  <div className="text-[11px] text-violet-300/85 italic">{entry.prompt_used}</div>
                )}
                <p className="text-xs text-indigo-100/90 leading-relaxed whitespace-pre-wrap">{entry.content}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// =========================================================================
// 3. DAILY MOTIVATION VIEW
// =========================================================================

interface DailyMotivationFeatureProps {
  lang: Language;
  initialMessage: MindMotivationMessageItem;
  currentMoodKey: MindMoodKey | null;
  aiConfigured: boolean;
  onCompleteActivity: (payload: {
    featureType: 'motivation';
    activityKey: string;
    titleAr: string;
    titleEn: string;
    durationSeconds: number;
  }) => Promise<void>;
}

const MOTIVATION_CATS = [
  { key: 'all', ar: 'الكل', en: 'All' },
  { key: 'encouragement', ar: 'تشجيع', en: 'Encouragement' },
  { key: 'positive_energy', ar: 'طاقة إيجابية', en: 'Positive Energy' },
  { key: 'small_wins', ar: 'إنجازات صغيرة', en: 'Small Wins' },
  { key: 'confidence', ar: 'ثقة بالنفس', en: 'Confidence' },
  { key: 'rest', ar: 'الراحة بدون ذنب', en: 'Rest Without Guilt' },
  { key: 'retry', ar: 'المحاولة من جديد', en: 'Trying Again' },
  { key: 'small_steps', ar: 'خطوات صغيرة', en: 'Small Steps' },
  { key: 'friendly_reminder', ar: 'تذكير لطيف', en: 'Gentle Reminder' },
  { key: 'light_humor', ar: 'روح مرحة', en: 'Light Humor' },
];

export const DailyMotivationFeature: React.FC<DailyMotivationFeatureProps> = ({
  lang,
  initialMessage,
  currentMoodKey,
  aiConfigured,
  onCompleteActivity,
}) => {
  const isAr = lang === 'ar';
  const [currentMsg, setCurrentMsg] = useState<MindMotivationMessageItem>(initialMessage);
  const [category, setCategory] = useState<string>('all');
  const [useAi, setUseAi] = useState(false);
  const [seenKeys, setSeenKeys] = useState<string[]>([initialMessage.key]);
  const [loadingNext, setLoadingNext] = useState(false);
  const [markedRead, setMarkedRead] = useState(false);

  const handleNextMessage = async (nextCategory = category) => {
    setLoadingNext(true);
    setMarkedRead(false);
    try {
      const res = await apiRequest<{ message: MindMotivationMessageItem }>('/api/mind-space-hub/motivation/next', {
        method: 'POST',
        body: JSON.stringify({
          category: nextCategory,
          moodKey: currentMoodKey,
          excludeKeys: seenKeys,
          useAi: useAi && aiConfigured,
        }),
      });
      setCurrentMsg(res.message);
      setSeenKeys((prev) => [...prev.slice(-20), res.message.key]);
    } finally {
      setLoadingNext(false);
    }
  };

  const handleMarkEnjoyed = async () => {
    if (markedRead) return;
    setMarkedRead(true);
    await onCompleteActivity({
      featureType: 'motivation',
      activityKey: currentMsg.key,
      titleAr: 'قرأت رسالة تحفيزية إيجابية',
      titleEn: 'Read a Daily Motivation note',
      durationSeconds: 30,
    });
  };

  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-[#161142]/90 border border-fuchsia-300/25 p-5 sm:p-7 shadow-2xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center">
              <Sparkles className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <h2 className="font-display text-xl font-extrabold text-white">
                {isAr ? 'Daily Motivation · طاقة إيجابية متجددة' : 'Daily Motivation'}
              </h2>
              <p className="text-xs text-indigo-200/80">
                {isAr
                  ? 'رسائل خفيفة وقريبة منك تتجدد في كل مرة من غير تكرار.'
                  : 'Warm everyday encouragement that refreshes with zero repetition.'}
              </p>
            </div>
          </div>

          {aiConfigured && (
            <button
              type="button"
              onClick={() => setUseAi((v) => !v)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                useAi
                  ? 'bg-fuchsia-500/25 border-fuchsia-300 text-fuchsia-100'
                  : 'bg-[#100C33] border-white/15 text-indigo-200'
              }`}
            >
              {isAr ? (useAi ? 'توليد ذكي متجدد: مفعّل' : 'توليد ذكي إضافي') : useAi ? 'Fresh AI Mode: On' : 'Fresh AI Mode'}
            </button>
          )}
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap gap-1.5">
          {MOTIVATION_CATS.map((c) => {
            const active = category === c.key;
            return (
              <button
                key={c.key}
                type="button"
                onClick={() => {
                  setCategory(c.key);
                  void handleNextMessage(c.key);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                  active
                    ? 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white shadow'
                    : 'bg-[#100C33] text-indigo-200 hover:text-white border border-white/10'
                }`}
              >
                {isAr ? c.ar : c.en}
              </button>
            );
          })}
        </div>

        {/* Big Motivation Card */}
        <div className="p-7 sm:p-10 rounded-3xl bg-gradient-to-br from-[#2B1B6B] via-[#3A1E7A] to-[#1D1856] border border-fuchsia-300/35 text-center space-y-5 shadow-[0_0_45px_rgba(168,85,247,0.28)]">
          <div className="text-xs font-extrabold text-amber-200">
            {currentMsg.categoryAr}
          </div>
          <p className="font-display text-xl sm:text-2xl lg:text-3xl font-extrabold text-white leading-relaxed max-w-2xl mx-auto">
            “{isAr ? currentMsg.textAr : currentMsg.textEn}”
          </p>
          {isAr && currentMsg.textEn && (
            <p className="text-xs text-indigo-200/70 max-w-xl mx-auto">{currentMsg.textEn}</p>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              disabled={loadingNext}
              onClick={() => handleNextMessage(category)}
              className="px-6 py-3 rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] hover:brightness-110 text-sm font-extrabold text-white shadow-lg inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {loadingNext ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              <span>{isAr ? 'رسالة تانية' : 'Another Message'}</span>
            </button>

            <button
              type="button"
              onClick={handleMarkEnjoyed}
              disabled={markedRead}
              className={`px-5 py-3 rounded-2xl border text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                markedRead
                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                  : 'bg-white/10 hover:bg-white/20 border-white/15 text-white'
              }`}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>{markedRead ? (isAr ? 'اتسجلت في نشاطك ✓' : 'Saved ✓') : isAr ? 'عجبتني الرسالة 💜' : 'Love This 💜'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// =========================================================================
// 4. CALM CORNER AMBIENT SOUNDSCAPES
// =========================================================================

interface CalmCornerFeatureProps {
  lang: Language;
  sounds: MindAmbientSoundItem[];
  preferences: MindSpacePreferencesItem;
  onCompleteActivity: (payload: {
    featureType: 'calm';
    activityKey: string;
    titleAr: string;
    titleEn: string;
    durationSeconds: number;
  }) => Promise<void>;
  onPreferencesUpdated: (prefs: MindSpacePreferencesItem) => void;
}

export const CalmCornerFeature: React.FC<CalmCornerFeatureProps> = ({
  lang,
  sounds,
  preferences,
  onCompleteActivity,
  onPreferencesUpdated,
}) => {
  const isAr = lang === 'ar';
  const [activeSound, setActiveSound] = useState<AmbientSoundKey>(
    (preferences.preferred_ambient_sound as AmbientSoundKey) || 'rain'
  );
  const [playingSound, setPlayingSound] = useState<AmbientSoundKey | null>(() => ambientAudio.getCurrentSound());
  const [isPlaying, setIsPlaying] = useState<boolean>(() => ambientAudio.isPlaying());
  const [volume, setVolume] = useState<number>(preferences.preferred_volume ?? 0.6);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [loggedBreak, setLoggedBreak] = useState(false);

  // Clean up audio on unmount of MindSpaceView if user leaves, or allow pause anytime
  useEffect(() => {
    return () => {
      ambientAudio.stop();
    };
  }, []);

  const persistPrefs = (soundKey: string, vol: number) => {
    apiRequest<{ preferences: MindSpacePreferencesItem }>('/api/mind-space-hub/preferences', {
      method: 'PATCH',
      body: JSON.stringify({
        preferredAmbientSound: soundKey,
        preferredVolume: vol,
        allowAiJournalPersonalization: Boolean(preferences.allow_ai_journal_personalization),
      }),
    })
      .then((res) => onPreferencesUpdated(res.preferences))
      .catch(() => {});
  };

  const handleToggleSound = (key: AmbientSoundKey) => {
    setAudioError(null);
    setActiveSound(key);
    try {
      if (isPlaying && playingSound === key) {
        ambientAudio.pause();
        setIsPlaying(false);
        return;
      }
      ambientAudio.play(key, volume);
      setPlayingSound(key);
      setIsPlaying(true);
      persistPrefs(key, volume);
    } catch (err) {
      setAudioError(
        err instanceof Error ? err.message : isAr ? 'تعذر تشغيل الصوت في المتصفح.' : 'Audio playback unavailable.'
      );
    }
  };

  const handleStop = () => {
    ambientAudio.stop();
    setIsPlaying(false);
    setPlayingSound(null);
  };

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    ambientAudio.setVolume(val);
    persistPrefs(activeSound, val);
  };

  const handleLogCalmBreak = async () => {
    if (loggedBreak) return;
    setLoggedBreak(true);
    const sDef = sounds.find((s) => s.key === activeSound);
    await onCompleteActivity({
      featureType: 'calm',
      activityKey: activeSound,
      titleAr: `استمعت لأجواء ${sDef?.nameAr || 'هادئة'}`,
      titleEn: `Relaxed with ${sDef?.nameEn || 'Calm Corner'}`,
      durationSeconds: 120,
    });
  };

  const soundEmojis: Record<string, string> = {
    rain: '🌧️',
    ocean: '🌊',
    forest: '🌿',
    wind: '🍃',
    night_cosmos: '🌌',
    lofi_chimes: '🎐',
  };

  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-[#161142]/90 border border-indigo-300/25 p-5 sm:p-7 shadow-2xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-indigo-500/25 border border-indigo-300/40 flex items-center justify-center">
              <Headphones className="w-5 h-5 text-indigo-200" />
            </div>
            <div>
              <h2 className="font-display text-xl font-extrabold text-white">
                {isAr ? 'Calm Corner · أصوات طبيعية وأجواء هادية' : 'Calm Corner · Ambient Soundscapes'}
              </h2>
              <p className="text-xs text-indigo-200/80">
                {isAr
                  ? 'اضغط على أي صوت عشان يشتغل بهدوء — تقدر توقفه أو تغيّر الصوت في أي لحظة.'
                  : 'Tap any soundscape to start gentle background audio — pause or adjust volume anytime.'}
              </p>
            </div>
          </div>

          {/* Volume Control */}
          <div className="flex items-center gap-2.5 bg-[#0F0B2E] border border-white/15 px-3.5 py-2 rounded-2xl">
            <Volume2 className="w-4 h-4 text-cyan-300 shrink-0" />
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              aria-label="Volume"
              className="w-24 accent-cyan-400 cursor-pointer"
            />
            <span className="text-[11px] font-mono text-indigo-200 tabular-nums w-8 text-end">
              {Math.round(volume * 100)}%
            </span>
          </div>
        </div>

        {audioError && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100">{audioError}</div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {sounds.map((s) => {
            const k = s.key as AmbientSoundKey;
            const currentlyOn = isPlaying && playingSound === k;
            return (
              <button
                key={s.key}
                type="button"
                onClick={() => handleToggleSound(k)}
                className={`p-4 rounded-2xl border text-start transition-all cursor-pointer flex items-center justify-between gap-3 ${
                  currentlyOn
                    ? 'bg-gradient-to-br from-indigo-600/45 to-cyan-600/30 border-cyan-300 shadow-[0_0_24px_rgba(56,189,248,0.28)]'
                    : 'bg-[#100C33]/85 border-white/10 hover:border-indigo-300/40'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-white/10 flex items-center justify-center text-2xl shrink-0">
                    {soundEmojis[s.key] || '🎵'}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-white truncate">{isAr ? s.nameAr : s.nameEn}</div>
                    <div className="text-[11px] text-indigo-200/80 line-clamp-1">{isAr ? s.descAr : s.descEn}</div>
                  </div>
                </div>
                <div
                  className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                    currentlyOn ? 'bg-cyan-400 text-[#0F172A]' : 'bg-white/10 text-white'
                  }`}
                >
                  {currentlyOn ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
          <div className="text-xs text-indigo-200/85">
            {isPlaying && playingSound
              ? isAr
                ? `شغال دلوقتي: ${sounds.find((s) => s.key === playingSound)?.nameAr || ''}`
                : `Now playing: ${sounds.find((s) => s.key === playingSound)?.nameEn || ''}`
              : isAr
                ? 'اختار أي صوت طبيعي لبداية البريك'
                : 'Select any soundscape to begin'}
          </div>

          <div className="flex items-center gap-2.5">
            {isPlaying && (
              <button
                type="button"
                onClick={handleStop}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>{isAr ? 'إيقاف الصوت' : 'Stop Audio'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleLogCalmBreak}
              disabled={loggedBreak}
              className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                loggedBreak
                  ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-200'
                  : 'bg-violet-600 hover:bg-violet-500 text-white'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{loggedBreak ? (isAr ? 'اتسجل وقت هدوءك ✓' : 'Saved ✓') : isAr ? 'سجّل بريك Calm Corner' : 'Log Calm Break'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
