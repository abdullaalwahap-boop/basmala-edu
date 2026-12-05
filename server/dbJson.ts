// ---------------------------------------------------------------------------
// Batched reads.
//
// On Vercel the database is Turso, reached over HTTPS. The server executes a query
// in microseconds, but the client pays a network round trip for preparing a
// statement and another for running it. An endpoint that runs fifteen small
// SELECTs therefore takes seconds even though the database is idle.
//
// selectJson() runs many independent result sets in ONE statement and one round
// trip: each dataset is wrapped in `json_group_array(json_object(...))`.
//
// Notes for callers:
//   - use plain positional `?` placeholders inside each dataset's SQL, in order;
//   - keep result column names unique inside one dataset (avoid `SELECT *` on a join);
//   - pass `columns` (or `table` + `extraColumns`) when you know them: it saves the
//     metadata prepare. Without it the columns are read from the statement itself,
//     which is correct but costs one round trip.
// ---------------------------------------------------------------------------
import { db } from './db.ts';

export interface JsonDataset {
  key: string;
  sql: string;
  params?: unknown[];
  /** Result column names, when known up front. */
  columns?: string[];
  /** Base table whose columns are the leading result columns (SELECT table.* ...). */
  table?: string;
  /** Extra aliased columns appended after the table's own columns. */
  extraColumns?: string[];
}

type Row = Record<string, unknown>;

// Generated from server/db.ts (PRAGMA table_info). Used only to skip a metadata
// prepare; add a column here when a table gains one that the JSON must carry.
const TABLE_COLUMNS: Record<string, string[]> = {
  users: ['id', 'email', 'password_hash', 'full_name', 'role', 'reset_token', 'reset_expires', 'created_at', 'email_verified', 'verification_code', 'verification_expires', 'is_active', 'last_login_at'],
  student_profiles: ['id', 'user_id', 'educational_system_id', 'grade_id', 'preferred_language', 'study_style', 'onboarding_completed', 'daily_available_minutes', 'available_windows_json', 'unavailable_windows_json', 'personal_activities_json', 'upcoming_exams_json', 'mind_state', 'mind_state_updated_at', 'study_plan_created', 'ai_preferences_json', 'allowed_study_days_json', 'streak_shields', 'specialty', 'day_mode', 'thanawiya_stream', 'target_score_goal', 'target_score_total', 'target_college', 'ats_school_type_id', 'ats_specialization_id', 'ats_custom_school'],
  subjects: ['id', 'user_id', 'name', 'name_ar', 'color', 'target_hours_weekly', 'progress_percent', 'created_at', 'description', 'icon', 'is_archived', 'updated_at'],
  tasks: ['id', 'user_id', 'study_plan_id', 'subject_id', 'weekly_goal_id', 'quest_mission_id', 'material_id', 'quiz_id', 'title', 'description', 'scheduled_date', 'start_time', 'end_time', 'duration_minutes', 'task_type', 'status', 'priority', 'source', 'completed_at', 'created_at', 'category', 'is_fixed', 'deadline', 'completion_percent', 'project_id', 'inbox_item_id', 'unit_id'],
  weekly_goals: ['id', 'user_id', 'subject_id', 'title', 'description', 'target_count', 'completed_count', 'status', 'week_start', 'week_end', 'created_at'],
  quiz_attempts: ['id', 'quiz_id', 'user_id', 'score', 'total_questions', 'percentage', 'ai_analysis', 'weak_topics_json', 'strong_topics_json', 'completed_at', 'started_at', 'submitted_at', 'correct_count', 'incorrect_count', 'unanswered_count', 'completion_duration_seconds', 'attempt_status', 'quiz_mode', 'draft_answers_json', 'recommendations_json'],
  ai_recommendations: ['id', 'user_id', 'subject_id', 'topic_name', 'reason_en', 'reason_ar', 'action_title_en', 'action_title_ar', 'duration_minutes', 'weakness_id', 'status', 'created_task_id', 'created_at'],
  smart_quests: ['id', 'user_id', 'weekly_goal_id', 'subject_id', 'title', 'description', 'xp_reward', 'status', 'created_at', 'material_id', 'unit_id', 'source_material_ids_json', 'is_suggested'],
  quest_missions: ['id', 'quest_id', 'user_id', 'step_order', 'mission_type', 'title', 'description', 'linked_quiz_id', 'xp_reward', 'status', 'completed_at'],
  achievements: ['id', 'user_id', 'code', 'title_en', 'title_ar', 'description_en', 'description_ar', 'points_reward', 'unlocked_at'],
  notifications: ['id', 'user_id', 'type', 'title_en', 'title_ar', 'message_en', 'message_ar', 'link_page', 'is_read', 'created_at'],
  weaknesses: ['id', 'user_id', 'subject_id', 'topic_name', 'evidence_count', 'average_score', 'status', 'recommended_action', 'last_detected_at'],
  materials: ['id', 'user_id', 'subject_id', 'topic_id', 'title', 'type', 'mime_type', 'file_path', 'file_size', 'original_name', 'url', 'summary', 'raw_text', 'ai_processed', 'created_at', 'description', 'unit_id', 'chapter_id', 'lesson_id', 'folder_id', 'content_category', 'status', 'processing_error', 'file_hash', 'current_version', 'is_deleted', 'deleted_at', 'last_accessed_at', 'last_position_seconds', 'completed_reading', 'updated_at'],
  study_sessions: ['id', 'user_id', 'task_id', 'subject_id', 'started_at', 'ended_at', 'duration_minutes', 'mind_state'],
  flashcards: ['id', 'user_id', 'subject_id', 'material_id', 'topic_name', 'front', 'back', 'hint', 'source_type', 'ease_factor', 'interval_days', 'repetitions', 'next_review_at', 'last_reviewed_at', 'total_reviews', 'correct_reviews', 'created_at'],
  points: ['id', 'user_id', 'amount', 'source_type', 'source_id', 'reason_en', 'reason_ar', 'created_at'],
  streaks: ['id', 'user_id', 'current_streak', 'longest_streak', 'last_study_date'],
  progress: ['id', 'user_id', 'subject_id', 'completed_tasks', 'total_tasks', 'quizzes_taken', 'avg_quiz_score', 'mastery_percent', 'updated_at'],
  quest_profiles: ['user_id', 'selected_character', 'total_xp', 'level', 'gems', 'equipped_outfit', 'equipped_accessory', 'equipped_effect', 'equipped_decoration', 'current_world_id', 'current_stage_id', 'updated_at'],
  quest_stage_progress: ['id', 'user_id', 'world_id', 'stage_id', 'status', 'progress_percent', 'completed_at'],
  quest_board_missions: ['id', 'user_id', 'mission_key', 'category', 'mission_kind', 'title', 'description', 'objective', 'why_suggested', 'source_type', 'source_id', 'source_page', 'source_label', 'subject_id', 'difficulty', 'estimated_minutes', 'xp_reward', 'gems_reward', 'skill_key', 'target_stage_id', 'challenge_questions_json', 'status', 'score', 'total_questions', 'completed_at', 'created_at'],
  student_preferences: ['id', 'user_id', 'notify_tasks', 'notify_quizzes', 'notify_missed', 'notify_goals', 'notify_ai', 'updated_at', 'notify_plan_reminders', 'notify_deadlines'],
};

function quoteIdent(name: string): string {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function resolveColumns(dataset: JsonDataset): string[] {
  if (dataset.columns && dataset.columns.length > 0) {
    return [...dataset.columns, ...(dataset.extraColumns || [])];
  }
  if (dataset.table && TABLE_COLUMNS[dataset.table]) {
    return [...TABLE_COLUMNS[dataset.table], ...(dataset.extraColumns || [])];
  }
  // Unknown shape: ask the statement for its own column names (costs a prepare).
  const stmt = db.prepare(dataset.sql);
  return [...stmt.columns().map((c) => c.name), ...(dataset.extraColumns || [])];
}

export function selectJson(datasets: JsonDataset[]): Record<string, Row[]> {
  if (datasets.length === 0) return {};
  const parts: string[] = [];
  const params: unknown[] = [];

  datasets.forEach((dataset, index) => {
    const columns = resolveColumns(dataset);
    const fields = columns.map((name) => `'${String(name).replace(/'/g, "''")}', j.${quoteIdent(name)}`).join(', ');
    parts.push(`(SELECT json_group_array(json_object(${fields})) FROM (${dataset.sql}) j) AS ${quoteIdent(`d${index}`)}`);
    if (dataset.params) params.push(...dataset.params);
  });

  const row = db.prepare(`SELECT ${parts.join(', ')}`).get(...params) as Record<string, string | null> | undefined;
  const out: Record<string, Row[]> = {};
  datasets.forEach((dataset, index) => {
    const raw = row?.[`d${index}`];
    try {
      out[dataset.key] = raw ? (JSON.parse(raw) as Row[]) : [];
    } catch {
      out[dataset.key] = [];
    }
  });
  return out;
}

/** Convenience for datasets that return at most one row. */
export function first<T>(rows: T[] | undefined): T | undefined {
  return rows && rows.length > 0 ? rows[0] : undefined;
}
