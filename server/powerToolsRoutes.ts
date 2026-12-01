import { Router } from 'express';
import type { Response } from 'express';
import { db } from './db.ts';
import { rateLimit, requireAuth } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { asyncHandler } from './http.ts';
import { awardPoints, getDashboardSnapshot } from './engine.ts';
import { AINotConfiguredError, generateAiContent, isAiConfigured, sendAiRouteError, Type } from './aiProvider.ts';
import { sanitizeText } from './validation.ts';

export const powerToolsRouter = Router();

// =========================================================================
// 1. GLOBAL SPOTLIGHT COMMAND SEARCH (/api/search/global)
// =========================================================================
powerToolsRouter.get('/search/global', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const rawQuery = sanitizeText(String(req.query.q || ''), 120);
  if (!rawQuery || rawQuery.length < 1) {
    res.json({
      query: '',
      materials: [],
      tasks: [],
      quizzes: [],
      flashcards: [],
      notes: [],
      subjects: [],
    });
    return;
  }

  const pattern = `%${rawQuery}%`;

  const subjects = db
    .prepare(
      `SELECT id, name, name_ar, color, progress_percent
       FROM subjects
       WHERE user_id = ? AND COALESCE(is_archived, 0) = 0
         AND (name LIKE ? OR name_ar LIKE ?)
       ORDER BY id DESC LIMIT 5`
    )
    .all(userId, pattern, pattern);

  const materials = db
    .prepare(
      `SELECT m.id, m.title, m.type, m.subject_id, s.name as subject_name, s.name_ar as subject_name_ar
       FROM materials m
       LEFT JOIN subjects s ON s.id = m.subject_id
       WHERE m.user_id = ? AND COALESCE(m.is_deleted, 0) = 0
         AND (m.title LIKE ? OR m.summary LIKE ? OR m.original_name LIKE ?)
       ORDER BY m.id DESC LIMIT 5`
    )
    .all(userId, pattern, pattern, pattern);

  const tasks = db
    .prepare(
      `SELECT t.id, t.title, t.scheduled_date, t.status, t.priority, s.name as subject_name, s.name_ar as subject_name_ar
       FROM tasks t
       LEFT JOIN subjects s ON s.id = t.subject_id
       WHERE t.user_id = ? AND (t.title LIKE ? OR t.description LIKE ?)
       ORDER BY CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END, t.scheduled_date DESC
       LIMIT 5`
    )
    .all(userId, pattern, pattern);

  const quizzes = db
    .prepare(
      `SELECT q.id, q.title, q.topic_name, q.question_count, q.difficulty, s.name as subject_name, s.name_ar as subject_name_ar
       FROM quizzes q
       LEFT JOIN subjects s ON s.id = q.subject_id
       WHERE q.user_id = ? AND (q.title LIKE ? OR q.topic_name LIKE ? OR q.lesson_title LIKE ?)
       ORDER BY q.id DESC LIMIT 5`
    )
    .all(userId, pattern, pattern, pattern);

  const flashcards = db
    .prepare(
      `SELECT f.id, f.front, f.back, f.topic_name, f.subject_id
       FROM flashcards f
       WHERE f.user_id = ? AND (f.front LIKE ? OR f.back LIKE ? OR f.topic_name LIKE ?)
       ORDER BY f.id DESC LIMIT 5`
    )
    .all(userId, pattern, pattern, pattern);

  const notes = db
    .prepare(
      `SELECT n.id, n.title, substr(n.content, 1, 100) as preview, n.subject_id
       FROM notes n
       WHERE n.user_id = ? AND (n.title LIKE ? OR n.content LIKE ?)
       ORDER BY n.updated_at DESC LIMIT 5`
    )
    .all(userId, pattern, pattern);

  res.json({
    query: rawQuery,
    subjects,
    materials,
    tasks,
    quizzes,
    flashcards,
    notes,
  });
});

// =========================================================================
// 2. SMART MISTAKE NOTEBOOK (/api/mistakes/*)
// =========================================================================
function backfillRecentMistakesIfEmpty(userId: number): void {
  const existingCount = db
    .prepare('SELECT COUNT(*) as c FROM mistake_notebook WHERE user_id = ?')
    .get(userId) as { c: number };
  if (existingCount.c > 0) return;

  const wrongRows = db
    .prepare(`
      SELECT qa.attempt_id, qa.question_id, qa.user_answer, qa.grading_feedback,
             att.quiz_id, q.subject_id, q.topic_name,
             qq.prompt, qq.correct_answer, qq.explanation, qq.topic_tag
      FROM quiz_answers qa
      JOIN quiz_attempts att ON att.id = qa.attempt_id
      JOIN quizzes q ON q.id = att.quiz_id
      JOIN quiz_questions qq ON qq.id = qa.question_id
      WHERE att.user_id = ? AND qa.is_correct = 0
      ORDER BY qa.id DESC
      LIMIT 40
    `)
    .all(userId) as Array<Record<string, unknown>>;

  if (wrongRows.length === 0) return;

  const ins = db.prepare(`
    INSERT OR IGNORE INTO mistake_notebook (
      user_id, quiz_id, attempt_id, question_id, subject_id, topic_tag,
      prompt, user_answer, correct_answer, explanation, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'needs_review')
  `);
  const tx = db.transaction(() => {
    for (const r of wrongRows) {
      ins.run(
        userId,
        r.quiz_id || null,
        r.attempt_id || null,
        Number(r.question_id),
        r.subject_id || null,
        String(r.topic_tag || r.topic_name || 'General'),
        String(r.prompt || ''),
        String(r.user_answer || '(No answer)'),
        String(r.correct_answer || ''),
        String(r.explanation || r.grading_feedback || '')
      );
    }
  });
  tx();
}

powerToolsRouter.get('/mistakes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  backfillRecentMistakesIfEmpty(userId);

  const statusFilter = typeof req.query.status === 'string' ? req.query.status : 'all';
  const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;

  const conditions = ['m.user_id = ?'];
  const params: Array<string | number> = [userId];

  if (statusFilter === 'needs_review' || statusFilter === 'mastered') {
    conditions.push('m.status = ?');
    params.push(statusFilter);
  }
  if (subjectId && Number.isFinite(subjectId)) {
    conditions.push('m.subject_id = ?');
    params.push(subjectId);
  }

  const mistakes = db
    .prepare(`
      SELECT m.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             q.title as quiz_title
      FROM mistake_notebook m
      LEFT JOIN subjects s ON s.id = m.subject_id
      LEFT JOIN quizzes q ON q.id = m.quiz_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY CASE WHEN m.status = 'needs_review' THEN 0 ELSE 1 END, m.created_at DESC, m.id DESC
      LIMIT 120
    `)
    .all(...params);

  const counts = db
    .prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'needs_review' THEN 1 ELSE 0 END) as needs_review,
        SUM(CASE WHEN status = 'mastered' THEN 1 ELSE 0 END) as mastered
      FROM mistake_notebook
      WHERE user_id = ?
    `)
    .get(userId) as { total: number; needs_review: number; mastered: number };

  res.json({
    mistakes,
    stats: {
      total: Number(counts.total || 0),
      needsReview: Number(counts.needs_review || 0),
      mastered: Number(counts.mastered || 0),
    },
  });
});

powerToolsRouter.patch('/mistakes/:id/status', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const mistakeId = Number(req.params.id);
  const nextStatus = req.body?.status === 'mastered' ? 'mastered' : 'needs_review';

  const row = db
    .prepare('SELECT id, status FROM mistake_notebook WHERE id = ? AND user_id = ?')
    .get(mistakeId, userId) as { id: number; status: string } | undefined;

  if (!row) {
    res.status(404).json({ error: 'Mistake entry not found.', errorAr: 'السجل غير موجود في دفتر الأخطاء.' });
    return;
  }

  let xpAwarded = 0;
  if (nextStatus === 'mastered') {
    db.prepare(
      "UPDATE mistake_notebook SET status = 'mastered', review_count = review_count + 1, mastered_at = datetime('now') WHERE id = ?"
    ).run(mistakeId);
    if (row.status !== 'mastered') {
      xpAwarded = 15;
      awardPoints(
        userId,
        xpAwarded,
        'mistake_notebook',
        mistakeId,
        'Mistake mastered in Mistake Notebook',
        'إتقان خطأ سابق في دفتر الأخطاء الذكي'
      );
    }
  } else {
    db.prepare(
      "UPDATE mistake_notebook SET status = 'needs_review', mastered_at = NULL WHERE id = ?"
    ).run(mistakeId);
  }

  res.json({
    ok: true,
    status: nextStatus,
    xpAwarded,
    snapshot: getDashboardSnapshot(userId),
  });
});

powerToolsRouter.post('/mistakes/:id/to-flashcard', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const mistakeId = Number(req.params.id);

  const row = db
    .prepare('SELECT * FROM mistake_notebook WHERE id = ? AND user_id = ?')
    .get(mistakeId, userId) as
    | {
        id: number;
        subject_id: number | null;
        topic_tag: string;
        prompt: string;
        correct_answer: string;
        explanation: string;
        converted_flashcard_id: number | null;
      }
    | undefined;

  if (!row) {
    res.status(404).json({ error: 'Mistake entry not found.', errorAr: 'السجل غير موجود.' });
    return;
  }

  if (row.converted_flashcard_id) {
    const existingCard = db
      .prepare('SELECT id FROM flashcards WHERE id = ? AND user_id = ?')
      .get(row.converted_flashcard_id, userId) as { id: number } | undefined;
    if (existingCard) {
      res.json({ ok: true, flashcardId: existingCard.id, alreadyExists: true });
      return;
    }
  }

  const backText = row.explanation
    ? `${row.correct_answer}\n\n— ${row.explanation}`
    : row.correct_answer;

  const ins = db
    .prepare(`
      INSERT INTO flashcards (user_id, subject_id, topic_name, front, back, hint, source_type, next_review_at)
      VALUES (?, ?, ?, ?, ?, ?, 'mistake_notebook', datetime('now'))
    `)
    .run(userId, row.subject_id, row.topic_tag, row.prompt, backText, row.topic_tag);

  const flashcardId = Number(ins.lastInsertRowid);
  db.prepare('UPDATE mistake_notebook SET converted_flashcard_id = ? WHERE id = ?').run(flashcardId, mistakeId);

  res.status(201).json({ ok: true, flashcardId, alreadyExists: false });
});

powerToolsRouter.delete('/mistakes/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const result = db
    .prepare('DELETE FROM mistake_notebook WHERE id = ? AND user_id = ?')
    .run(Number(req.params.id), req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Mistake entry not found.' });
    return;
  }
  res.json({ ok: true });
});

// =========================================================================
// 3. FEYNMAN EXPLAIN-IT-BACK STUDIO (/api/feynman/*)
// =========================================================================

powerToolsRouter.get('/feynman/sessions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const sessions = db
    .prepare(`
      SELECT f.*, s.name as subject_name, s.name_ar as subject_name_ar, m.title as material_title
      FROM feynman_sessions f
      LEFT JOIN subjects s ON s.id = f.subject_id
      LEFT JOIN materials m ON m.id = f.material_id
      WHERE f.user_id = ?
      ORDER BY f.id DESC
      LIMIT 30
    `)
    .all(req.user!.id);

  res.json({ sessions });
});

powerToolsRouter.post(
  '/feynman/evaluate',
  requireAuth,
  rateLimit('feynman', 20, 60_000),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const topicTitle = sanitizeText(req.body?.topicTitle, 180);
    const explanation = sanitizeText(req.body?.explanation, 4000);
    const pastedReference = sanitizeText(req.body?.referenceNotes, 3000);
    const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
    const materialId = req.body?.materialId ? Number(req.body.materialId) : null;
    const language: 'en' | 'ar' = req.body?.language === 'ar' ? 'ar' : 'en';

    if (!topicTitle || topicTitle.length < 2) {
      res.status(400).json({ error: 'Please enter a topic or lesson title.', errorAr: 'يرجى كتابة اسم المفهوم أو الدرس.' });
      return;
    }
    if (!explanation || explanation.length < 15) {
      res.status(400).json({
        error: 'Please write or dictate at least a couple of sentences explaining the concept.',
        errorAr: 'يرجى كتابة أو إملاء جملتين على الأقل لشرح المفهوم بأسلوبك.',
      });
      return;
    }

    // Gather grounded reference snippets from material or pasted textbook paragraph
    let referenceText = pastedReference || '';
    let evaluationSource = pastedReference
      ? language === 'ar'
        ? 'مقارنة مع الفقرة المرجعية اللي لصقتها'
        : 'Compared against your pasted reference excerpt'
      : language === 'ar'
        ? 'تقييم بالذكاء الاصطناعي لوضوح الشرح والسبب والمثال'
        : 'AI evaluation of conceptual clarity, reasoning, and example';

    if (materialId) {
      const mat = db
        .prepare('SELECT title, summary, raw_text FROM materials WHERE id = ? AND user_id = ? AND COALESCE(is_deleted, 0) = 0')
        .get(materialId, userId) as { title?: string; summary?: string; raw_text?: string } | undefined;
      if (mat) {
        referenceText = `${mat.summary || ''}\n${(mat.raw_text || '').slice(0, 1800)}\n${referenceText}`.trim();
        evaluationSource =
          language === 'ar'
            ? `مقارنة مباشرة مع ملفك: "${mat.title || ''}"`
            : `Compared directly against your material: "${mat.title || ''}"`;
      }
    } else if (subjectId && !pastedReference) {
      const mats = db
        .prepare(
          'SELECT title, summary FROM materials WHERE subject_id = ? AND user_id = ? AND COALESCE(is_deleted, 0) = 0 ORDER BY id DESC LIMIT 3'
        )
        .all(subjectId, userId) as Array<{ title: string; summary: string }>;
      if (mats.length > 0) {
        referenceText = mats.map((m) => `${m.title}: ${m.summary}`).join('\n');
        evaluationSource =
          language === 'ar'
            ? 'مقارنة مع ملخصات ملفاتك في هذه المادة'
            : 'Compared against your uploaded subject materials';
      }
    }

    let result: {
      clarityScore: number;
      coveredPoints: string[];
      missingPoints: string[];
      coachFeedback: string;
    };

    try {
      if (!isAiConfigured()) {
        throw new AINotConfiguredError();
      }

      const aiOut = await generateAiContent({
        contents: `Topic: ${topicTitle}\nReference Context: ${referenceText.slice(0, 1200) || 'General curriculum knowledge'}\nStudent Explanation: ${explanation}`,
        systemInstruction:
          language === 'ar'
            ? 'أنت مدرب تعلم بطريقة فاينمان. قيّم شرح الطالب للمفهوم بأسلوب مشجع ومختصر باللهجة/العربية الواضحة وأرجع JSON فقط. يجب أن تكون قيمة clarityScore عدداً صحيحاً من 25 إلى 100 (نسبة مئوية).'
            : 'You are a Feynman Technique study coach. Evaluate the student explanation constructively and return JSON only. clarityScore must be an integer percentage from 25 to 100.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            clarityScore: {
              type: Type.NUMBER,
              description: 'Integer percentage from 25 to 100 representing explanation clarity',
            },
            coveredPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
            missingPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
            coachFeedback: { type: Type.STRING },
          },
          required: ['clarityScore', 'coveredPoints', 'missingPoints', 'coachFeedback'],
        },
        timeoutMs: 20000,
      });

      const parsed = JSON.parse(aiOut.text || '{}') as Partial<typeof result>;
      if (
        typeof parsed.clarityScore !== 'number' ||
        !Number.isFinite(parsed.clarityScore) ||
        !Array.isArray(parsed.coveredPoints) ||
        !Array.isArray(parsed.missingPoints) ||
        typeof parsed.coachFeedback !== 'string' ||
        parsed.coachFeedback.trim().length <= 10
      ) {
        throw new Error('AI returned an invalid Feynman evaluation.');
      }

      let normalizedScore = parsed.clarityScore;
      if (normalizedScore > 0 && normalizedScore <= 1) normalizedScore *= 100;
      else if (normalizedScore > 1 && normalizedScore <= 10) normalizedScore *= 10;
      result = {
        clarityScore: Math.max(25, Math.min(100, Math.round(normalizedScore))),
        coveredPoints: parsed.coveredPoints.slice(0, 5).map(String),
        missingPoints: parsed.missingPoints.slice(0, 5).map(String),
        coachFeedback: `${parsed.coachFeedback.trim()}\n📌 ${language === 'ar' ? 'أساس التقييم:' : 'Evaluation basis:'} ${evaluationSource}`,
      };
    } catch (err) {
      sendAiRouteError(res, err);
      return;
    }

    const ins = db
      .prepare(`
        INSERT INTO feynman_sessions (
          user_id, subject_id, material_id, topic_title, student_explanation,
          clarity_score, covered_points_json, missing_points_json, coach_feedback
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        userId,
        subjectId,
        materialId,
        topicTitle,
        explanation,
        result.clarityScore,
        JSON.stringify(result.coveredPoints),
        JSON.stringify(result.missingPoints),
        result.coachFeedback
      );

    const sessionId = Number(ins.lastInsertRowid);
    awardPoints(
      userId,
      25,
      'feynman_studio',
      sessionId,
      `Feynman Studio mastery: ${topicTitle}`,
      `إتمام شرح فاينمان لمفهوم: ${topicTitle}`
    );

    const session = db
      .prepare(`
        SELECT f.*, s.name as subject_name, s.name_ar as subject_name_ar, m.title as material_title
        FROM feynman_sessions f
        LEFT JOIN subjects s ON s.id = f.subject_id
        LEFT JOIN materials m ON m.id = f.material_id
        WHERE f.id = ?
      `)
      .get(Number(ins.lastInsertRowid));

    res.status(201).json({
      session,
      evaluation: result,
      xpAwarded: 25,
      snapshot: getDashboardSnapshot(userId),
    });
  })
);

powerToolsRouter.delete('/feynman/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const result = db
    .prepare('DELETE FROM feynman_sessions WHERE id = ? AND user_id = ?')
    .run(Number(req.params.id), req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  res.json({ ok: true });
});
