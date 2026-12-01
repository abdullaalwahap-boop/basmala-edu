import React, { useCallback, useEffect, useState } from 'react';
import {
  MessageSquarePlus,
  Bug,
  Sparkles,
  HeartHandshake,
  ThumbsUp,
  Send,
  Star,
  Menu,
  Globe,
  RefreshCw,
  CheckCircle2,
  ShieldCheck,
  Clock,
  Wrench,
  Lightbulb,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../api';
import { playSfx } from '../utils/soundEngine';
import { DashboardSnapshot, FeedbackBoardItem, Language } from '../types';
import { NotificationsBell } from './NotificationsBell';
import { SoundControlsPill } from './SoundControlsPill';
import { EmptyState, ErrorMessage, LoadingSpinner } from './ui/StateFeedback';

interface StudentVoiceViewProps {
  lang: Language;
  snapshot: DashboardSnapshot;
  onToggleLang: () => void;
  onOpenMobileMenu: () => void;
  onRefreshSnapshot: (snap: DashboardSnapshot) => void;
}

type FeedbackType = 'bug' | 'wishlist' | 'opinion';
type FilterType = 'all' | FeedbackType;

const STATUS_META: Record<
  string,
  { ar: string; en: string; cls: string }
> = {
  pending: {
    ar: 'قيد المراجعة',
    en: 'Pending',
    cls: 'bg-slate-500/20 text-slate-200 border-slate-400/30',
  },
  reviewing: {
    ar: 'جاري الفحص',
    en: 'Reviewing',
    cls: 'bg-amber-500/20 text-amber-200 border-amber-400/30',
  },
  planned: {
    ar: 'مخطط لتنفيذها',
    en: 'Planned',
    cls: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/30',
  },
  implemented: {
    ar: 'تم تنفيذها 🎉',
    en: 'Implemented 🎉',
    cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35',
  },
  resolved: {
    ar: 'تم حل المشكلة ✅',
    en: 'Resolved ✅',
    cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35',
  },
};

export const StudentVoiceView: React.FC<StudentVoiceViewProps> = ({
  lang,
  snapshot,
  onToggleLang,
  onOpenMobileMenu,
  onRefreshSnapshot,
}) => {
  const isAr = lang === 'ar';

  const [items, setItems] = useState<FeedbackBoardItem[]>([]);
  const [filterType, setFilterType] = useState<FilterType>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Submission state
  const [feedbackType, setFeedbackType] = useState<FeedbackType>('wishlist');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [rating, setRating] = useState<number>(5);
  const [submitting, setSubmitting] = useState(false);
  const [upvotingId, setUpvotingId] = useState<number | null>(null);

  const loadBoard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = filterType === 'all' ? '' : `?type=${filterType}`;
      const res = await apiRequest<{ items: FeedbackBoardItem[] }>(`/api/feedback/board${qs}`);
      setItems(res.items || []);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  }, [filterType, lang]);

  useEffect(() => {
    loadBoard();
  }, [loadBoard]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim() || message.trim().length < 3) {
      setError(isAr ? 'يرجى كتابة التفاصيل (3 أحرف على الأقل).' : 'Please enter details (at least 3 characters).');
      return;
    }

    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const categoryMap: Record<FeedbackType, string> = {
        bug: 'bug',
        wishlist: 'feature',
        opinion: 'general',
      };
      await apiRequest('/api/feedback', {
        method: 'POST',
        body: JSON.stringify({
          feedbackType,
          category: categoryMap[feedbackType],
          title: title.trim() || message.trim().slice(0, 70),
          message: message.trim(),
          rating: feedbackType === 'opinion' ? rating : undefined,
        }),
      });
      setTitle('');
      setMessage('');
      setRating(5);
      playSfx('success');
      setNotice(
        isAr
          ? 'وصل صوتك بنجاح للمالك! يمكنك متابعة حالة طلبك ورد المالك هنا.'
          : 'Submitted! The platform owner can now review and reply directly here.'
      );
      await loadBoard();
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleUpvote = async (id: number) => {
    setUpvotingId(id);
    try {
      const res = await apiRequest<{ upvoted: boolean }>(`/api/feedback/${id}/upvote`, {
        method: 'POST',
      });
      playSfx(res.upvoted ? 'xp' : 'toggleOff');
      setItems((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                hasUpvoted: res.upvoted,
                upvotesCount: Math.max(0, item.upvotesCount + (res.upvoted ? 1 : -1)),
              }
            : item
        )
      );
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setUpvotingId(null);
    }
  };

  const typeLabel = (t: FeedbackBoardItem['feedbackType']) => {
    if (t === 'bug') return isAr ? 'مشكلة' : 'Problem';
    if (t === 'wishlist') return isAr ? 'ميزة مقترحة' : 'Wish / Idea';
    return isAr ? 'رأي وتقييم' : 'Opinion';
  };

  const typeBadgeCls = (t: FeedbackBoardItem['feedbackType']) => {
    if (t === 'bug') return 'bg-rose-500/20 text-rose-200 border-rose-400/35';
    if (t === 'wishlist') return 'bg-amber-500/20 text-amber-200 border-amber-400/35';
    return 'bg-violet-500/20 text-violet-200 border-violet-400/35';
  };

  const implementedCount = items.filter((i) => i.status === 'implemented' || i.status === 'resolved').length;
  const wishlistCount = items.filter((i) => i.feedbackType === 'wishlist').length;

  return (
    <div className="min-h-screen bg-[#0D0A28] text-white">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-[#130E36]/95 backdrop-blur border-b border-violet-300/20 px-3.5 sm:px-6 py-3 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="sm:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/10 text-indigo-100 hover:text-white cursor-pointer shrink-0"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500 to-cyan-500 flex items-center justify-center shadow-lg shrink-0">
            <MessageSquarePlus className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-lg font-extrabold text-white leading-tight truncate">
              {isAr ? 'صوت الطالب — المشاكل والأمنيات' : 'Student Voice & Wishlist'}
            </h1>
            <p className="hidden sm:block text-xs text-indigo-200/80 truncate">
              {isAr
                ? 'شارك مشكلتك أو رأيك أو الميزة اللي تتمنى تشوفها في المنصة وصوّت لأفكار زملائك'
                : 'Report issues, share feedback, wish for new features, and upvote ideas'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={loadBoard}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-indigo-100 cursor-pointer"
            title={isAr ? 'تحديث' : 'Refresh'}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onToggleLang}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[38px] text-xs font-medium text-indigo-100 bg-white/10 hover:bg-white/15 border border-white/15 rounded-lg cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isAr ? 'English' : 'العربية'}</span>
            <span className="sm:hidden">{isAr ? 'EN' : 'AR'}</span>
          </button>
          <NotificationsBell lang={lang} snapshot={snapshot} onRefreshSnapshot={onRefreshSnapshot} variant="square" />
          <SoundControlsPill lang={lang} />
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT COLUMN: SUBMIT FORM */}
        <section className="lg:col-span-5 space-y-4">
          <form
            onSubmit={handleSubmit}
            className="rounded-3xl bg-[#17144D]/95 border border-violet-300/25 p-5 sm:p-6 space-y-4 shadow-[0_14px_34px_rgba(12,8,38,0.45)]"
          >
            <div>
              <h2 className="text-base font-extrabold text-white flex items-center gap-2">
                <Lightbulb className="w-4 h-4 text-amber-300" />
                <span>{isAr ? 'ابعت صوتك للمالك مباشرة' : 'Send Directly to the Owner'}</span>
              </h2>
              <p className="text-xs text-indigo-200/80 mt-1">
                {isAr
                  ? 'كل رسالة بتوصل فوراً للوحة المالك، وهيجيلك إشعار أول ما يرد أو ينفذ الفكرة.'
                  : 'Every entry goes straight to the Owner Portal and you get notified on replies.'}
              </p>
            </div>

            {/* 3 Type Cards */}
            <div className="grid grid-cols-3 gap-2">
              {[
                {
                  id: 'bug' as FeedbackType,
                  label: isAr ? 'مشكلة' : 'Problem',
                  icon: Bug,
                  activeCls: 'bg-rose-500/25 border-rose-400 text-rose-100',
                },
                {
                  id: 'wishlist' as FeedbackType,
                  label: isAr ? 'ميزة أتمنى وجودها' : 'Feature Wish',
                  icon: Sparkles,
                  activeCls: 'bg-amber-500/25 border-amber-400 text-amber-100',
                },
                {
                  id: 'opinion' as FeedbackType,
                  label: isAr ? 'رأي وتقييم' : 'Review',
                  icon: HeartHandshake,
                  activeCls: 'bg-violet-500/30 border-violet-400 text-white',
                },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = feedbackType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFeedbackType(opt.id)}
                    className={`rounded-2xl p-2.5 border text-center flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      active
                        ? `${opt.activeCls} shadow-md`
                        : 'bg-[#0D0A28]/70 border-white/15 text-indigo-200/80 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="text-[11px] font-bold leading-tight">{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-bold text-indigo-200 mb-1.5">
                {feedbackType === 'bug'
                  ? isAr
                    ? 'عنوان المشكلة باختصار'
                    : 'Short Problem Title'
                  : feedbackType === 'wishlist'
                  ? isAr
                    ? 'اسم الميزة اللي بتتمناها'
                    : 'Feature Idea Title'
                  : isAr
                  ? 'عنوان رأيك'
                  : 'Review Headline'}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={140}
                placeholder={
                  feedbackType === 'bug'
                    ? isAr
                      ? 'مثال: صفحة الاختبارات بطيئة عند فتح ملف كبير'
                      : 'e.g., Quiz page loads slowly with large PDFs'
                    : feedbackType === 'wishlist'
                    ? isAr
                      ? 'مثال: تحدي أسبوعي بين الأصدقاء أو صوت للمذاكرة'
                      : 'e.g., Weekly study duel with classmates'
                    : isAr
                    ? 'مثال: تجربة خطة المذاكرة ممتازة جداً!'
                    : 'e.g., Love the Smart Study Plan flow!'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0D0A28] border border-violet-300/25 text-sm text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-cyan-400"
              />
            </div>

            {feedbackType === 'opinion' && (
              <div>
                <label className="block text-xs font-bold text-indigo-200 mb-1.5">
                  {isAr ? 'تقييمك للمنصة' : 'Your Rating'}
                </label>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      className="p-1 cursor-pointer transition-transform hover:scale-110"
                      aria-label={`${star} stars`}
                    >
                      <Star
                        className={`w-5 h-5 ${
                          star <= rating ? 'text-amber-400 fill-amber-400' : 'text-indigo-400/40'
                        }`}
                      />
                    </button>
                  ))}
                  <span className="text-xs font-bold text-amber-300 ms-2">{rating} / 5</span>
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-indigo-200 mb-1.5">
                {isAr ? 'اشرح التفاصيل' : 'Details'}
              </label>
              <textarea
                rows={4}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={1000}
                placeholder={
                  feedbackType === 'bug'
                    ? isAr
                      ? 'احكيلنا المشكلة حصلت فين وإزاي عشان نصلحها فوراً...'
                      : 'Describe where the issue happened and how to reproduce it...'
                    : feedbackType === 'wishlist'
                    ? isAr
                      ? 'احكيلنا الميزة دي هتساعدك إزاي في المذاكرة...'
                      : 'Tell us how this feature would help your studying...'
                    : isAr
                    ? 'شاركنا أكتر حاجة عجبتك أو حاجة حابب نطورها...'
                    : 'Share what works well for you and what we can improve...'
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#0D0A28] border border-violet-300/25 text-sm text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-cyan-400 resize-none"
              />
            </div>

            {error && <ErrorMessage message={error} />}
            {notice && (
              <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/35 px-3.5 py-2.5 text-xs text-emerald-100 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 disabled:opacity-60 text-xs font-extrabold text-white inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{submitting ? '...' : isAr ? 'إرسال للمالك ولوحة الطلاب' : 'Submit to Student Voice'}</span>
            </button>
          </form>

          {/* Mini Info Card */}
          <div className="rounded-2xl bg-[#130E36]/90 border border-violet-300/20 p-4 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2.5">
              <Wrench className="w-4 h-4 text-cyan-300 shrink-0" />
              <span className="text-indigo-200">
                {isAr
                  ? `${wishlistCount} مقترح تطوير · ${implementedCount} تم تنفيذه أو حله`
                  : `${wishlistCount} feature wishes · ${implementedCount} resolved/shipped`}
              </span>
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN: COMMUNITY BOARD */}
        <section className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'all' as FilterType, label: isAr ? 'الكل' : 'All' },
                { id: 'wishlist' as FilterType, label: isAr ? 'أمنيات ومميزات' : 'Wishlist' },
                { id: 'bug' as FilterType, label: isAr ? 'مشاكل الطلاب 🐞' : 'Problems 🐞' },
                { id: 'opinion' as FilterType, label: isAr ? 'آراء وتقييمات ⭐' : 'Reviews ⭐' },
              ].map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilterType(chip.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer border ${
                    filterType === chip.id
                      ? 'bg-[#7C3AED] border-violet-300/50 text-white shadow'
                      : 'bg-white/5 border-white/10 text-indigo-200 hover:bg-white/10'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
            <span className="text-xs text-indigo-300/80 font-semibold">
              {isAr ? `مرتبة حسب التصويت (${items.length})` : `Sorted by votes (${items.length})`}
            </span>
          </div>

          {loading ? (
            <LoadingSpinner lang={lang} />
          ) : items.length === 0 ? (
            <EmptyState
              title={isAr ? 'لا توجد مشاركات في هذا القسم بعد' : 'No submissions in this filter yet'}
              subtitle={
                isAr
                  ? 'كن أول طالب يشارك مشكلة أو فكرة ميزة تتمنى وجودها!'
                  : 'Be the first student to share a problem, review, or feature wish!'
              }
            />
          ) : (
            <div className="space-y-3">
              {items.map((item) => {
                const stMeta = STATUS_META[item.status] || STATUS_META.pending;
                return (
                  <div
                    key={item.id}
                    className="rounded-2xl bg-[#17144D]/90 border border-violet-300/20 p-4 space-y-2.5 hover:border-violet-300/40 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className={`px-2 py-0.5 rounded-full border font-bold ${typeBadgeCls(item.feedbackType)}`}>
                            {typeLabel(item.feedbackType)}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full border font-bold ${stMeta.cls}`}>
                            {isAr ? stMeta.ar : stMeta.en}
                          </span>
                          {item.rating && (
                            <span className="text-amber-300 font-bold">{'★'.repeat(item.rating)}</span>
                          )}
                          <span className="text-indigo-300/80 font-semibold">
                            · {item.authorFirstName}
                            {item.isMine ? (isAr ? ' (أنت)' : ' (You)') : ''}
                          </span>
                          <span className="text-indigo-300/60 inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {String(item.createdAt || '').slice(0, 10)}
                          </span>
                        </div>
                        <h3 className="text-sm font-extrabold text-white leading-snug">{item.title}</h3>
                      </div>

                      <button
                        type="button"
                        disabled={upvotingId === item.id}
                        onClick={() => handleToggleUpvote(item.id)}
                        className={`shrink-0 px-3 py-2 rounded-xl border text-xs font-extrabold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                          item.hasUpvoted
                            ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] border-violet-300 text-white shadow-[0_0_16px_rgba(139,92,246,0.5)]'
                            : 'bg-[#0D0A28] border-white/15 text-indigo-200 hover:bg-white/10'
                        }`}
                        title={isAr ? 'صوّت لدعم الفكرة أو المشكلة' : 'Upvote this post'}
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                        <span className="tabular-nums">{item.upvotesCount}</span>
                      </button>
                    </div>

                    <p className="text-xs sm:text-sm text-indigo-100/90 leading-relaxed">{item.message}</p>

                    {item.adminReply && (
                      <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 p-3 text-xs space-y-1">
                        <div className="font-extrabold text-emerald-200 flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>{isAr ? 'رد مالك المنصة:' : 'Owner Reply:'}</span>
                        </div>
                        <p className="text-emerald-50/95 leading-relaxed">{item.adminReply}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
