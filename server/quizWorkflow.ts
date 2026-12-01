import { db } from './db.ts';
import {
  awardPoints,
  createNotification,
  recalculateStudentState,
  touchStudyStreak,
} from './engine.ts';
import { analyzeQuizPerformanceWithAI } from './ai.ts';
import { gradeShortAnswersSemanticWithAI } from './quizAiService.ts';

export async function submitQuizAttemptWorkflow(
  userId: number,
  quizId: number,
  answersMap: Record<string, string>,
  language: 'en' | 'ar',
  options?: {
    attemptId?: number | null;
    durationSeconds?: number;
    quizMode?: 'practice' | 'assessment';
  }
): Promise<{
  ok: boolean;
  errorEn?: string;
  errorAr?: string;
  attempt?: Record<string, unknown>;
  aiInsightAvailable?: boolean;
  buddyMessageEn?: string;
  buddyMessageAr?: string;
}> {
  const quiz = db
    .prepare(`
      SELECT q.*, s.name as subject_name, s.name_ar as subject_name_ar
      FROM quizzes q
      LEFT JOIN subjects s ON s.id = q.subject_id
      WHERE q.id = ? AND q.user_id = ?
    `)
    .get(quizId, userId) as Record<string, unknown> | undefined;

  if (!quiz) {
    return { ok: false, errorEn: 'Quiz not found.', errorAr: 'الاختبار غير موجود.' };
  }

  const questions = db
    .prepare('SELECT * FROM quiz_questions WHERE quiz_id = ? ORDER BY order_index ASC')
    .all(quizId) as Array<Record<string, unknown>>;

  if (questions.length === 0) {
    return { ok: false, errorEn: 'Quiz has no questions.', errorAr: 'لا يحتوي الاختبار على أسئلة.' };
  }

  // Semantic grading batch for answered short-answer questions
  const shortItems = questions
    .filter((q) => q.question_type === 'short' && String(answersMap[String(q.id)] || '').trim().length > 0)
    .map((q) => ({
      questionId: Number(q.id),
      prompt: String(q.prompt),
      expectedAnswer: String(q.correct_answer || ''),
      studentAnswer: String(answersMap[String(q.id)] || '').trim(),
    }));

  let shortGradeMap = new Map<number, { isCorrect: boolean; feedback: string }>();
  if (shortItems.length > 0) {
    try {
      shortGradeMap = await Promise.race([
        gradeShortAnswersSemanticWithAI(shortItems, language),
        new Promise<Map<number, { isCorrect: boolean; feedback: string }>>((_, rej) =>
          setTimeout(() => rej(new Error('short-grade-timeout')), 20000)
        ),
      ]);
    } catch {
      shortGradeMap = new Map();
    }
  }

  let score = 0;
  let unansweredCount = 0;
  const topicStats: Record<string, { correct: number; total: number }> = {};
  const objectiveStats: Record<string, { correct: number; total: number }> = {};
  const mistakes: Array<{ prompt: string; userAnswer: string; correctAnswer: string; topic: string }> = [];
  const gradedAnswers: Array<{
    questionId: number;
    userAnswer: string;
    isCorrect: boolean;
    feedback: string;
  }> = [];

  for (const q of questions) {
    const qId = Number(q.id);
    const userAns = String(answersMap[String(qId)] || '').trim();
    const correctAns = String(q.correct_answer || '').trim();
    const topic = String(q.topic_tag || quiz.topic_name || 'General');
    const objective = String(q.learning_objective || topic);

    if (!topicStats[topic]) topicStats[topic] = { correct: 0, total: 0 };
    topicStats[topic].total += 1;

    if (!objectiveStats[objective]) objectiveStats[objective] = { correct: 0, total: 0 };
    objectiveStats[objective].total += 1;

    let isCorrect = false;
    let feedback = '';

    if (!userAns) {
      unansweredCount += 1;
      isCorrect = false;
      feedback = language === 'ar' ? 'لم يتم الإجابة على هذا السؤال.' : 'Question was left unanswered.';
    } else if (q.question_type === 'short') {
      const semantic = shortGradeMap.get(qId);
      if (semantic) {
        isCorrect = semantic.isCorrect;
        feedback = semantic.feedback;
      } else {
        const uNorm = userAns.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]/g, '');
        const cNorm = correctAns.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]/g, '');
        isCorrect = Boolean(uNorm && cNorm && (uNorm === cNorm || uNorm.includes(cNorm) || cNorm.includes(uNorm)));
        feedback = isCorrect ? (language === 'ar' ? 'إجابة صحيحة!' : 'Correct!') : '';
      }
    } else {
      isCorrect = userAns.toLowerCase() === correctAns.toLowerCase();
      if (!isCorrect) {
        try {
          const incMap = JSON.parse(String(q.incorrect_explanations_json || '{}')) as Record<string, string>;
          feedback = incMap[userAns] || '';
        } catch {
          feedback = '';
        }
      }
    }

    if (isCorrect) {
      score += 1;
      topicStats[topic].correct += 1;
      objectiveStats[objective].correct += 1;
    } else {
      mistakes.push({
        prompt: String(q.prompt),
        userAnswer: userAns || '(No answer)',
        correctAnswer: correctAns,
        topic,
      });
    }
    gradedAnswers.push({ questionId: qId, userAnswer: userAns, isCorrect, feedback });
  }

  const total = questions.length;
  const incorrectCount = total - score - unansweredCount;
  const percentage = Math.round((score / total) * 100);

  const weakTopics: string[] = [];
  const strongTopics: string[] = [];
  for (const [topic, stat] of Object.entries(topicStats)) {
    const topicPct = Math.round((stat.correct / stat.total) * 100);
    if (topicPct < 70) weakTopics.push(topic);
    else strongTopics.push(topic);
  }

  // Check previous attempt on same quiz or same subject/topic to give genuine improvement feedback
  const prevAttempt = db
    .prepare(
      `SELECT qa.percentage FROM quiz_attempts qa
       JOIN quizzes q ON q.id = qa.quiz_id
       WHERE qa.user_id = ? AND qa.attempt_status = 'completed'
         AND (qa.quiz_id = ? OR (q.subject_id IS NOT NULL AND q.subject_id = ?))
       ORDER BY qa.id DESC LIMIT 1`
    )
    .get(userId, quizId, quiz.subject_id || null) as { percentage: number } | undefined;

  const smartRecs: string[] = [];
  if (prevAttempt && percentage > prevAttempt.percentage) {
    smartRecs.push(
      language === 'ar'
        ? `أداؤك اتحسن عن المرة اللي فاتت (+${percentage - prevAttempt.percentage}%)! عاش يا بطل.`
        : `Your score improved by +${percentage - prevAttempt.percentage}% compared to your previous attempt!`
    );
  }
  if (weakTopics.length > 0) {
    smartRecs.push(
      language === 'ar'
        ? `محتاج تراجع الجزء الخاص بـ: ${weakTopics.slice(0, 2).join('، ')}.`
        : `Focus your next revision on: ${weakTopics.slice(0, 2).join(', ')}.`
    );
  }
  if (percentage >= 85 && String(quiz.difficulty) !== 'hard') {
    smartRecs.push(
      language === 'ar'
        ? 'أنت متمكن من المفاهيم الأساسية، جرب مستوى أصعب المرة الجاية.'
        : 'You have strong mastery of the core concepts—try a harder difficulty next!'
    );
  }
  if (incorrectCount > 0 && quiz.material_id) {
    smartRecs.push(
      language === 'ar'
        ? `فيه ${incorrectCount} سؤال محتاجين مراجعة من المصدر الأصلي.`
        : `${incorrectCount} question(s) can be reviewed directly from your original material.`
    );
  }

  const weakFallback = weakTopics[0] || String(quiz.title);
  let aiInsight = {
    analysis: '',
    actionTitleEn: `Review ${weakFallback} (20m)`,
    actionTitleAr: `مراجعة ${weakFallback} (20 دقيقة)`,
    reasonEn: `Based on your ${percentage}% result in ${String(quiz.title)}.`,
    reasonAr: `بناءً على نتيجتك ${percentage}% في ${String(quiz.title)}.`,
  };
  try {
    aiInsight = await Promise.race([
      analyzeQuizPerformanceWithAI({
        quizTitle: String(quiz.title),
        subjectName: String(quiz.subject_name || 'General'),
        score,
        total,
        percentage,
        weakTopics,
        strongTopics,
        mistakes,
        language,
      }),
      new Promise<typeof aiInsight>((_, rej) =>
        setTimeout(() => rej(new Error('ai-insight-timeout')), 18000)
      ),
    ]);
  } catch {
    aiInsight.analysis = '';
  }

  let attemptId = 0;
  const durationSeconds = Math.max(0, Number(options?.durationSeconds || 0));
  const quizMode = options?.quizMode || (quiz.quiz_mode === 'practice' ? 'practice' : 'assessment');

  const tx = db.transaction(() => {
    const existingDraft =
      options?.attemptId
        ? (db
            .prepare("SELECT id FROM quiz_attempts WHERE id = ? AND quiz_id = ? AND user_id = ? AND attempt_status = 'in_progress'")
            .get(options.attemptId, quizId, userId) as { id: number } | undefined)
        : undefined;

    if (existingDraft) {
      attemptId = existingDraft.id;
      db.prepare(`
        UPDATE quiz_attempts
        SET score = ?, total_questions = ?, percentage = ?, correct_count = ?, incorrect_count = ?, unanswered_count = ?,
            completion_duration_seconds = ?, attempt_status = 'completed', quiz_mode = ?,
            ai_analysis = ?, weak_topics_json = ?, strong_topics_json = ?, recommendations_json = ?,
            submitted_at = datetime('now'), completed_at = datetime('now')
        WHERE id = ?
      `).run(
        score,
        total,
        percentage,
        score,
        incorrectCount,
        unansweredCount,
        durationSeconds,
        quizMode,
        aiInsight.analysis,
        JSON.stringify(weakTopics),
        JSON.stringify(strongTopics),
        JSON.stringify(smartRecs),
        attemptId
      );
      db.prepare('DELETE FROM quiz_answers WHERE attempt_id = ?').run(attemptId);
    } else {
      const attemptRes = db
        .prepare(`
          INSERT INTO quiz_attempts (
            quiz_id, user_id, score, total_questions, percentage, correct_count, incorrect_count, unanswered_count,
            completion_duration_seconds, attempt_status, quiz_mode, ai_analysis, weak_topics_json, strong_topics_json,
            recommendations_json, started_at, submitted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
        `)
        .run(
          quizId,
          userId,
          score,
          total,
          percentage,
          score,
          incorrectCount,
          unansweredCount,
          durationSeconds,
          quizMode,
          aiInsight.analysis,
          JSON.stringify(weakTopics),
          JSON.stringify(strongTopics),
          JSON.stringify(smartRecs)
        );
      attemptId = Number(attemptRes.lastInsertRowid);
    }

    const qById = new Map(questions.map((q) => [Number(q.id), q]));
    const ansIns = db.prepare(
      "INSERT INTO quiz_answers (attempt_id, question_id, user_answer, is_correct, grading_feedback, answered_at) VALUES (?, ?, ?, ?, ?, datetime('now'))"
    );
    const mistakeUpsert = db.prepare(`
      INSERT INTO mistake_notebook (
        user_id, quiz_id, attempt_id, question_id, subject_id, topic_tag,
        prompt, user_answer, correct_answer, explanation, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'needs_review')
      ON CONFLICT(user_id, question_id) DO UPDATE SET
        quiz_id = excluded.quiz_id,
        attempt_id = excluded.attempt_id,
        user_answer = excluded.user_answer,
        explanation = excluded.explanation,
        status = 'needs_review',
        mastered_at = NULL,
        created_at = datetime('now')
    `);
    const mistakeRetryRight = db.prepare(
      "UPDATE mistake_notebook SET review_count = review_count + 1 WHERE user_id = ? AND question_id = ?"
    );
    for (const ga of gradedAnswers) {
      ansIns.run(attemptId, ga.questionId, ga.userAnswer, ga.isCorrect ? 1 : 0, ga.feedback);
      const qRow = qById.get(ga.questionId);
      if (!qRow) continue;
      if (!ga.isCorrect) {
        mistakeUpsert.run(
          userId,
          quizId,
          attemptId,
          ga.questionId,
          quiz.subject_id || null,
          String(qRow.topic_tag || quiz.topic_name || 'General'),
          String(qRow.prompt || ''),
          ga.userAnswer || (language === 'ar' ? '(بدون إجابة)' : '(No answer)'),
          String(qRow.correct_answer || ''),
          String(qRow.explanation || ga.feedback || '')
        );
      } else {
        mistakeRetryRight.run(userId, ga.questionId);
      }
    }

    // Update quiz_performance table per learning objective
    const lessonTitle = String(quiz.lesson_title || quiz.topic_name || quiz.title || '');
    for (const [objective, stat] of Object.entries(objectiveStats)) {
      const existingPerf = db
        .prepare('SELECT id, attempts_count, correct_count FROM quiz_performance WHERE user_id = ? AND learning_objective = ?')
        .get(userId, objective) as { id: number; attempts_count: number; correct_count: number } | undefined;
      if (existingPerf) {
        const nextTotal = existingPerf.attempts_count + stat.total;
        const nextCorrect = existingPerf.correct_count + stat.correct;
        const nextAcc = Math.round((nextCorrect / Math.max(1, nextTotal)) * 100);
        const revStatus = nextAcc >= 80 ? 'mastered' : nextAcc >= 60 ? 'improving' : 'needs_review';
        db.prepare(`
          UPDATE quiz_performance
          SET subject_id = COALESCE(?, subject_id), lesson_title = ?, attempts_count = ?, correct_count = ?,
              accuracy = ?, revision_status = ?, last_practiced_at = datetime('now')
          WHERE id = ?
        `).run(quiz.subject_id || null, lessonTitle, nextTotal, nextCorrect, nextAcc, revStatus, existingPerf.id);
      } else {
        const acc = Math.round((stat.correct / Math.max(1, stat.total)) * 100);
        const revStatus = acc >= 80 ? 'mastered' : acc >= 60 ? 'improving' : 'needs_review';
        db.prepare(`
          INSERT INTO quiz_performance (user_id, subject_id, lesson_title, learning_objective, attempts_count, correct_count, accuracy, revision_status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(userId, quiz.subject_id || null, lessonTitle, objective, stat.total, stat.correct, acc, revStatus);
      }
    }

    // Update weaknesses & strengths with real evidence
    for (const topic of weakTopics) {
      const stat = topicStats[topic];
      const topicPct = Math.round((stat.correct / stat.total) * 100);
      const existing = db
        .prepare('SELECT id, evidence_count, average_score FROM weaknesses WHERE user_id = ? AND topic_name = ?')
        .get(userId, topic) as { id: number; evidence_count: number; average_score: number } | undefined;

      let weaknessId: number;
      if (existing) {
        const nextCount = existing.evidence_count + 1;
        const nextAvg = Math.round((existing.average_score * existing.evidence_count + topicPct) / nextCount);
        db.prepare(`
          UPDATE weaknesses
          SET evidence_count = ?, average_score = ?, status = 'active', recommended_action = ?, last_detected_at = datetime('now')
          WHERE id = ?
        `).run(nextCount, nextAvg, aiInsight.actionTitleEn, existing.id);
        weaknessId = existing.id;
      } else {
        const wRes = db
          .prepare(`
            INSERT INTO weaknesses (user_id, subject_id, topic_name, evidence_count, average_score, status, recommended_action)
            VALUES (?, ?, ?, 1, ?, 'active', ?)
          `)
          .run(userId, quiz.subject_id || null, topic, topicPct, aiInsight.actionTitleEn);
        weaknessId = Number(wRes.lastInsertRowid);
      }

      db.prepare(`
        INSERT INTO ai_recommendations (user_id, subject_id, topic_name, reason_en, reason_ar, action_title_en, action_title_ar, duration_minutes, weakness_id, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, 20, ?, 'pending')
      `).run(
        userId,
        quiz.subject_id || null,
        topic,
        aiInsight.reasonEn,
        aiInsight.reasonAr,
        aiInsight.actionTitleEn,
        aiInsight.actionTitleAr,
        weaknessId
      );
    }

    for (const topic of strongTopics) {
      const stat = topicStats[topic];
      const topicPct = Math.round((stat.correct / stat.total) * 100);
      const existingStr = db
        .prepare('SELECT id, evidence_count, average_score FROM strengths WHERE user_id = ? AND topic_name = ?')
        .get(userId, topic) as { id: number; evidence_count: number; average_score: number } | undefined;
      if (existingStr) {
        const nextCount = existingStr.evidence_count + 1;
        const nextAvg = Math.round((existingStr.average_score * existingStr.evidence_count + topicPct) / nextCount);
        db.prepare("UPDATE strengths SET evidence_count = ?, average_score = ?, last_detected_at = datetime('now') WHERE id = ?").run(
          nextCount,
          nextAvg,
          existingStr.id
        );
      } else {
        db.prepare('INSERT INTO strengths (user_id, subject_id, topic_name, evidence_count, average_score) VALUES (?, ?, ?, 1, ?)').run(
          userId,
          quiz.subject_id || null,
          topic,
          topicPct
        );
      }

      if (topicPct >= 80) {
        db.prepare("UPDATE weaknesses SET status = 'resolved' WHERE user_id = ? AND topic_name = ?").run(userId, topic);
      }
    }

    // Complete linked task if any
    const linkedTask = db
      .prepare("SELECT id FROM tasks WHERE user_id = ? AND quiz_id = ? AND status != 'completed' LIMIT 1")
      .get(userId, quizId) as { id: number } | undefined;
    if (linkedTask) {
      db.prepare("UPDATE tasks SET status = 'completed', completed_at = ? WHERE id = ?").run(
        new Date().toISOString(),
        linkedTask.id
      );
    }

    // Advance linked Quest mission if quiz is part of a quest
    const linkedMission = db
      .prepare("SELECT * FROM quest_missions WHERE user_id = ? AND linked_quiz_id = ? AND status != 'completed' LIMIT 1")
      .get(userId, quizId) as { id: number; quest_id: number; step_order: number; xp_reward: number } | undefined;
    if (linkedMission) {
      db.prepare("UPDATE quest_missions SET status = 'completed', completed_at = ? WHERE id = ?").run(
        new Date().toISOString(),
        linkedMission.id
      );
      awardPoints(userId, linkedMission.xp_reward, 'quest_mission', linkedMission.id, 'Completed Smart Quest quiz mission', 'إتمام اختبار Smart Quest');
      const nextM = db
        .prepare("SELECT id FROM quest_missions WHERE quest_id = ? AND step_order > ? AND status = 'locked' ORDER BY step_order ASC LIMIT 1")
        .get(linkedMission.quest_id, linkedMission.step_order) as { id: number } | undefined;
      if (nextM) {
        db.prepare("UPDATE quest_missions SET status = 'active' WHERE id = ?").run(nextM.id);
      }
    }

    // Points & Streak & Notification
    const earnedPts = Math.max(15, Math.round((percentage / 100) * 60));
    awardPoints(
      userId,
      earnedPts,
      'quiz',
      attemptId,
      `Quiz completed: ${quiz.title} (${percentage}%)`,
      `تم إتمام الاختبار: ${quiz.title} (${percentage}%)`
    );

    createNotification(
      userId,
      'quiz',
      `Quiz Graded: ${percentage}%`,
      `نتيجة الاختبار: ${percentage}%`,
      weakTopics.length > 0
        ? `Review recommended for: ${weakTopics.join(', ')}.`
        : `Strong performance on ${quiz.title}!`,
      weakTopics.length > 0
        ? `نوصي بمراجعة: ${weakTopics.join('، ')}.`
        : `أداء ممتاز في ${quiz.title}!`,
      'quizzes'
    );

    touchStudyStreak(userId);
    recalculateStudentState(userId);
  });

  tx();

  const attempt = db.prepare('SELECT * FROM quiz_attempts WHERE id = ?').get(attemptId) as Record<string, unknown>;
  const buddyMessageEn =
    percentage >= 80
      ? `Excellent ${percentage}% score! Your mastery is climbing steadily.`
      : `Good effort (${percentage}%). Let's review ${weakTopics[0] || 'these concepts'} before moving on.`;
  const buddyMessageAr =
    percentage >= 80
      ? `نتيجة ممتازة (${percentage}%)! مستواك في تقدم مستمر.`
      : `محاولة جيدة (${percentage}%). خلينا نراجع ${weakTopics[0] || 'النقاط دي'} قبل ما نكمل.`;

  return {
    ok: true,
    attempt,
    aiInsightAvailable: Boolean(aiInsight.analysis),
    buddyMessageEn,
    buddyMessageAr,
  };
}
