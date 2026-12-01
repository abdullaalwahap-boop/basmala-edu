import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  FileText,
  Link2,
  Loader2,
  RefreshCw,
  Tag,
  X,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import {
  DashboardSnapshot,
  Language,
  MaterialItem,
  MaterialsLibraryOverview,
} from '../../types';
import { formatBytes, uploadMaterialWithProgress } from './materialsHelpers';

interface AddMaterialModalProps {
  lang: Language;
  overview: MaterialsLibraryOverview;
  defaultSubjectId?: number | null;
  defaultUnitId?: number | null;
  defaultFolderId?: number | null;
  onClose: () => void;
  onSuccess: (snapshot?: DashboardSnapshot, message?: string) => void;
  onOpenExisting: (materialId: number) => void;
}

interface UploadQueueItem {
  localId: string;
  file: File;
  title: string;
  progress: number;
  status: 'queued' | 'uploading' | 'processing' | 'done' | 'duplicate' | 'failed';
  errorMsg?: string;
  duplicateMaterial?: MaterialItem;
}

const CATEGORY_CHOICES = [
  { id: 'pdf', ar: 'ملف PDF', en: 'PDF' },
  { id: 'word', ar: 'ملف Word', en: 'Word Document' },
  { id: 'powerpoint', ar: 'عرض تقديمي PPT', en: 'PowerPoint' },
  { id: 'image', ar: 'صورة شرح', en: 'Image' },
  { id: 'scanned', ar: 'ورق / كشكول مصوّر', en: 'Scanned Notes' },
  { id: 'video', ar: 'فيديو شرح', en: 'Video' },
  { id: 'worksheet', ar: 'شيت تمارين', en: 'Worksheet' },
  { id: 'assignment', ar: 'واجب / مشروع', en: 'Assignment' },
  { id: 'note', ar: 'ملاحظات / ملخص', en: 'Study Note' },
  { id: 'link', ar: 'رابط تعليمي', en: 'Link' },
  { id: 'document', ar: 'مستند آخر', en: 'Other Document' },
];

export const AddMaterialModal: React.FC<AddMaterialModalProps> = ({
  lang,
  overview,
  defaultSubjectId,
  defaultUnitId,
  defaultFolderId,
  onClose,
  onSuccess,
  onOpenExisting,
}) => {
  const isAr = lang === 'ar';
  const activeSubjects = overview.subjects.filter((s) => !s.is_archived);

  const [mode, setMode] = useState<'files' | 'link' | 'note'>('files');
  const [subjectId, setSubjectId] = useState<string>(
    defaultSubjectId ? String(defaultSubjectId) : activeSubjects[0]?.id ? String(activeSubjects[0].id) : ''
  );
  const [unitId, setUnitId] = useState<string>(defaultUnitId ? String(defaultUnitId) : '');
  const [folderId, setFolderId] = useState<string>(defaultFolderId ? String(defaultFolderId) : '');
  const [category, setCategory] = useState<string>('pdf');
  const [description, setDescription] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [customTag, setCustomTag] = useState('');

  // Multi-file queue state
  const [queue, setQueue] = useState<UploadQueueItem[]>([]);
  const [uploadingQueue, setUploadingQueue] = useState(false);

  // Single link or note state
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [savingSingle, setSavingSingle] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredUnits = overview.units.filter((u) => !subjectId || u.subject_id === Number(subjectId));
  const filteredFolders = overview.folders.filter((f) => !subjectId || f.subject_id === Number(subjectId) || f.subject_id === null);

  const handleToggleTag = (tagName: string) => {
    setSelectedTags((prev) => (prev.includes(tagName) ? prev.filter((t) => t !== tagName) : [...prev, tagName]));
  };

  const handleAddCustomTag = () => {
    const clean = customTag.trim();
    if (!clean) return;
    if (!selectedTags.includes(clean)) {
      setSelectedTags((prev) => [...prev, clean]);
    }
    setCustomTag('');
  };

  const handleFilesSelected = (filesList: FileList | null) => {
    if (!filesList || filesList.length === 0) return;
    const first = filesList[0];
    const ext = (first.name.split('.').pop() || '').toLowerCase();
    const guessed: Record<string, string> = {
      pdf: 'pdf', doc: 'word', docx: 'word', ppt: 'powerpoint', pptx: 'powerpoint',
      png: 'image', jpg: 'image', jpeg: 'image', webp: 'image',
      mp4: 'video', webm: 'video', mov: 'video', mp3: 'document', wav: 'document', m4a: 'document', ogg: 'document',
      txt: 'note', md: 'note',
    };
    if (guessed[ext]) setCategory(guessed[ext]);
    // Keep the full file name (with .pdf etc.) and never list the same file twice
    setQueue((prev) => {
      const seen = new Set(prev.map((q) => `${q.file.name}|${q.file.size}|${q.file.lastModified}`));
      const newItems: UploadQueueItem[] = [];
      Array.from(filesList).forEach((f, idx) => {
        const key = `${f.name}|${f.size}|${f.lastModified}`;
        if (seen.has(key)) return;
        seen.add(key);
        newItems.push({
          localId: `${Date.now()}-${idx}-${f.name}`,
          file: f,
          title: f.name,
          progress: 0,
          status: 'queued',
        });
      });
      return [...prev, ...newItems];
    });
  };

  const uploadOneItem = async (item: UploadQueueItem, allowDuplicate = false): Promise<boolean> => {
    setQueue((prev) =>
      prev.map((q) => (q.localId === item.localId ? { ...q, status: 'uploading', progress: 5, errorMsg: undefined } : q))
    );

    const fd = new FormData();
    fd.append('file', item.file);
    fd.append('title', item.title.trim() || item.file.name);
    if (description.trim()) fd.append('description', description.trim());
    if (subjectId) fd.append('subjectId', subjectId);
    if (unitId) fd.append('unitId', unitId);
    if (folderId) fd.append('folderId', folderId);
    if (category) fd.append('category', category);
    if (selectedTags.length > 0) fd.append('tags', JSON.stringify(selectedTags));
    if (allowDuplicate) fd.append('allowDuplicate', 'true');

    try {
      const result = await uploadMaterialWithProgress({
        formData: fd,
        onProgress: (pct) => {
          setQueue((prev) =>
            prev.map((q) =>
              q.localId === item.localId
                ? {
                    ...q,
                    progress: pct,
                    status: pct >= 99 ? 'processing' : 'uploading',
                  }
                : q
            )
          );
        },
      });

      if (result.status === 409 && result.data.duplicateDetected) {
        setQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? {
                  ...q,
                  status: 'duplicate',
                  duplicateMaterial: result.data.existingMaterial as MaterialItem | undefined,
                  errorMsg:
                    (isAr ? (result.data.errorAr as string) : (result.data.error as string)) ||
                    (isAr ? 'الملف ده موجود عندك بالفعل.' : 'File already exists.'),
                }
              : q
          )
        );
        return false;
      }

      if (!result.ok) {
        setQueue((prev) =>
          prev.map((q) =>
            q.localId === item.localId
              ? {
                  ...q,
                  status: 'failed',
                  errorMsg:
                    (isAr ? (result.data.errorAr as string) : (result.data.error as string)) ||
                    (isAr ? 'حصلت مشكلة أثناء الرفع.' : 'Upload failed.'),
                }
              : q
          )
        );
        return false;
      }

      setQueue((prev) => prev.map((q) => (q.localId === item.localId ? { ...q, status: 'done', progress: 100 } : q)));
      return true;
    } catch {
      setQueue((prev) =>
        prev.map((q) =>
          q.localId === item.localId
            ? { ...q, status: 'failed', errorMsg: isAr ? 'حصلت مشكلة في الشبكة، جرب تاني.' : 'Network error.' }
            : q
        )
      );
      return false;
    }
  };

  const handleStartUploads = async () => {
    if (queue.length === 0) {
      setError(isAr ? 'اختار ملف واحد على الأقل عشان نرفعه.' : 'Please choose at least one file.');
      return;
    }
    setError(null);
    setUploadingQueue(true);
    let anySuccess = false;
    let anyProblem = false;
    for (const item of queue) {
      if (item.status === 'queued' || item.status === 'failed') {
        const ok = await uploadOneItem(item, false);
        if (ok) anySuccess = true;
        else anyProblem = true;
      }
    }
    setUploadingQueue(false);
    if (anySuccess) {
      onSuccess(undefined, isAr ? 'الملف اترفع واتجهز بنجاح!' : 'Material uploaded successfully!');
      if (!anyProblem) onClose();
    }
  };

  const handleSaveSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError(isAr ? 'اكتب عنوان واضح للمحتوى الأول.' : 'Please enter a title.');
      return;
    }
    if (mode === 'link' && !url.trim()) {
      setError(isAr ? 'حط الرابط التعليمي الأول.' : 'Please enter a URL.');
      return;
    }
    if (mode === 'note' && !noteContent.trim()) {
      setError(isAr ? 'اكتب نص الملاحظة أو الملخص.' : 'Please write note content.');
      return;
    }

    setSavingSingle(true);
    try {
      const res = await apiRequest<{
        snapshot: DashboardSnapshot;
        duplicateDetected?: boolean;
      }>('/api/materials/upload', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim(),
          subjectId: subjectId ? Number(subjectId) : null,
          unitId: unitId ? Number(unitId) : null,
          folderId: folderId ? Number(folderId) : null,
          category: mode === 'link' ? (category === 'video' ? 'video' : 'link') : category === 'note' ? 'note' : category,
          type: mode === 'link' ? 'link' : 'note',
          url: mode === 'link' ? url.trim() : undefined,
          content: mode === 'note' ? noteContent.trim() : undefined,
          tags: selectedTags,
        }),
      });
      onSuccess(res.snapshot, isAr ? 'اتحفظ في مكتبتك بنجاح!' : 'Saved to your library!');
      onClose();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSavingSingle(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#050314]/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-2xl bg-[#161240] rounded-[26px] border border-violet-300/30 shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col text-indigo-100">
        <div className="px-6 py-4 bg-[#221A5B] border-b border-violet-300/20 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="font-display text-lg font-extrabold text-white">
              {isAr ? 'إضافة محتوى لمكتبتك' : 'Add Material to Library'}
            </h2>
            <p className="text-xs text-indigo-200/80">
              {isAr
                ? 'ارفع ملفات، احفظ روابط فيديوهات ومصادر، أو اكتب ملخصاتك.'
                : 'Upload files, save educational links, or write study notes.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-indigo-200 hover:bg-violet-500/20 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
          {/* Source Type Tabs */}
          <div className="grid grid-cols-3 gap-2 p-1 rounded-2xl bg-[#100C2E] border border-violet-300/25">
            <button
              type="button"
              onClick={() => {
                setMode('files');
                setCategory('pdf');
              }}
              className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                mode === 'files'
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white shadow-sm'
                  : 'text-indigo-200 hover:bg-[#221A5B]'
              }`}
            >
              <CloudUpload className="w-4 h-4" />
              <span>{isAr ? 'رفع ملفات' : 'Upload Files'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('link');
                setCategory('link');
              }}
              className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                mode === 'link'
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white shadow-sm'
                  : 'text-indigo-200 hover:bg-[#221A5B]'
              }`}
            >
              <Link2 className="w-4 h-4" />
              <span>{isAr ? 'رابط / فيديو' : 'Link / Video'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('note');
                setCategory('note');
              }}
              className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                mode === 'note'
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white shadow-sm'
                  : 'text-indigo-200 hover:bg-[#221A5B]'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>{isAr ? 'ملاحظة / ملخص' : 'Study Note'}</span>
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs font-semibold text-rose-200">
              {error}
            </div>
          )}

          {/* Organization Meta Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-indigo-100 mb-1">
                {isAr ? 'المادة الدراسية' : 'Subject'}
              </label>
              <select
                value={subjectId}
                onChange={(e) => {
                  setSubjectId(e.target.value);
                  setUnitId('');
                }}
                className="w-full px-3 py-2 rounded-xl border border-violet-300/25 text-xs font-semibold bg-[#100C2E] text-white"
              >
                <option value="">{isAr ? 'مكتبة عامة' : 'General Library'}</option>
                {activeSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {isAr ? s.name_ar || s.name : s.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-indigo-100 mb-1">
                {isAr ? 'تصنيف المحتوى' : 'Category'}
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-violet-300/25 text-xs font-semibold bg-[#100C2E] text-white"
              >
                {CATEGORY_CHOICES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {isAr ? c.ar : c.en}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-indigo-100 mb-1">
                {isAr ? 'الوحدة / الفصل (اختياري)' : 'Unit / Chapter (Optional)'}
              </label>
              <select
                value={unitId}
                onChange={(e) => setUnitId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-violet-300/25 text-xs font-semibold bg-[#100C2E] text-white"
              >
                <option value="">{isAr ? 'بدون وحدة' : 'No unit'}</option>
                {filteredUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-indigo-100 mb-1">
                {isAr ? 'المجلد (اختياري)' : 'Folder (Optional)'}
              </label>
              <select
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-violet-300/25 text-xs font-semibold bg-[#100C2E] text-white"
              >
                <option value="">{isAr ? 'بدون مجلد' : 'Root'}</option>
                {filteredFolders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Tags selector */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-indigo-100 flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-cyan-300" />
              <span>{isAr ? 'وسوم سريعة (Tags)' : 'Tags'}</span>
            </label>
            <div className="flex flex-wrap gap-1.5 items-center">
              {overview.tags.map((tg) => {
                const active = selectedTags.includes(tg.name);
                return (
                  <button
                    key={tg.id}
                    type="button"
                    onClick={() => handleToggleTag(tg.name)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white border-violet-400'
                        : 'bg-[#100C2E] text-indigo-200 border-violet-300/25 hover:bg-[#221A5B]'
                    }`}
                  >
                    #{tg.name}
                  </button>
                );
              })}
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={customTag}
                  onChange={(e) => setCustomTag(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomTag();
                    }
                  }}
                  placeholder={isAr ? '+ وسم جديد' : '+ tag'}
                  className="w-24 px-2.5 py-1 rounded-full bg-[#100C2E] border border-violet-300/25 text-white placeholder:text-indigo-300/60 text-[11px]"
                />
                {customTag.trim() && (
                  <button
                    type="button"
                    onClick={handleAddCustomTag}
                    className="px-2 py-1 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-[11px] font-bold cursor-pointer"
                  >
                    +
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* MODE 1: MULTI-FILE UPLOAD QUEUE */}
          {mode === 'files' && (
            <div className="space-y-4">
              <label className="block border-2 border-dashed border-violet-400/45 hover:border-cyan-400 rounded-2xl bg-[#100C2E]/80 p-6 text-center cursor-pointer transition-colors">
                <input
                  type="file"
                  multiple
                  accept=".pdf,.docx,.pptx,.png,.jpg,.jpeg,.webp,.mp4,.webm,.mov,.mp3,.wav,.m4a,.ogg,.txt,.md,.csv,.json"
                  onChange={(e) => handleFilesSelected(e.target.files)}
                  className="hidden"
                />
                <CloudUpload className="w-8 h-8 text-cyan-300 mx-auto mb-2" />
                <div className="text-sm font-extrabold text-white">
                  {isAr ? 'اضغط هنا عشان تختار ملف أو عدة ملفات مع بعض' : 'Click to select one or multiple files'}
                </div>
                <div className="text-[11px] text-indigo-200/75 mt-1">
                  {isAr
                    ? 'PDF, DOCX, PPTX, صور، فيديو (MP4/WEBM)، صوت (MP3/WAV/M4A/OGG)، CSV/TXT — بحد أقصى 50 MB للملف'
                    : 'PDF, DOCX, PPTX, Images, Video (MP4/WEBM), Audio (MP3/WAV/M4A/OGG), CSV/TXT — max 50 MB per file'}
                </div>
              </label>

              {queue.length > 0 && (
                <div className="space-y-2.5">
                  {queue.map((item) => (
                    <div key={item.localId} className="p-3 rounded-2xl border border-violet-300/25 bg-[#100C2E] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <input
                          type="text"
                          value={item.title}
                          disabled={item.status === 'uploading' || item.status === 'done'}
                          onChange={(e) =>
                            setQueue((prev) =>
                              prev.map((q) => (q.localId === item.localId ? { ...q, title: e.target.value } : q))
                            )
                          }
                          className="flex-1 px-2.5 py-1 rounded-lg bg-[#181343] border border-violet-300/25 text-xs font-bold text-white"
                        />
                        <span className="text-[11px] text-indigo-200/75 tabular-nums shrink-0">
                          {formatBytes(item.file.size, lang)}
                        </span>
                        {item.status !== 'uploading' && item.status !== 'done' && (
                          <button
                            type="button"
                            onClick={() => setQueue((prev) => prev.filter((q) => q.localId !== item.localId))}
                            className="p-1 text-indigo-300/70 hover:text-rose-400 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>

                      {/* Real Upload Progress Bar + Status */}
                      {(item.status === 'uploading' || item.status === 'processing' || item.status === 'done') && (
                        <div className="space-y-1">
                          <div className="w-full h-1.5 rounded-full bg-[#221A5B] overflow-hidden">
                            <div
                              className={`h-full transition-all ${
                                item.status === 'done' ? 'bg-emerald-400' : 'bg-gradient-to-r from-[#8B5CF6] to-[#22D3EE]'
                              }`}
                              style={{ width: `${item.progress}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[11px] font-bold">
                            <span className={item.status === 'done' ? 'text-emerald-300' : 'text-cyan-300'}>
                              {item.status === 'uploading' && (isAr ? `جاري الرفع... ${item.progress}%` : `Uploading ${item.progress}%`)}
                              {item.status === 'processing' && (isAr ? 'جاري التجهيز واستخراج النص...' : 'Processing content...')}
                              {item.status === 'done' && (isAr ? 'جاهز في مكتبتك!' : 'Ready!')}
                            </span>
                            {item.status === 'done' ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                            ) : (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
                            )}
                          </div>
                        </div>
                      )}

                      {item.status === 'failed' && (
                        <div className="flex items-center justify-between gap-2 text-xs text-rose-200 bg-rose-500/15 border border-rose-400/35 px-3 py-2 rounded-xl">
                          <span>{item.errorMsg}</span>
                          <button
                            type="button"
                            onClick={() => uploadOneItem(item, false)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer shrink-0"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>{isAr ? 'إعادة المحاولة' : 'Retry'}</span>
                          </button>
                        </div>
                      )}

                      {item.status === 'duplicate' && (
                        <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/35 space-y-2 text-xs text-amber-100">
                          <div className="flex items-center gap-1.5 font-bold">
                            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                            <span>{item.errorMsg}</span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {item.duplicateMaterial && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenExisting(item.duplicateMaterial!.id);
                                }}
                                className="px-3 py-1.5 rounded-lg bg-[#161240] border border-amber-400/40 font-bold text-white cursor-pointer"
                              >
                                {isAr ? 'افتح النسخة الموجودة' : 'Use Existing'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => uploadOneItem(item, true)}
                              className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-bold cursor-pointer"
                            >
                              {isAr ? 'ضيف نسخة جديدة برضو' : 'Add Copy Anyway'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-violet-300/15">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-[#100C2E] border border-violet-300/25 text-xs font-bold text-indigo-200 hover:bg-[#221A5B] cursor-pointer"
                >
                  {queue.every((q) => q.status === 'done') && queue.length > 0
                    ? isAr
                      ? 'تم، إغلاق'
                      : 'Done'
                    : isAr
                      ? 'إلغاء'
                      : 'Cancel'}
                </button>
                {!(queue.length > 0 && queue.every((q) => q.status === 'done')) && (
                  <button
                    type="button"
                    disabled={uploadingQueue || queue.length === 0 || queue.every((q) => q.status === 'done')}
                    onClick={handleStartUploads}
                    className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold shadow cursor-pointer disabled:opacity-50"
                >
                    {uploadingQueue
                      ? isAr
                        ? 'جاري الرفع...'
                        : 'Uploading...'
                      : isAr
                        ? `رفع ${queue.filter((q) => q.status === 'queued' || q.status === 'failed').length || queue.length} ملف`
                        : 'Upload All'}
                </button>
                )}
              </div>
            </div>
          )}

          {/* MODE 2 / 3: EDUCATIONAL LINK OR STUDY NOTE */}
          {mode !== 'files' && (
            <form onSubmit={handleSaveSingle} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-indigo-100 mb-1">
                  {isAr ? 'العنوان' : 'Title'}
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={mode === 'link' ? (isAr ? 'مثلاً: شرح الدرس الثالث يوتيوب' : 'e.g., Lesson 3 Video') : (isAr ? 'مثلاً: قوانين الفصل الأول' : 'e.g., Chapter 1 Formulas')}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#100C2E] border border-violet-300/25 text-white placeholder:text-indigo-300/60 text-sm"
                />
              </div>

              {mode === 'link' ? (
                <div>
                  <label className="block text-xs font-bold text-indigo-100 mb-1">
                    {isAr ? 'الرابط (URL)' : 'Educational URL'}
                  </label>
                  <input
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#100C2E] border border-violet-300/25 text-white placeholder:text-indigo-300/60 text-sm"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-bold text-indigo-100 mb-1">
                    {isAr ? 'محتوى الملاحظة أو الملخص' : 'Note Content'}
                  </label>
                  <textarea
                    rows={6}
                    value={noteContent}
                    onChange={(e) => setNoteContent(e.target.value)}
                    placeholder={isAr ? 'اكتب ملخصك أو ملاحظاتك هنا...' : 'Write your study notes here...'}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#100C2E] border border-violet-300/25 text-white placeholder:text-indigo-300/60 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-indigo-100 mb-1">
                  {isAr ? 'وصف مختصر (اختياري)' : 'Description (Optional)'}
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-xl bg-[#100C2E] border border-violet-300/25 text-white placeholder:text-indigo-300/60 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-violet-300/15">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-[#100C2E] border border-violet-300/25 text-xs font-bold text-indigo-200 hover:bg-[#221A5B] cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={savingSingle}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold shadow cursor-pointer disabled:opacity-50"
                >
                  {savingSingle ? '...' : isAr ? 'حفظ في المكتبة' : 'Save to Library'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
