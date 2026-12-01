import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Atom,
  Bell,
  BookOpen,
  Calculator,
  Clock,
  CloudUpload,
  Code2,
  Database,
  Dna,
  Edit3,
  Eye,
  FileText,
  FlaskConical,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Link2,
  Menu,
  MoreVertical,
  Play,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Archive,
  AlertTriangle,
} from 'lucide-react';
import heroBooksImg from '../../assets/images/my_materials_books_hero_1794657878937.jpg';
import {
  DashboardSnapshot,
  Language,
  MaterialItem,
  MaterialsLibraryOverview,
  NavSection,
  SubjectItem,
} from '../../types';
import { formatBytes, formatRelativeTime, getMaterialCategoryMeta } from './materialsHelpers';
import { SoundControlsPill } from '../SoundControlsPill';

interface MyMaterialsHomeProps {
  lang: Language;
  snapshot: DashboardSnapshot;
  overview: MaterialsLibraryOverview;
  searchQuery: string;
  onSearchChange: (val: string) => void;
  onSearchSubmit: (q: string) => void;
  onToggleLang: () => void;
  onOpenMobileMenu: () => void;
  onNavigate: (nav: NavSection) => void;
  onMarkNotificationsRead: () => void;
  onOpenSubject: (subjectId: number) => void;
  onCreateSubject: () => void;
  onEditSubject: (subj: SubjectItem) => void;
  onArchiveSubject: (subjId: number) => void;
  onDeleteSubject: (subj: SubjectItem) => void;
  onUploadMaterial: (defaultSubjectId?: number | null) => void;
  onOpenMaterial: (materialId: number) => void;
  onViewAllSubjects: () => void;
  onViewAllRecent: () => void;
  onViewAllFavorites: () => void;
  onOpenTrash: () => void;
  onOpenStorageModal: () => void;
  onImportStarterPack?: () => void;
  importingStarter?: boolean;
}

export function renderSubjectIcon(iconName?: string, className = 'w-6 h-6') {
  switch ((iconName || '').toLowerCase()) {
    case 'atom':
      return <Atom className={className} />;
    case 'flask':
      return <FlaskConical className={className} />;
    case 'dna':
      return <Dna className={className} />;
    case 'calculator':
      return <Calculator className={className} />;
    case 'globe':
      return <Globe className={className} />;
    case 'code':
      return <Code2 className={className} />;
    default:
      return <BookOpen className={className} />;
  }
}

export function renderCategoryBadgeIcon(category?: string, mime?: string | null, className = 'w-4 h-4') {
  const key = (category || '').toLowerCase();
  if (key === 'video' || mime?.startsWith('video/')) return <Play className={className} />;
  if (key === 'image' || key === 'scanned' || mime?.startsWith('image/')) return <ImageIcon className={className} />;
  if (key === 'link') return <Link2 className={className} />;
  if (key === 'note') return <FileText className={className} />;
  return <FileText className={className} />;
}

export const MyMaterialsHome: React.FC<MyMaterialsHomeProps> = ({
  lang,
  snapshot,
  overview,
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  onToggleLang,
  onOpenMobileMenu,
  onNavigate,
  onMarkNotificationsRead,
  onOpenSubject,
  onCreateSubject,
  onEditSubject,
  onArchiveSubject,
  onDeleteSubject,
  onUploadMaterial,
  onOpenMaterial,
  onViewAllSubjects,
  onViewAllRecent,
  onViewAllFavorites,
  onOpenTrash,
  onOpenStorageModal,
  onImportStarterPack,
  importingStarter,
}) => {
  const isAr = lang === 'ar';
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);
  const [openMenuSubjId, setOpenMenuSubjId] = useState<number | null>(null);

  const activeSubjects = overview.subjects.filter((s) => !s.is_archived);
  const archivedCount = overview.subjects.filter((s) => Boolean(s.is_archived)).length;

  // Recent list: combine recently opened first, fallback to recently added
  const recentCombined: MaterialItem[] = [];
  const seenRecent = new Set<number>();
  for (const m of [...overview.recentlyOpened, ...overview.recentlyAdded]) {
    if (!seenRecent.has(m.id)) {
      seenRecent.add(m.id);
      recentCombined.push(m);
    }
    if (recentCombined.length >= 3) break;
  }

  const favPreview = overview.favorites.slice(0, 3);
  const { storage } = overview;

  // SVG radial ring calculations matching reference visual
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (storage.usedPercent / 100) * circumference;

  const unreadCount = snapshot.unreadNotifications || 0;
  const notifs = snapshot.notifications || [];

  return (
    <div
      className="min-h-screen bg-gradient-to-b from-[#0D0A2B] via-[#110D38] to-[#0B0824] px-4 sm:px-7 py-5 text-indigo-100"
      onClick={() => openMenuSubjId !== null && setOpenMenuSubjId(null)}
    >
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Top Utility Controls */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="sm:hidden p-2 rounded-xl bg-[#181343]/95 border border-violet-300/25 text-white cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            {overview.trash.length > 0 && (
              <button
                type="button"
                onClick={onOpenTrash}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#181343]/95 hover:bg-[#221A5B] border border-violet-300/25 text-xs font-bold text-indigo-100 hover:text-white shadow-sm cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                <span>{isAr ? `سلة المحذوفات (${overview.trash.length})` : `Trash (${overview.trash.length})`}</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0 relative">
            <SoundControlsPill lang={lang} />
            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#181343]/95 border border-violet-300/25 text-xs font-bold text-white shadow-sm hover:bg-[#221A5B] cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-cyan-300" />
              <span>{isAr ? 'English' : 'العربية'}</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifDropdown((p) => !p)}
                className="relative w-9 h-9 rounded-full bg-[#181343]/95 border border-violet-300/25 text-indigo-100 flex items-center justify-center shadow-sm hover:bg-[#221A5B] cursor-pointer"
                aria-label={isAr ? 'الإشعارات' : 'Notifications'}
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -end-1 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {showNotifDropdown && (
                <div className="absolute end-0 mt-2 w-76 max-w-[90vw] bg-[#161240] rounded-2xl border border-violet-300/30 shadow-2xl z-40 p-3.5 space-y-2.5 text-indigo-100">
                  <div className="flex items-center justify-between border-b border-violet-300/15 pb-2">
                    <span className="text-xs font-extrabold text-white">
                      {isAr ? 'التنبيهات' : 'Notifications'}
                    </span>
                    <button
                      type="button"
                      onClick={onMarkNotificationsRead}
                      className="text-[11px] font-bold text-cyan-300 hover:underline cursor-pointer"
                    >
                      {isAr ? 'تحديد الكل كمقروء' : 'Mark read'}
                    </button>
                  </div>
                  {notifs.length === 0 ? (
                    <div className="py-4 text-center text-xs text-indigo-200/70">
                      {isAr ? 'مفيش تنبيهات جديدة دلوقتي.' : 'No notifications yet.'}
                    </div>
                  ) : (
                    <div className="max-h-56 overflow-y-auto space-y-2">
                      {notifs.slice(0, 6).map((n) => (
                        <div
                          key={n.id}
                          className={`p-2.5 rounded-xl border text-xs ${
                            n.is_read === 0
                              ? 'bg-violet-500/20 border-violet-400/35'
                              : 'bg-[#100C2E] border-violet-300/15'
                          }`}
                        >
                          <div className="font-bold text-white">{isAr ? n.title_ar : n.title_en}</div>
                          <div className="text-indigo-200 mt-0.5">{isAr ? n.message_ar : n.message_en}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="w-9 h-9 rounded-full bg-gradient-to-br from-[#8B5CF6] to-[#22D3EE] text-white text-xs font-extrabold flex items-center justify-center shadow-md ring-2 ring-violet-300/40 cursor-pointer"
              title={snapshot.user.full_name}
            >
              {snapshot.user.full_name.slice(0, 1).toUpperCase()}
            </button>
          </div>
        </div>

        {/* 1. HERO BANNER WITH BOOKS ILLUSTRATION & SEARCH BAR */}
        <section className="relative overflow-hidden rounded-[26px] bg-gradient-to-r from-[#241B63] via-[#2C2073] to-[#1B144A] border border-violet-300/30 shadow-[0_14px_38px_rgba(76,29,149,0.28)] px-5 py-5 sm:px-8 sm:py-6">
          <div className="flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="flex-1 w-full space-y-3">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight flex items-center gap-2">
                  <span>{isAr ? 'موادي الدراسية' : 'My Materials'}</span>
                  <span className="text-amber-300 text-2xl">★</span>
                </h1>
                <p className="text-xs sm:text-sm text-indigo-200 mt-1">
                  {isAr
                    ? 'مكتبتك التعليمية الشخصية — اجمع كل ملفاتك وملاحظاتك ومصادرك في مكان واحد.'
                    : 'Your personal learning library. Keep all your study materials in one place.'}
                </p>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onSearchSubmit(searchQuery);
                }}
                className="relative max-w-xl"
              >
                <Search className="w-4 h-4 text-indigo-300 absolute start-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder={isAr ? 'دور في ملفاتك وموادك والوسوم والمحتوى...' : 'Search your materials...'}
                  className="w-full ps-10 pe-24 py-3 rounded-2xl bg-[#100C2E] border border-violet-300/30 text-sm text-white placeholder:text-indigo-300/60 shadow-inner focus:outline-none focus:ring-2 focus:ring-cyan-400/50"
                />
                <button
                  type="submit"
                  className="absolute end-2 top-1/2 -translate-y-1/2 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold shadow-sm hover:brightness-110 cursor-pointer"
                >
                  {isAr ? 'بحث' : 'Search'}
                </button>
              </form>
            </div>

            <div className="shrink-0 w-48 sm:w-60 md:w-64">
              <div className="rounded-2xl border border-violet-300/35 bg-white/95 p-1 shadow-lg overflow-hidden">
                <img
                  src={heroBooksImg}
                  alt={isAr ? 'كتب وقبعة تخرج' : 'Study books illustration'}
                  referrerPolicy="no-referrer"
                  className="w-full h-36 sm:h-40 object-contain rounded-xl"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Storage near-limit / full alert */}
        {storage.nearLimit && (
          <div
            className={`p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
              storage.atLimit
                ? 'bg-rose-500/15 border-rose-400/40 text-rose-200'
                : 'bg-amber-500/15 border-amber-400/40 text-amber-200'
            }`}
          >
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {storage.atLimit
                  ? isAr
                    ? 'مساحة التخزين اتملت بالكامل! امسح ملفات قديمة من سلة المحذوفات عشان تقدر ترفع ملفات جديدة.'
                    : 'Storage is full! Free up space from Trash to upload new files.'
                  : isAr
                    ? `مساحة التخزين وصلت لـ ${storage.usedPercent}% — تقدر تراجع المساحة أو تفضي سلة المحذوفات.`
                    : `Storage is at ${storage.usedPercent}% — review or clean up old files.`}
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenStorageModal}
              className="px-3.5 py-1.5 rounded-full bg-[#100C2E] border border-amber-400/40 text-amber-200 hover:bg-[#1B144A] text-xs font-bold cursor-pointer"
            >
              {isAr ? 'تفاصيل المساحة' : 'Manage Storage'}
            </button>
          </div>
        )}

        {/* 2. THREE ACTION BUTTONS ROW */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={onCreateSubject}
            className="flex items-center justify-center gap-3 px-4 py-3 rounded-2xl bg-[#181343]/95 hover:bg-[#221A5B] border border-violet-300/25 shadow-sm hover:border-cyan-400/45 transition-all cursor-pointer group"
          >
            <span className="w-8 h-8 rounded-full bg-gradient-to-br from-[#8B5CF6] to-[#6366F1] text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
              <Plus className="w-4 h-4" />
            </span>
            <span className="text-sm font-bold text-white">
              {isAr ? 'ضيف مادة جديدة' : 'Add New Subject'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onUploadMaterial(null)}
            className="flex items-center justify-center gap-3 px-4 py-3 rounded-2xl bg-[#181343]/95 hover:bg-[#221A5B] border border-violet-300/25 shadow-sm hover:border-cyan-400/45 transition-all cursor-pointer group"
          >
            <span className="w-8 h-8 rounded-full bg-gradient-to-br from-[#8B5CF6] to-[#6366F1] text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
              <CloudUpload className="w-4 h-4" />
            </span>
            <span className="text-sm font-bold text-white">
              {isAr ? 'ارفع ملف' : 'Upload Material'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSearchSubmit(searchQuery)}
            className="flex items-center justify-center gap-3 px-4 py-3 rounded-2xl bg-[#181343]/95 hover:bg-[#221A5B] border border-violet-300/25 shadow-sm hover:border-cyan-400/45 transition-all cursor-pointer group"
          >
            <span className="w-8 h-8 rounded-full bg-gradient-to-br from-[#8B5CF6] to-[#6366F1] text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
              <Search className="w-4 h-4" />
            </span>
            <span className="text-sm font-bold text-white">
              {isAr ? 'دور على ملفاتك' : 'Search Materials'}
            </span>
          </button>
        </div>

        {onImportStarterPack && (() => {
          const sysCode = snapshot.profile.system_code;
          const bannerText =
            sysCode === 'applied_tech'
              ? isAr
                ? 'محتاج ملخصات وجدارات عملية جاهزة لتخصص التكنولوجيا التطبيقية؟'
                : 'Need ready Applied Tech practical & Jadarah sheets?'
              : sysCode === 'thanawiya'
              ? isAr
                ? 'محتاج ملخصات قوانين ومفاهيم الثانوية العامة جاهزة للمذاكرة؟'
                : 'Need ready-to-study Thanawiya formula & revision sheets?'
              : isAr
              ? 'محتاج ملخصات وقوانين جاهزة لمسارك الدراسي؟'
              : 'Need ready-to-study STEM & academic reference sheets?';
          const btnLabel =
            sysCode === 'applied_tech'
              ? isAr
                ? 'ملخصات التكنولوجيا التطبيقية (إضافة فورية)'
                : 'Load Applied Tech Starter Pack'
              : sysCode === 'thanawiya'
              ? isAr
                ? 'بنك ملخصات وقوانين الثانوية (إضافة فورية)'
                : 'Load Thanawiya Formula Pack'
              : isAr
              ? 'حزمة المراجعة الأساسية (إضافة فورية)'
              : 'Load Academic Starter Pack';
          return (
            <div className="rounded-2xl bg-gradient-to-r from-[#1E1654] via-[#261B66] to-[#171242] border border-cyan-400/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold text-cyan-100">
                <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
                <span>{bannerText}</span>
              </div>
              <button
                type="button"
                disabled={importingStarter}
                onClick={onImportStarterPack}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-violet-600 hover:brightness-110 text-xs font-extrabold text-white shadow cursor-pointer disabled:opacity-50"
              >
                {importingStarter ? (isAr ? 'جاري التحميل...' : 'Importing...') : btnLabel}
              </button>
            </div>
          );
        })()}

        {/* 3. MY SUBJECTS SECTION */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#8B5CF6] to-[#6366F1] text-white flex items-center justify-center shadow-sm">
                <FolderOpen className="w-4 h-4" />
              </span>
              <h2 className="font-display text-base sm:text-lg font-extrabold text-white">
                {isAr ? 'موادي الدراسية' : 'My Subjects'}
              </h2>
            </div>

            <button
              type="button"
              onClick={onViewAllSubjects}
              className="inline-flex items-center gap-1 text-xs font-bold text-cyan-300 hover:underline cursor-pointer"
            >
              <span>
                {isAr
                  ? `عرض الكل${archivedCount > 0 ? ` (${archivedCount} مؤرشفة)` : ''}`
                  : `View All${archivedCount > 0 ? ` (${archivedCount} archived)` : ''}`}
              </span>
              <ArrowIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          {activeSubjects.length === 0 ? (
            <div className="bg-[#181343]/95 rounded-[22px] border border-violet-300/25 shadow-sm p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-violet-500/20 border border-violet-400/30 text-violet-300 flex items-center justify-center mx-auto">
                <BookOpen className="w-6 h-6" />
              </div>
              <div className="text-sm font-extrabold text-white">
                {isAr ? 'لسه مفيش مواد دراسية عندك' : 'No subjects in your library yet'}
              </div>
              <p className="text-xs text-indigo-200/80 max-w-md mx-auto">
                {isAr
                  ? 'ابدأ بإضافة أول مادة ليك عشان ترتب ملفاتك ووحداتك وملاحظاتك فيها.'
                  : 'Create your first subject to organize your files, units, and study notes.'}
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onCreateSubject}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold shadow cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isAr ? 'ضيف أول مادة دلوقتي' : 'Add Your First Subject'}</span>
                </button>
                {archivedCount > 0 && (
                  <button
                    type="button"
                    onClick={onViewAllSubjects}
                    className="px-4 py-2.5 rounded-full bg-[#100C2E] border border-violet-300/30 text-indigo-100 hover:bg-[#221A5B] text-xs font-bold cursor-pointer"
                  >
                    {isAr ? 'استعراض المؤرشف' : 'View Archived'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {activeSubjects.slice(0, 12).map((subj) => (
                <div
                  key={subj.id}
                  onClick={() => onOpenSubject(subj.id)}
                  className="relative bg-[#181343]/95 hover:bg-[#221A5B] rounded-2xl border border-violet-300/25 hover:border-cyan-400/45 shadow-sm p-4 flex items-center justify-between gap-3 transition-all cursor-pointer group"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div
                      className="w-12 h-12 rounded-2xl text-white flex items-center justify-center shadow-sm shrink-0 group-hover:scale-105 transition-transform"
                      style={{ backgroundColor: subj.color || '#7C3AED' }}
                    >
                      {renderSubjectIcon(subj.icon)}
                    </div>
                    <div className="min-w-0">
                      <div className="font-display text-sm sm:text-base font-extrabold text-white truncate">
                        {isAr ? subj.name_ar || subj.name : subj.name}
                      </div>
                      <div className="text-xs text-indigo-200/80 mt-0.5 tabular-nums">
                        {subj.files_count ?? 0} {isAr ? 'ملف' : 'files'} · {subj.units_count ?? 0}{' '}
                        {isAr ? 'وحدة' : 'units'}
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex flex-col items-end justify-between gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setOpenMenuSubjId(openMenuSubjId === subj.id ? null : subj.id)}
                        className="p-1 rounded-lg text-indigo-300 hover:bg-violet-500/20 hover:text-white cursor-pointer"
                        aria-label="Subject options"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>

                      {openMenuSubjId === subj.id && (
                        <div className="absolute end-0 mt-1 w-40 bg-[#161240] rounded-xl border border-violet-300/30 shadow-2xl z-30 py-1 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuSubjId(null);
                              onEditSubject(subj);
                            }}
                            className="w-full px-3 py-2 text-start flex items-center gap-2 hover:bg-violet-500/20 text-indigo-100 font-semibold cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5 text-violet-300" />
                            <span>{isAr ? 'تعديل المادة' : 'Edit Subject'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuSubjId(null);
                              onUploadMaterial(subj.id);
                            }}
                            className="w-full px-3 py-2 text-start flex items-center gap-2 hover:bg-violet-500/20 text-indigo-100 font-semibold cursor-pointer"
                          >
                            <CloudUpload className="w-3.5 h-3.5 text-cyan-300" />
                            <span>{isAr ? 'ارفع ملف هنا' : 'Upload Here'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuSubjId(null);
                              onArchiveSubject(subj.id);
                            }}
                            className="w-full px-3 py-2 text-start flex items-center gap-2 hover:bg-amber-500/15 text-amber-300 font-semibold cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            <span>{isAr ? 'أرشفة المادة' : 'Archive'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuSubjId(null);
                              onDeleteSubject(subj);
                            }}
                            className="w-full px-3 py-2 text-start flex items-center gap-2 hover:bg-rose-500/15 text-rose-300 font-semibold cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{isAr ? 'حذف المادة' : 'Delete'}</span>
                          </button>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenSubject(subj.id)}
                      className="w-6 h-6 rounded-full bg-violet-500/20 text-cyan-300 flex items-center justify-center group-hover:bg-cyan-400 group-hover:text-[#0D0A2B] transition-colors cursor-pointer"
                      aria-label="Open subject"
                    >
                      <ArrowIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 4. BOTTOM 3 CARDS: RECENT MATERIALS, FAVORITES, STORAGE OVERVIEW */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Card 1: Recent Materials */}
          <div className="lg:col-span-4 bg-[#181343]/95 rounded-[22px] border border-violet-300/25 shadow-sm p-4.5 flex flex-col justify-between space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-cyan-300" />
                <h3 className="font-display text-sm sm:text-base font-extrabold text-white">
                  {isAr ? 'آخر الملفات' : 'Recent Materials'}
                </h3>
              </div>
              <button
                type="button"
                onClick={onViewAllRecent}
                className="inline-flex items-center gap-1 text-xs font-bold text-cyan-300 hover:underline cursor-pointer"
              >
                <span>{isAr ? 'عرض الكل' : 'View All'}</span>
                <ArrowIcon className="w-3.5 h-3.5" />
              </button>
            </div>

            {recentCombined.length === 0 ? (
              <div className="py-6 text-center text-xs text-indigo-200/70">
                {isAr ? 'لسه مفيش ملفات هنا — ارفع أول ملف!' : 'No files here yet.'}
              </div>
            ) : (
              <div className="space-y-2.5">
                {recentCombined.map((item) => {
                  const cat = getMaterialCategoryMeta(item.content_category, item.mime_type);
                  return (
                    <div
                      key={item.id}
                      onClick={() => onOpenMaterial(item.id)}
                      className="flex items-center justify-between gap-2.5 p-2 rounded-xl hover:bg-violet-500/15 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className={`w-9 h-9 rounded-xl ${cat.bg} ${cat.text} flex items-center justify-center shrink-0`}>
                          {renderCategoryBadgeIcon(item.content_category, item.mime_type)}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-bold text-white truncate">
                            {item.title}
                            {!item.last_accessed_at && Date.now() - new Date(String(item.created_at).replace(' ', 'T')).getTime() < 24 * 3600 * 1000 && (
                              <span className="ms-1.5 px-1.5 py-0.5 rounded-md bg-emerald-400/20 text-emerald-200 text-[10px] font-extrabold">{isAr ? 'جديد' : 'New'}</span>
                            )}
                          </div>
                          <div className="text-[11px] text-indigo-200/75 truncate">
                            {(isAr ? item.subject_name_ar || item.subject_name : item.subject_name) ||
                              (isAr ? 'عام' : 'General')}{' '}
                            · {formatRelativeTime(item.last_accessed_at || item.created_at, lang)}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenMaterial(item.id);
                        }}
                        className="p-1.5 rounded-lg text-indigo-300 hover:text-cyan-300 hover:bg-violet-500/20 cursor-pointer shrink-0"
                        aria-label="Open material"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Card 2: Favorites */}
          <div className="lg:col-span-4 bg-[#181343]/95 rounded-[22px] border border-violet-300/25 shadow-sm p-4.5 flex flex-col justify-between space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Star className="w-4 h-4 text-amber-400 fill-amber-400" />
                <h3 className="font-display text-sm sm:text-base font-extrabold text-white">
                  {isAr ? 'المفضلة' : 'Favorites'}
                </h3>
              </div>
              <button
                type="button"
                onClick={onViewAllFavorites}
                className="inline-flex items-center gap-1 text-xs font-bold text-cyan-300 hover:underline cursor-pointer"
              >
                <span>{isAr ? 'عرض الكل' : 'View All'}</span>
                <ArrowIcon className="w-3.5 h-3.5" />
              </button>
            </div>

            {favPreview.length === 0 ? (
              <div className="py-6 text-center text-xs text-indigo-200/70">
                {isAr ? 'اضغط نجمة ★ على أي ملف مهم عشان يظهرلك هنا.' : 'Star important files to see them here.'}
              </div>
            ) : (
              <div className="space-y-2.5">
                {favPreview.map((item) => {
                  const cat = getMaterialCategoryMeta(item.content_category, item.mime_type);
                  return (
                    <div
                      key={item.id}
                      onClick={() => onOpenMaterial(item.id)}
                      className="flex items-center justify-between gap-2.5 p-2 rounded-xl hover:bg-violet-500/15 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className={`w-9 h-9 rounded-xl ${cat.bg} ${cat.text} flex items-center justify-center shrink-0`}>
                          {renderCategoryBadgeIcon(item.content_category, item.mime_type)}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-bold text-white truncate">{item.title}</div>
                          <div className="text-[11px] text-indigo-200/75 truncate">
                            {(isAr ? item.subject_name_ar || item.subject_name : item.subject_name) || (isAr ? 'عام' : 'General')}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenMaterial(item.id);
                        }}
                        className="p-1.5 rounded-lg text-indigo-300 hover:text-cyan-300 hover:bg-violet-500/20 cursor-pointer shrink-0"
                        aria-label="Open favorite"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Card 3: Storage Overview */}
          <div
            onClick={onOpenStorageModal}
            className="lg:col-span-4 rounded-[22px] bg-gradient-to-br from-[#211859] to-[#171242] border border-violet-300/30 shadow-sm p-4.5 flex flex-col justify-between space-y-3 cursor-pointer hover:border-cyan-400/45 transition-all"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-[#8B5CF6] to-[#22D3EE] text-white flex items-center justify-center shadow-sm">
                  <Database className="w-3.5 h-3.5" />
                </span>
                <h3 className="font-display text-sm sm:text-base font-extrabold text-white">
                  {isAr ? 'مساحة التخزين' : 'Storage Overview'}
                </h3>
              </div>
              <span className="text-[11px] font-bold text-cyan-300">{isAr ? 'التفاصيل' : 'Details'}</span>
            </div>

            <div className="flex items-center gap-4">
              <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
                <svg className="w-24 h-24 -rotate-90" viewBox="0 0 92 92">
                  <circle cx="46" cy="46" r={radius} stroke="#2A2259" strokeWidth="9" fill="none" />
                  <circle
                    cx="46"
                    cy="46"
                    r={radius}
                    stroke="#22D3EE"
                    strokeWidth="9"
                    strokeLinecap="round"
                    fill="none"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                    className="transition-all duration-500"
                  />
                </svg>
                <span className="absolute font-display text-lg font-extrabold text-white tabular-nums">
                  {storage.usedPercent}%
                </span>
              </div>

              <div className="flex-1 min-w-0 space-y-2">
                <div className="text-sm font-extrabold text-white tabular-nums">
                  {formatBytes(storage.usedBytes, lang)} / {formatBytes(storage.quotaBytes, lang)}
                </div>
                <div className="w-full h-2 rounded-full bg-[#100C2E] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      storage.atLimit
                        ? 'bg-rose-500'
                        : storage.nearLimit
                          ? 'bg-amber-400'
                          : 'bg-gradient-to-r from-[#8B5CF6] to-[#22D3EE]'
                    }`}
                    style={{ width: `${Math.max(4, storage.usedPercent)}%` }}
                  />
                </div>
                <div className="text-xs text-indigo-200 tabular-nums">
                  {isAr
                    ? `فاضلك ${formatBytes(storage.remainingBytes, lang)} متاحة`
                    : `You have ${formatBytes(storage.remainingBytes, lang)} left`}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
