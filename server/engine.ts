import { db, effectiveRole } from './db.ts';
import { computeLevelFromXp } from './levels.ts';
import { minutesToTime, timeToMinutes } from './validation.ts';
import { invalidateUserOverviewCaches } from './overviewCache.ts';
import { selectJson, first } from './dbJson.ts';
import { computeOverallProgress } from './dashboardProgress.ts';

const SUBJECT_COLORS = ['#6D28D9', '#2563EB', '#0D9488', '#D97706', '#DB2777', '#4F46E5'];

export function todayIso(): string {
  const tz = process.env.APP_TIMEZONE?.trim() || 'Africa/Cairo';
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date());
  }
}

export function addDaysIso(dateIso: string, days: number): string {
  const d = new Date(`${dateIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function createNotification(
  userId: number,
  type: 'task' | 'quiz' | 'missed' | 'goal' | 'quest' | 'achievement' | 'ai',
  titleEn: string,
  titleAr: string,
  messageEn: string,
  messageAr: string,
  linkPage = 'dashboard'
): void {
  const prefs = db.prepare('SELECT * FROM student_preferences WHERE user_id = ?').get(userId) as
    | Record<string, number>
    | undefined;
  if (prefs) {
    if (type === 'task' && !prefs.notify_tasks) return;
    if (type === 'quiz' && !prefs.notify_quizzes) return;
    if (type === 'missed' && !prefs.notify_missed) return;
    if ((type === 'goal' || type === 'quest') && !prefs.notify_goals) return;
    if (type === 'ai' && !prefs.notify_ai) return;
  }
  db.prepare(`
    INSERT INTO notifications (user_id, type, title_en, title_ar, message_en, message_ar, link_page)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(userId, type, titleEn, titleAr, messageEn, messageAr, linkPage);
}

export function awardPoints(
  userId: number,
  amount: number,
  sourceType: string,
  sourceId: number | null,
  reasonEn: string,
  reasonAr: string
): void {
  if (amount <= 0) return;
  db.prepare(`
    INSERT INTO points (user_id, amount, source_type, source_id, reason_en, reason_ar)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(userId, amount, sourceType, sourceId, reasonEn, reasonAr);
}

export function touchStudyStreak(userId: number): { currentStreak: number; longestStreak: number } {
  const today = todayIso();
  const yesterday = addDaysIso(today, -1);
  const row = db.prepare('SELECT * FROM streaks WHERE user_id = ?').get(userId) as
    | { current_streak: number; longest_streak: number; last_study_date: string | null }
    | undefined;

  if (!row) {
    db.prepare('INSERT INTO streaks (user_id, current_streak, longest_streak, last_study_date) VALUES (?, 1, 1, ?)').run(
      userId,
      today
    );
    return { currentStreak: 1, longestStreak: 1 };
  }

  if (row.last_study_date === today) {
    return { currentStreak: row.current_streak, longestStreak: row.longest_streak };
  }

  const nextStreak = row.last_study_date === yesterday ? row.current_streak + 1 : 1;
  const nextLongest = Math.max(row.longest_streak, nextStreak);

  db.prepare('UPDATE streaks SET current_streak = ?, longest_streak = ?, last_study_date = ? WHERE user_id = ?').run(
    nextStreak,
    nextLongest,
    today,
    userId
  );

  return { currentStreak: nextStreak, longestStreak: nextLongest };
}

export function tryUnlockAchievement(
  userId: number,
  code: string,
  titleEn: string,
  titleAr: string,
  descEn: string,
  descAr: string,
  reward: number
): boolean {
  const existing = db.prepare('SELECT id FROM achievements WHERE user_id = ? AND code = ?').get(userId, code);
  if (existing) return false;
  db.prepare(`
    INSERT INTO achievements (user_id, code, title_en, title_ar, description_en, description_ar, points_reward)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(userId, code, titleEn, titleAr, descEn, descAr, reward);
  awardPoints(userId, reward, 'achievement', null, `Achievement unlocked: ${titleEn}`, `تم فتح إنجاز: ${titleAr}`);
  createNotification(
    userId,
    'achievement',
    `Achievement Unlocked: ${titleEn}`,
    `إنجاز جديد: ${titleAr}`,
    descEn,
    descAr,
    'dashboard'
  );
  return true;
}

export function recalculateStudentState(userId: number): { overallProgress: number } {
  const subjects = db
    .prepare('SELECT id, name, progress_percent FROM subjects WHERE user_id = ?')
    .all(userId) as Array<{
    id: number;
    name: string;
    progress_percent: number;
  }>;

  let overallProgress = 0;

  if (subjects.length > 0) {
    const taskRows = db
      .prepare(`
        SELECT subject_id,
               COUNT(*) as total,
               SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed
        FROM tasks
        WHERE user_id = ? AND task_type != 'break' AND subject_id IS NOT NULL
        GROUP BY subject_id
      `)
      .all(userId) as Array<{ subject_id: number; total: number; completed: number }>;

    const quizRows = db
      .prepare(`
        SELECT q.subject_id,
               COUNT(*) as taken,
               COALESCE(AVG(qa.percentage), 0) as avg_score
        FROM quiz_attempts qa
        JOIN quizzes q ON q.id = qa.quiz_id
        WHERE qa.user_id = ? AND q.subject_id IS NOT NULL
        GROUP BY q.subject_id
      `)
      .all(userId) as Array<{ subject_id: number; taken: number; avg_score: number }>;

    const taskMap = new Map(taskRows.map((r) => [r.subject_id, r]));
    const quizMap = new Map(quizRows.map((r) => [r.subject_id, r]));

    // Read the stored progress once and write only what changed. This function runs on
    // many read paths; before, every call rewrote one row per subject even when nothing
    // had moved, which cost a Turso round trip (a write) per subject per page view.
    const storedRows = db
      .prepare('SELECT subject_id, completed_tasks, total_tasks, quizzes_taken, avg_quiz_score, mastery_percent FROM progress WHERE user_id = ?')
      .all(userId) as Array<{
      subject_id: number;
      completed_tasks: number;
      total_tasks: number;
      quizzes_taken: number;
      avg_quiz_score: number;
      mastery_percent: number;
    }>;
    const storedMap = new Map(storedRows.map((r) => [Number(r.subject_id), r]));

    const upsertProgress = db.prepare(`
      INSERT INTO progress (user_id, subject_id, completed_tasks, total_tasks, quizzes_taken, avg_quiz_score, mastery_percent, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(user_id, subject_id) DO UPDATE SET
        completed_tasks = excluded.completed_tasks,
        total_tasks = excluded.total_tasks,
        quizzes_taken = excluded.quizzes_taken,
        avg_quiz_score = excluded.avg_quiz_score,
        mastery_percent = excluded.mastery_percent,
        updated_at = datetime('now')
    `);
    const updateSubjectPct = db.prepare('UPDATE subjects SET progress_percent = ? WHERE id = ? AND user_id = ?');

    let subjectSum = 0;
    const syncTx = db.transaction(() => {
      for (const subj of subjects) {
        const tStat = taskMap.get(subj.id);
        const qStat = quizMap.get(subj.id);
        const totalTasks = Number(tStat?.total || 0);
        const completedTasks = Number(tStat?.completed || 0);
        const taskRate = totalTasks > 0 ? (completedTasks / totalTasks) * 100 : 0;
        const quizzesTaken = Number(qStat?.taken || 0);
        const avgQuiz = Math.round(Number(qStat?.avg_score || 0));

        let mastery = 0;
        if (totalTasks > 0 && quizzesTaken > 0) {
          mastery = Math.round(taskRate * 0.45 + avgQuiz * 0.55);
        } else if (totalTasks > 0) {
          mastery = Math.round(taskRate);
        } else if (quizzesTaken > 0) {
          mastery = avgQuiz;
        }

        const stored = storedMap.get(Number(subj.id));
        const unchanged =
          stored &&
          Number(stored.completed_tasks || 0) === completedTasks &&
          Number(stored.total_tasks || 0) === totalTasks &&
          Number(stored.quizzes_taken || 0) === quizzesTaken &&
          Number(stored.avg_quiz_score || 0) === avgQuiz &&
          Number(stored.mastery_percent || 0) === mastery;
        if (!unchanged) {
          upsertProgress.run(userId, subj.id, completedTasks, totalTasks, quizzesTaken, avgQuiz, mastery);
        }
        if (subj.progress_percent !== mastery) {
          updateSubjectPct.run(mastery, subj.id, userId);
        }
        subjectSum += mastery;
      }
    });
    syncTx();
    overallProgress = Math.round(subjectSum / subjects.length);
  }

  // Fallback / holistic calculation when tasks or quizzes aren't tied to specific subject_ids
  const globalTaskStat = db
    .prepare(
      "SELECT COUNT(*) as total, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed FROM tasks WHERE user_id = ? AND task_type != 'break'"
    )
    .get(userId) as { total: number; completed: number };
  const globalQuizStat = db
    .prepare('SELECT COUNT(*) as taken, COALESCE(AVG(percentage), 0) as avg_score FROM quiz_attempts WHERE user_id = ?')
    .get(userId) as { taken: number; avg_score: number };

  const gTotalTasks = Number(globalTaskStat?.total || 0);
  const gCompletedTasks = Number(globalTaskStat?.completed || 0);
  const gQuizzesTaken = Number(globalQuizStat?.taken || 0);
  const gAvgQuiz = Math.round(Number(globalQuizStat?.avg_score || 0));

  if (overallProgress === 0 && (gCompletedTasks > 0 || gQuizzesTaken > 0)) {
    const taskRate = gTotalTasks > 0 ? (gCompletedTasks / gTotalTasks) * 100 : 0;
    if (gTotalTasks > 0 && gQuizzesTaken > 0) {
      overallProgress = Math.round(taskRate * 0.45 + gAvgQuiz * 0.55);
    } else if (gTotalTasks > 0) {
      overallProgress = Math.round(taskRate);
    } else {
      overallProgress = gAvgQuiz;
    }
  }

  // Evaluate achievements in one batched pass (skip SELECTs for already-unlocked codes)
  const unlockedRows = db
    .prepare('SELECT code FROM achievements WHERE user_id = ?')
    .all(userId) as Array<{ code: string }>;
  const unlockedSet = new Set(unlockedRows.map((r) => r.code));

  const neededCodes = ['first_step', 'streak_3', 'streak_5', 'quiz_master', 'goal_completed', 'quest_completed'];
  if (neededCodes.some((c) => !unlockedSet.has(c))) {
    const metrics = db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM tasks WHERE user_id = ? AND status = 'completed') as completedCount,
          COALESCE((SELECT current_streak FROM streaks WHERE user_id = ?), 0) as currentStreak,
          EXISTS(SELECT 1 FROM quiz_attempts WHERE user_id = ? AND percentage >= 80) as hasHighQuiz,
          EXISTS(SELECT 1 FROM weekly_goals WHERE user_id = ? AND status = 'completed') as hasCompletedGoal,
          EXISTS(SELECT 1 FROM smart_quests WHERE user_id = ? AND status = 'completed') as hasCompletedQuest
      `)
      .get(userId, userId, userId, userId, userId) as {
      completedCount: number;
      currentStreak: number;
      hasHighQuiz: number;
      hasCompletedGoal: number;
      hasCompletedQuest: number;
    };

    if (!unlockedSet.has('first_step') && metrics.completedCount >= 1) {
      tryUnlockAchievement(
        userId,
        'first_step',
        'First Study Step',
        'الخطوة الدراسية الأولى',
        'Completed your first study task.',
        'أتممت أول مهمة دراسية لك.',
        25
      );
    }
    if (!unlockedSet.has('streak_3') && metrics.currentStreak >= 3) {
      tryUnlockAchievement(
        userId,
        'streak_3',
        '3-Day Study Streak',
        'سلسلة دراسة 3 أيام',
        'Studied consistently for 3 consecutive days.',
        'التزمت بالمذاكرة لمدة 3 أيام متتالية.',
        50
      );
    }
    if (!unlockedSet.has('streak_5') && metrics.currentStreak >= 5) {
      tryUnlockAchievement(
        userId,
        'streak_5',
        '5-Day Momentum',
        'زخم 5 أيام متواصلة',
        'Maintained a 5-day active study streak.',
        'حافظت على سلسلة مذاكرة لمدة 5 أيام متتالية.',
        100
      );
    }
    if (!unlockedSet.has('quiz_master') && metrics.hasHighQuiz) {
      tryUnlockAchievement(
        userId,
        'quiz_master',
        'Quiz Master',
        'متفوق الاختبارات',
        'Scored 80% or higher on a Smart Edu quiz.',
        'حققت 80% أو أكثر في أحد اختبارات سمارت إيديو.',
        75
      );
    }
    if (!unlockedSet.has('goal_completed') && metrics.hasCompletedGoal) {
      tryUnlockAchievement(
        userId,
        'goal_completed',
        'Weekly Goal Achiever',
        'محقق الأهداف الأسبوعية',
        'Completed an entire weekly learning goal.',
        'أتممت هدفاً تعليمياً أسبوعياً بالكامل.',
        100
      );
    }
    if (!unlockedSet.has('quest_completed') && metrics.hasCompletedQuest) {
      tryUnlockAchievement(
        userId,
        'quest_completed',
        'Quest Conqueror',
        'بطل المهام الذكية',
        'Completed all 5 missions in a Smart Quest.',
        'أنهيت جميع المهام الخمس في رحلة Smart Quest.',
        150
      );
    }
  }

  invalidateUserOverviewCaches(userId);
  return { overallProgress };
}

export function parseAllowedStudyDays(raw: unknown): number[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  const clean = Array.from(
    new Set(
      list
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6)
    )
  ).sort((a, b) => a - b);
  return clean.length > 0 ? clean : [0, 1, 2, 3, 4, 5, 6];
}

function computeWeeklyCapacity(
  allowedStudyDays: number[],
  availableWindows: string[],
  dailyAvailableMinutes: number,
  commitments: Array<Record<string, unknown>>,
  requiredMinutes: number
): { availableMinutes: number; requiredMinutes: number; fits: boolean; allowedDaysCount: number } {
  const allowedSet = new Set(allowedStudyDays);
  const parsedWindows = availableWindows
    .map((w) => {
      const [ws, we] = String(w).split('-');
      if (!ws || !we) return null;
      const start = timeToMinutes(ws);
      const end = timeToMinutes(we);
      return end > start ? ([start, end] as [number, number]) : null;
    })
    .filter((w): w is [number, number] => w !== null);

  let weeklyAvail = 0;
  for (let dayIdx = 0; dayIdx < 7; dayIdx++) {
    if (!allowedSet.has(dayIdx)) continue;
    if (parsedWindows.length === 0) {
      weeklyAvail += Math.max(30, dailyAvailableMinutes);
      continue;
    }
    const dayComms = commitments
      .filter((c) => Number(c.day_of_week) === dayIdx && Number(c.is_fixed ?? 1) === 1)
      .map((c) => [timeToMinutes(String(c.start_time)), timeToMinutes(String(c.end_time))] as [number, number]);

    let dayOpen = 0;
    for (const [ws, we] of parsedWindows) {
      let winFree = we - ws;
      for (const [cs, ce] of dayComms) {
        const overlap = Math.max(0, Math.min(we, ce) - Math.max(ws, cs));
        winFree = Math.max(0, winFree - overlap);
      }
      dayOpen += winFree;
    }
    weeklyAvail += dayOpen;
  }

  return {
    availableMinutes: Math.round(weeklyAvail),
    requiredMinutes: Math.round(requiredMinutes),
    fits: weeklyAvail >= requiredMinutes,
    allowedDaysCount: allowedStudyDays.length,
  };
}

export function dayOfWeekSatToFri(dateIso: string): number {
  const jsDay = new Date(`${dateIso}T00:00:00Z`).getUTCDay(); // 0=Sun..6=Sat
  return (jsDay + 1) % 7; // 0=Sat, 1=Sun, 2=Mon, 3=Tue, 4=Wed, 5=Thu, 6=Fri
}

export function getSatToFriWeekStart(refDateIso = todayIso(), weekOffset = 0): string {
  const satIndex = dayOfWeekSatToFri(refDateIso);
  return addDaysIso(refDateIso, -satIndex + weekOffset * 7);
}

export function findFreeSlotForUser(
  userId: number,
  preferredDate: string,
  durationMinutes: number,
  options?: { maxDailyStudyMinutes?: number; avoidDates?: string[]; ignoreAllowedDays?: boolean }
): { date: string; startTime: string; endTime: string } {
  const profile = db
    .prepare('SELECT available_windows_json, daily_available_minutes, allowed_study_days_json FROM student_profiles WHERE user_id = ?')
    .get(userId) as
    | { available_windows_json: string; daily_available_minutes: number; allowed_study_days_json?: string }
    | undefined;

  let windows: string[] = ['16:00-18:30', '19:30-22:00'];
  try {
    const parsed = JSON.parse(profile?.available_windows_json || '[]');
    if (Array.isArray(parsed) && parsed.length > 0) windows = parsed;
  } catch {
    // fallback
  }

  const allowedSet = new Set(parseAllowedStudyDays(profile?.allowed_study_days_json));
  const dailyCap = options?.maxDailyStudyMinutes || Math.max(120, Number(profile?.daily_available_minutes || 180));
  const avoidSet = new Set(options?.avoidDates || []);

  const allCommitments = db
    .prepare('SELECT day_of_week, start_time, end_time, is_fixed FROM weekly_commitments WHERE user_id = ? AND is_fixed = 1')
    .all(userId) as Array<{ day_of_week: number; start_time: string; end_time: string; is_fixed: number }>;

  for (let offset = 0; offset < 14; offset++) {
    const date = addDaysIso(preferredDate, offset);
    if (avoidSet.has(date)) continue;

    const satFriDay = dayOfWeekSatToFri(date);
    if (!options?.ignoreAllowedDays && !allowedSet.has(satFriDay)) continue;

    const dayTasks = db
      .prepare(
        "SELECT start_time, end_time, duration_minutes, task_type FROM tasks WHERE user_id = ? AND scheduled_date = ? AND status NOT IN ('missed', 'postponed', 'rescheduled') ORDER BY start_time ASC"
      )
      .all(userId, date) as Array<{ start_time: string; end_time: string; duration_minutes: number; task_type: string }>;

    const scheduledStudyMins = dayTasks
      .filter((t) => !['break', 'family', 'entertainment', 'personal'].includes(t.task_type))
      .reduce((sum, t) => sum + Number(t.duration_minutes || 0), 0);

    // Avoid overloading a single day if there are later days available
    if (offset < 10 && scheduledStudyMins + durationMinutes > dailyCap) {
      continue;
    }

    const dayCommitments = allCommitments.filter((c) => c.day_of_week === satFriDay);
    const occupied = [
      ...dayTasks.map((t) => [timeToMinutes(t.start_time), timeToMinutes(t.end_time)]),
      ...dayCommitments.map((c) => [timeToMinutes(c.start_time), timeToMinutes(c.end_time)]),
    ];

    for (const win of windows) {
      const [wStartStr, wEndStr] = win.split('-');
      if (!wStartStr || !wEndStr) continue;
      let cursor = timeToMinutes(wStartStr);
      const wEnd = timeToMinutes(wEndStr);

      while (cursor + durationMinutes <= wEnd) {
        const candidateEnd = cursor + durationMinutes;
        const overlaps = occupied.some(([oStart, oEnd]) => cursor < oEnd && candidateEnd > oStart);
        if (!overlaps) {
          return {
            date,
            startTime: minutesToTime(cursor),
            endTime: minutesToTime(candidateEnd),
          };
        }
        cursor += 15;
      }
    }
  }

  // Fallback scan without daily cap so student still receives a valid non-overlapping time on an allowed day
  for (let offset = 0; offset < 14; offset++) {
    const date = addDaysIso(preferredDate, offset);
    const satFriDay = dayOfWeekSatToFri(date);
    if (!options?.ignoreAllowedDays && !allowedSet.has(satFriDay)) continue;

    const dayTasks = db
      .prepare(
        "SELECT start_time, end_time FROM tasks WHERE user_id = ? AND scheduled_date = ? AND status NOT IN ('missed', 'postponed', 'rescheduled')"
      )
      .all(userId, date) as Array<{ start_time: string; end_time: string }>;
    const dayCommitments = allCommitments.filter((c) => c.day_of_week === satFriDay);
    const occupied = [
      ...dayTasks.map((t) => [timeToMinutes(t.start_time), timeToMinutes(t.end_time)]),
      ...dayCommitments.map((c) => [timeToMinutes(c.start_time), timeToMinutes(c.end_time)]),
    ];

    let cursor = 15 * 60;
    const limit = 22 * 60;
    while (cursor + durationMinutes <= limit) {
      const candidateEnd = cursor + durationMinutes;
      const overlaps = occupied.some(([oStart, oEnd]) => cursor < oEnd && candidateEnd > oStart);
      if (!overlaps) {
        return { date, startTime: minutesToTime(cursor), endTime: minutesToTime(candidateEnd) };
      }
      cursor += 15;
    }
  }

  let fallbackDate = addDaysIso(preferredDate, 1);
  for (let offset = 0; offset < 7; offset++) {
    const cand = addDaysIso(preferredDate, offset);
    if (options?.ignoreAllowedDays || allowedSet.has(dayOfWeekSatToFri(cand))) {
      fallbackDate = cand;
      break;
    }
  }
  return {
    date: fallbackDate,
    startTime: '16:00',
    endTime: minutesToTime(16 * 60 + durationMinutes),
  };
}

export function createStudyTaskSafe(
  userId: number,
  input: {
    title: string;
    description?: string;
    subjectId?: number | null;
    weeklyGoalId?: number | null;
    questMissionId?: number | null;
    materialId?: number | null;
    unitId?: number | null;
    quizId?: number | null;
    projectId?: number | null;
    inboxItemId?: number | null;
    scheduledDate: string;
    startTime?: string;
    endTime?: string;
    durationMinutes?: number;
    taskType?: string;
    category?: string;
    isFixed?: boolean;
    deadline?: string | null;
    priority?: string;
    source?: string;
  }
): { ok: boolean; task?: Record<string, unknown>; errorEn?: string; errorAr?: string } {
  const duration = input.durationMinutes || 30;
  let scheduledDate = input.scheduledDate;
  let startTime = input.startTime;
  let endTime = input.endTime;

  if (!startTime || !endTime) {
    const slot = findFreeSlotForUser(userId, scheduledDate, duration);
    scheduledDate = slot.date;
    startTime = slot.startTime;
    endTime = slot.endTime;
  } else {
    const newS = timeToMinutes(startTime);
    const newE = timeToMinutes(endTime);
    const existing = db
      .prepare(
        "SELECT id, title, start_time, end_time FROM tasks WHERE user_id = ? AND scheduled_date = ? AND status NOT IN ('missed', 'postponed', 'rescheduled')"
      )
      .all(userId, scheduledDate) as Array<{ id: number; title: string; start_time: string; end_time: string }>;

    const conflict = existing.find((t) => {
      const s = timeToMinutes(t.start_time);
      const e = timeToMinutes(t.end_time);
      return newS < e && newE > s;
    });

    if (conflict) {
      return {
        ok: false,
        errorEn: `Time conflict with "${conflict.title}" (${conflict.start_time}–${conflict.end_time}).`,
        errorAr: `فيه تعارض في المواعيد مع "${conflict.title}" (${conflict.start_time}–${conflict.end_time}).`,
      };
    }

    // Check fixed commitments on that weekday unless this task itself is a break/personal override explicitly confirmed
    const satFriDay = dayOfWeekSatToFri(scheduledDate);
    const fixedComms = db
      .prepare('SELECT id, title, start_time, end_time FROM weekly_commitments WHERE user_id = ? AND day_of_week = ? AND is_fixed = 1')
      .all(userId, satFriDay) as Array<{ id: number; title: string; start_time: string; end_time: string }>;

    const fixedConflict = fixedComms.find((c) => {
      const s = timeToMinutes(c.start_time);
      const e = timeToMinutes(c.end_time);
      return newS < e && newE > s;
    });
    if (fixedConflict && !input.isFixed) {
      return {
        ok: false,
        errorEn: `Overlaps with fixed commitment "${fixedConflict.title}" (${fixedConflict.start_time}–${fixedConflict.end_time}).`,
        errorAr: `الوقت ده متعارض مع التزام ثابت "${fixedConflict.title}" (${fixedConflict.start_time}–${fixedConflict.end_time}).`,
      };
    }
  }

  let plan = db.prepare('SELECT id FROM study_plans WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(userId) as
    | { id: number }
    | undefined;
  if (!plan) {
    const pRes = db
      .prepare('INSERT INTO study_plans (user_id, title, week_start) VALUES (?, ?, ?)')
      .run(userId, 'خطتي الدراسية الأسبوعية', getSatToFriWeekStart());
    plan = { id: Number(pRes.lastInsertRowid) };
  }

  const finalDuration = Math.max(5, timeToMinutes(endTime) - timeToMinutes(startTime));
  const resolvedCategory = input.category || input.taskType || 'study';
  const res = db
    .prepare(`
      INSERT INTO tasks (
        user_id, study_plan_id, subject_id, weekly_goal_id, quest_mission_id, material_id, unit_id, quiz_id,
        project_id, inbox_item_id, title, description, scheduled_date, start_time, end_time, duration_minutes,
        task_type, category, is_fixed, deadline, priority, source
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      userId,
      plan.id,
      input.subjectId || null,
      input.weeklyGoalId || null,
      input.questMissionId || null,
      input.materialId || null,
      input.unitId || null,
      input.quizId || null,
      input.projectId || null,
      input.inboxItemId || null,
      input.title,
      input.description || '',
      scheduledDate,
      startTime,
      endTime,
      finalDuration,
      input.taskType || 'study',
      resolvedCategory,
      input.isFixed ? 1 : 0,
      input.deadline || null,
      input.priority || 'medium',
      input.source || 'manual'
    );

  const created = db.prepare('SELECT * FROM tasks WHERE id = ?').get(Number(res.lastInsertRowid)) as Record<
    string,
    unknown
  >;
  recalculateStudentState(userId);
  return { ok: true, task: created };
}

export function completeTaskWorkflow(
  userId: number,
  taskId: number
): {
  ok: boolean;
  errorEn?: string;
  errorAr?: string;
  buddyMessageEn?: string;
  buddyMessageAr?: string;
  pointsAwarded?: number;
} {
  const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(taskId, userId) as
    | Record<string, unknown>
    | undefined;

  if (!task) {
    return { ok: false, errorEn: 'Task not found.', errorAr: 'المهمة غير موجودة.' };
  }
  if (task.status === 'completed') {
    return { ok: false, errorEn: 'Task is already completed.', errorAr: 'تم إتمام هذه المهمة بالفعل.' };
  }

  let pointsAwarded = task.task_type === 'break' ? 5 : 25;
  let goalCompletedNow = false;
  let questCompletedNow = false;

  const tx = db.transaction(() => {
    const nowIso = new Date().toISOString();
    db.prepare("UPDATE tasks SET status = 'completed', completed_at = ? WHERE id = ? AND user_id = ?").run(
      nowIso,
      taskId,
      userId
    );

    const profile = db.prepare('SELECT mind_state FROM student_profiles WHERE user_id = ?').get(userId) as
      | { mind_state: string }
      | undefined;
    db.prepare(`
      INSERT INTO study_sessions (user_id, task_id, subject_id, ended_at, duration_minutes, mind_state)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      userId,
      taskId,
      task.subject_id || null,
      nowIso,
      task.duration_minutes || 20,
      profile?.mind_state || 'focused'
    );

    awardPoints(
      userId,
      pointsAwarded,
      'task',
      taskId,
      `Completed task: ${task.title}`,
      `تم إتمام المهمة: ${task.title}`
    );

    // Update linked Weekly Goal, or auto-credit active Weekly Goal for study tasks
    const targetGoalId =
      task.weekly_goal_id ||
      (task.task_type !== 'break'
        ? (
            db
              .prepare("SELECT id FROM weekly_goals WHERE user_id = ? AND status = 'active' ORDER BY id DESC LIMIT 1")
              .get(userId) as { id: number } | undefined
          )?.id || null
        : null);

    if (targetGoalId) {
      const goal = db
        .prepare('SELECT * FROM weekly_goals WHERE id = ? AND user_id = ?')
        .get(targetGoalId, userId) as
        | { id: number; title: string; target_count: number; completed_count: number; status: string }
        | undefined;
      if (goal) {
        const nextCompleted = Math.min(goal.target_count, goal.completed_count + 1);
        const nextStatus = nextCompleted >= goal.target_count ? 'completed' : 'active';
        db.prepare('UPDATE weekly_goals SET completed_count = ?, status = ? WHERE id = ?').run(
          nextCompleted,
          nextStatus,
          goal.id
        );
        if (nextStatus === 'completed' && goal.status !== 'completed') {
          goalCompletedNow = true;
          pointsAwarded += 50;
          awardPoints(
            userId,
            50,
            'goal',
            goal.id,
            `Weekly goal achieved: ${goal.title}`,
            `تم تحقيق الهدف الأسبوعي: ${goal.title}`
          );
          createNotification(
            userId,
            'goal',
            'Weekly Goal Completed!',
            'تم إكمال الهدف الأسبوعي!',
            `You completed "${goal.title}" and earned +50 bonus points.`,
            `لقد أتممت "${goal.title}" وحصلت على 50 نقطة إضافية.`,
            'quests'
          );
        }
      }
    }

    // Advance Smart Quest Mission if linked
    if (task.quest_mission_id) {
      const mission = db
        .prepare('SELECT * FROM quest_missions WHERE id = ? AND user_id = ?')
        .get(task.quest_mission_id, userId) as
        | { id: number; quest_id: number; step_order: number; xp_reward: number; status: string }
        | undefined;

      if (mission && mission.status !== 'completed') {
        db.prepare("UPDATE quest_missions SET status = 'completed', completed_at = ? WHERE id = ?").run(
          nowIso,
          mission.id
        );
        pointsAwarded += mission.xp_reward;
        awardPoints(
          userId,
          mission.xp_reward,
          'quest_mission',
          mission.id,
          'Completed Smart Quest mission',
          'تم إتمام مهمة في Smart Quest'
        );

        const nextMission = db
          .prepare("SELECT id FROM quest_missions WHERE quest_id = ? AND step_order > ? AND status = 'locked' ORDER BY step_order ASC LIMIT 1")
          .get(mission.quest_id, mission.step_order) as { id: number } | undefined;

        if (nextMission) {
          db.prepare("UPDATE quest_missions SET status = 'active' WHERE id = ?").run(nextMission.id);
        } else {
          const remaining = db
            .prepare("SELECT COUNT(*) as c FROM quest_missions WHERE quest_id = ? AND status != 'completed'")
            .get(mission.quest_id) as { c: number };
          if (remaining.c === 0) {
            questCompletedNow = true;
            const quest = db
              .prepare('SELECT title, xp_reward FROM smart_quests WHERE id = ?')
              .get(mission.quest_id) as { title: string; xp_reward: number };
            db.prepare("UPDATE smart_quests SET status = 'completed' WHERE id = ?").run(mission.quest_id);
            pointsAwarded += quest.xp_reward;
            awardPoints(
              userId,
              quest.xp_reward,
              'quest',
              mission.quest_id,
              `Smart Quest completed: ${quest.title}`,
              `إتمام رحلة Smart Quest: ${quest.title}`
            );
            createNotification(
              userId,
              'quest',
              'Smart Quest Completed!',
              'إتمام رحلة Smart Quest!',
              `You conquered "${quest.title}" (+${quest.xp_reward} pts).`,
              `لقد أكملت "${quest.title}" (+${quest.xp_reward} نقطة).`,
              'quests'
            );
          }
        }
      }
    }

    touchStudyStreak(userId);
    recalculateStudentState(userId);
  });

  tx();

  let buddyMessageEn = 'Great job! One step closer to your weekly goal.';
  let buddyMessageAr = 'عمل رائع! خطوة جديدة نحو هدفك الأسبوعي.';
  if (questCompletedNow) {
    buddyMessageEn = 'Quest complete! You mastered every milestone in this journey.';
    buddyMessageAr = 'تم إكمال الرحلة! لقد أتقنت جميع المراحل بنجاح.';
  } else if (goalCompletedNow) {
    buddyMessageEn = 'Weekly goal completed! Your consistency is paying off.';
    buddyMessageAr = 'تم تحقيق الهدف الأسبوعي! التزامك يصنع الفارق.';
  }

  return { ok: true, buddyMessageEn, buddyMessageAr, pointsAwarded };
}

export function adaptStudyPlanWorkflow(
  userId: number,
  reason: 'missed_tasks' | 'need_break' | 'rebalance' = 'rebalance'
): { movedCount: number; messageEn: string; messageAr: string } {
  const today = todayIso();
  let movedCount = 0;

  const tx = db.transaction(() => {
    if (reason === 'need_break') {
      // Find next pending task today and insert a 10-minute rest block, pushing conflicting tasks forward
      const nextTask = db
        .prepare("SELECT * FROM tasks WHERE user_id = ? AND scheduled_date = ? AND status IN ('pending','in_progress') ORDER BY start_time ASC LIMIT 1")
        .get(userId, today) as Record<string, unknown> | undefined;

      if (nextTask) {
        const startMins = timeToMinutes(String(nextTask.start_time));
        const breakStart = minutesToTime(startMins);
        const breakEnd = minutesToTime(startMins + 10);
        const shiftedSlot = findFreeSlotForUser(userId, today, Number(nextTask.duration_minutes) || 25);

        db.prepare("UPDATE tasks SET scheduled_date = ?, start_time = ?, end_time = ?, source = 'adaptive' WHERE id = ?").run(
          shiftedSlot.date,
          shiftedSlot.startTime,
          shiftedSlot.endTime,
          nextTask.id
        );

        db.prepare(`
          INSERT INTO tasks (user_id, study_plan_id, title, description, scheduled_date, start_time, end_time, duration_minutes, task_type, status, priority, source)
          VALUES (?, ?, 'Mindful Rest Break', 'Short recharge break triggered from Mind Space', ?, ?, ?, 10, 'break', 'pending', 'low', 'adaptive')
        `).run(userId, nextTask.study_plan_id || null, today, breakStart, breakEnd);
        movedCount = 1;
      }
    }

    // Redistribute missed tasks or overdue pending tasks (scheduled_date < today)
    const overdueOrMissed = db
      .prepare(`
        SELECT * FROM tasks
        WHERE user_id = ?
          AND (status = 'missed' OR (status = 'pending' AND scheduled_date < ?))
          AND task_type != 'break'
        ORDER BY priority DESC, scheduled_date ASC
      `)
      .all(userId, today) as Array<Record<string, unknown>>;

    for (const t of overdueOrMissed) {
      const slot = findFreeSlotForUser(userId, today, Number(t.duration_minutes) || 25);
      db.prepare(`
        UPDATE tasks
        SET scheduled_date = ?, start_time = ?, end_time = ?, status = 'pending', source = 'adaptive'
        WHERE id = ? AND user_id = ?
      `).run(slot.date, slot.startTime, slot.endTime, t.id, userId);
      movedCount += 1;
    }

    if (movedCount > 0) {
      db.prepare("UPDATE study_plans SET adaptive_notes = ?, updated_at = datetime('now') WHERE user_id = ?").run(
        `Adaptive planner redistributed ${movedCount} task(s) on ${today}.`,
        userId
      );
      createNotification(
        userId,
        'task',
        'Study Plan Adapted',
        'تم تعديل خطة المذاكرة بذكاء',
        `${movedCount} task(s) were redistributed to open study windows without overload.`,
        `تمت إعادة توزيع ${movedCount} مهمة على الفترات المتاحة دون ضغط.`,
        'study-plan'
      );
    }
  });

  tx();

  return {
    movedCount,
    messageEn:
      movedCount > 0
        ? `Redistributed ${movedCount} task(s) into open study slots without overload.`
        : 'Your study plan is already balanced with no missed or overdue tasks.',
    messageAr:
      movedCount > 0
        ? `تمت إعادة توزيع ${movedCount} مهمة في الأوقات المتاحة بدون تكديس.`
        : 'خطتك الدراسية متوازنة حالياً ولا توجد مهام متأخرة.',
  };
}

export function initializeStudentOnboarding(
  userId: number,
  payload: {
    educationalSystemId: number;
    gradeId: number;
    preferredLanguage: 'en' | 'ar';
    studyStyle: string;
    dailyAvailableMinutes: number;
    availableWindows: string[];
    unavailableWindows: string[];
    personalActivities: string[];
    subjects: Array<{ name: string; nameAr?: string }>;
    weeklyGoalTitle: string;
    upcomingExam?: { subject: string; title: string; date: string } | null;
    skipStudyPlanCreation?: boolean;
    specialty?: string;
    dayMode?: string;
    thanawiyaStream?: string;
    targetScoreGoal?: number;
    targetScoreTotal?: number;
    targetCollege?: string;
  }
): void {
  const today = todayIso();
  const weekEnd = addDaysIso(today, 6);

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE student_profiles
      SET educational_system_id = ?,
          grade_id = ?,
          preferred_language = ?,
          study_style = ?,
          specialty = COALESCE(?, specialty),
          day_mode = COALESCE(?, day_mode),
          thanawiya_stream = COALESCE(?, thanawiya_stream),
          target_score_goal = COALESCE(?, target_score_goal),
          target_score_total = COALESCE(?, target_score_total),
          target_college = COALESCE(?, target_college),
          onboarding_completed = 1,
          study_plan_created = CASE WHEN ? = 1 THEN study_plan_created ELSE 1 END,
          daily_available_minutes = ?,
          available_windows_json = ?,
          unavailable_windows_json = ?,
          personal_activities_json = ?,
          upcoming_exams_json = ?
      WHERE user_id = ?
    `).run(
      payload.educationalSystemId,
      payload.gradeId,
      payload.preferredLanguage,
      payload.studyStyle,
      payload.specialty || null,
      payload.dayMode || null,
      payload.thanawiyaStream || null,
      payload.targetScoreGoal || null,
      payload.targetScoreTotal || null,
      payload.targetCollege !== undefined ? payload.targetCollege : null,
      payload.skipStudyPlanCreation ? 1 : 0,
      payload.dailyAvailableMinutes,
      JSON.stringify(payload.availableWindows),
      JSON.stringify(payload.unavailableWindows),
      JSON.stringify(payload.personalActivities),
      JSON.stringify(payload.upcomingExam ? [payload.upcomingExam] : []),
      userId
    );

    const existingSubjs = db
      .prepare('SELECT id, LOWER(name) as lname FROM subjects WHERE user_id = ?')
      .all(userId) as Array<{ id: number; lname: string }>;
    const existingSet = new Set(existingSubjs.map((r) => r.lname));

    const createdSubjectIds: number[] = existingSubjs.map((r) => r.id);
    payload.subjects.forEach((s, idx) => {
      if (existingSet.has(s.name.toLowerCase())) return;
      const res = db
        .prepare('INSERT INTO subjects (user_id, name, name_ar, color, target_hours_weekly) VALUES (?, ?, ?, ?, ?)')
        .run(userId, s.name, s.nameAr || s.name, SUBJECT_COLORS[(createdSubjectIds.length + idx) % SUBJECT_COLORS.length], 4);
      const sId = Number(res.lastInsertRowid);
      createdSubjectIds.push(sId);
      existingSet.add(s.name.toLowerCase());

      const curRes = db
        .prepare('INSERT INTO curricula (subject_id, user_id, title, description) VALUES (?, ?, ?, ?)')
        .run(sId, userId, `${s.name} Core Curriculum`, `Personalized syllabus for ${s.name}`);
      const curId = Number(curRes.lastInsertRowid);
      db.prepare(
        'INSERT INTO curriculum_topics (curriculum_id, subject_id, user_id, title, order_index) VALUES (?, ?, ?, ?, 1)'
      ).run(curId, sId, userId, `${s.name} Foundations`);
    });

    const primarySubjectId = createdSubjectIds[0] || null;
    const primarySubjectName = payload.subjects[0]?.name || 'Core Subject';

    // Create Weekly Goal + Smart Quest
    const goalRes = db
      .prepare(`
        INSERT INTO weekly_goals (user_id, subject_id, title, description, target_count, completed_count, status, week_start, week_end)
        VALUES (?, ?, ?, ?, 5, 0, 'active', ?, ?)
      `)
      .run(
        userId,
        primarySubjectId,
        payload.weeklyGoalTitle,
        `Personalized weekly target set during onboarding.`,
        today,
        weekEnd
      );
    const goalId = Number(goalRes.lastInsertRowid);

    const questRes = db
      .prepare(`
        INSERT INTO smart_quests (user_id, weekly_goal_id, subject_id, title, description, xp_reward, status)
        VALUES (?, ?, ?, ?, ?, 300, 'active')
      `)
      .run(
        userId,
        goalId,
        primarySubjectId,
        `Quest: ${payload.weeklyGoalTitle}`,
        `5-stage mastery journey connected to your weekly goal.`
      );
    const questId = Number(questRes.lastInsertRowid);

    const missions = [
      { order: 1, type: 'concepts', title: `Review ${primarySubjectName} Concepts`, desc: 'Build conceptual clarity first', xp: 50, status: 'active' },
      { order: 2, type: 'practice', title: `Guided Practice`, desc: 'Apply concepts to core exercises', xp: 60, status: 'locked' },
      { order: 3, type: 'quiz', title: `Diagnostic Quiz`, desc: 'Test mastery with AI questions', xp: 70, status: 'locked' },
      { order: 4, type: 'review', title: `Review Mistakes`, desc: 'Close weak spots identified by quiz', xp: 60, status: 'locked' },
      { order: 5, type: 'challenge', title: `Final Challenge`, desc: 'Complete weekly milestone test', xp: 100, status: 'locked' },
    ];

    const mIns = db.prepare(`
      INSERT INTO quest_missions (quest_id, user_id, step_order, mission_type, title, description, xp_reward, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const mission1Id = Number(
      mIns.run(questId, userId, missions[0].order, missions[0].type, missions[0].title, missions[0].desc, missions[0].xp, missions[0].status).lastInsertRowid
    );
    for (let i = 1; i < missions.length; i++) {
      const m = missions[i];
      mIns.run(questId, userId, m.order, m.type, m.title, m.desc, m.xp, m.status);
    }

    if (!payload.skipStudyPlanCreation) {
      // Create initial Study Plan & schedule tasks inside available windows
      const planRes = db
        .prepare('INSERT INTO study_plans (user_id, title, week_start, adaptive_notes) VALUES (?, ?, ?, ?)')
        .run(userId, 'Weekly Personalized Study Plan', today, 'Generated from your onboarding schedule & study style.');
      const planId = Number(planRes.lastInsertRowid);

      createStudyTaskSafe(userId, {
        title: `Review ${primarySubjectName} Core Concepts`,
        description: `Quest Mission 1 · ${payload.studyStyle} focus`,
        subjectId: primarySubjectId,
        weeklyGoalId: goalId,
        questMissionId: mission1Id,
        scheduledDate: today,
        durationMinutes: 25,
        taskType: 'review',
        priority: 'high',
        source: 'onboarding',
      });

      if (createdSubjectIds[1]) {
        const secondName = payload.subjects[1]?.name || 'Second Subject';
        createStudyTaskSafe(userId, {
          title: `${secondName} Active Practice`,
          description: 'Build momentum on your second focus subject',
          subjectId: createdSubjectIds[1],
          scheduledDate: today,
          durationMinutes: 30,
          taskType: 'study',
          priority: 'medium',
          source: 'onboarding',
        });
      }

      if (payload.upcomingExam?.title && payload.upcomingExam?.date) {
        createStudyTaskSafe(userId, {
          title: `Exam Prep: ${payload.upcomingExam.title}`,
          description: `Preparation session for ${payload.upcomingExam.subject} exam on ${payload.upcomingExam.date}`,
          subjectId: primarySubjectId,
          scheduledDate: addDaysIso(today, 1),
          durationMinutes: 35,
          taskType: 'review',
          priority: 'high',
          source: 'onboarding',
        });
      }

      createNotification(
        userId,
        'goal',
        'Your Smart Study Plan Is Ready',
        'جدولك الأسبوعي جاهز! يلا نشوف هتعمل إيه الأسبوع ده.',
        `We scheduled your first tasks and launched "${payload.weeklyGoalTitle}".`,
        `جدولك جاهز وبدأنا هدف "${payload.weeklyGoalTitle}".`,
        'study-plan'
      );

      void planId;
    }
    recalculateStudentState(userId);
  });

  tx();
}

export function getTrackStarterSubjects(
  systemCode: string,
  specialty?: string | null,
  thanawiyaStream?: string | null
): Array<{ name: string; nameAr: string }> {
  if (systemCode === 'applied_tech') {
    const spec = specialty || 'programming_ai';
    if (spec === 'plc_electrical') {
      return [
        { name: 'PLC Programming', nameAr: 'برمجة PLC' },
        { name: 'Electrical Circuits', nameAr: 'دوائر كهربية وتحكم' },
        { name: 'Industrial Safety', nameAr: 'السلامة المهنية' },
        { name: 'Applied Math', nameAr: 'رياضيات تطبيقية' },
      ];
    }
    if (spec === 'mechatronics') {
      return [
        { name: 'Sensors & Actuators', nameAr: 'حساسات ومحركات' },
        { name: 'Pneumatics', nameAr: 'نيوماتيك وهيدروليك' },
        { name: 'CAD Blueprints', nameAr: 'رسم هندسي CAD' },
        { name: 'Applied Physics', nameAr: 'فيزياء تطبيقية' },
      ];
    }
    if (spec === 'networks_telecom') {
      return [
        { name: 'Routing & Switching', nameAr: 'شبكات وتوجيه' },
        { name: 'Cybersecurity Basics', nameAr: 'أمن شبكات' },
        { name: 'Telecom Infrastructure', nameAr: 'اتصالات وكابلات' },
        { name: 'English', nameAr: 'لغة إنجليزية' },
      ];
    }
    if (spec === 'renewable_energy') {
      return [
        { name: 'Solar PV Systems', nameAr: 'أنظمة الطاقة الشمسية' },
        { name: 'Power Electronics', nameAr: 'إلكترونيات القوى' },
        { name: 'Energy Efficiency', nameAr: 'كفاءة الطاقة' },
        { name: 'Applied Math', nameAr: 'رياضيات تطبيقية' },
      ];
    }
    return [
      { name: 'Programming & AI', nameAr: 'البرمجة والذكاء الاصطناعي' },
      { name: 'Databases & Networks', nameAr: 'قواعد البيانات والشبكات' },
      { name: 'Industrial Safety', nameAr: 'السلامة المهنية' },
      { name: 'Applied Math', nameAr: 'رياضيات تطبيقية' },
    ];
  }

  if (systemCode === 'thanawiya') {
    if (thanawiyaStream === 'literary') {
      return [
        { name: 'Arabic', nameAr: 'اللغة العربية' },
        { name: 'English', nameAr: 'اللغة الإنجليزية' },
        { name: 'History', nameAr: 'التاريخ' },
        { name: 'Geography', nameAr: 'الجغرافيا' },
      ];
    }
    if (thanawiyaStream === 'science_math') {
      return [
        { name: 'Arabic', nameAr: 'اللغة العربية' },
        { name: 'English', nameAr: 'اللغة الإنجليزية' },
        { name: 'Physics', nameAr: 'الفيزياء' },
        { name: 'Mathematics', nameAr: 'الرياضيات' },
      ];
    }
    return [
      { name: 'Arabic', nameAr: 'اللغة العربية' },
      { name: 'English', nameAr: 'اللغة الإنجليزية' },
      { name: 'Physics', nameAr: 'الفيزياء' },
      { name: 'Chemistry', nameAr: 'الكيمياء' },
      { name: 'Biology', nameAr: 'الأحياء' },
    ];
  }

  return [
    { name: 'Mathematics', nameAr: 'الرياضيات' },
    { name: 'Physics', nameAr: 'الفيزياء' },
    { name: 'Chemistry', nameAr: 'الكيمياء' },
    { name: 'English', nameAr: 'اللغة الإنجليزية' },
  ];
}

export function reseedSubjectsForSystemChange(
  userId: number,
  systemCode: string,
  specialty?: string | null,
  thanawiyaStream?: string | null
): void {
  const starterSubjects = getTrackStarterSubjects(systemCode, specialty, thanawiyaStream);
  const tx = db.transaction(() => {
    db.prepare("UPDATE subjects SET is_archived = 1, updated_at = datetime('now') WHERE user_id = ?").run(userId);
    const existingRows = db
      .prepare('SELECT id, LOWER(name) as lname FROM subjects WHERE user_id = ?')
      .all(userId) as Array<{ id: number; lname: string }>;
    const byName = new Map(existingRows.map((r) => [r.lname, r.id]));

    starterSubjects.forEach((s, idx) => {
      const existingId = byName.get(s.name.toLowerCase());
      if (existingId) {
        db.prepare("UPDATE subjects SET is_archived = 0, name_ar = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?").run(
          s.nameAr,
          existingId,
          userId
        );
        return;
      }
      const res = db
        .prepare('INSERT INTO subjects (user_id, name, name_ar, color, target_hours_weekly) VALUES (?, ?, ?, ?, ?)')
        .run(userId, s.name, s.nameAr, SUBJECT_COLORS[idx % SUBJECT_COLORS.length], 4);
      const sId = Number(res.lastInsertRowid);
      const curRes = db
        .prepare('INSERT INTO curricula (subject_id, user_id, title, description) VALUES (?, ?, ?, ?)')
        .run(sId, userId, `${s.name} Core Curriculum`, `Personalized syllabus for ${s.name}`);
      const curId = Number(curRes.lastInsertRowid);
      db.prepare(
        'INSERT INTO curriculum_topics (curriculum_id, subject_id, user_id, title, order_index) VALUES (?, ?, ?, ?, 1)'
      ).run(curId, sId, userId, `${s.name} Foundations`);
    });
  });
  tx();
}

export function getDashboardSnapshot(userId: number) {
  const today = todayIso();

  // One statement, one round trip: every list plus the scalar counters.
  const data = selectJson([
    {
      key: 'user',
      sql: 'SELECT id, email, full_name, role, created_at FROM users WHERE id = ?',
      params: [userId],
      columns: ['id', 'email', 'full_name', 'role', 'created_at'],
    },
    {
      key: 'profile',
      sql: `
        SELECT sp.*, es.code as system_code, es.name_en as system_name_en, es.name_ar as system_name_ar,
               g.code as grade_code, g.name_en as grade_name_en, g.name_ar as grade_name_ar,
               ast.name_ar as ats_school_name, ast.provisional as ats_provisional, asp.name_ar as ats_specialization_name
        FROM student_profiles sp
        LEFT JOIN educational_systems es ON es.id = sp.educational_system_id
        LEFT JOIN grades g ON g.id = sp.grade_id
        LEFT JOIN ats_school_types ast ON ast.id = sp.ats_school_type_id
        LEFT JOIN ats_specializations asp ON asp.id = sp.ats_specialization_id
        WHERE sp.user_id = ?
      `,
      params: [userId],
      table: 'student_profiles',
      extraColumns: ['system_code', 'system_name_en', 'system_name_ar', 'grade_code', 'grade_name_en', 'grade_name_ar', 'ats_school_name', 'ats_provisional', 'ats_specialization_name'],
    },
    {
      key: 'subjects',
      sql: `
        SELECT s.*, COALESCE(p.completed_tasks, 0) as completed_tasks,
               COALESCE(p.total_tasks, 0) as total_tasks,
               COALESCE(p.quizzes_taken, 0) as quizzes_taken,
               COALESCE(p.avg_quiz_score, 0) as avg_quiz_score
        FROM subjects s
        LEFT JOIN progress p ON p.subject_id = s.id AND p.user_id = s.user_id
        WHERE s.user_id = ? AND COALESCE(s.is_archived, 0) = 0
        ORDER BY s.id ASC
      `,
      params: [userId],
      table: 'subjects',
      extraColumns: ['completed_tasks', 'total_tasks', 'quizzes_taken', 'avg_quiz_score'],
    },
    {
      key: 'todayTasks',
      sql: `
        SELECT t.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color
        FROM tasks t
        LEFT JOIN subjects s ON s.id = t.subject_id
        WHERE t.user_id = ? AND t.scheduled_date = ?
        ORDER BY t.start_time ASC
      `,
      params: [userId, today],
      table: 'tasks',
      extraColumns: ['subject_name', 'subject_name_ar', 'subject_color'],
    },
    {
      key: 'weeklyGoals',
      sql: `
        SELECT wg.*, s.name as subject_name, s.name_ar as subject_name_ar
        FROM weekly_goals wg
        LEFT JOIN subjects s ON s.id = wg.subject_id
        WHERE wg.user_id = ?
        ORDER BY wg.id DESC
      `,
      params: [userId],
      table: 'weekly_goals',
      extraColumns: ['subject_name', 'subject_name_ar'],
    },
    {
      key: 'latestQuizAttempt',
      sql: `
        SELECT qa.*, q.title as quiz_title, q.subject_id, s.name as subject_name, s.name_ar as subject_name_ar
        FROM quiz_attempts qa
        JOIN quizzes q ON q.id = qa.quiz_id
        LEFT JOIN subjects s ON s.id = q.subject_id
        WHERE qa.user_id = ?
        ORDER BY qa.completed_at DESC, qa.id DESC
        LIMIT 1
      `,
      params: [userId],
      table: 'quiz_attempts',
      extraColumns: ['quiz_title', 'subject_id', 'subject_name', 'subject_name_ar'],
    },
    {
      key: 'recommendations',
      sql: `
        SELECT r.*, s.name as subject_name, s.name_ar as subject_name_ar
        FROM ai_recommendations r
        LEFT JOIN subjects s ON s.id = r.subject_id
        WHERE r.user_id = ? AND r.status = 'pending'
        ORDER BY r.id DESC
        LIMIT 3
      `,
      params: [userId],
      table: 'ai_recommendations',
      extraColumns: ['subject_name', 'subject_name_ar'],
    },
    {
      key: 'activeQuest',
      sql: `
        SELECT sq.*, s.name as subject_name, s.name_ar as subject_name_ar
        FROM smart_quests sq
        LEFT JOIN subjects s ON s.id = sq.subject_id
        WHERE sq.user_id = ?
        ORDER BY CASE WHEN sq.status = 'active' THEN 0 ELSE 1 END, sq.id DESC
        LIMIT 1
      `,
      params: [userId],
      table: 'smart_quests',
      extraColumns: ['subject_name', 'subject_name_ar'],
    },
    {
      key: 'questMissions',
      sql: `
        SELECT * FROM quest_missions
        WHERE quest_id = (
          SELECT id FROM smart_quests WHERE user_id = ?
          ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, id DESC LIMIT 1
        )
        ORDER BY step_order ASC
      `,
      params: [userId],
      table: 'quest_missions',
    },
    {
      key: 'achievements',
      sql: 'SELECT * FROM achievements WHERE user_id = ? ORDER BY unlocked_at DESC LIMIT 6',
      params: [userId],
      table: 'achievements',
    },
    {
      key: 'notifications',
      sql: 'SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 12',
      params: [userId],
      table: 'notifications',
    },
    {
      key: 'weaknesses',
      sql: `
        SELECT w.*, s.name as subject_name, s.name_ar as subject_name_ar
        FROM weaknesses w
        LEFT JOIN subjects s ON s.id = w.subject_id
        WHERE w.user_id = ? AND w.status != 'resolved'
        ORDER BY w.average_score ASC, w.evidence_count DESC
      `,
      params: [userId],
      table: 'weaknesses',
      extraColumns: ['subject_name', 'subject_name_ar'],
    },
    {
      key: 'recentQuizScores',
      sql: `
        SELECT qa.id, qa.percentage, q.title as quiz_title, qa.completed_at
        FROM quiz_attempts qa
        JOIN quizzes q ON q.id = qa.quiz_id
        WHERE qa.user_id = ?
        ORDER BY qa.completed_at DESC, qa.id DESC
        LIMIT 6
      `,
      params: [userId],
      columns: ['id', 'percentage', 'quiz_title', 'completed_at'],
    },
    {
      key: 'leaderboard',
      sql: `
        SELECT u.id, u.full_name, COALESCE(SUM(p.amount), 0) as total_points
        FROM users u
        LEFT JOIN points p ON p.user_id = u.id
        WHERE COALESCE(u.is_active, 1) = 1
        GROUP BY u.id
        HAVING COALESCE(SUM(p.amount), 0) > 0
        ORDER BY total_points DESC, u.id ASC
        LIMIT 10
      `,
      params: [],
      columns: ['id', 'full_name', 'total_points'],
    },
    {
      key: 'scalars',
      sql: `
        WITH p AS (SELECT ? AS uid, ? AS today)
        SELECT
          (SELECT COUNT(*) FROM tasks WHERE user_id = p.uid AND ((status = 'missed') OR (status = 'pending' AND scheduled_date < p.today))) AS overdue,
          (SELECT COALESCE(SUM(amount), 0) FROM points WHERE user_id = p.uid) AS total_points,
          (SELECT COUNT(*) FROM notifications WHERE user_id = p.uid AND is_read = 0) AS unread,
          (SELECT COALESCE(SUM(duration_minutes), 0) FROM study_sessions WHERE user_id = p.uid) AS study_minutes,
          (SELECT COUNT(*) FROM flashcards WHERE user_id = p.uid AND repetitions > 0) AS flashcards_mastered,
          (SELECT COUNT(*) FROM tasks WHERE user_id = p.uid AND task_type != 'break') AS total_tasks,
          (SELECT COALESCE(SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END), 0) FROM tasks WHERE user_id = p.uid AND task_type != 'break') AS done_tasks,
          (SELECT COUNT(*) FROM quiz_attempts WHERE user_id = p.uid) AS quizzes_taken,
          (SELECT COALESCE(AVG(percentage), 0) FROM quiz_attempts WHERE user_id = p.uid) AS avg_quiz,
          (SELECT COUNT(*) FROM quest_stage_progress WHERE user_id = p.uid AND status = 'completed') AS quest_stages,
          (SELECT json_object('title', title, 'mission_kind', mission_kind) FROM quest_board_missions
             WHERE user_id = p.uid AND status = 'available' ORDER BY id DESC LIMIT 1) AS next_mission,
          (SELECT json_object('current_streak', current_streak, 'longest_streak', longest_streak, 'last_study_date', last_study_date)
             FROM streaks WHERE user_id = p.uid) AS streak,
          (SELECT json_object('selected_character', selected_character, 'total_xp', total_xp, 'level', level, 'gems', gems,
                              'current_world_id', current_world_id, 'current_stage_id', current_stage_id)
             FROM quest_profiles WHERE user_id = p.uid) AS quest_profile
        FROM p
      `,
      params: [userId, today],
      columns: ['overdue', 'total_points', 'unread', 'study_minutes', 'flashcards_mastered', 'total_tasks', 'done_tasks', 'quizzes_taken', 'avg_quiz', 'quest_stages', 'next_mission', 'streak', 'quest_profile'],
    },
    {
      key: 'materialTypes',
      sql: 'SELECT type, COUNT(*) as c FROM materials WHERE user_id = ? AND COALESCE(is_deleted, 0) = 0 GROUP BY type',
      params: [userId],
      columns: ['type', 'c'],
    },
    {
      key: 'taskStats',
      sql: `
        SELECT subject_id, COUNT(*) as total,
               SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed
        FROM tasks
        WHERE user_id = ? AND task_type != 'break' AND subject_id IS NOT NULL
        GROUP BY subject_id
      `,
      params: [userId],
      columns: ['subject_id', 'total', 'completed'],
    },
    {
      key: 'quizSubjectStats',
      sql: `
        SELECT q.subject_id, COUNT(*) as taken, COALESCE(AVG(qa.percentage), 0) as avg_score
        FROM quiz_attempts qa
        JOIN quizzes q ON q.id = qa.quiz_id
        WHERE qa.user_id = ? AND q.subject_id IS NOT NULL
        GROUP BY q.subject_id
      `,
      params: [userId],
      columns: ['subject_id', 'taken', 'avg_score'],
    },
  ]);

  const user = { ...(first(data.user) || {}) } as Record<string, unknown>;
  if (user.email !== undefined) user.role = effectiveRole(String(user.email), String(user.role));
  const profile = first(data.profile);
  const subjects = data.subjects || [];
  const todayTasks = data.todayTasks || [];
  const weeklyGoals = data.weeklyGoals || [];
  const scalars = (first(data.scalars) || {}) as Record<string, unknown>;
  const streak = scalars.streak ? (JSON.parse(String(scalars.streak)) as Record<string, unknown>) : { current_streak: 0, longest_streak: 0, last_study_date: null };

  const overallProgress = computeOverallProgress({
    subjects: subjects as Array<{ id: number; progress_percent?: number | null }>,
    taskRows: (data.taskStats || []) as Array<{ subject_id: number; total: number; completed: number }>,
    quizRows: (data.quizSubjectStats || []) as Array<{ subject_id: number; taken: number; avg_score: number }>,
    globalTask: { total: Number(scalars.total_tasks || 0), completed: Number(scalars.done_tasks || 0) },
    globalQuiz: { taken: Number(scalars.quizzes_taken || 0), avg_score: Number(scalars.avg_quiz || 0) },
  });

  const materialCounts = { pdf: 0, image: 0, note: 0, link: 0, text: 0, document: 0, total: 0 };
  const materialTypeRows = (data.materialTypes || []) as Array<{ type: string; c: number }>;
  for (const r of materialTypeRows) {
    const count = Number(r.c || 0);
    materialCounts.total += count;
    if (r.type === 'pdf') materialCounts.pdf += count;
    else if (r.type === 'image') materialCounts.image += count;
    else if (r.type === 'note') materialCounts.note += count;
    else if (r.type === 'link') materialCounts.link += count;
    else if (r.type === 'text') materialCounts.text += count;
    else materialCounts.document += count;
  }
  const materialsCount = materialCounts.total;

  const activeGoal = weeklyGoals.find((g) => g.status === 'active') || weeklyGoals[0] || null;
  const totalGoalTarget = weeklyGoals.reduce((acc, g) => acc + Number(g.target_count || 0), 0);
  const totalGoalDone = weeklyGoals.reduce((acc, g) => acc + Number(g.completed_count || 0), 0);

  const latestQuizAttempt = first(data.latestQuizAttempt) || null;
  const weaknesses = data.weaknesses || [];
  const leaderboard = (data.leaderboard || []).map((row, idx) => ({
    rank: idx + 1,
    userId: Number(row.id),
    // Privacy: other students' names are never sent to the dashboard.
    fullName: Number(row.id) === userId ? String(row.full_name || '') : '',
    totalPoints: Number(row.total_points || 0),
    isCurrentUser: Number(row.id) === userId,
  }));

  // Dynamic intelligent dashboard header message based on real data
  const overdueCount = Number(scalars.overdue || 0);
  const pendingToday = todayTasks.filter((t) => t.status === 'pending' || t.status === 'in_progress').length;
  let dynamicMessageEn = "Let's make today another step towards your goals!";
  let dynamicMessageAr = 'لنجعل اليوم خطوة جديدة نحو تحقيق أهدافك!';

  if (overdueCount > 0) {
    dynamicMessageEn = `You have ${overdueCount} unfinished task(s) from earlier. Let's adapt your plan smoothly.`;
    dynamicMessageAr = `لديك ${overdueCount} مهمة غير مكتملة من وقت سابق. دعنا نعيد تنظيم خطتك بمرونة.`;
  } else if (weaknesses.length > 0 && Number((latestQuizAttempt as Record<string, unknown> | null)?.percentage || 0) < 70) {
    const w = weaknesses[0] as { topic_name: string };
    dynamicMessageEn = `Your latest quiz highlighted ${w.topic_name}. A quick 20-minute review will boost your mastery.`;
    dynamicMessageAr = `أظهر اختبارك الأخير حاجة لمراجعة "${w.topic_name}". جلسة مركزة لمدة 20 دقيقة سترفع مستواك.`;
  } else if (pendingToday > 0) {
    dynamicMessageEn = `You have ${pendingToday} scheduled session(s) left today. Ready for the next step?`;
    dynamicMessageAr = `لديك ${pendingToday} جلسة مجدولة متبقية اليوم. هل أنت مستعد للخطوة التالية؟`;
  } else if (todayTasks.length === 0) {
    dynamicMessageEn = 'No tasks scheduled for today yet. Add a session or ask AI to plan your day.';
    dynamicMessageAr = 'لا توجد مهام مجدولة لليوم بعد. أضف مهمة أو اطلب من المساعد الذكي تنظيم يومك.';
  }

  // Compact Smart Quest summary for Home Dashboard (avoids circular imports)
  const qProfile = scalars.quest_profile ? (JSON.parse(String(scalars.quest_profile)) as Record<string, unknown>) : undefined;
  const qTotalXp = Number(qProfile?.total_xp || 0);
  const qLevelStats = computeLevelFromXp(qTotalXp);
  const nextMission = scalars.next_mission ? (JSON.parse(String(scalars.next_mission)) as { title?: string; mission_kind?: string }) : undefined;

  const questSummary = {
    level: qProfile ? qLevelStats.level : 1,
    totalXp: qTotalXp,
    xpIntoLevel: qLevelStats.xpIntoLevel,
    xpNeededForNext: qLevelStats.xpNeededForNext,
    gems: Number(qProfile?.gems || 0),
    selectedCharacter: (qProfile?.selected_character as string) || 'explorer',
    currentWorldId: Number(qProfile?.current_world_id || 1),
    currentStageId: Number(qProfile?.current_stage_id || 1),
    completedStages: Number(scalars.quest_stages || 0),
    totalStages: 12,
    nextMissionTitle: nextMission?.title || null,
    nextMissionKind: nextMission?.mission_kind || null,
  };

  const quizCountNum = Number(scalars.quizzes_taken || 0);
  const avgQuizNum = Math.round(Number(scalars.avg_quiz || 0));
  const targetTotal = Math.max(100, Number((profile as Record<string, unknown> | undefined)?.target_score_total || 320));
  const targetGoal = Math.min(targetTotal, Math.max(50, Number((profile as Record<string, unknown> | undefined)?.target_score_goal || 304)));
  const effectivePct =
    quizCountNum > 0 && overallProgress > 0
      ? Math.round(avgQuizNum * 0.65 + overallProgress * 0.35)
      : quizCountNum > 0
        ? avgQuizNum
        : overallProgress;
  const projectedScore320 = effectivePct > 0 ? Math.round((effectivePct / 100) * targetTotal) : 0;

  let nearestExamDaysLeft: number | null = null;
  try {
    const examsArr = JSON.parse(String((profile as Record<string, unknown> | undefined)?.upcoming_exams_json || '[]')) as Array<{ date?: string }>;
    const futureDiffs = examsArr
      .map((ex) => {
        if (!ex?.date) return null;
        const diff = Math.ceil((new Date(`${ex.date}T00:00:00Z`).getTime() - new Date(`${today}T00:00:00Z`).getTime()) / 86400000);
        return diff >= 0 ? diff : null;
      })
      .filter((d): d is number => d !== null);
    if (futureDiffs.length > 0) nearestExamDaysLeft = Math.min(...futureDiffs);
  } catch {
    // ignore malformed exam dates
  }

  const currentUserRank = leaderboard.find((e) => e.isCurrentUser)?.rank || null;
  const activeQuest = first(data.activeQuest);

  return {
    user,
    profile: profile || null,
    stats: {
      weeklyGoalsDone: totalGoalDone,
      weeklyGoalsTarget: totalGoalTarget || 5,
      activeGoal,
      currentStreak: Number(streak.current_streak || 0),
      longestStreak: Number(streak.longest_streak || 0),
      totalPoints: Number(scalars.total_points || 0),
      overallProgress,
      materialsCount,
      overdueCount,
      completedTasksTotal: Number(scalars.done_tasks || 0),
      totalTasksCount: Number(scalars.total_tasks || 0),
      totalStudyMinutes: Number(scalars.study_minutes || 0),
      quizzesTakenCount: quizCountNum,
      avgQuizScore: avgQuizNum,
      flashcardsMastered: Number(scalars.flashcards_mastered || 0),
      currentUserRank,
      projectedScore320,
      targetScoreGoal: targetGoal,
      targetScoreTotal: targetTotal,
      nearestExamDaysLeft,
    },
    materialCounts,
    recentQuizScores: (data.recentQuizScores || []).slice().reverse(),
    leaderboard,
    dynamicMessage: { en: dynamicMessageEn, ar: dynamicMessageAr },
    todayTasks,
    subjects,
    latestQuizAttempt,
    activeRecommendations: data.recommendations || [],
    activeQuest: activeQuest ? { ...activeQuest, missions: data.questMissions || [] } : null,
    questSummary,
    achievements: data.achievements || [],
    notifications: data.notifications || [],
    unreadNotifications: Number(scalars.unread || 0),
    weaknesses,
  };
}

// =========================================================================
// MY STUDY PLAN ENGINE (SAT–FRI CALENDAR, FIXED/FLEXIBLE, PROJECTS, INBOX)
// =========================================================================

const DAY_NAMES_AR = ['السبت', 'الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
const DAY_NAMES_EN = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const MONTH_NAMES_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

export function detectCommitmentConflicts(userId: number) {
  const today = todayIso();
  const commitments = db
    .prepare('SELECT * FROM weekly_commitments WHERE user_id = ? AND is_fixed = 1')
    .all(userId) as Array<{ id: number; day_of_week: number; title: string; start_time: string; end_time: string }>;

  const tasks = db
    .prepare(
      "SELECT id, title, scheduled_date, start_time, end_time, task_type, status FROM tasks WHERE user_id = ? AND scheduled_date >= ? AND status IN ('pending','in_progress','partial') AND is_fixed = 0"
    )
    .all(userId, today) as Array<{
    id: number;
    title: string;
    scheduled_date: string;
    start_time: string;
    end_time: string;
    task_type: string;
    status: string;
  }>;

  const conflicts: Array<{
    taskId: number;
    taskTitle: string;
    scheduledDate: string;
    taskTime: string;
    commitmentId: number;
    commitmentTitle: string;
    commitmentTime: string;
  }> = [];

  for (const task of tasks) {
    const satFri = dayOfWeekSatToFri(task.scheduled_date);
    const tS = timeToMinutes(task.start_time);
    const tE = timeToMinutes(task.end_time);
    for (const c of commitments) {
      if (c.day_of_week !== satFri) continue;
      const cS = timeToMinutes(c.start_time);
      const cE = timeToMinutes(c.end_time);
      if (tS < cE && tE > cS) {
        conflicts.push({
          taskId: task.id,
          taskTitle: task.title,
          scheduledDate: task.scheduled_date,
          taskTime: `${task.start_time}–${task.end_time}`,
          commitmentId: c.id,
          commitmentTitle: c.title,
          commitmentTime: `${c.start_time}–${c.end_time}`,
        });
      }
    }
  }
  return conflicts;
}

export function getStudyPlanOverview(userId: number, weekOffset = 0) {
  const today = todayIso();
  const weekStart = getSatToFriWeekStart(today, weekOffset);
  const weekEnd = addDaysIso(weekStart, 6);

  const profile = db
    .prepare(
      'SELECT study_plan_created, daily_available_minutes, available_windows_json, unavailable_windows_json, allowed_study_days_json, personal_activities_json, upcoming_exams_json, preferred_language FROM student_profiles WHERE user_id = ?'
    )
    .get(userId) as Record<string, unknown> | undefined;

  const subjects = db
    .prepare('SELECT id, name, name_ar, color, progress_percent FROM subjects WHERE user_id = ? AND COALESCE(is_archived, 0) = 0 ORDER BY id ASC')
    .all(userId) as Array<{ id: number; name: string; name_ar: string; color: string; progress_percent: number }>;

  const weekTasks = db
    .prepare(`
      SELECT t.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title, m.content_category as material_category, u.title as unit_title
      FROM tasks t
      LEFT JOIN subjects s ON s.id = t.subject_id
      LEFT JOIN materials m ON m.id = t.material_id AND COALESCE(m.is_deleted, 0) = 0
      LEFT JOIN material_units u ON u.id = t.unit_id
      WHERE t.user_id = ? AND t.scheduled_date >= ? AND t.scheduled_date <= ?
      ORDER BY t.scheduled_date ASC, t.start_time ASC
    `)
    .all(userId, weekStart, weekEnd) as Array<Record<string, unknown>>;

  const allTasks = db
    .prepare(`
      SELECT t.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title, m.content_category as material_category, u.title as unit_title
      FROM tasks t
      LEFT JOIN subjects s ON s.id = t.subject_id
      LEFT JOIN materials m ON m.id = t.material_id AND COALESCE(m.is_deleted, 0) = 0
      LEFT JOIN material_units u ON u.id = t.unit_id
      WHERE t.user_id = ?
      ORDER BY
        CASE t.status WHEN 'pending' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'partial' THEN 2 WHEN 'postponed' THEN 3 WHEN 'missed' THEN 4 ELSE 5 END,
        t.scheduled_date ASC, t.start_time ASC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const commitments = db
    .prepare(`
      SELECT wc.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color
      FROM weekly_commitments wc
      LEFT JOIN subjects s ON s.id = wc.subject_id
      WHERE wc.user_id = ?
      ORDER BY wc.day_of_week ASC, wc.start_time ASC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const projects = db
    .prepare(`
      SELECT sp.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = sp.id AND t.user_id = sp.user_id) as stage_count,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = sp.id AND t.user_id = sp.user_id AND t.status = 'completed') as completed_stages
      FROM study_projects sp
      LEFT JOIN subjects s ON s.id = sp.subject_id
      WHERE sp.user_id = ?
      ORDER BY CASE WHEN sp.status = 'completed' THEN 1 ELSE 0 END, sp.deadline ASC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const inboxItems = db
    .prepare(`
      SELECT di.*, s.name as subject_name, s.name_ar as subject_name_ar
      FROM daily_inbox di
      LEFT JOIN subjects s ON s.id = di.subject_id
      WHERE di.user_id = ? AND di.status = 'unscheduled'
      ORDER BY di.id DESC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const pendingDrafts = db
    .prepare("SELECT * FROM study_plan_drafts WHERE user_id = ? AND status = 'pending_approval' ORDER BY id DESC LIMIT 5")
    .all(userId) as Array<Record<string, unknown>>;

  const materials = db
    .prepare('SELECT id, title, type, content_category, subject_id, unit_id, summary FROM materials WHERE user_id = ? AND COALESCE(is_deleted, 0) = 0 ORDER BY id DESC LIMIT 40')
    .all(userId);

  const upcomingQuizzes = db
    .prepare(`
      SELECT q.id, q.title, q.topic_name, q.subject_id, q.difficulty, s.name as subject_name, s.name_ar as subject_name_ar,
             (SELECT COUNT(*) FROM quiz_attempts qa WHERE qa.quiz_id = q.id AND qa.user_id = q.user_id) as attempts_count
      FROM quizzes q
      LEFT JOIN subjects s ON s.id = q.subject_id
      WHERE q.user_id = ?
      ORDER BY q.id DESC
      LIMIT 12
    `)
    .all(userId);

  const preferences = db.prepare('SELECT * FROM student_preferences WHERE user_id = ?').get(userId) || {};
  const notifications = db
    .prepare("SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 12")
    .all(userId);

  // Build Saturday -> Friday calendar structure
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDaysIso(weekStart, i);
    const dObj = new Date(`${date}T00:00:00Z`);
    const dayCommitments = commitments.filter((c) => Number(c.day_of_week) === i);
    const dayTasks = weekTasks.filter((t) => String(t.scheduled_date) === date);
    const dayProjectsDue = projects.filter((p) => String(p.deadline) === date && p.status !== 'completed');

    const studyMinutes = dayTasks
      .filter((t) => !['break', 'family', 'entertainment', 'personal'].includes(String(t.category || t.task_type)))
      .reduce((sum, t) => sum + Number(t.duration_minutes || 0), 0);

    return {
      dayIndex: i,
      date,
      dayNameAr: DAY_NAMES_AR[i],
      dayNameEn: DAY_NAMES_EN[i],
      dayNum: dObj.getUTCDate(),
      monthAr: MONTH_NAMES_AR[dObj.getUTCMonth()],
      shortDateEn: dObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
      isToday: date === today,
      isPast: date < today,
      tasks: dayTasks,
      commitments: dayCommitments,
      projectsDue: dayProjectsDue,
      studyMinutes,
    };
  });

  // Live metrics strictly from actual data
  const studyCategories = new Set(['study', 'review', 'quiz', 'homework', 'assignment', 'project', 'exam_prep']);
  const actionableWeekTasks = weekTasks.filter((t) =>
    studyCategories.has(String(t.category || t.task_type || 'study'))
  );
  const completedCount = actionableWeekTasks.filter((t) => t.status === 'completed').length;
  const partialCount = actionableWeekTasks.filter((t) => t.status === 'partial').length;
  const plannedStudyMinutes = actionableWeekTasks.reduce((sum, t) => sum + Number(t.duration_minutes || 0), 0);

  const pendingAssignmentsCount = projects.filter(
    (p) => p.project_type !== 'exam' && p.status !== 'completed'
  ).length;

  let profileExams: Array<{ title?: string; date?: string }> = [];
  try {
    const parsed = JSON.parse(String(profile?.upcoming_exams_json || '[]'));
    if (Array.isArray(parsed)) profileExams = parsed;
  } catch {
    profileExams = [];
  }
  const projectExams = projects.filter(
    (p) => p.project_type === 'exam' && p.status !== 'completed' && String(p.deadline) >= today
  );
  const upcomingExamsCount =
    projectExams.length +
    profileExams.filter(
      (ex) =>
        ex?.date &&
        ex.date >= today &&
        !projectExams.some((pe) => String(pe.title).toLowerCase() === String(ex.title || '').toLowerCase())
    ).length;

  const totalActionable = actionableWeekTasks.length;
  const weightedDone = completedCount + partialCount * 0.5;
  const completionPercent = totalActionable > 0 ? Math.round((weightedDone / totalActionable) * 100) : 0;

  const unfinishedOrPostponed = allTasks.filter(
    (t) =>
      ['missed', 'postponed'].includes(String(t.status)) ||
      (String(t.status) === 'pending' && String(t.scheduled_date) < today)
  );

  const conflictWarnings = detectCommitmentConflicts(userId);

  const dailyCompletionHistory = days.map((d) => ({
    label: d.dayNameAr,
    completed: d.tasks.filter((t) => t.status === 'completed').length,
    total: d.tasks.length,
  }));

  return {
    hasActivePlan: Boolean(profile?.study_plan_created),
    today,
    weekOffset,
    weekStart,
    weekEnd,
    days,
    summary: {
      studyTasksCount: actionableWeekTasks.length,
      pendingAssignmentsCount,
      upcomingExamsCount,
      plannedStudyMinutes,
      plannedStudyHours: Number((plannedStudyMinutes / 60).toFixed(1)),
      completedTasksCount: completedCount,
      partialTasksCount: partialCount,
      totalActionableTasks: totalActionable,
      completionPercent,
      unfinishedCount: unfinishedOrPostponed.length,
    },
    dailyCompletionHistory,
    tasks: allTasks,
    todayTasks: allTasks.filter((t) => String(t.scheduled_date) === today),
    unfinishedOrPostponed,
    commitments,
    projects,
    inboxItems,
    pendingDrafts: pendingDrafts.map((d) => ({
      ...d,
      payload: (() => {
        try {
          return JSON.parse(String(d.payload_json || '{}'));
        } catch {
          return {};
        }
      })(),
    })),
    subjects,
    materials,
    upcomingQuizzes,
    notifications,
    preferences,
    conflictWarnings,
    availability: (() => {
      const dailyAvailableMinutes = Number(profile?.daily_available_minutes || 150);
      const availableWindows = (() => {
        try {
          return JSON.parse(String(profile?.available_windows_json || '["16:00-18:30","19:30-21:30"]')) as string[];
        } catch {
          return ['16:00-18:30', '19:30-21:30'];
        }
      })();
      const unavailableWindows = (() => {
        try {
          return JSON.parse(String(profile?.unavailable_windows_json || '["08:00-14:30"]')) as string[];
        } catch {
          return ['08:00-14:30'];
        }
      })();
      const allowedStudyDays = parseAllowedStudyDays(profile?.allowed_study_days_json);
      const weeklyCapacity = computeWeeklyCapacity(
        allowedStudyDays,
        availableWindows,
        dailyAvailableMinutes,
        commitments,
        plannedStudyMinutes
      );
      return {
        dailyAvailableMinutes,
        availableWindows,
        unavailableWindows,
        allowedStudyDays,
        weeklyCapacity,
      };
    })(),
  };
}

export interface PlanActivationPayload {
  mode: 'ai' | 'manual';
  draftId?: number | null;
  availableWindows?: string[];
  unavailableWindows?: string[];
  allowedStudyDays?: number[];
  dailyAvailableMinutes?: number;
  subjects?: Array<{ name: string; nameAr?: string }>;
  commitments?: Array<{
    dayOfWeek: number;
    title: string;
    category: string;
    startTime: string;
    endTime: string;
    isFixed?: boolean;
    notes?: string;
  }>;
  tasks?: Array<{
    title: string;
    description?: string;
    subjectName?: string;
    scheduledDate: string;
    startTime?: string;
    endTime?: string;
    durationMinutes?: number;
    taskType?: string;
    category?: string;
    priority?: string;
    deadline?: string;
    isFixed?: boolean;
  }>;
  projects?: Array<{
    title: string;
    projectType?: string;
    subjectName?: string;
    description?: string;
    deadline: string;
    priority?: string;
    estimatedMinutes?: number;
  }>;
  replaceExistingTasks?: boolean;
}

export function activateStudyPlan(userId: number, payload: PlanActivationPayload): {
  createdTasks: number;
  createdCommitments: number;
  createdProjects: number;
} {
  const today = todayIso();
  const weekStart = getSatToFriWeekStart(today, 0);
  let createdTasks = 0;
  let createdCommitments = 0;
  let createdProjects = 0;

  const resolveSubjectId = (name?: string | null): number | null => {
    if (!name || !name.trim()) return null;
    const clean = name.trim();
    const existing = db
      .prepare('SELECT id FROM subjects WHERE user_id = ? AND (LOWER(name) = LOWER(?) OR LOWER(name_ar) = LOWER(?)) LIMIT 1')
      .get(userId, clean, clean) as { id: number } | undefined;
    if (existing) return existing.id;

    const existingSubjCount = (
      db.prepare('SELECT COUNT(*) as c FROM subjects WHERE user_id = ?').get(userId) as { c: number }
    ).c;
    const info = db
      .prepare('INSERT INTO subjects (user_id, name, name_ar, color, target_hours_weekly) VALUES (?, ?, ?, ?, 4)')
      .run(userId, clean, clean, SUBJECT_COLORS[existingSubjCount % SUBJECT_COLORS.length]);
    return Number(info.lastInsertRowid);
  };

  const tx = db.transaction(() => {
    if (payload.availableWindows && payload.availableWindows.length > 0) {
      db.prepare('UPDATE student_profiles SET available_windows_json = ? WHERE user_id = ?').run(
        JSON.stringify(payload.availableWindows),
        userId
      );
    }
    if (payload.unavailableWindows && payload.unavailableWindows.length > 0) {
      db.prepare('UPDATE student_profiles SET unavailable_windows_json = ? WHERE user_id = ?').run(
        JSON.stringify(payload.unavailableWindows),
        userId
      );
    }
    if (payload.dailyAvailableMinutes) {
      db.prepare('UPDATE student_profiles SET daily_available_minutes = ? WHERE user_id = ?').run(
        payload.dailyAvailableMinutes,
        userId
      );
    }
    if (Array.isArray(payload.allowedStudyDays) && payload.allowedStudyDays.length > 0) {
      db.prepare('UPDATE student_profiles SET allowed_study_days_json = ? WHERE user_id = ?').run(
        JSON.stringify(parseAllowedStudyDays(payload.allowedStudyDays)),
        userId
      );
    }

    if (Array.isArray(payload.subjects)) {
      for (const s of payload.subjects) {
        if (s?.name) resolveSubjectId(s.name);
      }
    }

    if (payload.replaceExistingTasks) {
      db.prepare("DELETE FROM tasks WHERE user_id = ? AND scheduled_date >= ? AND status != 'completed'").run(
        userId,
        weekStart
      );
      db.prepare('DELETE FROM weekly_commitments WHERE user_id = ?').run(userId);
    }

    const planExisting = db.prepare('SELECT id FROM study_plans WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(userId) as
      | { id: number }
      | undefined;
    if (!planExisting) {
      db.prepare('INSERT INTO study_plans (user_id, title, week_start, adaptive_notes) VALUES (?, ?, ?, ?)').run(
        userId,
        'خطتي الدراسية الأسبوعية',
        weekStart,
        payload.mode === 'ai' ? 'خطة ذكية منسقة بالذكاء الاصطناعي' : 'خطة منظمة يدوياً بواسطة الطالب'
      );
    } else {
      db.prepare("UPDATE study_plans SET week_start = ?, updated_at = datetime('now') WHERE id = ?").run(
        weekStart,
        planExisting.id
      );
    }

    if (Array.isArray(payload.commitments)) {
      const insC = db.prepare(`
        INSERT INTO weekly_commitments (user_id, day_of_week, title, category, start_time, end_time, is_fixed, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const c of payload.commitments) {
        if (!c.title || !c.startTime || !c.endTime) continue;
        insC.run(
          userId,
          Math.max(0, Math.min(6, Number(c.dayOfWeek) || 0)),
          c.title.trim(),
          c.category || 'school',
          c.startTime,
          c.endTime,
          c.isFixed === false ? 0 : 1,
          c.notes || ''
        );
        createdCommitments += 1;
      }
    }

    if (Array.isArray(payload.projects)) {
      const insP = db.prepare(`
        INSERT INTO study_projects (user_id, subject_id, title, project_type, description, deadline, priority, estimated_minutes, status, progress_percent)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', 0)
      `);
      for (const p of payload.projects) {
        if (!p.title || !p.deadline) continue;
        const sId = resolveSubjectId(p.subjectName);
        insP.run(
          userId,
          sId,
          p.title.trim(),
          p.projectType || 'assignment',
          p.description || '',
          p.deadline,
          p.priority || 'high',
          Number(p.estimatedMinutes) || 90
        );
        createdProjects += 1;
      }
    }

    if (Array.isArray(payload.tasks)) {
      for (const t of payload.tasks) {
        if (!t.title) continue;
        const sId = resolveSubjectId(t.subjectName);
        let res = createStudyTaskSafe(userId, {
          title: t.title.trim(),
          description: t.description || '',
          subjectId: sId,
          scheduledDate: t.scheduledDate || today,
          startTime: t.startTime,
          endTime: t.endTime,
          durationMinutes: Number(t.durationMinutes) || 30,
          taskType: t.taskType || t.category || 'study',
          category: t.category || t.taskType || 'study',
          isFixed: Boolean(t.isFixed),
          deadline: t.deadline || null,
          priority: t.priority || 'medium',
          source: payload.mode === 'ai' ? 'ai' : 'manual',
        });
        // If AI/user specified time overlapped cleanly, auto-place into open slot so user doesn't lose tasks
        if (!res.ok) {
          res = createStudyTaskSafe(userId, {
            title: t.title.trim(),
            description: t.description || '',
            subjectId: sId,
            scheduledDate: t.scheduledDate || today,
            durationMinutes: Number(t.durationMinutes) || 30,
            taskType: t.taskType || t.category || 'study',
            category: t.category || t.taskType || 'study',
            isFixed: false,
            deadline: t.deadline || null,
            priority: t.priority || 'medium',
            source: payload.mode === 'ai' ? 'ai' : 'manual',
          });
        }
        if (res.ok) createdTasks += 1;
      }
    }

    if (payload.draftId) {
      db.prepare("UPDATE study_plan_drafts SET status = 'approved' WHERE id = ? AND user_id = ?").run(
        payload.draftId,
        userId
      );
    }

    db.prepare('UPDATE student_profiles SET study_plan_created = 1, onboarding_completed = 1 WHERE user_id = ?').run(userId);
    createNotification(
      userId,
      'goal',
      'Weekly Schedule Ready',
      'جدولك الأسبوعي جاهز! يلا نشوف هتعمل إيه الأسبوع ده.',
      `Activated ${createdTasks} tasks and ${createdCommitments} commitments.`,
      `تم تفعيل خطتك الأسبوعية وفيها ${createdTasks} مهمة و${createdCommitments} التزام أسبوعي.`,
      'study-plan'
    );
    recalculateStudentState(userId);
  });

  tx();
  return { createdTasks, createdCommitments, createdProjects };
}

export function buildRescheduleProposal(userId: number) {
  const today = todayIso();
  const candidates = db
    .prepare(`
      SELECT t.*, s.name as subject_name, s.name_ar as subject_name_ar
      FROM tasks t
      LEFT JOIN subjects s ON s.id = t.subject_id
      WHERE t.user_id = ?
        AND (
          t.status IN ('missed', 'postponed')
          OR (t.status IN ('pending', 'partial') AND t.scheduled_date < ?)
        )
        AND t.is_fixed = 0
        AND t.task_type NOT IN ('break')
      ORDER BY
        CASE t.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END,
        COALESCE(t.deadline, '9999-12-31') ASC,
        t.scheduled_date ASC
    `)
    .all(userId, today) as Array<Record<string, unknown>>;

  if (candidates.length === 0) {
    return {
      hasChanges: false,
      moves: [],
      insufficientTimeNoteAr: null,
      summaryAr: 'جدولك متظبط دلوقتي ومفيش أي مهام متأخرة أو متأجلة محتاجة إعادة ترتيب.',
      summaryEn: 'Your schedule is already balanced with no unfinished or postponed tasks.',
      draftId: null,
    };
  }

  const profile = db
    .prepare('SELECT available_windows_json, daily_available_minutes, allowed_study_days_json FROM student_profiles WHERE user_id = ?')
    .get(userId) as
    | { available_windows_json: string; daily_available_minutes: number; allowed_study_days_json?: string }
    | undefined;

  let windows: string[] = ['16:00-18:30', '19:30-21:30'];
  try {
    const parsed = JSON.parse(profile?.available_windows_json || '[]');
    if (Array.isArray(parsed) && parsed.length > 0) windows = parsed;
  } catch {
    // ignore
  }

  const allowedSet = new Set(parseAllowedStudyDays(profile?.allowed_study_days_json));
  const dailyCap = Math.max(120, Number(profile?.daily_available_minutes || 180));
  const fixedCommitments = db
    .prepare('SELECT day_of_week, start_time, end_time, is_fixed FROM weekly_commitments WHERE user_id = ? AND is_fixed = 1')
    .all(userId) as Array<{ day_of_week: number; start_time: string; end_time: string }>;

  // Track simulated occupied slots + daily minutes without mutating DB until approved!
  const simOccupiedByDate: Record<string, Array<[number, number]>> = {};
  const simStudyMinsByDate: Record<string, number> = {};

  for (let offset = 0; offset < 14; offset++) {
    const d = addDaysIso(today, offset);
    const satFri = dayOfWeekSatToFri(d);
    const existingTasks = db
      .prepare(
        "SELECT id, start_time, end_time, duration_minutes, task_type FROM tasks WHERE user_id = ? AND scheduled_date = ? AND status NOT IN ('missed', 'postponed', 'rescheduled')"
      )
      .all(userId, d) as Array<{ id: number; start_time: string; end_time: string; duration_minutes: number; task_type: string }>;

    const candidateIds = new Set(candidates.map((c) => Number(c.id)));
    const activeTasks = existingTasks.filter((et) => !candidateIds.has(et.id));

    simOccupiedByDate[d] = [
      ...activeTasks.map((t) => [timeToMinutes(t.start_time), timeToMinutes(t.end_time)] as [number, number]),
      ...fixedCommitments
        .filter((c) => c.day_of_week === satFri)
        .map((c) => [timeToMinutes(c.start_time), timeToMinutes(c.end_time)] as [number, number]),
    ];
    simStudyMinsByDate[d] = activeTasks
      .filter((t) => !['break', 'family', 'entertainment', 'personal'].includes(t.task_type))
      .reduce((sum, t) => sum + Number(t.duration_minutes || 0), 0);
  }

  const moves: Array<{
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
  }> = [];

  const tightWarnings: string[] = [];

  for (const task of candidates) {
    const dur = Math.max(15, Number(task.duration_minutes) || 30);
    const deadline = task.deadline ? String(task.deadline) : null;
    let placed: { date: string; startTime: string; endTime: string } | null = null;

    // Sort candidate days prioritizing balanced load & respecting deadline & allowed study days
    const dayOffsets = Array.from({ length: 14 }, (_, idx) => idx);
    for (const offset of dayOffsets) {
      const d = addDaysIso(today, offset);
      if (!allowedSet.has(dayOfWeekSatToFri(d))) continue;
      if ((simStudyMinsByDate[d] || 0) + dur > dailyCap && offset < 10) continue;
      if (deadline && d > deadline && offset === 0) continue;

      const occ = simOccupiedByDate[d] || [];
      for (const win of windows) {
        const [ws, we] = win.split('-');
        if (!ws || !we) continue;
        let cur = timeToMinutes(ws);
        const end = timeToMinutes(we);
        while (cur + dur <= end) {
          const candEnd = cur + dur;
          if (!occ.some(([oS, oE]) => cur < oE && candEnd > oS)) {
            placed = { date: d, startTime: minutesToTime(cur), endTime: minutesToTime(candEnd) };
            occ.push([cur, candEnd]);
            simOccupiedByDate[d] = occ;
            simStudyMinsByDate[d] = (simStudyMinsByDate[d] || 0) + dur;
            break;
          }
          cur += 15;
        }
        if (placed) break;
      }
      if (placed) break;
    }

    if (!placed) {
      // Relax daily cap slightly on allowed study days or shorten to fit
      const shortenedDur = Math.min(dur, 25);
      for (let offset = 0; offset < 14; offset++) {
        const d = addDaysIso(today, offset);
        if (!allowedSet.has(dayOfWeekSatToFri(d))) continue;
        const occ = simOccupiedByDate[d] || [];
        let cur = 15 * 60;
        while (cur + shortenedDur <= 22 * 60) {
          const candEnd = cur + shortenedDur;
          if (!occ.some(([oS, oE]) => cur < oE && candEnd > oS)) {
            placed = { date: d, startTime: minutesToTime(cur), endTime: minutesToTime(candEnd) };
            occ.push([cur, candEnd]);
            break;
          }
          cur += 15;
        }
        if (placed) break;
      }
      if (placed) {
        tightWarnings.push(
          `الوقت كان ضيق لمهمة "${task.title}"، فاقترحنا ضغطها أو ترحيلها ليوم ${DAY_NAMES_AR[dayOfWeekSatToFri(placed.date)]}.`
        );
      }
    }

    if (placed) {
      const satFriIdx = dayOfWeekSatToFri(placed.date);
      const dayAr = DAY_NAMES_AR[satFriIdx];
      moves.push({
        taskId: Number(task.id),
        title: String(task.title),
        subjectName: String(task.subject_name_ar || task.subject_name || ''),
        priority: String(task.priority || 'medium'),
        deadline,
        oldDate: String(task.scheduled_date),
        oldTime: `${task.start_time}–${task.end_time}`,
        newDate: placed.date,
        newStartTime: placed.startTime,
        newEndTime: placed.endTime,
        durationMinutes: timeToMinutes(placed.endTime) - timeToMinutes(placed.startTime),
        reasonAr:
          deadline && placed.date <= deadline
            ? `قبل الموعد النهائي (${deadline}) يوم ${dayAr} في وقت فاضي`
            : `وقت فاضي متوازن يوم ${dayAr} بدون تعارض مع مواعيدك الثابتة`,
      });
    }
  }

  const payload = { type: 'reschedule', moves };
  const summaryAr = `في شوية حاجات ملحقتش تخلصها (${moves.length} مهمة). رتبناها لك في أوقات فاضية بدون تعارض، راجع التعديل ووافق عليه لو مناسبك.`;
  const summaryEn = `Proposed conflict-free slots for ${moves.length} unfinished/postponed task(s). Review and approve to apply.`;

  const dRes = db
    .prepare(
      'INSERT INTO study_plan_drafts (user_id, draft_type, prompt_text, summary_ar, summary_en, payload_json, status) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(userId, 'reschedule', 'Smart Reschedule Proposal', summaryAr, summaryEn, JSON.stringify(payload), 'pending_approval');

  return {
    hasChanges: moves.length > 0,
    draftId: Number(dRes.lastInsertRowid),
    moves,
    insufficientTimeNoteAr: tightWarnings.length > 0 ? tightWarnings.join(' ') : null,
    summaryAr,
    summaryEn,
  };
}

export function applyDraftDecision(
  userId: number,
  draftId: number,
  decision: 'approve' | 'reject'
): { ok: boolean; appliedCount: number; messageAr: string; messageEn: string } {
  const draft = db
    .prepare('SELECT * FROM study_plan_drafts WHERE id = ? AND user_id = ?')
    .get(draftId, userId) as Record<string, unknown> | undefined;

  if (!draft) {
    return {
      ok: false,
      appliedCount: 0,
      messageAr: 'الاقتراح ده مش موجود.',
      messageEn: 'Proposal not found.',
    };
  }
  if (draft.status !== 'pending_approval') {
    return {
      ok: false,
      appliedCount: 0,
      messageAr: 'تم البت في الاقتراح ده بالفعل.',
      messageEn: 'This proposal has already been processed.',
    };
  }

  if (decision === 'reject') {
    db.prepare("UPDATE study_plan_drafts SET status = 'rejected' WHERE id = ? AND user_id = ?").run(draftId, userId);
    return {
      ok: true,
      appliedCount: 0,
      messageAr: 'تم إلغاء الاقتراح وفضل جدولك زي ما هو.',
      messageEn: 'Proposal dismissed. Your schedule stayed unchanged.',
    };
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = JSON.parse(String(draft.payload_json || '{}'));
  } catch {
    payload = {};
  }

  let appliedCount = 0;

  const tx = db.transaction(() => {
    if (draft.draft_type === 'reschedule' && Array.isArray(payload.moves)) {
      for (const m of payload.moves as Array<Record<string, unknown>>) {
        db.prepare(`
          UPDATE tasks
          SET scheduled_date = ?, start_time = ?, end_time = ?, duration_minutes = ?, status = 'pending', source = 'adaptive'
          WHERE id = ? AND user_id = ?
        `).run(m.newDate, m.newStartTime, m.newEndTime, m.durationMinutes, m.taskId, userId);
        appliedCount += 1;
      }
      createNotification(
        userId,
        'task',
        'Schedule Updated',
        'الخطة اتحدثت بنجاح',
        `Rescheduled ${appliedCount} task(s).`,
        `تمت إعادة جدولة ${appliedCount} مهمة في أوقات مناسبة بدون تعارض.`,
        'study-plan'
      );
    } else if (draft.draft_type === 'project_stages' && Array.isArray(payload.stages)) {
      const projectId = Number(payload.projectId) || null;
      const subjectId = payload.subjectId ? Number(payload.subjectId) : null;
      for (const st of payload.stages as Array<Record<string, unknown>>) {
        const res = createStudyTaskSafe(userId, {
          title: String(st.title),
          description: String(st.description || ''),
          subjectId,
          projectId,
          scheduledDate: String(st.scheduledDate || todayIso()),
          startTime: st.startTime ? String(st.startTime) : undefined,
          endTime: st.endTime ? String(st.endTime) : undefined,
          durationMinutes: Number(st.durationMinutes) || 30,
          taskType: 'assignment',
          category: 'project',
          deadline: st.deadline ? String(st.deadline) : null,
          priority: String(st.priority || 'high'),
          source: 'ai',
        });
        if (res.ok) appliedCount += 1;
      }
    } else if (draft.draft_type === 'ask_ai_changes' && Array.isArray(payload.operations)) {
      for (const op of payload.operations as Array<Record<string, unknown>>) {
        const opType = String(op.opType || '');
        if (opType === 'add_task') {
          let subjId: number | null = null;
          if (op.subjectName) {
            const s = db
              .prepare('SELECT id FROM subjects WHERE user_id = ? AND (LOWER(name) LIKE ? OR LOWER(name_ar) LIKE ?) LIMIT 1')
              .get(userId, `%${String(op.subjectName).toLowerCase()}%`, `%${String(op.subjectName).toLowerCase()}%`) as
              | { id: number }
              | undefined;
            subjId = s?.id || null;
          }
          const created = createStudyTaskSafe(userId, {
            title: String(op.title || 'مهمة دراسية'),
            description: String(op.description || ''),
            subjectId: subjId,
            scheduledDate: String(op.scheduledDate || todayIso()),
            startTime: op.startTime ? String(op.startTime) : undefined,
            endTime: op.endTime ? String(op.endTime) : undefined,
            durationMinutes: Number(op.durationMinutes) || 35,
            taskType: String(op.taskType || 'study'),
            category: String(op.category || op.taskType || 'study'),
            isFixed: Boolean(op.isFixed),
            deadline: op.deadline ? String(op.deadline) : null,
            priority: String(op.priority || 'medium'),
            source: 'ai',
          });
          if (created.ok) appliedCount += 1;
        } else if (opType === 'add_project') {
          let subjId: number | null = null;
          if (op.subjectName) {
            const s = db
              .prepare('SELECT id FROM subjects WHERE user_id = ? AND (LOWER(name) LIKE ? OR LOWER(name_ar) LIKE ?) LIMIT 1')
              .get(userId, `%${String(op.subjectName).toLowerCase()}%`, `%${String(op.subjectName).toLowerCase()}%`) as
              | { id: number }
              | undefined;
            subjId = s?.id || null;
          }
          const pRes = db
            .prepare(`
              INSERT INTO study_projects (user_id, subject_id, title, project_type, description, deadline, priority, estimated_minutes, status)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')
            `)
            .run(
              userId,
              subjId,
              String(op.title || 'مشروع دراسي'),
              String(op.projectType || 'project'),
              String(op.description || ''),
              String(op.deadline || addDaysIso(todayIso(), 4)),
              String(op.priority || 'high'),
              Number(op.estimatedMinutes) || 90
            );
          const projId = Number(pRes.lastInsertRowid);
          appliedCount += 1;
          if (Array.isArray(op.stages)) {
            for (const st of op.stages as Array<Record<string, unknown>>) {
              const res = createStudyTaskSafe(userId, {
                title: String(st.title),
                description: String(st.description || ''),
                subjectId: subjId,
                projectId: projId,
                scheduledDate: String(st.scheduledDate || todayIso()),
                durationMinutes: Number(st.durationMinutes) || 30,
                taskType: 'assignment',
                category: 'project',
                deadline: String(op.deadline || ''),
                priority: 'high',
                source: 'ai',
              });
              if (res.ok) appliedCount += 1;
            }
          }
        } else if (opType === 'add_commitment') {
          db.prepare(`
            INSERT INTO weekly_commitments (user_id, day_of_week, title, category, start_time, end_time, is_fixed, notes)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            userId,
            Math.max(0, Math.min(6, Number(op.dayOfWeek ?? 6))),
            String(op.title || 'نشاط شخصي'),
            String(op.category || 'family'),
            String(op.startTime || '17:00'),
            String(op.endTime || '19:00'),
            op.isFixed === false ? 0 : 1,
            String(op.description || '')
          );
          appliedCount += 1;
        } else if (opType === 'postpone_day') {
          const targetDate = String(op.date || todayIso());
          const dayTasks = db
            .prepare(
              "SELECT * FROM tasks WHERE user_id = ? AND scheduled_date = ? AND status IN ('pending','in_progress') AND is_fixed = 0"
            )
            .all(userId, targetDate) as Array<Record<string, unknown>>;
          for (const dt of dayTasks) {
            const slot = findFreeSlotForUser(userId, addDaysIso(targetDate, 1), Number(dt.duration_minutes) || 30, {
              avoidDates: [targetDate],
            });
            db.prepare("UPDATE tasks SET scheduled_date = ?, start_time = ?, end_time = ?, status = 'pending', source = 'adaptive' WHERE id = ? AND user_id = ?").run(
              slot.date,
              slot.startTime,
              slot.endTime,
              dt.id,
              userId
            );
            appliedCount += 1;
          }
        } else if (opType === 'rebalance_week') {
          const reb = adaptStudyPlanWorkflow(userId, 'rebalance');
          appliedCount += Math.max(1, reb.movedCount);
        }
      }
      createNotification(
        userId,
        'ai',
        'AI Changes Applied',
        'الخطة اتحدثت بنجاح',
        `Applied ${appliedCount} approved update(s) to your study plan.`,
        `تم تنفيذ ${appliedCount} تعديل في خطتك الدراسية بناءً على موافقتك.`,
        'study-plan'
      );
    }

    db.prepare("UPDATE study_plan_drafts SET status = 'approved' WHERE id = ? AND user_id = ?").run(draftId, userId);
    recalculateStudentState(userId);
  });

  tx();
  return {
    ok: true,
    appliedCount,
    messageAr: 'الخطة اتحدثت بنجاح!',
    messageEn: 'Your study plan has been updated.',
  };
}

