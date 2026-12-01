export type Language = 'en' | 'ar';

export type NavSection =
  | 'dashboard'
  | 'applied-tech'
  | 'ai-assistant'
  | 'focus-mode'
  | 'materials'
  | 'study-plan'
  | 'quests'
  | 'mind-space'
  | 'quizzes'
  | 'flashcards'
  | 'smart-lab'
  | 'reports'
  | 'study-hub'
  | 'student-voice'
  | 'owner-admin'
  | 'settings';

export interface UserInfo {
  id: number;
  email: string;
  fullName: string;
  role: string;
}

export interface SubjectItem {
  id: number;
  name: string;
  name_ar: string;
  description?: string;
  icon?: string;
  color: string;
  is_archived?: number;
  progress_percent: number;
  completed_tasks?: number;
  total_tasks?: number;
  quizzes_taken?: number;
  avg_quiz_score?: number;
  files_count?: number;
  units_count?: number;
  folders_count?: number;
}

export interface TaskItem {
  id: number;
  subject_id: number | null;
  subject_name?: string;
  subject_name_ar?: string;
  subject_color?: string;
  weekly_goal_id?: number | null;
  quest_mission_id?: number | null;
  quiz_id?: number | null;
  material_id?: number | null;
  unit_id?: number | null;
  material_title?: string | null;
  material_category?: string | null;
  unit_title?: string | null;
  project_id?: number | null;
  inbox_item_id?: number | null;
  title: string;
  description: string;
  scheduled_date: string;
  start_time: string;
  end_time: string;
  duration_minutes: number;
  task_type: string;
  category?: string;
  is_fixed?: number;
  deadline?: string | null;
  completion_percent?: number;
  status: 'pending' | 'in_progress' | 'partial' | 'completed' | 'missed' | 'postponed' | 'rescheduled';
  priority: string;
  source: string;
}

export interface WeeklyCommitmentItem {
  id: number;
  day_of_week: number; // 0 = Sat ... 6 = Fri
  title: string;
  category: string;
  start_time: string;
  end_time: string;
  is_fixed: number;
  notes?: string;
}

export interface StudyProjectItem {
  id: number;
  subject_id: number | null;
  subject_name?: string;
  subject_name_ar?: string;
  subject_color?: string;
  title: string;
  project_type: 'assignment' | 'project' | 'research' | 'presentation' | 'exam' | string;
  description: string;
  deadline: string;
  priority: 'high' | 'medium' | 'low' | string;
  estimated_minutes: number;
  status: 'active' | 'partial' | 'completed' | 'postponed' | string;
  progress_percent: number;
}

export interface DailyInboxItem {
  id: number;
  raw_text: string;
  title: string;
  item_type: 'new_lesson' | 'homework' | 'project' | 'exam' | 'personal' | string;
  subject_id: number | null;
  subject_name?: string;
  subject_name_ar?: string;
  deadline: string | null;
  estimated_minutes: number;
  priority: 'high' | 'medium' | 'low' | string;
  status: 'unscheduled' | 'scheduled' | string;
  ai_classified: number;
  created_at: string;
}

export interface ConflictWarningItem {
  taskId: number;
  taskTitle: string;
  scheduledDate: string;
  taskTime: string;
  commitmentTitle: string;
  commitmentTime: string;
}

export interface StudyPlanDay {
  dayIndex: number; // 0 = Sat ... 6 = Fri
  date: string;
  dayNameAr: string;
  dayNameEn: string;
  dayNum: number;
  monthAr: string;
  shortDateEn: string;
  isToday: boolean;
  isPast: boolean;
  tasks: TaskItem[];
  commitments: WeeklyCommitmentItem[];
  projectsDue: StudyProjectItem[];
  studyMinutes: number;
}

export interface StudyPlanDraftItem {
  id: number;
  draft_type: string;
  prompt_text: string;
  summary_ar: string;
  summary_en: string;
  payload: Record<string, unknown>;
  status: string;
  created_at: string;
}

export interface StudyPlanPreferences {
  notify_tasks?: number;
  notify_quizzes?: number;
  notify_missed?: number;
  notify_goals?: number;
  notify_ai?: number;
  notify_plan_reminders?: number;
  notify_deadlines?: number;
}

export interface StudyPlanOverview {
  hasActivePlan: boolean;
  today: string;
  weekOffset: number;
  weekStart: string;
  weekEnd: string;
  days: StudyPlanDay[];
  summary: {
    studyTasksCount: number;
    pendingAssignmentsCount: number;
    upcomingExamsCount: number;
    plannedStudyMinutes: number;
    plannedStudyHours: number;
    completedTasksCount: number;
    partialTasksCount: number;
    totalActionableTasks: number;
    completionPercent: number;
    unfinishedCount: number;
  };
  dailyCompletionHistory: Array<{ label: string; completed: number; total: number }>;
  tasks: TaskItem[];
  todayTasks: TaskItem[];
  unfinishedOrPostponed: TaskItem[];
  commitments: WeeklyCommitmentItem[];
  projects: StudyProjectItem[];
  inboxItems: DailyInboxItem[];
  pendingDrafts: StudyPlanDraftItem[];
  subjects: SubjectItem[];
  materials: Array<{
    id: number;
    title: string;
    type: string;
    content_category?: string;
    subject_id: number | null;
    unit_id?: number | null;
  }>;
  upcomingQuizzes: Array<{ id: number; title: string; topic_name: string; subject_id: number | null }>;
  notifications: NotificationItem[];
  preferences: StudyPlanPreferences;
  conflictWarnings: ConflictWarningItem[];
  availability: {
    dailyAvailableMinutes: number;
    availableWindows: string[];
    unavailableWindows: string[];
    allowedStudyDays?: number[];
    weeklyCapacity?: {
      availableMinutes: number;
      requiredMinutes: number;
      fits: boolean;
      allowedDaysCount: number;
    };
  };
}

export interface RescheduleMove {
  taskId: number;
  title: string;
  subjectName: string;
  priority: string;
  deadline: string | null;
  oldDate: string;
  oldTime: string;
  newDate: string;
  newStartTime: string;
  newEndTime: string;
  durationMinutes: number;
  reasonAr: string;
}

export interface RescheduleProposal {
  hasChanges: boolean;
  draftId: number | null;
  moves: RescheduleMove[];
  insufficientTimeNoteAr: string | null;
  summaryAr: string;
  summaryEn: string;
}

export interface QuestMission {
  id: number;
  quest_id: number;
  step_order: number;
  mission_type: string;
  title: string;
  description: string;
  linked_quiz_id: number | null;
  xp_reward: number;
  status: 'locked' | 'active' | 'completed';
  completed_at: string | null;
}

export interface SmartQuest {
  id: number;
  weekly_goal_id: number | null;
  subject_id: number | null;
  subject_name?: string;
  subject_name_ar?: string;
  title: string;
  description: string;
  xp_reward: number;
  status: 'active' | 'completed';
  missions: QuestMission[];
}

export interface RecommendationItem {
  id: number;
  subject_id: number | null;
  subject_name?: string;
  subject_name_ar?: string;
  topic_name: string;
  reason_en: string;
  reason_ar: string;
  action_title_en: string;
  action_title_ar: string;
  duration_minutes: number;
  status: string;
}

export interface NotificationItem {
  id: number;
  type: string;
  title_en: string;
  title_ar: string;
  message_en: string;
  message_ar: string;
  link_page: string;
  is_read: number;
  created_at: string;
}

export interface AchievementItem {
  id: number;
  code: string;
  title_en: string;
  title_ar: string;
  description_en: string;
  description_ar: string;
  points_reward: number;
  unlocked_at: string;
}

export interface QuizAttemptSummary {
  id: number;
  quiz_id: number;
  quiz_title: string;
  subject_id: number | null;
  subject_name?: string;
  subject_name_ar?: string;
  score: number;
  total_questions: number;
  percentage: number;
  ai_analysis: string;
  weak_topics_json: string;
  strong_topics_json: string;
  completed_at: string;
}

export interface WeaknessItem {
  id: number;
  subject_id: number | null;
  subject_name?: string;
  subject_name_ar?: string;
  topic_name: string;
  evidence_count: number;
  average_score: number;
  status: string;
  recommended_action: string;
}

export interface DashboardSnapshot {
  user: {
    id: number;
    email: string;
    full_name: string;
    role: string;
  };
  profile: {
    educational_system_id: number | null;
    grade_id: number | null;
    system_code?: string;
    grade_code?: string;
    system_name_en?: string;
    system_name_ar?: string;
    grade_name_en?: string;
    grade_name_ar?: string;
    specialty?: string;
    ats_school_name?: string | null;
    ats_specialization_name?: string | null;
    ats_custom_school?: string;
    ats_provisional?: number | null;
    day_mode?: 'school_day' | 'factory_day' | string;
    thanawiya_stream?: 'general' | 'science_bio' | 'science_math' | 'literary' | string;
    target_score_goal?: number;
    target_score_total?: number;
    target_college?: string;
    preferred_language: Language;
    study_style: string;
    onboarding_completed: number;
    daily_available_minutes: number;
    available_windows_json: string;
    unavailable_windows_json: string;
    personal_activities_json: string;
    mind_state: string;
  };
  stats: {
    weeklyGoalsDone: number;
    weeklyGoalsTarget: number;
    activeGoal: {
      id: number;
      title: string;
      completed_count: number;
      target_count: number;
      status: string;
    } | null;
    currentStreak: number;
    longestStreak: number;
    totalPoints: number;
    overallProgress: number;
    materialsCount: number;
    overdueCount: number;
    completedTasksTotal?: number;
    totalTasksCount?: number;
    totalStudyMinutes?: number;
    quizzesTakenCount?: number;
    avgQuizScore?: number;
    flashcardsMastered?: number;
    currentUserRank?: number | null;
    projectedScore320?: number;
    targetScoreGoal?: number;
    targetScoreTotal?: number;
    nearestExamDaysLeft?: number | null;
  };
  materialCounts: {
    pdf: number;
    image: number;
    note: number;
    link: number;
    text: number;
    document: number;
    total: number;
  };
  recentQuizScores: Array<{
    id: number;
    percentage: number;
    quiz_title: string;
    completed_at: string;
  }>;
  leaderboard: Array<{
    rank: number;
    userId: number;
    fullName: string;
    totalPoints: number;
    isCurrentUser: boolean;
  }>;
  dynamicMessage: {
    en: string;
    ar: string;
  };
  todayTasks: TaskItem[];
  subjects: SubjectItem[];
  latestQuizAttempt: QuizAttemptSummary | null;
  activeRecommendations: RecommendationItem[];
  activeQuest: SmartQuest | null;
  questSummary?: QuestDashboardSummary;
  achievements: AchievementItem[];
  notifications: NotificationItem[];
  unreadNotifications: number;
  weaknesses: WeaknessItem[];
}

export interface MaterialTagItem {
  id: number;
  name: string;
  color: string;
  is_system?: number;
}

export interface MaterialUnitItem {
  id: number;
  user_id: number;
  subject_id: number;
  parent_id: number | null;
  node_type: 'unit' | 'chapter' | 'lesson';
  title: string;
  description: string;
  order_index: number;
}

export interface MaterialFolderItem {
  id: number;
  user_id: number;
  subject_id: number | null;
  parent_id: number | null;
  name: string;
  color: string;
  is_deleted: number;
}

export interface MaterialItem {
  id: number;
  user_id: number;
  subject_id: number | null;
  subject_name?: string;
  subject_name_ar?: string;
  subject_color?: string;
  unit_id?: number | null;
  unit_title?: string | null;
  chapter_id?: number | null;
  lesson_id?: number | null;
  folder_id?: number | null;
  folder_name?: string | null;
  title: string;
  description?: string;
  type: string;
  content_category: string;
  mime_type?: string | null;
  original_name?: string | null;
  file_size: number;
  file_hash?: string | null;
  url?: string | null;
  summary: string;
  raw_text?: string;
  ai_processed: number;
  status: 'uploading' | 'processing' | 'ready' | 'failed' | string;
  processing_error?: string;
  current_version: number;
  last_position_seconds: number;
  completed_reading: number;
  is_deleted: number;
  deleted_at?: string | null;
  last_accessed_at?: string | null;
  created_at: string;
  updated_at?: string;
  is_favorite?: boolean;
  tags?: MaterialTagItem[];
  linked_quizzes_count?: number;
  linked_tasks_count?: number;
}

export interface MaterialVersionItem {
  id: number;
  version_number: number;
  file_size: number;
  mime_type: string | null;
  original_name: string | null;
  url: string | null;
  summary: string;
  status: string;
  notes: string;
  created_at: string;
}

export interface MaterialBookmarkItem {
  id: number;
  material_id: number;
  page_number: number;
  timestamp_seconds: number;
  label: string;
  note_text: string;
  highlight_text: string;
  created_at: string;
}

export interface MaterialNoteItem {
  id: number;
  subject_id: number | null;
  material_id: number | null;
  unit_id: number | null;
  page_number: number | null;
  timestamp_seconds: number | null;
  highlight_text?: string;
  title: string;
  content: string;
  created_at: string;
}

export interface MaterialChunkItem {
  id: number;
  chunk_index: number;
  page_number: number;
  content: string;
}

export interface StorageOverview {
  usedBytes: number;
  activeBytes: number;
  trashBytes: number;
  versionBytes: number;
  quotaBytes: number;
  remainingBytes: number;
  usedPercent: number;
  nearLimit: boolean;
  atLimit: boolean;
  activeFilesCount: number;
  trashFilesCount: number;
  bySubject: Array<{
    subject_id: number;
    name: string;
    name_ar: string;
    color: string;
    bytes: number;
    files_count: number;
  }>;
  byCategory: Array<{
    category: string;
    bytes: number;
    files_count: number;
  }>;
}

export interface MaterialsLibraryOverview {
  subjects: SubjectItem[];
  materials: MaterialItem[];
  recentlyOpened: MaterialItem[];
  recentlyAdded: MaterialItem[];
  completedReading: MaterialItem[];
  favorites: MaterialItem[];
  trash: MaterialItem[];
  units: MaterialUnitItem[];
  folders: MaterialFolderItem[];
  tags: MaterialTagItem[];
  storage: StorageOverview;
}

export interface MaterialsSearchResult extends MaterialItem {
  snippet: string;
  matchedIn: string[];
  matchedPage?: number | null;
}

export interface MaterialsAnalytics {
  subjectsCount: number;
  activeFilesCount: number;
  completedReadingCount: number;
  byType: Array<{ category: string; count: number }>;
  mostUsedSubjects: Array<{
    id: number;
    name: string;
    name_ar: string;
    color: string;
    files_count: number;
    activity_count: number;
  }>;
  taskLinkedMaterials: Array<{
    task_id: number;
    task_title: string;
    task_status: string;
    scheduled_date: string;
    material_id: number;
    material_title: string;
    content_category: string;
  }>;
  materialSourcedQuizzes: Array<{
    quiz_id: number;
    quiz_title: string;
    material_id: number;
    material_title: string | null;
    latest_score: number | null;
  }>;
  materialLinkedQuests: Array<{
    quest_id: number;
    quest_title: string;
    status: string;
    material_id: number;
    material_title: string | null;
  }>;
  recentActivity: Array<{
    id: number;
    material_id: number | null;
    subject_id: number | null;
    action_type: string;
    details: string;
    created_at: string;
    material_title?: string | null;
    subject_name_ar?: string | null;
    subject_name?: string | null;
  }>;
  storage: StorageOverview;
}

export type StudyModeType = 'explain' | 'summarize' | 'test' | 'video' | 'flashcards' | 'solve';

export interface AiSessionPart {
  partIndex: number;
  title: string;
  explanation: string;
  keyPoints: string[];
  formulas: string[];
  example: string;
  sourcePages: string;
  supplementaryNote?: string;
}

export interface QuickCheckQuestion {
  prompt: string;
  options: string[];
  correct_answer: string;
  concept_tag: string;
  explanation: string;
}

export interface FlashcardItem {
  front: string;
  back: string;
  sourcePage: string;
}

export interface EducationalVideoItem {
  videoId: string;
  title: string;
  channel: string;
  duration: string;
  thumbnail: string;
  watchUrl: string;
  embedUrl: string | null;
  embeddable: boolean;
  relevanceReason: string;
}

export interface AiSessionInteraction {
  id: number;
  session_id: number;
  part_index: number;
  interaction_type: string;
  prompt: string;
  response_text: string;
  question_json: string | null;
  student_answer: string | null;
  is_correct: number | null;
  concept_tag: string;
  source_pages: string;
  created_at: string;
}

export interface AiStudySession {
  id: number;
  subject_id: number | null;
  subject_name?: string;
  subject_name_ar?: string;
  subject_color?: string;
  task_id: number | null;
  material_id: number | null;
  material_title?: string;
  material_original_name?: string;
  content_category?: string;
  unit_id: number | null;
  lesson_title: string;
  selectedPages: number[];
  study_mode: StudyModeType;
  status: 'active' | 'summary_ready' | 'completed';
  stage: 'explain' | 'practice' | 'review' | 'summary';
  current_part_index: number;
  total_parts: number;
  parts: AiSessionPart[];
  completedParts: number[];
  weakConcepts: string[];
  masteredConcepts: string[];
  elapsed_seconds: number;
  summary_id: number | null;
  focus_session_id: number | null;
  created_at: string;
  updated_at: string;
  completed_at?: string | null;
}

export interface LessonSummary {
  id: number;
  study_session_id: number | null;
  subject_id: number | null;
  subject_name?: string;
  subject_name_ar?: string;
  subject_color?: string;
  material_id: number | null;
  material_title?: string;
  unit_id: number | null;
  lesson_title: string;
  source_pages: string;
  overview: string;
  definitions: Array<{ term: string; definition: string; sourcePage: string }>;
  mainIdeas: Array<{ idea: string; sourcePage: string }>;
  formulas: Array<{ formula: string; meaning: string; sourcePage: string }>;
  examples: Array<{ title: string; detail: string; sourcePage: string }>;
  relationships: string[];
  struggledPoints: Array<{ concept: string; note: string }>;
  supplementary_notes: string;
  full_markdown: string;
  created_at: string;
}

export interface FocusRecallItem {
  id: string;
  concept: string;
  prompt: string;
  hiddenAnswer: string;
  options: string[];
  explanation: string;
  sourcePages: string;
  attempts?: number;
  mastered?: boolean;
  needsRepeat?: boolean;
}

export interface FocusSession {
  id: number;
  study_session_id: number | null;
  summary_id: number | null;
  subject_id: number | null;
  subject_name?: string;
  subject_name_ar?: string;
  subject_color?: string;
  material_id: number | null;
  material_title?: string;
  task_id: number | null;
  lesson_title: string;
  mind_state: string;
  duration_minutes: number;
  elapsed_seconds: number;
  mode?: 'summary' | 'standalone' | string;
  status: 'ready' | 'active' | 'completed';
  weakPoints: string[];
  missedQuestions: Array<{ prompt: string; userAnswer: string; correctAnswer: string; concept: string }>;
  recallItems: FocusRecallItem[];
  current_item_index: number;
  correct_count: number;
  attempts_count: number;
  started_at?: string | null;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface StudentAiPreferences {
  languageMode: 'auto' | 'ar_only' | 'en_only' | 'en_terms_ar_explain' | 'source_translate_explain';
  chunkGranularity: 'balanced' | 'paragraph' | 'topic';
  detailLevel: 'concise' | 'balanced' | 'detailed';
  examplesPerIdea: boolean;
  questionsAfterPart: boolean;
  gateAdvanceOnUnderstanding: boolean;
}

export interface AiTutorDashboardData {
  today: string;
  weekdayEn: string;
  weekdayAr: string;
  formattedDateEn: string;
  formattedDateAr: string;
  todayTasks: TaskItem[];
  subjects: SubjectItem[];
  recentSessions: AiStudySession[];
  savedSummaries: LessonSummary[];
  savedNotes: MaterialNoteItem[];
  aiPreferences?: StudentAiPreferences;
  aiConfigured: boolean;
  aiVideoAvailable: boolean;
}

export interface TutorAnalytics {
  sessionsCount: number;
  completedLessonsCount: number;
  checksAnswered: number;
  checksCorrect: number;
  checkAccuracyPercent: number;
  summariesCount: number;
  focusSessionsCount: number;
  focusCompletedCount: number;
  weakConcepts: string[];
  recentSessions: Array<{
    id: number;
    lesson_title: string;
    status: string;
    current_part_index: number;
    total_parts: number;
    elapsed_seconds: number;
    subject_name?: string;
    subject_name_ar?: string;
    updated_at: string;
  }>;
}

export type QuizSourceKind = 'ai_curriculum' | 'material' | 'self_study' | 'ai_session' | 'mistakes_practice';

export interface QuizSummaryItem {
  id: number;
  subject_id: number | null;
  subject_name?: string;
  subject_name_ar?: string;
  subject_color?: string;
  material_id?: number | null;
  material_title?: string | null;
  material_original_name?: string | null;
  study_session_id?: number | null;
  title: string;
  topic_name: string;
  lesson_title?: string;
  difficulty: 'easy' | 'medium' | 'hard' | 'mixed' | string;
  language: string;
  question_count: number;
  source: string;
  source_type: QuizSourceKind | string;
  source_reference?: string;
  time_limit_minutes: number;
  quiz_mode: 'practice' | 'assessment' | string;
  question_types_json?: string;
  selected_pages_json?: string;
  grade_label?: string;
  system_label?: string;
  created_at: string;
  latest_percentage: number | null;
  latest_attempt_id: number | null;
  latest_score?: number | null;
  latest_total?: number | null;
  latest_duration_seconds?: number | null;
  attempts_count?: number;
}

export interface QuizQuestionRunnerItem {
  id: number;
  question_type: 'mcq' | 'tf' | 'short';
  prompt: string;
  options_json: string;
  difficulty: string;
  learning_objective: string;
  topic_tag: string;
  source_material_id: number | null;
  source_page: number | null;
  source_section: string;
  source_origin: 'material' | 'ai_session' | 'general_knowledge' | string;
  order_index: number;
}

export interface QuizAttemptRich {
  id: number;
  quiz_id: number;
  quiz_title: string;
  subject_id?: number | null;
  subject_name?: string;
  subject_name_ar?: string;
  material_id?: number | null;
  source_type?: string;
  source_reference?: string;
  lesson_title?: string;
  difficulty?: string;
  score: number;
  total_questions: number;
  percentage: number;
  correct_count?: number;
  incorrect_count?: number;
  unanswered_count?: number;
  completion_duration_seconds?: number;
  attempt_status?: 'in_progress' | 'completed' | string;
  quiz_mode?: 'practice' | 'assessment' | string;
  draftAnswers?: Record<string, string>;
  ai_analysis: string;
  weak_topics_json: string;
  strong_topics_json: string;
  weakTopics?: string[];
  strongTopics?: string[];
  recommendations?: string[];
  completed_at: string;
}

export interface QuizGradedDetail {
  question_id: number;
  question_type: 'mcq' | 'tf' | 'short';
  prompt: string;
  options_json: string;
  user_answer: string;
  correct_answer: string;
  is_correct: number;
  grading_feedback?: string;
  incorrectReason?: string;
  explanation: string;
  difficulty?: string;
  learning_objective?: string;
  topic_tag: string;
  source_material_id?: number | null;
  source_version?: number | null;
  source_page?: number | null;
  source_section?: string;
  source_excerpt?: string;
  source_origin?: 'material' | 'ai_session' | 'general_knowledge' | string;
  materialName?: string | null;
}

export interface QuizPerformanceObjective {
  id: number;
  subject_id: number | null;
  subject_name?: string;
  subject_name_ar?: string;
  lesson_title: string;
  learning_objective: string;
  attempts_count: number;
  correct_count: number;
  accuracy: number;
  last_practiced_at: string;
  revision_status: 'mastered' | 'improving' | 'needs_review' | string;
}

export interface QuizzesOverviewPayload {
  quizzes: QuizSummaryItem[];
  readyFromAi: QuizSummaryItem[];
  attempts: QuizAttemptRich[];
  latestAttempt: QuizAttemptRich | null;
  performance: QuizPerformanceObjective[];
  subjects: SubjectItem[];
  materials: Array<{
    id: number;
    title: string;
    original_name?: string | null;
    subject_id: number | null;
    unit_id?: number | null;
    content_category: string;
    status: string;
    processing_error?: string;
    current_version: number;
    subject_name?: string;
    subject_name_ar?: string;
    page_count: number;
  }>;
  profile?: {
    system_name_en?: string;
    system_name_ar?: string;
    grade_name_en?: string;
    grade_name_ar?: string;
  } | null;
  stats: {
    totalQuizzes: number;
    totalAttempts: number;
    avgAccuracy: number;
    missedQuestionsCount: number;
  };
  aiConfigured: boolean;
}

export interface QuizAnalytics {
  totalAttempts: number;
  averageScore: number;
  byDifficulty: Array<{ difficulty: string; attempts: number; avgPercentage: number }>;
  objectives: QuizPerformanceObjective[];
  recentAttempts: Array<{
    id: number;
    quiz_id: number;
    title: string;
    percentage: number;
    score: number;
    total_questions: number;
    completion_duration_seconds: number;
    difficulty: string;
    source_type: string;
    subject_name?: string;
    subject_name_ar?: string;
    completed_at: string;
  }>;
}

export interface AiWeakTopicBridge {
  subjectId?: number | null;
  materialId?: number | null;
  lessonTitle?: string;
  weakTopics: string[];
  sourcePages?: string;
}

export interface QuestDashboardSummary {
  level: number;
  totalXp: number;
  xpIntoLevel: number;
  xpNeededForNext: number;
  gems: number;
  selectedCharacter: string;
  currentWorldId: number;
  currentStageId: number;
  completedStages: number;
  totalStages: number;
  nextMissionTitle: string | null;
  nextMissionKind: string | null;
}

export interface QuestStageItem {
  stageId: number;
  order: number;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  minMissionsCompleted: number;
  minLevel: number;
  requiresKnowledgeCheck?: boolean;
  requiresSkillAvgLevel?: number;
  rewardXp: number;
  rewardGems: number;
  status: 'locked' | 'available' | 'completed';
  progressPercent: number;
  completedAt: string | null;
  unlockHintAr: string;
  unlockHintEn: string;
}

export interface QuestWorldItem {
  id: number;
  slug: string;
  titleAr: string;
  titleEn: string;
  subtitleAr: string;
  subtitleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  themeColor: string;
  status: 'locked' | 'available' | 'completed';
  completedStages: number;
  totalStages: number;
  unlockRequirementAr: string;
  unlockRequirementEn: string;
  stages: QuestStageItem[];
}

export interface QuestCharacterItem {
  id: string;
  nameAr: string;
  nameEn: string;
  roleAr: string;
  roleEn: string;
  accent: string;
  cloak: string;
}

export interface QuestSkillItem {
  key: string;
  nameEn: string;
  nameAr: string;
  descriptionAr: string;
  descriptionEn: string;
  color: string;
  level: number;
  xp: number;
  xpIntoLevel: number;
  evidenceCount: number;
  lastEvidenceNote: string;
}

export interface QuestChallengeQuestionClient {
  id: string;
  question_type: 'mcq' | 'tf';
  prompt: string;
  options: string[];
  correct_answer: string;
  explanation: string;
  concept: string;
  source_label: string;
  source_page: number | null;
  source_material_id: number | null;
}

export interface QuestBoardMissionItem {
  id: number;
  mission_key: string;
  category: 'daily' | 'weekly' | 'special' | string;
  mission_kind: 'task' | 'knowledge_challenge' | string;
  title: string;
  description: string;
  objective: string;
  why_suggested: string;
  source_type: 'study_plan' | 'materials' | 'ai_assistant' | 'quizzes' | string;
  source_id: number | null;
  source_page: number | null;
  source_label: string;
  subject_id: number | null;
  subject_name?: string;
  subject_name_ar?: string;
  difficulty: 'easy' | 'medium' | 'hard' | string;
  estimated_minutes: number;
  xp_reward: number;
  gems_reward: number;
  skill_key: string;
  status: 'available' | 'completed' | string;
  score?: number | null;
  total_questions?: number | null;
  completed_at?: string | null;
  questions: QuestChallengeQuestionClient[];
}

export interface QuestShopItem {
  key: string;
  category: 'outfit' | 'accessory' | 'effect' | 'decoration' | string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  descriptionEn: string;
  costGems: number;
  previewColor: string;
  owned: boolean;
  equipped: boolean;
}

export interface QuestBadgeItem {
  code: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  criteriaAr: string;
  criteriaEn: string;
  pointsReward: number;
  earned: boolean;
  unlockedAt: string | null;
}

export interface QuestActivityItem {
  id: number;
  event_type: string;
  title_ar: string;
  title_en: string;
  xp_delta: number;
  gems_delta: number;
  source_reference: string;
  created_at: string;
}

export interface QuestOverviewPayload {
  profile: {
    selectedCharacter: string;
    totalXp: number;
    level: number;
    xpIntoLevel: number;
    xpNeededForNext: number;
    gems: number;
    equippedOutfit: string;
    equippedAccessory: string;
    equippedEffect: string;
    equippedDecoration: string;
    currentWorldId: number;
    currentStageId: number;
  };
  worlds: QuestWorldItem[];
  characters: QuestCharacterItem[];
  skills: QuestSkillItem[];
  missions: QuestBoardMissionItem[];
  nextMission: QuestBoardMissionItem | null;
  nextRewardPreview: {
    gemsReward: number;
    xpReward: number;
    stageTitleAr: string;
    stageTitleEn: string;
    progressPercent: number;
  };
  shopItems: QuestShopItem[];
  badges: QuestBadgeItem[];
  activityLog: QuestActivityItem[];
  legacyQuests: SmartQuest[];
  eligibleSources: {
    materials: Array<{
      id: number;
      title: string;
      subject_id: number | null;
      subject_name_ar?: string | null;
      subject_name?: string | null;
    }>;
    summaries: Array<{
      id: number;
      lesson_title: string;
      subject_id: number | null;
      subject_name_ar?: string | null;
    }>;
    hasQuizMistakes: boolean;
  };
  summary: {
    worldsUnlocked: number;
    totalWorlds: number;
    completedStages: number;
    totalStages: number;
    completedMissions: number;
    earnedBadges: number;
    totalBadges: number;
  };
  aiConfigured: boolean;
}

export interface QuestReportAnalytics {
  level: number;
  totalXp: number;
  gems: number;
  completedMissions: number;
  completedStages: number;
  totalStages: number;
  skills: Array<{
    key: string;
    nameEn: string;
    nameAr: string;
    level: number;
    xp: number;
    evidenceCount: number;
    lastEvidenceNote: string;
  }>;
}

export type MindMoodKey = 'happy' | 'excited' | 'calm' | 'okay' | 'stressed' | 'tired' | 'unsure';

export type MindFeatureView =
  | 'home'
  | 'mood'
  | 'breathe'
  | 'brain_break'
  | 'journal'
  | 'motivation'
  | 'calm'
  | 'garden'
  | 'letters'
  | 'destress';

export interface MindMoodDefItem {
  key: MindMoodKey;
  emoji: string;
  labelAr: string;
  labelEn: string;
  toneAr: string;
  toneEn: string;
  suggestedFeature: 'breathe' | 'brain_break' | 'journal' | 'motivation' | 'calm';
  suggestionTitleAr: string;
  suggestionTitleEn: string;
  suggestionDescAr: string;
  suggestionDescEn: string;
  ctaAr: string;
  ctaEn: string;
}

export interface MindMoodEntryItem {
  id: number;
  user_id: number;
  mood_key: MindMoodKey;
  note: string;
  created_at: string;
}

export interface MindJournalEntryItem {
  id: number;
  user_id: number;
  title: string;
  prompt_used: string;
  content: string;
  entry_date: string;
  created_at: string;
  updated_at: string;
}

export interface MindJournalPromptItem {
  key: string;
  textAr: string;
  textEn: string;
}

export interface MindMotivationMessageItem {
  key: string;
  category: string;
  categoryAr: string;
  moodFit: string[];
  textAr: string;
  textEn: string;
  subAr?: string;
  subEn?: string;
}

export interface MindActivityCompletionItem {
  id: number;
  feature_type: 'breathe' | 'brain_break' | 'journal' | 'motivation' | 'calm' | 'mood' | string;
  activity_key: string;
  title_ar: string;
  title_en: string;
  duration_seconds: number;
  created_at: string;
}

export interface MindDailySuggestionItem {
  key: string;
  feature: 'breathe' | 'brain_break' | 'journal' | 'motivation' | 'calm';
  moodFit: string[];
  textAr: string;
  textEn: string;
  subAr: string;
  subEn: string;
  ctaAr: string;
  ctaEn: string;
}

export interface MindBrainBreakCatalogItem {
  key: 'memory_match' | 'pattern_next' | 'odd_one_out' | 'word_scramble' | 'logic_riddle' | string;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
  durationLabelAr: string;
  durationLabelEn: string;
}

export interface MindAmbientSoundItem {
  key: 'rain' | 'ocean' | 'forest' | 'wind' | 'night_cosmos' | 'lofi_chimes' | string;
  nameAr: string;
  nameEn: string;
  descAr: string;
  descEn: string;
}

export interface MindSpacePreferencesItem {
  user_id: number;
  allow_ai_journal_personalization: number;
  preferred_ambient_sound: string;
  preferred_volume: number;
  weekly_target: number;
}

export interface MindSpaceOverviewPayload {
  profileBar: {
    fullName: string;
    selectedCharacter: string;
    level: number;
    xpIntoLevel: number;
    xpNeededForNext: number;
    gems: number;
  };
  welcome: MindMotivationMessageItem;
  dailySuggestion: MindDailySuggestionItem;
  featuredMotivation: MindMotivationMessageItem;
  moodsCatalog: MindMoodDefItem[];
  mood: {
    latest: MindMoodEntryItem | null;
    suggestion: MindMoodDefItem | null;
    history: MindMoodEntryItem[];
  };
  recentActivities: MindActivityCompletionItem[];
  weeklyGoal: {
    completedThisWeek: number;
    target: number;
  };
  journalCount: number;
  journalPrompts: MindJournalPromptItem[];
  brainBreakCatalog: MindBrainBreakCatalogItem[];
  ambientSounds: MindAmbientSoundItem[];
  preferences: MindSpacePreferencesItem;
  aiConfigured: boolean;
}

export type ReportPeriodType = 'today' | 'week' | 'month' | '3m' | '6m' | 'year' | 'all' | 'custom';
export type TrendPeriodType = 'month' | '3m' | '6m' | 'all';

export interface ImprovementEvidenceItem {
  type: 'quiz_error' | 'quiz_attempt' | 'ai_session' | 'focus_session' | 'weakness';
  id: number;
  label: string;
  detail: string;
  at: string;
  scorePct?: number;
  page?: number | null;
}

export interface ImprovementAreaItem {
  id: number;
  user_id: number;
  subject_id: number | null;
  subject_name?: string | null;
  subject_name_ar?: string | null;
  subject_color?: string | null;
  material_id: number | null;
  material_title?: string | null;
  material_original_name?: string | null;
  unit_id: number | null;
  lesson_title: string;
  concept_key: string;
  concept_label: string;
  reason_ar: string;
  reason_en: string;
  status:
    | 'needs_review'
    | 'needs_practice'
    | 'repeated_mistakes'
    | 'in_progress'
    | 'improving'
    | 'improved'
    | 'awaiting_evidence'
    | string;
  first_detected_at: string;
  last_activity_at: string;
  last_reviewed_at: string | null;
  revision_attempts: number;
  initial_score: number | null;
  latest_score: number | null;
  evidence: ImprovementEvidenceItem[];
  recommended_action_ar: string;
  recommended_action_en: string;
}

export interface ImprovementEventItem {
  id: number;
  event_type: string;
  score_before: number | null;
  score_after: number | null;
  note_ar: string;
  note_en: string;
  source_type: string;
  created_at: string;
}

export interface WeekendPlanDraftItem {
  tempId: string;
  dayKey: 'friday' | 'saturday' | 'alternative';
  scheduledDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  subjectId: number | null;
  subjectName: string;
  subjectNameAr: string;
  materialId: number | null;
  title: string;
  description: string;
  taskType: 'review' | 'practice' | 'quiz' | 'study' | 'break';
  reasonAr: string;
  reasonEn: string;
  improvementId?: number | null;
}

export interface WeekendPlanPayload {
  fridayDate: string;
  saturdayDate: string;
  hasFixedConflictsFri: boolean;
  hasFixedConflictsSat: boolean;
  commitmentsFri: Array<{ title: string; start_time: string; end_time: string }>;
  commitmentsSat: Array<{ title: string; start_time: string; end_time: string }>;
  existingPlanStatus: string | null;
  acceptedAt: string | null;
  items: WeekendPlanDraftItem[];
}

export interface ReportsOverviewPayload {
  periodBounds: {
    period: ReportPeriodType;
    startDate: string | null;
    endDate: string;
    labelAr: string;
    labelEn: string;
  };
  kpis: {
    overallProgress: number;
    subjectsCount: number;
    completedTasks: number;
    plannedTasks: number;
    taskCompletionRate: number;
    studyMinutes: number;
    quizAverage: number;
    quizzesCompletedCount: number;
    hasComparison: boolean;
    deltas: {
      tasksDelta: number | null;
      studyTimeDeltaPercent: number | null;
      quizDelta: number | null;
    };
  };
  aiKeyInsight: {
    textAr: string;
    textEn: string;
    target: { nav: string; subjectId?: number | null; improvementId?: number | null };
    hasRealData: boolean;
  };
  subjectPerformance: Array<{
    subjectId: number;
    name: string;
    nameAr: string;
    color: string;
    progressPercent: number;
    scorePercent: number;
    tasksTotal: number;
    tasksCompleted: number;
    quizzesCount: number;
    quizAverage: number | null;
    completedLessonsCount: number;
    focusRevisionsCount: number;
  }>;
  progressSeries: Array<{
    date: string;
    value: number;
    quizAvg: number | null;
    tasksDone: number;
    tasksTotal: number;
  }>;
  studyConsistency: {
    activeDays: number;
    totalDaysInPeriod: number;
    plannedCount: number;
    completedCount: number;
    unfinishedCount: number;
    postponedOrMissedCount: number;
    revisionSessionsCount: number;
    passiveFileOpensCount: number;
    byWeekday: Array<{
      key: number;
      ar: string;
      en: string;
      minutes: number;
      completedTasks: number;
      plannedTasks: number;
      revisions: number;
    }>;
  };
  quizAnalytics: {
    totalAttempts: number;
    averageScore: number;
    correctAnswersCount: number;
    incorrectAnswersCount: number;
    unansweredAnswersCount: number;
    repeatedMistakesCount: number;
    improvedTopicsCount: number;
    byQuestionType: Array<{ type: string; total: number; correct: number; accuracy: number }>;
    byDifficulty: Array<{ difficulty: string; total: number; correct: number; accuracy: number }>;
    recentAttempts: Array<{
      id: number;
      quiz_id: number;
      quiz_title: string;
      subject_id: number | null;
      subject_name?: string;
      subject_name_ar?: string;
      percentage: number;
      score: number;
      total_questions: number;
      difficulty?: string;
      quiz_mode?: string;
      completed_at: string;
    }>;
  };
  improvementAreas: ImprovementAreaItem[];
  weekendPlan: WeekendPlanPayload;
  achievements: {
    unlocked: AchievementItem[];
    questProfile: {
      selected_character: string;
      total_xp: number;
      level: number;
      gems: number;
      current_world_id: number;
      current_stage_id: number;
    } | null;
    skills: Array<{
      skill_key: string;
      level: number;
      xp: number;
      evidence_count: number;
      last_evidence_note: string;
    }>;
    completedStagesCount: number;
    totalStagesCount: number;
  };
}

export interface DailySessionRecord {
  uid: string;
  recordType: 'task' | 'ai_session' | 'focus_session' | 'quiz_attempt' | 'study_session';
  sourceId: number;
  subjectId: number | null;
  subjectName: string;
  subjectNameAr: string;
  subjectColor: string;
  title: string;
  materialId: number | null;
  materialTitle: string | null;
  sessionType: 'learning' | 'revision' | 'practice' | 'assessment';
  completionStatus: 'completed' | 'in_progress' | 'not_started' | 'unfinished';
  activityLabel: 'studied' | 'revised' | 'practiced' | 'assessed' | 'completed' | 'not_started' | 'needs_review';
  startTime: string;
  endTime: string;
  durationMinutes: number;
  scorePct: number | null;
  details: string;
}

export interface DailyReportPayload {
  date: string;
  isToday: boolean;
  availableDates: string[];
  summary: {
    totalStudyMinutes: number;
    completedTasksCount: number;
    plannedTasksCount: number;
    unfinishedTasksCount: number;
    aiSessionsCount: number;
    aiCompletedCount: number;
    focusSessionsCount: number;
    focusCompletedCount: number;
    quizzesCompletedCount: number;
    quizAverageToday: number | null;
    summariesCreatedCount: number;
    passiveFileOpensCount: number;
    pointsEarnedToday: number;
  };
  sessions: DailySessionRecord[];
  subjectDaily: Array<{
    subjectId: number;
    name: string;
    nameAr: string;
    color: string;
    sessionsCount: number;
    totalMinutes: number;
    studiedCount: number;
    revisedCount: number;
    practicedCount: number;
    assessedCount: number;
    unfinishedCount: number;
    statusBadge: string;
  }>;
  passiveMaterialOpens: Array<{
    id: number;
    materialId: number | null;
    title: string;
    actionType: string;
    createdAt: string;
  }>;
}

export interface SubjectAnalysisPayload {
  subject: {
    id: number;
    name: string;
    nameAr: string;
    color: string;
    progressPercent: number;
  };
  stats: {
    studyMinutesTotal: number;
    tasksCompleted: number;
    tasksTotal: number;
    aiCompletedCount: number;
    aiTotalCount: number;
    revisionsCount: number;
    summariesCount: number;
    quizzesCount: number;
    avgQuizScore: number | null;
    aiQuickCheckAccuracy: number | null;
    materialsCount: number;
  };
  diagnosis: {
    situation:
      | 'not_studied'
      | 'studied_not_revised'
      | 'repeated_errors_after_revision'
      | 'struggles_to_apply'
      | 'improved_after_revision'
      | 'insufficient_evidence';
    titleAr: string;
    titleEn: string;
    bodyAr: string;
    bodyEn: string;
    adviceAr: string;
    adviceEn: string;
    evidenceCited: string[];
  };
  lessonBreakdown: Array<{
    lessonTitle: string;
    materialId: number | null;
    studied: boolean;
    completedStudy: boolean;
    revised: boolean;
    revisionCount: number;
    practiced: boolean;
    quizScores: number[];
    latestQuizScore: number | null;
    improvedAfterRevision: boolean;
    status: string;
  }>;
  improvementAreas: ImprovementAreaItem[];
  materials: Array<{
    id: number;
    title: string;
    original_name?: string | null;
    type: string;
    completed_reading: number;
  }>;
  summaries: Array<{
    id: number;
    lesson_title: string;
    material_id: number | null;
    source_pages: string;
    created_at: string;
  }>;
  timeline: Array<{
    uid: string;
    type: string;
    id: number;
    title: string;
    meta: string;
    at: string;
    status: string;
    scorePct?: number | null;
    materialId?: number | null;
  }>;
}

export interface ProgressTimelineItem {
  uid: string;
  type: 'task' | 'revision' | 'quiz' | 'ai_session' | 'focus' | 'improvement' | 'quest';
  id: number;
  subjectId: number | null;
  subjectName: string;
  subjectNameAr: string;
  subjectColor: string;
  title: string;
  detail: string;
  status: string;
  at: string;
  materialId: number | null;
  quizAttemptId?: number | null;
}

export interface QuizAttemptReviewDetail {
  attempt: {
    id: number;
    quiz_id: number;
    quiz_title: string;
    subject_id: number | null;
    subject_name?: string;
    subject_name_ar?: string;
    score: number;
    total_questions: number;
    percentage: number;
    completion_duration_seconds?: number;
    ai_analysis: string;
    weakTopics: string[];
    strongTopics: string[];
    recommendations: string[];
    completed_at: string;
  };
  questions: Array<{
    question_id: number;
    prompt: string;
    question_type: string;
    options: string[];
    user_answer: string;
    correct_answer: string;
    is_correct: number;
    explanation: string;
    incorrectReason: string;
    difficulty: string;
    topic_tag: string;
    learning_objective: string;
    source_material_id: number | null;
    source_page: number | null;
    source_section: string;
    materialName: string | null;
  }>;
}

// =========================================================================
// STUDY HUB COMMUNITY & COLLABORATIVE LEARNING TYPES
// =========================================================================

export type StudyHubTab =
  | 'dashboard'
  | 'community'
  | 'featured'
  | 'rooms'
  | 'squads'
  | 'challenges'
  | 'library'
  | 'projects'
  | 'events';

export interface HubProfile {
  userId: number;
  displayName: string;
  avatarId: string;
  bio: string;
  subjects: string[];
  interests: string[];
  collaborationStyle: string;
  availabilityHint: string;
  featuredOptIn: boolean;
  showAchievements: boolean;
  showSquads: boolean;
  showActivity: boolean;
}

export interface HubChannelDef {
  slug: string;
  nameAr: string;
  nameEn: string;
  icon: string;
}

export interface HubFeaturedStudent {
  userId: number;
  displayName: string;
  avatarId: string;
  bio: string;
  subjects: string[];
  interests: string[];
  category:
    | 'star_contributors'
    | 'helpful_learners'
    | 'team_players'
    | 'challenge_achievers'
    | 'rising_stars';
  categoryLabelAr: string;
  categoryLabelEn: string;
  reasonAr: string;
  reasonEn: string;
  badges: Array<{ code: string; labelAr: string; labelEn: string }>;
  verifiedStats: {
    postsCount: number;
    helpfulVotes: number;
    helpfulAnswers: number;
    resourcesShared: number;
    roomsCompletedGoals: number;
    challengesPassed: number;
    projectTasksDone: number;
    totalScore: number;
  };
}

export interface HubCommentItem {
  id: number;
  post_id: number;
  user_id: number;
  display_name: string;
  avatar_id: string;
  content: string;
  is_helpful_answer: number;
  created_at: string;
}

export interface HubPostItem {
  id: number;
  user_id: number;
  display_name: string;
  avatar_id: string;
  channel_slug: string;
  post_type: string;
  subject_name: string;
  topic_name: string;
  title: string;
  content: string;
  attachment_title: string;
  attachment_url: string;
  helpful_count: number;
  comments_count: number;
  i_reacted: number;
  i_saved: number;
  created_at: string;
  comments?: HubCommentItem[];
}

export interface HubRoomItem {
  id: number;
  creator_user_id: number;
  creator_name: string;
  creator_avatar: string;
  room_type: 'silent' | 'discussion';
  name: string;
  description: string;
  subject_name: string;
  topic_name: string;
  access_type: 'public' | 'restricted';
  participant_limit: number;
  duration_minutes: number;
  status: string;
  timer_running: number;
  participant_count: number;
  my_status: string | null;
  my_role?: string | null;
  created_at: string;
}

export interface HubSquadItem {
  id: number;
  creator_user_id: number;
  name: string;
  avatar_key: string;
  description: string;
  subjects: string[];
  sharedSubjects?: string[];
  matchScore?: number;
  goals_text: string;
  collaboration_style: string;
  access_type: 'open' | 'approval';
  participant_limit: number;
  availability_hint: string;
  member_count: number;
  my_status: string | null;
  my_role?: string | null;
  members: Array<{ user_id: number; display_name: string; avatar_id: string; role?: string }>;
}

export interface HubChallengeItem {
  id: number;
  challenge_type: 'daily' | 'subject' | 'team' | 'weekly' | 'battle';
  title_ar: string;
  title_en: string;
  description_ar: string;
  description_en: string;
  subject_name: string;
  topic_name: string;
  objective_ar?: string;
  objective_en?: string;
  difficulty: string;
  time_limit_minutes: number;
  xp_reward: number;
  ends_at: string;
  question_count?: number;
  questions?: Array<{ id: string; prompt: string; options: string[] }>;
  myAttemptCount?: number;
  myBestPercentage?: number;
  passed?: boolean;
}

export interface HubResourceItem {
  id: number;
  user_id: number;
  author_name: string;
  author_avatar?: string;
  title: string;
  description: string;
  subject_name: string;
  topic_name: string;
  resource_type: string;
  content_text: string;
  external_url: string;
  helpful_count: number;
  saves_count: number;
  i_saved?: number;
  i_voted?: number;
  created_at: string;
}

export interface HubProjectItem {
  id: number;
  owner_user_id: number;
  owner_name?: string;
  title: string;
  description: string;
  subject_name: string;
  objective: string;
  deadline: string;
  status: string;
  totalTasks?: number;
  completedTasks?: number;
  remainingTasks?: number;
  overdueTasks?: number;
  total_tasks?: number;
  done_tasks?: number;
  progressPercent?: number;
  progress_percent?: number;
  members: Array<{ user_id: number; display_name: string; avatar_id: string; role?: string }>;
  tasks?: Array<{
    id: number;
    project_id: number;
    assigned_user_id: number | null;
    assignee_name?: string;
    title: string;
    notes: string;
    deadline: string;
    status: 'todo' | 'in_progress' | 'done';
  }>;
  activity?: Array<{ id: number; user_id: number; display_name: string; action_text: string; created_at: string }>;
}

export interface HubEventItem {
  id: number;
  host_user_id: number;
  host_name: string;
  title: string;
  description: string;
  subject_name: string;
  topic_name: string;
  event_type: string;
  starts_at: string;
  duration_minutes: number;
  participant_limit: number;
  access_type: string;
  status: 'upcoming' | 'completed';
  summary_text: string;
  attendee_count: number;
  is_registered: number;
}

export interface StudyHubOverviewPayload {
  profile: HubProfile;
  progress: {
    totalPoints: number;
    level: number;
    xpIntoLevel: number;
    xpForNext: number;
    achievements: Array<{
      code: string;
      title_en: string;
      title_ar: string;
      description_en: string;
      description_ar: string;
      points_reward: number;
      unlocked_at: string;
    }>;
  };
  channels: HubChannelDef[];
  followedChannels: string[];
  featuredStudents: HubFeaturedStudent[];
  spotlight: HubFeaturedStudent | null;
  rooms: {
    activeCount: number;
    silentTop: HubRoomItem | null;
    discussionTop: HubRoomItem | null;
    allPreview: HubRoomItem[];
  };
  mySquads: HubSquadItem[];
  challenges: HubChallengeItem[];
  recentPosts: HubPostItem[];
  upcomingEvents: HubEventItem[];
  myProjects: HubProjectItem[];
  resources: HubResourceItem[];
  unreadNotifications: number;
  recommendations: Array<{
    key: string;
    kind: 'room' | 'squad' | 'post' | 'resource' | 'challenge' | 'event';
    targetId: number;
    titleAr: string;
    titleEn: string;
    reasonAr: string;
    reasonEn: string;
  }>;
}

export interface FlashcardDeckItem {
  id: number;
  user_id: number;
  subject_id: number | null;
  material_id: number | null;
  topic_name: string;
  front: string;
  back: string;
  hint: string;
  source_type: string;
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  next_review_at: string | null;
  last_reviewed_at: string | null;
  total_reviews: number;
  correct_reviews: number;
  created_at: string;
  subject_name?: string | null;
  subject_name_ar?: string | null;
  subject_color?: string | null;
  material_title?: string | null;
  is_due: boolean;
}

export interface FlashcardStats {
  total: number;
  dueNow: number;
  masteredCount: number;
  accuracyPct: number;
}

export interface StudentExamItem {
  id: number;
  subjectId: number | null;
  subjectName: string | null;
  subjectNameAr: string | null;
  subjectColor: string;
  title: string;
  examDate: string;
  targetScore: number;
  notes: string;
  daysLeft: number;
  readinessScore: number;
  weakTopicsCount: number;
  quizAverage: number | null;
}

export interface FeedbackBoardItem {
  id: number;
  category: string;
  feedbackType: 'bug' | 'opinion' | 'wishlist';
  title: string;
  rating: number | null;
  message: string;
  status: 'pending' | 'reviewing' | 'planned' | 'implemented' | 'resolved' | string;
  adminReply: string;
  repliedAt: string | null;
  createdAt: string;
  authorFirstName: string;
  isMine: boolean;
  upvotesCount: number;
  hasUpvoted: boolean;
}

export interface GlobalSearchPayload {
  query: string;
  subjects: Array<{ id: number; name: string; name_ar: string; color: string; progress_percent: number }>;
  materials: Array<{
    id: number;
    title: string;
    type: string;
    subject_id: number | null;
    subject_name?: string | null;
    subject_name_ar?: string | null;
  }>;
  tasks: Array<{
    id: number;
    title: string;
    scheduled_date: string;
    status: string;
    priority: string;
    subject_name?: string | null;
    subject_name_ar?: string | null;
  }>;
  quizzes: Array<{
    id: number;
    title: string;
    topic_name: string;
    question_count: number;
    difficulty: string;
    subject_name?: string | null;
    subject_name_ar?: string | null;
  }>;
  flashcards: Array<{
    id: number;
    front: string;
    back: string;
    topic_name: string;
    subject_id: number | null;
  }>;
  notes: Array<{
    id: number;
    title: string;
    preview: string;
    subject_id: number | null;
  }>;
}

export interface MistakeNotebookItem {
  id: number;
  quiz_id: number | null;
  attempt_id: number | null;
  question_id: number;
  subject_id: number | null;
  topic_tag: string;
  prompt: string;
  user_answer: string;
  correct_answer: string;
  explanation: string;
  status: 'needs_review' | 'mastered';
  review_count: number;
  converted_flashcard_id: number | null;
  created_at: string;
  mastered_at: string | null;
  subject_name?: string | null;
  subject_name_ar?: string | null;
  subject_color?: string | null;
  quiz_title?: string | null;
}

export interface FeynmanSessionItem {
  id: number;
  subject_id: number | null;
  material_id: number | null;
  topic_title: string;
  student_explanation: string;
  clarity_score: number;
  covered_points_json: string;
  missing_points_json: string;
  coach_feedback: string;
  created_at: string;
  subject_name?: string | null;
  subject_name_ar?: string | null;
  material_title?: string | null;
}

export interface GardenItem {
  itemKey: string;
  speciesNameEn: string;
  speciesNameAr: string;
  unlockHintEn: string;
  unlockHintAr: string;
  unlocked: boolean;
  id: number | null;
  stage: number;
  wateredCount: number;
  lastWateredAt: string | null;
  unlockedAt: string | null;
}

export interface GardenPayload {
  items: GardenItem[];
  streakShields: number;
  currentStreak: number;
  longestStreak: number;
  totalPoints: number;
  unlockedCount: number;
  totalSpecies: number;
}

export interface FutureLetterItem {
  id: number;
  title: string;
  body: string;
  isSealed: boolean;
  moodTrigger: 'date' | 'stressed' | 'exam' | string;
  unlockDate: string | null;
  isOpened: boolean;
  openedAt: string | null;
  createdAt: string;
}

export interface MicroStepSuggestion {
  title: string;
  durationMinutes: number;
  calmNote: string;
}

export interface MindMapBranch {
  id: string;
  title: string;
  color: string;
  children: string[];
}

export interface MindMapTree {
  center: string;
  sourceBasis?: string;
  branches: MindMapBranch[];
}

export interface MindMapItem {
  id: number;
  subjectId: number | null;
  subjectName: string | null;
  subjectNameAr: string | null;
  subjectColor: string;
  materialId: number | null;
  materialTitle: string | null;
  title: string;
  nodes: MindMapTree;
  createdAt: string;
  updatedAt: string;
}
