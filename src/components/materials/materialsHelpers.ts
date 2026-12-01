import { getAuthToken } from '../../api';
import { Language } from '../../types';

export function getMaterialFileUrl(materialId: number, download = false): string {
  const token = getAuthToken();
  const params = new URLSearchParams();
  if (token) params.set('token', token);
  if (download) params.set('download', '1');
  const qs = params.toString();
  return `/api/materials/${materialId}/file${qs ? `?${qs}` : ''}`;
}

export function getMaterialVersionFileUrl(versionId: number, download = false): string {
  const token = getAuthToken();
  const params = new URLSearchParams();
  if (token) params.set('token', token);
  if (download) params.set('download', '1');
  const qs = params.toString();
  return `/api/materials/versions/${versionId}/file${qs ? `?${qs}` : ''}`;
}

export function formatBytes(bytes: number, lang: Language): string {
  const b = Math.max(0, Number(bytes) || 0);
  if (b < 1024) return `${b} ${lang === 'ar' ? 'بايت' : 'B'}`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} ${lang === 'ar' ? 'ك.ب' : 'KB'}`;
  if (b < 1024 * 1024 * 1024) {
    const mb = b / (1024 * 1024);
    return `${mb >= 10 ? Math.round(mb) : Math.round(mb * 10) / 10} MB`;
  }
  const gb = b / (1024 * 1024 * 1024);
  return `${Math.round(gb * 100) / 100} GB`;
}

export function formatRelativeTime(iso: string | null | undefined, lang: Language): string {
  if (!iso) return '';
  const ts = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`).getTime();
  if (Number.isNaN(ts)) return iso.slice(0, 10);
  const diffMin = Math.max(1, Math.floor((Date.now() - ts) / 60000));
  if (lang === 'en') {
    if (diffMin < 60) return `${diffMin}m ago`;
    const h = Math.floor(diffMin / 60);
    if (h < 24) return `${h}h ago`;
    const d = Math.floor(h / 24);
    return `${d}d ago`;
  }
  if (diffMin < 2) return 'من لحظة';
  if (diffMin < 60) return `من ${diffMin} دقيقة`;
  const h = Math.floor(diffMin / 60);
  if (h === 1) return 'من ساعة';
  if (h === 2) return 'من ساعتين';
  if (h < 24) return `من ${h} ساعات`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'امبارح';
  if (d === 2) return 'من يومين';
  if (d < 7) return `من ${d} أيام`;
  return iso.slice(0, 10);
}

export function formatDurationSeconds(sec: number): string {
  const total = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export interface CategoryMeta {
  id: string;
  labelAr: string;
  labelEn: string;
  bg: string;
  text: string;
  border: string;
  badgeText: string;
}

export const CATEGORY_META_MAP: Record<string, CategoryMeta> = {
  pdf: {
    id: 'pdf',
    labelAr: 'ملف PDF',
    labelEn: 'PDF',
    bg: 'bg-rose-500/20',
    text: 'text-rose-300',
    border: 'border-rose-400/35',
    badgeText: 'PDF',
  },
  word: {
    id: 'word',
    labelAr: 'ملف Word',
    labelEn: 'Word',
    bg: 'bg-blue-500/20',
    text: 'text-blue-300',
    border: 'border-blue-400/35',
    badgeText: 'DOC',
  },
  powerpoint: {
    id: 'powerpoint',
    labelAr: 'عرض تقديمي',
    labelEn: 'PowerPoint',
    bg: 'bg-orange-500/20',
    text: 'text-orange-300',
    border: 'border-orange-400/35',
    badgeText: 'PPT',
  },
  image: {
    id: 'image',
    labelAr: 'صورة / ملخص',
    labelEn: 'Image',
    bg: 'bg-indigo-500/20',
    text: 'text-indigo-300',
    border: 'border-indigo-400/35',
    badgeText: 'IMG',
  },
  scanned: {
    id: 'scanned',
    labelAr: 'ورق مصوّر',
    labelEn: 'Scanned Note',
    bg: 'bg-violet-500/20',
    text: 'text-violet-300',
    border: 'border-violet-400/35',
    badgeText: 'SCAN',
  },
  video: {
    id: 'video',
    labelAr: 'فيديو شرح',
    labelEn: 'Video',
    bg: 'bg-purple-500/20',
    text: 'text-purple-300',
    border: 'border-purple-400/35',
    badgeText: 'VID',
  },
  audio: {
    id: 'audio',
    labelAr: 'تسجيل صوتي',
    labelEn: 'Audio',
    bg: 'bg-teal-500/20',
    text: 'text-teal-300',
    border: 'border-teal-400/35',
    badgeText: 'AUDIO',
  },
  link: {
    id: 'link',
    labelAr: 'رابط تعليمي',
    labelEn: 'Educational Link',
    bg: 'bg-sky-500/20',
    text: 'text-sky-300',
    border: 'border-sky-400/35',
    badgeText: 'LINK',
  },
  note: {
    id: 'note',
    labelAr: 'ملاحظات وملخص',
    labelEn: 'Study Note',
    bg: 'bg-amber-500/20',
    text: 'text-amber-300',
    border: 'border-amber-400/35',
    badgeText: 'NOTE',
  },
  worksheet: {
    id: 'worksheet',
    labelAr: 'شيت تمارين',
    labelEn: 'Worksheet',
    bg: 'bg-teal-500/20',
    text: 'text-teal-300',
    border: 'border-teal-400/35',
    badgeText: 'SHEET',
  },
  assignment: {
    id: 'assignment',
    labelAr: 'واجب / مشروع',
    labelEn: 'Assignment',
    bg: 'bg-emerald-500/20',
    text: 'text-emerald-300',
    border: 'border-emerald-400/35',
    badgeText: 'TASK',
  },
  document: {
    id: 'document',
    labelAr: 'مستند نصي',
    labelEn: 'Document',
    bg: 'bg-slate-500/20',
    text: 'text-slate-200',
    border: 'border-slate-400/35',
    badgeText: 'DOC',
  },
};

export function getMaterialCategoryMeta(category?: string | null, mime?: string | null): CategoryMeta {
  const key = (category || '').toLowerCase();
  if (CATEGORY_META_MAP[key]) return CATEGORY_META_MAP[key];
  if (mime?.includes('pdf')) return CATEGORY_META_MAP.pdf;
  if (mime?.startsWith('image/')) return CATEGORY_META_MAP.image;
  if (mime?.startsWith('video/')) return CATEGORY_META_MAP.video;
  if (mime?.startsWith('audio/')) return CATEGORY_META_MAP.audio;
  if (mime?.includes('word')) return CATEGORY_META_MAP.word;
  if (mime?.includes('presentation')) return CATEGORY_META_MAP.powerpoint;
  return CATEGORY_META_MAP.document;
}

export const SUBJECT_COLOR_PRESETS = [
  { hex: '#7C3AED', labelAr: 'بنفسجي', labelEn: 'Violet' },
  { hex: '#3B82F6', labelAr: 'أزرق سماوي', labelEn: 'Blue' },
  { hex: '#10B981', labelAr: 'أخضر زمردي', labelEn: 'Emerald' },
  { hex: '#F59E0B', labelAr: 'كهرماني', labelEn: 'Amber' },
  { hex: '#EC4899', labelAr: 'وردي', labelEn: 'Pink' },
  { hex: '#6366F1', labelAr: 'نيلي', labelEn: 'Indigo' },
];

export const SUBJECT_ICON_CHOICES = [
  { id: 'atom', labelAr: 'علوم / رياضيات', labelEn: 'Atom / Math' },
  { id: 'flask', labelAr: 'فيزياء / كيمياء', labelEn: 'Lab / Flask' },
  { id: 'dna', labelAr: 'أحياء', labelEn: 'Biology / DNA' },
  { id: 'book', labelAr: 'لغات / أدب', labelEn: 'Book / Languages' },
  { id: 'calculator', labelAr: 'حساب / إحصاء', labelEn: 'Calculator' },
  { id: 'globe', labelAr: 'جغرافيا / تاريخ', labelEn: 'Globe / Social' },
  { id: 'code', labelAr: 'برمجة / حاسب', labelEn: 'Code / Tech' },
];

export function uploadMaterialWithProgress(params: {
  formData: FormData;
  onProgress: (percent: number) => void;
}): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/materials/upload');
    const token = getAuthToken();
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.withCredentials = true;

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = Math.min(99, Math.round((ev.loaded / ev.total) * 100));
        params.onProgress(pct);
      }
    };

    xhr.onload = () => {
      params.onProgress(100);
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = {};
      }
      resolve({
        ok: xhr.status >= 200 && xhr.status < 300,
        status: xhr.status,
        data,
      });
    };

    xhr.onerror = () => {
      reject(new Error('Network error while uploading'));
    };

    xhr.send(params.formData);
  });
}
