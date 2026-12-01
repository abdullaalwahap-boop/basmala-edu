import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  Edit3,
  Folder,
  FolderPlus,
  Grid,
  Layers,
  List,
  Plus,
  Search,
  Sparkles,
  Square,
  Star,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import {
  DashboardSnapshot,
  Language,
  MaterialFolderItem,
  MaterialItem,
  MaterialsLibraryOverview,
  MaterialUnitItem,
  SubjectItem,
} from '../../types';
import { formatBytes, formatRelativeTime, getMaterialCategoryMeta } from './materialsHelpers';
import { renderCategoryBadgeIcon, renderSubjectIcon } from './MyMaterialsHome';

interface SubjectLibraryViewProps {
  lang: Language;
  subject: SubjectItem;
  overview: MaterialsLibraryOverview;
  onBack: () => void;
  onOpenMaterial: (materialId: number) => void;
  onUploadHere: (unitId?: number | null, folderId?: number | null) => void;
  onEditSubject: (subj: SubjectItem) => void;
  onRefreshLibrary: (snapshot?: DashboardSnapshot, toast?: string) => Promise<void>;
}

type LibraryTab = 'all' | 'units' | 'folders' | 'favorites' | 'recent';

export const SubjectLibraryView: React.FC<SubjectLibraryViewProps> = ({
  lang,
  subject,
  overview,
  onBack,
  onOpenMaterial,
  onUploadHere,
  onEditSubject,
  onRefreshLibrary,
}) => {
  const isAr = lang === 'ar';
  const BackIcon = isAr ? ArrowRight : ArrowLeft;
  const ChevronIcon = isAr ? ChevronLeft : ChevronRight;

  const [tab, setTab] = useState<LibraryTab>('all');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [searchQ, setSearchQ] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'title' | 'size'>('newest');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [currentFolderId, setCurrentFolderId] = useState<number | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Unit & Folder creation inline states
  const [showNewUnit, setShowNewUnit] = useState(false);
  const [newUnitTitle, setNewUnitTitle] = useState('');
  const [newUnitType, setNewUnitType] = useState<'unit' | 'chapter' | 'lesson'>('unit');
  const [newUnitParentId, setNewUnitParentId] = useState<number | null>(null);

  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  // Bulk Move modal
  const [showBulkMove, setShowBulkMove] = useState(false);
  const [moveTargetFolderId, setMoveTargetFolderId] = useState<string>('');
  const [moveTargetUnitId, setMoveTargetUnitId] = useState<string>('');

  // Smart Organize preview state
  const [smartOrgProposal, setSmartOrgProposal] = useState<{
    material: MaterialItem;
    reason: string;
    suggestedUnitTitle?: string;
    existingUnitId?: number;
    suggestedFolderName?: string;
    existingFolderId?: number;
    suggestedCategory?: string;
    suggestedTags?: string[];
  } | null>(null);
  const [organizingId, setOrganizingId] = useState<number | null>(null);

  const subjectUnits = useMemo(
    () => overview.units.filter((u) => u.subject_id === subject.id),
    [overview.units, subject.id]
  );
  const subjectFolders = useMemo(
    () => overview.folders.filter((f) => f.subject_id === subject.id),
    [overview.folders, subject.id]
  );

  const subjectMaterials = useMemo(
    () => overview.materials.filter((m) => m.subject_id === subject.id),
    [overview.materials, subject.id]
  );

  const folderBreadcrumb = useMemo(() => {
    const trail: MaterialFolderItem[] = [];
    let cur = subjectFolders.find((f) => f.id === currentFolderId) || null;
    while (cur) {
      trail.unshift(cur);
      cur = subjectFolders.find((f) => f.id === cur!.parent_id) || null;
    }
    return trail;
  }, [subjectFolders, currentFolderId]);

  const childFolders = useMemo(
    () => subjectFolders.filter((f) => (f.parent_id || null) === currentFolderId),
    [subjectFolders, currentFolderId]
  );

  const filteredMaterials = useMemo(() => {
    let list = [...subjectMaterials];
    if (tab === 'favorites') list = list.filter((m) => m.is_favorite);
    if (tab === 'recent') list = list.slice(0, 12);
    if (tab === 'units' && selectedUnitId) list = list.filter((m) => m.unit_id === selectedUnitId);
    if (tab === 'folders') list = list.filter((m) => (m.folder_id || null) === currentFolderId);

    if (categoryFilter !== 'all') {
      list = list.filter((m) => m.content_category === categoryFilter || m.type === categoryFilter);
    }

    if (searchQ.trim()) {
      const q = searchQ.trim().toLowerCase();
      list = list.filter(
        (m) =>
          m.title.toLowerCase().includes(q) ||
          (m.summary || '').toLowerCase().includes(q) ||
          (m.tags || []).some((t) => t.name.toLowerCase().includes(q))
      );
    }

    if (sortBy === 'oldest') list.sort((a, b) => a.id - b.id);
    else if (sortBy === 'title') list.sort((a, b) => a.title.localeCompare(b.title));
    else if (sortBy === 'size') list.sort((a, b) => (b.file_size || 0) - (a.file_size || 0));
    else list.sort((a, b) => b.id - a.id);

    return list;
  }, [subjectMaterials, tab, selectedUnitId, currentFolderId, categoryFilter, searchQ, sortBy]);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleCreateUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUnitTitle.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/materials/units', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: subject.id,
          parentId: newUnitParentId,
          nodeType: newUnitType,
          title: newUnitTitle.trim(),
        }),
      });
      setNewUnitTitle('');
      setShowNewUnit(false);
      await onRefreshLibrary(undefined, isAr ? 'اتضافت الوحدة الجديدة!' : 'Unit added!');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteUnit = async (u: MaterialUnitItem) => {
    setBusy(true);
    try {
      await apiRequest(`/api/materials/units/${u.id}`, { method: 'DELETE' });
      if (selectedUnitId === u.id) setSelectedUnitId(null);
      await onRefreshLibrary(undefined, isAr ? 'اتمسحت الوحدة والملفات فضلت محفوظة.' : 'Unit deleted.');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest('/api/materials/folders', {
        method: 'POST',
        body: JSON.stringify({
          subjectId: subject.id,
          parentId: currentFolderId,
          name: newFolderName.trim(),
        }),
      });
      setNewFolderName('');
      setShowNewFolder(false);
      await onRefreshLibrary(undefined, isAr ? 'اتعمل المجلد الجديد!' : 'Folder created!');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const handleBulkAction = async (action: 'delete' | 'favorite' | 'move') => {
    if (selectedIds.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ snapshot: DashboardSnapshot }>('/api/materials/bulk-action', {
        method: 'POST',
        body: JSON.stringify({
          materialIds: selectedIds,
          action,
          folderId: action === 'move' ? (moveTargetFolderId ? Number(moveTargetFolderId) : null) : undefined,
          unitId: action === 'move' ? (moveTargetUnitId ? Number(moveTargetUnitId) : null) : undefined,
        }),
      });
      setSelectedIds([]);
      setShowBulkMove(false);
      await onRefreshLibrary(
        res.snapshot,
        action === 'delete'
          ? isAr
            ? 'اتنقلت الملفات لسلة المحذوفات.'
            : 'Moved to trash.'
          : isAr
            ? 'اتنفذ التعديل بنجاح!'
            : 'Updated!'
      );
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleFavorite = async (m: MaterialItem) => {
    try {
      await apiRequest(`/api/materials/${m.id}/favorite`, { method: 'POST' });
      await onRefreshLibrary();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleSmartOrganizePreview = async (m: MaterialItem) => {
    setOrganizingId(m.id);
    setError(null);
    try {
      const res = await apiRequest<{
        content: string;
        structured?: {
          reason?: string;
          suggestedUnitTitle?: string;
          existingUnitId?: number;
          suggestedFolderName?: string;
          existingFolderId?: number;
          suggestedCategory?: string;
          suggestedTags?: string[];
        };
      }>('/api/materials/ai/assist', {
        method: 'POST',
        body: JSON.stringify({
          materialId: m.id,
          action: 'smart_organize',
          language: lang,
        }),
      });
      setSmartOrgProposal({
        material: m,
        reason: res.structured?.reason || res.content,
        suggestedUnitTitle: res.structured?.suggestedUnitTitle,
        existingUnitId: res.structured?.existingUnitId,
        suggestedFolderName: res.structured?.suggestedFolderName,
        existingFolderId: res.structured?.existingFolderId,
        suggestedCategory: res.structured?.suggestedCategory,
        suggestedTags: res.structured?.suggestedTags || [],
      });
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setOrganizingId(null);
    }
  };

  const handleApproveSmartOrganize = async () => {
    if (!smartOrgProposal) return;
    setBusy(true);
    try {
      await apiRequest(`/api/materials/${smartOrgProposal.material.id}/ai/apply-organize`, {
        method: 'POST',
        body: JSON.stringify({
          existingUnitId: smartOrgProposal.existingUnitId,
          existingFolderId: smartOrgProposal.existingFolderId,
          suggestedUnitTitle: smartOrgProposal.suggestedUnitTitle,
          suggestedFolderName: smartOrgProposal.suggestedFolderName,
          suggestedCategory: smartOrgProposal.suggestedCategory,
          suggestedTags: smartOrgProposal.suggestedTags,
        }),
      });
      setSmartOrgProposal(null);
      await onRefreshLibrary(undefined, isAr ? 'اتنظم الملف واترتب بموافقتك!' : 'Material organized!');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#0D0A2B] via-[#110D38] to-[#0B0824] px-4 sm:px-7 py-5 text-indigo-100">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Subject Header */}
        <div className="bg-[#181343]/95 rounded-[24px] border border-violet-300/25 shadow-sm p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={onBack}
                className="p-2 rounded-xl bg-violet-500/20 hover:bg-violet-500/30 text-cyan-300 border border-violet-300/25 cursor-pointer"
                aria-label="Back"
              >
                <BackIcon className="w-5 h-5" />
              </button>
              <div
                className="w-12 h-12 rounded-2xl text-white flex items-center justify-center shadow-sm shrink-0"
                style={{ backgroundColor: subject.color || '#7C3AED' }}
              >
                {renderSubjectIcon(subject.icon)}
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white truncate">
                  {isAr ? subject.name_ar || subject.name : subject.name}
                </h1>
                <p className="text-xs text-indigo-200/80 truncate">
                  {subject.description ||
                    (isAr
                      ? `${subjectMaterials.length} ملف · ${subjectUnits.length} وحدة · ${subjectFolders.length} مجلد`
                      : `${subjectMaterials.length} files · ${subjectUnits.length} units`)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onEditSubject(subject)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-violet-500/20 hover:bg-violet-500/30 border border-violet-300/30 text-indigo-100 text-xs font-bold cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5 text-cyan-300" />
                <span>{isAr ? 'إدارة المادة' : 'Manage'}</span>
              </button>
              <button
                type="button"
                onClick={() => onUploadHere(selectedUnitId, currentFolderId)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold shadow cursor-pointer"
              >
                <CloudUpload className="w-4 h-4" />
                <span>{isAr ? 'ضيف محتوى' : 'Add Content'}</span>
              </button>
            </div>
          </div>

          {/* Search & 5 Tabs */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-violet-300/15">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', ar: 'كل الملفات', en: 'All Files' },
                  { id: 'units', ar: 'الوحدات والفصول', en: 'Units & Chapters' },
                  { id: 'folders', ar: 'المجلدات', en: 'Folders' },
                  { id: 'favorites', ar: 'المفضلة', en: 'Favorites' },
                  { id: 'recent', ar: 'المضاف مؤخراً', en: 'Recent' },
                ] as Array<{ id: LibraryTab; ar: string; en: string }>
              ).map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => {
                    setTab(tb.id);
                    setSelectedIds([]);
                  }}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                    tab === tb.id
                      ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white shadow-sm'
                      : 'bg-[#100C2E] border border-violet-300/20 text-indigo-200 hover:bg-[#221A5B]'
                  }`}
                >
                  {isAr ? tb.ar : tb.en}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-64">
              <Search className="w-3.5 h-3.5 text-indigo-300 absolute start-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder={isAr ? 'دور جوه المادة...' : 'Search in subject...'}
                className="w-full ps-8 pe-3 py-1.5 rounded-xl border border-violet-300/25 text-xs bg-[#100C2E] text-white placeholder:text-indigo-300/60 focus:outline-none focus:ring-2 focus:ring-cyan-400/40"
              />
            </div>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-400/40 text-xs font-semibold text-rose-200">
            {error}
          </div>
        )}

        {/* UNITS HIERARCHY BAR when in Units Tab */}
        {tab === 'units' && (
          <div className="bg-[#181343]/95 rounded-[22px] border border-violet-300/25 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-extrabold text-white">
                <Layers className="w-4 h-4 text-cyan-300" />
                <span>{isAr ? 'الوحدات والفصول والدروس' : 'Units, Chapters & Lessons'}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowNewUnit((p) => !p)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-violet-500/20 border border-violet-300/30 text-cyan-200 hover:bg-violet-500/30 text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isAr ? 'وحدة / درس جديد' : 'New Unit'}</span>
              </button>
            </div>

            {showNewUnit && (
              <form onSubmit={handleCreateUnit} className="grid grid-cols-1 sm:grid-cols-4 gap-2 p-3 rounded-xl bg-[#100C2E] border border-violet-300/20">
                <input
                  type="text"
                  value={newUnitTitle}
                  onChange={(e) => setNewUnitTitle(e.target.value)}
                  placeholder={isAr ? 'اسم الوحدة أو الدرس...' : 'Unit or lesson title...'}
                  className="sm:col-span-2 px-3 py-1.5 rounded-lg border border-violet-300/25 text-xs bg-[#181343] text-white placeholder:text-indigo-300/60"
                />
                <select
                  value={newUnitType}
                  onChange={(e) => setNewUnitType(e.target.value as 'unit' | 'chapter' | 'lesson')}
                  className="px-3 py-1.5 rounded-lg border border-violet-300/25 text-xs bg-[#181343] text-white"
                >
                  <option value="unit">{isAr ? 'وحدة رئيسية' : 'Unit'}</option>
                  <option value="chapter">{isAr ? 'فصل' : 'Chapter'}</option>
                  <option value="lesson">{isAr ? 'درس' : 'Lesson'}</option>
                </select>
                <div className="flex gap-1.5">
                  <select
                    value={newUnitParentId ?? ''}
                    onChange={(e) => setNewUnitParentId(e.target.value ? Number(e.target.value) : null)}
                    className="flex-1 px-2 py-1.5 rounded-lg border border-violet-300/25 text-xs bg-[#181343] text-white"
                  >
                    <option value="">{isAr ? 'رئيسي' : 'Top level'}</option>
                    {subjectUnits.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold cursor-pointer"
                  >
                    {isAr ? 'حفظ' : 'Add'}
                  </button>
                </div>
              </form>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedUnitId(null)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                  selectedUnitId === null
                    ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white border-violet-400/50'
                    : 'bg-[#100C2E] text-indigo-200 border-violet-300/20 hover:bg-[#221A5B]'
                }`}
              >
                {isAr ? 'الكل' : 'All Units'} ({subjectMaterials.length})
              </button>
              {subjectUnits.map((u) => {
                const count = subjectMaterials.filter((m) => m.unit_id === u.id).length;
                return (
                  <div key={u.id} className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setSelectedUnitId(u.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                        selectedUnitId === u.id
                          ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white border-violet-400/50'
                          : 'bg-[#100C2E] text-indigo-100 border-violet-300/25 hover:bg-[#221A5B]'
                      }`}
                    >
                      {u.node_type === 'lesson' ? '↳ ' : u.node_type === 'chapter' ? '• ' : ''}
                      {u.title} ({count})
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteUnit(u)}
                      className="p-1 text-indigo-300/70 hover:text-rose-400 cursor-pointer"
                      title={isAr ? 'حذف الوحدة' : 'Delete unit'}
                    >
                      ×
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* NESTED FOLDERS BAR when in Folders Tab */}
        {tab === 'folders' && (
          <div className="bg-[#181343]/95 rounded-[22px] border border-violet-300/25 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <button
                  type="button"
                  onClick={() => setCurrentFolderId(null)}
                  className="px-2 py-1 rounded-lg hover:bg-violet-500/20 text-cyan-300 cursor-pointer"
                >
                  {isAr ? 'المجلد الرئيسي' : 'Root'}
                </button>
                {folderBreadcrumb.map((fb) => (
                  <React.Fragment key={fb.id}>
                    <ChevronIcon className="w-3.5 h-3.5 text-indigo-300/70" />
                    <button
                      type="button"
                      onClick={() => setCurrentFolderId(fb.id)}
                      className="px-2 py-1 rounded-lg hover:bg-violet-500/20 text-white cursor-pointer"
                    >
                      {fb.name}
                    </button>
                  </React.Fragment>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setShowNewFolder((p) => !p)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-violet-500/20 border border-violet-300/30 text-cyan-200 text-xs font-bold cursor-pointer"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>{isAr ? 'مجلد جديد' : 'New Folder'}</span>
              </button>
            </div>

            {showNewFolder && (
              <form onSubmit={handleCreateFolder} className="flex gap-2">
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder={isAr ? 'اكتب اسم المجلد...' : 'Folder name...'}
                  className="flex-1 px-3 py-1.5 rounded-xl border border-violet-300/25 bg-[#100C2E] text-white placeholder:text-indigo-300/60 text-xs"
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold cursor-pointer"
                >
                  {isAr ? 'إنشاء' : 'Create'}
                </button>
              </form>
            )}

            {childFolders.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {childFolders.map((cf) => (
                  <button
                    key={cf.id}
                    type="button"
                    onClick={() => setCurrentFolderId(cf.id)}
                    className="flex items-center gap-2.5 p-3 rounded-xl bg-[#100C2E] hover:bg-[#221A5B] border border-violet-300/20 text-start cursor-pointer"
                  >
                    <Folder className="w-5 h-5 text-cyan-300 shrink-0" />
                    <span className="text-xs font-bold text-white truncate">{cf.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Toolbar: Filter + Sort + Grid/List + Bulk Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-[#100C2E] border border-violet-300/25 text-xs font-semibold text-white"
            >
              <option value="all">{isAr ? 'كل الأنواع' : 'All Types'}</option>
              <option value="pdf">PDF</option>
              <option value="word">Word</option>
              <option value="powerpoint">PowerPoint</option>
              <option value="video">{isAr ? 'فيديو' : 'Video'}</option>
              <option value="image">{isAr ? 'صور' : 'Images'}</option>
              <option value="note">{isAr ? 'ملاحظات' : 'Notes'}</option>
              <option value="link">{isAr ? 'روابط' : 'Links'}</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'newest' | 'oldest' | 'title' | 'size')}
              className="px-3 py-1.5 rounded-xl bg-[#100C2E] border border-violet-300/25 text-xs font-semibold text-white"
            >
              <option value="newest">{isAr ? 'الأحدث أولاً' : 'Newest First'}</option>
              <option value="oldest">{isAr ? 'الأقدم أولاً' : 'Oldest First'}</option>
              <option value="title">{isAr ? 'حسب الاسم' : 'By Name'}</option>
              <option value="size">{isAr ? 'حسب الحجم' : 'By Size'}</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            {selectedIds.length > 0 && (
              <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-violet-500/20 border border-violet-300/35 text-xs">
                <span className="font-bold text-cyan-200">
                  {selectedIds.length} {isAr ? 'محدد' : 'selected'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowBulkMove(true)}
                  className="px-2 py-0.5 rounded-full bg-[#100C2E] border border-violet-300/30 text-white font-bold cursor-pointer"
                >
                  {isAr ? 'نقل' : 'Move'}
                </button>
                <button
                  type="button"
                  onClick={() => handleBulkAction('favorite')}
                  className="px-2 py-0.5 rounded-full bg-[#100C2E] border border-amber-400/35 text-amber-300 font-bold cursor-pointer"
                >
                  ★
                </button>
                <button
                  type="button"
                  onClick={() => handleBulkAction('delete')}
                  className="px-2 py-0.5 rounded-full bg-rose-600 text-white font-bold cursor-pointer"
                >
                  {isAr ? 'حذف' : 'Delete'}
                </button>
              </div>
            )}

            <div className="flex items-center rounded-xl bg-[#100C2E] border border-violet-300/25 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg cursor-pointer ${viewMode === 'grid' ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white' : 'text-indigo-300'}`}
                aria-label="Grid view"
              >
                <Grid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-lg cursor-pointer ${viewMode === 'list' ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white' : 'text-indigo-300'}`}
                aria-label="List view"
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* MATERIALS GRID / LIST */}
        {filteredMaterials.length === 0 ? (
          <div className="bg-[#181343]/95 rounded-[22px] border border-violet-300/25 p-10 text-center space-y-3">
            <div className="text-sm font-extrabold text-white">
              {isAr ? 'لسه مفيش ملفات هنا' : 'No files here yet'}
            </div>
            <p className="text-xs text-indigo-200/80">
              {isAr ? 'ارفع ملفاتك أو ضيف روابط وملاحظات للمادة دي.' : 'Upload files or add links to this subject.'}
            </p>
            <button
              type="button"
              onClick={() => onUploadHere(selectedUnitId, currentFolderId)}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold shadow cursor-pointer"
            >
              <CloudUpload className="w-4 h-4" />
              <span>{isAr ? 'ضيف محتوى دلوقتي' : 'Add Content'}</span>
            </button>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filteredMaterials.map((m) => {
              const cat = getMaterialCategoryMeta(m.content_category, m.mime_type);
              const checked = selectedIds.includes(m.id);
              return (
                <div
                  key={m.id}
                  onClick={() => onOpenMaterial(m.id)}
                  className={`bg-[#181343]/95 hover:bg-[#221A5B] rounded-2xl border p-4 space-y-3 transition-all cursor-pointer shadow-sm ${
                    checked ? 'border-cyan-400 ring-2 ring-cyan-400/30' : 'border-violet-300/25 hover:border-cyan-400/45'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`w-10 h-10 rounded-xl ${cat.bg} ${cat.text} flex items-center justify-center shrink-0`}>
                        {renderCategoryBadgeIcon(m.content_category, m.mime_type, 'w-5 h-5')}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-white truncate">{m.title}</div>
                        <div className="text-[11px] text-indigo-200/75 flex items-center gap-1.5 tabular-nums">
                          <span>{isAr ? cat.labelAr : cat.labelEn}</span>
                          {m.file_size > 0 && <span>· {formatBytes(m.file_size, lang)}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => handleToggleFavorite(m)}
                        className="p-1 rounded-lg hover:bg-amber-500/15 cursor-pointer"
                        aria-label="Favorite"
                      >
                        <Star className={`w-4 h-4 ${m.is_favorite ? 'text-amber-400 fill-amber-400' : 'text-indigo-300/50'}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleSelect(m.id)}
                        className="p-1 rounded-lg hover:bg-violet-500/20 text-indigo-300 cursor-pointer"
                        aria-label="Select"
                      >
                        {checked ? <CheckSquare className="w-4 h-4 text-cyan-300" /> : <Square className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {m.summary && <p className="text-xs text-indigo-200/85 line-clamp-2 leading-relaxed">{m.summary}</p>}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-violet-300/15">
                    <div className="flex flex-wrap gap-1">
                      {m.unit_title && (
                        <span className="px-2 py-0.5 rounded-full bg-violet-500/20 border border-violet-300/25 text-violet-200 text-[10px] font-bold">
                          {m.unit_title}
                        </span>
                      )}
                      {(m.tags || []).slice(0, 2).map((tg) => (
                        <span key={tg.id} className="px-2 py-0.5 rounded-full bg-[#100C2E] border border-violet-300/20 text-indigo-200 text-[10px] font-semibold">
                          #{tg.name}
                        </span>
                      ))}
                    </div>

                    <button
                      type="button"
                      disabled={organizingId === m.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSmartOrganizePreview(m);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-cyan-300 hover:underline cursor-pointer"
                      title={isAr ? 'اقتراح تنظيم ذكي' : 'Smart Organize'}
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>{organizingId === m.id ? '...' : isAr ? 'تنظيم ذكي' : 'Organize'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="bg-[#181343]/95 rounded-2xl border border-violet-300/25 divide-y divide-violet-300/15 overflow-hidden">
            {filteredMaterials.map((m) => {
              const cat = getMaterialCategoryMeta(m.content_category, m.mime_type);
              const checked = selectedIds.includes(m.id);
              return (
                <div
                  key={m.id}
                  onClick={() => onOpenMaterial(m.id)}
                  className="p-3.5 hover:bg-violet-500/15 flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSelect(m.id);
                      }}
                      className="text-indigo-300 cursor-pointer shrink-0"
                    >
                      {checked ? <CheckSquare className="w-4 h-4 text-cyan-300" /> : <Square className="w-4 h-4" />}
                    </button>
                    <span className={`w-9 h-9 rounded-xl ${cat.bg} ${cat.text} flex items-center justify-center shrink-0`}>
                      {renderCategoryBadgeIcon(m.content_category, m.mime_type)}
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-white truncate">{m.title}</div>
                      <div className="text-[11px] text-indigo-200/75">
                        {isAr ? cat.labelAr : cat.labelEn} · {formatRelativeTime(m.created_at, lang)}
                        {m.unit_title ? ` · ${m.unit_title}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button type="button" onClick={() => handleToggleFavorite(m)} className="p-1 cursor-pointer">
                      <Star className={`w-4 h-4 ${m.is_favorite ? 'text-amber-400 fill-amber-400' : 'text-indigo-300/50'}`} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* BULK MOVE MODAL */}
        {showBulkMove && (
          <div className="fixed inset-0 z-50 bg-[#050314]/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#161240] rounded-2xl border border-violet-300/30 max-w-md w-full p-5 space-y-4 shadow-2xl text-indigo-100">
              <h3 className="font-display text-base font-extrabold text-white">
                {isAr ? `نقل ${selectedIds.length} ملف` : `Move ${selectedIds.length} items`}
              </h3>
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-indigo-200 mb-1">{isAr ? 'الوحدة' : 'Target Unit'}</label>
                  <select
                    value={moveTargetUnitId}
                    onChange={(e) => setMoveTargetUnitId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-violet-300/25 bg-[#100C2E] text-white text-xs"
                  >
                    <option value="">{isAr ? 'بدون وحدة' : 'No Unit'}</option>
                    {subjectUnits.map((u) => (
                      <option key={u.id} value={u.id}>{u.title}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-indigo-200 mb-1">{isAr ? 'المجلد' : 'Target Folder'}</label>
                  <select
                    value={moveTargetFolderId}
                    onChange={(e) => setMoveTargetFolderId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-violet-300/25 bg-[#100C2E] text-white text-xs"
                  >
                    <option value="">{isAr ? 'المجلد الرئيسي' : 'Root'}</option>
                    {subjectFolders.map((f) => (
                      <option key={f.id} value={f.id}>{f.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowBulkMove(false)}
                  className="px-4 py-2 rounded-xl bg-[#100C2E] border border-violet-300/25 text-indigo-200 hover:bg-[#221A5B] text-xs font-bold cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleBulkAction('move')}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold cursor-pointer"
                >
                  {isAr ? 'نقل دلوقتي' : 'Move'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SMART ORGANIZE APPROVAL MODAL (requires explicit student approval) */}
        {smartOrgProposal && (
          <div className="fixed inset-0 z-50 bg-[#050314]/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-[#161240] rounded-[24px] border border-violet-300/30 max-w-lg w-full p-5 space-y-4 shadow-2xl text-indigo-100">
              <div className="flex items-center gap-2 text-cyan-300">
                <Sparkles className="w-5 h-5" />
                <h3 className="font-display text-base font-extrabold text-white">
                  {isAr ? 'اقتراح تنظيم ذكي (يحتاج موافقتك)' : 'Smart Organization Suggestion'}
                </h3>
              </div>
              <p className="text-xs text-indigo-200 leading-relaxed">{smartOrgProposal.reason}</p>
              <div className="p-3.5 rounded-2xl bg-[#100C2E] border border-violet-300/20 space-y-2 text-xs text-indigo-100">
                <div>
                  <span className="font-bold text-white">{isAr ? 'الملف: ' : 'File: '}</span>
                  {smartOrgProposal.material.title}
                </div>
                {smartOrgProposal.suggestedUnitTitle && (
                  <div>
                    <span className="font-bold text-white">{isAr ? 'الوحدة المقترحة: ' : 'Unit: '}</span>
                    {smartOrgProposal.suggestedUnitTitle}
                  </div>
                )}
                {smartOrgProposal.suggestedFolderName && (
                  <div>
                    <span className="font-bold text-white">{isAr ? 'المجلد المقترح: ' : 'Folder: '}</span>
                    {smartOrgProposal.suggestedFolderName}
                  </div>
                )}
                {smartOrgProposal.suggestedCategory && (
                  <div>
                    <span className="font-bold text-white">{isAr ? 'التصنيف: ' : 'Category: '}</span>
                    {smartOrgProposal.suggestedCategory}
                  </div>
                )}
                {smartOrgProposal.suggestedTags && smartOrgProposal.suggestedTags.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1">
                    {smartOrgProposal.suggestedTags.map((tg) => (
                      <span key={tg} className="px-2 py-0.5 rounded-full bg-violet-500/20 border border-violet-300/25 text-cyan-200 font-bold">
                        #{tg}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSmartOrgProposal(null)}
                  className="px-4 py-2 rounded-xl bg-[#100C2E] border border-violet-300/25 text-xs font-bold text-indigo-200 hover:bg-[#221A5B] cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Dismiss'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleApproveSmartOrganize}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold shadow cursor-pointer"
                >
                  {busy ? '...' : isAr ? 'موافق، نظّم الملف كده' : 'Approve & Apply'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
