import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Bookmark,
  Check,
  Edit3,
  EyeOff,
  Flag,
  Heart,
  Loader2,
  MessageSquare,
  Plus,
  Search,
  Send,
  Shield,
  Sparkles,
  Star,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import {
  HubChannelDef,
  HubFeaturedStudent,
  HubPostItem,
  Language,
} from '../../types';
import { AVATAR_CATALOG, HubAvatar } from './StudyHubArtwork';

interface CommunityTabProps {
  lang: Language;
  currentUserId: number;
  channels: HubChannelDef[];
  followedChannels: string[];
  subjectsList: string[];
  openComposeInitially?: boolean;
  onClearCompose?: () => void;
  onOpenProfile: (userId: number) => void;
  onOpenReport: (targetType: string, targetId: number, label: string) => void;
  onOverviewChanged: () => void;
}

const POST_TYPES = [
  { id: 'all', ar: 'الكل', en: 'All' },
  { id: 'question', ar: 'سؤال', en: 'Question' },
  { id: 'explanation', ar: 'شرح', en: 'Explanation' },
  { id: 'tip', ar: 'نصيحة مذاكرة', en: 'Study Tip' },
  { id: 'revision', ar: 'استراتيجية مراجعة', en: 'Revision Strategy' },
  { id: 'notes', ar: 'ملاحظات', en: 'Notes' },
  { id: 'mindmap', ar: 'خريطة ذهنية', en: 'Mind Map' },
  { id: 'discussion', ar: 'نقاش تعليمي', en: 'Discussion' },
  { id: 'project_idea', ar: 'فكرة مشروع', en: 'Project Idea' },
  { id: 'resource', ar: 'مصدر مفيد', en: 'Resource' },
];

export const CommunityFeedTab: React.FC<CommunityTabProps> = ({
  lang,
  currentUserId,
  channels,
  followedChannels,
  subjectsList,
  openComposeInitially = false,
  onClearCompose,
  onOpenProfile,
  onOpenReport,
  onOverviewChanged,
}) => {
  const isAr = lang === 'ar';
  const [posts, setPosts] = useState<HubPostItem[]>([]);
  const [followed, setFollowed] = useState<string[]>(followedChannels);
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  const [selectedChannel, setSelectedChannel] = useState('all');
  const [postType, setPostType] = useState('all');
  const [subjectFilter, setSubjectFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'relevant' | 'helpful' | 'recent' | 'saved' | 'followed'>('relevant');
  const [searchQ, setSearchQ] = useState('');

  const [showCompose, setShowCompose] = useState(openComposeInitially);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [composeChannel, setComposeChannel] = useState('general');
  const [composeType, setComposeType] = useState('question');
  const [composeSubject, setComposeSubject] = useState(subjectsList[0] || 'Physics');
  const [composeTopic, setComposeTopic] = useState('');
  const [attachmentUrl, setAttachmentUrl] = useState('');
  const [posting, setPosting] = useState(false);
  const [aiDrafting, setAiDrafting] = useState(false);

  const [editingPostId, setEditingPostId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');

  const [commentInputs, setCommentInputs] = useState<Record<number, string>>({});
  const [editingCommentId, setEditingCommentId] = useState<number | null>(null);
  const [editCommentText, setEditCommentText] = useState('');

  useEffect(() => {
    if (openComposeInitially) {
      setShowCompose(true);
      onClearCompose?.();
    }
  }, [openComposeInitially, onClearCompose]);

  const loadFeed = useCallback(
    async (nextOffset = 0, append = false) => {
      try {
        if (!append) setLoading(true);
        const params = new URLSearchParams({
          channel: selectedChannel,
          postType,
          subject: subjectFilter,
          sort: sortBy,
          q: searchQ.trim(),
          limit: '8',
          offset: String(nextOffset),
        });
        const data = await apiRequest<{
          followedChannels: string[];
          posts: HubPostItem[];
          hasMore: boolean;
        }>(`/api/study-hub/community?${params.toString()}`);
        setFollowed(data.followedChannels);
        setHasMore(data.hasMore);
        setOffset(nextOffset);
        setPosts((prev) => (append ? [...prev, ...data.posts] : data.posts));
      } catch (e) {
        setErr(getLocalizedError(e, lang));
      } finally {
        setLoading(false);
      }
    },
    [selectedChannel, postType, subjectFilter, sortBy, searchQ, lang]
  );

  useEffect(() => {
    void loadFeed(0, false);
  }, [loadFeed]);

  const handleToggleFollow = async (slug: string) => {
    try {
      const res = await apiRequest<{ following: boolean }>(`/api/study-hub/channels/${slug}/follow`, {
        method: 'POST',
      });
      setFollowed((prev) => (res.following ? [...prev, slug] : prev.filter((s) => s !== slug)));
      onOverviewChanged();
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    }
  };

  const handleAiPromptDraft = async () => {
    setAiDrafting(true);
    try {
      const res = await apiRequest<{ title: string; content: string }>('/api/study-hub/ai-suggest-discussion', {
        method: 'POST',
        body: JSON.stringify({ subject: composeSubject, language: lang }),
      });
      setTitle(res.title);
      setContent(res.content);
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    } finally {
      setAiDrafting(false);
    }
  };

  const handlePublishPost = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setPosting(true);
    try {
      await apiRequest('/api/study-hub/posts', {
        method: 'POST',
        body: JSON.stringify({
          title,
          content,
          channelSlug: composeChannel,
          postType: composeType,
          subjectName: composeSubject,
          topicName: composeTopic,
          attachmentUrl,
        }),
      });
      setTitle('');
      setContent('');
      setComposeTopic('');
      setAttachmentUrl('');
      setShowCompose(false);
      await loadFeed(0, false);
      onOverviewChanged();
    } catch (e2) {
      setErr(getLocalizedError(e2, lang));
    } finally {
      setPosting(false);
    }
  };

  const handleReact = async (postId: number) => {
    try {
      await apiRequest(`/api/study-hub/posts/${postId}/react`, { method: 'POST' });
      await loadFeed(0, false);
      onOverviewChanged();
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    }
  };

  const handleSave = async (postId: number) => {
    try {
      await apiRequest(`/api/study-hub/posts/${postId}/save`, { method: 'POST' });
      await loadFeed(0, false);
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    }
  };

  const handleAddComment = async (postId: number) => {
    const txt = (commentInputs[postId] || '').trim();
    if (!txt) return;
    setErr(null);
    try {
      await apiRequest(`/api/study-hub/posts/${postId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content: txt }),
      });
      setCommentInputs((p) => ({ ...p, [postId]: '' }));
      await loadFeed(0, false);
      onOverviewChanged();
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Channels Sidebar Column */}
      <aside className="lg:col-span-3 rounded-3xl bg-[#191445]/90 border border-violet-300/20 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-sm font-extrabold text-white">
            {isAr ? 'قنوات المجتمع' : 'Community Channels'}
          </h2>
          <span className="text-[11px] text-indigo-300/80 tabular-nums">{channels.length}</span>
        </div>

        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => setSelectedChannel('all')}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
              selectedChannel === 'all'
                ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white shadow'
                : 'text-indigo-200 hover:bg-white/10'
            }`}
          >
            <span>{isAr ? 'كل القنوات' : 'All Channels'}</span>
          </button>

          {channels.map((ch) => {
            const isFollowing = followed.includes(ch.slug);
            const active = selectedChannel === ch.slug;
            return (
              <div
                key={ch.slug}
                className={`flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-xl transition-colors ${
                  active ? 'bg-violet-600/40 border border-violet-300/35' : 'hover:bg-white/5'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedChannel(ch.slug)}
                  className="flex-1 text-start text-xs font-semibold text-white truncate cursor-pointer py-1"
                >
                  {isAr ? ch.nameAr : ch.nameEn}
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleFollow(ch.slug)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold shrink-0 cursor-pointer ${
                    isFollowing ? 'bg-cyan-400/20 text-cyan-200' : 'bg-white/10 text-indigo-200 hover:bg-white/20'
                  }`}
                >
                  {isFollowing ? (isAr ? 'متابع' : 'Following') : isAr ? 'متابعة' : 'Follow'}
                </button>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Feed Column */}
      <div className="lg:col-span-9 space-y-4">
        {/* Toolbar & Compose Trigger */}
        <div className="rounded-3xl bg-[#191445]/90 border border-violet-300/20 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex-1 min-w-[200px] relative">
              <Search className="w-4 h-4 text-indigo-300 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder={isAr ? 'ابحث في المنشورات والموضوعات...' : 'Search posts & topics...'}
                className="w-full ps-9 pe-3 py-2 text-xs bg-[#100C31] border border-white/15 rounded-xl text-white placeholder:text-indigo-300/60"
              />
            </div>

            <button
              type="button"
              onClick={() => setShowCompose((v) => !v)}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-xs font-bold text-white inline-flex items-center gap-1.5 shadow cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{isAr ? 'إنشاء منشور تعليمي' : 'New Post'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={postType}
              onChange={(e) => setPostType(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-[#100C31] border border-white/15 text-xs text-indigo-100"
            >
              {POST_TYPES.map((pt) => (
                <option key={pt.id} value={pt.id}>
                  {isAr ? pt.ar : pt.en}
                </option>
              ))}
            </select>

            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-[#100C31] border border-white/15 text-xs text-indigo-100"
            >
              <option value="all">{isAr ? 'كل المواد' : 'All Subjects'}</option>
              {Array.from(new Set(['Physics', 'Mathematics', 'Chemistry', 'Biology', 'English', 'Programming', ...subjectsList])).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 bg-[#100C31] p-1 rounded-xl border border-white/10">
              {(
                [
                  ['relevant', isAr ? 'الأكثر صلة' : 'Relevant'],
                  ['helpful', isAr ? 'الأكثر فائدة' : 'Most Helpful'],
                  ['recent', isAr ? 'الأحدث' : 'Recent'],
                  ['followed', isAr ? 'قنواتي' : 'Followed'],
                  ['saved', isAr ? 'المحفوظة' : 'Saved'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setSortBy(k)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                    sortBy === k ? 'bg-violet-600 text-white' : 'text-indigo-200 hover:text-white'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        </div>

        {err && (
          <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100 flex items-center justify-between">
            <span>{err}</span>
            <button type="button" onClick={() => setErr(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Compose Form */}
        {showCompose && (
          <form onSubmit={handlePublishPost} className="rounded-3xl bg-[#1B154C] border border-violet-400/35 p-5 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-extrabold text-white">
                {isAr ? 'مشاركة معرفة أو سؤال جديد' : 'Share Knowledge or Ask a Question'}
              </h3>
              <button
                type="button"
                onClick={handleAiPromptDraft}
                disabled={aiDrafting}
                className="px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/35 text-[11px] font-bold text-cyan-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {aiDrafting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{isAr ? 'اقترح موضوع نقاش ذكي' : 'AI Discussion Starter'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={composeChannel}
                onChange={(e) => setComposeChannel(e.target.value)}
                className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
              >
                {channels.map((ch) => (
                  <option key={ch.slug} value={ch.slug}>
                    {isAr ? ch.nameAr : ch.nameEn}
                  </option>
                ))}
              </select>
              <select
                value={composeType}
                onChange={(e) => setComposeType(e.target.value)}
                className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
              >
                {POST_TYPES.filter((p) => p.id !== 'all').map((pt) => (
                  <option key={pt.id} value={pt.id}>
                    {isAr ? pt.ar : pt.en}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={composeSubject}
                onChange={(e) => setComposeSubject(e.target.value)}
                placeholder={isAr ? 'المادة (مثلاً Physics)' : 'Subject'}
                className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
              />
            </div>

            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isAr ? 'عنوان المشاركة الواضح...' : 'Post headline...'}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#100C31] border border-white/15 text-sm text-white"
              required
            />

            <textarea
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder={
                isAr
                  ? 'اكتب سؤالك أو شرحك أو نصيحتك التعليمية (يُمنع مشاركة أرقام هواتف أو بريد شخصي)...'
                  : 'Write your educational question, explanation, or study tip...'
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#100C31] border border-white/15 text-xs sm:text-sm text-white"
              required
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={composeTopic}
                onChange={(e) => setComposeTopic(e.target.value)}
                placeholder={isAr ? 'الموضوع الفرعي (اختياري)' : 'Topic tag (optional)'}
                className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
              />
              <input
                type="url"
                value={attachmentUrl}
                onChange={(e) => setAttachmentUrl(e.target.value)}
                placeholder={isAr ? 'رابط مرجع تعليمي موثوق (اختياري)' : 'Educational link (optional)'}
                className="px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCompose(false)}
                className="px-4 py-2 rounded-xl bg-white/10 text-xs font-semibold text-indigo-100 cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={posting}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs font-bold text-white cursor-pointer disabled:opacity-50"
              >
                {posting ? '...' : isAr ? 'نشر المشاركة' : 'Publish Post'}
              </button>
            </div>
          </form>
        )}

        {/* Posts List */}
        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-xs text-indigo-200">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{isAr ? 'جاري تحميل مشاركات المجتمع...' : 'Loading community feed...'}</span>
          </div>
        ) : posts.length === 0 ? (
          <div className="rounded-3xl bg-[#191445]/80 border border-white/10 p-8 text-center text-xs text-indigo-200/80">
            {isAr ? 'لا توجد مشاركات مطابقة للبحث الحالي.' : 'No community posts match your filters yet.'}
          </div>
        ) : (
          <div className="space-y-4">
            {posts.map((p) => {
              const isMine = p.user_id === currentUserId;
              const chInfo = channels.find((c) => c.slug === p.channel_slug);
              return (
                <article
                  key={p.id}
                  className="rounded-3xl bg-[#191445]/90 border border-violet-300/20 p-5 space-y-3 shadow-lg"
                >
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenProfile(p.user_id)}
                      className="flex items-center gap-3 text-start cursor-pointer group"
                    >
                      <HubAvatar avatarId={p.avatar_id} name={p.display_name} size="sm" />
                      <div>
                        <div className="text-sm font-bold text-white group-hover:text-cyan-300 transition-colors">
                          {p.display_name}
                        </div>
                        <div className="text-[11px] text-indigo-300/80 flex items-center gap-1.5 flex-wrap">
                          <span>{chInfo ? (isAr ? chInfo.nameAr : chInfo.nameEn) : p.channel_slug}</span>
                          <span aria-hidden="true">·</span>
                          <span>{p.subject_name}</span>
                          {p.topic_name && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{p.topic_name}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{new Date(p.created_at).toLocaleDateString(isAr ? 'ar-EG' : 'en-US')}</span>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5">
                      {isMine ? (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPostId(p.id);
                              setEditTitle(p.title);
                              setEditContent(p.content);
                            }}
                            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-indigo-200 cursor-pointer"
                            title={isAr ? 'تعديل' : 'Edit'}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/study-hub/posts/${p.id}`, { method: 'DELETE' });
                              await loadFeed(0, false);
                            }}
                            className="p-1.5 rounded-lg bg-white/10 hover:bg-rose-500/30 text-indigo-200 hover:text-rose-200 cursor-pointer"
                            title={isAr ? 'حذف' : 'Delete'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenReport('post', p.id, p.title)}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-amber-500/20 text-indigo-300 hover:text-amber-200 cursor-pointer"
                          title={isAr ? 'إبلاغ' : 'Report'}
                        >
                          <Flag className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {editingPostId === p.id ? (
                    <div className="space-y-2 pt-1">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/20 text-xs text-white"
                      />
                      <textarea
                        rows={3}
                        value={editContent}
                        onChange={(e) => setEditContent(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/20 text-xs text-white"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingPostId(null)}
                          className="px-3 py-1.5 rounded-lg bg-white/10 text-xs text-white cursor-pointer"
                        >
                          {isAr ? 'إلغاء' : 'Cancel'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/study-hub/posts/${p.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ title: editTitle, content: editContent }),
                            });
                            setEditingPostId(null);
                            await loadFeed(0, false);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-violet-600 text-xs font-bold text-white cursor-pointer"
                        >
                          {isAr ? 'حفظ' : 'Save'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <h3 className="font-display text-base font-extrabold text-white">{p.title}</h3>
                      <p className="text-xs sm:text-sm text-indigo-100/90 leading-relaxed whitespace-pre-wrap">
                        {p.content}
                      </p>
                      {p.attachment_url && (
                        <a
                          href={p.attachment_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300 hover:underline"
                        >
                          <span>{p.attachment_title || p.attachment_url}</span>
                        </a>
                      )}
                    </>
                  )}

                  {/* Actions Bar */}
                  <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleReact(p.id)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                          p.i_reacted
                            ? 'bg-rose-500/25 text-rose-200 border border-rose-400/40'
                            : 'bg-white/10 text-indigo-100 hover:bg-white/15'
                        }`}
                      >
                        <Heart className={`w-3.5 h-3.5 ${p.i_reacted ? 'fill-rose-400 text-rose-400' : ''}`} />
                        <span className="tabular-nums">{p.helpful_count}</span>
                        <span>{isAr ? 'مفيد' : 'Helpful'}</span>
                      </button>

                      <span className="px-3 py-1.5 rounded-xl bg-white/5 text-xs text-indigo-200 inline-flex items-center gap-1.5 tabular-nums">
                        <MessageSquare className="w-3.5 h-3.5 text-cyan-300" />
                        <span>{p.comments_count}</span>
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleSave(p.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                        p.i_saved ? 'bg-violet-600 text-white' : 'bg-white/10 text-indigo-200 hover:bg-white/15'
                      }`}
                    >
                      <Bookmark className="w-3.5 h-3.5" />
                      <span>{p.i_saved ? (isAr ? 'محفوظ' : 'Saved') : isAr ? 'حفظ' : 'Save'}</span>
                    </button>
                  </div>

                  {/* Comments */}
                  <div className="space-y-2 pt-2">
                    {(p.comments || []).map((c) => (
                      <div key={c.id} className="p-3 rounded-2xl bg-[#110D33]/90 border border-white/10 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenProfile(c.user_id)}
                            className="flex items-center gap-2 text-xs font-bold text-white hover:text-cyan-300 cursor-pointer"
                          >
                            <HubAvatar avatarId={c.avatar_id} name={c.display_name} size="xs" />
                            <span>{c.display_name}</span>
                          </button>
                          <div className="flex items-center gap-1">
                            {c.user_id === currentUserId ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCommentId(c.id);
                                    setEditCommentText(c.content);
                                  }}
                                  className="text-[11px] text-indigo-300 hover:text-white cursor-pointer px-1"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await apiRequest(`/api/study-hub/comments/${c.id}`, { method: 'DELETE' });
                                    await loadFeed(0, false);
                                  }}
                                  className="text-[11px] text-indigo-300 hover:text-rose-300 cursor-pointer px-1"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onOpenReport('comment', c.id, c.content.slice(0, 40))}
                                className="text-[11px] text-indigo-300/70 hover:text-amber-300 cursor-pointer"
                              >
                                <Flag className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                        {editingCommentId === c.id ? (
                          <div className="flex gap-2 pt-1">
                            <input
                              type="text"
                              value={editCommentText}
                              onChange={(e) => setEditCommentText(e.target.value)}
                              className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#1A154A] border border-white/20 text-xs text-white"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/api/study-hub/comments/${c.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ content: editCommentText }),
                                });
                                setEditingCommentId(null);
                                await loadFeed(0, false);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-violet-600 text-xs text-white cursor-pointer"
                            >
                              {isAr ? 'حفظ' : 'Save'}
                            </button>
                          </div>
                        ) : (
                          <p className="text-xs text-indigo-100/85 ps-9">{c.content}</p>
                        )}
                      </div>
                    ))}

                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={commentInputs[p.id] || ''}
                        onChange={(e) => setCommentInputs((prev) => ({ ...prev, [p.id]: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void handleAddComment(p.id);
                          }
                        }}
                        placeholder={isAr ? 'أضف تعليقاً أو إجابة مفيدة...' : 'Add a helpful comment...'}
                        className="flex-1 px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddComment(p.id)}
                        className="p-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}

            {hasMore && (
              <div className="text-center pt-2">
                <button
                  type="button"
                  onClick={() => loadFeed(offset + 8, true)}
                  className="px-5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white cursor-pointer"
                >
                  {isAr ? 'عرض مشاركات أقدم' : 'Load More Posts'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

// =========================================================================
// FEATURED STUDENTS TAB (ALL 6 CATEGORIES + ROTATING SPOTLIGHT + PRIVACY)
// =========================================================================
export const FeaturedStudentsTab: React.FC<{
  lang: Language;
  onOpenProfile: (userId: number) => void;
  onOpenOwnPrivacy: () => void;
}> = ({ lang, onOpenProfile, onOpenOwnPrivacy }) => {
  const isAr = lang === 'ar';
  const [students, setStudents] = useState<HubFeaturedStudent[]>([]);
  const [spotlight, setSpotlight] = useState<HubFeaturedStudent | null>(null);
  const [category, setCategory] = useState<string>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<{ students: HubFeaturedStudent[]; spotlight: HubFeaturedStudent | null }>('/api/study-hub/featured')
      .then((res) => {
        setStudents(res.students);
        setSpotlight(res.spotlight);
      })
      .finally(() => setLoading(false));
  }, []);

  const categories = [
    { id: 'all', ar: 'جميع الفئات', en: 'All Categories' },
    { id: 'star_contributors', ar: 'صناع المعرفة', en: 'Star Contributors' },
    { id: 'helpful_learners', ar: 'المساهمون المتعاونون', en: 'Helpful Learners' },
    { id: 'team_players', ar: 'نجوم الفرق', en: 'Team Players' },
    { id: 'challenge_achievers', ar: 'أبطال التحديات', en: 'Challenge Achievers' },
    { id: 'rising_stars', ar: 'النجوم الصاعدون', en: 'Rising Stars' },
  ];

  const visible = category === 'all' ? students : students.filter((s) => s.category === category);

  return (
    <div className="space-y-5">
      {/* Header & Fair Recognition Criteria Notice */}
      <div className="rounded-3xl bg-[#191445]/90 border border-violet-300/25 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <h2 className="font-display text-lg font-extrabold text-white flex items-center gap-2">
            <Star className="w-5 h-5 text-amber-300 fill-amber-300" />
            <span>{isAr ? 'طلابنا المميزين · التقدير العادل للمساهمات' : 'Featured Students · Fair Community Recognition'}</span>
          </h2>
          <p className="text-xs text-indigo-200/85 leading-relaxed">
            {isAr
              ? 'يعتمد اختيار الطلاب المميزين على معايير موثقة فقط: الشروحات المفيدة، المصادر المشتركة، إتمام أهداف غرف المذاكرة، اجتياز التحديات، والعمل الجماعي — وليس على عدد النقرات أو مدة البقاء متصلاً.'
              : 'Recognition is earned strictly through verified contributions: helpful answers, shared learning resources, completed room goals, challenges passed, and positive teamwork — never click counts or idle login time.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenOwnPrivacy}
          className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold text-white inline-flex items-center gap-2 cursor-pointer"
        >
          <Shield className="w-4 h-4 text-cyan-300" />
          <span>{isAr ? 'إعدادات خصوصية ظهوري' : 'My Privacy Controls'}</span>
        </button>
      </div>

      {/* Category 6: Rotating Student Spotlight */}
      {spotlight && (
        <div className="rounded-3xl bg-gradient-to-r from-[#2D1F6B] via-[#3A247E] to-[#1D255E] border border-cyan-300/35 p-5 shadow-[0_0_28px_rgba(56,189,248,0.18)] flex flex-col sm:flex-row items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <HubAvatar avatarId={spotlight.avatarId} name={spotlight.displayName} size="xl" crown />
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-cyan-300 flex items-center gap-1.5">
                <Award className="w-4 h-4" />
                <span>{isAr ? 'تسليط الضوء اليوم · Student Spotlight' : 'Rotating Student Spotlight'}</span>
                <span aria-hidden="true">·</span>
                <span>{isAr ? spotlight.categoryLabelAr : spotlight.categoryLabelEn}</span>
              </div>
              <h3 className="font-display text-xl font-extrabold text-white">{spotlight.displayName}</h3>
              <p className="text-xs text-indigo-100/90 max-w-xl">
                {isAr ? spotlight.reasonAr : spotlight.reasonEn}
              </p>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-indigo-200/90 tabular-nums pt-0.5">
                <span>{isAr ? `${spotlight.verifiedStats.postsCount} منشورات` : `${spotlight.verifiedStats.postsCount} posts`}</span>
                <span aria-hidden="true">·</span>
                <span>{isAr ? `${spotlight.verifiedStats.helpfulVotes} تفاعل مفيد` : `${spotlight.verifiedStats.helpfulVotes} helpful`}</span>
                <span aria-hidden="true">·</span>
                <span>{isAr ? `${spotlight.verifiedStats.resourcesShared} مصادر` : `${spotlight.verifiedStats.resourcesShared} resources`}</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenProfile(spotlight.userId)}
            className="px-4 py-2.5 rounded-xl bg-white text-[#1E1B4B] hover:bg-cyan-50 text-xs font-extrabold whitespace-nowrap cursor-pointer"
          >
            {isAr ? 'عرض الملف العام' : 'View Public Profile'}
          </button>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setCategory(cat.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
              category === cat.id
                ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white'
                : 'bg-[#191445] text-indigo-200 border border-white/10 hover:bg-white/10'
            }`}
          >
            {isAr ? cat.ar : cat.en}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-10 flex items-center justify-center gap-2 text-xs text-indigo-200">
          <Loader2 className="w-4 h-4 animate-spin" />
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-3xl bg-[#191445]/85 border border-dashed border-violet-300/30 p-8 text-center space-y-2">
          <Star className="w-8 h-8 text-amber-300 mx-auto" />
          <h3 className="font-display text-sm font-extrabold text-white">
            {isAr ? 'لا يوجد طلاب مميزون في هذه الفئة بعد' : 'No featured students in this category yet'}
          </h3>
          <p className="text-xs text-indigo-200/80 max-w-md mx-auto">
            {isAr
              ? 'يتم ترشيح الطلاب الحقيقيين تلقائياً فور مشاركتهم في المنشورات المفيدة أو المكتبة المعرفية أو غرف المذاكرة والتحديات.'
              : 'Real students earn featured placement automatically by sharing helpful posts, uploading resources, or completing room goals and challenges.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {visible.map((s) => (
            <button
              key={s.userId}
              type="button"
              onClick={() => onOpenProfile(s.userId)}
              className="text-start rounded-3xl bg-[#191445]/95 hover:bg-[#221B5D] border border-violet-300/25 hover:border-cyan-300/50 p-5 space-y-3 transition-all cursor-pointer"
            >
              <div className="flex items-center gap-3.5">
                <HubAvatar avatarId={s.avatarId} name={s.displayName} size="lg" crown />
                <div className="min-w-0">
                  <div className="font-display text-base font-extrabold text-white truncate">{s.displayName}</div>
                  <div className="text-xs font-bold text-cyan-300 mt-0.5">
                    {isAr ? s.categoryLabelAr : s.categoryLabelEn}
                  </div>
                  <div className="text-[11px] text-indigo-300/80 truncate mt-0.5">
                    {s.subjects.join(' · ') || (isAr ? 'مواد عامة' : 'General Studies')}
                  </div>
                </div>
              </div>
              <p className="text-xs text-indigo-100/85 line-clamp-2">{isAr ? s.reasonAr : s.reasonEn}</p>
              <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[11px] text-indigo-200/85 tabular-nums">
                <span>{isAr ? `${s.verifiedStats.helpfulVotes} تقييم مفيد` : `${s.verifiedStats.helpfulVotes} helpful`}</span>
                <span>{isAr ? `${s.verifiedStats.resourcesShared} مصدر` : `${s.verifiedStats.resourcesShared} shared`}</span>
                <span>{isAr ? `${s.verifiedStats.challengesPassed} تحدي` : `${s.verifiedStats.challengesPassed} challenges`}</span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// =========================================================================
// PUBLIC PROFILE & PRIVACY SETTINGS MODAL
// =========================================================================
export const StudentProfileModal: React.FC<{
  lang: Language;
  userId: number;
  onClose: () => void;
  onProfileSaved: () => void;
  onOpenReport: (targetType: string, targetId: number, label: string) => void;
}> = ({ lang, userId, onClose, onProfileSaved, onOpenReport }) => {
  const isAr = lang === 'ar';
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const [displayName, setDisplayName] = useState('');
  const [avatarId, setAvatarId] = useState('girl_headphones');
  const [bio, setBio] = useState('');
  const [subjectsText, setSubjectsText] = useState('');
  const [interestsText, setInterestsText] = useState('');
  const [featuredOptIn, setFeaturedOptIn] = useState(true);
  const [showAchievements, setShowAchievements] = useState(true);
  const [showSquads, setShowSquads] = useState(true);
  const [showActivity, setShowActivity] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setLoading(true);
    apiRequest<any>(`/api/study-hub/profiles/${userId}`)
      .then((res) => {
        setData(res);
        setDisplayName(res.profile.displayName || '');
        setAvatarId(res.profile.avatarId || 'girl_headphones');
        setBio(res.profile.bio || '');
        setSubjectsText((res.profile.subjects || []).join(', '));
        setInterestsText((res.profile.interests || []).join(', '));
        setFeaturedOptIn(Boolean(res.profile.featuredOptIn));
        setShowAchievements(Boolean(res.profile.showAchievements));
        setShowSquads(Boolean(res.profile.showSquads));
        setShowActivity(Boolean(res.profile.showActivity));
      })
      .catch((e) => setErr(getLocalizedError(e, lang)))
      .finally(() => setLoading(false));
  }, [userId, lang]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    try {
      await apiRequest('/api/study-hub/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName,
          avatarId,
          bio,
          subjects: subjectsText.split(',').map((s) => s.trim()).filter(Boolean),
          interests: interestsText.split(',').map((s) => s.trim()).filter(Boolean),
          featuredOptIn,
          showAchievements,
          showSquads,
          showActivity,
        }),
      });
      setEditing(false);
      onProfileSaved();
      onClose();
    } catch (e2) {
      setErr(getLocalizedError(e2, lang));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-[#171242] border border-violet-300/30 p-6 text-white space-y-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <h3 className="font-display text-base font-extrabold">
            {isAr ? 'الملف التعليمي العام' : 'Student Community Profile'}
          </h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {err && <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100">{err}</div>}

        {loading ? (
          <div className="py-10 flex justify-center">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : data ? (
          editing && data.isSelf ? (
            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-indigo-200 mb-2">
                  {isAr ? 'اختر شخصية أفاتار كرتونية (بدون حاجة لصورة شخصية)' : 'Choose Avatar (No Personal Photo Required)'}
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                  {AVATAR_CATALOG.map((av) => (
                    <button
                      key={av.id}
                      type="button"
                      onClick={() => setAvatarId(av.id)}
                      className={`p-2 rounded-2xl border flex flex-col items-center gap-1 cursor-pointer ${
                        avatarId === av.id ? 'bg-violet-600/35 border-cyan-300' : 'bg-white/5 border-white/10'
                      }`}
                    >
                      <HubAvatar avatarId={av.id} name={av.labelEn} size="sm" />
                      <span className="text-[10px] text-center truncate w-full">{isAr ? av.labelAr : av.labelEn}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-indigo-200 mb-1">
                    {isAr ? 'الاسم المعروض في المجتمع' : 'Public Display Name'}
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-indigo-200 mb-1">
                    {isAr ? 'المواد الدراسية العامة' : 'Public Subjects'}
                  </label>
                  <input
                    type="text"
                    value={subjectsText}
                    onChange={(e) => setSubjectsText(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-indigo-200 mb-1">
                  {isAr ? 'نبذة تعليمية مختصرة (بدون معلومات اتصال)' : 'Short Educational Bio'}
                </label>
                <textarea
                  rows={2}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-indigo-200 mb-1">
                  {isAr ? 'اهتمامات الدراسة' : 'Study Interests'}
                </label>
                <input
                  type="text"
                  value={interestsText}
                  onChange={(e) => setInterestsText(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
                />
              </div>

              <div className="p-3.5 rounded-2xl bg-[#100C31] border border-white/10 space-y-2">
                <div className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5" />
                  <span>{isAr ? 'إعدادات الخصوصية والظهور' : 'Public Visibility & Privacy Controls'}</span>
                </div>
                {(
                  [
                    [featuredOptIn, setFeaturedOptIn, isAr ? 'السماح بالظهور في قائمة الطلاب المميزين' : 'Allow appearing in Featured Students'],
                    [showAchievements, setShowAchievements, isAr ? 'إظهار شارات وإنجازات المجتمع' : 'Show community achievement badges'],
                    [showSquads, setShowSquads, isAr ? 'إظهار الفرق الدراسية العامة المنضم لها' : 'Show joined public squads'],
                    [showActivity, setShowActivity, isAr ? 'إظهار المشاركات والمصادر التعليمية العامة' : 'Show public posts and shared resources'],
                  ] as const
                ).map(([val, setter, lbl], idx) => (
                  <label key={idx} className="flex items-center gap-2.5 text-xs text-indigo-100 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={val}
                      onChange={(e) => setter(e.target.checked)}
                      className="accent-violet-500"
                    />
                    <span>{lbl}</span>
                  </label>
                ))}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-4 py-2 rounded-xl bg-white/10 text-xs font-semibold cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-violet-600 text-xs font-bold cursor-pointer"
                >
                  {saving ? '...' : isAr ? 'حفظ التغييرات' : 'Save Profile'}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <HubAvatar avatarId={data.profile.avatarId} name={data.profile.displayName} size="xl" crown={Boolean(data.recognition)} />
                  <div>
                    <h4 className="font-display text-xl font-extrabold">{data.profile.displayName}</h4>
                    {data.recognition && (
                      <div className="text-xs font-bold text-amber-300 mt-0.5">
                        {isAr ? data.recognition.categoryLabelAr : data.recognition.categoryLabelEn}
                      </div>
                    )}
                    <div className="text-xs text-indigo-200/80 mt-1">
                      {(data.profile.subjects || []).join(' · ')}
                    </div>
                  </div>
                </div>

                {data.isSelf ? (
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>{isAr ? 'تعديل الملف والخصوصية' : 'Edit Profile & Privacy'}</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenReport('user', userId, data.profile.displayName)}
                      className="px-3 py-1.5 rounded-xl bg-amber-500/20 text-amber-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      <span>{isAr ? 'إبلاغ' : 'Report'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest('/api/study-hub/block', {
                          method: 'POST',
                          body: JSON.stringify({ targetUserId: userId }),
                        });
                        onProfileSaved();
                        onClose();
                      }}
                      className="px-3 py-1.5 rounded-xl bg-rose-500/20 text-rose-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>{isAr ? 'حظر' : 'Block'}</span>
                    </button>
                  </div>
                )}
              </div>

              {data.profile.bio && (
                <p className="text-xs sm:text-sm text-indigo-100/90 bg-white/5 p-3.5 rounded-2xl border border-white/10">
                  {data.profile.bio}
                </p>
              )}

              <div className="text-[11px] text-cyan-200/80 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5" />
                <span>
                  {isAr
                    ? 'ملف آمن للطلاب: لا يظهر البريد الإلكتروني أو رقم الهاتف أو التقارير أو الجدول الشخصي للآخرين.'
                    : 'Safe student profile: email, phone, private schedules, and private reports are never shared.'}
                </span>
              </div>

              {data.achievements?.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-indigo-200">{isAr ? 'الشارات والإنجازات' : 'Community Badges'}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {data.achievements.map((a: any) => (
                      <div key={a.code} className="p-2.5 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2">
                        <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span className="text-xs font-semibold">{isAr ? a.title_ar : a.title_en}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(data.publicPosts?.length > 0 || data.publicResources?.length > 0) && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-indigo-200">{isAr ? 'أحدث المساهمات العامة' : 'Recent Public Contributions'}</div>
                  <div className="space-y-1.5">
                    {data.publicPosts.map((p: any) => (
                      <div key={`p-${p.id}`} className="px-3 py-2 rounded-xl bg-white/5 text-xs flex justify-between">
                        <span className="truncate">{p.title}</span>
                        <span className="text-indigo-300 shrink-0">{p.subject_name}</span>
                      </div>
                    ))}
                    {data.publicResources.map((r: any) => (
                      <div key={`r-${r.id}`} className="px-3 py-2 rounded-xl bg-white/5 text-xs flex justify-between">
                        <span className="truncate">{r.title}</span>
                        <span className="text-cyan-300 shrink-0">{r.subject_name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )
        ) : null}
      </div>
    </div>
  );
};
