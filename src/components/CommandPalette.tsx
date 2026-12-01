import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  CalendarDays,
  ClipboardList,
  FlaskConical,
  Globe,
  Home,
  Layers,
  Loader2,
  MapPin,
  Search,
  Sparkles,
  StickyNote,
  Target,
  X,
} from 'lucide-react';
import { apiRequest } from '../api';
import { GlobalSearchPayload, Language, NavSection } from '../types';

interface CommandPaletteProps {
  open: boolean;
  lang: Language;
  onClose: () => void;
  onNavigate: (nav: NavSection) => void;
  onToggleLang: () => void;
  onOpenMaterial: (materialId: number) => void;
  onOpenQuiz: (quizId: number) => void;
}

interface ActionEntry {
  id: string;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  lang,
  onClose,
  onNavigate,
  onToggleLang,
  onOpenMaterial,
  onOpenQuiz,
}) => {
  const isAr = lang === 'ar';
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<GlobalSearchPayload | null>(null);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setSelectedIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      setQuery('');
      setResults(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults(null);
      setLoading(false);
      return;
    }

    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const data = await apiRequest<GlobalSearchPayload>(
          `/api/search/global?q=${encodeURIComponent(trimmed)}`
        );
        setResults(data);
        setSelectedIndex(0);
      } catch {
        setResults(null);
      } finally {
        setLoading(false);
      }
    }, 170);

    return () => window.clearTimeout(timer);
  }, [open, query]);

  const quickActions = useMemo<ActionEntry[]>(() => {
    const base: ActionEntry[] = [
      {
        id: 'go-smart-lab',
        label: isAr ? 'المختبر الذكي (فاينمان + المحاكاة العلمية)' : 'Open Smart Lab (Feynman + STEM Sim)',
        hint: isAr ? 'ميزة متقدمة' : 'Smart Lab',
        icon: FlaskConical,
        run: () => {
          onNavigate('smart-lab');
          onClose();
        },
      },
      {
        id: 'go-focus',
        label: isAr ? 'بدء جلسة تركيز (Focus Mode)' : 'Start Focus Mode Session',
        hint: isAr ? 'مذاكرة عميقة' : 'Deep Study',
        icon: Target,
        run: () => {
          onNavigate('focus-mode');
          onClose();
        },
      },
      {
        id: 'go-ai',
        label: isAr ? 'اسأل المعلم الذكي' : 'Open AI Learning Assistant',
        hint: 'AI Tutor',
        icon: Bot,
        run: () => {
          onNavigate('ai-assistant');
          onClose();
        },
      },
      {
        id: 'go-quizzes',
        label: isAr ? 'الاختبارات ودفتر الأخطاء' : 'Quizzes & Mistake Notebook',
        hint: isAr ? 'تدريب ومراجعة' : 'Practice',
        icon: ClipboardList,
        run: () => {
          onNavigate('quizzes');
          onClose();
        },
      },
      {
        id: 'go-plan',
        label: isAr ? 'خطتي الدراسية' : 'My Study Plan',
        hint: isAr ? 'الجدول' : 'Schedule',
        icon: CalendarDays,
        run: () => {
          onNavigate('study-plan');
          onClose();
        },
      },
      {
        id: 'go-materials',
        label: isAr ? 'موادي وملفاتي الدراسية' : 'My Materials Library',
        hint: isAr ? 'الملفات' : 'Files',
        icon: BookOpen,
        run: () => {
          onNavigate('materials');
          onClose();
        },
      },
      {
        id: 'go-flashcards',
        label: isAr ? 'بطاقات المراجعة المتباعدة' : 'Spaced Repetition Flashcards',
        hint: 'SM-2',
        icon: Layers,
        run: () => {
          onNavigate('flashcards');
          onClose();
        },
      },
      {
        id: 'go-reports',
        label: isAr ? 'تقاريري + التقرير الجاهز للطباعة' : 'Reports & Printable PDF Summary',
        hint: isAr ? 'التقارير' : 'Analytics',
        icon: BarChart3,
        run: () => {
          onNavigate('reports');
          onClose();
        },
      },
      {
        id: 'go-quests',
        label: isAr ? 'رحلة المغامرة الذكية' : 'Smart Quest Journey',
        hint: 'XP',
        icon: MapPin,
        run: () => {
          onNavigate('quests');
          onClose();
        },
      },
      {
        id: 'go-dashboard',
        label: isAr ? 'العودة للرئيسية' : 'Go to Home Dashboard',
        hint: isAr ? 'الرئيسية' : 'Home',
        icon: Home,
        run: () => {
          onNavigate('dashboard');
          onClose();
        },
      },
      {
        id: 'toggle-lang',
        label: isAr ? 'تبديل اللغة إلى الإنجليزية' : 'Switch Language to Arabic',
        hint: isAr ? 'EN / AR' : 'AR / EN',
        icon: Globe,
        run: () => {
          onToggleLang();
          onClose();
        },
      },
    ];

    if (!query.trim()) return base.slice(0, 7);
    const qLower = query.trim().toLowerCase();
    return base.filter((a) => a.label.toLowerCase().includes(qLower) || a.hint.toLowerCase().includes(qLower));
  }, [isAr, onClose, onNavigate, onToggleLang, query]);

  const flatItems = useMemo<ActionEntry[]>(() => {
    const items: ActionEntry[] = [];

    if (results) {
      for (const m of results.materials) {
        items.push({
          id: `mat-${m.id}`,
          label: m.title,
          hint: (isAr ? m.subject_name_ar || m.subject_name : m.subject_name) || m.type.toUpperCase(),
          icon: BookOpen,
          run: () => {
            onOpenMaterial(m.id);
            onClose();
          },
        });
      }
      for (const q of results.quizzes) {
        items.push({
          id: `quiz-${q.id}`,
          label: q.title,
          hint: `${q.question_count} ${isAr ? 'سؤال' : 'Qs'} · ${q.topic_name || q.difficulty}`,
          icon: ClipboardList,
          run: () => {
            onOpenQuiz(q.id);
            onClose();
          },
        });
      }
      for (const t of results.tasks) {
        items.push({
          id: `task-${t.id}`,
          label: t.title,
          hint: `${t.scheduled_date} · ${t.status === 'completed' ? (isAr ? 'مكتملة' : 'Done') : (isAr ? 'مجدولة' : 'Planned')}`,
          icon: CalendarDays,
          run: () => {
            onNavigate('study-plan');
            onClose();
          },
        });
      }
      for (const fc of results.flashcards) {
        items.push({
          id: `fc-${fc.id}`,
          label: fc.front,
          hint: fc.topic_name || (isAr ? 'بطاقة مراجعة' : 'Flashcard'),
          icon: Layers,
          run: () => {
            onNavigate('flashcards');
            onClose();
          },
        });
      }
      for (const n of results.notes) {
        items.push({
          id: `note-${n.id}`,
          label: n.title,
          hint: n.preview || (isAr ? 'ملاحظة' : 'Note'),
          icon: StickyNote,
          run: () => {
            onNavigate('study-hub');
            onClose();
          },
        });
      }
    }

    return [...items, ...quickActions];
  }, [isAr, onClose, onNavigate, onOpenMaterial, onOpenQuiz, quickActions, results]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (flatItems.length === 0 ? 0 : (prev + 1) % flatItems.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (flatItems.length === 0 ? 0 : (prev - 1 + flatItems.length) % flatItems.length));
    } else if (e.key === 'Enter' && flatItems[selectedIndex]) {
      e.preventDefault();
      flatItems[selectedIndex].run();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-12 sm:pt-20 px-3 sm:px-4 bg-slate-950/75 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={isAr ? 'البحث السريع والأوامر' : 'Quick Search and Commands'}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-[#16113D] border border-violet-300/30 shadow-[0_24px_60px_rgba(6,4,22,0.85)] overflow-hidden text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/10 bg-[#1B154A]">
          {loading ? (
            <Loader2 className="w-5 h-5 text-cyan-300 animate-spin shrink-0" />
          ) : (
            <Search className="w-5 h-5 text-violet-300 shrink-0" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              isAr
                ? 'ابحث في ملفاتك، مهامك، اختباراتك، ملاحظاتك أو انتقل لأي صفحة...'
                : 'Search materials, tasks, quizzes, flashcards, or jump anywhere...'
            }
            className="flex-1 min-w-0 bg-transparent text-sm text-white placeholder:text-indigo-200/55 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/15 text-indigo-100 cursor-pointer shrink-0"
            aria-label={isAr ? 'إغلاق' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[65vh] overflow-y-auto p-2.5 space-y-1">
          {!query.trim() && (
            <div className="px-2.5 py-1 text-[11px] font-bold text-indigo-300/80 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              <span>{isAr ? 'وصول سريع وتنقل فوري' : 'Quick Navigation & Actions'}</span>
            </div>
          )}

          {flatItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-indigo-200/70">
              {loading
                ? isAr
                  ? 'جاري البحث في مساحتك الدراسية...'
                  : 'Searching your study workspace...'
                : isAr
                ? 'مفيش نتائج مطابقة. جرّب كلمة تانية!'
                : 'No matching items found. Try another keyword.'}
            </div>
          ) : (
            flatItems.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={item.run}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 min-h-[44px] rounded-xl text-start transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-gradient-to-r from-[#7C3AED]/85 to-[#4F46E5]/85 text-white'
                      : 'hover:bg-white/10 text-indigo-100'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-cyan-300" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-bold truncate">{item.label}</div>
                      <div className="text-[11px] text-indigo-200/75 truncate">{item.hint}</div>
                    </div>
                  </div>
                  <ArrowRight className={`w-4 h-4 shrink-0 opacity-60 ${isAr ? 'rotate-180' : ''}`} />
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-white/10 bg-[#120D32] flex items-center justify-between text-[11px] text-indigo-200/70">
          <span>
            {isAr ? 'استخدم الأسهم ↑↓ و Enter للفتح السريع' : 'Use ↑↓ arrows and Enter to jump'}
          </span>
          <span className="hidden sm:inline font-mono">Ctrl+K / Esc</span>
        </div>
      </div>
    </div>
  );
};
