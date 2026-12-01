import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BrainCircuit,
  CalendarPlus,
  CheckCircle2,
  Compass,
  Download,
  Edit3,
  ExternalLink,
  Headphones,
  History,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  RotateCw,
  Save,
  Search,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiRequest, getAuthToken, getLocalizedError } from '../../api';
import {
  DashboardSnapshot,
  Language,
  MaterialBookmarkItem,
  MaterialChunkItem,
  MaterialItem,
  MaterialNoteItem,
  MaterialsLibraryOverview,
  MaterialVersionItem,
} from '../../types';
import {
  formatBytes,
  formatDurationSeconds,
  formatRelativeTime,
  getMaterialCategoryMeta,
  getMaterialFileUrl,
  getMaterialVersionFileUrl,
} from './materialsHelpers';

interface MaterialViewerModalProps {
  lang: Language;
  materialId: number;
  initialPage?: number | null;
  overview: MaterialsLibraryOverview;
  onClose: () => void;
  onOpenMaterial: (id: number) => void;
  onRefreshLibrary: (snapshot?: DashboardSnapshot, toast?: string) => Promise<void>;
  onAskAiLegacy?: (materialId: number, prompt: string) => void;
  onQuizGenerated: (quizId: number) => void;
  onQuestLaunched: (snapshot: DashboardSnapshot, toast?: string) => void;
}

type SideTab = 'ai' | 'notes' | 'details' | 'versions';

export const MaterialViewerModal: React.FC<MaterialViewerModalProps> = ({
  lang,
  materialId,
  initialPage,
  overview,
  onClose,
  onOpenMaterial,
  onRefreshLibrary,
  onQuizGenerated,
  onQuestLaunched,
}) => {
  const isAr = lang === 'ar';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [material, setMaterial] = useState<MaterialItem | null>(null);
  const [chunks, setChunks] = useState<MaterialChunkItem[]>([]);
  const [versions, setVersions] = useState<MaterialVersionItem[]>([]);
  const [bookmarks, setBookmarks] = useState<MaterialBookmarkItem[]>([]);
  const [notes, setNotes] = useState<MaterialNoteItem[]>([]);
  const [related, setRelated] = useState<Array<{ id: number; title: string; content_category: string; subject_name_ar?: string }>>([]);

  // Viewer interactive controls
  const [sideTab, setSideTab] = useState<SideTab>('ai');
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [inDocSearch, setInDocSearch] = useState('');
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const chunkRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const lastSavedVideoPosRef = useRef(0);
  const [linkStatus, setLinkStatus] = useState<{ checked: boolean; reachable: boolean; msg?: string } | null>(null);

  // Details / Move / Rename
  const [editTitle, setEditTitle] = useState('');
  const [editSubjectId, setEditSubjectId] = useState('');
  const [editUnitId, setEditUnitId] = useState('');
  const [editFolderId, setEditFolderId] = useState('');
  const [newTagInput, setNewTagInput] = useState('');

  // Replace file state
  const [replacing, setReplacing] = useState(false);

  // Note / Bookmark form
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [bookmarkPage, setBookmarkPage] = useState(1);
  const [bookmarkLabel, setBookmarkLabel] = useState('');

  // Quick Task / Quiz / Quest modals inside viewer
  const [showAddTaskBox, setShowAddTaskBox] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDate, setTaskDate] = useState(new Date().toISOString().slice(0, 10));
  const [creatingQuiz, setCreatingQuiz] = useState(false);

  // Suggested Quest approval box
  const [questProposal, setQuestProposal] = useState<{
    title: string;
    description: string;
    subjectId: number | null;
    materialIds: number[];
    unitId: number | null;
    missions: Array<{ order: number; type: string; title: string; description: string; xp: number }>;
  } | null>(null);

  // AI Assistant state
  const [aiActionLoading, setAiActionLoading] = useState(false);
  const [aiQuestion, setAiQuestion] = useState('');
  const [compareMatId, setCompareMatId] = useState<string>('');
  const [aiPageNum, setAiPageNum] = useState<number>(1);
  const [aiResult, setAiResult] = useState<{
    title: string;
    content: string;
    citations: string[];
    notFoundInMaterial?: boolean;
    outputType: string;
  } | null>(null);
  const [savingAiOutput, setSavingAiOutput] = useState(false);

  const showQuickToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((p) => (p === msg ? null : p)), 3800);
  };

  const loadDetails = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        material: MaterialItem;
        chunks: MaterialChunkItem[];
        versions: MaterialVersionItem[];
        bookmarks: MaterialBookmarkItem[];
        notes: MaterialNoteItem[];
        related: Array<{ id: number; title: string; content_category: string; subject_name_ar?: string }>;
      }>(`/api/materials/${materialId}`);
      setMaterial(res.material);
      setChunks(res.chunks);
      setVersions(res.versions);
      setBookmarks(res.bookmarks);
      setNotes(res.notes);
      setRelated(res.related);
      setEditTitle(res.material.title);
      setEditSubjectId(res.material.subject_id ? String(res.material.subject_id) : '');
      setEditUnitId(res.material.unit_id ? String(res.material.unit_id) : '');
      setEditFolderId(res.material.folder_id ? String(res.material.folder_id) : '');
      setTaskTitle(isAr ? `مذاكرة: ${res.material.title}` : `Study: ${res.material.title}`);
      lastSavedVideoPosRef.current = res.material.last_position_seconds || 0;
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDetails();
  }, [materialId]);

  useEffect(() => {
    if (!loading && initialPage && initialPage > 0) {
      setBookmarkPage(initialPage);
      setAiPageNum(initialPage);
      const slideMatchIdx = chunks.findIndex((c) => c.page_number === initialPage);
      if (slideMatchIdx >= 0) {
        setActiveSlideIdx(slideMatchIdx);
      }
      const timer = setTimeout(() => {
        const el = chunkRefs.current[initialPage];
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [loading, initialPage, chunks]);

  const handleToggleFavorite = async () => {
    if (!material) return;
    try {
      const res = await apiRequest<{ isFavorite: boolean }>(`/api/materials/${material.id}/favorite`, { method: 'POST' });
      setMaterial({ ...material, is_favorite: res.isFavorite });
      await onRefreshLibrary();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleToggleCompletedReading = async () => {
    if (!material) return;
    try {
      const nextVal = !material.completed_reading;
      const res = await apiRequest<{ material: MaterialItem }>(`/api/materials/${material.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ completedReading: nextVal }),
      });
      setMaterial(res.material);
      await onRefreshLibrary();
      showQuickToast(nextVal ? (isAr ? 'عاش! اتعلمت كمقروءة ومكتملة.' : 'Marked completed!') : isAr ? 'اتلغت علامة الإتمام.' : 'Unmarked.');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!material) return;
    try {
      const res = await apiRequest<{ material: MaterialItem }>(`/api/materials/${material.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: editTitle.trim() || material.title,
          subjectId: editSubjectId ? Number(editSubjectId) : null,
          unitId: editUnitId ? Number(editUnitId) : null,
          folderId: editFolderId ? Number(editFolderId) : null,
        }),
      });
      setMaterial(res.material);
      await onRefreshLibrary(undefined, isAr ? 'اتحفظت التعديلات!' : 'Updated!');
      showQuickToast(isAr ? 'اتحفظت التفاصيل بنجاح!' : 'Saved!');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleAddTag = async () => {
    if (!material || !newTagInput.trim()) return;
    try {
      const res = await apiRequest<{ tags: Array<{ id: number; name: string; color: string }> }>(`/api/materials/${material.id}/tags`, {
        method: 'POST',
        body: JSON.stringify({ name: newTagInput.trim() }),
      });
      setMaterial({ ...material, tags: res.tags });
      setNewTagInput('');
      await onRefreshLibrary();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleRemoveTag = async (tagId: number) => {
    if (!material) return;
    try {
      await apiRequest(`/api/materials/${material.id}/tags/${tagId}`, { method: 'DELETE' });
      setMaterial({ ...material, tags: (material.tags || []).filter((t) => t.id !== tagId) });
      await onRefreshLibrary();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleReplaceFile = async (file: File | undefined) => {
    if (!material || !file) return;
    setReplacing(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('notes', isAr ? `تحديث من الطالب (${file.name})` : `Replaced with ${file.name}`);
      const token = getAuthToken();
      const resp = await fetch(`/api/materials/${material.id}/replace`, {
        method: 'POST',
        body: fd,
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (!resp.ok) {
        const d = await resp.json().catch(() => ({}));
        throw new Error((isAr ? d.errorAr : d.error) || 'Replace failed');
      }
      await loadDetails();
      await onRefreshLibrary(undefined, isAr ? 'اترفعت النسخة الجديدة مع الاحتفاظ بالقديمة!' : 'New version saved!');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setReplacing(false);
    }
  };

  const handleRestoreVersion = async (versionId: number) => {
    if (!material) return;
    try {
      await apiRequest(`/api/materials/${material.id}/versions/${versionId}/restore`, { method: 'POST' });
      await loadDetails();
      await onRefreshLibrary(undefined, isAr ? 'تم استرجاع النسخة المختارة!' : 'Version restored!');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleRetryProcessing = async () => {
    if (!material) return;
    setReplacing(true);
    try {
      await apiRequest(`/api/materials/${material.id}/retry`, { method: 'POST' });
      await loadDetails();
      showQuickToast(isAr ? 'اتعادت قراءة وتجهيز الملف بنجاح!' : 'Re-processed!');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setReplacing(false);
    }
  };

  const handleAddBookmark = async () => {
    if (!material) return;
    try {
      const vidSec = videoRef.current ? Math.floor(videoRef.current.currentTime || 0) : 0;
      const res = await apiRequest<{ bookmark: MaterialBookmarkItem }>(`/api/materials/${material.id}/bookmarks`, {
        method: 'POST',
        body: JSON.stringify({
          pageNumber: bookmarkPage,
          timestampSeconds: vidSec,
          label: bookmarkLabel.trim() || (vidSec > 0 ? `عند ${formatDurationSeconds(vidSec)}` : `صفحة ${bookmarkPage}`),
        }),
      });
      setBookmarks([res.bookmark, ...bookmarks]);
      setBookmarkLabel('');
      showQuickToast(isAr ? 'اتحفظت العلامة المرجعية!' : 'Bookmark saved!');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!material || !noteBody.trim()) return;
    try {
      const vidSec = videoRef.current ? Math.floor(videoRef.current.currentTime || 0) : undefined;
      const res = await apiRequest<{ note: MaterialNoteItem }>(`/api/materials/${material.id}/notes`, {
        method: 'POST',
        body: JSON.stringify({
          title: noteTitle.trim() || `${material.title} — ملاحظة`,
          content: noteBody.trim(),
          pageNumber: bookmarkPage,
          timestampSeconds: vidSec,
        }),
      });
      setNotes([res.note, ...notes]);
      setNoteTitle('');
      setNoteBody('');
      showQuickToast(isAr ? 'اتحفظت الملاحظة!' : 'Note saved!');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleSaveVideoProgress = async (seconds: number, force = false) => {
    if (!material) return;
    const sec = Math.floor(seconds);
    if (!force && Math.abs(sec - lastSavedVideoPosRef.current) < 8) return;
    lastSavedVideoPosRef.current = sec;
    try {
      await apiRequest(`/api/materials/${material.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ lastPositionSeconds: sec }),
      });
    } catch {
      // ignore silent sync error
    }
  };

  const handleCheckLink = async () => {
    if (!material) return;
    try {
      const res = await apiRequest<{ reachable: boolean; errorAr?: string }>(`/api/materials/${material.id}/check-link`, {
        method: 'POST',
      });
      setLinkStatus({
        checked: true,
        reachable: res.reachable,
        msg: res.reachable ? (isAr ? 'الرابط شغال ومتصل تمام.' : 'Link is active!') : res.errorAr || 'Link unreachable',
      });
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleMoveToTrash = async () => {
    if (!material) return;
    try {
      const res = await apiRequest<{ snapshot: DashboardSnapshot }>(`/api/materials/${material.id}`, {
        method: 'DELETE',
      });
      await onRefreshLibrary(res.snapshot, isAr ? 'اتنقل الملف لسلة المحذوفات.' : 'Moved to Trash.');
      onClose();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  // Cross-module actions
  const handleCreateTaskFromMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!material || !taskTitle.trim()) return;
    try {
      const res = await apiRequest<{ snapshot: DashboardSnapshot }>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: taskTitle.trim(),
          subjectId: material.subject_id,
          materialId: material.id,
          unitId: material.unit_id,
          scheduledDate: taskDate,
          durationMinutes: 30,
          taskType: 'study',
          priority: 'medium',
        }),
      });
      setShowAddTaskBox(false);
      await onRefreshLibrary(res.snapshot);
      showQuickToast(isAr ? 'اتضافت مهمة مذاكرة للملف في خطتك!' : 'Task added to Study Plan!');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleGenerateQuizFromMaterial = async () => {
    if (!material) return;
    setCreatingQuiz(true);
    setError(null);
    try {
      const res = await apiRequest<{ quizId: number }>('/api/quizzes/generate', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: material.subject_id,
          materialId: material.id,
          topicName: material.title,
          difficulty: 'medium',
          questionCount: 5,
          language: lang,
          questionTypes: ['mcq', 'tf', 'short'],
        }),
      });
      onClose();
      onQuizGenerated(res.quizId);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setCreatingQuiz(false);
    }
  };

  const handleSuggestQuest = async () => {
    if (!material) return;
    setAiActionLoading(true);
    setError(null);
    try {
      const proposal = await apiRequest<NonNullable<typeof questProposal>>('/api/quests/suggest-from-materials', {
        method: 'POST',
        body: JSON.stringify({
          materialIds: [material.id],
          unitId: material.unit_id || undefined,
          subjectId: material.subject_id || undefined,
        }),
      });
      setQuestProposal(proposal);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setAiActionLoading(false);
    }
  };

  const handleApproveQuest = async () => {
    if (!questProposal) return;
    try {
      const res = await apiRequest<{ snapshot: DashboardSnapshot }>('/api/quests/from-materials', {
        method: 'POST',
        body: JSON.stringify({
          ...questProposal,
          isSuggested: true,
        }),
      });
      setQuestProposal(null);
      onQuestLaunched(res.snapshot, isAr ? 'اتفتحت رحلة Smart Quest جديدة من الملف!' : 'Quest launched!');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  // AI Material Assistant runner
  const runAiAction = async (action: string, extraQuestion?: string) => {
    if (!material) return;
    setAiActionLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        title: string;
        content: string;
        citations: string[];
        notFoundInMaterial?: boolean;
      }>('/api/materials/ai/assist', {
        method: 'POST',
        body: JSON.stringify({
          materialId: material.id,
          unitId: material.unit_id || undefined,
          compareMaterialId: action === 'compare' && compareMatId ? Number(compareMatId) : undefined,
          pageNumber: action === 'summarize_page' ? aiPageNum : undefined,
          action,
          question: extraQuestion || aiQuestion,
          language: lang,
        }),
      });
      setAiResult({
        ...res,
        outputType: action,
      });
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setAiActionLoading(false);
    }
  };

  const handleSaveAiOutput = async (saveAsMaterial: boolean) => {
    if (!material || !aiResult) return;
    setSavingAiOutput(true);
    try {
      await apiRequest('/api/materials/ai/save-output', {
        method: 'POST',
        body: JSON.stringify({
          materialId: material.id,
          subjectId: material.subject_id,
          unitId: material.unit_id,
          outputType: aiResult.outputType,
          title: aiResult.title,
          content: aiResult.content,
          saveAsMaterial,
        }),
      });
      await loadDetails();
      await onRefreshLibrary();
      showQuickToast(
        saveAsMaterial
          ? isAr
            ? 'اتحفظ كمستند ملخص جديد في مكتبتك!'
            : 'Saved as a new library material!'
          : isAr
            ? 'اتحفظ كملاحظة مرتبطة بالملف!'
            : 'Saved as material note!'
      );
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSavingAiOutput(false);
    }
  };

  if (loading || !material) {
    return (
      <div className="fixed inset-0 z-50 bg-[#050314]/80 backdrop-blur-sm flex items-center justify-center p-4">
        <div className="bg-[#161240] border border-violet-300/30 rounded-3xl p-8 text-center space-y-2 shadow-2xl">
          <Loader2 className="w-7 h-7 animate-spin text-cyan-300 mx-auto" />
          <div className="text-xs font-bold text-indigo-100">{isAr ? 'بنفتح الملف...' : 'Opening material...'}</div>
        </div>
      </div>
    );
  }

  const cat = getMaterialCategoryMeta(material.content_category, material.mime_type);
  const mime = (material.mime_type || '').toLowerCase();
  const isPdf = material.content_category === 'pdf' || mime.includes('pdf');
  const isImage = material.content_category === 'image' || material.content_category === 'scanned' || mime.startsWith('image/');
  const isVideoFile = mime.startsWith('video/');
  const isAudioFile = material.content_category === 'audio' || mime.startsWith('audio/');
  const isCsv =
    mime === 'text/csv' ||
    Boolean(material.original_name && material.original_name.toLowerCase().endsWith('.csv'));
  const isPpt = material.content_category === 'powerpoint' || mime.includes('presentation');
  const isLink = Boolean(material.url) && !material.original_name;

  const csvRows = isCsv
    ? (material.raw_text || chunks.map((c) => c.content).join('\n'))
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 60)
        .map((line) => line.split(',').map((cell) => cell.trim()))
    : [];

  const filteredChunks = inDocSearch.trim()
    ? chunks.filter((c) => c.content.toLowerCase().includes(inDocSearch.trim().toLowerCase()))
    : chunks;

  const otherMaterials = overview.materials.filter((m) => m.id !== material.id);

  return (
    <div className="fixed inset-0 z-50 bg-[#050314]/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-6xl bg-[#161240] rounded-[26px] border border-violet-300/30 shadow-2xl overflow-hidden flex flex-col max-h-[94vh] my-auto text-indigo-100">
        {/* TOP VIEWER HEADER */}
        <div className="px-4 sm:px-6 py-3.5 bg-[#221A5B] border-b border-violet-300/20 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <span className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold border ${cat.bg} ${cat.text} border-violet-300/25`}>
              {cat.badgeText}
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-extrabold text-white truncate">{material.title}</h2>
              <div className="text-[11px] text-indigo-200/80 flex flex-wrap items-center gap-1.5">
                <span>{(isAr ? material.subject_name_ar || material.subject_name : material.subject_name) || (isAr ? 'عام' : 'General')}</span>
                {material.unit_title && <span>· {material.unit_title}</span>}
                {material.file_size > 0 && <span>· {formatBytes(material.file_size, lang)}</span>}
                <span>· v{material.current_version || 1}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleFavorite}
              className={`p-2 rounded-xl border cursor-pointer ${
                material.is_favorite
                  ? 'bg-amber-500/20 border-amber-400/40 text-amber-300'
                  : 'bg-[#100C2E] border-violet-300/25 text-indigo-300 hover:bg-[#2A226B]'
              }`}
              title={isAr ? 'المفضلة' : 'Favorite'}
            >
              <Star className={`w-4 h-4 ${material.is_favorite ? 'fill-amber-400' : ''}`} />
            </button>

            <button
              type="button"
              onClick={handleToggleCompletedReading}
              className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                material.completed_reading
                  ? 'bg-emerald-600 border-emerald-500 text-white'
                  : 'bg-[#100C2E] border-violet-300/25 text-indigo-100 hover:bg-[#2A226B]'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{material.completed_reading ? (isAr ? 'اتذاكر ✓' : 'Done ✓') : isAr ? 'خلصت قراءته' : 'Mark Read'}</span>
            </button>

            {material.original_name && (
              <a
                href={getMaterialFileUrl(material.id, true)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#100C2E] border border-violet-300/25 text-xs font-bold text-indigo-100 hover:bg-[#2A226B]"
              >
                <Download className="w-3.5 h-3.5 text-cyan-300" />
                <span>{isAr ? 'تحميل' : 'Download'}</span>
              </a>
            )}

            <button
              type="button"
              onClick={handleMoveToTrash}
              className="p-2 rounded-xl bg-[#100C2E] border border-rose-400/35 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
              title={isAr ? 'نقل لسلة المحذوفات' : 'Move to Trash'}
            >
              <Trash2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-[#100C2E] border border-violet-300/25 text-indigo-200 hover:text-white hover:bg-[#2A226B] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* CROSS-MODULE CONNECTION BAR */}
        <div className="px-4 sm:px-6 py-2.5 bg-[#181343] border-b border-violet-300/15 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={creatingQuiz}
              onClick={handleGenerateQuizFromMaterial}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold shadow-sm cursor-pointer disabled:opacity-50"
            >
              <BrainCircuit className="w-3.5 h-3.5" />
              <span>{creatingQuiz ? '...' : isAr ? 'أنشئ اختبار من الملف' : 'Generate Quiz'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAddTaskBox((p) => !p)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-violet-500/20 hover:bg-violet-500/30 border border-violet-300/30 text-cyan-200 text-xs font-bold cursor-pointer"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              <span>{isAr ? 'أضف مهمة لخطتي' : 'Add to Study Plan'}</span>
            </button>

            <button
              type="button"
              disabled={aiActionLoading}
              onClick={handleSuggestQuest}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 text-amber-200 text-xs font-bold cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5 text-amber-300" />
              <span>{isAr ? 'اقترح Smart Quest' : 'Suggest Quest'}</span>
            </button>
          </div>

          {toast && (
            <span className="text-xs font-bold text-emerald-200 bg-emerald-500/20 px-3 py-1 rounded-full border border-emerald-400/40">
              {toast}
            </span>
          )}
        </div>

        {/* Inline Add Task Box */}
        {showAddTaskBox && (
          <form onSubmit={handleCreateTaskFromMaterial} className="px-6 py-3 bg-[#100C2E] border-b border-violet-300/20 flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              className="flex-1 min-w-[200px] px-3 py-1.5 rounded-xl border border-violet-300/25 text-xs bg-[#181343] text-white"
            />
            <input
              type="date"
              value={taskDate}
              onChange={(e) => setTaskDate(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-violet-300/25 text-xs bg-[#181343] text-white"
            />
            <button type="submit" className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold cursor-pointer">
              {isAr ? 'إضافة للجدول' : 'Schedule'}
            </button>
          </form>
        )}

        {/* Quest Suggestion Preview for Student Approval */}
        {questProposal && (
          <div className="px-6 py-3.5 bg-amber-500/15 border-b border-amber-400/30 space-y-2 text-amber-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-amber-200">
                {questProposal.title} — {isAr ? 'مراجعة مراحل الرحلة قبل التفعيل:' : 'Review stages before launching:'}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setQuestProposal(null)}
                  className="px-3 py-1 rounded-lg bg-[#100C2E] border border-violet-300/25 text-indigo-100 text-xs font-bold cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button type="button" onClick={handleApproveQuest} className="px-3.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold cursor-pointer">
                  {isAr ? 'موافق، ابدأ الرحلة!' : 'Approve & Launch'}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {questProposal.missions.map((ms) => (
                <span key={ms.order} className="px-2.5 py-1 rounded-lg bg-[#100C2E] border border-amber-400/30 text-[11px] font-semibold text-amber-200">
                  {ms.order}. {ms.title}
                </span>
              ))}
            </div>
          </div>
        )}

        {error && (
          <div className="mx-6 mt-3 p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs font-bold text-rose-200">
            {error}
          </div>
        )}

        {/* MAIN SPLIT BODY: LEFT VIEWER + RIGHT TOOLS DRAWER */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* LEFT: TYPE-SPECIFIC FILE READER */}
          <div className="lg:col-span-7 border-e border-violet-300/20 overflow-y-auto p-4 sm:p-5 space-y-4 bg-[#0E0B2D]">
            {/* PDF Viewer + Searchable Extracted Chunks */}
            {isPdf && material.original_name && (
              <div className="space-y-3">
                <div className="rounded-2xl overflow-hidden border border-violet-300/30 bg-[#100C2E] h-[360px]">
                  <iframe
                    src={getMaterialFileUrl(material.id)}
                    title={material.title}
                    className="w-full h-full border-0"
                  />
                </div>
              </div>
            )}

            {/* Image Viewer w/ Zoom + Rotate */}
            {isImage && material.original_name && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 bg-[#181343] p-2 rounded-xl border border-violet-300/25">
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} className="p-1.5 rounded-lg bg-violet-500/20 text-cyan-300 cursor-pointer">
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <span className="text-xs font-bold text-white tabular-nums">{Math.round(zoom * 100)}%</span>
                    <button type="button" onClick={() => setZoom((z) => Math.min(2.5, z + 0.25))} className="p-1.5 rounded-lg bg-violet-500/20 text-cyan-300 cursor-pointer">
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={() => setRotation((r) => (r + 90) % 360)} className="p-1.5 rounded-lg bg-violet-500/20 text-cyan-300 cursor-pointer">
                      <RotateCw className="w-4 h-4" />
                    </button>
                  </div>
                  <span className="text-[11px] text-indigo-200/80 flex items-center gap-1">
                    <ImageIcon className="w-3.5 h-3.5" /> {material.original_name}
                  </span>
                </div>
                <div className="rounded-2xl border border-violet-300/25 bg-[#100C2E] p-4 overflow-auto max-h-[400px] flex items-center justify-center">
                  <img
                    src={getMaterialFileUrl(material.id)}
                    alt={material.title}
                    style={{ transform: `scale(${zoom}) rotate(${rotation}deg)` }}
                    className="max-w-full max-h-[360px] object-contain transition-transform"
                  />
                </div>
              </div>
            )}

            {/* Video Player w/ Speed & Auto-save Resume */}
            {isVideoFile && material.original_name && (
              <div className="space-y-2.5">
                <video
                  ref={videoRef}
                  src={getMaterialFileUrl(material.id)}
                  controls
                  onLoadedMetadata={(e) => {
                    const vid = e.currentTarget;
                    vid.playbackRate = playbackRate;
                    if (material.last_position_seconds > 2 && vid.duration > material.last_position_seconds) {
                      vid.currentTime = material.last_position_seconds;
                    }
                  }}
                  onTimeUpdate={(e) => handleSaveVideoProgress(e.currentTarget.currentTime)}
                  onPause={(e) => handleSaveVideoProgress(e.currentTarget.currentTime, true)}
                  className="w-full rounded-2xl border border-violet-300/30 bg-black max-h-[360px]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-[#181343] border border-violet-300/25 text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-white">{isAr ? 'السرعة:' : 'Speed:'}</span>
                    {[0.75, 1, 1.25, 1.5, 2].map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => {
                          setPlaybackRate(sp);
                          if (videoRef.current) videoRef.current.playbackRate = sp;
                        }}
                        className={`px-2 py-0.5 rounded-lg font-bold cursor-pointer ${
                          playbackRate === sp
                            ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white'
                            : 'bg-[#100C2E] text-indigo-200 border border-violet-300/20'
                        }`}
                      >
                        {sp}x
                      </button>
                    ))}
                  </div>
                  {material.last_position_seconds > 0 && (
                    <span className="text-[11px] font-bold text-cyan-300">
                      {isAr ? `آخر نقطة توقف: ${formatDurationSeconds(material.last_position_seconds)}` : `Last pos: ${formatDurationSeconds(material.last_position_seconds)}`}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Audio Player */}
            {isAudioFile && material.original_name && (
              <div className="p-4 rounded-2xl bg-[#181343] border border-cyan-400/35 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-extrabold text-cyan-200">
                  <Headphones className="w-4 h-4 text-cyan-300" />
                  <span>{isAr ? 'مشغّل التسجيل الصوتي' : 'Audio Lecture Player'}</span>
                  <span className="text-[11px] font-normal text-indigo-200/75 truncate">{material.original_name}</span>
                </div>
                <audio controls src={getMaterialFileUrl(material.id)} className="w-full" />
              </div>
            )}

            {/* Structured CSV Table Preview */}
            {isCsv && csvRows.length > 0 && (
              <div className="rounded-2xl bg-[#100C2E] border border-violet-300/25 overflow-hidden">
                <div className="px-4 py-2 bg-[#181343] border-b border-violet-300/20 text-xs font-extrabold text-cyan-200">
                  {isAr ? `معاينة جدول CSV (${csvRows.length} صف)` : `CSV Table Preview (${csvRows.length} rows)`}
                </div>
                <div className="overflow-x-auto max-h-[280px]">
                  <table className="w-full text-start border-collapse text-xs">
                    <thead>
                      <tr className="bg-violet-500/20 text-white">
                        {csvRows[0].map((cell, ci) => (
                          <th key={ci} className="px-3 py-2 border-b border-violet-300/20 font-extrabold whitespace-nowrap">
                            {cell || `Col ${ci + 1}`}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {csvRows.slice(1).map((row, ri) => (
                        <tr key={ri} className="border-b border-white/10 hover:bg-white/5">
                          {row.map((cell, ci) => (
                            <td key={ci} className="px-3 py-1.5 text-indigo-100 whitespace-nowrap">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Educational Link Card + Live Link Checker */}
            {isLink && material.url && (
              <div className="p-5 rounded-2xl bg-gradient-to-br from-sky-950/70 to-violet-950/70 border border-cyan-400/30 space-y-3">
                <div className="flex items-center gap-2 text-cyan-300 font-bold text-sm">
                  <Link2 className="w-5 h-5" />
                  <span>{isAr ? 'مصدر ورابط تعليمي خارجي' : 'External Educational Resource'}</span>
                </div>
                <div className="text-xs text-indigo-100 break-all bg-[#100C2E] p-3 rounded-xl border border-violet-300/20">
                  {material.url}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={material.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{isAr ? 'فتح الرابط بأمان' : 'Open Safe Link'}</span>
                  </a>
                  <button
                    type="button"
                    onClick={handleCheckLink}
                    className="px-3.5 py-2 rounded-xl bg-[#100C2E] border border-violet-300/25 text-xs font-bold text-white hover:bg-[#221A5B] cursor-pointer"
                  >
                    {isAr ? 'فحص حالة الرابط' : 'Check Reachability'}
                  </button>
                  {linkStatus?.checked && (
                    <span className={`text-xs font-bold ${linkStatus.reachable ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {linkStatus.msg}
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* PowerPoint Slide-by-Slide Viewer */}
            {isPpt && chunks.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-white">
                    {isAr ? `شريحة ${activeSlideIdx + 1} من ${chunks.length}` : `Slide ${activeSlideIdx + 1} / ${chunks.length}`}
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={activeSlideIdx === 0}
                      onClick={() => setActiveSlideIdx((i) => Math.max(0, i - 1))}
                      className="px-3 py-1 rounded-lg bg-[#181343] border border-violet-300/25 text-indigo-100 text-xs font-bold disabled:opacity-40 cursor-pointer"
                    >
                      {isAr ? 'السابق' : 'Prev'}
                    </button>
                    <button
                      type="button"
                      disabled={activeSlideIdx >= chunks.length - 1}
                      onClick={() => setActiveSlideIdx((i) => Math.min(chunks.length - 1, i + 1))}
                      className="px-3 py-1 rounded-lg bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                    >
                      {isAr ? 'التالي' : 'Next'}
                    </button>
                  </div>
                </div>
                <div className="p-6 rounded-2xl bg-[#100C2E] border border-violet-300/25 shadow-sm min-h-[220px] whitespace-pre-wrap text-sm text-indigo-100 leading-relaxed">
                  {chunks[activeSlideIdx]?.content}
                </div>
              </div>
            )}

            {/* Search Inside Extracted Text / Structured Word & Note Reader */}
            <div className="bg-[#181343] rounded-2xl border border-violet-300/25 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-white flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-cyan-300" />
                  <span>{isAr ? 'محتوى الملف والصفحات المستخرجة' : 'Extracted Content & Pages'}</span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-indigo-300 absolute start-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={inDocSearch}
                      onChange={(e) => setInDocSearch(e.target.value)}
                      placeholder={isAr ? 'دور جوه الملف...' : 'Find in file...'}
                      className="ps-7 pe-2.5 py-1 rounded-lg bg-[#100C2E] border border-violet-300/25 text-white placeholder:text-indigo-300/60 text-[11px]"
                    />
                  </div>
                  {!material.ai_processed && (
                    <button
                      type="button"
                      disabled={replacing}
                      onClick={handleRetryProcessing}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-500/20 border border-violet-300/30 text-cyan-200 text-[11px] font-bold cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>{isAr ? 'إعادة التجهيز' : 'Re-process'}</span>
                    </button>
                  )}
                </div>
              </div>

              {filteredChunks.length === 0 ? (
                <div className="text-xs text-indigo-200/80 whitespace-pre-wrap leading-relaxed">
                  {material.raw_text || material.summary || (isAr ? 'لا يوجد نص مستخرج متاح حالياً.' : 'No text extracted yet.')}
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[320px] overflow-y-auto pe-1">
                  {filteredChunks.map((ch) => {
                    const isTargetPage = Boolean(initialPage && initialPage > 0 && ch.page_number === initialPage);
                    return (
                      <div
                        key={ch.id}
                        ref={(el) => {
                          if (el && !chunkRefs.current[ch.page_number]) {
                            chunkRefs.current[ch.page_number] = el;
                          }
                        }}
                        className={`p-3 rounded-xl border space-y-1 transition-all ${
                          isTargetPage
                            ? 'bg-violet-500/20 border-cyan-400 ring-2 ring-cyan-400/30'
                            : 'bg-[#100C2E] border-violet-300/20'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-bold text-cyan-300">
                          <span className="flex items-center gap-1.5">
                            <span>{isAr ? `صفحة / جزء ${ch.page_number}` : `Page ${ch.page_number}`}</span>
                            {isTargetPage && (
                              <span className="px-1.5 py-0.5 rounded bg-cyan-400 text-[#0D0A2B] text-[9px] font-extrabold">
                                {isAr ? 'الصفحة المحددة' : 'Cited Page'}
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setBookmarkPage(ch.page_number);
                              setAiPageNum(ch.page_number);
                              setSideTab('ai');
                            }}
                            className="hover:underline cursor-pointer"
                          >
                            {isAr ? 'اسأل AI عن الصفحة دي' : 'Ask AI about this page'}
                          </button>
                        </div>
                        <p className="text-xs text-indigo-100 whitespace-pre-wrap leading-relaxed">{ch.content}</p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Related Materials */}
            {related.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-extrabold text-white">{isAr ? 'ملفات مرتبطة في نفس المادة/الوحدة' : 'Related Materials'}</div>
                <div className="flex flex-wrap gap-2">
                  {related.map((rm) => (
                    <button
                      key={rm.id}
                      type="button"
                      onClick={() => onOpenMaterial(rm.id)}
                      className="px-3 py-1.5 rounded-xl bg-[#181343] border border-violet-300/25 hover:border-cyan-400 text-xs font-bold text-white cursor-pointer"
                    >
                      {rm.title}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* RIGHT: AI ASSISTANT / NOTES & BOOKMARKS / DETAILS / VERSIONS */}
          <div className="lg:col-span-5 flex flex-col min-h-0 bg-[#161240]">
            <div className="px-4 py-2.5 border-b border-violet-300/20 flex gap-1.5 overflow-x-auto shrink-0">
              {(
                [
                  { id: 'ai', ar: 'مساعد الذكاء الاصطناعي', en: 'AI Assistant', icon: Sparkles },
                  { id: 'notes', ar: `ملاحظات (${notes.length + bookmarks.length})`, en: 'Notes', icon: Bookmark },
                  { id: 'details', ar: 'التفاصيل والوسوم', en: 'Details', icon: Edit3 },
                  { id: 'versions', ar: `النسخ (${versions.length})`, en: 'Versions', icon: History },
                ] as const
              ).map((tb) => {
                const Icon = tb.icon;
                return (
                  <button
                    key={tb.id}
                    type="button"
                    onClick={() => setSideTab(tb.id)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                      sideTab === tb.id
                        ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white'
                        : 'bg-[#100C2E] border border-violet-300/20 text-indigo-200 hover:bg-[#221A5B]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{isAr ? tb.ar : tb.en}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* TAB 1: GROUNDED AI MATERIAL ASSISTANT */}
              {sideTab === 'ai' && (
                <div className="space-y-3.5">
                  <div className="p-3 rounded-2xl bg-[#100C2E] border border-violet-300/20 text-[11px] text-indigo-200 leading-relaxed">
                    {isAr
                      ? 'المساعد بيعتمد على محتوى الملف ده بس، وبيذكر رقم الصفحة/الجزء. لو المعلومة مش موجودة هيقولك بصراحة، ومش هيحفظ أي ملخص إلا بموافقتك.'
                      : 'AI answers strictly from this material with citations and never saves anything without your approval.'}
                  </div>

                  {/* Quick Grounded AI Tools */}
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { id: 'summarize_full', ar: 'لخص الملف كامل', en: 'Summarize File' },
                      { id: 'summarize_page', ar: `لخص صفحة ${aiPageNum}`, en: `Summarize Page ${aiPageNum}` },
                      { id: 'key_ideas', ar: 'الأفكار الرئيسية', en: 'Key Ideas' },
                      { id: 'glossary', ar: 'التعريفات والمصطلحات', en: 'Glossary' },
                      { id: 'flashcards', ar: 'بطاقات مراجعة', en: 'Flashcards' },
                      { id: 'practice_questions', ar: 'أسئلة تدريبية بالحل', en: 'Practice Questions' },
                      { id: 'revision_sheet', ar: 'ورقة مراجعة نهائية', en: 'Revision Sheet' },
                      { id: 'summarize_unit', ar: 'تلخيص الوحدة كلها', en: 'Summarize Unit', disabled: !material.unit_id },
                    ].map((btn) => (
                      <button
                        key={btn.id}
                        type="button"
                        disabled={aiActionLoading || btn.disabled}
                        onClick={() => runAiAction(btn.id)}
                        className="px-2.5 py-2 rounded-xl bg-[#181343] hover:bg-[#221A5B] border border-violet-300/25 text-[11px] font-bold text-indigo-100 text-start cursor-pointer disabled:opacity-40"
                      >
                        {isAr ? btn.ar : btn.en}
                      </button>
                    ))}
                  </div>

                  {/* Compare with another material */}
                  {otherMaterials.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <select
                        value={compareMatId}
                        onChange={(e) => setCompareMatId(e.target.value)}
                        className="flex-1 px-2.5 py-1.5 rounded-xl bg-[#100C2E] border border-violet-300/25 text-white text-[11px]"
                      >
                        <option value="">{isAr ? 'اختر ملف للمقارنة معه...' : 'Compare with file...'}</option>
                        {otherMaterials.map((om) => (
                          <option key={om.id} value={om.id}>{om.title}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!compareMatId || aiActionLoading}
                        onClick={() => runAiAction('compare')}
                        className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-[11px] font-bold cursor-pointer disabled:opacity-40"
                      >
                        {isAr ? 'قارن' : 'Compare'}
                      </button>
                    </div>
                  )}

                  {/* Free Question / Explain Concept / Locate Info */}
                  <div className="space-y-2">
                    <textarea
                      rows={2}
                      value={aiQuestion}
                      onChange={(e) => setAiQuestion(e.target.value)}
                      placeholder={isAr ? 'اسأل أي سؤال من الملف، أو اكتب مصطلح نشرحه أو ندور عليه...' : 'Ask from this file or locate a concept...'}
                      className="w-full px-3 py-2 rounded-xl bg-[#100C2E] border border-violet-300/25 text-white placeholder:text-indigo-300/60 text-xs"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={!aiQuestion.trim() || aiActionLoading}
                        onClick={() => runAiAction('ask_question', aiQuestion)}
                        className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-[11px] font-bold cursor-pointer disabled:opacity-40"
                      >
                        {isAr ? 'اسأل عن الملف' : 'Ask'}
                      </button>
                      <button
                        type="button"
                        disabled={!aiQuestion.trim() || aiActionLoading}
                        onClick={() => runAiAction('explain_concept', aiQuestion)}
                        className="px-3 py-1.5 rounded-xl bg-violet-500/20 border border-violet-300/30 text-indigo-100 text-[11px] font-bold cursor-pointer disabled:opacity-40"
                      >
                        {isAr ? 'اشرح ببساطة' : 'Explain'}
                      </button>
                      <button
                        type="button"
                        disabled={!aiQuestion.trim() || aiActionLoading}
                        onClick={() => runAiAction('locate_info', aiQuestion)}
                        className="px-3 py-1.5 rounded-xl bg-cyan-500/20 border border-cyan-400/30 text-cyan-200 text-[11px] font-bold cursor-pointer disabled:opacity-40"
                      >
                        {isAr ? 'في أي صفحة؟' : 'Locate Info'}
                      </button>
                    </div>
                  </div>

                  {aiActionLoading && (
                    <div className="p-4 rounded-2xl bg-violet-500/15 border border-violet-300/25 flex items-center gap-2 text-xs font-bold text-cyan-200">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{isAr ? 'الذكاء الاصطناعي بيقرأ الملف وبيجهز الرد...' : 'Reading material...'}</span>
                    </div>
                  )}

                  {aiResult && !aiActionLoading && (
                    <div className="p-4 rounded-2xl bg-[#100C2E] border border-violet-300/30 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-extrabold text-white">{aiResult.title}</div>
                        {aiResult.notFoundInMaterial && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/35 text-amber-200 text-[10px] font-bold shrink-0">
                            <AlertTriangle className="w-3 h-3" />
                            <span>{isAr ? 'غير مذكور بالملف' : 'Not in file'}</span>
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-indigo-100 whitespace-pre-wrap leading-relaxed max-h-64 overflow-y-auto">
                        {aiResult.content}
                      </div>
                      {aiResult.citations.length > 0 && (
                        <div className="text-[10px] text-cyan-300 pt-1 border-t border-violet-300/15">
                          <span className="font-bold">{isAr ? 'المصدر: ' : 'Source: '}</span>
                          {aiResult.citations.join(' · ')}
                        </div>
                      )}

                      {/* Explicit student approval buttons to save AI output */}
                      <div className="flex flex-wrap gap-1.5 pt-2 border-t border-violet-300/15">
                        <button
                          type="button"
                          disabled={savingAiOutput}
                          onClick={() => handleSaveAiOutput(false)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#181343] border border-violet-300/30 text-[11px] font-bold text-white hover:bg-[#221A5B] cursor-pointer"
                        >
                          <Save className="w-3 h-3 text-cyan-300" />
                          <span>{isAr ? 'احفظ كملاحظة على الملف' : 'Save as Note'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={savingAiOutput}
                          onClick={() => handleSaveAiOutput(true)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer"
                        >
                          <Save className="w-3 h-3" />
                          <span>{isAr ? 'احفظ كملخص في المكتبة' : 'Save to Library'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: PERSONAL NOTES & BOOKMARKS */}
              {sideTab === 'notes' && (
                <div className="space-y-4">
                  <div className="p-3 rounded-2xl bg-[#100C2E] border border-violet-300/20 space-y-2">
                    <div className="text-xs font-bold text-white">{isAr ? 'إضافة علامة مرجعية' : 'Add Bookmark'}</div>
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        min={1}
                        value={bookmarkPage}
                        onChange={(e) => setBookmarkPage(Math.max(1, Number(e.target.value)))}
                        className="w-16 px-2 py-1.5 rounded-xl border border-violet-300/25 text-xs bg-[#181343] text-white tabular-nums"
                        title="Page"
                      />
                      <input
                        type="text"
                        value={bookmarkLabel}
                        onChange={(e) => setBookmarkLabel(e.target.value)}
                        placeholder={isAr ? 'تسمية العلامة (مثلاً: قانون مهم)' : 'Bookmark label'}
                        className="flex-1 px-2.5 py-1.5 rounded-xl border border-violet-300/25 text-xs bg-[#181343] text-white placeholder:text-indigo-300/60"
                      />
                      <button
                        type="button"
                        onClick={handleAddBookmark}
                        className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold cursor-pointer"
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {bookmarks.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {bookmarks.map((bm) => (
                          <span key={bm.id} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#181343] border border-violet-300/25 text-[11px] font-bold text-cyan-200">
                            <span>{bm.label}</span>
                            {bm.timestamp_seconds > 0 && <span>({formatDurationSeconds(bm.timestamp_seconds)})</span>}
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await apiRequest(`/api/materials/${material.id}/bookmarks/${bm.id}`, { method: 'DELETE' });
                                  setBookmarks(bookmarks.filter((x) => x.id !== bm.id));
                                } catch (err) {
                                  setError(getLocalizedError(err, lang));
                                }
                              }}
                              className="text-indigo-300/70 hover:text-rose-400 cursor-pointer"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <form onSubmit={handleAddNote} className="space-y-2">
                    <div className="text-xs font-bold text-white flex items-center gap-1.5">
                      <MessageSquarePlus className="w-3.5 h-3.5 text-cyan-300" />
                      <span>{isAr ? 'ملاحظاتك الشخصية على الملف' : 'Your Study Notes'}</span>
                    </div>
                    <input
                      type="text"
                      value={noteTitle}
                      onChange={(e) => setNoteTitle(e.target.value)}
                      placeholder={isAr ? 'عنوان الملاحظة...' : 'Note title...'}
                      className="w-full px-3 py-1.5 rounded-xl bg-[#100C2E] border border-violet-300/25 text-white placeholder:text-indigo-300/60 text-xs"
                    />
                    <textarea
                      rows={3}
                      value={noteBody}
                      onChange={(e) => setNoteBody(e.target.value)}
                      placeholder={isAr ? 'اكتب ملاحظاتك أو تلخيصك...' : 'Write your note...'}
                      className="w-full px-3 py-2 rounded-xl bg-[#100C2E] border border-violet-300/25 text-white placeholder:text-indigo-300/60 text-xs"
                    />
                    <button type="submit" className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold cursor-pointer">
                      {isAr ? 'حفظ الملاحظة' : 'Save Note'}
                    </button>
                  </form>

                  <div className="space-y-2">
                    {notes.map((n) => (
                      <div key={n.id} className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/30 text-xs space-y-1">
                        <div className="font-bold text-amber-200">{n.title}</div>
                        <div className="text-indigo-100 whitespace-pre-wrap">{n.content}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 3: DETAILS, RENAME, MOVE, TAGS */}
              {sideTab === 'details' && (
                <div className="space-y-4">
                  <form onSubmit={handleSaveDetails} className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-indigo-100 mb-1">{isAr ? 'اسم الملف' : 'Title'}</label>
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#100C2E] border border-violet-300/25 text-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-indigo-100 mb-1">{isAr ? 'نقل لمادة' : 'Subject'}</label>
                      <select
                        value={editSubjectId}
                        onChange={(e) => {
                          setEditSubjectId(e.target.value);
                          setEditUnitId('');
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-violet-300/25 text-xs bg-[#100C2E] text-white"
                      >
                        <option value="">{isAr ? 'عام' : 'General'}</option>
                        {overview.subjects.filter((s) => !s.is_archived).map((s) => (
                          <option key={s.id} value={s.id}>{isAr ? s.name_ar || s.name : s.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-xs font-bold text-indigo-100 mb-1">{isAr ? 'الوحدة' : 'Unit'}</label>
                        <select value={editUnitId} onChange={(e) => setEditUnitId(e.target.value)} className="w-full px-2.5 py-2 rounded-xl border border-violet-300/25 text-xs bg-[#100C2E] text-white">
                          <option value="">—</option>
                          {overview.units.filter((u) => !editSubjectId || u.subject_id === Number(editSubjectId)).map((u) => (
                            <option key={u.id} value={u.id}>{u.title}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-indigo-100 mb-1">{isAr ? 'المجلد' : 'Folder'}</label>
                        <select value={editFolderId} onChange={(e) => setEditFolderId(e.target.value)} className="w-full px-2.5 py-2 rounded-xl border border-violet-300/25 text-xs bg-[#100C2E] text-white">
                          <option value="">—</option>
                          {overview.folders.filter((f) => !editSubjectId || f.subject_id === Number(editSubjectId) || f.subject_id === null).map((f) => (
                            <option key={f.id} value={f.id}>{f.name}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <button type="submit" className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold cursor-pointer">
                      {isAr ? 'حفظ التعديلات' : 'Save Changes'}
                    </button>
                  </form>

                  {/* Tags management */}
                  <div className="pt-3 border-t border-violet-300/15 space-y-2">
                    <div className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-cyan-300" />
                      <span>{isAr ? 'الوسوم (Tags)' : 'Tags'}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(material.tags || []).map((tg) => (
                        <span key={tg.id} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-violet-500/20 border border-violet-300/30 text-cyan-200 text-[11px] font-bold">
                          #{tg.name}
                          <button type="button" onClick={() => handleRemoveTag(tg.id)} className="hover:text-rose-400 cursor-pointer">×</button>
                        </span>
                      ))}
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={newTagInput}
                        onChange={(e) => setNewTagInput(e.target.value)}
                        placeholder={isAr ? 'ضيف وسم (مهم، امتحان...)' : 'Add tag...'}
                        className="flex-1 px-3 py-1.5 rounded-xl bg-[#100C2E] border border-violet-300/25 text-white placeholder:text-indigo-300/60 text-xs"
                      />
                      <button type="button" onClick={handleAddTag} className="px-3 py-1.5 rounded-xl bg-violet-500/20 border border-violet-300/30 text-cyan-200 text-xs font-bold cursor-pointer">
                        +
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: REPLACE FILE & VERSION HISTORY */}
              {sideTab === 'versions' && (
                <div className="space-y-4">
                  <label className="flex items-center justify-center gap-2 p-3 rounded-2xl border-2 border-dashed border-violet-400/45 bg-[#100C2E] hover:border-cyan-400 text-xs font-bold text-cyan-200 cursor-pointer">
                    <input
                      type="file"
                      onChange={(e) => handleReplaceFile(e.target.files?.[0])}
                      className="hidden"
                      disabled={replacing}
                    />
                    <Upload className="w-4 h-4" />
                    <span>
                      {replacing
                        ? isAr ? 'جاري رفع النسخة الجديدة...' : 'Uploading new version...'
                        : isAr ? 'استبدال الملف بنسخة أحدث (v+1)' : 'Upload Newer Version'}
                    </span>
                  </label>

                  <div className="space-y-2">
                    {versions.map((v) => {
                      const isCurrent = v.version_number === material.current_version;
                      return (
                        <div key={v.id} className={`p-3 rounded-2xl border text-xs space-y-1.5 ${isCurrent ? 'bg-violet-500/20 border-cyan-400/45' : 'bg-[#100C2E] border-violet-300/20'}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-extrabold text-white">
                              {isAr ? `النسخة v${v.version_number}` : `Version v${v.version_number}`}
                              {isCurrent && <span className="ms-2 px-2 py-0.5 rounded-full bg-cyan-400 text-[#0D0A2B] text-[10px] font-extrabold">{isAr ? 'الحالية' : 'Current'}</span>}
                            </span>
                            <span className="text-[11px] text-indigo-200/75">{formatRelativeTime(v.created_at, lang)}</span>
                          </div>
                          {v.notes && <div className="text-indigo-200">{v.notes}</div>}
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="text-[11px] text-indigo-200/75 tabular-nums">{v.file_size > 0 ? formatBytes(v.file_size, lang) : ''}</span>
                            <div className="flex gap-2">
                              {v.original_name && (
                                <a href={getMaterialVersionFileUrl(v.id, true)} className="text-[11px] font-bold text-cyan-300 hover:underline">
                                  {isAr ? 'تحميل' : 'Download'}
                                </a>
                              )}
                              {!isCurrent && (
                                <button
                                  type="button"
                                  onClick={() => handleRestoreVersion(v.id)}
                                  className="text-[11px] font-bold text-emerald-300 hover:underline cursor-pointer"
                                >
                                  {isAr ? 'استرجاع النسخة دي' : 'Restore'}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
