import express from 'express';
import type { Response } from 'express';
import { db } from './db.ts';
import { rateLimit, requireAuth } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { asyncHandler } from './http.ts';
import {
  addDaysIso,
  createNotification,
  createStudyTaskSafe,
  dayOfWeekSatToFri,
  getDashboardSnapshot,
  recalculateStudentState,
  todayIso,
} from './engine.ts';
import { AINotConfiguredError, generateAiContent, isAiConfigured, sendAiRouteError } from './aiProvider.ts';
import { getCachedReportsOverview, invalidateReportsCache, setCachedReportsOverview } from './overviewCache.ts';
import { minutesToTime, sanitizeText, timeToMinutes, validateDateStr } from './validation.ts';

export const reportsRouter = express.Router();

type ReportPeriod = 'today' | 'week' | 'month' | '3m' | '6m' | 'year' | 'all' | 'custom';
type TrendPeriod = 'month' | '3m' | '6m' | 'all';

interface DateBounds {
  period: ReportPeriod;
  startDate: string | null;
  endDate: string;
  prevStartDate: string | null;
  prevEndDate: string | null;
  labelAr: string;
  labelEn: string;
}

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeConceptKey(subjectId: number | null, conceptLabel: string): string {
  const clean = conceptLabel
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .slice(0, 120);
  return `${subjectId ?? 0}:${clean || 'general'}`;
}

function resolveDateBounds(
  periodRaw: unknown,
  customStartRaw?: unknown,
  customEndRaw?: unknown
): DateBounds {
  const today = todayIso();
  const validPeriods: ReportPeriod[] = ['today', 'week', 'month', '3m', '6m', 'year', 'all', 'custom'];
  const period: ReportPeriod = validPeriods.includes(periodRaw as ReportPeriod)
    ? (periodRaw as ReportPeriod)
    : 'week';

  if (period === 'today') {
    const yesterday = addDaysIso(today, -1);
    return {
      period,
      startDate: today,
      endDate: today,
      prevStartDate: yesterday,
      prevEndDate: yesterday,
      labelAr: 'اليوم',
      labelEn: 'Today',
    };
  }
  if (period === 'week') {
    const start = addDaysIso(today, -6);
    return {
      period,
      startDate: start,
      endDate: today,
      prevStartDate: addDaysIso(start, -7),
      prevEndDate: addDaysIso(start, -1),
      labelAr: 'هذا الأسبوع',
      labelEn: 'This Week',
    };
  }
  if (period === 'month') {
    const start = addDaysIso(today, -29);
    return {
      period,
      startDate: start,
      endDate: today,
      prevStartDate: addDaysIso(start, -30),
      prevEndDate: addDaysIso(start, -1),
      labelAr: 'هذا الشهر',
      labelEn: 'This Month',
    };
  }
  if (period === '3m') {
    const start = addDaysIso(today, -89);
    return {
      period,
      startDate: start,
      endDate: today,
      prevStartDate: addDaysIso(start, -90),
      prevEndDate: addDaysIso(start, -1),
      labelAr: 'آخر 3 أشهر',
      labelEn: 'Last 3 Months',
    };
  }
  if (period === '6m') {
    const start = addDaysIso(today, -179);
    return {
      period,
      startDate: start,
      endDate: today,
      prevStartDate: addDaysIso(start, -180),
      prevEndDate: addDaysIso(start, -1),
      labelAr: 'آخر 6 أشهر',
      labelEn: 'Last 6 Months',
    };
  }
  if (period === 'year') {
    const start = addDaysIso(today, -364);
    return {
      period,
      startDate: start,
      endDate: today,
      prevStartDate: addDaysIso(start, -365),
      prevEndDate: addDaysIso(start, -1),
      labelAr: 'هذه السنة',
      labelEn: 'This Year',
    };
  }
  if (period === 'custom') {
    const sValid = typeof customStartRaw === 'string' && validateDateStr(customStartRaw);
    const eValid = typeof customEndRaw === 'string' && validateDateStr(customEndRaw);
    const sDate = sValid ? (customStartRaw as string) : addDaysIso(today, -6);
    const eDate = eValid ? (customEndRaw as string) : today;
    const start = sDate <= eDate ? sDate : eDate;
    const end = sDate <= eDate ? eDate : sDate;
    const spanDays = Math.max(
      1,
      Math.round((new Date(`${end}T00:00:00Z`).getTime() - new Date(`${start}T00:00:00Z`).getTime()) / 86_400_000) + 1
    );
    return {
      period,
      startDate: start,
      endDate: end,
      prevStartDate: addDaysIso(start, -spanDays),
      prevEndDate: addDaysIso(start, -1),
      labelAr: `فترة مخصصة (${start} → ${end})`,
      labelEn: `Custom (${start} → ${end})`,
    };
  }

  return {
    period: 'all',
    startDate: null,
    endDate: today,
    prevStartDate: null,
    prevEndDate: null,
    labelAr: 'كل الوقت',
    labelEn: 'All Time',
  };
}

function inDateRange(isoLike: unknown, startDate: string | null, endDate: string | null): boolean {
  if (typeof isoLike !== 'string' || !isoLike.trim()) return false;
  const d = isoLike.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  if (startDate && d < startDate) return false;
  if (endDate && d > endDate) return false;
  return true;
}

// =========================================================================
// 1. REAL-DATA IMPROVEMENT AREAS SYNC & FEEDBACK LOOP ENGINE
// =========================================================================
interface ConceptAccumulator {
  conceptKey: string;
  conceptLabel: string;
  subjectId: number | null;
  materialId: number | null;
  unitId: number | null;
  lessonTitle: string;
  wrongCount: number;
  correctCount: number;
  attemptScores: Array<{ scorePct: number; at: string; quizId: number; attemptId: number; title: string }>;
  aiWeakCount: number;
  focusWeakCount: number;
  lastActivityAt: string;
  firstDetectedAt: string;
  evidence: Array<{
    type: 'quiz_error' | 'quiz_attempt' | 'ai_session' | 'focus_session' | 'weakness';
    id: number;
    label: string;
    detail: string;
    at: string;
    scorePct?: number;
    page?: number | null;
  }>;
}

export function syncImprovementAreas(userId: number): void {
  const map = new Map<string, ConceptAccumulator>();

  const ensureEntry = (
    subjectId: number | null,
    labelRaw: string,
    materialId: number | null,
    unitId: number | null,
    lessonTitle: string,
    at: string
  ): ConceptAccumulator => {
    const cleanLabel = sanitizeText(labelRaw, 160) || 'مفهوم يحتاج مراجعة';
    const key = normalizeConceptKey(subjectId, cleanLabel);
    let item = map.get(key);
    if (!item) {
      item = {
        conceptKey: key,
        conceptLabel: cleanLabel,
        subjectId,
        materialId,
        unitId,
        lessonTitle: lessonTitle || '',
        wrongCount: 0,
        correctCount: 0,
        attemptScores: [],
        aiWeakCount: 0,
        focusWeakCount: 0,
        lastActivityAt: at || new Date().toISOString(),
        firstDetectedAt: at || new Date().toISOString(),
        evidence: [],
      };
      map.set(key, item);
    } else {
      if (!item.materialId && materialId) item.materialId = materialId;
      if (!item.unitId && unitId) item.unitId = unitId;
      if (!item.lessonTitle && lessonTitle) item.lessonTitle = lessonTitle;
      if (at && at > item.lastActivityAt) item.lastActivityAt = at;
      if (at && at < item.firstDetectedAt) item.firstDetectedAt = at;
    }
    return item;
  };

  // A. Real quiz answers (grouped per concept across attempts chronologically)
  const answerRows = db
    .prepare(`
      SELECT qans.id as answer_id, qans.is_correct, qans.user_answer,
             qq.topic_tag, qq.learning_objective, qq.prompt, qq.source_material_id, qq.source_page,
             qa.id as attempt_id, qa.quiz_id, qa.percentage as attempt_pct, qa.completed_at,
             q.subject_id, q.material_id, q.unit_id, q.lesson_title, q.title as quiz_title
      FROM quiz_answers qans
      JOIN quiz_questions qq ON qq.id = qans.question_id
      JOIN quiz_attempts qa ON qa.id = qans.attempt_id
      JOIN quizzes q ON q.id = qa.quiz_id
      WHERE qa.user_id = ? AND COALESCE(qa.attempt_status, 'completed') = 'completed'
      ORDER BY qa.id ASC, qans.id ASC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  // Track concept accuracy per attempt so we can measure genuine post-revision improvement
  const attemptConceptStats = new Map<
    string,
    {
      key: string;
      attemptId: number;
      quizId: number;
      title: string;
      at: string;
      correct: number;
      total: number;
    }
  >();

  // Only create/update entries for concepts that actually showed errors or low performance
  const conceptsWithAnyWeakness = new Set<string>();
  for (const r of answerRows) {
    const label = String(r.topic_tag || r.learning_objective || r.lesson_title || r.quiz_title || '').trim();
    if (!label) continue;
    const subjId = r.subject_id ? Number(r.subject_id) : null;
    const key = normalizeConceptKey(subjId, label);
    if (Number(r.is_correct || 0) === 0) {
      conceptsWithAnyWeakness.add(key);
    }
  }

  // Also include existing improvement_areas concepts so their progression stays tracked
  const existingRows = db
    .prepare('SELECT * FROM improvement_areas WHERE user_id = ?')
    .all(userId) as Array<Record<string, unknown>>;
  for (const ex of existingRows) {
    conceptsWithAnyWeakness.add(String(ex.concept_key));
  }

  for (const r of answerRows) {
    const label = String(r.topic_tag || r.learning_objective || r.lesson_title || r.quiz_title || '').trim();
    if (!label) continue;
    const subjId = r.subject_id ? Number(r.subject_id) : null;
    const key = normalizeConceptKey(subjId, label);
    if (!conceptsWithAnyWeakness.has(key)) continue;

    const at = String(r.completed_at || new Date().toISOString());
    const matId = r.source_material_id
      ? Number(r.source_material_id)
      : r.material_id
        ? Number(r.material_id)
        : null;
    const acc = ensureEntry(
      subjId,
      label,
      matId,
      r.unit_id ? Number(r.unit_id) : null,
      String(r.lesson_title || ''),
      at
    );

    const isCorrect = Number(r.is_correct || 0) === 1;
    if (isCorrect) acc.correctCount += 1;
    else {
      acc.wrongCount += 1;
      acc.evidence.push({
        type: 'quiz_error',
        id: Number(r.attempt_id),
        label: String(r.quiz_title || label),
        detail: sanitizeText(String(r.prompt || ''), 140),
        at,
        page: r.source_page ? Number(r.source_page) : null,
      });
    }

    const acKey = `${key}::${Number(r.attempt_id)}`;
    let ac = attemptConceptStats.get(acKey);
    if (!ac) {
      ac = {
        key,
        attemptId: Number(r.attempt_id),
        quizId: Number(r.quiz_id),
        title: String(r.quiz_title || label),
        at,
        correct: 0,
        total: 0,
      };
      attemptConceptStats.set(acKey, ac);
    }
    ac.total += 1;
    if (isCorrect) ac.correct += 1;
  }

  for (const ac of attemptConceptStats.values()) {
    const acc = map.get(ac.key);
    if (!acc) continue;
    const pct = Math.round((ac.correct / Math.max(1, ac.total)) * 100);
    acc.attemptScores.push({
      scorePct: pct,
      at: ac.at,
      quizId: ac.quizId,
      attemptId: ac.attemptId,
      title: ac.title,
    });
  }

  // B. AI Study Sessions weak concepts
  const aiSessions = db
    .prepare(`
      SELECT id, subject_id, material_id, unit_id, lesson_title, weak_concepts_json, updated_at, created_at
      FROM ai_study_sessions
      WHERE user_id = ? AND weak_concepts_json != '[]' AND weak_concepts_json != ''
      ORDER BY id ASC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  for (const s of aiSessions) {
    const weakList = parseJsonSafe<string[]>(s.weak_concepts_json, []);
    const at = String(s.updated_at || s.created_at || new Date().toISOString());
    for (const c of weakList) {
      if (!c || typeof c !== 'string' || !c.trim()) continue;
      const acc = ensureEntry(
        s.subject_id ? Number(s.subject_id) : null,
        c,
        s.material_id ? Number(s.material_id) : null,
        s.unit_id ? Number(s.unit_id) : null,
        String(s.lesson_title || ''),
        at
      );
      acc.aiWeakCount += 1;
      acc.evidence.push({
        type: 'ai_session',
        id: Number(s.id),
        label: String(s.lesson_title || c),
        detail: `AI Tutor Quick Check`,
        at,
      });
    }
  }

  // C. Focus Sessions weak points
  const focusRows = db
    .prepare(`
      SELECT id, subject_id, material_id, lesson_title, weak_points_json, status, correct_count, attempts_count, updated_at, created_at
      FROM focus_sessions
      WHERE user_id = ?
      ORDER BY id ASC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  for (const f of focusRows) {
    const pts = parseJsonSafe<string[]>(f.weak_points_json, []);
    const at = String(f.updated_at || f.created_at || new Date().toISOString());
    for (const p of pts) {
      if (!p || typeof p !== 'string' || !p.trim()) continue;
      const acc = ensureEntry(
        f.subject_id ? Number(f.subject_id) : null,
        p,
        f.material_id ? Number(f.material_id) : null,
        null,
        String(f.lesson_title || ''),
        at
      );
      acc.focusWeakCount += 1;
      acc.evidence.push({
        type: 'focus_session',
        id: Number(f.id),
        label: String(f.lesson_title || p),
        detail:
          f.status === 'completed'
            ? `Focus Recall (${Number(f.correct_count || 0)}/${Number(f.attempts_count || 0)})`
            : 'Focus Mode Active Recall',
        at,
      });
    }
  }

  // D. Active weaknesses table rows (for backward integration)
  const weakRows = db
    .prepare("SELECT * FROM weaknesses WHERE user_id = ? AND status = 'active'")
    .all(userId) as Array<Record<string, unknown>>;
  for (const w of weakRows) {
    const at = String(w.last_detected_at || new Date().toISOString());
    const acc = ensureEntry(
      w.subject_id ? Number(w.subject_id) : null,
      String(w.topic_name || ''),
      null,
      null,
      '',
      at
    );
    if (acc.attemptScores.length === 0 && Number(w.average_score || 0) >= 0) {
      acc.evidence.push({
        type: 'weakness',
        id: Number(w.id),
        label: String(w.topic_name || ''),
        detail: `Avg ${Number(w.average_score || 0)}% (${Number(w.evidence_count || 1)}x)`,
        at,
        scorePct: Number(w.average_score || 0),
      });
    }
  }

  // Also examine Focus Sessions completions as revision attempts for matching concepts
  const completedFocusBySubject = focusRows.filter((f) => f.status === 'completed');
  const completedAiRevisions = db
    .prepare("SELECT id, subject_id, lesson_title, completed_at, updated_at FROM ai_study_sessions WHERE user_id = ? AND status = 'completed'")
    .all(userId) as Array<Record<string, unknown>>;

  const existingByKey = new Map(existingRows.map((r) => [String(r.concept_key), r]));

  const tx = db.transaction(() => {
    for (const acc of map.values()) {
      acc.attemptScores.sort((a, b) => a.at.localeCompare(b.at));
      const prev = existingByKey.get(acc.conceptKey);

      const initialScore =
        acc.attemptScores.length > 0
          ? acc.attemptScores[0].scorePct
          : prev?.initial_score !== null && prev?.initial_score !== undefined
            ? Number(prev.initial_score)
            : null;
      const latestScore =
        acc.attemptScores.length > 0
          ? acc.attemptScores[acc.attemptScores.length - 1].scorePct
          : prev?.latest_score !== null && prev?.latest_score !== undefined
            ? Number(prev.latest_score)
            : null;

      const latestQuizAt = acc.attemptScores.length > 0 ? acc.attemptScores[acc.attemptScores.length - 1].at : null;
      const lastReviewedAt = prev?.last_reviewed_at ? String(prev.last_reviewed_at) : null;

      // Count real revision activities for this concept/subject after detection
      const matchingFocusCompleted = completedFocusBySubject.filter(
        (f) =>
          (f.subject_id && Number(f.subject_id) === acc.subjectId) ||
          String(f.lesson_title || '').toLowerCase().includes(acc.conceptLabel.toLowerCase())
      ).length;
      const matchingAiCompleted = completedAiRevisions.filter(
        (s) =>
          (s.subject_id && Number(s.subject_id) === acc.subjectId) ||
          String(s.lesson_title || '').toLowerCase().includes(acc.conceptLabel.toLowerCase())
      ).length;

      const dbRevisionAttempts = prev ? Number(prev.revision_attempts || 0) : 0;
      const revisionAttempts = Math.max(dbRevisionAttempts, matchingFocusCompleted);

      // Strict Feedback Loop Rules:
      // 1. Marked as 'improved' ONLY with genuine new assessment evidence after weakness detection
      let status = 'needs_review';
      if (
        acc.attemptScores.length >= 2 &&
        initialScore !== null &&
        latestScore !== null &&
        latestScore >= 75 &&
        latestScore > initialScore + 10
      ) {
        status = 'improved';
      } else if (acc.attemptScores.length === 1 && latestScore !== null && latestScore >= 85 && acc.wrongCount === 0) {
        status = 'improved';
      } else if (
        acc.attemptScores.length >= 2 &&
        initialScore !== null &&
        latestScore !== null &&
        latestScore > initialScore
      ) {
        status = 'improving';
      } else if (
        lastReviewedAt &&
        (!latestQuizAt || lastReviewedAt.slice(0, 19) > latestQuizAt.slice(0, 19))
      ) {
        // Reviewed via button/session AFTER last quiz -> awaiting new evidence, NEVER falsely marked improved!
        status = 'in_progress';
      } else if (acc.wrongCount >= 3 || (acc.wrongCount >= 2 && revisionAttempts >= 1 && (latestScore ?? 0) < 60)) {
        status = 'repeated_mistakes';
      } else if (acc.attemptScores.length === 0 && (acc.aiWeakCount > 0 || acc.focusWeakCount > 0)) {
        status = 'awaiting_evidence';
      } else if (matchingAiCompleted > 0 && latestScore !== null && latestScore < 70) {
        status = 'needs_practice';
      } else {
        status = 'needs_review';
      }

      // Build honest bilingual reason + recommendation
      let reasonAr = '';
      let reasonEn = '';
      let actionAr = '';
      let actionEn = '';

      if (status === 'improved') {
        reasonAr = `مستواك اتحسّن في "${acc.conceptLabel}" بناءً على نتيجة كويز أحدث (${initialScore ?? '-'}% ← ${latestScore ?? '-'}%).`;
        reasonEn = `Improved in "${acc.conceptLabel}" verified by a newer quiz (${initialScore ?? '-'}% → ${latestScore ?? '-'}%).`;
        actionAr = 'كمل تدريب خفيف للحفاظ على مستواك.';
        actionEn = 'Keep periodic light practice to retain mastery.';
      } else if (status === 'improving') {
        reasonAr = `في تحسن حقيقي في "${acc.conceptLabel}" (${initialScore}% ← ${latestScore}%)، محتاج تثبيت أكتر.`;
        reasonEn = `Genuine progress on "${acc.conceptLabel}" (${initialScore}% → ${latestScore}%), needs one more check.`;
        actionAr = 'حل كويز قصير كمان للتأكد من الإتقان.';
        actionEn = 'Take a short practice quiz to confirm full mastery.';
      } else if (status === 'in_progress') {
        reasonAr = `سجّلت إنك راجعت "${acc.conceptLabel}"، بس لسه مستنيين حل كويز جديد يأكد التحسن.`;
        reasonEn = `Marked as reviewed for "${acc.conceptLabel}" — waiting for a new quiz check to verify improvement.`;
        actionAr = 'ابدأ كويز تشخيصي قصير عشان نثبت التحسن بالأدلة.';
        actionEn = 'Start a quick diagnostic quiz to verify improvement with evidence.';
      } else if (status === 'repeated_mistakes') {
        reasonAr = `تكررت الأخطاء (${acc.wrongCount} مرة) في "${acc.conceptLabel}" رغم المحاولات.`;
        reasonEn = `Repeated errors (${acc.wrongCount}x) recorded on "${acc.conceptLabel}".`;
        actionAr = 'ارجع للشرح خطوة بخطوة مع المعلم الذكي وبعدها تدريب موجّه.';
        actionEn = 'Re-explain step-by-step with AI Assistant then do targeted practice.';
      } else if (status === 'needs_practice') {
        reasonAr = `خلصت شرح "${acc.conceptLabel}"، لكن الدرجة في التطبيق (${latestScore ?? 0}%) بتقول محتاج حل أسئلة أكتر.`;
        reasonEn = `You completed studying "${acc.conceptLabel}", but application score (${latestScore ?? 0}%) shows you need more practice.`;
        actionAr = 'تدرّب على أسئلة تطبيقية متدرجة على المفهوم ده.';
        actionEn = 'Practice targeted application questions on this concept.';
      } else if (status === 'awaiting_evidence') {
        reasonAr = `ظهرت صعوبة أثناء المذاكرة أو Focus Mode في "${acc.conceptLabel}" بدون اختبار كامل بعد.`;
        reasonEn = `Concept flagged during study/Focus Mode on "${acc.conceptLabel}", not yet assessed by a quiz.`;
        actionAr = 'اختبر نفسك بكويز قصير على المفهوم ده.';
        actionEn = 'Take a short diagnostic check on this concept.';
      } else {
        reasonAr = `ظهرت ${acc.wrongCount > 0 ? `${acc.wrongCount} أخطاء` : 'إشارات ضعف'} في "${acc.conceptLabel}".`;
        reasonEn = `${acc.wrongCount > 0 ? `${acc.wrongCount} mistake(s)` : 'Weakness signals'} detected in "${acc.conceptLabel}".`;
        actionAr = 'راجع الجزء من المادة الأصلية أو مع المعلم الذكي.';
        actionEn = 'Review this concept from your material or AI Assistant.';
      }

      const trimmedEvidence = acc.evidence.slice(-8);

      if (!prev) {
        const ins = db
          .prepare(`
            INSERT INTO improvement_areas (
              user_id, subject_id, material_id, unit_id, lesson_title, concept_key, concept_label,
              reason_ar, reason_en, status, first_detected_at, last_activity_at, revision_attempts,
              initial_score, latest_score, evidence_json, recommended_action_ar, recommended_action_en
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            userId,
            acc.subjectId,
            acc.materialId,
            acc.unitId,
            acc.lessonTitle,
            acc.conceptKey,
            acc.conceptLabel,
            reasonAr,
            reasonEn,
            status,
            acc.firstDetectedAt,
            acc.lastActivityAt,
            revisionAttempts,
            initialScore,
            latestScore,
            JSON.stringify(trimmedEvidence),
            actionAr,
            actionEn
          );

        db.prepare(`
          INSERT INTO improvement_events (
            user_id, improvement_id, event_type, score_before, score_after, note_ar, note_en, source_type
          ) VALUES (?, ?, 'detected', ?, ?, ?, ?, 'system')
        `).run(userId, Number(ins.lastInsertRowid), initialScore, latestScore, reasonAr, reasonEn);
      } else {
        const prevStatus = String(prev.status);
        db.prepare(`
          UPDATE improvement_areas
          SET subject_id = COALESCE(?, subject_id),
              material_id = COALESCE(?, material_id),
              unit_id = COALESCE(?, unit_id),
              lesson_title = CASE WHEN ? != '' THEN ? ELSE lesson_title END,
              reason_ar = ?,
              reason_en = ?,
              status = ?,
              last_activity_at = ?,
              revision_attempts = ?,
              initial_score = COALESCE(initial_score, ?),
              latest_score = COALESCE(?, latest_score),
              evidence_json = ?,
              recommended_action_ar = ?,
              recommended_action_en = ?,
              updated_at = datetime('now')
          WHERE id = ? AND user_id = ?
        `).run(
          acc.subjectId,
          acc.materialId,
          acc.unitId,
          acc.lessonTitle,
          acc.lessonTitle,
          reasonAr,
          reasonEn,
          status,
          acc.lastActivityAt,
          revisionAttempts,
          initialScore,
          latestScore,
          JSON.stringify(trimmedEvidence),
          actionAr,
          actionEn,
          prev.id,
          userId
        );

        if (prevStatus !== status) {
          db.prepare(`
            INSERT INTO improvement_events (
              user_id, improvement_id, event_type, score_before, score_after, note_ar, note_en, source_type
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'system')
          `).run(
            userId,
            Number(prev.id),
            status === 'improved' ? 'verified_improved' : 'status_updated',
            prev.latest_score !== null && prev.latest_score !== undefined ? Number(prev.latest_score) : null,
            latestScore,
            reasonAr,
            reasonEn
          );
        }
      }
    }
  });

  tx();
}

interface EnrichedImprovementRow {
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
  status: string;
  first_detected_at: string;
  last_activity_at: string;
  last_reviewed_at: string | null;
  revision_attempts: number;
  initial_score: number | null;
  latest_score: number | null;
  recommended_action_ar: string;
  recommended_action_en: string;
  evidence: ConceptAccumulator['evidence'];
}

function getEnrichedImprovementAreas(userId: number): EnrichedImprovementRow[] {
  const rows = db
    .prepare(`
      SELECT ia.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title, m.original_name as material_original_name
      FROM improvement_areas ia
      LEFT JOIN subjects s ON s.id = ia.subject_id
      LEFT JOIN materials m ON m.id = ia.material_id
      WHERE ia.user_id = ?
      ORDER BY
        CASE ia.status
          WHEN 'repeated_mistakes' THEN 1
          WHEN 'needs_review' THEN 2
          WHEN 'needs_practice' THEN 3
          WHEN 'in_progress' THEN 4
          WHEN 'awaiting_evidence' THEN 5
          WHEN 'improving' THEN 6
          WHEN 'improved' THEN 7
          ELSE 8
        END ASC,
        ia.last_activity_at DESC
    `)
    .all(userId) as Array<Omit<EnrichedImprovementRow, 'evidence'> & { evidence_json?: string }>;

  return rows.map((r) => ({
    ...r,
    evidence: parseJsonSafe<ConceptAccumulator['evidence']>(r.evidence_json, []),
  }));
}

// =========================================================================
// 2. WEEKEND IMPROVEMENT PLAN GENERATOR (FRIDAY & SATURDAY)
// =========================================================================
function findUpcomingFridayAndSaturday(refDate = todayIso()): {
  fridayDate: string;
  saturdayDate: string;
  fallbackDate: string | null;
} {
  let fridayDate = refDate;
  for (let i = 0; i < 8; i++) {
    const candidate = addDaysIso(refDate, i);
    if (dayOfWeekSatToFri(candidate) === 6) {
      fridayDate = candidate;
      break;
    }
  }
  const saturdayDate = addDaysIso(fridayDate, 1);
  return { fridayDate, saturdayDate, fallbackDate: null };
}

interface WeekendPlanDraftItem {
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

function findAvailableWindowsOnDate(
  userId: number,
  dateIso: string,
  durationMinutes: number,
  alreadyClaimed: Array<[number, number]>
): { startTime: string; endTime: string } | null {
  const profile = db
    .prepare('SELECT available_windows_json FROM student_profiles WHERE user_id = ?')
    .get(userId) as { available_windows_json: string } | undefined;

  let windows = ['10:00-13:00', '16:00-19:00', '19:30-21:30'];
  const parsed = parseJsonSafe<string[]>(profile?.available_windows_json, []);
  if (parsed.length > 0) {
    windows = Array.from(new Set(['10:00-13:00', ...parsed]));
  }

  const satFriDay = dayOfWeekSatToFri(dateIso);
  const fixedComms = db
    .prepare('SELECT start_time, end_time FROM weekly_commitments WHERE user_id = ? AND day_of_week = ? AND is_fixed = 1')
    .all(userId, satFriDay) as Array<{ start_time: string; end_time: string }>;

  const existingTasks = db
    .prepare(
      "SELECT start_time, end_time FROM tasks WHERE user_id = ? AND scheduled_date = ? AND status NOT IN ('missed', 'postponed', 'rescheduled')"
    )
    .all(userId, dateIso) as Array<{ start_time: string; end_time: string }>;

  const occupied: Array<[number, number]> = [
    ...fixedComms.map((c): [number, number] => [timeToMinutes(c.start_time), timeToMinutes(c.end_time)]),
    ...existingTasks.map((t): [number, number] => [timeToMinutes(t.start_time), timeToMinutes(t.end_time)]),
    ...alreadyClaimed,
  ];

  for (const win of windows) {
    const [sStr, eStr] = win.split('-');
    if (!sStr || !eStr) continue;
    let cursor = timeToMinutes(sStr);
    const wEnd = timeToMinutes(eStr);
    while (cursor + durationMinutes <= wEnd) {
      const end = cursor + durationMinutes;
      const overlaps = occupied.some(([oS, oE]) => cursor < oE && end > oS);
      if (!overlaps) {
        return { startTime: minutesToTime(cursor), endTime: minutesToTime(end) };
      }
      cursor += 15;
    }
  }

  return null;
}

function generateWeekendPlanDraft(userId: number, offsetVariant = 0) {
  const { fridayDate, saturdayDate } = findUpcomingFridayAndSaturday();
  const areas = getEnrichedImprovementAreas(userId).filter((a) => a.status !== 'improved');
  const unfinishedTasks = db
    .prepare(`
      SELECT t.*, s.name as subject_name, s.name_ar as subject_name_ar
      FROM tasks t
      LEFT JOIN subjects s ON s.id = t.subject_id
      WHERE t.user_id = ? AND t.task_type != 'break'
        AND (t.status IN ('missed', 'postponed') OR (t.status = 'pending' AND t.scheduled_date <= ?))
      ORDER BY t.priority DESC, t.scheduled_date ASC
      LIMIT 6
    `)
    .all(userId, todayIso()) as Array<Record<string, unknown>>;

  const subjects = db
    .prepare('SELECT id, name, name_ar, progress_percent FROM subjects WHERE user_id = ? AND COALESCE(is_archived, 0) = 0 ORDER BY progress_percent ASC')
    .all(userId) as Array<{ id: number; name: string; name_ar: string; progress_percent: number }>;

  const commitmentsFri = db
    .prepare('SELECT title, start_time, end_time FROM weekly_commitments WHERE user_id = ? AND day_of_week = ? AND is_fixed = 1')
    .all(userId, 6) as Array<{ title: string; start_time: string; end_time: string }>;
  const commitmentsSat = db
    .prepare('SELECT title, start_time, end_time FROM weekly_commitments WHERE user_id = ? AND day_of_week = ? AND is_fixed = 1')
    .all(userId, 0) as Array<{ title: string; start_time: string; end_time: string }>;

  const candidatePool: Array<{
    title: string;
    description: string;
    durationMinutes: number;
    subjectId: number | null;
    subjectName: string;
    subjectNameAr: string;
    materialId: number | null;
    taskType: 'review' | 'practice' | 'quiz' | 'study';
    reasonAr: string;
    reasonEn: string;
    improvementId?: number | null;
  }> = [];

  for (const area of areas.slice(0, 4)) {
    const subjAr = String(area.subject_name_ar || area.subject_name || 'عام');
    const subjEn = String(area.subject_name || 'General');
    candidatePool.push({
      title: `مراجعة: ${area.concept_label}`,
      description: `مراجعة نقطة تحتاج تحسين في ${subjAr} مع حل تدريب تطبيقي قصير`,
      durationMinutes: 30,
      subjectId: area.subject_id ? Number(area.subject_id) : null,
      subjectName: subjEn,
      subjectNameAr: subjAr,
      materialId: area.material_id ? Number(area.material_id) : null,
      taskType: area.status === 'needs_practice' ? 'practice' : 'review',
      reasonAr: String(area.reason_ar || `موصى به لتقوية ${area.concept_label}`),
      reasonEn: String(area.reason_en || `Recommended to strengthen ${area.concept_label}`),
      improvementId: Number(area.id),
    });
  }

  for (const t of unfinishedTasks) {
    if (candidatePool.length >= 5) break;
    const subjAr = String(t.subject_name_ar || t.subject_name || 'عام');
    const subjEn = String(t.subject_name || 'General');
    candidatePool.push({
      title: `استكمال: ${String(t.title)}`,
      description: `إنجاز مهمة متأخرة من خطة الأسبوع في ${subjAr}`,
      durationMinutes: Math.min(45, Math.max(20, Number(t.duration_minutes || 30))),
      subjectId: t.subject_id ? Number(t.subject_id) : null,
      subjectName: subjEn,
      subjectNameAr: subjAr,
      materialId: t.material_id ? Number(t.material_id) : null,
      taskType: 'study',
      reasonAr: 'مهمة غير مكتملة من أيام سابقة تحتاج استكمال.',
      reasonEn: 'Unfinished scheduled task carried over for completion.',
      improvementId: null,
    });
  }

  // Fill balanced practice/quiz checkpoint if student has few items
  if (candidatePool.length < 3 && subjects.length > 0) {
    const lowest = subjects[offsetVariant % subjects.length] || subjects[0];
    candidatePool.push({
      title: `اختبار تشخيصي قصير في ${lowest.name_ar || lowest.name}`,
      description: `تقييم سريع لقياس مدى التمكن بعد المراجعة`,
      durationMinutes: 25,
      subjectId: lowest.id,
      subjectName: lowest.name,
      subjectNameAr: lowest.name_ar || lowest.name,
      materialId: null,
      taskType: 'quiz',
      reasonAr: `أقل مادة حالياً من حيث التقدم (${lowest.progress_percent}%).`,
      reasonEn: `Lowest current subject progress (${lowest.progress_percent}%).`,
      improvementId: null,
    });
  }

  const rotatedPool =
    offsetVariant > 0 && candidatePool.length > 1
      ? [...candidatePool.slice(offsetVariant % candidatePool.length), ...candidatePool.slice(0, offsetVariant % candidatePool.length)]
      : candidatePool;

  const existingTitlesThisWeekend = new Set(
    (
      db
        .prepare("SELECT title FROM tasks WHERE user_id = ? AND scheduled_date IN (?, ?) AND status != 'missed'")
        .all(userId, fridayDate, saturdayDate) as Array<{ title: string }>
    ).map((r) => r.title.trim().toLowerCase())
  );

  const items: WeekendPlanDraftItem[] = [];
  const claimedFri: Array<[number, number]> = [];
  const claimedSat: Array<[number, number]> = [];
  let idxCounter = 1;

  for (let i = 0; i < rotatedPool.length && items.length < 5; i++) {
    const c = rotatedPool[i];
    if (existingTitlesThisWeekend.has(c.title.trim().toLowerCase())) continue;

    const preferSaturday = i % 2 === 1;
    const primaryDate = preferSaturday ? saturdayDate : fridayDate;
    const secondaryDate = preferSaturday ? fridayDate : saturdayDate;
    const primaryClaimed = preferSaturday ? claimedSat : claimedFri;
    const secondaryClaimed = preferSaturday ? claimedFri : claimedSat;

    let chosenDate = primaryDate;
    let dayKey: WeekendPlanDraftItem['dayKey'] = preferSaturday ? 'saturday' : 'friday';
    let slot = findAvailableWindowsOnDate(userId, primaryDate, c.durationMinutes, primaryClaimed);
    let targetClaimed = primaryClaimed;

    if (!slot) {
      slot = findAvailableWindowsOnDate(userId, secondaryDate, c.durationMinutes, secondaryClaimed);
      if (slot) {
        chosenDate = secondaryDate;
        dayKey = preferSaturday ? 'friday' : 'saturday';
        targetClaimed = secondaryClaimed;
      }
    }

    // If both Friday and Saturday are completely blocked by fixed commitments, find next open weekday
    if (!slot) {
      for (let d = 2; d <= 5; d++) {
        const altDate = addDaysIso(fridayDate, d);
        const altSlot = findAvailableWindowsOnDate(userId, altDate, c.durationMinutes, []);
        if (altSlot) {
          chosenDate = altDate;
          dayKey = 'alternative';
          slot = altSlot;
          break;
        }
      }
    }

    if (!slot) continue;

    if (dayKey !== 'alternative') {
      targetClaimed.push([timeToMinutes(slot.startTime), timeToMinutes(slot.endTime) + 15]);
    }

    items.push({
      tempId: `wk-${idxCounter++}`,
      dayKey,
      scheduledDate: chosenDate,
      startTime: slot.startTime,
      endTime: slot.endTime,
      durationMinutes: c.durationMinutes,
      subjectId: c.subjectId,
      subjectName: c.subjectName,
      subjectNameAr: c.subjectNameAr,
      materialId: c.materialId,
      title: c.title,
      description: c.description,
      taskType: c.taskType,
      reasonAr: c.reasonAr,
      reasonEn: c.reasonEn,
      improvementId: c.improvementId || null,
    });
  }

  // Insert one restorative short break on Friday if >= 2 Friday items and slot available
  const friItems = items.filter((it) => it.dayKey === 'friday');
  if (friItems.length >= 2) {
    const afterFirstEnd = timeToMinutes(friItems[0].endTime);
    const breakEnd = afterFirstEnd + 15;
    const overlapsExisting = claimedFri.some(([s, e]) => afterFirstEnd < e - 15 && breakEnd > s);
    if (!overlapsExisting && breakEnd <= 22 * 60) {
      items.push({
        tempId: `wk-break-1`,
        dayKey: 'friday',
        scheduledDate: fridayDate,
        startTime: minutesToTime(afterFirstEnd),
        endTime: minutesToTime(breakEnd),
        durationMinutes: 15,
        subjectId: null,
        subjectName: 'Break',
        subjectNameAr: 'استراحة',
        materialId: null,
        title: 'استراحة قصيرة لتجديد التركيز',
        description: 'استراحة متوازنة بين جلسات مراجعة عطلة نهاية الأسبوع',
        taskType: 'break',
        reasonAr: 'استراحة قصيرة تمنع الإرهاق وتحسن التثبيت.',
        reasonEn: 'Short recharge break between revision blocks.',
        improvementId: null,
      });
    }
  }

  items.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate) || a.startTime.localeCompare(b.startTime));

  const latestAccepted = db
    .prepare('SELECT id, status, accepted_at FROM weekend_improvement_plans WHERE user_id = ? AND friday_date = ? ORDER BY id DESC LIMIT 1')
    .get(userId, fridayDate) as { id: number; status: string; accepted_at: string | null } | undefined;

  return {
    fridayDate,
    saturdayDate,
    hasFixedConflictsFri: commitmentsFri.length > 0,
    hasFixedConflictsSat: commitmentsSat.length > 0,
    commitmentsFri,
    commitmentsSat,
    existingPlanStatus: latestAccepted?.status || null,
    acceptedAt: latestAccepted?.accepted_at || null,
    items,
  };
}

// =========================================================================
// 3. OVERVIEW ANALYTICS ENDPOINT
// =========================================================================
reportsRouter.get('/reports/overview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const bounds = resolveDateBounds(req.query.period, req.query.startDate, req.query.endDate);
  const trendPeriod: TrendPeriod = ['month', '3m', '6m', 'all'].includes(String(req.query.trendPeriod))
    ? (String(req.query.trendPeriod) as TrendPeriod)
    : '3m';
  const search = sanitizeText(req.query.search, 120).toLowerCase();
  const bypassCache = req.query.refresh === '1' || req.query.refresh === 'true';
  const cacheKey = `${userId}:${bounds.period}:${bounds.startDate || ''}:${bounds.endDate || ''}:${trendPeriod}:${search}`;

  if (!bypassCache) {
    const cached = getCachedReportsOverview<Record<string, unknown>>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }
  }

  syncImprovementAreas(userId);
  recalculateStudentState(userId);

  const snapshot = getDashboardSnapshot(userId);
  const subjects = db
    .prepare('SELECT * FROM subjects WHERE user_id = ? AND COALESCE(is_archived, 0) = 0 ORDER BY id ASC')
    .all(userId) as Array<Record<string, unknown>>;

  const allTasks = db
    .prepare(`
      SELECT t.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color
      FROM tasks t
      LEFT JOIN subjects s ON s.id = t.subject_id
      WHERE t.user_id = ? AND t.task_type != 'break'
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const allStudySessions = db
    .prepare('SELECT * FROM study_sessions WHERE user_id = ?')
    .all(userId) as Array<Record<string, unknown>>;
  const allAiSessions = db
    .prepare('SELECT * FROM ai_study_sessions WHERE user_id = ?')
    .all(userId) as Array<Record<string, unknown>>;
  const allFocusSessions = db
    .prepare('SELECT * FROM focus_sessions WHERE user_id = ?')
    .all(userId) as Array<Record<string, unknown>>;
  const allQuizAttempts = db
    .prepare(`
      SELECT qa.*, q.subject_id, q.title as quiz_title, q.difficulty, q.source_type, q.lesson_title,
             s.name as subject_name, s.name_ar as subject_name_ar
      FROM quiz_attempts qa
      JOIN quizzes q ON q.id = qa.quiz_id
      LEFT JOIN subjects s ON s.id = q.subject_id
      WHERE qa.user_id = ? AND COALESCE(qa.attempt_status, 'completed') = 'completed'
      ORDER BY qa.id ASC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const filteredSubjects = search
    ? subjects.filter(
        (s) =>
          String(s.name || '').toLowerCase().includes(search) ||
          String(s.name_ar || '').toLowerCase().includes(search)
      )
    : subjects;

  // Period filtering
  const periodTasks = allTasks.filter((t) => inDateRange(t.scheduled_date, bounds.startDate, bounds.endDate));
  const completedPeriodTasks = periodTasks.filter((t) => t.status === 'completed');
  const periodQuizzes = allQuizAttempts.filter((a) => inDateRange(a.completed_at, bounds.startDate, bounds.endDate));

  // Real study minutes across study_sessions + completed AI/Focus sessions (avoid double counting same task)
  const taskSessionIds = new Set<number>();
  let totalStudyMinutes = 0;
  for (const ss of allStudySessions) {
    const dt = ss.ended_at || ss.started_at;
    if (!inDateRange(dt, bounds.startDate, bounds.endDate)) continue;
    if (ss.task_id) taskSessionIds.add(Number(ss.task_id));
    totalStudyMinutes += Math.max(0, Number(ss.duration_minutes || 0));
  }
  for (const t of completedPeriodTasks) {
    if (!taskSessionIds.has(Number(t.id))) {
      totalStudyMinutes += Math.max(0, Number(t.duration_minutes || 0));
    }
  }
  for (const ai of allAiSessions) {
    const dt = ai.completed_at || ai.updated_at || ai.created_at;
    if (!inDateRange(dt, bounds.startDate, bounds.endDate)) continue;
    if (!ai.task_id && Number(ai.elapsed_seconds || 0) > 0) {
      totalStudyMinutes += Math.round(Number(ai.elapsed_seconds) / 60);
    }
  }
  for (const f of allFocusSessions) {
    const dt = f.completed_at || f.updated_at || f.created_at;
    if (!inDateRange(dt, bounds.startDate, bounds.endDate)) continue;
    if (!f.task_id && Number(f.elapsed_seconds || 0) > 0) {
      totalStudyMinutes += Math.round(Number(f.elapsed_seconds) / 60);
    }
  }

  const avgQuizScore =
    periodQuizzes.length > 0
      ? Math.round(periodQuizzes.reduce((sum, a) => sum + Number(a.percentage || 0), 0) / periodQuizzes.length)
      : 0;

  const taskCompletionRate =
    periodTasks.length > 0 ? Math.round((completedPeriodTasks.length / periodTasks.length) * 100) : 0;

  const overallProgress =
    filteredSubjects.length > 0
      ? Math.round(
          filteredSubjects.reduce((sum, s) => sum + Number(s.progress_percent || 0), 0) / filteredSubjects.length
        )
      : Number(snapshot.stats?.overallProgress || 0);

  // Previous equivalent period deltas (honest comparison — null when no previous data exists)
  let prevCompletedTasks = 0;
  let prevStudyMinutes = 0;
  let prevQuizAvg: number | null = null;
  let hasPrevPeriodData = false;

  if (bounds.prevStartDate && bounds.prevEndDate) {
    const prevTasks = allTasks.filter((t) => inDateRange(t.scheduled_date, bounds.prevStartDate, bounds.prevEndDate));
    prevCompletedTasks = prevTasks.filter((t) => t.status === 'completed').length;
    const prevQuizzes = allQuizAttempts.filter((a) =>
      inDateRange(a.completed_at, bounds.prevStartDate, bounds.prevEndDate)
    );
    for (const ss of allStudySessions) {
      if (inDateRange(ss.ended_at || ss.started_at, bounds.prevStartDate, bounds.prevEndDate)) {
        prevStudyMinutes += Math.max(0, Number(ss.duration_minutes || 0));
      }
    }
    if (prevQuizzes.length > 0) {
      prevQuizAvg = Math.round(
        prevQuizzes.reduce((sum, a) => sum + Number(a.percentage || 0), 0) / prevQuizzes.length
      );
    }
    hasPrevPeriodData = prevTasks.length > 0 || prevStudyMinutes > 0 || prevQuizzes.length > 0;
  }

  const quizDelta = prevQuizAvg !== null && periodQuizzes.length > 0 ? avgQuizScore - prevQuizAvg : null;
  const tasksDelta = hasPrevPeriodData ? completedPeriodTasks.length - prevCompletedTasks : null;
  const studyTimeDeltaPercent =
    prevStudyMinutes > 0 ? Math.round(((totalStudyMinutes - prevStudyMinutes) / prevStudyMinutes) * 100) : null;

  // Subject Performance breakdown
  const subjectPerformance = filteredSubjects.map((s) => {
    const sId = Number(s.id);
    const sTasks = periodTasks.filter((t) => Number(t.subject_id) === sId);
    const sDone = sTasks.filter((t) => t.status === 'completed');
    const sQuizzes = periodQuizzes.filter((a) => Number(a.subject_id) === sId);
    const sQuizAvg =
      sQuizzes.length > 0
        ? Math.round(sQuizzes.reduce((sum, a) => sum + Number(a.percentage || 0), 0) / sQuizzes.length)
        : null;
    const sAiDone = allAiSessions.filter((ai) => Number(ai.subject_id) === sId && ai.status === 'completed').length;
    const sFocusDone = allFocusSessions.filter((f) => Number(f.subject_id) === sId && f.status === 'completed').length;

    const scoreValue =
      sQuizAvg !== null
        ? Math.round(sQuizAvg * 0.6 + (sTasks.length > 0 ? (sDone.length / sTasks.length) * 100 : sQuizAvg) * 0.4)
        : Number(s.progress_percent || 0);

    return {
      subjectId: sId,
      name: String(s.name),
      nameAr: String(s.name_ar || s.name),
      color: String(s.color || '#6D28D9'),
      progressPercent: Number(s.progress_percent || 0),
      scorePercent: scoreValue,
      tasksTotal: sTasks.length,
      tasksCompleted: sDone.length,
      quizzesCount: sQuizzes.length,
      quizAverage: sQuizAvg,
      completedLessonsCount: sAiDone,
      focusRevisionsCount: sFocusDone,
    };
  });

  // Progress Over Time curve points
  const trendStart =
    trendPeriod === 'month'
      ? addDaysIso(todayIso(), -29)
      : trendPeriod === '3m'
        ? addDaysIso(todayIso(), -89)
        : trendPeriod === '6m'
          ? addDaysIso(todayIso(), -179)
          : null;

  const progressPointsMap = new Map<string, { date: string; quizScores: number[]; tasksDone: number; tasksTotal: number }>();
  for (const a of allQuizAttempts) {
    const d = String(a.completed_at || '').slice(0, 10);
    if (!d || (trendStart && d < trendStart)) continue;
    const entry = progressPointsMap.get(d) || { date: d, quizScores: [], tasksDone: 0, tasksTotal: 0 };
    entry.quizScores.push(Number(a.percentage || 0));
    progressPointsMap.set(d, entry);
  }
  for (const t of allTasks) {
    const d = String(t.scheduled_date || '').slice(0, 10);
    if (!d || (trendStart && d < trendStart)) continue;
    if (d > todayIso()) continue;
    const entry = progressPointsMap.get(d) || { date: d, quizScores: [], tasksDone: 0, tasksTotal: 0 };
    entry.tasksTotal += 1;
    if (t.status === 'completed') entry.tasksDone += 1;
    progressPointsMap.set(d, entry);
  }

  const progressSeries = Array.from(progressPointsMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-16)
    .map((pt) => {
      const avgQ =
        pt.quizScores.length > 0
          ? Math.round(pt.quizScores.reduce((s, v) => s + v, 0) / pt.quizScores.length)
          : null;
      const taskPct = pt.tasksTotal > 0 ? Math.round((pt.tasksDone / pt.tasksTotal) * 100) : null;
      const value =
        avgQ !== null && taskPct !== null
          ? Math.round(avgQ * 0.6 + taskPct * 0.4)
          : avgQ !== null
            ? avgQ
            : taskPct ?? 0;
      return {
        date: pt.date,
        value,
        quizAvg: avgQ,
        tasksDone: pt.tasksDone,
        tasksTotal: pt.tasksTotal,
      };
    });

  // Study Performance & Consistency Analytics
  const weekdayNames = [
    { key: 0, ar: 'السبت', en: 'Sat' },
    { key: 1, ar: 'الأحد', en: 'Sun' },
    { key: 2, ar: 'الإثنين', en: 'Mon' },
    { key: 3, ar: 'الثلاثاء', en: 'Tue' },
    { key: 4, ar: 'الأربعاء', en: 'Wed' },
    { key: 5, ar: 'الخميس', en: 'Thu' },
    { key: 6, ar: 'الجمعة', en: 'Fri' },
  ];
  const weekdayMap = weekdayNames.map((w) => ({
    ...w,
    minutes: 0,
    completedTasks: 0,
    plannedTasks: 0,
    revisions: 0,
  }));

  for (const t of periodTasks) {
    const d = String(t.scheduled_date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    const idx = dayOfWeekSatToFri(d);
    weekdayMap[idx].plannedTasks += 1;
    if (t.status === 'completed') {
      weekdayMap[idx].completedTasks += 1;
      weekdayMap[idx].minutes += Number(t.duration_minutes || 0);
      if (t.task_type === 'review') weekdayMap[idx].revisions += 1;
    }
  }
  for (const f of allFocusSessions) {
    const d = String(f.completed_at || f.updated_at || '').slice(0, 10);
    if (!inDateRange(d, bounds.startDate, bounds.endDate)) continue;
    const idx = dayOfWeekSatToFri(d);
    if (f.status === 'completed') {
      weekdayMap[idx].revisions += 1;
    }
  }

  const distinctStudyDays = new Set<string>();
  for (const t of completedPeriodTasks) distinctStudyDays.add(String(t.scheduled_date).slice(0, 10));
  for (const ai of allAiSessions) {
    const dt = String(ai.completed_at || ai.updated_at || '').slice(0, 10);
    if (inDateRange(dt, bounds.startDate, bounds.endDate) && (ai.status === 'completed' || Number(ai.elapsed_seconds || 0) >= 60)) {
      distinctStudyDays.add(dt);
    }
  }

  const totalSpanDays =
    bounds.startDate && bounds.endDate
      ? Math.max(
          1,
          Math.round(
            (new Date(`${bounds.endDate}T00:00:00Z`).getTime() - new Date(`${bounds.startDate}T00:00:00Z`).getTime()) /
              86_400_000
          ) + 1
        )
      : Math.max(1, distinctStudyDays.size);

  const postponedOrMissedCount = periodTasks.filter((t) => ['missed', 'postponed', 'rescheduled'].includes(String(t.status))).length;
  const unfinishedCount = periodTasks.filter((t) => ['pending', 'in_progress'].includes(String(t.status))).length;
  const revisionSessionsCount =
    completedPeriodTasks.filter((t) => t.task_type === 'review').length +
    allFocusSessions.filter(
      (f) => f.status === 'completed' && inDateRange(f.completed_at || f.updated_at, bounds.startDate, bounds.endDate)
    ).length;

  // Quiz Analytics (deep breakdown + post-revision improvement check)
  const answerDetailRows = db
    .prepare(`
      SELECT qans.is_correct, qq.question_type, qq.difficulty, qq.topic_tag,
             qa.id as attempt_id, qa.completed_at, qa.percentage, q.subject_id,
             s.name as subject_name, s.name_ar as subject_name_ar
      FROM quiz_answers qans
      JOIN quiz_questions qq ON qq.id = qans.question_id
      JOIN quiz_attempts qa ON qa.id = qans.attempt_id
      JOIN quizzes q ON q.id = qa.quiz_id
      LEFT JOIN subjects s ON s.id = q.subject_id
      WHERE qa.user_id = ? AND COALESCE(qa.attempt_status, 'completed') = 'completed'
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const periodAnswerRows = answerDetailRows.filter((r) => inDateRange(r.completed_at, bounds.startDate, bounds.endDate));
  const correctAnswersCount = periodAnswerRows.filter((r) => Number(r.is_correct) === 1).length;
  const incorrectAnswersCount = periodAnswerRows.filter((r) => Number(r.is_correct) === 0).length;
  const unansweredAnswersCount = periodQuizzes.reduce((sum, a) => sum + Number(a.unanswered_count || 0), 0);

  const byQuestionTypeMap = new Map<string, { type: string; total: number; correct: number }>();
  const byDifficultyMap = new Map<string, { difficulty: string; total: number; correct: number }>();
  for (const r of periodAnswerRows) {
    const qType = String(r.question_type || 'mcq');
    const qDiff = String(r.difficulty || 'medium');
    const c = Number(r.is_correct) === 1 ? 1 : 0;

    const qt = byQuestionTypeMap.get(qType) || { type: qType, total: 0, correct: 0 };
    qt.total += 1;
    qt.correct += c;
    byQuestionTypeMap.set(qType, qt);

    const qd = byDifficultyMap.get(qDiff) || { difficulty: qDiff, total: 0, correct: 0 };
    qd.total += 1;
    qd.correct += c;
    byDifficultyMap.set(qDiff, qd);
  }

  // Improvement Areas + Weekend Plan + Achievements
  const improvementAreas = getEnrichedImprovementAreas(userId);
  const filteredImprovements = search
    ? improvementAreas.filter(
        (a) =>
          String(a.concept_label || '').toLowerCase().includes(search) ||
          String(a.subject_name || '').toLowerCase().includes(search) ||
          String(a.subject_name_ar || '').toLowerCase().includes(search)
      )
    : improvementAreas;

  const weekendPlan = generateWeekendPlanDraft(userId, 0);

  // Smart Quest Achievements & Skills
  const achievements = db
    .prepare('SELECT * FROM achievements WHERE user_id = ? ORDER BY unlocked_at DESC')
    .all(userId);
  const questProfile = db.prepare('SELECT * FROM quest_profiles WHERE user_id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;
  const questSkills = db
    .prepare('SELECT * FROM quest_skills WHERE user_id = ? ORDER BY level DESC, xp DESC')
    .all(userId);
  const questStages = db
    .prepare('SELECT * FROM quest_stage_progress WHERE user_id = ?')
    .all(userId) as Array<{ status: string }>;

  // Evidence-grounded Key AI Insights (zero generic fluff, zero Mind Space private leakage)
  const topNeedArea = improvementAreas.find((a) => a.status !== 'improved');
  const improvedCount = improvementAreas.filter((a) => a.status === 'improved').length;

  let keyInsightAr = '';
  let keyInsightEn = '';
  let keyInsightActionTarget: { nav: string; subjectId?: number | null; improvementId?: number | null } = {
    nav: 'improvement',
  };

  if (periodTasks.length === 0 && periodQuizzes.length === 0 && allAiSessions.length === 0) {
    keyInsightAr = 'مفيش أنشطة مذاكرة أو كويزات كافية متسجلة في الفترة دي لسه. ابدأ جلسة مذاكرة أو كويز قصير وهنحلل أداءك خطوة بخطوة.';
    keyInsightEn = 'There are not enough recorded study sessions or quizzes in this period yet. Complete a session or short quiz to unlock real insights.';
  } else if (topNeedArea) {
    const subjAr = String(topNeedArea.subject_name_ar || topNeedArea.subject_name || '');
    const subjEn = String(topNeedArea.subject_name || '');
    keyInsightAr = `${topNeedArea.reason_ar}${subjAr ? ` (${subjAr})` : ''}، وننصح بمراجعته وتطبيق أسئلة قصيرة عليه.`;
    keyInsightEn = `${topNeedArea.reason_en}${subjEn ? ` (${subjEn})` : ''}. Review and practice it next.`;
    keyInsightActionTarget = {
      nav: 'improvement',
      subjectId: topNeedArea.subject_id ? Number(topNeedArea.subject_id) : null,
      improvementId: Number(topNeedArea.id),
    };
  } else if (improvedCount > 0) {
    keyInsightAr = `مستواك بيتطور فعلاً: تحققت ${improvedCount} نقطة تحسن مؤكدة بنتائج كويزات أحدث، ومتوسط الكويزات ${avgQuizScore}%.`;
    keyInsightEn = `Measurable progress: ${improvedCount} topic(s) improved with verified quiz scores, averaging ${avgQuizScore}%.`;
  } else {
    keyInsightAr = `أتممت ${completedPeriodTasks.length} مهمة من أصل ${periodTasks.length}، ومتوسط كويزاتك ${periodQuizzes.length > 0 ? `${avgQuizScore}%` : 'بانتظار أول كويز'}.`;
    keyInsightEn = `Completed ${completedPeriodTasks.length} of ${periodTasks.length} tasks; quiz average is ${periodQuizzes.length > 0 ? `${avgQuizScore}%` : 'awaiting first quiz'}.`;
  }

  const passiveMaterialOpens = (
    db
      .prepare("SELECT COUNT(*) as c FROM material_activity WHERE user_id = ? AND action_type IN ('open', 'view', 'download')")
      .get(userId) as { c: number }
  ).c;

  const responsePayload = {
    periodBounds: bounds,
    kpis: {
      overallProgress,
      subjectsCount: filteredSubjects.length,
      completedTasks: completedPeriodTasks.length,
      plannedTasks: periodTasks.length,
      taskCompletionRate,
      studyMinutes: totalStudyMinutes,
      quizAverage: avgQuizScore,
      quizzesCompletedCount: periodQuizzes.length,
      hasComparison: hasPrevPeriodData,
      deltas: {
        tasksDelta,
        studyTimeDeltaPercent,
        quizDelta,
      },
    },
    aiKeyInsight: {
      textAr: keyInsightAr,
      textEn: keyInsightEn,
      target: keyInsightActionTarget,
      hasRealData: periodTasks.length > 0 || periodQuizzes.length > 0 || improvementAreas.length > 0,
    },
    subjectPerformance,
    progressSeries,
    studyConsistency: {
      activeDays: distinctStudyDays.size,
      totalDaysInPeriod: Math.min(totalSpanDays, 365),
      plannedCount: periodTasks.length,
      completedCount: completedPeriodTasks.length,
      unfinishedCount,
      postponedOrMissedCount,
      revisionSessionsCount,
      passiveFileOpensCount: passiveMaterialOpens,
      byWeekday: weekdayMap,
    },
    quizAnalytics: {
      totalAttempts: periodQuizzes.length,
      averageScore: avgQuizScore,
      correctAnswersCount,
      incorrectAnswersCount,
      unansweredAnswersCount,
      repeatedMistakesCount: improvementAreas.filter((a) => a.status === 'repeated_mistakes').length,
      improvedTopicsCount: improvedCount,
      byQuestionType: Array.from(byQuestionTypeMap.values()).map((q) => ({
        ...q,
        accuracy: Math.round((q.correct / Math.max(1, q.total)) * 100),
      })),
      byDifficulty: Array.from(byDifficultyMap.values()).map((d) => ({
        ...d,
        accuracy: Math.round((d.correct / Math.max(1, d.total)) * 100),
      })),
      recentAttempts: periodQuizzes.slice(-10).reverse(),
    },
    improvementAreas: filteredImprovements,
    weekendPlan,
    achievements: {
      unlocked: achievements,
      questProfile: questProfile || null,
      skills: questSkills,
      completedStagesCount: questStages.filter((s) => s.status === 'completed').length,
      totalStagesCount: Math.max(questStages.length, 16),
    },
  };

  setCachedReportsOverview(cacheKey, responsePayload);
  res.json(responsePayload);
});

// =========================================================================
// 4. DAILY LEARNING SUMMARY (PRESERVES MULTIPLE SAME-DAY SESSIONS)
// =========================================================================
reportsRouter.get('/reports/daily', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const requestedDate =
    typeof req.query.date === 'string' && validateDateStr(req.query.date)
      ? req.query.date
      : todayIso();

  const tasks = db
    .prepare(`
      SELECT t.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title, m.original_name as material_original_name
      FROM tasks t
      LEFT JOIN subjects s ON s.id = t.subject_id
      LEFT JOIN materials m ON m.id = t.material_id
      WHERE t.user_id = ? AND t.scheduled_date = ? AND t.task_type != 'break'
      ORDER BY t.start_time ASC, t.id ASC
    `)
    .all(userId, requestedDate) as Array<Record<string, unknown>>;

  const studySessions = db
    .prepare(`
      SELECT ss.*, t.title as task_title, t.task_type, t.start_time as task_start_time, t.end_time as task_end_time,
             s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color
      FROM study_sessions ss
      LEFT JOIN tasks t ON t.id = ss.task_id
      LEFT JOIN subjects s ON s.id = ss.subject_id
      WHERE ss.user_id = ? AND (substr(ss.started_at, 1, 10) = ? OR substr(ss.ended_at, 1, 10) = ?)
      ORDER BY ss.id ASC
    `)
    .all(userId, requestedDate, requestedDate) as Array<Record<string, unknown>>;

  const aiSessions = db
    .prepare(`
      SELECT a.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title, m.original_name as material_original_name
      FROM ai_study_sessions a
      LEFT JOIN subjects s ON s.id = a.subject_id
      LEFT JOIN materials m ON m.id = a.material_id
      WHERE a.user_id = ?
        AND (substr(a.created_at, 1, 10) = ? OR substr(a.updated_at, 1, 10) = ? OR substr(COALESCE(a.completed_at, ''), 1, 10) = ?)
      ORDER BY a.id ASC
    `)
    .all(userId, requestedDate, requestedDate, requestedDate) as Array<Record<string, unknown>>;

  const focusSessions = db
    .prepare(`
      SELECT f.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title
      FROM focus_sessions f
      LEFT JOIN subjects s ON s.id = f.subject_id
      LEFT JOIN materials m ON m.id = f.material_id
      WHERE f.user_id = ?
        AND (substr(f.created_at, 1, 10) = ? OR substr(f.updated_at, 1, 10) = ? OR substr(COALESCE(f.completed_at, ''), 1, 10) = ?)
      ORDER BY f.id ASC
    `)
    .all(userId, requestedDate, requestedDate, requestedDate) as Array<Record<string, unknown>>;

  const quizAttempts = db
    .prepare(`
      SELECT qa.*, q.title as quiz_title, q.subject_id, q.lesson_title, q.quiz_mode, q.material_id,
             s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title
      FROM quiz_attempts qa
      JOIN quizzes q ON q.id = qa.quiz_id
      LEFT JOIN subjects s ON s.id = q.subject_id
      LEFT JOIN materials m ON m.id = q.material_id
      WHERE qa.user_id = ? AND substr(qa.completed_at, 1, 10) = ? AND COALESCE(qa.attempt_status, 'completed') = 'completed'
      ORDER BY qa.id ASC
    `)
    .all(userId, requestedDate) as Array<Record<string, unknown>>;

  const lessonSummaries = db
    .prepare(`
      SELECT ls.*, s.name as subject_name, s.name_ar as subject_name_ar
      FROM lesson_summaries ls
      LEFT JOIN subjects s ON s.id = ls.subject_id
      WHERE ls.user_id = ? AND substr(ls.created_at, 1, 10) = ?
      ORDER BY ls.id ASC
    `)
    .all(userId, requestedDate) as Array<Record<string, unknown>>;

  const materialOpens = db
    .prepare(`
      SELECT ma.*, m.title as material_title, s.name as subject_name, s.name_ar as subject_name_ar
      FROM material_activity ma
      LEFT JOIN materials m ON m.id = ma.material_id
      LEFT JOIN subjects s ON s.id = ma.subject_id
      WHERE ma.user_id = ? AND substr(ma.created_at, 1, 10) = ?
      ORDER BY ma.id ASC
    `)
    .all(userId, requestedDate) as Array<Record<string, unknown>>;

  // Build individual non-merged session cards
  type DailySessionRecord = {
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
  };

  const sessions: DailySessionRecord[] = [];
  const recordedTaskIdsFromStudySessions = new Set<number>();

  // First: Tasks explicitly completed or scheduled on that date
  for (const t of tasks) {
    const isCompleted = t.status === 'completed';
    const isInProgress = t.status === 'in_progress';
    const typeMap: Record<string, DailySessionRecord['sessionType']> = {
      review: 'revision',
      quiz: 'assessment',
      practice: 'practice',
      study: 'learning',
      assignment: 'practice',
    };
    const sessType = typeMap[String(t.task_type || 'study')] || 'learning';

    if (isCompleted) recordedTaskIdsFromStudySessions.add(Number(t.id));

    sessions.push({
      uid: `task-${t.id}`,
      recordType: 'task',
      sourceId: Number(t.id),
      subjectId: t.subject_id ? Number(t.subject_id) : null,
      subjectName: String(t.subject_name || 'General'),
      subjectNameAr: String(t.subject_name_ar || t.subject_name || 'عام'),
      subjectColor: String(t.subject_color || '#8B5CF6'),
      title: String(t.title),
      materialId: t.material_id ? Number(t.material_id) : null,
      materialTitle: (t.material_original_name || t.material_title || null) as string | null,
      sessionType: sessType,
      completionStatus: isCompleted ? 'completed' : isInProgress ? 'in_progress' : 'not_started',
      activityLabel: isCompleted
        ? sessType === 'revision'
          ? 'revised'
          : sessType === 'practice'
            ? 'practiced'
            : sessType === 'assessment'
              ? 'assessed'
              : 'studied'
        : 'not_started',
      startTime: String(t.start_time || ''),
      endTime: String(t.end_time || ''),
      durationMinutes: Number(t.duration_minutes || 0),
      scorePct: null,
      details: String(t.description || ''),
    });
  }

  // Standalone study sessions not linked to a task already added
  for (const ss of studySessions) {
    if (ss.task_id && recordedTaskIdsFromStudySessions.has(Number(ss.task_id))) continue;
    const startClock = String(ss.started_at || '').slice(11, 16) || '';
    const endClock = String(ss.ended_at || '').slice(11, 16) || '';
    sessions.push({
      uid: `ss-${ss.id}`,
      recordType: 'study_session',
      sourceId: Number(ss.id),
      subjectId: ss.subject_id ? Number(ss.subject_id) : null,
      subjectName: String(ss.subject_name || 'General'),
      subjectNameAr: String(ss.subject_name_ar || ss.subject_name || 'عام'),
      subjectColor: String(ss.subject_color || '#6366F1'),
      title: String(ss.task_title || 'Study Session'),
      materialId: null,
      materialTitle: null,
      sessionType: ss.task_type === 'review' ? 'revision' : 'learning',
      completionStatus: ss.ended_at ? 'completed' : 'in_progress',
      activityLabel: ss.ended_at ? 'studied' : 'needs_review',
      startTime: startClock,
      endTime: endClock,
      durationMinutes: Number(ss.duration_minutes || 0),
      scorePct: null,
      details: '',
    });
  }

  // AI Assistant Sessions (each preserved individually; incomplete ones stay marked in_progress!)
  for (const ai of aiSessions) {
    const interactions = db
      .prepare('SELECT COUNT(*) as total, SUM(CASE WHEN is_correct = 1 THEN 1 ELSE 0 END) as correct FROM ai_session_interactions WHERE session_id = ?')
      .get(Number(ai.id)) as { total: number; correct: number | null };
    const isCompleted = ai.status === 'completed';
    const completedParts = parseJsonSafe<number[]>(ai.completed_parts_json, []);
    const weakConcepts = parseJsonSafe<string[]>(ai.weak_concepts_json, []);
    const mins = Math.max(1, Math.round(Number(ai.elapsed_seconds || 0) / 60));

    sessions.push({
      uid: `ai-${ai.id}`,
      recordType: 'ai_session',
      sourceId: Number(ai.id),
      subjectId: ai.subject_id ? Number(ai.subject_id) : null,
      subjectName: String(ai.subject_name || 'AI Study'),
      subjectNameAr: String(ai.subject_name_ar || ai.subject_name || 'مذاكرة ذكية'),
      subjectColor: String(ai.subject_color || '#A855F7'),
      title: `جلسة AI: ${String(ai.lesson_title)}`,
      materialId: ai.material_id ? Number(ai.material_id) : null,
      materialTitle: (ai.material_original_name || ai.material_title || null) as string | null,
      sessionType: ai.study_mode === 'test' || ai.study_mode === 'solve' ? 'practice' : 'learning',
      completionStatus: isCompleted ? 'completed' : 'in_progress',
      activityLabel: isCompleted ? 'studied' : weakConcepts.length > 0 ? 'needs_review' : 'unfinished' as unknown as 'needs_review',
      startTime: String(ai.created_at || '').slice(11, 16),
      endTime: String(ai.completed_at || ai.updated_at || '').slice(11, 16),
      durationMinutes: mins,
      scorePct:
        interactions.total > 0 && interactions.correct !== null
          ? Math.round((interactions.correct / interactions.total) * 100)
          : null,
      details: `${completedParts.length}/${Number(ai.total_parts || 1)} أجزاء · ${interactions.total} تفاعل${weakConcepts.length > 0 ? ` · نقاط ضعف: ${weakConcepts.join('، ')}` : ''}`,
    });
  }

  // Focus Mode Revision Sessions
  for (const f of focusSessions) {
    const isDone = f.status === 'completed';
    const mins = Math.max(1, Math.round(Number(f.elapsed_seconds || 0) / 60) || Number(f.duration_minutes || 0));
    const acc =
      Number(f.attempts_count || 0) > 0
        ? Math.round((Number(f.correct_count || 0) / Number(f.attempts_count || 1)) * 100)
        : null;
    sessions.push({
      uid: `focus-${f.id}`,
      recordType: 'focus_session',
      sourceId: Number(f.id),
      subjectId: f.subject_id ? Number(f.subject_id) : null,
      subjectName: String(f.subject_name || 'Revision'),
      subjectNameAr: String(f.subject_name_ar || f.subject_name || 'مراجعة'),
      subjectColor: String(f.subject_color || '#06B6D4'),
      title: `Focus Mode: ${String(f.lesson_title)}`,
      materialId: f.material_id ? Number(f.material_id) : null,
      materialTitle: (f.material_title || null) as string | null,
      sessionType: 'revision',
      completionStatus: isDone ? 'completed' : 'in_progress',
      activityLabel: isDone ? 'revised' : 'needs_review',
      startTime: String(f.started_at || f.created_at || '').slice(11, 16),
      endTime: String(f.completed_at || f.updated_at || '').slice(11, 16),
      durationMinutes: mins,
      scorePct: acc,
      details: `${Number(f.correct_count || 0)}/${Number(f.attempts_count || 0)} استرجاع نشط`,
    });
  }

  // Quizzes taken on that day
  for (const qa of quizAttempts) {
    const durMins = Math.max(1, Math.round(Number(qa.completion_duration_seconds || 60) / 60));
    const isPractice = qa.quiz_mode === 'practice';
    sessions.push({
      uid: `quiz-${qa.id}`,
      recordType: 'quiz_attempt',
      sourceId: Number(qa.id),
      subjectId: qa.subject_id ? Number(qa.subject_id) : null,
      subjectName: String(qa.subject_name || 'Quiz'),
      subjectNameAr: String(qa.subject_name_ar || qa.subject_name || 'اختبار'),
      subjectColor: String(qa.subject_color || '#F59E0B'),
      title: String(qa.quiz_title),
      materialId: qa.material_id ? Number(qa.material_id) : null,
      materialTitle: (qa.material_title || null) as string | null,
      sessionType: isPractice ? 'practice' : 'assessment',
      completionStatus: 'completed',
      activityLabel: isPractice ? 'practiced' : 'assessed',
      startTime: String(qa.started_at || qa.completed_at || '').slice(11, 16),
      endTime: String(qa.completed_at || '').slice(11, 16),
      durationMinutes: durMins,
      scorePct: Number(qa.percentage || 0),
      details: `${Number(qa.score || 0)}/${Number(qa.total_questions || 0)} (${Number(qa.percentage || 0)}%)`,
    });
  }

  // Fix any accidental non-standard label from above
  for (const s of sessions) {
    if (!['studied', 'revised', 'practiced', 'assessed', 'completed', 'not_started', 'needs_review'].includes(s.activityLabel)) {
      s.activityLabel = 'needs_review';
    }
  }

  // Daily Subject Activity aggregation (still tracking exact statuses cleanly)
  const subjects = db
    .prepare('SELECT id, name, name_ar, color FROM subjects WHERE user_id = ? AND COALESCE(is_archived, 0) = 0')
    .all(userId) as Array<{ id: number; name: string; name_ar: string; color: string }>;

  const subjectDaily = subjects
    .map((subj) => {
      const subSessions = sessions.filter((s) => s.subjectId === subj.id);
      if (subSessions.length === 0) return null;
      const studiedCount = subSessions.filter((s) => s.sessionType === 'learning' && s.completionStatus === 'completed').length;
      const revisedCount = subSessions.filter((s) => s.sessionType === 'revision' && s.completionStatus === 'completed').length;
      const practicedCount = subSessions.filter((s) => s.sessionType === 'practice' && s.completionStatus === 'completed').length;
      const assessedCount = subSessions.filter((s) => s.sessionType === 'assessment' && s.completionStatus === 'completed').length;
      const unfinishedCount = subSessions.filter((s) => s.completionStatus !== 'completed').length;
      const totalMins = subSessions
        .filter((s) => s.completionStatus === 'completed' || s.recordType === 'ai_session')
        .reduce((sum, s) => sum + s.durationMinutes, 0);

      let badge: string = 'not_started';
      if (assessedCount > 0) badge = 'assessed';
      else if (revisedCount > 0) badge = 'revised';
      else if (practicedCount > 0) badge = 'practiced';
      else if (studiedCount > 0) badge = 'studied';
      else if (unfinishedCount > 0) badge = 'needs_review';

      return {
        subjectId: subj.id,
        name: subj.name,
        nameAr: subj.name_ar || subj.name,
        color: subj.color,
        sessionsCount: subSessions.length,
        totalMinutes: totalMins,
        studiedCount,
        revisedCount,
        practicedCount,
        assessedCount,
        unfinishedCount,
        statusBadge: badge,
      };
    })
    .filter(Boolean);

  // Available historical dates for quick date jumping
  const dateRows = db
    .prepare(`
      SELECT DISTINCT scheduled_date as d FROM tasks WHERE user_id = ?
      UNION
      SELECT DISTINCT substr(completed_at, 1, 10) as d FROM quiz_attempts WHERE user_id = ?
      UNION
      SELECT DISTINCT substr(created_at, 1, 10) as d FROM ai_study_sessions WHERE user_id = ?
      ORDER BY d DESC
      LIMIT 30
    `)
    .all(userId, userId, userId) as Array<{ d: string }>;

  const completedTasksCount = tasks.filter((t) => t.status === 'completed').length;
  const unfinishedTasksCount = tasks.filter((t) => t.status !== 'completed').length;
  const aiCompletedCount = aiSessions.filter((a) => a.status === 'completed').length;
  const focusCompletedCount = focusSessions.filter((f) => f.status === 'completed').length;
  const passiveOpensCount = materialOpens.filter((m) => ['open', 'view', 'download'].includes(String(m.action_type))).length;
  const totalActualMinutes = sessions
    .filter((s) => s.completionStatus === 'completed')
    .reduce((sum, s) => sum + s.durationMinutes, 0);

  const quizAvgToday =
    quizAttempts.length > 0
      ? Math.round(quizAttempts.reduce((sum, a) => sum + Number(a.percentage || 0), 0) / quizAttempts.length)
      : null;

  const pointsToday = (
    db
      .prepare('SELECT COALESCE(SUM(amount), 0) as total FROM points WHERE user_id = ? AND substr(created_at, 1, 10) = ?')
      .get(userId, requestedDate) as { total: number }
  ).total;

  res.json({
    date: requestedDate,
    isToday: requestedDate === todayIso(),
    availableDates: dateRows.map((r) => r.d).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)),
    summary: {
      totalStudyMinutes: totalActualMinutes,
      completedTasksCount,
      plannedTasksCount: tasks.length,
      unfinishedTasksCount,
      aiSessionsCount: aiSessions.length,
      aiCompletedCount,
      focusSessionsCount: focusSessions.length,
      focusCompletedCount,
      quizzesCompletedCount: quizAttempts.length,
      quizAverageToday: quizAvgToday,
      summariesCreatedCount: lessonSummaries.length,
      passiveFileOpensCount: passiveOpensCount,
      pointsEarnedToday: pointsToday,
    },
    sessions,
    subjectDaily,
    passiveMaterialOpens: materialOpens
      .filter((m) => ['open', 'view', 'download'].includes(String(m.action_type)))
      .map((m) => ({
        id: Number(m.id),
        materialId: m.material_id ? Number(m.material_id) : null,
        title: String(m.material_title || m.details || 'Material'),
        actionType: String(m.action_type),
        createdAt: String(m.created_at),
      })),
  });
});

// =========================================================================
// 5. INDIVIDUAL SUBJECT ANALYSIS & 6-SITUATION AI LEARNING DIAGNOSIS
// =========================================================================
reportsRouter.get('/reports/subjects/:id/analysis', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const subjectId = Number(req.params.id);
  syncImprovementAreas(userId);

  const subject = db
    .prepare('SELECT * FROM subjects WHERE id = ? AND user_id = ?')
    .get(subjectId, userId) as Record<string, unknown> | undefined;

  if (!subject) {
    res.status(404).json({ error: 'Subject not found.', errorAr: 'المادة غير موجودة.' });
    return;
  }

  const tasks = db
    .prepare(`SELECT * FROM tasks WHERE user_id = ? AND subject_id = ? AND task_type != 'break' ORDER BY scheduled_date DESC, id DESC`)
    .all(userId, subjectId) as Array<Record<string, unknown>>;

  const materials = db
    .prepare(`SELECT id, title, original_name, type, content_category, unit_id, completed_reading, last_accessed_at, created_at FROM materials WHERE user_id = ? AND subject_id = ? AND COALESCE(is_deleted, 0) = 0`)
    .all(userId, subjectId) as Array<Record<string, unknown>>;

  const units = db
    .prepare(`SELECT * FROM material_units WHERE user_id = ? AND subject_id = ? ORDER BY order_index ASC`)
    .all(userId, subjectId) as Array<Record<string, unknown>>;

  const aiSessions = db
    .prepare(`SELECT * FROM ai_study_sessions WHERE user_id = ? AND subject_id = ? ORDER BY id DESC`)
    .all(userId, subjectId) as Array<Record<string, unknown>>;

  const focusSessions = db
    .prepare(`SELECT * FROM focus_sessions WHERE user_id = ? AND subject_id = ? ORDER BY id DESC`)
    .all(userId, subjectId) as Array<Record<string, unknown>>;

  const summaries = db
    .prepare(`SELECT id, lesson_title, material_id, source_pages, created_at FROM lesson_summaries WHERE user_id = ? AND subject_id = ? ORDER BY id DESC`)
    .all(userId, subjectId) as Array<Record<string, unknown>>;

  const quizAttempts = db
    .prepare(`
      SELECT qa.*, q.title as quiz_title, q.lesson_title, q.material_id, q.difficulty
      FROM quiz_attempts qa
      JOIN quizzes q ON q.id = qa.quiz_id
      WHERE qa.user_id = ? AND q.subject_id = ? AND COALESCE(qa.attempt_status, 'completed') = 'completed'
      ORDER BY qa.id ASC
    `)
    .all(userId, subjectId) as Array<Record<string, unknown>>;

  const improvementAreas = getEnrichedImprovementAreas(userId).filter((a) => Number(a.subject_id) === subjectId);

  // Build lesson / unit breakdown
  const lessonMap = new Map<
    string,
    {
      lessonTitle: string;
      materialId: number | null;
      studied: boolean;
      completedStudy: boolean;
      revised: boolean;
      revisionCount: number;
      practiced: boolean;
      quizScores: number[];
      status: string;
    }
  >();

  const ensureLesson = (title: string, matId: number | null) => {
    const key = title.trim().toLowerCase() || 'عام';
    let row = lessonMap.get(key);
    if (!row) {
      row = {
        lessonTitle: title.trim() || 'درس عام',
        materialId: matId,
        studied: false,
        completedStudy: false,
        revised: false,
        revisionCount: 0,
        practiced: false,
        quizScores: [],
        status: 'not_started',
      };
      lessonMap.set(key, row);
    }
    if (!row.materialId && matId) row.materialId = matId;
    return row;
  };

  for (const u of units) {
    ensureLesson(String(u.title), null);
  }
  for (const s of aiSessions) {
    const l = ensureLesson(String(s.lesson_title || 'مذاكرة'), s.material_id ? Number(s.material_id) : null);
    l.studied = true;
    if (s.status === 'completed') l.completedStudy = true;
    if (s.study_mode === 'solve' || s.study_mode === 'test') l.practiced = true;
  }
  for (const f of focusSessions) {
    const l = ensureLesson(String(f.lesson_title || 'مراجعة'), f.material_id ? Number(f.material_id) : null);
    if (f.status === 'completed') {
      l.revised = true;
      l.revisionCount += 1;
    }
  }
  for (const qa of quizAttempts) {
    const l = ensureLesson(String(qa.lesson_title || qa.quiz_title || 'اختبار'), qa.material_id ? Number(qa.material_id) : null);
    l.practiced = true;
    l.quizScores.push(Number(qa.percentage || 0));
  }

  const lessonBreakdown = Array.from(lessonMap.values()).map((l) => {
    const latestQuizScore = l.quizScores.length > 0 ? l.quizScores[l.quizScores.length - 1] : null;
    const firstQuizScore = l.quizScores.length > 0 ? l.quizScores[0] : null;
    const improvedAfterRevision =
      l.quizScores.length >= 2 && firstQuizScore !== null && latestQuizScore !== null && latestQuizScore > firstQuizScore + 8;

    let status = 'not_started';
    if (improvedAfterRevision) status = 'improved';
    else if (l.quizScores.length > 0 && (latestQuizScore ?? 0) < 65) status = 'needs_review';
    else if (l.completedStudy && l.revised) status = 'revised';
    else if (l.completedStudy) status = 'studied';
    else if (l.studied) status = 'in_progress';

    return {
      ...l,
      latestQuizScore,
      improvedAfterRevision,
      status,
    };
  });

  // 6-Situation AI Learning Diagnosis Engine
  const completedAi = aiSessions.filter((s) => s.status === 'completed');
  const completedFocus = focusSessions.filter((f) => f.status === 'completed');
  const completedReviewTasks = tasks.filter((t) => t.task_type === 'review' && t.status === 'completed');
  const totalRevisionCount = completedFocus.length + completedReviewTasks.length;

  const avgQuiz =
    quizAttempts.length > 0
      ? Math.round(quizAttempts.reduce((sum, a) => sum + Number(a.percentage || 0), 0) / quizAttempts.length)
      : null;

  const firstAttemptPct = quizAttempts.length > 0 ? Number(quizAttempts[0].percentage || 0) : null;
  const lastAttemptPct = quizAttempts.length > 0 ? Number(quizAttempts[quizAttempts.length - 1].percentage || 0) : null;

  // Check AI Tutor Quick Check accuracy vs Quiz accuracy (understands explanation vs struggles to apply)
  const aiInteractions = db
    .prepare(`
      SELECT COUNT(*) as total, SUM(CASE WHEN asi.is_correct = 1 THEN 1 ELSE 0 END) as correct
      FROM ai_session_interactions asi
      JOIN ai_study_sessions a ON a.id = asi.session_id
      WHERE a.user_id = ? AND a.subject_id = ? AND asi.is_correct IS NOT NULL
    `)
    .get(userId, subjectId) as { total: number; correct: number | null };

  const aiQuickCheckPct =
    aiInteractions.total > 0 && aiInteractions.correct !== null
      ? Math.round((aiInteractions.correct / aiInteractions.total) * 100)
      : null;

  const repeatedAreas = improvementAreas.filter((a) => a.status === 'repeated_mistakes');

  let situation:
    | 'not_studied'
    | 'studied_not_revised'
    | 'repeated_errors_after_revision'
    | 'struggles_to_apply'
    | 'improved_after_revision'
    | 'insufficient_evidence' = 'insufficient_evidence';
  let diagnosisTitleAr = '';
  let diagnosisTitleEn = '';
  let diagnosisBodyAr = '';
  let diagnosisBodyEn = '';
  let adviceAr = '';
  let adviceEn = '';
  const evidenceCited: string[] = [];

  if (completedAi.length === 0 && tasks.filter((t) => t.status === 'completed').length === 0 && quizAttempts.length === 0) {
    situation = 'not_studied';
    diagnosisTitleAr = 'المادة لسه متذاكرتش بشكل فعلي';
    diagnosisTitleEn = 'Not Studied Yet';
    diagnosisBodyAr = 'مفيش جلسات مذاكرة مكتملة ولا كويزات متسجلة في المادة دي لسه (فتح الملفات لوحده مش بيتحسب مذاكرة).';
    diagnosisBodyEn = 'No completed study sessions or quizzes are recorded for this subject yet.';
    adviceAr = 'ابدأ أول جلسة مذاكرة مع AI Assistant أو أضف مهمة مراجعة قصيرة في جدولك.';
    adviceEn = 'Start a guided study session in AI Assistant or schedule a short block.';
  } else if (
    quizAttempts.length >= 2 &&
    firstAttemptPct !== null &&
    lastAttemptPct !== null &&
    lastAttemptPct >= 75 &&
    lastAttemptPct > firstAttemptPct + 10
  ) {
    situation = 'improved_after_revision';
    diagnosisTitleAr = 'تحسّن واضح ومثبت بعد المراجعة';
    diagnosisTitleEn = 'Improved After Revision';
    diagnosisBodyAr = `درجاتك في الكويزات طلعت من ${firstAttemptPct}% إلى ${lastAttemptPct}% بعد ${totalRevisionCount} جلسة مراجعة.`;
    diagnosisBodyEn = `Quiz scores rose from ${firstAttemptPct}% to ${lastAttemptPct}% after ${totalRevisionCount} revision session(s).`;
    adviceAr = 'ممتاز! حافظ على مراجعة أسبوعية خفيفة عشان التثبيت يستمر.';
    adviceEn = 'Great progression! Keep brief spaced reviews to retain mastery.';
    evidenceCited.push(`${firstAttemptPct}% → ${lastAttemptPct}% (${quizAttempts.length} quizzes)`);
  } else if (repeatedAreas.length > 0 && totalRevisionCount > 0 && (avgQuiz ?? 100) < 70) {
    situation = 'repeated_errors_after_revision';
    diagnosisTitleAr = 'بتراجع لكن نفس الأخطاء بتتكرر';
    diagnosisTitleEn = 'Studied & Revised, Yet Repeating Similar Errors';
    diagnosisBodyAr = `رغم إتمام ${totalRevisionCount} مراجعة، تكررت الأخطاء في ${repeatedAreas.map((a) => a.concept_label).slice(0, 2).join(' و')}. غالبًا طريقة المراجعة كانت قراءة بس من غير حل أمثلة مختلفة.`;
    diagnosisBodyEn = `Despite ${totalRevisionCount} revision(s), errors repeated in ${repeatedAreas.map((a) => a.concept_label).slice(0, 2).join(', ')}.`;
    adviceAr = 'غيّر أسلوب المراجعة: اطلب من AI Assistant أمثلة محلولة مختلفة وبعدين حل Practice Mode على أخطائك.';
    adviceEn = 'Switch from passive reading to step-by-step solved examples in AI Assistant followed by mistake practice.';
    evidenceCited.push(`${totalRevisionCount} revisions`, `${repeatedAreas.length} repeated-mistake concepts`);
  } else if (aiQuickCheckPct !== null && aiQuickCheckPct >= 70 && avgQuiz !== null && avgQuiz < 68) {
    situation = 'struggles_to_apply';
    diagnosisTitleAr = 'فاهم الشرح كويس لكن التطبيق في الأسئلة محتاج تدريب';
    diagnosisTitleEn = 'Understands Explanations, Struggles to Apply in Quizzes';
    diagnosisBodyAr = `نسبة إجاباتك الصح أثناء الشرح (${aiQuickCheckPct}%) عالية، لكن متوسط الكويزات الشاملة (${avgQuiz}%) أقل — وده معناه إنك فاهم الفكرة بس محتاج تتدرب على أسئلة امتحانية بدون مساعدة.`;
    diagnosisBodyEn = `In-lesson check accuracy is ${aiQuickCheckPct}%, while full quiz average is ${avgQuiz}% — indicating an application gap.`;
    adviceAr = 'تدرّب في وضع Self-Study / Assessment Mode بدون تلميحات عشان تثبت مهارة التطبيق.';
    adviceEn = 'Practice timed independent quizzes without hints to bridge the application gap.';
    evidenceCited.push(`Quick Checks: ${aiQuickCheckPct}%`, `Quizzes: ${avgQuiz}%`);
  } else if ((completedAi.length > 0 || tasks.filter((t) => t.status === 'completed').length > 0) && totalRevisionCount === 0) {
    situation = 'studied_not_revised';
    diagnosisTitleAr = 'ذاكرت الدرس لكن لسه ماتراجعش';
    diagnosisTitleEn = 'Studied, Not Yet Revised';
    diagnosisBodyAr = `أتممت ${completedAi.length} جلسة شرح و${tasks.filter((t) => t.status === 'completed').length} مهمة، لكن مفيش جلسات مراجعة أو Focus Mode متسجلة تثبت المعلومات.`;
    diagnosisBodyEn = `Completed ${completedAi.length} study session(s), with 0 follow-up revisions recorded yet.`;
    adviceAr = 'شغّل Focus Mode لمدة 15 دقيقة أو حل كويز مراجعة قبل ما المعلومة تتنسي.';
    adviceEn = 'Run a 15-minute Focus Mode recall session or quick quiz to lock in what you studied.';
    evidenceCited.push(`${completedAi.length} AI sessions`, `0 completed revisions`);
  } else if (quizAttempts.length === 0) {
    situation = 'insufficient_evidence';
    diagnosisTitleAr = 'بيانات التقييم غير كافية للتشخيص الكامل';
    diagnosisTitleEn = 'Insufficient Quiz Evidence';
    diagnosisBodyAr = 'في نشاط مذاكرة مسجل في المادة، لكن مفيش كويزات متقيمة لسه تخلينا نقيس مستوى التطبيق بدقة.';
    diagnosisBodyEn = 'Study activity exists, but no completed quizzes yet to evaluate accuracy.';
    adviceAr = 'خد كويز قصير من 5 أسئلة عشان نقدر نشخّص نقاط القوة والتحسين بدقة.';
    adviceEn = 'Complete a short 5-question quiz so we can measure real mastery accurately.';
  } else {
    situation = avgQuiz !== null && avgQuiz >= 75 ? 'improved_after_revision' : 'insufficient_evidence';
    diagnosisTitleAr = avgQuiz !== null && avgQuiz >= 75 ? 'أداء مستقر وجيد في المادة' : 'قيد المتابعة والتحسن';
    diagnosisTitleEn = avgQuiz !== null && avgQuiz >= 75 ? 'Solid Steady Performance' : 'Developing Progress';
    diagnosisBodyAr = `متوسط الكويزات الحالي ${avgQuiz ?? '-'}% عبر ${quizAttempts.length} محاولة مع ${totalRevisionCount} جلسة مراجعة.`;
    diagnosisBodyEn = `Current quiz average is ${avgQuiz ?? '-'}% across ${quizAttempts.length} attempt(s) and ${totalRevisionCount} revision(s).`;
    adviceAr = 'استمر في الموازنة بين المذاكرة الجديدة والمراجعة الدورية.';
    adviceEn = 'Maintain your balance between new lessons and spaced review.';
    if (avgQuiz !== null) evidenceCited.push(`Quiz avg: ${avgQuiz}% (${quizAttempts.length}x)`);
  }

  // Chronological timeline for this subject
  const timeline: Array<{
    uid: string;
    type: string;
    id: number;
    title: string;
    meta: string;
    at: string;
    status: string;
    scorePct?: number | null;
    materialId?: number | null;
  }> = [];

  for (const t of tasks) {
    timeline.push({
      uid: `task-${t.id}`,
      type: t.task_type === 'review' ? 'revision' : 'task',
      id: Number(t.id),
      title: String(t.title),
      meta: `${t.scheduled_date} · ${t.duration_minutes}m`,
      at: String(t.completed_at || `${t.scheduled_date}T${t.start_time || '12:00'}:00`),
      status: String(t.status),
      materialId: t.material_id ? Number(t.material_id) : null,
    });
  }
  for (const s of aiSessions) {
    timeline.push({
      uid: `ai-${s.id}`,
      type: 'ai_session',
      id: Number(s.id),
      title: `AI Assistant: ${String(s.lesson_title)}`,
      meta: `${s.status === 'completed' ? 'مكتملة' : 'قيد الدراسة'}`,
      at: String(s.completed_at || s.updated_at || s.created_at),
      status: String(s.status),
      materialId: s.material_id ? Number(s.material_id) : null,
    });
  }
  for (const qa of quizAttempts) {
    timeline.push({
      uid: `quiz-${qa.id}`,
      type: 'quiz',
      id: Number(qa.id),
      title: String(qa.quiz_title),
      meta: `${qa.score}/${qa.total_questions} (${qa.percentage}%)`,
      at: String(qa.completed_at),
      status: 'completed',
      scorePct: Number(qa.percentage || 0),
      materialId: qa.material_id ? Number(qa.material_id) : null,
    });
  }
  for (const f of focusSessions) {
    timeline.push({
      uid: `focus-${f.id}`,
      type: 'focus',
      id: Number(f.id),
      title: `Focus Mode: ${String(f.lesson_title)}`,
      meta: `${f.correct_count || 0}/${f.attempts_count || 0}`,
      at: String(f.completed_at || f.updated_at || f.created_at),
      status: String(f.status),
      materialId: f.material_id ? Number(f.material_id) : null,
    });
  }

  timeline.sort((a, b) => b.at.localeCompare(a.at));

  const studyMinutesTotal =
    tasks.filter((t) => t.status === 'completed').reduce((s, t) => s + Number(t.duration_minutes || 0), 0) +
    focusSessions.reduce((s, f) => s + Math.round(Number(f.elapsed_seconds || 0) / 60), 0);

  res.json({
    subject: {
      id: subjectId,
      name: String(subject.name),
      nameAr: String(subject.name_ar || subject.name),
      color: String(subject.color || '#8B5CF6'),
      progressPercent: Number(subject.progress_percent || 0),
    },
    stats: {
      studyMinutesTotal,
      tasksCompleted: tasks.filter((t) => t.status === 'completed').length,
      tasksTotal: tasks.length,
      aiCompletedCount: completedAi.length,
      aiTotalCount: aiSessions.length,
      revisionsCount: totalRevisionCount,
      summariesCount: summaries.length,
      quizzesCount: quizAttempts.length,
      avgQuizScore: avgQuiz,
      aiQuickCheckAccuracy: aiQuickCheckPct,
      materialsCount: materials.length,
    },
    diagnosis: {
      situation,
      titleAr: diagnosisTitleAr,
      titleEn: diagnosisTitleEn,
      bodyAr: diagnosisBodyAr,
      bodyEn: diagnosisBodyEn,
      adviceAr,
      adviceEn,
      evidenceCited,
    },
    lessonBreakdown,
    improvementAreas,
    materials,
    summaries,
    timeline: timeline.slice(0, 40),
  });
});

// =========================================================================
// 6. FULL QUIZ ATTEMPT REVIEW & MISTAKE DETAILS
// =========================================================================
reportsRouter.get('/reports/quizzes/attempt/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const attemptId = Number(req.params.id);

  const attempt = db
    .prepare(`
      SELECT qa.*, q.title as quiz_title, q.subject_id, q.lesson_title, q.difficulty, q.source_type, q.source_reference,
             s.name as subject_name, s.name_ar as subject_name_ar
      FROM quiz_attempts qa
      JOIN quizzes q ON q.id = qa.quiz_id
      LEFT JOIN subjects s ON s.id = q.subject_id
      WHERE qa.id = ? AND qa.user_id = ?
    `)
    .get(attemptId, userId) as Record<string, unknown> | undefined;

  if (!attempt) {
    res.status(404).json({ error: 'Quiz attempt not found.', errorAr: 'نتيجة الاختبار غير موجودة.' });
    return;
  }

  const questions = db
    .prepare(`
      SELECT qans.question_id, qans.user_answer, qans.is_correct, qans.grading_feedback,
             qq.prompt, qq.question_type, qq.options_json, qq.correct_answer, qq.explanation,
             qq.incorrect_explanations_json, qq.difficulty, qq.learning_objective, qq.topic_tag,
             qq.source_material_id, qq.source_page, qq.source_section, qq.source_excerpt, qq.source_origin,
             m.title as material_title, m.original_name as material_original_name
      FROM quiz_answers qans
      JOIN quiz_questions qq ON qq.id = qans.question_id
      LEFT JOIN materials m ON m.id = qq.source_material_id
      WHERE qans.attempt_id = ?
      ORDER BY qq.order_index ASC
    `)
    .all(attemptId) as Array<Record<string, unknown>>;

  res.json({
    attempt: {
      ...attempt,
      weakTopics: parseJsonSafe<string[]>(attempt.weak_topics_json, []),
      strongTopics: parseJsonSafe<string[]>(attempt.strong_topics_json, []),
      recommendations: parseJsonSafe<string[]>(attempt.recommendations_json, []),
    },
    questions: questions.map((q) => {
      const incMap = parseJsonSafe<Record<string, string>>(q.incorrect_explanations_json, {});
      const uAns = String(q.user_answer || '');
      return {
        ...q,
        options: parseJsonSafe<string[]>(q.options_json, []),
        incorrectReason: !q.is_correct ? String(q.grading_feedback || incMap[uAns] || '') : '',
        materialName: q.material_original_name || q.material_title || null,
      };
    }),
  });
});

// =========================================================================
// 7. IMPROVEMENT AREAS DETAIL & MARK AS REVIEWED (NO FALSE IMPROVEMENT!)
// =========================================================================
reportsRouter.get('/reports/improvement-areas/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const impId = Number(req.params.id);
  const item = db
    .prepare(`
      SELECT ia.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title, m.original_name as material_original_name
      FROM improvement_areas ia
      LEFT JOIN subjects s ON s.id = ia.subject_id
      LEFT JOIN materials m ON m.id = ia.material_id
      WHERE ia.id = ? AND ia.user_id = ?
    `)
    .get(impId, userId) as Record<string, unknown> | undefined;

  if (!item) {
    res.status(404).json({ error: 'Improvement area not found.', errorAr: 'نقطة التحسين غير موجودة.' });
    return;
  }

  const events = db
    .prepare('SELECT * FROM improvement_events WHERE improvement_id = ? AND user_id = ? ORDER BY id DESC LIMIT 25')
    .all(impId, userId);

  res.json({
    item: {
      ...item,
      evidence: parseJsonSafe<ConceptAccumulator['evidence']>(item.evidence_json, []),
    },
    events,
  });
});

reportsRouter.post('/reports/improvement-areas/:id/review', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const impId = Number(req.params.id);

  const item = db
    .prepare('SELECT * FROM improvement_areas WHERE id = ? AND user_id = ?')
    .get(impId, userId) as Record<string, unknown> | undefined;

  if (!item) {
    res.status(404).json({ error: 'Improvement area not found.', errorAr: 'نقطة التحسين غير موجودة.' });
    return;
  }

  // CRITICAL BUSINESS RULE:
  // Marking as reviewed records a review event and transitions status to 'in_progress' (awaiting new evidence).
  // It NEVER marks the topic 'improved' and NEVER deletes it from Improvement Areas.
  const nextStatus = item.status === 'improved' ? 'improved' : 'in_progress';
  const noteAr = `سجّلت مراجعة "${item.concept_label}". التحسن بيتأكد بعد ما تحل اختبار قصير جديد على المفهوم ده.`;
  const noteEn = `Recorded review for "${item.concept_label}". Full improvement will be verified after a new quiz check.`;

  db.transaction(() => {
    db.prepare(`
      UPDATE improvement_areas
      SET last_reviewed_at = datetime('now'),
          revision_attempts = revision_attempts + 1,
          status = ?,
          reason_ar = CASE WHEN ? != 'improved' THEN ? ELSE reason_ar END,
          reason_en = CASE WHEN ? != 'improved' THEN ? ELSE reason_en END,
          updated_at = datetime('now')
      WHERE id = ? AND user_id = ?
    `).run(nextStatus, nextStatus, noteAr, nextStatus, noteEn, impId, userId);

    db.prepare(`
      INSERT INTO improvement_events (
        user_id, improvement_id, event_type, score_before, score_after, note_ar, note_en, source_type
      ) VALUES (?, ?, 'marked_reviewed', ?, ?, ?, ?, 'student_action')
    `).run(
      userId,
      impId,
      item.latest_score !== null && item.latest_score !== undefined ? Number(item.latest_score) : null,
      item.latest_score !== null && item.latest_score !== undefined ? Number(item.latest_score) : null,
      noteAr,
      noteEn
    );
  })();

  invalidateReportsCache(userId);
  const updated = getEnrichedImprovementAreas(userId).find((a) => Number(a.id) === impId);
  res.json({
    ok: true,
    item: updated,
    messageAr: noteAr,
    messageEn: noteEn,
  });
});

// =========================================================================
// 8. WEEKEND IMPROVEMENT PLAN ENDPOINTS
// =========================================================================
reportsRouter.get('/reports/weekend-plan/generate', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  syncImprovementAreas(userId);
  const variant = Number(req.query.variant || 0) + (req.query.regenerate ? 1 : 0);
  const draft = generateWeekendPlanDraft(userId, variant);
  res.json(draft);
});

reportsRouter.post('/reports/weekend-plan/accept', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const rawItems = Array.isArray(req.body?.items) ? (req.body.items as WeekendPlanDraftItem[]) : [];

  if (rawItems.length === 0) {
    res.status(400).json({ error: 'Please keep at least one activity in the weekend plan.', errorAr: 'اختَر مهمة واحدة على الأقل لاعتماد خطة الويك إند.' });
    return;
  }

  const { fridayDate, saturdayDate } = findUpcomingFridayAndSaturday();
  const createdTasks: Array<Record<string, unknown>> = [];
  const skippedConflicts: Array<{ title: string; reasonAr: string; reasonEn: string }> = [];

  for (const item of rawItems.slice(0, 10)) {
    const title = sanitizeText(item.title, 180);
    const schedDate = validateDateStr(item.scheduledDate) ? item.scheduledDate : fridayDate;
    if (!title) continue;

    // Duplicate prevention: check existing non-missed tasks with matching title on same scheduled_date
    const dup = db
      .prepare("SELECT id FROM tasks WHERE user_id = ? AND scheduled_date = ? AND LOWER(TRIM(title)) = LOWER(TRIM(?)) AND status != 'missed'")
      .get(userId, schedDate, title);
    if (dup) {
      skippedConflicts.push({
        title,
        reasonAr: `موجودة بالفعل في جدول يوم ${schedDate}.`,
        reasonEn: `Already scheduled on ${schedDate}.`,
      });
      continue;
    }

    const duration = Math.min(180, Math.max(10, Number(item.durationMinutes || 30)));
    const startTime = /^\d{2}:\d{2}$/.test(String(item.startTime)) ? String(item.startTime) : undefined;
    const endTime =
      startTime && /^\d{2}:\d{2}$/.test(String(item.endTime)) && timeToMinutes(String(item.endTime)) > timeToMinutes(startTime)
        ? String(item.endTime)
        : undefined;

    // Respect fixed weekly commitments cleanly
    let result = createStudyTaskSafe(userId, {
      title,
      description: sanitizeText(item.description || item.reasonAr || 'Weekend Improvement Plan task', 500),
      subjectId: item.subjectId ? Number(item.subjectId) : null,
      materialId: item.materialId ? Number(item.materialId) : null,
      scheduledDate: schedDate,
      startTime,
      endTime,
      durationMinutes: duration,
      taskType: item.taskType === 'break' ? 'break' : item.taskType === 'quiz' ? 'quiz' : 'review',
      category: item.taskType === 'break' ? 'break' : 'review',
      priority: item.taskType === 'break' ? 'low' : 'high',
      source: 'weekend_report_plan',
    });

    // If specified slot conflicted with a fixed commitment or existing task, auto-find next open slot on that same date or next day without overwriting!
    if (!result.ok) {
      const autoSlot = findAvailableWindowsOnDate(userId, schedDate, duration, []);
      if (autoSlot) {
        result = createStudyTaskSafe(userId, {
          title,
          description: sanitizeText(item.description || item.reasonAr || 'Weekend Improvement Plan task', 500),
          subjectId: item.subjectId ? Number(item.subjectId) : null,
          materialId: item.materialId ? Number(item.materialId) : null,
          scheduledDate: schedDate,
          startTime: autoSlot.startTime,
          endTime: autoSlot.endTime,
          durationMinutes: duration,
          taskType: item.taskType === 'break' ? 'break' : item.taskType === 'quiz' ? 'quiz' : 'review',
          category: item.taskType === 'break' ? 'break' : 'review',
          priority: item.taskType === 'break' ? 'low' : 'high',
          source: 'weekend_report_plan',
        });
      }
    }

    if (result.ok && result.task) {
      createdTasks.push(result.task);
    } else {
      skippedConflicts.push({
        title,
        reasonAr: result.errorAr || 'تعارض مع التزام ثابت في نفس الوقت.',
        reasonEn: result.errorEn || 'Time conflict with fixed commitment.',
      });
    }
  }

  if (createdTasks.length === 0) {
    res.status(409).json({
      error: skippedConflicts[0]?.reasonEn || 'Could not schedule weekend tasks without conflicting with existing commitments.',
      errorAr: skippedConflicts[0]?.reasonAr || 'مقدرناش نضيف المهام عشان كلها متعارضة أو مضافة بالفعل.',
      skippedConflicts,
    });
    return;
  }

  db.prepare(`
    INSERT INTO weekend_improvement_plans (user_id, friday_date, saturday_date, items_json, status, accepted_at)
    VALUES (?, ?, ?, ?, 'accepted', datetime('now'))
  `).run(userId, fridayDate, saturdayDate, JSON.stringify(rawItems));

  createNotification(
    userId,
    'task',
    'Weekend Improvement Plan Added',
    'تمت إضافة خطة تحسين الويك إند لجدولك',
    `Added ${createdTasks.length} revision/practice tasks to your Study Plan.`,
    `تمت إضافة ${createdTasks.length} مهمة مراجعة وتدريب لجدولك بدون تعارض مع التزاماتك.`,
    'study-plan'
  );

  invalidateReportsCache(userId);
  res.status(201).json({
    ok: true,
    createdCount: createdTasks.length,
    createdTasks,
    skippedConflicts,
    snapshot: getDashboardSnapshot(userId),
    messageAr: `تم اعتماد وإضافة ${createdTasks.length} مهمة لخطة المذاكرة بنجاح!`,
    messageEn: `Accepted and added ${createdTasks.length} task(s) to your Study Plan.`,
  });
});

// =========================================================================
// 9. FILTERABLE CHRONOLOGICAL PROGRESS TIMELINE
// =========================================================================
reportsRouter.get('/reports/timeline', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const subjectFilter = req.query.subjectId ? Number(req.query.subjectId) : null;
  const typeFilter = sanitizeText(req.query.type, 40);
  const fromDate = typeof req.query.from === 'string' && validateDateStr(req.query.from) ? req.query.from : null;
  const toDate = typeof req.query.to === 'string' && validateDateStr(req.query.to) ? req.query.to : null;
  const search = sanitizeText(req.query.search, 120).toLowerCase();

  const events: Array<{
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
  }> = [];

  // Completed & active tasks
  const tasks = db
    .prepare(`
      SELECT t.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color
      FROM tasks t LEFT JOIN subjects s ON s.id = t.subject_id
      WHERE t.user_id = ? AND t.task_type != 'break' AND t.status = 'completed'
      ORDER BY t.id DESC LIMIT 60
    `)
    .all(userId) as Array<Record<string, unknown>>;

  for (const t of tasks) {
    const isRev = t.task_type === 'review';
    events.push({
      uid: `task-${t.id}`,
      type: isRev ? 'revision' : 'task',
      id: Number(t.id),
      subjectId: t.subject_id ? Number(t.subject_id) : null,
      subjectName: String(t.subject_name || 'General'),
      subjectNameAr: String(t.subject_name_ar || t.subject_name || 'عام'),
      subjectColor: String(t.subject_color || '#8B5CF6'),
      title: String(t.title),
      detail: `${t.scheduled_date} · ${t.duration_minutes} دقيقة`,
      status: 'completed',
      at: String(t.completed_at || `${t.scheduled_date}T${t.start_time || '12:00'}:00`),
      materialId: t.material_id ? Number(t.material_id) : null,
    });
  }

  // Quiz attempts
  const attempts = db
    .prepare(`
      SELECT qa.*, q.title as quiz_title, q.subject_id, q.material_id, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color
      FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id LEFT JOIN subjects s ON s.id = q.subject_id
      WHERE qa.user_id = ? AND COALESCE(qa.attempt_status, 'completed') = 'completed'
      ORDER BY qa.id DESC LIMIT 40
    `)
    .all(userId) as Array<Record<string, unknown>>;

  for (const a of attempts) {
    events.push({
      uid: `quiz-${a.id}`,
      type: 'quiz',
      id: Number(a.id),
      subjectId: a.subject_id ? Number(a.subject_id) : null,
      subjectName: String(a.subject_name || 'Quiz'),
      subjectNameAr: String(a.subject_name_ar || a.subject_name || 'اختبار'),
      subjectColor: String(a.subject_color || '#F59E0B'),
      title: String(a.quiz_title),
      detail: `${a.score}/${a.total_questions} · ${a.percentage}%`,
      status: 'completed',
      at: String(a.completed_at),
      materialId: a.material_id ? Number(a.material_id) : null,
      quizAttemptId: Number(a.id),
    });
  }

  // AI study sessions
  const aiSessions = db
    .prepare(`
      SELECT a.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color
      FROM ai_study_sessions a LEFT JOIN subjects s ON s.id = a.subject_id
      WHERE a.user_id = ? ORDER BY a.id DESC LIMIT 40
    `)
    .all(userId) as Array<Record<string, unknown>>;

  for (const ai of aiSessions) {
    events.push({
      uid: `ai-${ai.id}`,
      type: 'ai_session',
      id: Number(ai.id),
      subjectId: ai.subject_id ? Number(ai.subject_id) : null,
      subjectName: String(ai.subject_name || 'AI Tutor'),
      subjectNameAr: String(ai.subject_name_ar || ai.subject_name || 'المعلم الذكي'),
      subjectColor: String(ai.subject_color || '#A855F7'),
      title: `جلسة AI: ${String(ai.lesson_title)}`,
      detail: ai.status === 'completed' ? 'جلسة مكتملة' : 'جلسة غير مكتملة (قيد الدراسة)',
      status: String(ai.status),
      at: String(ai.completed_at || ai.updated_at || ai.created_at),
      materialId: ai.material_id ? Number(ai.material_id) : null,
    });
  }

  // Focus mode sessions
  const focusRows = db
    .prepare(`
      SELECT f.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color
      FROM focus_sessions f LEFT JOIN subjects s ON s.id = f.subject_id
      WHERE f.user_id = ? ORDER BY f.id DESC LIMIT 40
    `)
    .all(userId) as Array<Record<string, unknown>>;

  for (const f of focusRows) {
    events.push({
      uid: `focus-${f.id}`,
      type: 'focus',
      id: Number(f.id),
      subjectId: f.subject_id ? Number(f.subject_id) : null,
      subjectName: String(f.subject_name || 'Focus Mode'),
      subjectNameAr: String(f.subject_name_ar || f.subject_name || 'وضع التركيز'),
      subjectColor: String(f.subject_color || '#06B6D4'),
      title: `Focus Mode: ${String(f.lesson_title)}`,
      detail: `${f.correct_count || 0}/${f.attempts_count || 0} تذكر نشط`,
      status: String(f.status),
      at: String(f.completed_at || f.updated_at || f.created_at),
      materialId: f.material_id ? Number(f.material_id) : null,
    });
  }

  // Improvement events
  const impEvents = db
    .prepare(`
      SELECT ie.*, ia.concept_label, ia.subject_id, ia.material_id, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color
      FROM improvement_events ie
      JOIN improvement_areas ia ON ia.id = ie.improvement_id
      LEFT JOIN subjects s ON s.id = ia.subject_id
      WHERE ie.user_id = ?
      ORDER BY ie.id DESC LIMIT 30
    `)
    .all(userId) as Array<Record<string, unknown>>;

  for (const ev of impEvents) {
    events.push({
      uid: `imp-${ev.id}`,
      type: 'improvement',
      id: Number(ev.improvement_id),
      subjectId: ev.subject_id ? Number(ev.subject_id) : null,
      subjectName: String(ev.subject_name || 'Improvement'),
      subjectNameAr: String(ev.subject_name_ar || ev.subject_name || 'نقطة تحسين'),
      subjectColor: String(ev.subject_color || '#F43F5E'),
      title: `${ev.concept_label}`,
      detail: String(ev.note_ar || ev.note_en || ev.event_type),
      status: String(ev.event_type),
      at: String(ev.created_at),
      materialId: ev.material_id ? Number(ev.material_id) : null,
    });
  }

  // Smart Quest milestones
  const questLogs = db
    .prepare('SELECT * FROM quest_activity_log WHERE user_id = ? ORDER BY id DESC LIMIT 25')
    .all(userId) as Array<Record<string, unknown>>;

  for (const ql of questLogs) {
    events.push({
      uid: `quest-${ql.id}`,
      type: 'quest',
      id: Number(ql.id),
      subjectId: null,
      subjectName: 'Smart Quest',
      subjectNameAr: 'Smart Quest',
      subjectColor: '#FBBF24',
      title: String(ql.title_ar || ql.title_en),
      detail: `+${ql.xp_delta || 0} XP · +${ql.gems_delta || 0} Gems`,
      status: 'completed',
      at: String(ql.created_at),
      materialId: null,
    });
  }

  const filtered = events
    .filter((ev) => {
      if (subjectFilter && ev.subjectId !== subjectFilter) return false;
      if (typeFilter && typeFilter !== 'all' && ev.type !== typeFilter) return false;
      if ((fromDate || toDate) && !inDateRange(ev.at, fromDate, toDate)) return false;
      if (
        search &&
        !ev.title.toLowerCase().includes(search) &&
        !ev.detail.toLowerCase().includes(search) &&
        !ev.subjectName.toLowerCase().includes(search) &&
        !ev.subjectNameAr.toLowerCase().includes(search)
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 80);

  res.json({ events: filtered });
});

// =========================================================================
// 10. PERIOD AI REPORT SUMMARY (DAILY / WEEKLY / MONTHLY / LONG-TERM)
//     Grounded strictly in academic records; NEVER reads Mind Space journal/mood
// =========================================================================
reportsRouter.post('/reports/ai-summary', requireAuth, rateLimit('ai', 20, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const periodType = ['daily', 'weekly', 'monthly', 'long_term'].includes(String(req.body?.periodType))
    ? String(req.body.periodType)
    : 'weekly';
  const lang = req.body?.language === 'en' ? 'en' : 'ar';

  const mappedPeriod: ReportPeriod =
    periodType === 'daily'
      ? 'today'
      : periodType === 'weekly'
        ? 'week'
        : periodType === 'monthly'
          ? 'month'
          : '3m';
  const bounds = resolveDateBounds(mappedPeriod);

  const tasks = db
    .prepare("SELECT status, duration_minutes, task_type, scheduled_date FROM tasks WHERE user_id = ? AND task_type != 'break'")
    .all(userId) as Array<Record<string, unknown>>;
  const pTasks = tasks.filter((t) => inDateRange(t.scheduled_date, bounds.startDate, bounds.endDate));
  const pDone = pTasks.filter((t) => t.status === 'completed');

  const pQuizzes = (
    db
      .prepare("SELECT qa.percentage, q.title FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id WHERE qa.user_id = ? AND COALESCE(qa.attempt_status, 'completed') = 'completed'")
      .all(userId) as Array<{ percentage: number; title: string; completed_at?: string }>
  );

  const allAttemptsTimed = db
    .prepare("SELECT qa.percentage, qa.completed_at, q.title FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id WHERE qa.user_id = ? AND COALESCE(qa.attempt_status, 'completed') = 'completed'")
    .all(userId) as Array<{ percentage: number; completed_at: string; title: string }>;
  const periodAttempts = allAttemptsTimed.filter((a) => inDateRange(a.completed_at, bounds.startDate, bounds.endDate));
  const avgQuiz =
    periodAttempts.length > 0
      ? Math.round(periodAttempts.reduce((s, a) => s + Number(a.percentage || 0), 0) / periodAttempts.length)
      : null;

  const areas = getEnrichedImprovementAreas(userId);
  const activeWeak = areas.filter((a) => a.status !== 'improved').slice(0, 3);
  const improvedList = areas.filter((a) => a.status === 'improved');
  const focusDone = (
    db
      .prepare("SELECT COUNT(*) as c FROM focus_sessions WHERE user_id = ? AND status = 'completed'")
      .get(userId) as { c: number }
  ).c;

  try {
    if (!isAiConfigured()) {
      throw new AINotConfiguredError();
    }

    const factsPayload = {
      period: bounds.labelEn,
      completedTasks: pDone.length,
      plannedTasks: pTasks.length,
      quizzesInPeriod: periodAttempts.length,
      avgQuizScore: avgQuiz,
      totalAllQuizzes: pQuizzes.length,
      focusRevisionsCompleted: focusDone,
      topImprovementAreas: activeWeak.map((a) => ({
        concept: a.concept_label,
        status: a.status,
        initialScore: a.initial_score,
        latestScore: a.latest_score,
      })),
      verifiedImprovedCount: improvedList.length,
    };

    const prompt =
      lang === 'ar'
        ? `أنت محلل تعلم ذكي في SmartEdu. اكتب ملخصًا قصيرًا ودافئًا بالمصرية الطبيعية (3–4 جمل فقط) عن أداء الطالب من الأرقام التالية فقط بدون أي اختراع أرقام أو افتراض مشاعر أو ظروف شخصية أو قدرات عقلية:\n${JSON.stringify(factsPayload)}`
        : `You are a factual learning coach in SmartEdu. Write a concise 3-4 sentence academic summary strictly from these real records without inventing numbers, emotions, intelligence judgments, or personal traits:\n${JSON.stringify(factsPayload)}`;

    const response = await generateAiContent({ contents: prompt, timeoutMs: 15000 });

    const aiText = response?.text?.trim();
    if (!aiText) {
      throw new Error('AI returned an empty summary.');
    }
    res.json({
      summary: aiText,
      aiEnhanced: true,
      periodType,
    });
  } catch (err) {
    sendAiRouteError(res, err);
  }
}));
