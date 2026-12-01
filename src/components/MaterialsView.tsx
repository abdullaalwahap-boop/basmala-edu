import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { apiRequest, getLocalizedError } from '../api';
import {
  DashboardSnapshot,
  Language,
  MaterialsLibraryOverview,
  NavSection,
  SubjectItem,
} from '../types';
import { MyMaterialsHome } from './materials/MyMaterialsHome';
import { SubjectLibraryView } from './materials/SubjectLibraryView';
import { AddMaterialModal } from './materials/AddMaterialModal';
import { MaterialViewerModal } from './materials/MaterialViewerModal';
import {
  AllSubjectsModal,
  DeleteSubjectConfirmModal,
  QuickCollectionModal,
  SearchResultsView,
  StorageDetailsModal,
  SubjectFormModal,
  TrashModal,
} from './materials/MaterialsSubViews';

interface MaterialsViewProps {
  lang: Language;
  snapshot: DashboardSnapshot;
  initialMaterialId?: number | null;
  initialMaterialPage?: number | null;
  onClearInitialMaterial?: () => void;
  onToggleLang: () => void;
  onOpenMobileMenu: () => void;
  onNavigate: (nav: NavSection) => void;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  onBuddyEvent: (en: string, ar: string) => void;
  onAskAiAboutMaterial: (materialId: number, prompt: string) => void;
  onQuizGenerated: (quizId: number) => void;
}

export const MaterialsView: React.FC<MaterialsViewProps> = ({
  lang,
  snapshot,
  initialMaterialId,
  initialMaterialPage,
  onClearInitialMaterial,
  onToggleLang,
  onOpenMobileMenu,
  onNavigate,
  onRefreshSnapshot,
  onBuddyEvent,
  onAskAiAboutMaterial,
  onQuizGenerated,
}) => {
  const isAr = lang === 'ar';
  const [overview, setOverview] = useState<MaterialsLibraryOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Navigation sub-states inside My Materials
  const [screenMode, setScreenMode] = useState<'home' | 'subject' | 'search'>('home');
  const [activeSubjectId, setActiveSubjectId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Modal states
  const [viewerMaterialId, setViewerMaterialId] = useState<number | null>(null);
  const [viewerInitialPage, setViewerInitialPage] = useState<number | null>(null);
  const [uploadModalState, setUploadModalState] = useState<{
    open: boolean;
    subjectId?: number | null;
    unitId?: number | null;
    folderId?: number | null;
  }>({ open: false });
  const [subjectModal, setSubjectModal] = useState<{ open: boolean; editing: SubjectItem | null }>({
    open: false,
    editing: null,
  });
  const [deleteSubjectTarget, setDeleteSubjectTarget] = useState<SubjectItem | null>(null);
  const [showAllSubjects, setShowAllSubjects] = useState(false);
  const [collectionModal, setCollectionModal] = useState<'favorites' | 'recent' | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [showStorageModal, setShowStorageModal] = useState(false);
  const [importingStarter, setImportingStarter] = useState(false);

  const showToast = (msg?: string) => {
    if (!msg) return;
    setToast(msg);
    setTimeout(() => setToast((p) => (p === msg ? null : p)), 4000);
  };

  const loadOverview = useCallback(async () => {
    setError(null);
    try {
      const data = await apiRequest<MaterialsLibraryOverview>('/api/materials/overview');
      setOverview(data);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    if (initialMaterialId) {
      setViewerInitialPage(initialMaterialPage || null);
      setViewerMaterialId(initialMaterialId);
      onClearInitialMaterial?.();
    }
  }, [initialMaterialId, initialMaterialPage, onClearInitialMaterial]);

  const handleRefreshLibrary = async (nextSnap?: DashboardSnapshot, msg?: string) => {
    await loadOverview();
    if (nextSnap) onRefreshSnapshot(nextSnap);
    if (msg) showToast(msg);
  };

  const handleMarkNotificationsRead = async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'PATCH' });
      const snap = await apiRequest<DashboardSnapshot>('/api/dashboard');
      onRefreshSnapshot(snap);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleArchiveSubject = async (subjId: number) => {
    setError(null);
    try {
      const res = await apiRequest<{ snapshot: DashboardSnapshot }>(`/api/subjects/${subjId}/archive`, { method: 'POST' });
      if (activeSubjectId === subjId) {
        setScreenMode('home');
        setActiveSubjectId(null);
      }
      await handleRefreshLibrary(res.snapshot, isAr ? 'اتأرشفت المادة، وتقدر ترجعها في أي وقت.' : 'Subject archived.');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleRestoreSubject = async (subjId: number) => {
    setError(null);
    const res = await apiRequest<{ snapshot: DashboardSnapshot }>(`/api/subjects/${subjId}/restore`, { method: 'POST' });
    await handleRefreshLibrary(res.snapshot, isAr ? 'رجعت المادة لقائمتك!' : 'Subject restored!');
  };

  const handleConfirmDeleteSubject = async (trashFiles: boolean) => {
    if (!deleteSubjectTarget) return;
    setError(null);
    const targetId = deleteSubjectTarget.id;
    const res = await apiRequest<{ snapshot: DashboardSnapshot }>(
      `/api/subjects/${targetId}?trashFiles=${trashFiles ? '1' : '0'}`,
      { method: 'DELETE' }
    );
    if (activeSubjectId === targetId) {
      setScreenMode('home');
      setActiveSubjectId(null);
    }
    setDeleteSubjectTarget(null);
    await handleRefreshLibrary(res.snapshot, isAr ? 'اتمسحت المادة بنجاح.' : 'Subject deleted.');
  };

  const handleImportStarterPack = async () => {
    setImportingStarter(true);
    setError(null);
    try {
      const res = await apiRequest<{
        createdCount?: number;
        added?: number;
        overview: MaterialsLibraryOverview;
        snapshot: DashboardSnapshot;
      }>('/api/materials/starter-pack', {
        method: 'POST',
        body: JSON.stringify({ stream: snapshot.profile.thanawiya_stream || 'general' }),
      });
      const count = res.createdCount ?? res.added ?? 0;
      const sysCode = snapshot.profile.system_code;
      const trackLabelAr =
        sysCode === 'applied_tech'
          ? 'ملخصات التكنولوجيا التطبيقية'
          : sysCode === 'thanawiya'
          ? 'ملخصات قوانين الثانوية'
          : 'ملخصات المسار الدولي والجامعي';
      const trackLabelEn =
        sysCode === 'applied_tech'
          ? 'Applied Tech starter sheets'
          : sysCode === 'thanawiya'
          ? 'Thanawiya formula sheets'
          : 'International/Academic reference sheets';
      setOverview(res.overview);
      onRefreshSnapshot(res.snapshot);
      showToast(
        count > 0
          ? isAr
            ? `تمت إضافة ${count} من ${trackLabelAr} بنجاح!`
            : `Added ${count} ${trackLabelEn}!`
          : isAr
          ? `${trackLabelAr} موجودة بالفعل في مكتبتك!`
          : `${trackLabelEn} are already in your library!`
      );
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setImportingStarter(false);
    }
  };

  if (loading && !overview) {
    return (
      <div className="min-h-screen bg-[#0D0A2B] flex items-center justify-center text-sm font-bold text-indigo-200">
        {isAr ? 'بنجهز مكتبتك الدراسية...' : 'Loading your materials library...'}
      </div>
    );
  }

  if (error && !overview) {
    return (
      <div className="min-h-screen bg-[#0D0A2B] p-8">
        <div className="max-w-lg mx-auto p-5 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-sm text-rose-100">
          {error}
        </div>
      </div>
    );
  }

  if (!overview) return null;

  const activeSubject = overview.subjects.find((s) => s.id === activeSubjectId) || null;

  return (
    <div className="relative">
      {error && (
        <div className="fixed top-4 inset-x-4 sm:inset-x-auto sm:end-5 z-50 max-w-md px-4 py-3 rounded-2xl bg-rose-950/95 border border-rose-400/50 text-rose-100 text-xs sm:text-sm font-bold shadow-2xl flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="p-0.5 rounded-lg text-rose-200 hover:bg-rose-500/20 cursor-pointer"
            aria-label={isAr ? 'إغلاق التنبيه' : 'Dismiss error'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 end-5 z-50 px-4 py-3 rounded-2xl bg-emerald-600 text-white text-xs sm:text-sm font-bold shadow-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {screenMode === 'home' && (
        <MyMaterialsHome
          lang={lang}
          snapshot={snapshot}
          overview={overview}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onSearchSubmit={(q) => {
            setSearchQuery(q);
            setScreenMode('search');
          }}
          onToggleLang={onToggleLang}
          onOpenMobileMenu={onOpenMobileMenu}
          onNavigate={onNavigate}
          onMarkNotificationsRead={handleMarkNotificationsRead}
          onOpenSubject={(id) => {
            setActiveSubjectId(id);
            setScreenMode('subject');
          }}
          onCreateSubject={() => setSubjectModal({ open: true, editing: null })}
          onEditSubject={(subj) => setSubjectModal({ open: true, editing: subj })}
          onArchiveSubject={handleArchiveSubject}
          onDeleteSubject={(subj) => setDeleteSubjectTarget(subj)}
          onUploadMaterial={(defaultSubjId) => setUploadModalState({ open: true, subjectId: defaultSubjId })}
          onOpenMaterial={(id) => {
            setViewerInitialPage(null);
            setViewerMaterialId(id);
          }}
          onViewAllSubjects={() => setShowAllSubjects(true)}
          onViewAllRecent={() => setCollectionModal('recent')}
          onViewAllFavorites={() => setCollectionModal('favorites')}
          onOpenTrash={() => setShowTrash(true)}
          onOpenStorageModal={() => setShowStorageModal(true)}
          onImportStarterPack={handleImportStarterPack}
          importingStarter={importingStarter}
        />
      )}

      {screenMode === 'subject' && activeSubject && (
        <SubjectLibraryView
          lang={lang}
          subject={activeSubject}
          overview={overview}
          onBack={() => setScreenMode('home')}
          onOpenMaterial={(id) => {
            setViewerInitialPage(null);
            setViewerMaterialId(id);
          }}
          onUploadHere={(uId, fId) =>
            setUploadModalState({ open: true, subjectId: activeSubject.id, unitId: uId, folderId: fId })
          }
          onEditSubject={(subj) => setSubjectModal({ open: true, editing: subj })}
          onRefreshLibrary={handleRefreshLibrary}
        />
      )}

      {screenMode === 'search' && (
        <SearchResultsView
          lang={lang}
          overview={overview}
          initialQuery={searchQuery}
          onBack={() => setScreenMode('home')}
          onOpenMaterial={(id) => {
            setViewerInitialPage(null);
            setViewerMaterialId(id);
          }}
        />
      )}

      {/* MODALS */}
      {uploadModalState.open && (
        <AddMaterialModal
          lang={lang}
          overview={overview}
          defaultSubjectId={uploadModalState.subjectId}
          defaultUnitId={uploadModalState.unitId}
          defaultFolderId={uploadModalState.folderId}
          onClose={() => setUploadModalState({ open: false })}
          onSuccess={(snap, msg) => handleRefreshLibrary(snap, msg)}
          onOpenExisting={(id) => {
            setViewerInitialPage(null);
            setViewerMaterialId(id);
          }}
        />
      )}

      {viewerMaterialId !== null && (
        <MaterialViewerModal
          lang={lang}
          materialId={viewerMaterialId}
          initialPage={viewerInitialPage}
          overview={overview}
          onClose={() => {
            setViewerMaterialId(null);
            setViewerInitialPage(null);
          }}
          onOpenMaterial={(id) => {
            setViewerInitialPage(null);
            setViewerMaterialId(id);
          }}
          onRefreshLibrary={handleRefreshLibrary}
          onAskAiLegacy={onAskAiAboutMaterial}
          onQuizGenerated={onQuizGenerated}
          onQuestLaunched={(snap, msg) => {
            onRefreshSnapshot(snap);
            onBuddyEvent('Quest launched from your study material!', 'انطلقت رحلة مذاكرة ذكية من ملفك!');
            setViewerMaterialId(null);
            showToast(msg);
            onNavigate('quests');
          }}
        />
      )}

      {subjectModal.open && (
        <SubjectFormModal
          lang={lang}
          editing={subjectModal.editing}
          onClose={() => setSubjectModal({ open: false, editing: null })}
          onSaved={handleRefreshLibrary}
        />
      )}

      {deleteSubjectTarget && (
        <DeleteSubjectConfirmModal
          lang={lang}
          subject={deleteSubjectTarget}
          onClose={() => setDeleteSubjectTarget(null)}
          onConfirm={handleConfirmDeleteSubject}
        />
      )}

      {showAllSubjects && (
        <AllSubjectsModal
          lang={lang}
          subjects={overview.subjects}
          onClose={() => setShowAllSubjects(false)}
          onOpenSubject={(id) => {
            setActiveSubjectId(id);
            setScreenMode('subject');
          }}
          onRestoreSubject={handleRestoreSubject}
        />
      )}

      {collectionModal && (
        <QuickCollectionModal
          lang={lang}
          mode={collectionModal}
          overview={overview}
          onClose={() => setCollectionModal(null)}
          onOpenMaterial={(id) => setViewerMaterialId(id)}
        />
      )}

      {showTrash && (
        <TrashModal
          lang={lang}
          trash={overview.trash}
          onClose={() => setShowTrash(false)}
          onRestore={async (id) => {
            const res = await apiRequest<{ snapshot: DashboardSnapshot }>(`/api/materials/${id}/restore`, { method: 'POST' });
            await handleRefreshLibrary(res.snapshot, isAr ? 'رجع الملف لمكتبتك بنجاح!' : 'Material restored!');
          }}
          onPermanentDelete={async (id) => {
            const res = await apiRequest<{ snapshot: DashboardSnapshot }>(`/api/materials/${id}?permanent=1`, { method: 'DELETE' });
            await handleRefreshLibrary(res.snapshot, isAr ? 'اتمسح الملف نهائياً وتوفرت المساحة.' : 'Permanently deleted.');
          }}
        />
      )}

      {showStorageModal && (
        <StorageDetailsModal
          lang={lang}
          overview={overview}
          onClose={() => setShowStorageModal(false)}
          onOpenTrash={() => setShowTrash(true)}
        />
      )}
    </div>
  );
};
