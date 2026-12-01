import React, { useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Database,
  RotateCcw,
  Search,
  Star,
  Trash2,
  X,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import {
  DashboardSnapshot,
  Language,
  MaterialItem,
  MaterialsLibraryOverview,
  MaterialsSearchResult,
  SubjectItem,
} from '../../types';
import {
  formatBytes,
  formatRelativeTime,
  getMaterialCategoryMeta,
  SUBJECT_COLOR_PRESETS,
  SUBJECT_ICON_CHOICES,
} from './materialsHelpers';
import { renderCategoryBadgeIcon, renderSubjectIcon } from './MyMaterialsHome';

// 1. CREATE / EDIT / DELETE SUBJECT MODAL
export const SubjectFormModal: React.FC<{
  lang: Language;
  editing: SubjectItem | null;
  onClose: () => void;
  onSaved: (snapshot?: DashboardSnapshot, toast?: string) => Promise<void>;
}> = ({ lang, editing, onClose, onSaved }) => {
  const isAr = lang === 'ar';
  const [name, setName] = useState(editing ? (isAr ? editing.name_ar || editing.name : editing.name) : '');
  const [description, setDescription] = useState(editing?.description || '');
  const [color, setColor] = useState(editing?.color || '#7C3AED');
  const [icon, setIcon] = useState(editing?.icon || 'book');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError(isAr ? 'اكتب اسم المادة الأول.' : 'Please enter subject name.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (editing) {
        const res = await apiRequest<{ snapshot: DashboardSnapshot }>(`/api/subjects/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: name.trim(),
            nameAr: name.trim(),
            description: description.trim(),
            color,
            icon,
          }),
        });
        await onSaved(res.snapshot, isAr ? 'اتعدلت المادة بنجاح!' : 'Subject updated!');
      } else {
        await apiRequest('/api/subjects', {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            nameAr: name.trim(),
            description: description.trim(),
            color,
            icon,
          }),
        });
        await onSaved(undefined, isAr ? 'اتضافت المادة الجديدة!' : 'Subject created!');
      }
      onClose();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#050314]/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#161240] rounded-[24px] border border-violet-300/30 shadow-2xl overflow-hidden text-indigo-100">
        <div className="px-5 py-4 bg-[#221A5B] border-b border-violet-300/20 flex items-center justify-between">
          <h3 className="font-display text-base font-extrabold text-white">
            {editing ? (isAr ? 'تعديل بيانات المادة' : 'Edit Subject') : isAr ? 'ضيف مادة جديدة' : 'Add New Subject'}
          </h3>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-indigo-200 hover:bg-violet-500/20 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs font-bold text-rose-200">{error}</div>}
          <div>
            <label className="block text-xs font-bold text-indigo-100 mb-1">{isAr ? 'اسم المادة' : 'Subject Name'}</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={isAr ? 'مثلاً: الفيزياء أو الرياضيات' : 'e.g., Physics or Math'}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#100C2E] border border-violet-300/25 text-white placeholder:text-indigo-300/60 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-indigo-100 mb-1">{isAr ? 'وصف مختصر (اختياري)' : 'Description (Optional)'}</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={isAr ? 'مثلاً: منهج الصف الثالث الثانوي' : 'Optional description'}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#100C2E] border border-violet-300/25 text-white placeholder:text-indigo-300/60 text-xs"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-indigo-100 mb-1.5">{isAr ? 'اللون' : 'Color'}</label>
            <div className="flex flex-wrap gap-2">
              {SUBJECT_COLOR_PRESETS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => setColor(c.hex)}
                  className={`w-8 h-8 rounded-full border-2 cursor-pointer transition-transform ${
                    color === c.hex ? 'border-cyan-300 ring-2 ring-cyan-400/40 scale-110' : 'border-white/30'
                  }`}
                  style={{ backgroundColor: c.hex }}
                  title={isAr ? c.labelAr : c.labelEn}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-indigo-100 mb-1.5">{isAr ? 'الأيقونة' : 'Icon'}</label>
            <div className="grid grid-cols-4 gap-2">
              {SUBJECT_ICON_CHOICES.map((ic) => (
                <button
                  key={ic.id}
                  type="button"
                  onClick={() => setIcon(ic.id)}
                  className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 text-[10px] font-bold cursor-pointer ${
                    icon === ic.id
                      ? 'border-cyan-400 bg-violet-500/25 text-cyan-200'
                      : 'border-violet-300/20 bg-[#100C2E] text-indigo-200 hover:bg-[#221A5B]'
                  }`}
                >
                  {renderSubjectIcon(ic.id, 'w-4 h-4')}
                  <span className="truncate w-full text-center">{isAr ? ic.labelAr.split('/')[0] : ic.labelEn.split('/')[0]}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-violet-300/15">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[#100C2E] border border-violet-300/25 text-indigo-200 hover:bg-[#221A5B] text-xs font-bold cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold shadow cursor-pointer disabled:opacity-50"
            >
              {saving ? '...' : isAr ? 'حفظ المادة' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// 2. SUBJECT SAFE DELETE CONFIRM MODAL
export const DeleteSubjectConfirmModal: React.FC<{
  lang: Language;
  subject: SubjectItem;
  onClose: () => void;
  onConfirm: (trashFiles: boolean) => Promise<void>;
}> = ({ lang, subject, onClose, onConfirm }) => {
  const isAr = lang === 'ar';
  const [trashFiles, setTrashFiles] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="fixed inset-0 z-50 bg-[#050314]/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#161240] rounded-[24px] border border-rose-400/35 max-w-md w-full p-5 space-y-4 shadow-2xl text-indigo-100">
        <div className="flex items-center gap-2 text-rose-400">
          <AlertTriangle className="w-5 h-5" />
          <h3 className="font-display text-base font-extrabold text-white">
            {isAr ? `حذف مادة "${subject.name_ar || subject.name}"؟` : `Delete "${subject.name}"?`}
          </h3>
        </div>
        <p className="text-xs text-indigo-200 leading-relaxed">
          {isAr
            ? `المادة دي مرتبطة بـ ${subject.files_count ?? 0} ملف. تحب نعمل إيه في الملفات اللي جواها؟ (نتائج اختباراتك وتقاريرك القديمة هتفضل محفوظة بأمان).`
            : `This subject contains ${subject.files_count ?? 0} files. Historical quiz scores and reports will always remain safe.`}
        </p>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-2 text-xs">
          <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#100C2E] border border-violet-300/25 cursor-pointer">
            <input type="radio" checked={!trashFiles} onChange={() => setTrashFiles(false)} />
            <span className="font-bold text-white">
              {isAr ? 'خلي الملفات في المكتبة العامة بدون حذف' : 'Keep files in General Library'}
            </span>
          </label>
          <label className="flex items-center gap-2 p-2.5 rounded-xl bg-rose-500/15 border border-rose-400/35 cursor-pointer">
            <input type="radio" checked={trashFiles} onChange={() => setTrashFiles(true)} />
            <span className="font-bold text-rose-200">
              {isAr ? 'انقل الملفات لسلة المحذوفات' : 'Move linked files to Trash'}
            </span>
          </label>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[#100C2E] border border-violet-300/25 text-indigo-200 hover:bg-[#221A5B] text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            {isAr ? 'تراجع' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onConfirm(trashFiles);
              } catch (err) {
                setError(getLocalizedError(err, lang));
              } finally {
                setBusy(false);
              }
            }}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            {busy ? '...' : isAr ? 'تأكيد الحذف' : 'Delete Subject'}
          </button>
        </div>
      </div>
    </div>
  );
};

// 3. SEARCH RESULTS FULL VIEW
export const SearchResultsView: React.FC<{
  lang: Language;
  overview: MaterialsLibraryOverview;
  initialQuery: string;
  onBack: () => void;
  onOpenMaterial: (id: number) => void;
}> = ({ lang, overview, initialQuery, onBack, onOpenMaterial }) => {
  const isAr = lang === 'ar';
  const BackIcon = isAr ? ArrowRight : ArrowLeft;
  const [q, setQ] = useState(initialQuery);
  const [subjectId, setSubjectId] = useState('');
  const [category, setCategory] = useState('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [results, setResults] = useState<MaterialsSearchResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchedOnce, setSearchedOnce] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const runSearch = async (queryText = q) => {
    setLoading(true);
    setSearchError(null);
    try {
      const params = new URLSearchParams();
      if (queryText.trim()) params.set('q', queryText.trim());
      if (subjectId) params.set('subjectId', subjectId);
      if (category !== 'all') params.set('category', category);
      if (favoritesOnly) params.set('favorites', '1');
      const res = await apiRequest<{ results: MaterialsSearchResult[] }>(`/api/materials/search?${params.toString()}`);
      setResults(res.results);
      setSearchedOnce(true);
    } catch (err) {
      setSearchError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    runSearch(initialQuery);
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#0D0A2B] via-[#110D38] to-[#0B0824] px-4 sm:px-7 py-5 text-indigo-100">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="bg-[#181343]/95 rounded-[24px] border border-violet-300/25 p-5 space-y-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="p-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 border border-violet-300/25 text-cyan-300 cursor-pointer"
            >
              <BackIcon className="w-5 h-5" />
            </button>
            <div>
              <h2 className="font-display text-lg font-extrabold text-white">
                {isAr ? 'البحث في كل موادك' : 'Search Materials Library'}
              </h2>
              <p className="text-xs text-indigo-200/80">
                {isAr ? 'ابحث بالعنوان أو المادة أو الوسم أو كلمة جوه محتوى الملفات.' : 'Search across titles, tags, and extracted file content.'}
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              runSearch(q);
            }}
            className="grid grid-cols-1 md:grid-cols-12 gap-2.5"
          >
            <div className="md:col-span-5 relative">
              <Search className="w-4 h-4 text-indigo-300 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={isAr ? 'اكتب كلمة البحث...' : 'Search keyword...'}
                className="w-full ps-9 pe-3 py-2 rounded-xl bg-[#100C2E] border border-violet-300/25 text-white placeholder:text-indigo-300/60 text-xs"
              />
            </div>
            <select
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
              className="md:col-span-3 px-3 py-2 rounded-xl border border-violet-300/25 text-xs bg-[#100C2E] text-white"
            >
              <option value="">{isAr ? 'كل المواد' : 'All Subjects'}</option>
              {overview.subjects.filter((s) => !s.is_archived).map((s) => (
                <option key={s.id} value={s.id}>{isAr ? s.name_ar || s.name : s.name}</option>
              ))}
            </select>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="md:col-span-2 px-3 py-2 rounded-xl border border-violet-300/25 text-xs bg-[#100C2E] text-white"
            >
              <option value="all">{isAr ? 'كل الأنواع' : 'All Types'}</option>
              <option value="pdf">PDF</option>
              <option value="word">Word</option>
              <option value="powerpoint">PPT</option>
              <option value="video">{isAr ? 'فيديو' : 'Video'}</option>
              <option value="note">{isAr ? 'ملاحظة' : 'Note'}</option>
              <option value="link">{isAr ? 'رابط' : 'Link'}</option>
            </select>
            <button
              type="submit"
              className="md:col-span-2 px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold cursor-pointer"
            >
              {isAr ? 'بحث' : 'Search'}
            </button>
          </form>

          <label className="inline-flex items-center gap-2 text-xs font-bold text-indigo-100 cursor-pointer">
            <input type="checkbox" checked={favoritesOnly} onChange={(e) => setFavoritesOnly(e.target.checked)} />
            <span>{isAr ? 'في المفضلة فقط ★' : 'Favorites only'}</span>
          </label>
        </div>

        {searchError ? (
          <div className="p-4 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
            <span>{searchError}</span>
          </div>
        ) : loading ? (
          <div className="py-12 text-center text-sm text-indigo-200/80">...</div>
        ) : searchedOnce && results.length === 0 ? (
          <div className="bg-[#181343]/95 rounded-2xl border border-violet-300/25 p-10 text-center text-sm text-indigo-200/80">
            {isAr ? 'مفيش ملفات مطابقة للبحث ده. جرب كلمة تانية.' : 'No matching materials found.'}
          </div>
        ) : (
          <div className="space-y-2.5">
            {results.map((r) => {
              const cat = getMaterialCategoryMeta(r.content_category, r.mime_type);
              return (
                <div
                  key={r.id}
                  onClick={() => onOpenMaterial(r.id)}
                  className="bg-[#181343]/95 hover:bg-[#221A5B] rounded-2xl border border-violet-300/25 hover:border-cyan-400/45 p-4 flex items-start justify-between gap-3 cursor-pointer shadow-sm"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span className={`w-10 h-10 rounded-xl ${cat.bg} ${cat.text} flex items-center justify-center shrink-0`}>
                      {renderCategoryBadgeIcon(r.content_category, r.mime_type)}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="text-sm font-extrabold text-white">{r.title}</div>
                      <div className="text-[11px] text-indigo-200/75">
                        {(isAr ? r.subject_name_ar || r.subject_name : r.subject_name) || (isAr ? 'عام' : 'General')} ·{' '}
                        {isAr ? cat.labelAr : cat.labelEn}
                        {r.matchedPage ? ` · ${isAr ? `صفحة ${r.matchedPage}` : `Page ${r.matchedPage}`}` : ''}
                      </div>
                      {r.snippet && <p className="text-xs text-indigo-200/85 line-clamp-2">{r.snippet}</p>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

// 4. ALL SUBJECTS + ARCHIVED MODAL
export const AllSubjectsModal: React.FC<{
  lang: Language;
  subjects: SubjectItem[];
  onClose: () => void;
  onOpenSubject: (id: number) => void;
  onRestoreSubject: (id: number) => Promise<void>;
}> = ({ lang, subjects, onClose, onOpenSubject, onRestoreSubject }) => {
  const isAr = lang === 'ar';
  const active = subjects.filter((s) => !s.is_archived);
  const archived = subjects.filter((s) => Boolean(s.is_archived));
  const [restoringId, setRestoringId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="fixed inset-0 z-50 bg-[#050314]/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#161240] rounded-[24px] border border-violet-300/30 max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl text-indigo-100">
        <div className="px-5 py-4 bg-[#221A5B] border-b border-violet-300/20 flex items-center justify-between">
          <h3 className="font-display text-base font-extrabold text-white">
            {isAr ? 'كل المواد الدراسية والأرشيف' : 'All Subjects & Archive'}
          </h3>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-indigo-200 hover:bg-violet-500/20 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {active.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSubject(s.id);
                }}
                className="flex items-center gap-3 p-3.5 rounded-2xl border border-violet-300/25 hover:border-cyan-400/45 bg-[#100C2E] hover:bg-[#221A5B] text-start cursor-pointer"
              >
                <div className="w-10 h-10 rounded-xl text-white flex items-center justify-center shrink-0" style={{ backgroundColor: s.color || '#7C3AED' }}>
                  {renderSubjectIcon(s.icon, 'w-5 h-5')}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-white truncate">{isAr ? s.name_ar || s.name : s.name}</div>
                  <div className="text-xs text-indigo-200/75">{s.files_count ?? 0} {isAr ? 'ملف' : 'files'}</div>
                </div>
              </button>
            ))}
          </div>

          {archived.length > 0 && (
            <div className="space-y-2.5 pt-3 border-t border-violet-300/15">
              <div className="text-xs font-extrabold text-amber-300 flex items-center gap-1.5">
                <Archive className="w-4 h-4" />
                <span>{isAr ? 'مواد مؤرشفة' : 'Archived Subjects'}</span>
              </div>
              {archived.map((s) => (
                <div key={s.id} className="flex items-center justify-between p-3 rounded-xl bg-amber-500/15 border border-amber-400/35">
                  <span className="text-xs font-bold text-white">{isAr ? s.name_ar || s.name : s.name}</span>
                  <button
                    type="button"
                    disabled={restoringId === s.id}
                    onClick={async () => {
                      setRestoringId(s.id);
                      setError(null);
                      try {
                        await onRestoreSubject(s.id);
                      } catch (err) {
                        setError(getLocalizedError(err, lang));
                      } finally {
                        setRestoringId(null);
                      }
                    }}
                    className="px-3 py-1 rounded-lg bg-[#100C2E] border border-amber-400/40 text-xs font-bold text-amber-200 hover:bg-[#221A5B] cursor-pointer disabled:opacity-50"
                  >
                    {restoringId === s.id ? '...' : isAr ? 'استرجاع للأول' : 'Restore'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// 5. FAVORITES / RECENT LIST MODAL
export const QuickCollectionModal: React.FC<{
  lang: Language;
  mode: 'favorites' | 'recent';
  overview: MaterialsLibraryOverview;
  onClose: () => void;
  onOpenMaterial: (id: number) => void;
}> = ({ lang, mode, overview, onClose, onOpenMaterial }) => {
  const isAr = lang === 'ar';
  const [recentTab, setRecentTab] = useState<'opened' | 'added' | 'completed'>('opened');

  const items: MaterialItem[] =
    mode === 'favorites'
      ? overview.favorites
      : recentTab === 'opened'
        ? overview.recentlyOpened
        : recentTab === 'added'
          ? overview.recentlyAdded
          : overview.completedReading;

  return (
    <div className="fixed inset-0 z-50 bg-[#050314]/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#161240] rounded-[24px] border border-violet-300/30 max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl text-indigo-100">
        <div className="px-5 py-4 bg-[#221A5B] border-b border-violet-300/20 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {mode === 'favorites' && <Star className="w-5 h-5 text-amber-400 fill-amber-400" />}
            <h3 className="font-display text-base font-extrabold text-white">
              {mode === 'favorites' ? (isAr ? 'الملفات المفضلة' : 'Favorites') : isAr ? 'آخر الملفات والنشاط' : 'Recent Materials'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-indigo-200 hover:bg-violet-500/20 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-3">
          {mode === 'recent' && (
            <div className="flex flex-wrap gap-1.5 pb-2 border-b border-violet-300/15">
              {(
                [
                  { id: 'opened', ar: 'المفتوحة مؤخراً', en: 'Recently Opened' },
                  { id: 'added', ar: 'المضافة حديثاً', en: 'Recently Added' },
                  { id: 'completed', ar: 'تمت مراجعتها ✓', en: 'Completed Reading' },
                ] as const
              ).map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setRecentTab(tb.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                    recentTab === tb.id
                      ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white'
                      : 'bg-[#100C2E] border border-violet-300/20 text-indigo-200 hover:bg-[#221A5B]'
                  }`}
                >
                  {isAr ? tb.ar : tb.en}
                </button>
              ))}
            </div>
          )}

          {items.length === 0 ? (
            <div className="py-10 text-center text-xs text-indigo-200/70">
              {isAr ? 'لسه مفيش ملفات في القسم ده.' : 'No items here yet.'}
            </div>
          ) : (
            <div className="space-y-2">
              {items.map((m) => {
                const cat = getMaterialCategoryMeta(m.content_category, m.mime_type);
                return (
                  <div
                    key={m.id}
                    onClick={() => {
                      onClose();
                      onOpenMaterial(m.id);
                    }}
                    className="p-3 rounded-2xl border border-violet-300/20 bg-[#100C2E] hover:bg-[#221A5B] flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className={`w-9 h-9 rounded-xl ${cat.bg} ${cat.text} flex items-center justify-center shrink-0`}>
                        {renderCategoryBadgeIcon(m.content_category, m.mime_type)}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white truncate">{m.title}</div>
                        <div className="text-[11px] text-indigo-200/75">
                          {(isAr ? m.subject_name_ar || m.subject_name : m.subject_name) || (isAr ? 'عام' : 'General')} ·{' '}
                          {formatRelativeTime(m.last_accessed_at || m.created_at, lang)}
                        </div>
                      </div>
                    </div>
                    {m.completed_reading ? <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// 6. TRASH VIEW MODAL
export const TrashModal: React.FC<{
  lang: Language;
  trash: MaterialItem[];
  onClose: () => void;
  onRestore: (id: number) => Promise<void>;
  onPermanentDelete: (id: number) => Promise<void>;
}> = ({ lang, trash, onClose, onRestore, onPermanentDelete }) => {
  const isAr = lang === 'ar';
  const [confirmPurgeId, setConfirmPurgeId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="fixed inset-0 z-50 bg-[#050314]/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#161240] rounded-[24px] border border-violet-300/30 max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl text-indigo-100">
        <div className="px-5 py-4 bg-gradient-to-r from-[#221A5B] to-rose-950/60 border-b border-violet-300/20 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Trash2 className="w-5 h-5 text-rose-400" />
            <h3 className="font-display text-base font-extrabold text-white">
              {isAr ? 'سلة المحذوفات' : 'Trash'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-indigo-200 hover:bg-violet-500/20 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-3">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {trash.length === 0 ? (
            <div className="py-10 text-center text-xs text-indigo-200/70">
              {isAr ? 'سلة المحذوفات فاضية!' : 'Trash is empty.'}
            </div>
          ) : (
            trash.map((m) => (
              <div key={m.id} className="p-3.5 rounded-2xl border border-violet-300/25 bg-[#100C2E] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-white truncate">{m.title}</div>
                    <div className="text-[11px] text-indigo-200/75">
                      {formatBytes(m.file_size, lang)}
                      {(m.linked_quizzes_count || m.linked_tasks_count) ? (
                        <span className="text-amber-300 font-semibold ms-2">
                          · {isAr
                            ? `مرتبط بـ ${m.linked_quizzes_count || 0} اختبار و ${m.linked_tasks_count || 0} مهمة`
                            : `Linked to ${m.linked_quizzes_count || 0} quizzes & ${m.linked_tasks_count || 0} tasks`}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === m.id}
                      onClick={async () => {
                        setBusyId(m.id);
                        setError(null);
                        try {
                          await onRestore(m.id);
                        } catch (err) {
                          setError(getLocalizedError(err, lang));
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{isAr ? 'استرجاع' : 'Restore'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyId === m.id}
                      onClick={() => setConfirmPurgeId(m.id)}
                      className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/30 text-rose-200 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {isAr ? 'حذف نهائي' : 'Delete Forever'}
                    </button>
                  </div>
                </div>

                {confirmPurgeId === m.id && (
                  <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/35 text-xs space-y-2">
                    <div className="font-bold text-rose-200">
                      {isAr
                        ? 'متأكد؟ الملف هيتشال نهائياً من المساحة (بس نتائج اختباراتك القديمة هتفضل محفوظة).'
                        : 'Are you sure? This frees disk space permanently (past quiz scores stay intact).'}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyId === m.id}
                        onClick={async () => {
                          setBusyId(m.id);
                          setError(null);
                          try {
                            await onPermanentDelete(m.id);
                            setConfirmPurgeId(null);
                          } catch (err) {
                            setError(getLocalizedError(err, lang));
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer disabled:opacity-50"
                      >
                        {isAr ? 'نعم، احذف نهائياً' : 'Confirm Purge'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmPurgeId(null)}
                        className="px-3 py-1 rounded-lg bg-[#161240] border border-violet-300/25 text-indigo-100 font-bold cursor-pointer"
                      >
                        {isAr ? 'إلغاء' : 'Cancel'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

// 7. STORAGE BREAKDOWN MODAL
export const StorageDetailsModal: React.FC<{
  lang: Language;
  overview: MaterialsLibraryOverview;
  onClose: () => void;
  onOpenTrash: () => void;
}> = ({ lang, overview, onClose, onOpenTrash }) => {
  const isAr = lang === 'ar';
  const { storage } = overview;

  return (
    <div className="fixed inset-0 z-50 bg-[#050314]/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#161240] rounded-[24px] border border-violet-300/30 max-w-lg w-full overflow-hidden shadow-2xl text-indigo-100">
        <div className="px-5 py-4 bg-[#221A5B] border-b border-violet-300/20 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Database className="w-5 h-5 text-cyan-300" />
            <h3 className="font-display text-base font-extrabold text-white">
              {isAr ? 'تفاصيل مساحة التخزين' : 'Storage Overview'}
            </h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-indigo-200 hover:bg-violet-500/20 hover:text-white cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="p-4 rounded-2xl bg-[#100C2E] border border-violet-300/25 space-y-2">
            <div className="flex items-center justify-between text-sm font-extrabold text-white tabular-nums">
              <span>{formatBytes(storage.usedBytes, lang)} / {formatBytes(storage.quotaBytes, lang)}</span>
              <span className="text-cyan-300">{storage.usedPercent}%</span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-[#1E1952] overflow-hidden">
              <div className="h-full bg-gradient-to-r from-[#8B5CF6] to-[#22D3EE]" style={{ width: `${Math.max(4, storage.usedPercent)}%` }} />
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 text-[11px] text-indigo-200 tabular-nums">
              <div>{isAr ? 'الملفات النشطة: ' : 'Active: '}{formatBytes(storage.activeBytes, lang)}</div>
              <div>{isAr ? 'سلة المحذوفات: ' : 'Trash: '}{formatBytes(storage.trashBytes, lang)}</div>
              <div>{isAr ? 'النسخ القديمة: ' : 'Versions: '}{formatBytes(storage.versionBytes, lang)}</div>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-extrabold text-white">{isAr ? 'استهلاك كل مادة' : 'Usage by Subject'}</div>
            {storage.bySubject.map((s) => (
              <div key={s.subject_id} className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-[#100C2E] border border-violet-300/20">
                <span className="font-bold text-white">{isAr ? s.name_ar || s.name : s.name} ({s.files_count})</span>
                <span className="font-mono text-cyan-300 tabular-nums">{formatBytes(s.bytes, lang)}</span>
              </div>
            ))}
          </div>

          {storage.trashFilesCount > 0 && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenTrash();
              }}
              className="w-full py-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/35 text-rose-200 text-xs font-bold cursor-pointer"
            >
              {isAr ? `تفضية سلة المحذوفات (${storage.trashFilesCount} ملف)` : 'Clean up Trash'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
