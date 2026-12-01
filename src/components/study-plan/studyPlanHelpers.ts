import { Language } from '../../types';

export interface CategoryMeta {
  id: string;
  labelAr: string;
  labelEn: string;
  pillBg: string;
  pillBorder: string;
  pillText: string;
  dotColor: string;
  isFixedDefault?: boolean;
}

export const STUDY_CATEGORIES: Record<string, CategoryMeta> = {
  school: {
    id: 'school',
    labelAr: 'المدرسة / الجامعة',
    labelEn: 'School',
    pillBg: 'bg-indigo-500/20',
    pillBorder: 'border-indigo-400/35',
    pillText: 'text-indigo-100',
    dotColor: 'bg-indigo-400',
    isFixedDefault: true,
  },
  private_lesson: {
    id: 'private_lesson',
    labelAr: 'درس / كورس',
    labelEn: 'Private Lesson',
    pillBg: 'bg-purple-500/20',
    pillBorder: 'border-purple-400/35',
    pillText: 'text-purple-100',
    dotColor: 'bg-purple-400',
    isFixedDefault: true,
  },
  study: {
    id: 'study',
    labelAr: 'مذاكرة',
    labelEn: 'Study',
    pillBg: 'bg-violet-500/20',
    pillBorder: 'border-violet-400/35',
    pillText: 'text-violet-100',
    dotColor: 'bg-violet-400',
  },
  homework: {
    id: 'homework',
    labelAr: 'واجب',
    labelEn: 'Homework',
    pillBg: 'bg-sky-500/20',
    pillBorder: 'border-sky-400/35',
    pillText: 'text-sky-100',
    dotColor: 'bg-sky-400',
  },
  project: {
    id: 'project',
    labelAr: 'مشروع / تكليف',
    labelEn: 'Project',
    pillBg: 'bg-amber-500/20',
    pillBorder: 'border-amber-400/35',
    pillText: 'text-amber-100',
    dotColor: 'bg-amber-400',
  },
  assignment: {
    id: 'assignment',
    labelAr: 'تكليف / بحث',
    labelEn: 'Assignment',
    pillBg: 'bg-orange-500/20',
    pillBorder: 'border-orange-400/35',
    pillText: 'text-orange-100',
    dotColor: 'bg-orange-400',
  },
  exam_prep: {
    id: 'exam_prep',
    labelAr: 'مراجعة امتحان',
    labelEn: 'Exam Prep',
    pillBg: 'bg-rose-500/20',
    pillBorder: 'border-rose-400/35',
    pillText: 'text-rose-100',
    dotColor: 'bg-rose-400',
  },
  review: {
    id: 'review',
    labelAr: 'مراجعة',
    labelEn: 'Review',
    pillBg: 'bg-fuchsia-500/20',
    pillBorder: 'border-fuchsia-400/35',
    pillText: 'text-fuchsia-100',
    dotColor: 'bg-fuchsia-400',
  },
  quiz: {
    id: 'quiz',
    labelAr: 'اختبار',
    labelEn: 'Quiz',
    pillBg: 'bg-teal-500/20',
    pillBorder: 'border-teal-400/35',
    pillText: 'text-teal-100',
    dotColor: 'bg-teal-400',
  },
  family: {
    id: 'family',
    labelAr: 'وقت العيلة',
    labelEn: 'Family Time',
    pillBg: 'bg-emerald-500/20',
    pillBorder: 'border-emerald-400/35',
    pillText: 'text-emerald-100',
    dotColor: 'bg-emerald-400',
  },
  entertainment: {
    id: 'entertainment',
    labelAr: 'ترفيه وهوايات',
    labelEn: 'Entertainment',
    pillBg: 'bg-lime-500/20',
    pillBorder: 'border-lime-400/35',
    pillText: 'text-lime-100',
    dotColor: 'bg-lime-400',
  },
  hobbies: {
    id: 'hobbies',
    labelAr: 'هوايات / رياضة',
    labelEn: 'Hobbies',
    pillBg: 'bg-cyan-500/20',
    pillBorder: 'border-cyan-400/35',
    pillText: 'text-cyan-100',
    dotColor: 'bg-cyan-400',
  },
  break: {
    id: 'break',
    labelAr: 'راحة ووقت حر',
    labelEn: 'Free / Break',
    pillBg: 'bg-yellow-500/20',
    pillBorder: 'border-yellow-400/35',
    pillText: 'text-yellow-100',
    dotColor: 'bg-yellow-400',
  },
  personal: {
    id: 'personal',
    labelAr: 'نشاط شخصي',
    labelEn: 'Personal',
    pillBg: 'bg-slate-500/20',
    pillBorder: 'border-slate-400/35',
    pillText: 'text-slate-100',
    dotColor: 'bg-slate-400',
  },
};

export function getCategoryMeta(cat?: string): CategoryMeta {
  if (cat && STUDY_CATEGORIES[cat]) return STUDY_CATEGORIES[cat];
  return STUDY_CATEGORIES.study;
}

export function getPriorityMeta(priority: string, lang: Language) {
  if (priority === 'high') {
    return {
      label: lang === 'ar' ? 'أولوية عالية' : 'High',
      badge: 'bg-rose-500/20 text-rose-200 border-rose-400/35',
    };
  }
  if (priority === 'low') {
    return {
      label: lang === 'ar' ? 'أولوية عادية' : 'Low',
      badge: 'bg-white/10 text-indigo-200 border-white/15',
    };
  }
  return {
    label: lang === 'ar' ? 'أولوية متوسطة' : 'Medium',
    badge: 'bg-amber-500/20 text-amber-200 border-amber-400/35',
  };
}

export function getStatusLabel(status: string, lang: Language) {
  switch (status) {
    case 'completed':
      return {
        label: lang === 'ar' ? 'خلصت' : 'Completed',
        badge: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35',
      };
    case 'partial':
      return {
        label: lang === 'ar' ? 'خلصت جزء' : 'Partial',
        badge: 'bg-amber-500/20 text-amber-200 border-amber-400/35',
      };
    case 'in_progress':
      return {
        label: lang === 'ar' ? 'شغال عليها' : 'In Progress',
        badge: 'bg-violet-500/20 text-violet-200 border-violet-400/35',
      };
    case 'postponed':
    case 'missed':
      return {
        label: lang === 'ar' ? 'متأجلة' : 'Postponed',
        badge: 'bg-rose-500/20 text-rose-200 border-rose-400/35',
      };
    default:
      return {
        label: lang === 'ar' ? 'لسه معملتهاش' : 'Pending',
        badge: 'bg-white/10 text-indigo-200 border-white/15',
      };
  }
}

export const DAY_NAMES_SAT_FRI = [
  { idx: 0, ar: 'السبت', en: 'Sat' },
  { idx: 1, ar: 'الأحد', en: 'Sun' },
  { idx: 2, ar: 'الإثنين', en: 'Mon' },
  { idx: 3, ar: 'الثلاثاء', en: 'Tue' },
  { idx: 4, ar: 'الأربعاء', en: 'Wed' },
  { idx: 5, ar: 'الخميس', en: 'Thu' },
  { idx: 6, ar: 'الجمعة', en: 'Fri' },
];

export const AI_INTERVIEW_TOPICS = [
  { id: 'school_hours', ar: 'مواعيد المدرسة', en: 'School Hours' },
  { id: 'private_lessons', ar: 'الدروس والكورسات', en: 'Lessons & Courses' },
  { id: 'availability', ar: 'الأوقات الفاضية', en: 'Free Windows' },
  { id: 'subjects', ar: 'المواد والدروس', en: 'Subjects' },
  { id: 'daily_lessons', ar: 'الدروس الجديدة', en: 'Daily Lessons' },
  { id: 'homework', ar: 'الواجبات اليومية', en: 'Homework' },
  { id: 'projects', ar: 'المشاريع والتكليفات', en: 'Projects' },
  { id: 'deadlines', ar: 'مواعيد التسليم', en: 'Deadlines' },
  { id: 'exams', ar: 'الامتحانات الجاية', en: 'Exams' },
  { id: 'personal_life', ar: 'العيلة والترفيه', en: 'Family & Leisure' },
  { id: 'study_prefs', ar: 'أوقات المذاكرة والراحة', en: 'Study & Rest' },
];

export function formatTimeShort(t: string): string {
  if (!t) return '';
  return t.slice(0, 5);
}

export async function compressScheduleImage(file: File): Promise<{
  base64: string;
  mimeType: string;
  previewUrl: string;
}> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid image format'));
    el.src = dataUrl;
  });

  const maxDim = 1600;
  let { width, height } = img;
  if (width > maxDim || height > maxDim) {
    const scale = maxDim / Math.max(width, height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const b64 = dataUrl.split(',')[1] || '';
    return { base64: b64, mimeType: file.type || 'image/jpeg', previewUrl: dataUrl };
  }
  ctx.drawImage(img, 0, 0, width, height);
  const outMime = file.type === 'image/png' && file.size < 1_500_000 ? 'image/png' : 'image/jpeg';
  const compressed = canvas.toDataURL(outMime, 0.85);
  return {
    base64: compressed.split(',')[1] || '',
    mimeType: outMime,
    previewUrl: compressed,
  };
}
