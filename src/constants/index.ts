import type { NavSection } from '../types';

export const ROUTES = {
  DASHBOARD: 'dashboard' as NavSection,
  AI_ASSISTANT: 'ai-assistant' as NavSection,
  FOCUS_MODE: 'focus-mode' as NavSection,
  MATERIALS: 'materials' as NavSection,
  STUDY_PLAN: 'study-plan' as NavSection,
  QUESTS: 'quests' as NavSection,
  MIND_SPACE: 'mind-space' as NavSection,
  QUIZZES: 'quizzes' as NavSection,
  FLASHCARDS: 'flashcards' as NavSection,
  REPORTS: 'reports' as NavSection,
  STUDY_HUB: 'study-hub' as NavSection,
  STUDENT_VOICE: 'student-voice' as NavSection,
  OWNER_ADMIN: 'owner-admin' as NavSection,
  SETTINGS: 'settings' as NavSection,
} as const;

export const STORAGE_KEYS = {
  AUTH_TOKEN: 'smart_edu_token',
  HUB_GUIDE_DISMISSED: 'smartedu_hub_guide_dismissed',
  QUEST_GUIDE_DISMISSED: 'smartedu_quest_guide_dismissed',
  ERROR_QUEUE: 'smartedu_client_error_log',
} as const;

export const UPLOAD_LIMITS = {
  MAX_BYTES: 25 * 1024 * 1024, // 25 MB
  MAX_MB: 25,
  ALLOWED_EXTENSIONS: ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.png', '.jpg', '.jpeg', '.webp', '.mp4', '.webm', '.txt', '.md', '.csv'],
} as const;

export const API_ENDPOINTS = {
  HEALTH: '/api/health',
  DASHBOARD: '/api/dashboard',
  MATERIALS_UPLOAD: '/api/materials/upload',
  TELEMETRY_ERRORS: '/api/telemetry/errors',
  FEEDBACK: '/api/feedback',
  FEEDBACK_BOARD: '/api/feedback/board',
  EXAMS_READINESS: '/api/exams/readiness',
  ADMIN_OVERVIEW: '/api/admin/overview',
  ADMIN_STUDENTS: '/api/admin/students',
} as const;
