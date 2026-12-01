export interface ValidationResult<T = unknown> {
  valid: boolean;
  errorEn?: string;
  errorAr?: string;
  data?: T;
}

export function sanitizeText(input: unknown, maxLen = 5000): string {
  if (typeof input !== 'string') return '';
  return input.replace(/\0/g, '').trim().slice(0, maxLen);
}

export function validateEmail(email: unknown): ValidationResult<string> {
  const clean = sanitizeText(email, 254).toLowerCase();
  if (!clean) {
    return {
      valid: false,
      errorEn: 'Please enter your email address.',
      errorAr: 'يرجى إدخال البريد الإلكتروني.',
    };
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  if (!emailRegex.test(clean)) {
    return {
      valid: false,
      errorEn: 'Please enter a valid email address.',
      errorAr: 'يرجى إدخال بريد إلكتروني صحيح.',
    };
  }
  return { valid: true, data: clean };
}

export function validatePassword(password: unknown): ValidationResult<string> {
  if (typeof password !== 'string' || password.length === 0) {
    return {
      valid: false,
      errorEn: 'Please enter a password.',
      errorAr: 'يرجى إدخال كلمة المرور.',
    };
  }
  if (password.length < 8) {
    return {
      valid: false,
      errorEn: 'Password must be at least 8 characters long.',
      errorAr: 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.',
    };
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return {
      valid: false,
      errorEn: 'Password must include both letters and numbers.',
      errorAr: 'يجب أن تحتوي كلمة المرور على حروف وأرقام.',
    };
  }
  return { valid: true, data: password };
}

export function validateDateStr(dateStr: unknown): ValidationResult<string> {
  const clean = sanitizeText(dateStr, 20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    return {
      valid: false,
      errorEn: 'Please select a valid date (YYYY-MM-DD).',
      errorAr: 'يرجى اختيار تاريخ صحيح.',
    };
  }
  const parsed = new Date(`${clean}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return {
      valid: false,
      errorEn: 'Invalid calendar date.',
      errorAr: 'تاريخ غير صالح.',
    };
  }
  return { valid: true, data: clean };
}

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(mins: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(mins)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function validateTimeRange(startTime: unknown, endTime: unknown): ValidationResult<{ startTime: string; endTime: string; durationMinutes: number }> {
  const s = sanitizeText(startTime, 10);
  const e = sanitizeText(endTime, 10);
  const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!timeRegex.test(s) || !timeRegex.test(e)) {
    return {
      valid: false,
      errorEn: 'Please provide valid start and end times (HH:MM).',
      errorAr: 'يرجى إدخال وقت بداية ونهاية صحيحين.',
    };
  }
  const startMins = timeToMinutes(s);
  const endMins = timeToMinutes(e);
  if (endMins <= startMins) {
    return {
      valid: false,
      errorEn: 'End time must be after start time.',
      errorAr: 'يجب أن يكون وقت الانتهاء بعد وقت البدء.',
    };
  }
  const durationMinutes = endMins - startMins;
  if (durationMinutes < 5 || durationMinutes > 360) {
    return {
      valid: false,
      errorEn: 'Study task duration must be between 5 and 360 minutes.',
      errorAr: 'يجب أن تتراوح مدة المهمة بين 5 و 360 دقيقة.',
    };
  }
  return { valid: true, data: { startTime: s, endTime: e, durationMinutes } };
}

export function validateUrl(url: unknown): ValidationResult<string> {
  const clean = sanitizeText(url, 1000);
  if (!clean) {
    return {
      valid: false,
      errorEn: 'Please enter a URL.',
      errorAr: 'يرجى إدخال الرابط.',
    };
  }
  try {
    const u = new URL(clean);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      throw new Error('bad protocol');
    }
    return { valid: true, data: u.toString() };
  } catch {
    return {
      valid: false,
      errorEn: 'Please enter a valid http/https URL.',
      errorAr: 'يرجى إدخال رابط يبدأ بـ http أو https.',
    };
  }
}

export interface GeneratedQuestionPayload {
  question_type: 'mcq' | 'tf' | 'short';
  prompt: string;
  options: string[];
  correct_answer: string;
  explanation: string;
  topic_tag: string;
}

export interface GeneratedQuizPayload {
  title: string;
  questions: GeneratedQuestionPayload[];
}

export function validateGeneratedQuiz(raw: unknown, expectedCount: number): ValidationResult<GeneratedQuizPayload> {
  if (!raw || typeof raw !== 'object') {
    return {
      valid: false,
      errorEn: 'AI returned an invalid quiz structure.',
      errorAr: 'أعاد الذكاء الاصطناعي بنية اختبار غير صالحة.',
    };
  }
  const obj = raw as Record<string, unknown>;
  const title = sanitizeText(obj.title, 200);
  if (!title) {
    return {
      valid: false,
      errorEn: 'Generated quiz is missing a title.',
      errorAr: 'الاختبار المُنشأ يفتقد العنوان.',
    };
  }
  if (!Array.isArray(obj.questions) || obj.questions.length === 0) {
    return {
      valid: false,
      errorEn: 'Generated quiz contains no questions.',
      errorAr: 'لا يحتوي الاختبار على أسئلة.',
    };
  }

  const validatedQuestions: GeneratedQuestionPayload[] = [];
  for (const item of obj.questions.slice(0, Math.max(expectedCount, 1))) {
    if (!item || typeof item !== 'object') continue;
    const q = item as Record<string, unknown>;
    const qType = q.question_type === 'tf' || q.question_type === 'short' ? q.question_type : 'mcq';
    const prompt = sanitizeText(q.prompt, 1000);
    const correct = sanitizeText(q.correct_answer, 500);
    const explanation = sanitizeText(q.explanation, 1000);
    const topicTag = sanitizeText(q.topic_tag, 120) || 'General';

    if (!prompt || !correct) continue;

    let options: string[] = [];
    if (qType === 'mcq') {
      options = Array.isArray(q.options)
        ? q.options.map((o) => sanitizeText(o, 400)).filter(Boolean)
        : [];
      if (options.length < 2) continue;
      if (!options.includes(correct)) {
        options[0] = correct;
      }
    } else if (qType === 'tf') {
      options = Array.isArray(q.options) && q.options.length === 2
        ? q.options.map((o) => sanitizeText(o, 100))
        : ['True', 'False'];
      if (!options.includes(correct)) {
        // normalize boolean string
        const lower = correct.toLowerCase();
        if (lower.includes('true') || lower.includes('صح')) {
          options = lower.includes('صح') ? ['صح', 'خطأ'] : ['True', 'False'];
        } else {
          options = lower.includes('خطأ') ? ['صح', 'خطأ'] : ['True', 'False'];
        }
      }
    }

    validatedQuestions.push({
      question_type: qType,
      prompt,
      options,
      correct_answer: correct,
      explanation: explanation || correct,
      topic_tag: topicTag,
    });
  }

  if (validatedQuestions.length === 0) {
    return {
      valid: false,
      errorEn: 'AI questions failed validation checks.',
      errorAr: 'فشلت أسئلة الذكاء الاصطناعي في اجتياز التحقق.',
    };
  }

  return {
    valid: true,
    data: { title, questions: validatedQuestions },
  };
}

export const ALLOWED_UPLOAD_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/x-wav',
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/ogg',
  'audio/webm',
  'application/octet-stream', // checked against safe extension whitelist below
]);

export const SAFE_UPLOAD_EXTENSIONS = new Set([
  '.pdf',
  '.docx',
  '.pptx',
  '.txt',
  '.md',
  '.csv',
  '.json',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.mp4',
  '.webm',
  '.mov',
  '.mp3',
  '.wav',
  '.m4a',
  '.ogg',
]);

export const BLOCKED_UPLOAD_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.sh', '.ps1', '.vbs', '.js', '.mjs', '.cjs',
  '.ts', '.tsx', '.jsx', '.php', '.py', '.rb', '.pl', '.dll', '.so',
  '.msi', '.apk', '.jar', '.html', '.htm', '.svg',
]);

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB per file
export const USER_STORAGE_QUOTA_BYTES = 1024 * 1024 * 1024; // 1 GB per student

