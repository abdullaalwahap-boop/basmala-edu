import crypto from 'crypto';
import Database, { USING_TURSO } from './sqlite.ts';
import { ATS_SCHOOL_TYPES } from './data/atsSchoolTypes.ts';
import fs from 'fs';
import os from 'os';
import path from 'path';

function resolveDatabasePath(): string {
  const rawOverride = (process.env.DATABASE_PATH || process.env.DATABASE_URL || '').trim();
  if (rawOverride) {
    if (rawOverride.startsWith('file:')) {
      const cleaned = rawOverride.slice(5).replace(/^\/\/+/, '');
      return path.isAbsolute(cleaned) ? cleaned : path.resolve(process.cwd(), cleaned);
    }
    if (!rawOverride.includes('://')) {
      return path.isAbsolute(rawOverride) ? rawOverride : path.resolve(process.cwd(), rawOverride);
    }
  }
  if (process.env.VERCEL) {
    // Vercel's /var/task is read-only; the only writable path is the temp dir.
    // Ephemeral per instance - Turso (TURSO_DATABASE_URL) is what persists data.
    return path.join(os.tmpdir(), 'smart_edu_data', 'smart_edu.db');
  }
  return path.resolve(process.cwd(), 'data', 'smart_edu.db');
}

export const dbPath = resolveDatabasePath();
const dataDir = path.dirname(dbPath);
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

export const uploadsDir = path.resolve(dataDir, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// On Vercel the filesystem is ephemeral (/tmp vanishes between invocations), so uploaded
// files are also stored in the Turso database and served from there when disk is cold.
export function saveFileBlob(filePath: string, mime: string | null | undefined): void {
  if (!USING_TURSO) return;
  try {
    const data = fs.readFileSync(filePath);
    db.prepare('INSERT OR REPLACE INTO file_blobs (path, mime, data) VALUES (?, ?, ?)').run(
      path.resolve(filePath),
      mime ?? null,
      data
    );
  } catch (e) {
    console.warn('[db] file blob save failed:', (e as Error).message);
  }
}

export function loadFileBlob(filePath: string): { data: Buffer; mime: string | null } | null {
  if (!USING_TURSO) return null;
  try {
    const row = db.prepare('SELECT data, mime FROM file_blobs WHERE path = ?').get(path.resolve(filePath)) as
      | { data: Buffer | Uint8Array; mime: string | null }
      | undefined;
    if (!row || !row.data) return null;
    return { data: Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data), mime: row.mime ?? null };
  } catch {
    return null;
  }
}

export const db = new Database(dbPath);

for (const pr of ['journal_mode = WAL','foreign_keys = ON','busy_timeout = 8000','synchronous = NORMAL','cache_size = -16000','temp_store = MEMORY','mmap_size = 67108864']) {
  try { db.pragma(pr); } catch (e) { console.warn('[db] pragma skipped:', pr); }
}

export function initializeDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'student',
      reset_token TEXT,
      reset_expires TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      token TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS educational_systems (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name_en TEXT NOT NULL,
      name_ar TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS grades (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      system_id INTEGER NOT NULL,
      code TEXT NOT NULL,
      name_en TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      FOREIGN KEY (system_id) REFERENCES educational_systems(id) ON DELETE CASCADE,
      UNIQUE(system_id, code)
    );

    CREATE TABLE IF NOT EXISTS student_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      educational_system_id INTEGER,
      grade_id INTEGER,
      preferred_language TEXT NOT NULL DEFAULT 'en',
      study_style TEXT NOT NULL DEFAULT 'visual',
      onboarding_completed INTEGER NOT NULL DEFAULT 0,
      daily_available_minutes INTEGER NOT NULL DEFAULT 120,
      available_windows_json TEXT NOT NULL DEFAULT '["16:00-18:00","19:00-21:00"]',
      unavailable_windows_json TEXT NOT NULL DEFAULT '["08:00-14:30"]',
      personal_activities_json TEXT NOT NULL DEFAULT '[]',
      upcoming_exams_json TEXT NOT NULL DEFAULT '[]',
      mind_state TEXT NOT NULL DEFAULT 'focused',
      mind_state_updated_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (educational_system_id) REFERENCES educational_systems(id),
      FOREIGN KEY (grade_id) REFERENCES grades(id)
    );

    CREATE TABLE IF NOT EXISTS student_preferences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      notify_tasks INTEGER NOT NULL DEFAULT 1,
      notify_quizzes INTEGER NOT NULL DEFAULT 1,
      notify_missed INTEGER NOT NULL DEFAULT 1,
      notify_goals INTEGER NOT NULL DEFAULT 1,
      notify_ai INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      name_ar TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#6D28D9',
      target_hours_weekly REAL NOT NULL DEFAULT 4,
      progress_percent INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS curricula (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS curriculum_topics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      curriculum_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      mastery_percent INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      order_index INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (curriculum_id) REFERENCES curricula(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      topic_id INTEGER,
      title TEXT NOT NULL,
      type TEXT NOT NULL,
      mime_type TEXT,
      file_path TEXT,
      file_size INTEGER DEFAULT 0,
      original_name TEXT,
      url TEXT,
      summary TEXT NOT NULL DEFAULT '',
      raw_text TEXT NOT NULL DEFAULT '',
      ai_processed INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      FOREIGN KEY (topic_id) REFERENCES curriculum_topics(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS material_chunks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      material_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      chunk_index INTEGER NOT NULL,
      content TEXT NOT NULL,
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS weekly_goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      target_count INTEGER NOT NULL DEFAULT 5,
      completed_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      week_start TEXT NOT NULL,
      week_end TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS study_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      week_start TEXT NOT NULL,
      adaptive_notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS smart_quests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      weekly_goal_id INTEGER,
      subject_id INTEGER,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      xp_reward INTEGER NOT NULL DEFAULT 250,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (weekly_goal_id) REFERENCES weekly_goals(id) ON DELETE SET NULL,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS quizzes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      topic_id INTEGER,
      material_id INTEGER,
      title TEXT NOT NULL,
      topic_name TEXT NOT NULL DEFAULT '',
      difficulty TEXT NOT NULL DEFAULT 'medium',
      language TEXT NOT NULL DEFAULT 'en',
      question_count INTEGER NOT NULL DEFAULT 5,
      source TEXT NOT NULL DEFAULT 'ai',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      FOREIGN KEY (topic_id) REFERENCES curriculum_topics(id) ON DELETE SET NULL,
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS quest_missions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quest_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      step_order INTEGER NOT NULL,
      mission_type TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      linked_quiz_id INTEGER,
      xp_reward INTEGER NOT NULL DEFAULT 50,
      status TEXT NOT NULL DEFAULT 'locked',
      completed_at TEXT,
      FOREIGN KEY (quest_id) REFERENCES smart_quests(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (linked_quiz_id) REFERENCES quizzes(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      study_plan_id INTEGER,
      subject_id INTEGER,
      weekly_goal_id INTEGER,
      quest_mission_id INTEGER,
      material_id INTEGER,
      quiz_id INTEGER,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      scheduled_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL,
      task_type TEXT NOT NULL DEFAULT 'study',
      status TEXT NOT NULL DEFAULT 'pending',
      priority TEXT NOT NULL DEFAULT 'medium',
      source TEXT NOT NULL DEFAULT 'manual',
      completed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (study_plan_id) REFERENCES study_plans(id) ON DELETE SET NULL,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      FOREIGN KEY (weekly_goal_id) REFERENCES weekly_goals(id) ON DELETE SET NULL,
      FOREIGN KEY (quest_mission_id) REFERENCES quest_missions(id) ON DELETE SET NULL,
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE SET NULL,
      FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS study_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      task_id INTEGER,
      subject_id INTEGER,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      ended_at TEXT,
      duration_minutes INTEGER NOT NULL DEFAULT 0,
      mind_state TEXT NOT NULL DEFAULT 'focused',
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS quiz_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL,
      question_type TEXT NOT NULL,
      prompt TEXT NOT NULL,
      options_json TEXT NOT NULL DEFAULT '[]',
      correct_answer TEXT NOT NULL,
      explanation TEXT NOT NULL DEFAULT '',
      topic_tag TEXT NOT NULL DEFAULT '',
      order_index INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS quiz_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quiz_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      score INTEGER NOT NULL,
      total_questions INTEGER NOT NULL,
      percentage INTEGER NOT NULL,
      ai_analysis TEXT NOT NULL DEFAULT '',
      weak_topics_json TEXT NOT NULL DEFAULT '[]',
      strong_topics_json TEXT NOT NULL DEFAULT '[]',
      completed_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS quiz_answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id INTEGER NOT NULL,
      question_id INTEGER NOT NULL,
      user_answer TEXT NOT NULL,
      is_correct INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (attempt_id) REFERENCES quiz_attempts(id) ON DELETE CASCADE,
      FOREIGN KEY (question_id) REFERENCES quiz_questions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS weaknesses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      topic_name TEXT NOT NULL,
      evidence_count INTEGER NOT NULL DEFAULT 1,
      average_score INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      recommended_action TEXT NOT NULL DEFAULT '',
      last_detected_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS strengths (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      topic_name TEXT NOT NULL,
      evidence_count INTEGER NOT NULL DEFAULT 1,
      average_score INTEGER NOT NULL DEFAULT 100,
      last_detected_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS progress (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      completed_tasks INTEGER NOT NULL DEFAULT 0,
      total_tasks INTEGER NOT NULL DEFAULT 0,
      quizzes_taken INTEGER NOT NULL DEFAULT 0,
      avg_quiz_score INTEGER NOT NULL DEFAULT 0,
      mastery_percent INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
      UNIQUE(user_id, subject_id)
    );

    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      period_label TEXT NOT NULL,
      overall_progress INTEGER NOT NULL DEFAULT 0,
      summary_en TEXT NOT NULL DEFAULT '',
      summary_ar TEXT NOT NULL DEFAULT '',
      data_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS points (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      amount INTEGER NOT NULL,
      source_type TEXT NOT NULL,
      source_id INTEGER,
      reason_en TEXT NOT NULL,
      reason_ar TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS streaks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL UNIQUE,
      current_streak INTEGER NOT NULL DEFAULT 0,
      longest_streak INTEGER NOT NULL DEFAULT 0,
      last_study_date TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS achievements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      code TEXT NOT NULL,
      title_en TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      description_en TEXT NOT NULL,
      description_ar TEXT NOT NULL,
      points_reward INTEGER NOT NULL DEFAULT 50,
      unlocked_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, code)
    );

    CREATE TABLE IF NOT EXISTS ai_recommendations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      topic_name TEXT NOT NULL,
      reason_en TEXT NOT NULL,
      reason_ar TEXT NOT NULL,
      action_title_en TEXT NOT NULL,
      action_title_ar TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 20,
      weakness_id INTEGER,
      status TEXT NOT NULL DEFAULT 'pending',
      created_task_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      FOREIGN KEY (weakness_id) REFERENCES weaknesses(id) ON DELETE SET NULL,
      FOREIGN KEY (created_task_id) REFERENCES tasks(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      title_en TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      message_en TEXT NOT NULL,
      message_ar TEXT NOT NULL,
      link_page TEXT NOT NULL DEFAULT 'dashboard',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_conversations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      subject_id INTEGER,
      material_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS ai_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      conversation_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      action_taken_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (conversation_id) REFERENCES ai_conversations(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      material_id INTEGER,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS saved_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      title TEXT NOT NULL,
      url TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS weekly_commitments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      day_of_week INTEGER NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'school',
      subject_id INTEGER,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      is_fixed INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS study_projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      title TEXT NOT NULL,
      project_type TEXT NOT NULL DEFAULT 'assignment',
      description TEXT NOT NULL DEFAULT '',
      deadline TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'high',
      estimated_minutes INTEGER NOT NULL DEFAULT 120,
      status TEXT NOT NULL DEFAULT 'active',
      progress_percent INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS daily_inbox (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      raw_text TEXT NOT NULL,
      title TEXT NOT NULL,
      item_type TEXT NOT NULL DEFAULT 'homework',
      subject_id INTEGER,
      deadline TEXT,
      estimated_minutes INTEGER NOT NULL DEFAULT 30,
      priority TEXT NOT NULL DEFAULT 'medium',
      status TEXT NOT NULL DEFAULT 'unscheduled',
      ai_classified INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS study_plan_drafts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      draft_type TEXT NOT NULL DEFAULT 'plan',
      prompt_text TEXT NOT NULL DEFAULT '',
      summary_ar TEXT NOT NULL DEFAULT '',
      summary_en TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending_approval',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS material_units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER NOT NULL,
      parent_id INTEGER,
      node_type TEXT NOT NULL DEFAULT 'unit',
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      order_index INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
      FOREIGN KEY (parent_id) REFERENCES material_units(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS material_folders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      parent_id INTEGER,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#7C3AED',
      is_deleted INTEGER NOT NULL DEFAULT 0,
      deleted_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE,
      FOREIGN KEY (parent_id) REFERENCES material_folders(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS material_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      material_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      version_number INTEGER NOT NULL DEFAULT 1,
      file_path TEXT,
      file_size INTEGER NOT NULL DEFAULT 0,
      mime_type TEXT,
      original_name TEXT,
      file_hash TEXT,
      url TEXT,
      raw_text TEXT NOT NULL DEFAULT '',
      summary TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'ready',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#7C3AED',
      is_system INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, name)
    );

    CREATE TABLE IF NOT EXISTS material_tags (
      material_id INTEGER NOT NULL,
      tag_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (material_id, tag_id),
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE CASCADE,
      FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS material_favorites (
      user_id INTEGER NOT NULL,
      material_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, material_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS material_bookmarks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      material_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      page_number INTEGER NOT NULL DEFAULT 1,
      timestamp_seconds INTEGER NOT NULL DEFAULT 0,
      label TEXT NOT NULL DEFAULT '',
      note_text TEXT NOT NULL DEFAULT '',
      highlight_text TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS material_activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      material_id INTEGER,
      subject_id INTEGER,
      action_type TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE SET NULL,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS material_ai_outputs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      material_id INTEGER,
      subject_id INTEGER,
      unit_id INTEGER,
      output_type TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      saved_to_library INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE SET NULL,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS ai_study_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      task_id INTEGER,
      material_id INTEGER,
      unit_id INTEGER,
      lesson_title TEXT NOT NULL,
      selected_pages_json TEXT NOT NULL DEFAULT '[]',
      study_mode TEXT NOT NULL DEFAULT 'explain',
      status TEXT NOT NULL DEFAULT 'active',
      stage TEXT NOT NULL DEFAULT 'explain',
      current_part_index INTEGER NOT NULL DEFAULT 0,
      total_parts INTEGER NOT NULL DEFAULT 0,
      parts_json TEXT NOT NULL DEFAULT '[]',
      completed_parts_json TEXT NOT NULL DEFAULT '[]',
      weak_concepts_json TEXT NOT NULL DEFAULT '[]',
      mastered_concepts_json TEXT NOT NULL DEFAULT '[]',
      elapsed_seconds INTEGER NOT NULL DEFAULT 0,
      summary_id INTEGER,
      focus_session_id INTEGER,
      last_message_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL,
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS ai_session_interactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      part_index INTEGER NOT NULL DEFAULT 0,
      interaction_type TEXT NOT NULL,
      prompt TEXT NOT NULL DEFAULT '',
      response_text TEXT NOT NULL DEFAULT '',
      question_json TEXT,
      student_answer TEXT,
      is_correct INTEGER,
      concept_tag TEXT NOT NULL DEFAULT '',
      source_pages TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (session_id) REFERENCES ai_study_sessions(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS lesson_summaries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      study_session_id INTEGER,
      subject_id INTEGER,
      material_id INTEGER,
      unit_id INTEGER,
      lesson_title TEXT NOT NULL,
      source_pages TEXT NOT NULL DEFAULT '',
      overview TEXT NOT NULL DEFAULT '',
      definitions_json TEXT NOT NULL DEFAULT '[]',
      main_ideas_json TEXT NOT NULL DEFAULT '[]',
      formulas_json TEXT NOT NULL DEFAULT '[]',
      examples_json TEXT NOT NULL DEFAULT '[]',
      relationships_json TEXT NOT NULL DEFAULT '[]',
      struggled_points_json TEXT NOT NULL DEFAULT '[]',
      supplementary_notes TEXT NOT NULL DEFAULT '',
      full_markdown TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (study_session_id) REFERENCES ai_study_sessions(id) ON DELETE SET NULL,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS focus_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      study_session_id INTEGER,
      summary_id INTEGER,
      subject_id INTEGER,
      material_id INTEGER,
      task_id INTEGER,
      lesson_title TEXT NOT NULL,
      mind_state TEXT NOT NULL DEFAULT 'focused',
      duration_minutes INTEGER NOT NULL DEFAULT 25,
      elapsed_seconds INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'ready',
      weak_points_json TEXT NOT NULL DEFAULT '[]',
      missed_questions_json TEXT NOT NULL DEFAULT '[]',
      recall_items_json TEXT NOT NULL DEFAULT '[]',
      current_item_index INTEGER NOT NULL DEFAULT 0,
      correct_count INTEGER NOT NULL DEFAULT 0,
      attempts_count INTEGER NOT NULL DEFAULT 0,
      started_at TEXT,
      completed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (study_session_id) REFERENCES ai_study_sessions(id) ON DELETE SET NULL,
      FOREIGN KEY (summary_id) REFERENCES lesson_summaries(id) ON DELETE SET NULL,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE SET NULL,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS quiz_performance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      lesson_title TEXT NOT NULL DEFAULT '',
      learning_objective TEXT NOT NULL,
      attempts_count INTEGER NOT NULL DEFAULT 0,
      correct_count INTEGER NOT NULL DEFAULT 0,
      accuracy INTEGER NOT NULL DEFAULT 0,
      last_practiced_at TEXT NOT NULL DEFAULT (datetime('now')),
      revision_status TEXT NOT NULL DEFAULT 'needs_review',
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      UNIQUE(user_id, learning_objective)
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_user_date ON tasks(user_id, scheduled_date);
    CREATE INDEX IF NOT EXISTS idx_materials_user ON materials(user_id);
    CREATE INDEX IF NOT EXISTS idx_material_chunks_material ON material_chunks(material_id);
    CREATE INDEX IF NOT EXISTS idx_quizzes_user ON quizzes(user_id);
    CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
    CREATE INDEX IF NOT EXISTS idx_ai_messages_conv ON ai_messages(conversation_id);
    CREATE INDEX IF NOT EXISTS idx_commitments_user_day ON weekly_commitments(user_id, day_of_week);
    CREATE INDEX IF NOT EXISTS idx_projects_user ON study_projects(user_id, deadline);
    CREATE INDEX IF NOT EXISTS idx_inbox_user ON daily_inbox(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_material_units_subject ON material_units(user_id, subject_id);
    CREATE INDEX IF NOT EXISTS idx_material_folders_subject ON material_folders(user_id, subject_id);
    CREATE INDEX IF NOT EXISTS idx_material_versions_mat ON material_versions(material_id, version_number);
    CREATE INDEX IF NOT EXISTS idx_material_activity_user ON material_activity(user_id, created_at);

    CREATE TABLE IF NOT EXISTS file_blobs (
      path TEXT PRIMARY KEY,
      mime TEXT,
      data BLOB
    );
    CREATE INDEX IF NOT EXISTS idx_ai_study_sessions_user ON ai_study_sessions(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_ai_session_interactions_sess ON ai_session_interactions(session_id);
    CREATE INDEX IF NOT EXISTS idx_lesson_summaries_user ON lesson_summaries(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_focus_sessions_user ON focus_sessions(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_quiz_performance_user ON quiz_performance(user_id, accuracy);
  `);

  ensureColumn('student_profiles', 'study_plan_created', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('student_profiles', 'ai_preferences_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('student_profiles', 'allowed_study_days_json', "TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]'");
  ensureColumn('student_preferences', 'notify_plan_reminders', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('student_preferences', 'notify_deadlines', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('tasks', 'category', "TEXT NOT NULL DEFAULT 'study'");
  ensureColumn('tasks', 'is_fixed', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('tasks', 'deadline', 'TEXT');
  ensureColumn('tasks', 'completion_percent', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('tasks', 'project_id', 'INTEGER');
  ensureColumn('tasks', 'inbox_item_id', 'INTEGER');
  ensureColumn('tasks', 'unit_id', 'INTEGER');

  // My Materials schema upgrades
  ensureColumn('subjects', 'description', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('subjects', 'icon', "TEXT NOT NULL DEFAULT 'book'");
  ensureColumn('subjects', 'is_archived', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('subjects', 'updated_at', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('materials', 'description', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('materials', 'unit_id', 'INTEGER');
  ensureColumn('materials', 'chapter_id', 'INTEGER');
  ensureColumn('materials', 'lesson_id', 'INTEGER');
  ensureColumn('materials', 'folder_id', 'INTEGER');
  ensureColumn('materials', 'content_category', "TEXT NOT NULL DEFAULT 'document'");
  ensureColumn('materials', 'status', "TEXT NOT NULL DEFAULT 'ready'");
  ensureColumn('materials', 'processing_error', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('materials', 'file_hash', 'TEXT');
  ensureColumn('materials', 'current_version', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('materials', 'is_deleted', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('materials', 'deleted_at', 'TEXT');
  ensureColumn('materials', 'last_accessed_at', 'TEXT');
  ensureColumn('materials', 'last_position_seconds', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('materials', 'completed_reading', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('materials', 'updated_at', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('material_chunks', 'page_number', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('notes', 'unit_id', 'INTEGER');
  ensureColumn('notes', 'page_number', 'INTEGER');
  ensureColumn('notes', 'timestamp_seconds', 'INTEGER');
  ensureColumn('notes', 'highlight_text', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('notes', 'study_session_id', 'INTEGER');

  ensureColumn('quizzes', 'material_version_id', 'INTEGER');
  ensureColumn('quizzes', 'unit_id', 'INTEGER');
  ensureColumn('quizzes', 'source_material_ids_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('quizzes', 'study_session_id', 'INTEGER');
  ensureColumn('quizzes', 'source_type', "TEXT NOT NULL DEFAULT 'ai_curriculum'");
  ensureColumn('quizzes', 'source_reference', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('quizzes', 'time_limit_minutes', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('quizzes', 'quiz_mode', "TEXT NOT NULL DEFAULT 'assessment'");
  ensureColumn('quizzes', 'question_types_json', 'TEXT NOT NULL DEFAULT \'["mcq","tf"]\'');
  ensureColumn('quizzes', 'status', "TEXT NOT NULL DEFAULT 'ready'");
  ensureColumn('quizzes', 'selected_pages_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('quizzes', 'lesson_title', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('quizzes', 'grade_label', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('quizzes', 'system_label', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('quiz_questions', 'incorrect_explanations_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('quiz_questions', 'difficulty', "TEXT NOT NULL DEFAULT 'medium'");
  ensureColumn('quiz_questions', 'learning_objective', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('quiz_questions', 'source_material_id', 'INTEGER');
  ensureColumn('quiz_questions', 'source_version', 'INTEGER');
  ensureColumn('quiz_questions', 'source_page', 'INTEGER');
  ensureColumn('quiz_questions', 'source_section', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('quiz_questions', 'source_excerpt', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('quiz_questions', 'source_origin', "TEXT NOT NULL DEFAULT 'general_knowledge'");
  ensureColumn('quiz_questions', 'validation_status', "TEXT NOT NULL DEFAULT 'verified'");

  ensureColumn('quiz_attempts', 'started_at', 'TEXT');
  ensureColumn('quiz_attempts', 'submitted_at', 'TEXT');
  ensureColumn('quiz_attempts', 'correct_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('quiz_attempts', 'incorrect_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('quiz_attempts', 'unanswered_count', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('quiz_attempts', 'completion_duration_seconds', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('quiz_attempts', 'attempt_status', "TEXT NOT NULL DEFAULT 'completed'");
  ensureColumn('quiz_attempts', 'quiz_mode', "TEXT NOT NULL DEFAULT 'assessment'");
  ensureColumn('quiz_attempts', 'draft_answers_json', "TEXT NOT NULL DEFAULT '{}'");
  ensureColumn('quiz_attempts', 'recommendations_json', "TEXT NOT NULL DEFAULT '[]'");

  ensureColumn('quiz_answers', 'grading_feedback', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('quiz_answers', 'answered_at', 'TEXT');

  ensureColumn('ai_study_sessions', 'quiz_id', 'INTEGER');
  ensureColumn('ai_study_sessions', 'quiz_status', "TEXT NOT NULL DEFAULT 'none'");
  ensureColumn('ai_study_sessions', 'quiz_error', "TEXT NOT NULL DEFAULT ''");

  ensureColumn('smart_quests', 'material_id', 'INTEGER');
  ensureColumn('smart_quests', 'unit_id', 'INTEGER');
  ensureColumn('smart_quests', 'source_material_ids_json', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('smart_quests', 'is_suggested', 'INTEGER NOT NULL DEFAULT 0');

  db.exec(`
    CREATE TABLE IF NOT EXISTS quest_profiles (
      user_id INTEGER PRIMARY KEY,
      selected_character TEXT NOT NULL DEFAULT 'explorer',
      total_xp INTEGER NOT NULL DEFAULT 0,
      level INTEGER NOT NULL DEFAULT 1,
      gems INTEGER NOT NULL DEFAULT 0,
      equipped_outfit TEXT NOT NULL DEFAULT 'default',
      equipped_accessory TEXT NOT NULL DEFAULT 'none',
      equipped_effect TEXT NOT NULL DEFAULT 'none',
      equipped_decoration TEXT NOT NULL DEFAULT 'none',
      current_world_id INTEGER NOT NULL DEFAULT 1,
      current_stage_id INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS quest_stage_progress (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      world_id INTEGER NOT NULL,
      stage_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'locked',
      progress_percent INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, stage_id)
    );

    CREATE TABLE IF NOT EXISTS quest_board_missions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      mission_key TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'daily',
      mission_kind TEXT NOT NULL DEFAULT 'task',
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      objective TEXT NOT NULL DEFAULT '',
      why_suggested TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT 'study_plan',
      source_id INTEGER,
      source_page INTEGER,
      source_label TEXT NOT NULL DEFAULT '',
      subject_id INTEGER,
      difficulty TEXT NOT NULL DEFAULT 'medium',
      estimated_minutes INTEGER NOT NULL DEFAULT 15,
      xp_reward INTEGER NOT NULL DEFAULT 40,
      gems_reward INTEGER NOT NULL DEFAULT 10,
      skill_key TEXT NOT NULL DEFAULT 'reading_comprehension',
      target_stage_id INTEGER,
      challenge_questions_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'available',
      score INTEGER,
      total_questions INTEGER,
      completed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, mission_key)
    );

    CREATE TABLE IF NOT EXISTS quest_skills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      skill_key TEXT NOT NULL,
      level INTEGER NOT NULL DEFAULT 1,
      xp INTEGER NOT NULL DEFAULT 0,
      evidence_count INTEGER NOT NULL DEFAULT 0,
      last_evidence_note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, skill_key)
    );

    CREATE TABLE IF NOT EXISTS quest_inventory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      item_key TEXT NOT NULL,
      category TEXT NOT NULL,
      purchased_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, item_key)
    );

    CREATE TABLE IF NOT EXISTS quest_activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      xp_delta INTEGER NOT NULL DEFAULT 0,
      gems_delta INTEGER NOT NULL DEFAULT 0,
      source_reference TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS mind_space_mood_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      mood_key TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS mind_space_journal_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      prompt_used TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      entry_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS mind_space_activity_completions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      feature_type TEXT NOT NULL,
      activity_key TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      duration_seconds INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS mind_space_content_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      content_kind TEXT NOT NULL,
      message_key TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      text_ar TEXT NOT NULL,
      text_en TEXT NOT NULL,
      shown_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS mind_space_preferences (
      user_id INTEGER PRIMARY KEY,
      allow_ai_journal_personalization INTEGER NOT NULL DEFAULT 0,
      preferred_ambient_sound TEXT NOT NULL DEFAULT 'rain',
      preferred_volume REAL NOT NULL DEFAULT 0.6,
      weekly_target INTEGER NOT NULL DEFAULT 3,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_mind_mood_user ON mind_space_mood_entries(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_mind_journal_user ON mind_space_journal_entries(user_id, entry_date);
    CREATE INDEX IF NOT EXISTS idx_mind_act_user ON mind_space_activity_completions(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_mind_hist_user ON mind_space_content_history(user_id, content_kind, shown_at);

    CREATE TABLE IF NOT EXISTS improvement_areas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      material_id INTEGER,
      unit_id INTEGER,
      lesson_title TEXT NOT NULL DEFAULT '',
      concept_key TEXT NOT NULL,
      concept_label TEXT NOT NULL,
      reason_ar TEXT NOT NULL DEFAULT '',
      reason_en TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'needs_review',
      first_detected_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_activity_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_reviewed_at TEXT,
      revision_attempts INTEGER NOT NULL DEFAULT 0,
      initial_score INTEGER,
      latest_score INTEGER,
      evidence_json TEXT NOT NULL DEFAULT '[]',
      recommended_action_ar TEXT NOT NULL DEFAULT '',
      recommended_action_en TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE SET NULL,
      UNIQUE(user_id, concept_key)
    );

    CREATE TABLE IF NOT EXISTS improvement_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      improvement_id INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      score_before INTEGER,
      score_after INTEGER,
      note_ar TEXT NOT NULL DEFAULT '',
      note_en TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT 'system',
      source_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (improvement_id) REFERENCES improvement_areas(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS weekend_improvement_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      friday_date TEXT NOT NULL,
      saturday_date TEXT NOT NULL,
      items_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'suggested',
      accepted_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_imp_areas_user ON improvement_areas(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_imp_events_area ON improvement_events(improvement_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_weekend_plans_user ON weekend_improvement_plans(user_id, friday_date);

    -- =====================================================================
    -- STUDY HUB COMMUNITY, COLLABORATIVE LEARNING & CHALLENGE ARENA TABLES
    -- =====================================================================

    CREATE TABLE IF NOT EXISTS hub_profiles (
      user_id INTEGER PRIMARY KEY,
      display_name TEXT NOT NULL,
      avatar_id TEXT NOT NULL DEFAULT 'girl_hijab',
      bio TEXT NOT NULL DEFAULT '',
      subjects_json TEXT NOT NULL DEFAULT '[]',
      interests_json TEXT NOT NULL DEFAULT '[]',
      collaboration_style TEXT NOT NULL DEFAULT 'balanced',
      availability_hint TEXT NOT NULL DEFAULT 'Evening',
      featured_opt_in INTEGER NOT NULL DEFAULT 1,
      show_achievements INTEGER NOT NULL DEFAULT 1,
      show_squads INTEGER NOT NULL DEFAULT 1,
      show_activity INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hub_channel_follows (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      channel_slug TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, channel_slug)
    );

    CREATE TABLE IF NOT EXISTS hub_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      channel_slug TEXT NOT NULL DEFAULT 'general',
      post_type TEXT NOT NULL DEFAULT 'discussion',
      subject_name TEXT NOT NULL DEFAULT '',
      topic_name TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      attachment_title TEXT NOT NULL DEFAULT '',
      attachment_url TEXT NOT NULL DEFAULT '',
      helpful_count INTEGER NOT NULL DEFAULT 0,
      moderation_status TEXT NOT NULL DEFAULT 'approved',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hub_post_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      content TEXT NOT NULL,
      is_helpful_answer INTEGER NOT NULL DEFAULT 0,
      moderation_status TEXT NOT NULL DEFAULT 'approved',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (post_id) REFERENCES hub_posts(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hub_post_reactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      reaction_type TEXT NOT NULL DEFAULT 'helpful',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (post_id) REFERENCES hub_posts(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS hub_post_saves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (post_id) REFERENCES hub_posts(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS hub_rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      creator_user_id INTEGER NOT NULL,
      room_type TEXT NOT NULL DEFAULT 'silent',
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      subject_name TEXT NOT NULL DEFAULT '',
      topic_name TEXT NOT NULL DEFAULT '',
      access_type TEXT NOT NULL DEFAULT 'public',
      participant_limit INTEGER NOT NULL DEFAULT 15,
      duration_minutes INTEGER NOT NULL DEFAULT 45,
      status TEXT NOT NULL DEFAULT 'active',
      timer_running INTEGER NOT NULL DEFAULT 1,
      timer_started_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (creator_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hub_room_participants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      status TEXT NOT NULL DEFAULT 'joined',
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (room_id) REFERENCES hub_rooms(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(room_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS hub_room_goals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER NOT NULL,
      created_by INTEGER NOT NULL,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (room_id) REFERENCES hub_rooms(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hub_room_goal_progress (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      goal_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT,
      FOREIGN KEY (goal_id) REFERENCES hub_room_goals(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(goal_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS hub_room_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      message_type TEXT NOT NULL DEFAULT 'discussion',
      content TEXT NOT NULL,
      resource_url TEXT NOT NULL DEFAULT '',
      moderation_status TEXT NOT NULL DEFAULT 'approved',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (room_id) REFERENCES hub_rooms(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hub_squads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      creator_user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      avatar_key TEXT NOT NULL DEFAULT 'rocket',
      description TEXT NOT NULL DEFAULT '',
      subjects_json TEXT NOT NULL DEFAULT '[]',
      goals_text TEXT NOT NULL DEFAULT '',
      collaboration_style TEXT NOT NULL DEFAULT 'balanced',
      access_type TEXT NOT NULL DEFAULT 'open',
      participant_limit INTEGER NOT NULL DEFAULT 12,
      availability_hint TEXT NOT NULL DEFAULT 'Evening',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (creator_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hub_squad_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      squad_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      status TEXT NOT NULL DEFAULT 'joined',
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (squad_id) REFERENCES hub_squads(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(squad_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS hub_squad_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      squad_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      content TEXT NOT NULL,
      moderation_status TEXT NOT NULL DEFAULT 'approved',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (squad_id) REFERENCES hub_squads(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hub_squad_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      squad_id INTEGER NOT NULL,
      created_by INTEGER NOT NULL,
      title TEXT NOT NULL,
      subject_name TEXT NOT NULL DEFAULT '',
      is_completed INTEGER NOT NULL DEFAULT 0,
      due_date TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (squad_id) REFERENCES hub_squads(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hub_challenges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      challenge_type TEXT NOT NULL DEFAULT 'daily',
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      description_ar TEXT NOT NULL,
      description_en TEXT NOT NULL,
      subject_name TEXT NOT NULL,
      topic_name TEXT NOT NULL DEFAULT '',
      objective_ar TEXT NOT NULL DEFAULT '',
      objective_en TEXT NOT NULL DEFAULT '',
      difficulty TEXT NOT NULL DEFAULT 'medium',
      time_limit_minutes INTEGER NOT NULL DEFAULT 10,
      xp_reward INTEGER NOT NULL DEFAULT 60,
      badge_code TEXT NOT NULL DEFAULT '',
      questions_json TEXT NOT NULL DEFAULT '[]',
      ends_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS hub_challenge_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      challenge_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      squad_id INTEGER,
      score INTEGER NOT NULL,
      total_questions INTEGER NOT NULL,
      percentage INTEGER NOT NULL,
      answers_json TEXT NOT NULL DEFAULT '[]',
      passed INTEGER NOT NULL DEFAULT 0,
      xp_awarded INTEGER NOT NULL DEFAULT 0,
      completed_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (challenge_id) REFERENCES hub_challenges(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hub_resources (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      subject_name TEXT NOT NULL,
      topic_name TEXT NOT NULL DEFAULT '',
      resource_type TEXT NOT NULL DEFAULT 'summary',
      content_text TEXT NOT NULL DEFAULT '',
      external_url TEXT NOT NULL DEFAULT '',
      helpful_count INTEGER NOT NULL DEFAULT 0,
      saves_count INTEGER NOT NULL DEFAULT 0,
      moderation_status TEXT NOT NULL DEFAULT 'approved',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hub_resource_saves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resource_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (resource_id) REFERENCES hub_resources(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(resource_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS hub_resource_votes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resource_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (resource_id) REFERENCES hub_resources(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(resource_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS hub_projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_user_id INTEGER NOT NULL,
      squad_id INTEGER,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      subject_name TEXT NOT NULL DEFAULT '',
      objective TEXT NOT NULL DEFAULT '',
      deadline TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hub_project_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      joined_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES hub_projects(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(project_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS hub_project_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      assigned_user_id INTEGER,
      title TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      deadline TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'todo',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES hub_projects(id) ON DELETE CASCADE,
      FOREIGN KEY (assigned_user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS hub_project_activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      action_text TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES hub_projects(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hub_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      host_user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      subject_name TEXT NOT NULL DEFAULT '',
      topic_name TEXT NOT NULL DEFAULT '',
      event_type TEXT NOT NULL DEFAULT 'revision',
      starts_at TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 60,
      participant_limit INTEGER NOT NULL DEFAULT 40,
      access_type TEXT NOT NULL DEFAULT 'public',
      status TEXT NOT NULL DEFAULT 'upcoming',
      summary_text TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (host_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hub_event_registrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (event_id) REFERENCES hub_events(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(event_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS hub_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reporter_user_id INTEGER NOT NULL,
      target_type TEXT NOT NULL,
      target_id INTEGER NOT NULL,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (reporter_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS hub_blocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      blocker_user_id INTEGER NOT NULL,
      blocked_user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (blocker_user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (blocked_user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(blocker_user_id, blocked_user_id)
    );

    CREATE TABLE IF NOT EXISTS hub_dismissed_recs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      rec_key TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, rec_key)
    );

    CREATE TABLE IF NOT EXISTS flashcards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      material_id INTEGER,
      topic_name TEXT NOT NULL DEFAULT '',
      front TEXT NOT NULL,
      back TEXT NOT NULL,
      hint TEXT NOT NULL DEFAULT '',
      source_type TEXT NOT NULL DEFAULT 'manual',
      ease_factor REAL NOT NULL DEFAULT 2.5,
      interval_days INTEGER NOT NULL DEFAULT 0,
      repetitions INTEGER NOT NULL DEFAULT 0,
      next_review_at TEXT,
      last_reviewed_at TEXT,
      total_reviews INTEGER NOT NULL DEFAULT 0,
      correct_reviews INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS client_error_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message TEXT NOT NULL,
      stack TEXT NOT NULL DEFAULT '',
      component_stack TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'frontend',
      url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      category TEXT NOT NULL DEFAULT 'general',
      feedback_type TEXT NOT NULL DEFAULT 'opinion',
      title TEXT NOT NULL DEFAULT '',
      rating INTEGER,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      admin_reply TEXT NOT NULL DEFAULT '',
      replied_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS feedback_upvotes (
      feedback_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (feedback_id, user_id),
      FOREIGN KEY (feedback_id) REFERENCES user_feedback(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS student_exams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      title TEXT NOT NULL,
      exam_date TEXT NOT NULL,
      target_score INTEGER NOT NULL DEFAULT 90,
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'upcoming',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS mistake_notebook (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      quiz_id INTEGER,
      attempt_id INTEGER,
      question_id INTEGER NOT NULL,
      subject_id INTEGER,
      topic_tag TEXT NOT NULL DEFAULT '',
      prompt TEXT NOT NULL,
      user_answer TEXT NOT NULL DEFAULT '',
      correct_answer TEXT NOT NULL DEFAULT '',
      explanation TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'needs_review',
      review_count INTEGER NOT NULL DEFAULT 0,
      converted_flashcard_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      mastered_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (quiz_id) REFERENCES quizzes(id) ON DELETE SET NULL,
      FOREIGN KEY (attempt_id) REFERENCES quiz_attempts(id) ON DELETE SET NULL,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      FOREIGN KEY (converted_flashcard_id) REFERENCES flashcards(id) ON DELETE SET NULL,
      UNIQUE(user_id, question_id)
    );

    CREATE TABLE IF NOT EXISTS feynman_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      material_id INTEGER,
      topic_title TEXT NOT NULL,
      student_explanation TEXT NOT NULL,
      clarity_score INTEGER NOT NULL DEFAULT 0,
      covered_points_json TEXT NOT NULL DEFAULT '[]',
      missing_points_json TEXT NOT NULL DEFAULT '[]',
      coach_feedback TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS garden_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      item_key TEXT NOT NULL,
      species_name_en TEXT NOT NULL,
      species_name_ar TEXT NOT NULL,
      stage INTEGER NOT NULL DEFAULT 1,
      watered_count INTEGER NOT NULL DEFAULT 0,
      last_watered_at TEXT,
      unlocked_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, item_key)
    );

    CREATE TABLE IF NOT EXISTS future_letters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      mood_trigger TEXT NOT NULL DEFAULT 'stressed',
      unlock_date TEXT,
      is_opened INTEGER NOT NULL DEFAULT 0,
      opened_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS mind_maps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      material_id INTEGER,
      title TEXT NOT NULL,
      nodes_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL,
      FOREIGN KEY (material_id) REFERENCES materials(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS oral_exam_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      topic TEXT NOT NULL,
      difficulty TEXT NOT NULL DEFAULT 'standard',
      question TEXT NOT NULL,
      transcript TEXT NOT NULL DEFAULT '',
      score INTEGER NOT NULL DEFAULT 0,
      covered_points_json TEXT NOT NULL DEFAULT '[]',
      missing_points_json TEXT NOT NULL DEFAULT '[]',
      feedback TEXT NOT NULL DEFAULT '',
      follow_up_question TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS creative_podcasts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      topic TEXT NOT NULL,
      style TEXT NOT NULL DEFAULT 'podcast',
      lang TEXT NOT NULL DEFAULT 'ar',
      title TEXT NOT NULL,
      lines_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS snap_solve_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      mode TEXT NOT NULL DEFAULT 'solve',
      title TEXT NOT NULL,
      extracted_text TEXT NOT NULL DEFAULT '',
      explanation TEXT NOT NULL DEFAULT '',
      steps_json TEXT NOT NULL DEFAULT '[]',
      flashcards_json TEXT NOT NULL DEFAULT '[]',
      key_takeaway TEXT NOT NULL DEFAULT '',
      saved_to_library INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS time_machine_expeditions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      topic TEXT NOT NULL,
      era_label TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      artifact_title TEXT NOT NULL DEFAULT '',
      artifact_summary TEXT NOT NULL DEFAULT '',
      scenes_json TEXT NOT NULL DEFAULT '[]',
      chosen_indices_json TEXT NOT NULL DEFAULT '[]',
      score INTEGER NOT NULL DEFAULT 0,
      completed INTEGER NOT NULL DEFAULT 0,
      saved_to_library INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS applied_competencies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      specialty TEXT NOT NULL DEFAULT 'programming_ai',
      unit_code TEXT NOT NULL DEFAULT '',
      title_en TEXT NOT NULL,
      title_ar TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'hardware',
      status TEXT NOT NULL DEFAULT 'not_started',
      evidence_note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS applied_training_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      log_date TEXT NOT NULL,
      site_name TEXT NOT NULL,
      hours_logged REAL NOT NULL DEFAULT 6,
      skills_practiced TEXT NOT NULL DEFAULT '',
      mentor_feedback TEXT NOT NULL DEFAULT '',
      day_type TEXT NOT NULL DEFAULT 'factory',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS applied_capstone_projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      specialty TEXT NOT NULL DEFAULT 'programming_ai',
      problem_statement TEXT NOT NULL DEFAULT '',
      hardware_stack TEXT NOT NULL DEFAULT '',
      software_stack TEXT NOT NULL DEFAULT '',
      milestones_json TEXT NOT NULL DEFAULT '[]',
      progress_percent INTEGER NOT NULL DEFAULT 0,
      demo_notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS applied_code_snippets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      subject_id INTEGER,
      title TEXT NOT NULL,
      language TEXT NOT NULL DEFAULT 'python',
      code_text TEXT NOT NULL,
      ai_diagnosis TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE SET NULL
    );

    CREATE INDEX IF NOT EXISTS idx_hub_posts_channel ON hub_posts(channel_slug, created_at);
    CREATE INDEX IF NOT EXISTS idx_hub_rooms_type ON hub_rooms(room_type, status);
    CREATE INDEX IF NOT EXISTS idx_hub_resources_subject ON hub_resources(subject_name, resource_type);
    CREATE INDEX IF NOT EXISTS idx_hub_events_starts ON hub_events(starts_at, status);
    CREATE INDEX IF NOT EXISTS idx_flashcards_user_due ON flashcards(user_id, next_review_at);
    CREATE INDEX IF NOT EXISTS idx_student_exams_user ON student_exams(user_id, exam_date);
  `);

  ensureColumn('focus_sessions', 'mode', "TEXT NOT NULL DEFAULT 'summary'");
  ensureColumn('users', 'email_verified', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('users', 'verification_code', 'TEXT');
  ensureColumn('users', 'verification_expires', 'TEXT');
  ensureColumn('users', 'is_active', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('users', 'last_login_at', 'TEXT');
  ensureColumn('user_feedback', 'feedback_type', "TEXT NOT NULL DEFAULT 'opinion'");
  ensureColumn('user_feedback', 'title', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('user_feedback', 'status', "TEXT NOT NULL DEFAULT 'pending'");
  ensureColumn('user_feedback', 'admin_reply', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('user_feedback', 'replied_at', 'TEXT');
  ensureColumn('student_profiles', 'streak_shields', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('student_profiles', 'specialty', "TEXT NOT NULL DEFAULT 'general'");
  ensureColumn('student_profiles', 'day_mode', "TEXT NOT NULL DEFAULT 'school_day'");
  ensureColumn('student_profiles', 'thanawiya_stream', "TEXT NOT NULL DEFAULT 'general'");
  ensureColumn('student_profiles', 'target_score_goal', 'INTEGER NOT NULL DEFAULT 304');
  ensureColumn('student_profiles', 'target_score_total', 'INTEGER NOT NULL DEFAULT 320');
  ensureColumn('student_profiles', 'target_college', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('student_profiles', 'ats_school_type_id', 'INTEGER');
  ensureColumn('student_profiles', 'ats_specialization_id', 'INTEGER');
  ensureColumn('student_profiles', 'ats_custom_school', "TEXT NOT NULL DEFAULT ''");
  db.exec(`
    CREATE TABLE IF NOT EXISTS ats_school_types (
      id INTEGER PRIMARY KEY,
      name_ar TEXT NOT NULL,
      governorates TEXT NOT NULL DEFAULT '',
      branch_count INTEGER NOT NULL DEFAULT 1,
      cultural_json TEXT NOT NULL DEFAULT '[]',
      year1_extra_json TEXT NOT NULL DEFAULT '[]',
      confidence TEXT NOT NULL DEFAULT '',
      provisional INTEGER NOT NULL DEFAULT 1,
      source TEXT NOT NULL DEFAULT '',
      reviewed INTEGER NOT NULL DEFAULT 0,
      review_note TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS ats_specializations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_type_id INTEGER NOT NULL,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL DEFAULT '',
      group_code TEXT NOT NULL DEFAULT 'other',
      sort_order INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (school_type_id) REFERENCES ats_school_types(id)
    );
    CREATE INDEX IF NOT EXISTS idx_ats_spec_school ON ats_specializations(school_type_id);
  `);

  db.prepare("INSERT OR IGNORE INTO platform_settings (key, value) VALUES ('registration_mode', 'open')").run();
  db.prepare("INSERT OR IGNORE INTO platform_settings (key, value) VALUES ('invite_code', '')").run();

  seedReferenceTaxonomy();
  seedHubChallenges();
  seedMoreHubChallenges();
  seedAtsHubChallenges();
  seedAtsSchoolTypes();
  cleanupAtsOtherSpecializations();
  ensureOwnerAdminRole();
  ensurePerformanceIndexes();
}

let cachedTaxonomy: {
  systems: Array<Record<string, unknown>>;
  grades: Array<Record<string, unknown>>;
} | null = null;

export function getCachedTaxonomy(): {
  systems: Array<Record<string, unknown>>;
  grades: Array<Record<string, unknown>>;
} {
  if (!cachedTaxonomy) {
    cachedTaxonomy = {
      systems: db.prepare('SELECT * FROM educational_systems ORDER BY id ASC').all() as Array<Record<string, unknown>>,
      grades: db.prepare('SELECT * FROM grades ORDER BY id ASC').all() as Array<Record<string, unknown>>,
    };
  }
  return cachedTaxonomy;
}

function ensurePerformanceIndexes(): void {
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_sessions_user_exp ON sessions(user_id, expires_at);
    CREATE INDEX IF NOT EXISTS idx_points_user ON points(user_id);
    CREATE INDEX IF NOT EXISTS idx_subjects_user_arch ON subjects(user_id, is_archived);
    CREATE INDEX IF NOT EXISTS idx_tasks_user_status_date ON tasks(user_id, status, scheduled_date);
    CREATE INDEX IF NOT EXISTS idx_tasks_user_subj_status ON tasks(user_id, subject_id, status);
    CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
    CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user_comp ON quiz_attempts(user_id, completed_at);
    CREATE INDEX IF NOT EXISTS idx_quiz_attempts_quiz_user ON quiz_attempts(quiz_id, user_id);
    CREATE INDEX IF NOT EXISTS idx_quiz_questions_quiz_order ON quiz_questions(quiz_id, order_index);
    CREATE INDEX IF NOT EXISTS idx_quiz_answers_attempt ON quiz_answers(attempt_id);
    CREATE INDEX IF NOT EXISTS idx_weaknesses_user_status ON weaknesses(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_strengths_user ON strengths(user_id);
    CREATE INDEX IF NOT EXISTS idx_ai_rec_user_status ON ai_recommendations(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_weekly_goals_user_status ON weekly_goals(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_smart_quests_user_status ON smart_quests(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_quest_missions_quest_order ON quest_missions(quest_id, step_order);
    CREATE INDEX IF NOT EXISTS idx_quest_missions_user ON quest_missions(user_id, quest_id);
    CREATE INDEX IF NOT EXISTS idx_quest_stage_user_status ON quest_stage_progress(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_quest_board_user_status ON quest_board_missions(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_quest_log_user ON quest_activity_log(user_id, id);
    CREATE INDEX IF NOT EXISTS idx_ai_conv_user_upd ON ai_conversations(user_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_materials_user_del ON materials(user_id, is_deleted);
    CREATE INDEX IF NOT EXISTS idx_notes_user_upd ON notes(user_id, updated_at);
    CREATE INDEX IF NOT EXISTS idx_saved_links_user ON saved_links(user_id);
    CREATE INDEX IF NOT EXISTS idx_user_feedback_type_created ON user_feedback(feedback_type, created_at);
    CREATE INDEX IF NOT EXISTS idx_hub_comments_post ON hub_post_comments(post_id, moderation_status);
    CREATE INDEX IF NOT EXISTS idx_hub_room_msgs_room ON hub_room_messages(room_id, id);
    CREATE INDEX IF NOT EXISTS idx_hub_room_parts_room ON hub_room_participants(room_id, user_id);
    CREATE INDEX IF NOT EXISTS idx_hub_squad_members_squad ON hub_squad_members(squad_id, user_id);
    CREATE INDEX IF NOT EXISTS idx_hub_squad_msgs_squad ON hub_squad_messages(squad_id, id);
    CREATE INDEX IF NOT EXISTS idx_mistake_notebook_user_status ON mistake_notebook(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_feynman_sessions_user ON feynman_sessions(user_id, id);
    CREATE INDEX IF NOT EXISTS idx_garden_items_user ON garden_items(user_id, id);
    CREATE INDEX IF NOT EXISTS idx_future_letters_user ON future_letters(user_id, id);
    CREATE INDEX IF NOT EXISTS idx_mind_maps_user ON mind_maps(user_id, updated_at);
    -- Added Dec 5, 2026 with the read-path work: these are the columns the hot
    -- dashboard/report/quest queries filter on.
    CREATE INDEX IF NOT EXISTS idx_study_sessions_user ON study_sessions(user_id, started_at);
    CREATE INDEX IF NOT EXISTS idx_focus_sessions_user_status ON focus_sessions(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_quest_board_user_key ON quest_board_missions(user_id, mission_key);
    CREATE INDEX IF NOT EXISTS idx_materials_user_status ON materials(user_id, status);
    CREATE INDEX IF NOT EXISTS idx_users_email_lower ON users(LOWER(email));
  `);
}

// The owner is ONLY the account whose email equals the OWNER_EMAIL environment variable.
// Nobody becomes owner by signing up first or by any value stored in the database.
export function getOwnerEmail(): string {
  return (process.env.OWNER_EMAIL || '').trim().toLowerCase();
}
export function isOwnerEmail(email: string | undefined | null): boolean {
  const owner = getOwnerEmail();
  return Boolean(owner) && String(email || '').trim().toLowerCase() === owner;
}

// Role used for every permission check. The OWNER_EMAIL account is always 'admin'.
// Other accounts keep the role stored in the database: the owner decided (Dec 4, 2026)
// to allow additional admin accounts granted directly in the database. The dashboard
// still cannot grant admin to anyone else, so new admins come only from the owner.
export function effectiveRole(email: string | undefined | null, dbRole: string): string {
  if (isOwnerEmail(email)) return 'admin';
  return dbRole;
}

export function ensureOwnerAdminRole(): void {
  const ownerEmail = getOwnerEmail();
  if (!ownerEmail) {
    console.warn('[security] OWNER_EMAIL is not set: nobody has Owner access. Set OWNER_EMAIL in the server environment.');
    db.prepare("UPDATE users SET role = 'student' WHERE role = 'admin'").run();
    return;
  }
  // Keep the owner as admin. Other accounts keep their stored role: additional admins
  // granted directly in the database are allowed (owner's decision, Dec 4, 2026).
  db.prepare(
    "UPDATE users SET role = 'admin', email_verified = 1, is_active = 1 WHERE LOWER(email) = LOWER(?)"
  ).run(ownerEmail);
}

// If OWNER_EMAIL and OWNER_PASSWORD are both set in the server environment, the owner account is created
// (or its password is kept in sync) at startup. Nothing is hardcoded; the password only comes from the env.
// Schema version marker. `PRAGMA user_version` is not usable on Turso (it always reads
// back 0), so the version lives in platform_settings where it actually persists.
export function getSchemaVersion(): number {
  try {
    const row = db.prepare("SELECT value FROM platform_settings WHERE key = 'schema_version'").get() as
      | { value?: string }
      | undefined;
    return Number(row?.value || 0) || 0;
  } catch {
    return 0;
  }
}

export function markSchemaReady(version: number): void {
  try {
    setPlatformSetting('schema_version', String(version));
  } catch (e) {
    console.warn('[db] could not record schema version:', (e as Error).message);
  }
}

export function seedOwnerAccountFromEnv(hash: (password: string) => string): void {
  const ownerEmail = getOwnerEmail();
  const ownerPassword = process.env.OWNER_PASSWORD || '';
  if (!ownerEmail || !ownerPassword) return;
  if (ownerPassword.length < 8) {
    console.warn('[security] OWNER_PASSWORD is shorter than 8 characters and was ignored.');
    return;
  }
  // One round trip tells us both whether the owner exists and whether the password in the
  // environment is the one already stored. A cold start used to re-hash with bcrypt and
  // rewrite the row every time.
  const fingerprint = crypto.createHash('sha256').update(ownerPassword).digest('hex').slice(0, 32);
  const state = db
    .prepare(
      `SELECT (SELECT password_hash FROM users WHERE LOWER(email) = LOWER(?) LIMIT 1) AS hash,
              (SELECT value FROM platform_settings WHERE key = 'owner_pw_fingerprint') AS fingerprint`
    )
    .get(ownerEmail) as { hash?: string; fingerprint?: string } | undefined;
  if (state?.hash && state.fingerprint === fingerprint) return;
  const row = state?.hash ? { id: 0, password_hash: state.hash } : undefined;
  if (!row) {
    const r = db
      .prepare(
        "INSERT INTO users (email, password_hash, full_name, role, email_verified, is_active) VALUES (?, ?, 'Owner', 'admin', 1, 1)"
      )
      .run(ownerEmail, hash(ownerPassword));
    const id = Number(r.lastInsertRowid);
    db.prepare('INSERT INTO student_profiles (user_id, preferred_language, study_plan_created) VALUES (?, ?, 0)').run(id, 'ar');
    db.prepare('INSERT INTO student_preferences (user_id) VALUES (?)').run(id);
    db.prepare('INSERT INTO streaks (user_id, current_streak, longest_streak) VALUES (?, 0, 0)').run(id);
    console.log('[security] Owner account created from OWNER_EMAIL / OWNER_PASSWORD.');
  } else {
    db.prepare("UPDATE users SET password_hash = ?, role = 'admin', is_active = 1, email_verified = 1 WHERE LOWER(email) = LOWER(?)").run(
      hash(ownerPassword),
      ownerEmail
    );
  }
  setPlatformSetting('owner_pw_fingerprint', fingerprint);
}

export interface PublicBranding {
  appName: string;
  creatorName: string;
  creatorRole: string;
  shareTitle: string;
  shareDescription: string;
}

export function getPublicBranding(): PublicBranding {
  const defaultAppName = 'Smart Edu';
  const defaultTitle = 'Smart Edu — Personalized Learning Platform';
  const defaultDesc =
    'A complete bilingual study platform with connected materials, adaptive study plans, spaced repetition flashcards, quizzes, quests, and analytics.';
  try {
    const appName = getPlatformSetting('brand_app_name', '').trim() || defaultAppName;
    let creatorName = getPlatformSetting('brand_creator_name', '').trim();
    if (!creatorName) {
      const adminRow = db
        .prepare("SELECT full_name FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1")
        .get() as { full_name?: string } | undefined;
      creatorName = String(adminRow?.full_name || '').trim();
    }
    const creatorRole = getPlatformSetting('brand_creator_role', '').trim();
    const shareTitle = getPlatformSetting('brand_share_title', '').trim() || `${appName} — Personalized Learning Platform`;
    const shareDescription = getPlatformSetting('brand_share_description', '').trim() || defaultDesc;
    return { appName, creatorName, creatorRole, shareTitle, shareDescription };
  } catch {
    return {
      appName: defaultAppName,
      creatorName: '',
      creatorRole: '',
      shareTitle: defaultTitle,
      shareDescription: defaultDesc,
    };
  }
}

export function getPlatformSetting(key: string, fallback = ''): string {
  const row = db.prepare('SELECT value FROM platform_settings WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : fallback;
}

export function setPlatformSetting(key: string, value: string): void {
  db.prepare(
    "INSERT INTO platform_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')"
  ).run(key, value);
}

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function seedReferenceTaxonomy(): void {
  const insertSystem = db.prepare(
    'INSERT OR IGNORE INTO educational_systems (code, name_en, name_ar) VALUES (?, ?, ?)'
  );
  const selectSystem = db.prepare('SELECT id FROM educational_systems WHERE code = ?');
  const insertGrade = db.prepare(
    'INSERT OR IGNORE INTO grades (system_id, code, name_en, name_ar) VALUES (?, ?, ?, ?)'
  );

  const systems = [
    {
      code: 'thanawiya',
      name_en: 'National High School (Thanawiya Amma)',
      name_ar: 'الثانوية العامة',
      grades: [
        ['g10', 'Grade 10 (1st Secondary)', 'الصف الأول الثانوي'],
        ['g11', 'Grade 11 (2nd Secondary)', 'الصف الثاني الثانوي'],
        ['g12', 'Grade 12 (3rd Secondary)', 'الصف الثالث الثانوي'],
      ],
    },
    {
      code: 'applied_tech',
      name_en: 'Applied Technology Schools (Practical & Dual Track)',
      name_ar: 'مدارس التكنولوجيا التطبيقية (المسار العملي والتقني)',
      grades: [
        ['at1', 'Year 1 (Applied Tech Foundation)', 'الصف الأول التكنولوجي التطبيقي'],
        ['at2', 'Year 2 (Practical & Factory Track)', 'الصف الثاني التكنولوجي التطبيقي'],
        ['at3', 'Year 3 (Capstone & Graduation Track)', 'الصف الثالث التكنولوجي التطبيقي (التخرج)'],
      ],
    },
    {
      code: 'igcse',
      name_en: 'British Curriculum (IGCSE / A-Level)',
      name_ar: 'المنهج البريطاني (IGCSE / A-Level)',
      grades: [
        ['y10', 'Year 10 (IGCSE)', 'الصف العاشر (IGCSE)'],
        ['y11', 'Year 11 (IGCSE)', 'الصف الحادي عشر (IGCSE)'],
        ['y12', 'Year 12 (AS Level)', 'الصف الثاني عشر (AS)'],
        ['y13', 'Year 13 (A2 Level)', 'الصف الثالث عشر (A2)'],
      ],
    },
    {
      code: 'american',
      name_en: 'American Diploma / AP',
      name_ar: 'الدبلومة الأمريكية (American Diploma)',
      grades: [
        ['g9', 'Grade 9', 'الصف التاسع'],
        ['g10', 'Grade 10', 'الصف العاشر'],
        ['g11', 'Grade 11', 'الصف الحادي عشر'],
        ['g12', 'Grade 12', 'الصف الثاني عشر'],
      ],
    },
    {
      code: 'ib',
      name_en: 'International Baccalaureate (IB)',
      name_ar: 'البكالوريا الدولية (IB)',
      grades: [
        ['dp1', 'IB Diploma Year 1', 'السنة الأولى IB'],
        ['dp2', 'IB Diploma Year 2', 'السنة الثانية IB'],
      ],
    },
    {
      code: 'university',
      name_en: 'University / Undergraduate STEM',
      name_ar: 'التعليم الجامعي',
      grades: [
        ['u1', 'Year 1 (Freshman)', 'السنة الجامعية الأولى'],
        ['u2', 'Year 2 (Sophomore)', 'السنة الجامعية الثانية'],
        ['u3', 'Year 3 (Junior)', 'السنة الجامعية الثالثة'],
        ['u4', 'Year 4 (Senior)', 'السنة الجامعية الرابعة'],
      ],
    },
  ];

  const tx = db.transaction(() => {
    for (const sys of systems) {
      insertSystem.run(sys.code, sys.name_en, sys.name_ar);
      const row = selectSystem.get(sys.code) as { id: number } | undefined;
      if (row?.id) {
        for (const [code, en, ar] of sys.grades) {
          insertGrade.run(row.id, code, en, ar);
        }
      }
    }
  });
  tx();
  cachedTaxonomy = null;
}

// Trade specializations (group 'other') were removed on request: keep only programming / electrical / mechatronics / networks / energy.
function cleanupAtsOtherSpecializations(): void {
  const reclass: Array<[string, string]> = [
    ['الأتمتة الصناعية', 'plc_electrical'],
    ['CNC', 'mechatronics'],
    ['نظم المعلومات', 'programming_ai'],
  ];
  const tx = db.transaction(() => {
    for (const [name, grp] of reclass) {
      db.prepare("UPDATE ats_specializations SET group_code = ? WHERE group_code = 'other' AND name_ar = ?").run(grp, name);
    }
    db.prepare("UPDATE ats_specializations SET group_code = 'mechatronics' WHERE group_code = 'other' AND name_ar LIKE 'الهندسة الكهروميكانيكية%'").run();
    for (const pat of ['اللوجست', 'البلاستيك', 'الألبان', 'العصائر', 'الصناعات الغذائية', 'الصناعات الدوائية', 'الدوائية والغذائية', 'الرخام', 'الأثاث الخشبي']) {
      db.prepare("UPDATE ats_specializations SET group_code = 'other' WHERE group_code = 'mechatronics' AND name_ar LIKE ?").run('%' + pat + '%');
    }
    const restore: Array<[number, string, string]> = [
      [4, 'سباكة المعادن والمعالجات الحرارية', 'mechatronics'],
      [4, 'تشغيل المعادن', 'mechatronics'],
      [44, 'الوسائط السمعية البصرية والوسائط المتعددة', 'programming_ai'],
      [46, 'الرسم الهندسي', 'mechatronics'],
      [56, 'مشغولات معدنية', 'mechatronics'],
    ];
    for (const [sid, nm, grp] of restore) {
      const school = db.prepare('SELECT id FROM ats_school_types WHERE id = ?').get(sid);
      const has = db.prepare('SELECT id FROM ats_specializations WHERE school_type_id = ? AND name_ar = ?').get(sid, nm);
      if (school && !has && !db.prepare('SELECT 1 FROM ats_specializations WHERE school_type_id = ? AND name_ar LIKE ?').get(sid, nm.slice(0, 8) + '%')) {
        db.prepare('INSERT INTO ats_specializations (school_type_id, name_ar, group_code, sort_order) VALUES (?, ?, ?, 99)').run(sid, nm, grp);
      }
    }
    const others = db.prepare("SELECT id FROM ats_specializations WHERE group_code = 'other'").all() as Array<{ id: number }>;
    if (others.length > 0) {
      db.prepare("UPDATE student_profiles SET ats_specialization_id = NULL, specialty = 'programming_ai' WHERE ats_specialization_id IN (SELECT id FROM ats_specializations WHERE group_code = 'other')").run();
      db.prepare("DELETE FROM ats_specializations WHERE group_code = 'other'").run();
    }
    db.prepare("UPDATE student_profiles SET specialty = 'programming_ai' WHERE specialty IN ('other', 'general_tech')").run();
    for (const col of ['title', 'description', 'objective', 'why_suggested', 'source_label']) {
      db.prepare(`UPDATE quest_board_missions SET ${col} = REPLACE(REPLACE(${col}, 'My Study Plan', 'خطتي الدراسية'), 'My Materials', 'موادي الدراسية') WHERE ${col} LIKE '%My Study Plan%' OR ${col} LIKE '%My Materials%'`).run();
    }
  });
  try {
    tx();
  } catch {
    // table may not exist yet on a brand new database during first boot ordering
  }
}

function seedAtsSchoolTypes(): void {
  const have = (db.prepare('SELECT COUNT(*) as c FROM ats_school_types').get() as { c: number }).c;
  if (have > 0) return;
  const insType = db.prepare(
    'INSERT INTO ats_school_types (id, name_ar, governorates, branch_count, cultural_json, year1_extra_json, confidence, provisional, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insSpec = db.prepare('INSERT INTO ats_specializations (school_type_id, name_ar, group_code, sort_order) VALUES (?, ?, ?, ?)');
  const tx = db.transaction(() => {
    for (const t of ATS_SCHOOL_TYPES) {
      insType.run(t.id, t.nameAr, t.govs, t.branches, JSON.stringify(t.cultural), JSON.stringify(t.year1Extra), t.confidence, t.confidence === 'عالية' ? 0 : 1, t.source);
      t.specs.forEach((sp, i) => insSpec.run(t.id, sp.ar, sp.group, i));
    }
  });
  tx();
}

function seedMoreHubChallenges(): void {
  const exists = db.prepare('SELECT COUNT(*) as c FROM hub_challenges WHERE title_en = ?');
  const ins = db.prepare(`
    INSERT INTO hub_challenges (challenge_type, title_ar, title_en, description_ar, description_en, subject_name, topic_name, objective_ar, objective_en, difficulty, time_limit_minutes, xp_reward, badge_code, questions_json, ends_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const ends = new Date(Date.now() + 6 * 86400 * 1000).toISOString();
  const q = (id: string, prompt: string, options: string[], correctAnswer: string, explanation: string) => ({ id, prompt, options, correctAnswer, explanation });
  const extra = [
    {
      type: 'daily', titleAr: 'التحدي اليومي · اللغة العربية (النحو)', titleEn: 'Daily Challenge · Arabic Grammar Sprint',
      descAr: '3 أسئلة سريعة في النحو والإعراب مع شرح لكل إجابة.', descEn: '3 quick Arabic grammar questions with explanations.',
      subject: 'Arabic', topic: 'Grammar', objAr: 'التمييز بين الفاعل والمفعول به والمبتدأ والخبر.', objEn: 'Tell subject, object and predicate apart.',
      xp: 50, mins: 6,
      questions: [
        q('ar1', 'ما إعراب كلمة «الطالبُ» في جملة: نجح الطالبُ؟', ['فاعل مرفوع', 'مفعول به منصوب', 'مبتدأ مرفوع', 'خبر مرفوع'], 'فاعل مرفوع', 'جاءت الكلمة بعد الفعل «نجح» وهي التي قامت بالفعل فهي فاعل مرفوع بالضمة.'),
        q('ar2', 'أيّ الكلمات التالية مفعول به؟ «قرأ الولدُ الكتابَ»', ['الولدُ', 'الكتابَ', 'قرأ', 'لا يوجد'], 'الكتابَ', 'وقع عليه فعل القراءة وهو منصوب بالفتحة.'),
        q('ar3', 'جمع كلمة «كتاب» جمع تكسير هو:', ['كتابون', 'كتابات', 'كُتُب', 'كاتبون'], 'كُتُب', 'غُيّرت صورة المفرد عند الجمع فهو جمع تكسير.'),
      ],
    },
    {
      type: 'daily', titleAr: 'التحدي اليومي · اللغة الإنجليزية', titleEn: 'Daily Challenge · English Grammar Warm-up',
      descAr: '3 أسئلة سريعة في القواعد والمفردات.', descEn: '3 quick questions on grammar and vocabulary.',
      subject: 'English', topic: 'Grammar & Vocabulary', objAr: 'اختيار الزمن والكلمة الصحيحة.', objEn: 'Choose the correct tense and word.',
      xp: 50, mins: 6,
      questions: [
        q('en1', 'She ____ to school every day.', ['go', 'goes', 'going', 'gone'], 'goes', 'Third person singular in the present simple takes -s: she goes.'),
        q('en2', 'If it rains tomorrow, we ____ at home.', ['stay', 'will stay', 'stayed', 'would stayed'], 'will stay', 'First conditional: if + present simple, will + verb.'),
        q('en3', 'Choose the synonym of "huge".', ['tiny', 'enormous', 'quiet', 'narrow'], 'enormous', '"Huge" and "enormous" both mean very big.'),
      ],
    },
    {
      type: 'subject', titleAr: 'تحدي الكيمياء · الاتزان والأحماض', titleEn: 'Chemistry Challenge · Acids & Bases',
      descAr: '3 أسئلة في الأحماض والقواعد والـ pH.', descEn: '3 questions on acids, bases and pH.',
      subject: 'Chemistry', topic: 'Acids & Bases', objAr: 'فهم مقياس pH وتصنيف المحاليل.', objEn: 'Understand the pH scale and classify solutions.',
      xp: 70, mins: 10,
      questions: [
        q('ch1', 'محلول قيمة pH له تساوي 3 يعتبر:', ['قاعدياً', 'متعادلاً', 'حمضياً', 'ملحياً'], 'حمضياً', 'أي قيمة pH أقل من 7 تدل على محلول حمضي.'),
        q('ch2', 'عند خلط حمض مع قاعدة بنفس التركيز والكمية ينتج غالباً:', ['ملح وماء', 'غاز فقط', 'فلز', 'لا يحدث شيء'], 'ملح وماء', 'تفاعل التعادل ينتج ملحاً وماءً.'),
        q('ch3', 'قيمة pH للماء النقي عند 25°م تساوي:', ['0', '7', '14', '1'], '7', 'الماء النقي متعادل فتكون قيمة pH له 7.'),
      ],
    },
    {
      type: 'subject', titleAr: 'تحدي الأحياء · الوراثة', titleEn: 'Biology Challenge · Basic Genetics',
      descAr: '3 أسئلة في الجينات والوراثة.', descEn: '3 questions on genes and inheritance.',
      subject: 'Biology', topic: 'Genetics', objAr: 'فهم الصفات السائدة والمتنحية.', objEn: 'Understand dominant and recessive traits.',
      xp: 70, mins: 10,
      questions: [
        q('bi1', 'الصفة التي تظهر في الجيل الأول عند وجود الأليلين معاً تسمى:', ['متنحية', 'سائدة', 'مطفرة', 'ثابتة'], 'سائدة', 'الصفة السائدة تظهر حتى مع وجود أليل واحد منها.'),
        q('bi2', 'المادة الوراثية في الخلية هي:', ['الدهون', 'DNA', 'النشا', 'الماء'], 'DNA', 'الحمض النووي DNA يحمل المعلومات الوراثية.'),
        q('bi3', 'عدد الكروموسومات في الخلية الجسدية للإنسان:', ['23', '46', '48', '92'], '46', 'الخلية الجسدية للإنسان فيها 46 كروموسوماً (23 زوجاً).'),
      ],
    },
  ];
  const tx = db.transaction(() => {
    for (const c of extra) {
      if ((exists.get(c.titleEn) as { c: number }).c > 0) continue;
      ins.run(c.type, c.titleAr, c.titleEn, c.descAr, c.descEn, c.subject, c.topic, c.objAr, c.objEn, 'easy', c.mins, c.xp, 'hub_challenge_achiever', JSON.stringify(c.questions), ends);
    }
  });
  tx();
}

function seedAtsHubChallenges(): void {
  const exists = db.prepare('SELECT COUNT(*) as c FROM hub_challenges WHERE title_en = ?');
  const ins = db.prepare(`
    INSERT INTO hub_challenges (challenge_type, title_ar, title_en, description_ar, description_en, subject_name, topic_name, objective_ar, objective_en, difficulty, time_limit_minutes, xp_reward, badge_code, questions_json, ends_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const ends = new Date(Date.now() + 30 * 86400 * 1000).toISOString();
  const q = (id: string, prompt: string, options: string[], correctAnswer: string, explanation: string) => ({ id, prompt, options, correctAnswer, explanation });
  const extra = [
    { type: 'daily', titleAr: "التحدي الفني · برمجة", titleEn: "Technical Challenge \u00b7 Programming", descAr: "أسئلة قصيرة على بايثون وSQL والويب.", descEn: "Short questions for your specialty.", subject: "programming_ai", topic: "Programming", objAr: "فهم الأساسيات اللي بتتكرر كل يوم.", objEn: "Practice the basics of your specialty.", xp: 60, mins: 8,
      questions: [
        q("p1", "print(2 ** 3) بيطبع كام؟", ["6", "8", "9", "23"], "8", "** معناها أُس، فـ 2 أُس 3 = 8."),
        q("p2", "أي نوع بيانات بيمثل صح أو غلط (True / False)؟", ["int", "str", "bool", "list"], "bool", "النوع bool بياخد قيمتين: True أو False."),
        q("p3", "أي أمر SQL بيجيب كل الصفوف من جدول students؟", ["GET students", "SELECT * FROM students", "OPEN students", "SHOW ALL students"], "SELECT * FROM students", "SELECT * FROM اسم_الجدول بيجيب كل الأعمدة والصفوف."),
        q("p4", "أي وسم HTML بيعمل رابط؟", ["<img>", "<p>", "<a>", "<h1>"], "<a>", "الوسم <a href=\"...\"> هو اللي بيعمل الرابط."),
        q("p5", "len([4, 5, 6, 7]) بتساوي؟", ["3", "4", "7", "22"], "4", "len بترجّع عدد العناصر، وهنا 4 عناصر."),
      ] },
    { type: 'daily', titleAr: "التحدي الفني · كهرباء وPLC", titleEn: "Technical Challenge \u00b7 Electrical & PLC", descAr: "أسئلة على دائرة التشغيل والإيقاف والقدرة والسلامة.", descEn: "Short questions for your specialty.", subject: "plc_electrical", topic: "Electrical & PLC", objAr: "فهم أساسيات اللوحات والتحكم.", objEn: "Practice the basics of your specialty.", xp: 60, mins: 8,
      questions: [
        q("e1", "في دائرة Start/Stop، زر Stop بيتوصل بحالة:", ["NO مفتوح عادةً", "NC مغلق عادةً", "مؤقت", "عداد"], "NC مغلق عادةً", "زر Stop نوع NC عشان لو الوصلة اتقطعت الدائرة تفصل وتبقى أأمن."),
        q("e2", "وظيفة التلامس الحافظ (Seal-in) إنه:", ["يعمل إنذار", "يخلّي المحرك شغال بعد ما تسيب زر Start", "يعكس الاتجاه", "يقلل الجهد"], "يخلّي المحرك شغال بعد ما تسيب زر Start", "التلامس الحافظ بيمسك الدائرة بعد ضغطة Start."),
        q("e3", "قانون القدرة الكهربية:", ["P = V ÷ I", "P = V × I", "P = I ÷ V", "P = R × V"], "P = V × I", "القدرة = الجهد × التيار."),
        q("e4", "حمل 2200 وات على 220 فولت تياره:", ["5 أمبير", "10 أمبير", "20 أمبير", "100 أمبير"], "10 أمبير", "التيار = 2200 ÷ 220 = 10 أمبير."),
        q("e5", "أول خطوة قبل فحص لوحة كهرباء:", ["تلمس الأسلاك", "فصل الكهرباء وتأمينها (LOTO)", "تشغيل الحمل", "تغيير الفيوز وهي شغالة"], "فصل الكهرباء وتأمينها (LOTO)", "الأمان الأول: افصل وأمّن واختبر إن مفيش جهد."),
      ] },
    { type: 'daily', titleAr: "التحدي الفني · ميكاترونيكس", titleEn: "Technical Challenge \u00b7 Mechatronics", descAr: "أسئلة على النيوماتيك والرسم الهندسي والسلامة.", descEn: "Short questions for your specialty.", subject: "mechatronics", topic: "Mechatronics", objAr: "فهم أساسيات الأنظمة الميكانيكية الكهربية.", objEn: "Practice the basics of your specialty.", xp: 60, mins: 8,
      questions: [
        q("m1", "صمام 5/2 معناه:", ["5 أسطوانات و2 ضاغط", "5 فتحات و2 وضع", "5 بار و2 متر", "5 أمبير و2 فولت"], "5 فتحات و2 وضع", "الرقم الأول عدد الفتحات والتاني عدد الأوضاع."),
        q("m2", "الأسطوانة مزدوجة التأثير:", ["بترجع بنابض بس", "بيدفعها الهواء في الاتجاهين", "مفيهاش هواء", "بتشتغل بالكهرباء بس"], "بيدفعها الهواء في الاتجاهين", "في مزدوجة التأثير الهواء بيدفع للأمام وللخلف."),
        q("m3", "القطعة 50 ± 0.1 مم تتقبل لو قياسها:", ["من 49.9 إلى 50.1", "من 49 إلى 51", "من 50 إلى 60", "49.5 بس"], "من 49.9 إلى 50.1", "التفاوت ± 0.1 معناه زيادة أو نقص 0.1 مم."),
        q("m4", "مقياس رسم 2:1 معناه:", ["الرسم نص الحجم", "الرسم ضعف الحجم الحقيقي", "الحجم نفسه", "مفيش مقياس"], "الرسم ضعف الحجم الحقيقي", "2:1 تكبير مرتين."),
        q("m5", "وظيفة زر الطوارئ:", ["يزود السرعة", "يقطع الحركة فوراً لحماية الأشخاص والماكينة", "يشغل الإضاءة", "يغير الاتجاه"], "يقطع الحركة فوراً لحماية الأشخاص والماكينة", "زر الطوارئ مخصص لإيقاف الخطر بسرعة."),
      ] },
    { type: 'daily', titleAr: "التحدي الفني · شبكات", titleEn: "Technical Challenge \u00b7 Networks", descAr: "أسئلة على العناوين والأوامر وطبقات الشبكة.", descEn: "Short questions for your specialty.", subject: "networks_telecom", topic: "Networks", objAr: "فهم أساسيات اكتشاف أعطال الشبكة.", objEn: "Practice the basics of your specialty.", xp: 60, mins: 8,
      questions: [
        q("n1", "كام جهاز تقدر توصل في شبكة /24؟", ["24", "254", "256", "512"], "254", "2 أُس 8 = 256 ناقص عنوان الشبكة والبث = 254."),
        q("n2", "لو الجهاز واخد IP بيبدأ بـ 169.254 يبقى:", ["الإنترنت سريع", "الجهاز ما استلمش عنوان من DHCP", "الراوتر جديد", "الشبكة آمنة"], "الجهاز ما استلمش عنوان من DHCP", "عنوان 169.254 بيتولّد تلقائياً لما DHCP مش بيرد."),
        q("n3", "الراوتر بيشتغل على طبقة:", ["الفيزيائية", "الشبكة", "التطبيق", "العرض"], "الشبكة", "الراوتر بيوجه حزم IP في طبقة الشبكة."),
        q("n4", "ping لعنوان IP نجح لكن لاسم الموقع فشل، المشكلة في:", ["الكابل", "DNS", "كارت الشبكة", "الراوتر مكسور"], "DNS", "الاتصال شغال، وتحويل الاسم لعنوان هو اللي فاشل."),
        q("n5", "البروتوكول اللي بيوزع العناوين تلقائياً:", ["HTTP", "DHCP", "FTP", "SMTP"], "DHCP", "DHCP بيدي الأجهزة عناوين IP تلقائياً."),
      ] },
    { type: 'daily', titleAr: "التحدي الفني · طاقة متجددة", titleEn: "Technical Challenge \u00b7 Renewable Energy", descAr: "أسئلة على توصيل الألواح والحسابات والسلامة.", descEn: "Short questions for your specialty.", subject: "renewable_energy", topic: "Renewable Energy", objAr: "فهم أساسيات النظام الشمسي.", objEn: "Practice the basics of your specialty.", xp: 60, mins: 8,
      questions: [
        q("r1", "توصيل الألواح على التوالي:", ["يجمع التيارات", "يجمع الجهود", "يقلل الجهد", "يلغي الظل"], "يجمع الجهود", "التوالي بيزوّد الجهد والتيار تقريباً ثابت."),
        q("r2", "لوح 90 وات، 5 ساعات شمس فعالة، ينتج نظرياً:", ["90 واط ساعة", "450 واط ساعة", "45 واط ساعة", "900 واط ساعة"], "450 واط ساعة", "90 × 5 = 450 واط ساعة (قبل خصم الفاقد)."),
        q("r3", "وظيفة منظم الشحن (Charge Controller):", ["يزود جهد اللوح", "يحمي البطارية من الشحن الزائد وينظم الشحن", "يحول DC لـ AC", "يبرد اللوح"], "يحمي البطارية من الشحن الزائد وينظم الشحن", "المنظم بيمنع الشحن الزائد والتفريغ العميق."),
        q("r4", "خطر فصل وصلات التيار المستمر DC وهي تحت حمل:", ["مفيش خطر", "ممكن يحصل قوس كهربائي", "بيزود الطاقة", "بيبرد الدائرة"], "ممكن يحصل قوس كهربائي", "قوس DC بيفضل شغال وبيسبب حريق، فاستخدم قاطع DC."),
        q("r5", "حمل 60 وات 5 ساعات يحتاج طاقة يومية:", ["120 واط ساعة", "300 واط ساعة", "65 واط ساعة", "600 واط ساعة"], "300 واط ساعة", "60 × 5 = 300 واط ساعة."),
      ] },
    { type: 'subject', titleAr: 'تحدي السلامة المهنية', titleEn: 'Workshop Safety Challenge', descAr: 'أسئلة قصيرة تهم كل تخصص.', descEn: 'Short questions for every specialty.', subject: 'Safety', topic: 'Workshop Safety', objAr: 'معرفة قواعد الأمان الأساسية.', objEn: 'Know the basic safety rules.', xp: 50, mins: 5,
      questions: [
        q("s1", "قبل شغل لحام أو تجليخ، أول حاجة تلبسها:", ["سماعة", "نضارة واقية", "ساعة", "خاتم"], "نضارة واقية", "العين أكتر عضو بيتأذى من الشرر والشظايا."),
        q("s2", "لو حد اتكهرب وهو ماسك السلك:", ["تمسكه بإيدك", "تفصل الكهرباء من المصدر الأول", "تصب عليه ماية", "تسيبه"], "تفصل الكهرباء من المصدر الأول", "لو لمسته والتيار شغال هتتكهرب إنت كمان."),
        q("s3", "عند رفع حمل تقيل:", ["تثني ضهرك", "تثني ركبتك وتحافظ على ضهرك مستقيم", "تلف جسمك وإنت شايل", "تجري بيه"], "تثني ركبتك وتحافظ على ضهرك مستقيم", "الرفع بالركبة بيحمي العمود الفقري."),
      ] },
  ];
  const tx = db.transaction(() => {
    for (const c of extra) {
      if ((exists.get(c.titleEn) as { c: number }).c > 0) continue;
      ins.run(c.type, c.titleAr, c.titleEn, c.descAr, c.descEn, c.subject, c.topic, c.objAr, c.objEn, 'easy', c.mins, c.xp, 'hub_challenge_achiever', JSON.stringify(c.questions), ends);
    }
  });
  tx();
}

function seedHubChallenges(): void {
  const existingChallenges = (db.prepare('SELECT COUNT(*) as c FROM hub_challenges').get() as { c: number }).c;
  if (existingChallenges > 0) return;

  const endsTomorrow = new Date(Date.now() + 36 * 3600 * 1000).toISOString();
  const endsWeek = new Date(Date.now() + 6 * 86400 * 1000).toISOString();
  const tx = db.transaction(() => {
    const insChal = db.prepare(`
      INSERT INTO hub_challenges (challenge_type, title_ar, title_en, description_ar, description_en, subject_name, topic_name, objective_ar, objective_en, difficulty, time_limit_minutes, xp_reward, badge_code, questions_json, ends_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insChal.run(
      'daily',
      'التحدي اليومي · أساسيات الرياضيات والمعادلات',
      'Daily Challenge · Algebra & Equations Sprint',
      '4 أسئلة سريعة لاختبار فهمك للمعادلة التربيعية والمميز والاحتمالات مع شرح فوري لكل إجابة.',
      '4 quick verified questions covering quadratic discriminants and probability with instant explanations.',
      'Mathematics',
      'Quadratic Equations & Probability',
      'تحديد عدد جذور المعادلة التربيعية وحساب الاحتمالات الأساسية بدقة.',
      'Determine quadratic roots via discriminant and compute core probabilities accurately.',
      'medium',
      10,
      60,
      'hub_challenge_achiever',
      JSON.stringify([
        {
          id: 'dq1',
          prompt: 'إذا كان المميز Δ = b² - 4ac أكبر من الصفر (Δ > 0)، فما عدد الجذور الحقيقية للمعادلة التربيعية؟',
          options: ['جذر حقيقي واحد', 'جذران حقيقيان مختلفان', 'لا توجد جذور حقيقية', 'ثلاثة جذور'],
          correctAnswer: 'جذران حقيقيان مختلفان',
          explanation: 'عندما يكون Δ > 0 يكون للجذر التربيعي قيمة موجبة تمنح حلين حقيقيين مختلفين.',
        },
        {
          id: 'dq2',
          prompt: 'في تجربة إلقاء حجر نرد منتظم مرة واحدة، ما احتمال ظهور عدد زوجي؟',
          options: ['1/6', '1/3', '1/2', '2/3'],
          correctAnswer: '1/2',
          explanation: 'الأعداد الزوجية هي {2, 4, 6} من أصل 6 نواتج، أي 3/6 = 1/2.',
        },
        {
          id: 'dq3',
          prompt: 'ما حل المعادلة x² - 9 = 0؟',
          options: ['x = 3 فقط', 'x = -3 فقط', 'x = ±3', 'x = 9'],
          correctAnswer: 'x = ±3',
          explanation: 'بتحليل الفرق بين مربعين (x - 3)(x + 3) = 0 ينتج x = 3 أو x = -3.',
        },
        {
          id: 'dq4',
          prompt: 'مشتقة الدالة f(x) = 3x² بالنسبة إلى x هي:',
          options: ['3x', '6x', '6x²', 'x³'],
          correctAnswer: '6x',
          explanation: 'حسب قاعدة القوة: نضرب الأس في المعامل وننقص من الأس 1 فتصبح 2 × 3x = 6x.',
        },
      ]),
      endsTomorrow
    );
    insChal.run(
      'subject',
      'تحدي الفيزياء · الفيض والحث الكهرومغناطيسي',
      'Physics Challenge · Magnetic Flux & Faraday Law',
      'اختبر دقة فهمك للزاوية θ في حساب الفيض المغناطيسي واتجاه التيار المستحث.',
      'Test your grasp of angle θ in magnetic flux calculations and Lenz Law direction.',
      'Physics',
      'Electromagnetism',
      'التأكد من التمييز بين زاوية السطح والعمودي وفهم قانون لنز.',
      'Distinguish surface vs normal angle and apply Lenz Law correctly.',
      'medium',
      12,
      75,
      'hub_challenge_achiever',
      JSON.stringify([
        {
          id: 'pq1',
          prompt: 'في قانون الفيض المغناطيسي Φ = B·A·cos(θ)، عندما يكون مستوى الملف عمودياً على خطوط المجال فإن قيمة cos(θ) تساوي:',
          options: ['0', '0.5', '1', '-1'],
          correctAnswer: '1',
          explanation: 'عندما يكون الملف عمودياً على المجال يكون العمودي على الملف موازياً للمجال فتكون θ = 0° و cos(0°) = 1 (فيض أقصى).',
        },
        {
          id: 'pq2',
          prompt: 'ماذا يحدد قانون لنز في الحث الكهرومغناطيسي؟',
          options: ['مقدار المقاومة الأومية', 'اتجاه القوة الدافعة والتيار المستحث', 'شدة البطارية الأساسية', 'كتلة السلك'],
          correctAnswer: 'اتجاه القوة الدافعة والتيار المستحث',
          explanation: 'ينص قانون لنز على أن اتجاه التيار المستحث يعاكس التغير في الفيض المسبب له.',
        },
        {
          id: 'pq3',
          prompt: 'وحدة قياس الفيض المغناطيسي في النظام الدولي هي:',
          options: ['تسلا (T)', 'ويبر (Wb)', 'فولت (V)', 'أوم (Ω)'],
          correctAnswer: 'ويبر (Wb)',
          explanation: 'الفيض المغناطيسي يُقاس بوحدة الويبر (Wb = T·m²).',
        },
      ]),
      endsWeek
    );
    insChal.run(
      'team',
      'تحدي الفريق · سباق المعرفة في العلوم والرياضيات',
      'Team Challenge · STEM Knowledge Relay',
      'تحدٍ جماعي يساهم فيه كل عضو بحل مجموعة أسئلة لدعم تقدم الفريق بالكامل.',
      'Collaborative team challenge where every valid member submission moves the squad forward.',
      'Science & Math',
      'Core Problem Solving',
      'تعاون أعضاء الفريق في حل أسئلة متنوعة بدقة.',
      'Collaborate across core STEM questions with verified submissions.',
      'easy',
      10,
      80,
      'hub_team_player',
      JSON.stringify([
        {
          id: 'tq1',
          prompt: 'إذا زادت سرعة حركة المغناطيس داخل ملف لولبي، فإن القوة الدافعة المستحثة:',
          options: ['تقل', 'تزداد', 'تبقى ثابتة', 'تنعدم'],
          correctAnswer: 'تزداد',
          explanation: 'حسب قانون فاراداي تتناسب القوة الدافعة المستحثة طردياً مع معدل تغير الفيض ΔΦ/Δt.',
        },
        {
          id: 'tq2',
          prompt: 'ما قيمة cos(60°)؟',
          options: ['0', '0.5', '√3 / 2', '1'],
          correctAnswer: '0.5',
          explanation: 'جيب تمام الزاوية 60° يساوي 1/2 = 0.5.',
        },
        {
          id: 'tq3',
          prompt: 'أي خوارزمية بحث تتطلب أن تكون المصفوفة مرتبة مسبقاً؟',
          options: ['Linear Search', 'Binary Search', 'Random Scan', 'DFS'],
          correctAnswer: 'Binary Search',
          explanation: 'البحث الثنائي (Binary Search) يقارن بالعنصر الأوسط ويعتمد على ترتيب البيانات.',
        },
      ]),
      endsWeek
    );
  });
  tx();
}


