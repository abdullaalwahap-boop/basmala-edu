// ---------------------------------------------------------------------------
// Home dashboard snapshot.
//
// This endpoint runs on every app open, so its cost matters more than any other
// read in the app. It used to run ~35 separate statements (each one a network
// round trip to Turso) plus recalculateStudentState(), which writes a progress
// row per subject on a GET.
//
// Now: two round trips.
//   1. one statement that returns every list (selectJson) and the small scalars;
//   2. nothing else - the progress figures are read, not recomputed with writes.
// Progress is still recalculated (and stored) by the mutations that change it.
// ---------------------------------------------------------------------------

export interface DashboardProgressInput {
  subjects: Array<{ id: number; progress_percent?: number | null }>;
  taskRows: Array<{ subject_id: number; total: number; completed: number }>;
  quizRows: Array<{ subject_id: number; taken: number; avg_score: number }>;
  globalTask: { total: number; completed: number } | undefined;
  globalQuiz: { taken: number; avg_score: number } | undefined;
}

/** The overall-progress formula from recalculateStudentState, without any write. */
export function computeOverallProgress(input: DashboardProgressInput): number {
  const { subjects, taskRows, quizRows } = input;
  const taskMap = new Map(taskRows.map((r) => [Number(r.subject_id), r]));
  const quizMap = new Map(quizRows.map((r) => [Number(r.subject_id), r]));
  let overallProgress = 0;

  if (subjects.length > 0) {
    let subjectSum = 0;
    for (const subj of subjects) {
      const tStat = taskMap.get(Number(subj.id));
      const qStat = quizMap.get(Number(subj.id));
      const totalTasks = Number(tStat?.total || 0);
      const completedTasks = Number(tStat?.completed || 0);
      const taskRate = totalTasks > 0 ? (completedTasks / totalTasks) * 100 : 0;
      const quizzesTaken = Number(qStat?.taken || 0);
      const avgQuiz = Math.round(Number(qStat?.avg_score || 0));

      let mastery = 0;
      if (totalTasks > 0 && quizzesTaken > 0) mastery = Math.round(taskRate * 0.45 + avgQuiz * 0.55);
      else if (totalTasks > 0) mastery = Math.round(taskRate);
      else if (quizzesTaken > 0) mastery = avgQuiz;

      subjectSum += mastery;
    }
    overallProgress = Math.round(subjectSum / subjects.length);
  }

  const gTotalTasks = Number(input.globalTask?.total || 0);
  const gCompletedTasks = Number(input.globalTask?.completed || 0);
  const gQuizzesTaken = Number(input.globalQuiz?.taken || 0);
  const gAvgQuiz = Math.round(Number(input.globalQuiz?.avg_score || 0));

  if (overallProgress === 0 && (gCompletedTasks > 0 || gQuizzesTaken > 0)) {
    const taskRate = gTotalTasks > 0 ? (gCompletedTasks / gTotalTasks) * 100 : 0;
    if (gTotalTasks > 0 && gQuizzesTaken > 0) overallProgress = Math.round(taskRate * 0.45 + gAvgQuiz * 0.55);
    else if (gTotalTasks > 0) overallProgress = Math.round(taskRate);
    else overallProgress = gAvgQuiz;
  }

  return overallProgress;
}
