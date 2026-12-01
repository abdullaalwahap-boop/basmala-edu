import { Router } from 'express';
import type { Response } from 'express';
import { db } from './db.ts';
import { rateLimit, requireAuth } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { asyncHandler } from './http.ts';
import {
  awardPoints,
  createStudyTaskSafe,
  getDashboardSnapshot,
  todayIso,
  touchStudyStreak,
} from './engine.ts';
import { AINotConfiguredError, generateAiContent, isAiConfigured, sendAiRouteError, Type } from './aiProvider.ts';
import { sanitizeText } from './validation.ts';

export const creativeStudioRouter = Router();

// =========================================================================
// 1. LIVING STUDY GARDEN + STREAK FREEZE SHIELD (/api/creative/garden/*)
// =========================================================================
interface SpeciesCatalogDef {
  itemKey: string;
  nameEn: string;
  nameAr: string;
  unlockHintEn: string;
  unlockHintAr: string;
  check: (metrics: { totalXp: number; completedTasks: number; quizCount: number; streak: number }) => boolean;
}

const GARDEN_SPECIES: SpeciesCatalogDef[] = [
  {
    itemKey: 'cosmic_lotus',
    nameEn: 'Cosmic Lotus',
    nameAr: 'زهرة اللوتس الكونية',
    unlockHintEn: 'Starter plant — blooms with every watering',
    unlockHintAr: 'نبتة البداية — تتفتح مع كل سقية تركيز',
    check: () => true,
  },
  {
    itemKey: 'golden_focus_tree',
    nameEn: 'Golden Focus Tree',
    nameAr: 'شجرة التركيز الذهبية',
    unlockHintEn: 'Unlocks at 1 completed study task or 50 XP',
    unlockHintAr: 'تُفتح عند إتمام مهمة دراسية أو 50 XP',
    check: (m) => m.completedTasks >= 1 || m.totalXp >= 50,
  },
  {
    itemKey: 'moonlit_orchid',
    nameEn: 'Moonlit Orchid',
    nameAr: 'أوركيد ضوء القمر',
    unlockHintEn: 'Unlocks after 1 completed quiz or 120 XP',
    unlockHintAr: 'تُفتح بعد أول اختبار أو 120 XP',
    check: (m) => m.quizCount >= 1 || m.totalXp >= 120,
  },
  {
    itemKey: 'nebula_crystal',
    nameEn: 'Nebula Crystal Fern',
    nameAr: 'نبتة السديم المضيئة',
    unlockHintEn: 'Unlocks at 3-day streak or 300 XP',
    unlockHintAr: 'تُفتح عند سلسلة 3 أيام أو 300 XP',
    check: (m) => m.streak >= 3 || m.totalXp >= 300,
  },
  {
    itemKey: 'steadfast_cactus',
    nameEn: 'Steadfast Star Cactus',
    nameAr: 'صبارة النجوم الصامدة',
    unlockHintEn: 'Unlocks at 5 completed tasks or 500 XP',
    unlockHintAr: 'تُفتح عند 5 مهام مكتملة أو 500 XP',
    check: (m) => m.completedTasks >= 5 || m.totalXp >= 500,
  },
];

function syncAndBuildGarden(userId: number) {
  const metrics = db
    .prepare(`
      SELECT
        COALESCE((SELECT SUM(amount) FROM points WHERE user_id = ?), 0) as totalXp,
        (SELECT COUNT(*) FROM tasks WHERE user_id = ? AND status = 'completed') as completedTasks,
        (SELECT COUNT(*) FROM quiz_attempts WHERE user_id = ?) as quizCount,
        COALESCE((SELECT current_streak FROM streaks WHERE user_id = ?), 0) as streak,
        COALESCE((SELECT longest_streak FROM streaks WHERE user_id = ?), 0) as longestStreak,
        COALESCE((SELECT streak_shields FROM student_profiles WHERE user_id = ?), 1) as streakShields
    `)
    .get(userId, userId, userId, userId, userId, userId) as {
    totalXp: number;
    completedTasks: number;
    quizCount: number;
    streak: number;
    longestStreak: number;
    streakShields: number;
  };

  const insertPlant = db.prepare(`
    INSERT OR IGNORE INTO garden_items (user_id, item_key, species_name_en, species_name_ar, stage, watered_count)
    VALUES (?, ?, ?, ?, 1, 0)
  `);

  const tx = db.transaction(() => {
    for (const sp of GARDEN_SPECIES) {
      if (sp.check(metrics)) {
        insertPlant.run(userId, sp.itemKey, sp.nameEn, sp.nameAr);
      }
    }
  });
  tx();

  const rows = db
    .prepare('SELECT * FROM garden_items WHERE user_id = ? ORDER BY id ASC')
    .all(userId) as Array<Record<string, unknown>>;

  const unlockedMap = new Map(rows.map((r) => [String(r.item_key), r]));

  const catalog = GARDEN_SPECIES.map((sp) => {
    const owned = unlockedMap.get(sp.itemKey);
    return {
      itemKey: sp.itemKey,
      speciesNameEn: sp.nameEn,
      speciesNameAr: sp.nameAr,
      unlockHintEn: sp.unlockHintEn,
      unlockHintAr: sp.unlockHintAr,
      unlocked: Boolean(owned),
      id: owned ? Number(owned.id) : null,
      stage: owned ? Number(owned.stage || 1) : 0,
      wateredCount: owned ? Number(owned.watered_count || 0) : 0,
      lastWateredAt: owned ? (owned.last_watered_at as string | null) : null,
      unlockedAt: owned ? (owned.unlocked_at as string | null) : null,
    };
  });

  return {
    items: catalog,
    streakShields: Number(metrics.streakShields || 0),
    currentStreak: Number(metrics.streak || 0),
    longestStreak: Number(metrics.longestStreak || 0),
    totalPoints: Number(metrics.totalXp || 0),
    unlockedCount: rows.length,
    totalSpecies: GARDEN_SPECIES.length,
  };
}

creativeStudioRouter.get('/creative/garden', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json(syncAndBuildGarden(req.user!.id));
});

creativeStudioRouter.post(
  '/creative/garden/water',
  requireAuth,
  rateLimit('creative-water', 30, 60_000),
  (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const itemKey = sanitizeText(req.body?.itemKey, 60) || 'cosmic_lotus';
    syncAndBuildGarden(userId);

    const plant = db
      .prepare('SELECT * FROM garden_items WHERE user_id = ? AND item_key = ?')
      .get(userId, itemKey) as
      | { id: number; species_name_en: string; species_name_ar: string; stage: number; watered_count: number }
      | undefined;

    if (!plant) {
      res.status(404).json({
        error: 'This plant is not unlocked in your garden yet.',
        errorAr: 'هذه النبتة لم تُفتح في حديقتك بعد.',
      });
      return;
    }

    const nextWatered = Number(plant.watered_count || 0) + 1;
    const nextStage = Math.min(4, Math.max(1, 1 + Math.floor(nextWatered / 2)));

    db.prepare(
      "UPDATE garden_items SET watered_count = ?, stage = ?, last_watered_at = datetime('now') WHERE id = ? AND user_id = ?"
    ).run(nextWatered, nextStage, plant.id, userId);

    awardPoints(
      userId,
      10,
      'creative_garden',
      plant.id,
      `Nurtured garden plant: ${plant.species_name_en}`,
      `رعاية نبتة الحديقة: ${plant.species_name_ar}`
    );

    const upgraded = nextStage > Number(plant.stage || 1);
    res.json({
      ...syncAndBuildGarden(userId),
      xpAwarded: 10,
      upgraded,
      wateredPlantKey: itemKey,
      snapshot: getDashboardSnapshot(userId),
    });
  }
);

creativeStudioRouter.post('/creative/garden/shield', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const action = sanitizeText(req.body?.action, 20) || 'activate';

  const profile = db
    .prepare('SELECT COALESCE(streak_shields, 1) as streak_shields FROM student_profiles WHERE user_id = ?')
    .get(userId) as { streak_shields: number } | undefined;
  let shields = Number(profile?.streak_shields ?? 1);

  if (action === 'claim') {
    const streakRow = db
      .prepare('SELECT current_streak FROM streaks WHERE user_id = ?')
      .get(userId) as { current_streak: number } | undefined;
    const streakVal = Number(streakRow?.current_streak || 0);
    if (shields >= 3) {
      res.status(400).json({
        error: 'You already hold the maximum of 3 Streak Freeze Shields.',
        errorAr: 'لديك بالفعل الحد الأقصى (3 دروع حماية للسلسلة).',
      });
      return;
    }
    if (shields > 0 && streakVal < 2) {
      res.status(400).json({
        error: 'Reach a 2-day streak to earn a bonus Streak Freeze Shield.',
        errorAr: 'اوصل لسلسلة يومين متتاليين للحصول على درع حماية إضافي.',
      });
      return;
    }
    shields += 1;
    db.prepare('UPDATE student_profiles SET streak_shields = ? WHERE user_id = ?').run(shields, userId);
    res.json({
      ...syncAndBuildGarden(userId),
      messageEn: 'Bonus Streak Freeze Shield added!',
      messageAr: 'تمت إضافة درع حماية جديد لسلسلة مذاكرتك!',
      snapshot: getDashboardSnapshot(userId),
    });
    return;
  }

  // Activate shield -> protects today's study streak calmly with zero guilt
  if (shields <= 0) {
    res.status(400).json({
      error: 'No Streak Shields left right now. Study consistently for 2 days to earn one.',
      errorAr: 'لا توجد دروع حماية متاحة الآن — التزم يومين بالمذاكرة لفتح درع جديد.',
    });
    return;
  }

  shields -= 1;
  db.prepare('UPDATE student_profiles SET streak_shields = ? WHERE user_id = ?').run(shields, userId);

  const today = todayIso();
  const existingStreak = db
    .prepare('SELECT current_streak, longest_streak FROM streaks WHERE user_id = ?')
    .get(userId) as { current_streak: number; longest_streak: number } | undefined;

  if (!existingStreak) {
    db.prepare('INSERT INTO streaks (user_id, current_streak, longest_streak, last_study_date) VALUES (?, 1, 1, ?)').run(
      userId,
      today
    );
  } else {
    const protectedStreak = Math.max(1, Number(existingStreak.current_streak || 1));
    const longest = Math.max(Number(existingStreak.longest_streak || 1), protectedStreak);
    db.prepare('UPDATE streaks SET current_streak = ?, longest_streak = ?, last_study_date = ? WHERE user_id = ?').run(
      protectedStreak,
      longest,
      today,
      userId
    );
  }

  touchStudyStreak(userId);

  res.json({
    ...syncAndBuildGarden(userId),
    messageEn: 'Streak Freeze Shield activated! Your momentum is safely protected for today.',
    messageAr: 'تم تفعيل درع الحماية! سلسلتك محفوظة بأمان النهارده — خد وقتك وارتاح.',
    snapshot: getDashboardSnapshot(userId),
  });
});

// =========================================================================
// 2. TIME-CAPSULE LETTERS TO FUTURE ME (/api/creative/letters/*)
// =========================================================================
function serializeLetterRow(row: Record<string, unknown>, today: string) {
  const moodTrigger = String(row.mood_trigger || 'stressed');
  const unlockDate = row.unlock_date ? String(row.unlock_date) : null;
  const isOpened = Number(row.is_opened || 0) === 1;
  const dateLocked = moodTrigger === 'date' && Boolean(unlockDate) && unlockDate! > today && !isOpened;

  return {
    id: Number(row.id),
    title: String(row.title || ''),
    body: dateLocked ? '' : String(row.body || ''),
    isSealed: dateLocked,
    moodTrigger,
    unlockDate,
    isOpened,
    openedAt: row.opened_at ? String(row.opened_at) : null,
    createdAt: String(row.created_at || ''),
  };
}

creativeStudioRouter.get('/creative/letters', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const today = todayIso();
  const rows = db
    .prepare('SELECT * FROM future_letters WHERE user_id = ? ORDER BY id DESC LIMIT 60')
    .all(req.user!.id) as Array<Record<string, unknown>>;

  res.json({
    letters: rows.map((r) => serializeLetterRow(r, today)),
    today,
  });
});

creativeStudioRouter.post('/creative/letters', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const title = sanitizeText(req.body?.title, 120);
  const body = sanitizeText(req.body?.body, 3000);
  const rawTrigger = sanitizeText(req.body?.moodTrigger, 20);
  const moodTrigger = ['date', 'stressed', 'exam'].includes(rawTrigger) ? rawTrigger : 'stressed';
  const unlockDate = req.body?.unlockDate ? sanitizeText(req.body.unlockDate, 15) : null;

  if (!title || !body) {
    res.status(400).json({
      error: 'Please enter a title and heartfelt message for your future self.',
      errorAr: 'من فضلك اكتب عنواناً ورسالة صادقة لنفسك في المستقبل.',
    });
    return;
  }

  if (moodTrigger === 'date' && (!unlockDate || !/^\d{4}-\d{2}-\d{2}$/.test(unlockDate))) {
    res.status(400).json({
      error: 'Please choose a valid unlock date (YYYY-MM-DD).',
      errorAr: 'اختر تاريخ فتح صحيح للرسالة.',
    });
    return;
  }

  const info = db
    .prepare(
      `INSERT INTO future_letters (user_id, title, body, mood_trigger, unlock_date, is_opened)
       VALUES (?, ?, ?, ?, ?, 0)`
    )
    .run(userId, title, body, moodTrigger, moodTrigger === 'date' ? unlockDate : null);

  const letterId = Number(info.lastInsertRowid);
  awardPoints(
    userId,
    10,
    'future_letter_write',
    letterId,
    'Sealed a time-capsule encouragement letter',
    'كتبت رسالة دعم زمنية لنفسك في المستقبل'
  );

  const row = db.prepare('SELECT * FROM future_letters WHERE id = ?').get(letterId) as Record<string, unknown>;
  res.status(201).json({
    letter: serializeLetterRow(row, todayIso()),
    xpAwarded: 10,
    snapshot: getDashboardSnapshot(userId),
  });
});

creativeStudioRouter.post('/creative/letters/:id/open', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const id = Number(req.params.id);
  const row = db
    .prepare('SELECT * FROM future_letters WHERE id = ? AND user_id = ?')
    .get(id, userId) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Letter not found.', errorAr: 'الرسالة غير موجودة.' });
    return;
  }

  const today = todayIso();
  const moodTrigger = String(row.mood_trigger || 'stressed');
  const unlockDate = row.unlock_date ? String(row.unlock_date) : null;
  const emergencyComfort = Boolean(req.body?.emergencyComfort);

  if (moodTrigger === 'date' && unlockDate && unlockDate > today && !Number(row.is_opened) && !emergencyComfort) {
    res.status(403).json({
      error: `This time-capsule unlocks on ${unlockDate}. Click "Open Early for Support" if you need it right now.`,
      errorAr: `الرسالة مجدولة ليوم ${unlockDate}. تقدر تفتحها مبكراً لو محتاج دعم نفسي دلوقتي.`,
      lockedUntil: unlockDate,
    });
    return;
  }

  const firstOpen = Number(row.is_opened || 0) === 0;
  if (firstOpen) {
    db.prepare("UPDATE future_letters SET is_opened = 1, opened_at = datetime('now') WHERE id = ? AND user_id = ?").run(
      id,
      userId
    );
    awardPoints(
      userId,
      10,
      'future_letter_open',
      id,
      'Opened a supportive letter from your past self',
      'فتحت رسالة دعم من نفسك السابقة'
    );
  }

  const updated = db.prepare('SELECT * FROM future_letters WHERE id = ?').get(id) as Record<string, unknown>;
  res.json({
    letter: {
      ...serializeLetterRow(updated, today),
      body: String(updated.body || ''),
      isSealed: false,
    },
    xpAwarded: firstOpen ? 10 : 0,
    snapshot: getDashboardSnapshot(userId),
  });
});

creativeStudioRouter.delete('/creative/letters/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const info = db.prepare('DELETE FROM future_letters WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Letter not found.', errorAr: 'الرسالة غير موجودة.' });
    return;
  }
  res.json({ ok: true });
});

// =========================================================================
// 3. MOUNTAIN-TO-MICROSTEPS DESTRESS BREAKER (/api/creative/destress/*)
// =========================================================================
interface MicroStepOutput {
  title: string;
  durationMinutes: number;
  calmNote: string;
}

creativeStudioRouter.post(
  '/creative/destress/micro-steps',
  requireAuth,
  rateLimit('creative-destress', 20, 60_000),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const worryText = sanitizeText(req.body?.worryText, 400);
    const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
    const language = req.body?.language === 'ar' ? 'ar' : 'en';
    const addToPlan = Boolean(req.body?.addToPlan);

    if (!worryText) {
      res.status(400).json({
        error: 'Write what feels overwhelming or heavy right now.',
        errorAr: 'اكتب الحاجة اللي حاسس إنها تقيلة أو عاملة لك ضغط دلوقتي.',
      });
      return;
    }

    let steps: MicroStepOutput[] = [];
    const usedAi = true;

    try {
      if (!isAiConfigured()) {
        throw new AINotConfiguredError();
      }

      const prompt =
        language === 'ar'
          ? `الطالب حاسس بضغط أو خوف من: "${worryText}". اقترح بالظبط 3 خطوات صغيرة جداً ولطيفة (كل خطوة 10 أو 15 دقيقة فقط) لكسر حاجز البدء وتخفيف القلق، باللهجة المصرية الهادية المشجعة.`
          : `A student feels overwhelmed about: "${worryText}". Suggest exactly 3 gentle, non-intimidating 10-15 minute micro-steps to break paralysis and build calm momentum.`;

      const aiOut = await generateAiContent({
        contents: prompt,
        systemInstruction:
          language === 'ar'
            ? 'أنت مرشد نفسي وأكاديمي داعم. اقترح 3 خطوات لطيفة جداً بصيغة JSON فقط.'
            : 'You are a supportive academic coach. Return JSON only with 3 gentle micro-steps.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            steps: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  durationMinutes: { type: Type.INTEGER },
                  calmNote: { type: Type.STRING },
                },
                required: ['title', 'durationMinutes', 'calmNote'],
              },
            },
          },
          required: ['steps'],
        },
        timeoutMs: 20000,
      });

      const parsed = JSON.parse(aiOut.text || '{}') as { steps?: Array<{ title?: string; durationMinutes?: number; calmNote?: string }> };
      if (!parsed || !Array.isArray(parsed.steps) || parsed.steps.length < 2) {
        throw new Error('AI returned incomplete micro-steps.');
      }

      steps = parsed.steps
        .slice(0, 3)
        .map((s) => ({
          title: sanitizeText(s.title, 140),
          durationMinutes: Math.min(20, Math.max(5, Number(s.durationMinutes) || 10)),
          calmNote: sanitizeText(s.calmNote, 200) || '',
        }))
        .filter((s) => s.title.length > 0);

      if (steps.length < 2) {
        throw new Error('AI returned empty micro-step titles.');
      }
    } catch (err) {
      sendAiRouteError(res, err);
      return;
    }

    const addedTasks: Array<Record<string, unknown>> = [];
    if (addToPlan) {
      let validSubjectId: number | null = null;
      if (subjectId) {
        const ownSubj = db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId);
        if (ownSubj) validSubjectId = subjectId;
      }
      const today = todayIso();
      for (const step of steps) {
        const created = createStudyTaskSafe(userId, {
          title: step.title,
          description: step.calmNote,
          subjectId: validSubjectId,
          scheduledDate: today,
          durationMinutes: step.durationMinutes,
          taskType: 'study',
          category: 'study',
          priority: 'medium',
          source: 'ai',
        });
        if (created.ok && created.task) {
          addedTasks.push(created.task);
        }
      }
    }

    res.json({
      steps,
      usedAi,
      addedTasks,
      snapshot: addToPlan ? getDashboardSnapshot(userId) : undefined,
    });
  })
);

creativeStudioRouter.post('/creative/destress/schedule', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const rawSteps = Array.isArray(req.body?.steps) ? req.body.steps : [];
  const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;

  let validSubjectId: number | null = null;
  if (subjectId) {
    const ownSubj = db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId);
    if (ownSubj) validSubjectId = subjectId;
  }

  const today = todayIso();
  const addedTasks: Array<Record<string, unknown>> = [];
  for (const raw of rawSteps.slice(0, 3)) {
    const title = sanitizeText(raw?.title, 140);
    if (!title) continue;
    const durationMinutes = Math.min(25, Math.max(5, Number(raw?.durationMinutes) || 10));
    const description = sanitizeText(raw?.calmNote, 220);
    const created = createStudyTaskSafe(userId, {
      title,
      description,
      subjectId: validSubjectId,
      scheduledDate: today,
      durationMinutes,
      taskType: 'study',
      category: 'study',
      priority: 'medium',
      source: 'ai',
    });
    if (created.ok && created.task) {
      addedTasks.push(created.task);
    }
  }

  res.status(201).json({
    addedCount: addedTasks.length,
    addedTasks,
    snapshot: getDashboardSnapshot(userId),
  });
});

// =========================================================================
// 4. INTERACTIVE MIND-MAP & CONCEPT CANVAS (/api/creative/mind-maps/*)
// =========================================================================
interface MindMapBranchDef {
  id: string;
  title: string;
  color: string;
  children: string[];
}

interface MindMapTree {
  center: string;
  sourceBasis?: string;
  branches: MindMapBranchDef[];
}

const BRANCH_PALETTE = ['#8B5CF6', '#06B6D4', '#EC4899', '#10B981', '#F59E0B', '#38BDF8'];

creativeStudioRouter.get('/creative/mind-maps', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(`
      SELECT mm.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             mat.title as material_title
      FROM mind_maps mm
      LEFT JOIN subjects s ON s.id = mm.subject_id
      LEFT JOIN materials mat ON mat.id = mm.material_id
      WHERE mm.user_id = ?
      ORDER BY mm.updated_at DESC, mm.id DESC
      LIMIT 40
    `)
    .all(req.user!.id) as Array<Record<string, unknown>>;

  res.json({
    mindMaps: rows.map((r) => {
      let nodes: MindMapTree = { center: String(r.title || ''), branches: [] };
      try {
        nodes = JSON.parse(String(r.nodes_json || '{}')) as MindMapTree;
      } catch {
        // ignore
      }
      return {
        id: Number(r.id),
        subjectId: r.subject_id ? Number(r.subject_id) : null,
        subjectName: r.subject_name ? String(r.subject_name) : null,
        subjectNameAr: r.subject_name_ar ? String(r.subject_name_ar) : null,
        subjectColor: r.subject_color ? String(r.subject_color) : '#8B5CF6',
        materialId: r.material_id ? Number(r.material_id) : null,
        materialTitle: r.material_title ? String(r.material_title) : null,
        title: String(r.title || ''),
        nodes,
        createdAt: String(r.created_at || ''),
        updatedAt: String(r.updated_at || ''),
      };
    }),
  });
});

creativeStudioRouter.post(
  '/creative/mind-maps/generate',
  requireAuth,
  rateLimit('creative-mindmap', 20, 60_000),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    let topicTitle = sanitizeText(req.body?.topicTitle, 140);
    const sourceNotes = sanitizeText(req.body?.sourceNotes, 3500);
    const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
    const materialId = req.body?.materialId ? Number(req.body.materialId) : null;
    const language = req.body?.language === 'ar' ? 'ar' : 'en';

    let validSubjectId: number | null = null;
    if (subjectId) {
      const own = db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId);
      if (own) validSubjectId = subjectId;
    }

    let validMaterialId: number | null = null;
    let sourceText = sourceNotes || '';
    let originHint = sourceNotes
      ? language === 'ar'
        ? 'مستخرج مباشرة من النص والملاحظات التي ألصقتها'
        : 'Extracted directly from your pasted lesson notes'
      : '';

    if (materialId) {
      const mat = db
        .prepare('SELECT id, title, summary, raw_text, subject_id FROM materials WHERE id = ? AND user_id = ?')
        .get(materialId, userId) as
        | { id: number; title: string; summary: string; raw_text: string; subject_id: number | null }
        | undefined;
      if (mat) {
        validMaterialId = mat.id;
        if (!validSubjectId && mat.subject_id) validSubjectId = mat.subject_id;
        if (!topicTitle) topicTitle = mat.title;
        const chunks = db
          .prepare('SELECT content FROM material_chunks WHERE material_id = ? ORDER BY chunk_index ASC LIMIT 4')
          .all(mat.id) as Array<{ content: string }>;
        const matBody = [mat.summary, ...chunks.map((c) => c.content), mat.raw_text.slice(0, 1200)]
          .filter(Boolean)
          .join('\n')
          .slice(0, 2600);
        sourceText = [matBody, sourceText].filter(Boolean).join('\n').slice(0, 3200);
        originHint =
          language === 'ar'
            ? `مستخرج مباشرة من ملفك: "${mat.title}"`
            : `Extracted directly from your uploaded file: "${mat.title}"`;
      }
    }

    if (!topicTitle) {
      res.status(400).json({
        error: 'Please enter a topic title or pick a material to map.',
        errorAr: 'من فضلك اكتب عنوان المفهوم أو اختر ملفاً لتحويله لخريطة ذهنية.',
      });
      return;
    }

    let tree: MindMapTree;
    const usedAi = true;

    try {
      if (!isAiConfigured()) {
        throw new AINotConfiguredError();
      }

      const prompt =
        language === 'ar'
          ? `أنشئ خريطة ذهنية بصرية منظمة لموضوع "${topicTitle}". ${sourceText ? `المحتوى المرجعي:\n${sourceText.slice(0, 1600)}\nاستخدم أسماء العناوين/المراحل الرئيسية الموجودة في المحتوى المرجعي كعناوين للفروع.` : ''} المطلوب: 4 إلى 5 فروع رئيسية واضحة، وكل فرع يحتوي على 2 إلى 3 نقاط فرعية مركزة.`
          : `Create a structured visual Mind Map for "${topicTitle}". ${sourceText ? `Reference notes:\n${sourceText.slice(0, 1600)}\nUse the exact main concept/stage names from the reference notes as branch titles.` : ''} Return 4 to 5 concise main branches, each with 2 to 3 crisp sub-nodes.`;

      const aiOut = await generateAiContent({
        contents: prompt,
        systemInstruction:
          language === 'ar'
            ? 'أنت مصمم خرائط ذهنية تعليمية. أرجع JSON فقط يحتوي center و branches.'
            : 'You are an educational concept-map architect. Return JSON only with center and branches.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            center: { type: Type.STRING },
            branches: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  children: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['title', 'children'],
              },
            },
          },
          required: ['center', 'branches'],
        },
        timeoutMs: 20000,
      });

      const parsed = JSON.parse(aiOut.text || '{}') as {
        center?: string;
        branches?: Array<{ title?: string; children?: string[] }>;
      };
      if (!parsed || !Array.isArray(parsed.branches) || parsed.branches.length < 2) {
        throw new Error('AI returned an incomplete mind map.');
      }

      tree = {
        center: sanitizeText(parsed.center, 120) || topicTitle,
        sourceBasis: originHint
          ? `${originHint} (AI Generated)`
          : language === 'ar'
            ? 'مولّد بالذكاء الاصطناعي بناءً على عنوان المفهوم'
            : 'Generated with AI assistant from topic title',
        branches: parsed.branches.slice(0, 6).map((b, idx: number) => ({
          id: `b_${idx + 1}`,
          title: sanitizeText(b.title, 70) || `${topicTitle} ${idx + 1}`,
          color: BRANCH_PALETTE[idx % BRANCH_PALETTE.length],
          children: (Array.isArray(b.children) ? b.children : [])
            .map((c: string) => sanitizeText(c, 90))
            .filter(Boolean)
            .slice(0, 4),
        })),
      };
    } catch (err) {
      sendAiRouteError(res, err);
      return;
    }

    const info = db
      .prepare(
        `INSERT INTO mind_maps (user_id, subject_id, material_id, title, nodes_json)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(userId, validSubjectId, validMaterialId, topicTitle, JSON.stringify(tree));

    const mapId = Number(info.lastInsertRowid);
    awardPoints(
      userId,
      20,
      'creative_mindmap',
      mapId,
      `Created visual Mind Map: ${topicTitle}`,
      `أنشأت خريطة ذهنية تفاعلية: ${topicTitle}`
    );

    const row = db
      .prepare(`
        SELECT mm.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
               mat.title as material_title
        FROM mind_maps mm
        LEFT JOIN subjects s ON s.id = mm.subject_id
        LEFT JOIN materials mat ON mat.id = mm.material_id
        WHERE mm.id = ?
      `)
      .get(mapId) as Record<string, unknown>;

    res.status(201).json({
      mindMap: {
        id: Number(row.id),
        subjectId: row.subject_id ? Number(row.subject_id) : null,
        subjectName: row.subject_name ? String(row.subject_name) : null,
        subjectNameAr: row.subject_name_ar ? String(row.subject_name_ar) : null,
        subjectColor: row.subject_color ? String(row.subject_color) : '#8B5CF6',
        materialId: row.material_id ? Number(row.material_id) : null,
        materialTitle: row.material_title ? String(row.material_title) : null,
        title: String(row.title || ''),
        nodes: tree,
        createdAt: String(row.created_at || ''),
        updatedAt: String(row.updated_at || ''),
      },
      usedAi,
      xpAwarded: 20,
      snapshot: getDashboardSnapshot(userId),
    });
  })
);

creativeStudioRouter.patch('/creative/mind-maps/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, title, nodes_json FROM mind_maps WHERE id = ? AND user_id = ?').get(id, userId) as
    | { id: number; title: string; nodes_json: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Mind map not found.', errorAr: 'الخريطة الذهنية غير موجودة.' });
    return;
  }

  const nextTitle = sanitizeText(req.body?.title, 140) || existing.title;
  let nextNodesJson = existing.nodes_json;
  if (req.body?.nodes && typeof req.body.nodes === 'object') {
    nextNodesJson = JSON.stringify(req.body.nodes);
  }

  db.prepare(
    "UPDATE mind_maps SET title = ?, nodes_json = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?"
  ).run(nextTitle, nextNodesJson, id, userId);

  res.json({
    ok: true,
    title: nextTitle,
    nodes: JSON.parse(nextNodesJson),
  });
});

creativeStudioRouter.delete('/creative/mind-maps/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const info = db.prepare('DELETE FROM mind_maps WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Mind map not found.', errorAr: 'الخريطة الذهنية غير موجودة.' });
    return;
  }
  res.json({ ok: true });
});

// =========================================================================
// 5. AI ORAL EXAMINER ARENA (/api/creative/oral-exam/*)
// =========================================================================
creativeStudioRouter.get('/creative/oral-exam', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const rows = db
    .prepare(
      `SELECT oes.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color
       FROM oral_exam_sessions oes
       LEFT JOIN subjects s ON s.id = oes.subject_id
       WHERE oes.user_id = ?
       ORDER BY oes.id DESC LIMIT 20`
    )
    .all(userId) as Array<Record<string, unknown>>;

  res.json({
    sessions: rows.map((r) => ({
      id: Number(r.id),
      subjectId: r.subject_id ? Number(r.subject_id) : null,
      subjectName: r.subject_name ? String(r.subject_name) : null,
      subjectNameAr: r.subject_name_ar ? String(r.subject_name_ar) : null,
      topic: String(r.topic || ''),
      difficulty: String(r.difficulty || 'standard'),
      question: String(r.question || ''),
      transcript: String(r.transcript || ''),
      score: Number(r.score || 0),
      coveredPoints: JSON.parse(String(r.covered_points_json || '[]')),
      missingPoints: JSON.parse(String(r.missing_points_json || '[]')),
      feedback: String(r.feedback || ''),
      followUpQuestion: String(r.follow_up_question || ''),
      createdAt: String(r.created_at || ''),
    })),
  });
});

creativeStudioRouter.post(
  '/creative/oral-exam/ask',
  requireAuth,
  rateLimit('creative-oral-ask', 25, 60_000),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const lang = req.body?.lang === 'en' ? 'en' : 'ar';
    const topic = sanitizeText(req.body?.topic, 160);
    const difficulty = ['easy', 'standard', 'boss'].includes(String(req.body?.difficulty))
      ? String(req.body.difficulty)
      : 'standard';
    const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;

    if (!topic || topic.length < 2) {
      res.status(400).json({
        error: 'Please enter a topic or concept for the oral exam.',
        errorAr: 'من فضلك اكتب اسم الدرس أو المفهوم للامتحان الشفهي.',
      });
      return;
    }

    const materialContextRows = db
      .prepare(
        `SELECT title, summary FROM materials
         WHERE user_id = ? AND COALESCE(is_deleted, 0) = 0
         ${subjectId ? 'AND subject_id = ?' : ''}
         ORDER BY id DESC LIMIT 2`
      )
      .all(...(subjectId ? [userId, subjectId] : [userId])) as Array<{ title: string; summary: string | null }>;

    const contextSnippet = materialContextRows
      .map((m) => `${m.title}: ${String(m.summary || '').slice(0, 260)}`)
      .join(' | ');

    const trackMeta = db
      .prepare(
        `SELECT sp.specialty, sp.thanawiya_stream, es.code as system_code, es.name_ar as sys_ar, es.name_en as sys_en,
                g.name_ar as grade_ar, g.name_en as grade_en
         FROM student_profiles sp
         LEFT JOIN educational_systems es ON es.id = sp.educational_system_id
         LEFT JOIN grades g ON g.id = sp.grade_id
         WHERE sp.user_id = ?`
      )
      .get(userId) as
      | { specialty?: string; thanawiya_stream?: string; system_code?: string; sys_ar?: string; sys_en?: string; grade_ar?: string; grade_en?: string }
      | undefined;
    const trackHint = [
      lang === 'ar' ? trackMeta?.sys_ar : trackMeta?.sys_en,
      lang === 'ar' ? trackMeta?.grade_ar : trackMeta?.grade_en,
      trackMeta?.system_code === 'applied_tech' && trackMeta?.specialty ? `(${trackMeta.specialty})` : '',
      trackMeta?.system_code === 'thanawiya' && trackMeta?.thanawiya_stream ? `(${trackMeta.thanawiya_stream})` : '',
    ]
      .filter(Boolean)
      .join(' · ');

    try {
      if (!isAiConfigured()) {
        throw new AINotConfiguredError();
      }

      const prompt =
        lang === 'ar'
          ? `أنت ممتحن شفهي ذكي ومحفّز لطلاب "${difficulty}". ${trackHint ? `مسار الطالب: ${trackHint}.` : ''} الموضوع: "${topic}".
${contextSnippet ? `سياق من مواد الطالب: ${contextSnippet}` : ''}
اطرح سؤالاً شفهياً واحداً واضحاً ومباشراً باللغة العربية يختبر الفهم الحقيقي وليس الحفظ، وأعطِ تلميحاً قصيراً لما يجب تغطيته.`
          : `You are an encouraging oral exam panelist at difficulty "${difficulty}". ${trackHint ? `Student Track: ${trackHint}.` : ''} Topic: "${topic}".
${contextSnippet ? `Student material context: ${contextSnippet}` : ''}
Ask ONE crisp, thought-provoking oral exam question testing real conceptual mastery (not rote memorization), plus a short expected hint.`;

      const aiRes = await generateAiContent({
        contents: prompt,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            question: { type: Type.STRING },
            expectedHint: { type: Type.STRING },
          },
          required: ['question', 'expectedHint'],
        },
        timeoutMs: 18000,
      });
      const parsed = JSON.parse(aiRes.text || '{}') as { question?: string; expectedHint?: string };
      const question = sanitizeText(parsed.question, 500);
      const expectedHint = sanitizeText(parsed.expectedHint, 300);
      if (!question || question.length <= 8) {
        throw new Error('AI returned an incomplete oral exam question.');
      }

      res.json({ question, expectedHint, topic, difficulty, usedAi: true });
    } catch (err) {
      sendAiRouteError(res, err);
    }
  })
);

creativeStudioRouter.post(
  '/creative/oral-exam/evaluate',
  requireAuth,
  rateLimit('creative-oral-eval', 20, 60_000),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const lang = req.body?.lang === 'en' ? 'en' : 'ar';
    const topic = sanitizeText(req.body?.topic, 160);
    const question = sanitizeText(req.body?.question, 400);
    const transcript = sanitizeText(req.body?.transcript, 2400);
    const difficulty = ['easy', 'standard', 'boss'].includes(String(req.body?.difficulty))
      ? String(req.body.difficulty)
      : 'standard';
    const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
    const validSubjectId =
      subjectId && db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId)
        ? subjectId
        : null;

    if (!topic || !transcript || transcript.length < 6) {
      res.status(400).json({
        error: 'Please speak or type your answer (at least a short sentence) to evaluate.',
        errorAr: 'من فضلك سجّل إجابتك بالصوت أو اكتب جملة قصيرة للتقييم.',
      });
      return;
    }

    let score = 0;
    let coveredPoints: string[] = [];
    let missingPoints: string[] = [];
    let feedback = '';
    let followUpQuestion = '';
    const usedAi = true;

    try {
      if (!isAiConfigured()) {
        throw new AINotConfiguredError();
      }

      const aiPrompt =
        lang === 'ar'
          ? `أنت ممتحن شفهي تقيّم إجابة طالب (مستوى: ${difficulty}) عن "${topic}".
السؤال المطروح: "${question}"
إجابة الطالب الشفهية: "${transcript}"
أرجع JSON دقيقاً: score (من 0 إلى 100)، coveredPoints (مصفوفة نقاط صحيحة غطاها)، missingPoints (مصفوفة 1-3 نقاط مهمة نسيها)، feedback (تعليق شفهي محفز ومحدد في جملتين)، followUpQuestion (سؤال متابعة واحد).`
          : `You are an oral exam panelist grading a student response (difficulty: ${difficulty}) on "${topic}".
Question: "${question}"
Spoken Answer: "${transcript}"
Return strict JSON: score (0-100), coveredPoints (array of strengths), missingPoints (1-3 omitted concepts), feedback (encouraging 2-sentence spoken critique), followUpQuestion (1 crisp follow-up question).`;

      const aiRes = await generateAiContent({
        contents: aiPrompt,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            score: { type: Type.INTEGER },
            coveredPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
            missingPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
            feedback: { type: Type.STRING },
            followUpQuestion: { type: Type.STRING },
          },
          required: ['score', 'coveredPoints', 'missingPoints', 'feedback', 'followUpQuestion'],
        },
        timeoutMs: 18000,
      });
      const parsed = JSON.parse(aiRes.text || '{}') as {
        score?: number;
        coveredPoints?: string[];
        missingPoints?: string[];
        feedback?: string;
        followUpQuestion?: string;
      };
      if (typeof parsed.score !== 'number' || !parsed.feedback || !parsed.feedback.trim()) {
        throw new Error('AI returned an invalid oral exam evaluation.');
      }

      score = Math.max(0, Math.min(100, Math.round(parsed.score)));
      coveredPoints = Array.isArray(parsed.coveredPoints) ? parsed.coveredPoints.slice(0, 4).map((p) => sanitizeText(p, 240)).filter(Boolean) : [];
      missingPoints = Array.isArray(parsed.missingPoints) ? parsed.missingPoints.slice(0, 4).map((p) => sanitizeText(p, 240)).filter(Boolean) : [];
      feedback = sanitizeText(parsed.feedback, 800);
      followUpQuestion = sanitizeText(parsed.followUpQuestion, 300);
    } catch (err) {
      sendAiRouteError(res, err);
      return;
    }

    const insertInfo = db
      .prepare(
        `INSERT INTO oral_exam_sessions
          (user_id, subject_id, topic, difficulty, question, transcript, score, covered_points_json, missing_points_json, feedback, follow_up_question)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        validSubjectId,
        topic,
        difficulty,
        question || topic,
        transcript,
        score,
        JSON.stringify(coveredPoints),
        JSON.stringify(missingPoints),
        feedback,
        followUpQuestion
      );

    const xpEarned = score >= 85 ? 30 : 20;
    awardPoints(
      userId,
      xpEarned,
      'oral_exam',
      Number(insertInfo.lastInsertRowid),
      `Completed AI Oral Exam on ${topic} (${score}%)`,
      `أتممت امتحاناً شفهياً بالذكاء الاصطناعي في ${topic} (${score}%)`
    );
    touchStudyStreak(userId);

    res.status(201).json({
      session: {
        id: Number(insertInfo.lastInsertRowid),
        subjectId: validSubjectId,
        topic,
        difficulty,
        question: question || topic,
        transcript,
        score,
        coveredPoints,
        missingPoints,
        feedback,
        followUpQuestion,
      },
      xpAwarded: xpEarned,
      usedAi,
      snapshot: getDashboardSnapshot(userId),
    });
  })
);

// =========================================================================
// 6. AUDIO STORY & PODCAST STUDIO (/api/creative/audio-studio/*)
// =========================================================================
creativeStudioRouter.get('/creative/audio-studio', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const rows = db
    .prepare(
      `SELECT cp.*, s.name as subject_name, s.name_ar as subject_name_ar
       FROM creative_podcasts cp
       LEFT JOIN subjects s ON s.id = cp.subject_id
       WHERE cp.user_id = ?
       ORDER BY cp.id DESC LIMIT 20`
    )
    .all(userId) as Array<Record<string, unknown>>;

  res.json({
    episodes: rows.map((r) => ({
      id: Number(r.id),
      subjectId: r.subject_id ? Number(r.subject_id) : null,
      subjectName: r.subject_name ? String(r.subject_name) : null,
      subjectNameAr: r.subject_name_ar ? String(r.subject_name_ar) : null,
      topic: String(r.topic || ''),
      style: String(r.style || 'podcast'),
      lang: String(r.lang || 'ar'),
      title: String(r.title || ''),
      lines: JSON.parse(String(r.lines_json || '[]')),
      createdAt: String(r.created_at || ''),
    })),
  });
});

creativeStudioRouter.post(
  '/creative/audio-studio/generate',
  requireAuth,
  rateLimit('creative-audio-gen', 18, 60_000),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const lang = req.body?.lang === 'en' ? 'en' : 'ar';
    const topic = sanitizeText(req.body?.topic, 180);
    const style = ['podcast', 'story', 'rhythm'].includes(String(req.body?.style))
      ? String(req.body.style)
      : 'podcast';
    const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
    const validSubjectId =
      subjectId && db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId)
        ? subjectId
        : null;

    if (!topic || topic.length < 2) {
      res.status(400).json({
        error: 'Please enter a lesson or topic to turn into an audio episode.',
        errorAr: 'من فضلك أدخل عنوان الدرس أو الموضوع لتحويله إلى حلقة صوتية.',
      });
      return;
    }

    const materialContextRows = db
      .prepare(
        `SELECT title, summary FROM materials
         WHERE user_id = ? AND COALESCE(is_deleted, 0) = 0
         ${validSubjectId ? 'AND subject_id = ?' : ''}
         ORDER BY id DESC LIMIT 2`
      )
      .all(...(validSubjectId ? [userId, validSubjectId] : [userId])) as Array<{ title: string; summary: string | null }>;
    const matContext = materialContextRows
      .map((m) => `${m.title}: ${String(m.summary || '').slice(0, 260)}`)
      .join(' | ');

    let title = '';
    let lines: Array<{ speaker: string; text: string }> = [];
    const usedAi = true;

    try {
      if (!isAiConfigured()) {
        throw new AINotConfiguredError();
      }

      const stylePrompt =
        style === 'podcast'
          ? lang === 'ar'
            ? `حوار بودكاست شيق من ٤-٦ جمل قصيرة بين "سارة" و"آدم" يشرح "${topic}" بأسلوب بسيط وذكي.`
            : `A lively 4-6 line 2-host student podcast dialogue between "Sara" and "Adam" making "${topic}" crystal clear.`
          : style === 'story'
          ? lang === 'ar'
            ? `قصة تشبيهية قصيرة ومبتكرة من ٤ جمل تحول "${topic}" إلى مشهد خيالي لا يُنسى.`
            : `A vivid 4-line story metaphor turning "${topic}" into an unforgettable mental movie.`
          : lang === 'ar'
          ? `أبيات أو جمل إيقاعية قصيرة وسريعة الحفظ من ٤ أسطر لتثبيت أهم مفاتيح "${topic}" قبل الامتحان.`
          : `A catchy 4-line rhythmic study mnemonic chant locking in the key rules of "${topic}".`;

      const trackMeta = db
        .prepare(
          `SELECT sp.specialty, sp.thanawiya_stream, es.code as system_code, es.name_ar as sys_ar, es.name_en as sys_en,
                  g.name_ar as grade_ar, g.name_en as grade_en
           FROM student_profiles sp
           LEFT JOIN educational_systems es ON es.id = sp.educational_system_id
           LEFT JOIN grades g ON g.id = sp.grade_id
           WHERE sp.user_id = ?`
        )
        .get(userId) as
        | { specialty?: string; thanawiya_stream?: string; system_code?: string; sys_ar?: string; sys_en?: string; grade_ar?: string; grade_en?: string }
        | undefined;
      const trackHint = [
        lang === 'ar' ? trackMeta?.sys_ar : trackMeta?.sys_en,
        lang === 'ar' ? trackMeta?.grade_ar : trackMeta?.grade_en,
        trackMeta?.system_code === 'applied_tech' && trackMeta?.specialty ? `Specialty: ${trackMeta.specialty}` : '',
        trackMeta?.system_code === 'thanawiya' && trackMeta?.thanawiya_stream ? `Stream: ${trackMeta.thanawiya_stream}` : '',
      ]
        .filter(Boolean)
        .join(' · ');

      const prompt = `${stylePrompt}
${trackHint ? `Student track & level: ${trackHint}` : ''}
${matContext ? `Reference study material: ${matContext}` : ''}
Return strict JSON with: title (short catchy title), lines (array of {speaker, text} with 4 to 6 short vivid lines).`;

      const aiRes = await generateAiContent({
        contents: prompt,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            lines: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  speaker: { type: Type.STRING },
                  text: { type: Type.STRING },
                },
                required: ['speaker', 'text'],
              },
            },
          },
          required: ['title', 'lines'],
        },
        timeoutMs: 18000,
      });
      const parsed = JSON.parse(aiRes.text || '{}') as {
        title?: string;
        lines?: Array<{ speaker: string; text: string }>;
      };
      if (!parsed.title || !Array.isArray(parsed.lines) || parsed.lines.length < 2) {
        throw new Error('AI returned an incomplete audio script.');
      }

      title = sanitizeText(parsed.title, 180) || topic;
      lines = parsed.lines
        .slice(0, 6)
        .map((l) => ({
          speaker: sanitizeText(l.speaker, 40) || 'SmartEdu',
          text: sanitizeText(l.text, 350),
        }))
        .filter((l) => l.text.length > 0);
      if (lines.length < 2) {
        throw new Error('AI returned empty dialogue lines.');
      }
    } catch (err) {
      sendAiRouteError(res, err);
      return;
    }

    const insertInfo = db
      .prepare(
        `INSERT INTO creative_podcasts (user_id, subject_id, topic, style, lang, title, lines_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, validSubjectId, topic, style, lang, title, JSON.stringify(lines));

    const epId = Number(insertInfo.lastInsertRowid);
    awardPoints(
      userId,
      20,
      'creative_audio_studio',
      epId,
      `Created Creative Audio Episode: ${title}`,
      `أنشأت حلقة صوتية إبداعية: ${title}`
    );
    touchStudyStreak(userId);

    res.status(201).json({
      episode: {
        id: epId,
        subjectId: validSubjectId,
        topic,
        style,
        lang,
        title,
        lines,
        createdAt: new Date().toISOString(),
      },
      xpAwarded: 20,
      usedAi,
      snapshot: getDashboardSnapshot(userId),
    });
  })
);

creativeStudioRouter.delete('/creative/audio-studio/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const info = db.prepare('DELETE FROM creative_podcasts WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Episode not found.', errorAr: 'الحلقة غير موجودة.' });
    return;
  }
  res.json({ ok: true });
});

// =========================================================================
// 7. SNAP & SOLVE — CAMERA / PHOTO NOTEBOOK & PROBLEM SCANNER (/api/creative/snap-solve/*)
// =========================================================================
creativeStudioRouter.get('/creative/snap-solve', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const rows = db
    .prepare(
      `SELECT ssh.*, s.name as subject_name, s.name_ar as subject_name_ar
       FROM snap_solve_history ssh
       LEFT JOIN subjects s ON s.id = ssh.subject_id
       WHERE ssh.user_id = ?
       ORDER BY ssh.id DESC LIMIT 15`
    )
    .all(userId) as Array<Record<string, unknown>>;

  res.json({
    scans: rows.map((r) => ({
      id: Number(r.id),
      subjectId: r.subject_id ? Number(r.subject_id) : null,
      subjectName: r.subject_name ? String(r.subject_name) : null,
      subjectNameAr: r.subject_name_ar ? String(r.subject_name_ar) : null,
      mode: String(r.mode || 'solve'),
      title: String(r.title || ''),
      extractedText: String(r.extracted_text || ''),
      explanation: String(r.explanation || ''),
      steps: JSON.parse(String(r.steps_json || '[]')),
      flashcards: JSON.parse(String(r.flashcards_json || '[]')),
      keyTakeaway: String(r.key_takeaway || ''),
      savedToLibrary: Boolean(r.saved_to_library),
      createdAt: String(r.created_at || ''),
    })),
  });
});

creativeStudioRouter.post(
  '/creative/snap-solve',
  requireAuth,
  rateLimit('creative-snap-solve', 15, 60_000),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const lang = req.body?.lang === 'en' ? 'en' : 'ar';
    const mode = ['solve', 'summarize', 'diagram'].includes(String(req.body?.mode))
      ? String(req.body.mode)
      : 'solve';
    const promptText = sanitizeText(req.body?.promptText, 400);
    const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
    const validSubjectId =
      subjectId && db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId)
        ? subjectId
        : null;

    const rawDataUrl = typeof req.body?.imageDataUrl === 'string' ? req.body.imageDataUrl.trim() : '';
    let mimeType = '';
    let base64Data = '';

    if (rawDataUrl) {
      const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(rawDataUrl);
      if (!match) {
        res.status(400).json({
          error: 'Unsupported image format. Please upload PNG, JPEG, or WEBP.',
          errorAr: 'صيغة الصورة غير مدعومة. يرجى رفع صورة PNG أو JPEG أو WEBP.',
        });
        return;
      }
      mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
      base64Data = match[2];
      if (base64Data.length > 8 * 1024 * 1024) {
        res.status(400).json({
          error: 'Image is too large. Keep it under 6 MB.',
          errorAr: 'حجم الصورة كبير جداً. يرجى اختيار صورة أقل من 6 ميجابايت.',
        });
        return;
      }
    } else if (!promptText || promptText.length < 4) {
      res.status(400).json({
        error: 'Upload a photo of your notebook/problem or type the question first.',
        errorAr: 'ارفع صورة المسألة أو الصفحة المكتوبة أو اكتب السؤال أولاً.',
      });
      return;
    }

    const modeHint =
      mode === 'solve'
        ? lang === 'ar'
          ? 'حلّ المسألة أو السؤال الموجود خطوة بخطوة بوضوح.'
          : 'Solve the problem or question step-by-step clearly.'
        : mode === 'diagram'
        ? lang === 'ar'
          ? 'اشرح الرسم التوضيحي أو الجدول وحدد أجزاءه وعلاقاتها.'
          : 'Explain the diagram, chart, or table and identify all key parts.'
        : lang === 'ar'
        ? 'حوّل الصفحة المكتوبة أو المصورة إلى ملخص منظم وملاحظات مرتبة.'
        : 'Transcribe and organize the page into clean structured study notes.';

    let title = '';
    let extractedText = '';
    let explanation = '';
    let steps: string[] = [];
    let flashcards: Array<{ front: string; back: string }> = [];
    let keyTakeaway = '';
    const usedAi = true;

    try {
      if (!isAiConfigured()) {
        throw new AINotConfiguredError();
      }

      const visionPrompt = `${
        lang === 'ar'
          ? `أنت معلم خبير تحل وتشرح صور الكراسات والأسئلة والرسومات الدراسية باللغة العربية الواضحة. المهمة: ${modeHint}`
          : `You are an expert tutor analyzing student notebook pages, math/science problems, and diagrams. Task: ${modeHint}`
      }
${promptText ? `Student note/question: "${promptText}"` : ''}
Return strict JSON:
- title (short clear title)
- extractedText (transcription or concise summary of what is visible in the image/text)
- explanation (clear 2-4 sentence explanation)
- steps (array of 3-5 clear numbered solution/explanation steps)
- flashcards (array of 2-3 {front, back} cards ready to memorize)
- keyTakeaway (1 golden exam tip)`;

      const aiContents = base64Data
        ? {
            parts: [
              { text: visionPrompt },
              { inlineData: { mimeType, data: base64Data } },
            ],
          }
        : visionPrompt;

      const aiRes = await generateAiContent({
        contents: aiContents,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            extractedText: { type: Type.STRING },
            explanation: { type: Type.STRING },
            steps: { type: Type.ARRAY, items: { type: Type.STRING } },
            flashcards: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  front: { type: Type.STRING },
                  back: { type: Type.STRING },
                },
                required: ['front', 'back'],
              },
            },
            keyTakeaway: { type: Type.STRING },
          },
          required: ['title', 'extractedText', 'explanation', 'steps', 'flashcards', 'keyTakeaway'],
        },
        timeoutMs: 20000,
      });

      const parsed = JSON.parse(aiRes.text || '{}') as {
        title?: string;
        extractedText?: string;
        explanation?: string;
        steps?: string[];
        flashcards?: Array<{ front: string; back: string }>;
        keyTakeaway?: string;
      };
      if (!parsed.title || !parsed.explanation || !Array.isArray(parsed.steps) || parsed.steps.length === 0) {
        throw new Error('AI returned an incomplete Snap & Solve analysis.');
      }

      title = sanitizeText(parsed.title, 140) || promptText.slice(0, 60) || 'Snap & Solve';
      extractedText = sanitizeText(parsed.extractedText, 1200) || promptText;
      explanation = sanitizeText(parsed.explanation, 1500);
      steps = parsed.steps.slice(0, 6).map((s) => sanitizeText(s, 320)).filter(Boolean);
      flashcards = Array.isArray(parsed.flashcards)
        ? parsed.flashcards.slice(0, 4).map((f) => ({
            front: sanitizeText(f.front, 240) || title,
            back: sanitizeText(f.back, 360) || explanation,
          }))
        : [];
      keyTakeaway = sanitizeText(parsed.keyTakeaway, 300);
    } catch (err) {
      sendAiRouteError(res, err);
      return;
    }

    const insertInfo = db
      .prepare(
        `INSERT INTO snap_solve_history
          (user_id, subject_id, mode, title, extracted_text, explanation, steps_json, flashcards_json, key_takeaway)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        validSubjectId,
        mode,
        title,
        extractedText,
        explanation,
        JSON.stringify(steps),
        JSON.stringify(flashcards),
        keyTakeaway
      );

    const scanId = Number(insertInfo.lastInsertRowid);
    awardPoints(
      userId,
      25,
      'snap_solve',
      scanId,
      `Solved & analyzed study scan: ${title}`,
      `حللت وشرحت مسألة/صفحة بالمسح الذكي: ${title}`
    );
    touchStudyStreak(userId);

    res.status(201).json({
      scan: {
        id: scanId,
        subjectId: validSubjectId,
        mode,
        title,
        extractedText,
        explanation,
        steps,
        flashcards,
        keyTakeaway,
        savedToLibrary: false,
        createdAt: new Date().toISOString(),
      },
      xpAwarded: 25,
      usedAi,
      snapshot: getDashboardSnapshot(userId),
    });
  })
);

creativeStudioRouter.post('/creative/snap-solve/:id/save', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const scanId = Number(req.params.id);
  const scan = db
    .prepare('SELECT * FROM snap_solve_history WHERE id = ? AND user_id = ?')
    .get(scanId, userId) as Record<string, unknown> | undefined;

  if (!scan) {
    res.status(404).json({ error: 'Scan not found.', errorAr: 'نتيجة المسح غير موجودة.' });
    return;
  }

  const title = String(scan.title || 'Snap Note');
  const subjectId = scan.subject_id ? Number(scan.subject_id) : null;
  const steps = JSON.parse(String(scan.steps_json || '[]')) as string[];
  const flashcards = JSON.parse(String(scan.flashcards_json || '[]')) as Array<{ front: string; back: string }>;
  const noteBody = `${String(scan.explanation || '')}\n\n${steps.join('\n')}\n\n${String(scan.key_takeaway || '')}`;

  const tx = db.transaction(() => {
    db.prepare(
      'INSERT INTO notes (user_id, subject_id, title, content) VALUES (?, ?, ?, ?)'
    ).run(userId, subjectId, title, noteBody.trim());

    const insCard = db.prepare(
      `INSERT INTO flashcards (user_id, subject_id, topic_name, front, back, hint, source_type)
       VALUES (?, ?, ?, ?, ?, ?, 'ai_snap_scan')`
    );
    for (const c of flashcards) {
      insCard.run(userId, subjectId, title.slice(0, 80), c.front, c.back, String(scan.key_takeaway || '').slice(0, 120));
    }
    db.prepare('UPDATE snap_solve_history SET saved_to_library = 1 WHERE id = ? AND user_id = ?').run(scanId, userId);
  });
  tx();

  res.json({
    ok: true,
    cardsSaved: flashcards.length,
    snapshot: getDashboardSnapshot(userId),
  });
});

// =========================================================================
// 8. EXAM NIGHT RESCUE PLANNER (/api/creative/exam-rescue)
// =========================================================================
creativeStudioRouter.post(
  '/creative/exam-rescue',
  requireAuth,
  rateLimit('creative-exam-rescue', 20, 60_000),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const lang = req.body?.lang === 'en' ? 'en' : 'ar';
    const examTitle = sanitizeText(req.body?.examTitle, 120);
    const topicsText = sanitizeText(req.body?.topicsText, 1200);
    const hoursAvailable = Math.min(48, Math.max(2, Number(req.body?.hoursAvailable) || 6));
    const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
    const validSubjectId =
      subjectId && db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId)
        ? subjectId
        : null;
    const pushToPlan = Boolean(req.body?.pushToPlan);

    if (!examTitle || examTitle.length < 2) {
      res.status(400).json({
        error: 'Please enter the upcoming exam name.',
        errorAr: 'من فضلك اكتب اسم الامتحان القادم.',
      });
      return;
    }

    // Pull student's personal weak areas for real personalization
    const recentWeakRows = db
      .prepare(
        `SELECT topic_tag FROM mistake_notebook WHERE user_id = ? AND status = 'needs_review' ORDER BY id DESC LIMIT 4`
      )
      .all(userId) as Array<{ topic_tag: string }>;
    const weakTopicsList = recentWeakRows.map((w) => w.topic_tag).filter(Boolean);

    const rawTopics = topicsText
      .split(/[\n,،]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 1)
      .slice(0, 6);

    const blocksSource = rawTopics.length > 0 ? rawTopics : weakTopicsList.length > 0 ? weakTopicsList : [examTitle];
    const totalMinutes = Math.round(hoursAvailable * 60);
    const blockCount = Math.min(6, Math.max(3, Math.floor(hoursAvailable / 1.5)));
    const minsPerBlock = Math.max(25, Math.min(90, Math.floor((totalMinutes * 0.85) / blockCount)));

    let blocks: Array<{
      blockTitle: string;
      durationMinutes: number;
      priority: 'critical' | 'high' | 'review';
      actionTip: string;
    }> = [];
    let goldenRules: string[] = [];
    const usedAi = true;

    try {
      if (!isAiConfigured()) {
        throw new AINotConfiguredError();
      }

      const prompt =
        lang === 'ar'
          ? `أنت مخطط إنقاذ امتحانات ذكي. الطالب عنده امتحان "${examTitle}" ومتبقي له ${hoursAvailable} ساعة فقط.
الموضوعات المطلوبة: ${blocksSource.join(' | ')}
${weakTopicsList.length ? `نقاط ضعف الطالب المسجلة: ${weakTopicsList.join(' | ')}` : ''}
أنشئ خطة إنقاذ عملية بالساعة من ${blockCount} جلسات مركزة (priority: critical أو high أو review) مع 3 نصائح ذهبية للنجاح بأعلى درجة.`
          : `You are a tactical exam rescue strategist. Exam: "${examTitle}", time remaining: ${hoursAvailable} hours.
Topics: ${blocksSource.join(' | ')}
${weakTopicsList.length ? `Recorded student weak areas: ${weakTopicsList.join(' | ')}` : ''}
Create a practical ${blockCount}-block rescue schedule (priority: critical|high|review) plus 3 golden exam-night rules.`;

      const aiRes = await generateAiContent({
        contents: prompt,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            blocks: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  blockTitle: { type: Type.STRING },
                  durationMinutes: { type: Type.INTEGER },
                  priority: { type: Type.STRING },
                  actionTip: { type: Type.STRING },
                },
                required: ['blockTitle', 'durationMinutes', 'priority', 'actionTip'],
              },
            },
            goldenRules: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['blocks', 'goldenRules'],
        },
        timeoutMs: 18000,
      });
      const parsed = JSON.parse(aiRes.text || '{}') as {
        blocks?: Array<{ blockTitle: string; durationMinutes: number; priority: string; actionTip: string }>;
        goldenRules?: string[];
      };
      if (!Array.isArray(parsed.blocks) || parsed.blocks.length < 2) {
        throw new Error('AI returned an incomplete exam rescue plan.');
      }

      blocks = parsed.blocks.slice(0, 6).map((b) => ({
        blockTitle: sanitizeText(b.blockTitle, 140) || examTitle,
        durationMinutes: Math.max(20, Math.min(120, Math.round(Number(b.durationMinutes) || minsPerBlock))),
        priority: (['critical', 'high', 'review'].includes(b.priority) ? b.priority : 'high') as
          | 'critical'
          | 'high'
          | 'review',
        actionTip: sanitizeText(b.actionTip, 240) || '',
      }));
      goldenRules = Array.isArray(parsed.goldenRules)
        ? parsed.goldenRules.slice(0, 3).map((r) => sanitizeText(r, 200)).filter(Boolean)
        : [];
    } catch (err) {
      sendAiRouteError(res, err);
      return;
    }

    let tasksCreated = 0;
    if (pushToPlan) {
      const today = todayIso();
      for (const blk of blocks) {
        const resTask = createStudyTaskSafe(userId, {
          title: blk.blockTitle,
          description: blk.actionTip,
          subjectId: validSubjectId,
          scheduledDate: today,
          durationMinutes: blk.durationMinutes,
          taskType: 'exam_prep',
          category: 'study',
          priority: blk.priority === 'critical' ? 'high' : 'medium',
          source: 'exam_rescue',
        });
        if (resTask.ok) {
          tasksCreated++;
        }
      }
      if (tasksCreated > 0) {
        awardPoints(
          userId,
          25,
          'exam_rescue_plan',
          null,
          `Activated Exam Rescue Plan for ${examTitle}`,
          `فعّلت خطة إنقاذ الامتحان لمادة ${examTitle}`
        );
      }
    }

    res.json({
      examTitle,
      hoursAvailable,
      weakSpotsIncluded: weakTopicsList,
      blocks,
      goldenRules,
      tasksCreated,
      usedAi,
      snapshot: pushToPlan ? getDashboardSnapshot(userId) : undefined,
    });
  })
);

// =========================================================================
// 9. INTERACTIVE TIME MACHINE SIMULATOR (/api/creative/time-machine/*)
// =========================================================================
interface TimeMachineChoice {
  label: string;
  isOptimal: boolean;
  outcome: string;
  conceptNote: string;
}

interface TimeMachineScene {
  stage: number;
  yearOrPhase: string;
  location: string;
  dilemma: string;
  visualTheme: 'cosmos' | 'lab' | 'bio' | 'geometry';
  choices: TimeMachineChoice[];
}

creativeStudioRouter.get('/creative/time-machine', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const rows = db
    .prepare(
      `SELECT tme.*, s.name as subject_name, s.name_ar as subject_name_ar
       FROM time_machine_expeditions tme
       LEFT JOIN subjects s ON s.id = tme.subject_id
       WHERE tme.user_id = ?
       ORDER BY tme.id DESC LIMIT 12`
    )
    .all(userId) as Array<Record<string, unknown>>;

  res.json({
    expeditions: rows.map((r) => ({
      id: Number(r.id),
      subjectId: r.subject_id ? Number(r.subject_id) : null,
      subjectName: r.subject_name ? String(r.subject_name) : null,
      subjectNameAr: r.subject_name_ar ? String(r.subject_name_ar) : null,
      topic: String(r.topic || ''),
      eraLabel: String(r.era_label || ''),
      title: String(r.title || ''),
      artifactTitle: String(r.artifact_title || ''),
      artifactSummary: String(r.artifact_summary || ''),
      scenes: JSON.parse(String(r.scenes_json || '[]')),
      chosenIndices: JSON.parse(String(r.chosen_indices_json || '[]')),
      score: Number(r.score || 0),
      completed: Boolean(r.completed),
      savedToLibrary: Boolean(r.saved_to_library),
      createdAt: String(r.created_at || ''),
    })),
  });
});

creativeStudioRouter.post(
  '/creative/time-machine/start',
  requireAuth,
  rateLimit('creative-time-machine', 15, 60_000),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const userId = req.user!.id;
    const lang: 'ar' | 'en' = req.body?.lang === 'en' ? 'en' : 'ar';
    const topic = sanitizeText(req.body?.topic, 120);
    const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
    const validSubjectId =
      subjectId && db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId)
        ? subjectId
        : null;

    if (!topic || topic.length < 2) {
      res.status(400).json({
        error: 'Enter a lesson, historical era, or scientific concept to launch the Time Machine.',
        errorAr: 'اكتب اسم الدرس أو الحقبة التاريخية أو الظاهرة العلمية لبدء الرحلة.',
      });
      return;
    }

    let eraLabel = '';
    let title = '';
    let artifactTitle = '';
    let artifactSummary = '';
    let scenes: TimeMachineScene[] = [];
    const usedAi = true;

    try {
      if (!isAiConfigured()) {
        throw new AINotConfiguredError();
      }

      const prompt =
        lang === 'ar'
          ? `أنت مصمم تجارب تعليمية تفاعلية عبر "آلة الزمن". حوّل موضوع "${topic}" إلى رحلة درامية تفاعلية من 3 مراحل (Stage 1, Stage 2, Stage 3) باللغة العربية.
في كل مرحلة: حدد السنة/المرحلة، المكان، معضلة أو تجربة حقيقية يواجهها الطالب، ثم 3 اختيارات (واحد فقط isOptimal=true والباقي false) مع شرح النتيجة العلمية/التاريخية لكل اختيار (outcome) ومعلومة امتحان مختصرة (conceptNote).
وفي النهاية حدد artifactTitle (اسم الأثر العلمي المفتوح) و artifactSummary (خلاصة مركزة).`
          : `You design interactive educational "Time Machine" expeditions. Turn "${topic}" into an engaging 3-stage interactive simulation (Stage 1, Stage 2, Stage 3) in clear English.
For each stage include yearOrPhase, location, dilemma, visualTheme ("cosmos" | "lab" | "bio" | "geometry"), and exactly 3 choices (only one isOptimal=true) with causal outcome and concise exam conceptNote. Also provide eraLabel, title, artifactTitle, and artifactSummary.`;

      const aiRes = await generateAiContent({
        contents: prompt,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            eraLabel: { type: Type.STRING },
            title: { type: Type.STRING },
            artifactTitle: { type: Type.STRING },
            artifactSummary: { type: Type.STRING },
            scenes: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  stage: { type: Type.INTEGER },
                  yearOrPhase: { type: Type.STRING },
                  location: { type: Type.STRING },
                  dilemma: { type: Type.STRING },
                  visualTheme: { type: Type.STRING },
                  choices: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        label: { type: Type.STRING },
                        isOptimal: { type: Type.BOOLEAN },
                        outcome: { type: Type.STRING },
                        conceptNote: { type: Type.STRING },
                      },
                      required: ['label', 'isOptimal', 'outcome', 'conceptNote'],
                    },
                  },
                },
                required: ['stage', 'yearOrPhase', 'location', 'dilemma', 'visualTheme', 'choices'],
              },
            },
          },
          required: ['eraLabel', 'title', 'artifactTitle', 'artifactSummary', 'scenes'],
        },
        timeoutMs: 20000,
      });

      const parsed = JSON.parse(aiRes.text || '{}') as {
        eraLabel?: string;
        title?: string;
        artifactTitle?: string;
        artifactSummary?: string;
        scenes?: TimeMachineScene[];
      };

      const validScenes =
        Array.isArray(parsed.scenes) &&
        parsed.scenes.length === 3 &&
        parsed.scenes.every((sc) => Array.isArray(sc.choices) && sc.choices.length >= 2 && sc.dilemma);

      if (!validScenes || !parsed.scenes) {
        throw new Error('AI returned an incomplete Time Machine expedition.');
      }

      eraLabel = sanitizeText(parsed.eraLabel, 100) || topic;
      title = sanitizeText(parsed.title, 140) || topic;
      artifactTitle = sanitizeText(parsed.artifactTitle, 120) || topic;
      artifactSummary = sanitizeText(parsed.artifactSummary, 400);
      scenes = parsed.scenes.map((sc, idx) => {
        const theme = (['cosmos', 'lab', 'bio', 'geometry'].includes(sc.visualTheme)
          ? sc.visualTheme
          : ['cosmos', 'lab', 'bio'][idx % 3]) as TimeMachineScene['visualTheme'];
        return {
          stage: idx + 1,
          yearOrPhase: sanitizeText(sc.yearOrPhase, 60) || `${idx + 1}`,
          location: sanitizeText(sc.location, 80) || topic,
          dilemma: sanitizeText(sc.dilemma, 360) || '',
          visualTheme: theme,
          choices: sc.choices.slice(0, 3).map((c) => ({
            label: sanitizeText(c.label, 200) || '',
            isOptimal: Boolean(c.isOptimal),
            outcome: sanitizeText(c.outcome, 260) || '',
            conceptNote: sanitizeText(c.conceptNote, 200) || '',
          })),
        };
      });
    } catch (err) {
      sendAiRouteError(res, err);
      return;
    }

    const insertInfo = db
      .prepare(
        `INSERT INTO time_machine_expeditions
          (user_id, subject_id, topic, era_label, title, artifact_title, artifact_summary, scenes_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        userId,
        validSubjectId,
        topic,
        eraLabel,
        title,
        artifactTitle,
        artifactSummary,
        JSON.stringify(scenes)
      );

    const id = Number(insertInfo.lastInsertRowid);
    res.status(201).json({
      expedition: {
        id,
        subjectId: validSubjectId,
        topic,
        eraLabel,
        title,
        artifactTitle,
        artifactSummary,
        scenes,
        chosenIndices: [],
        score: 0,
        completed: false,
        savedToLibrary: false,
        createdAt: new Date().toISOString(),
      },
      usedAi,
    });
  })
);

creativeStudioRouter.post('/creative/time-machine/:id/complete', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const expId = Number(req.params.id);
  const saveToLibrary = Boolean(req.body?.saveToLibrary);
  const chosenIndicesRaw = Array.isArray(req.body?.chosenIndices) ? req.body.chosenIndices : [];

  const row = db
    .prepare('SELECT * FROM time_machine_expeditions WHERE id = ? AND user_id = ?')
    .get(expId, userId) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Expedition not found.', errorAr: 'الرحلة غير موجودة.' });
    return;
  }

  const scenes = JSON.parse(String(row.scenes_json || '[]')) as TimeMachineScene[];
  const chosenIndices = scenes.map((_, idx) => Math.max(0, Math.min(2, Number(chosenIndicesRaw[idx] ?? 0))));
  let correctCount = 0;
  scenes.forEach((sc, idx) => {
    const ch = sc.choices[chosenIndices[idx]];
    if (ch?.isOptimal) correctCount++;
  });
  const score = scenes.length > 0 ? Math.round((correctCount / scenes.length) * 100) : 100;
  const alreadyCompleted = Boolean(row.completed);

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE time_machine_expeditions
       SET chosen_indices_json = ?, score = ?, completed = 1,
           saved_to_library = CASE WHEN ? = 1 THEN 1 ELSE saved_to_library END
       WHERE id = ? AND user_id = ?`
    ).run(JSON.stringify(chosenIndices), score, saveToLibrary ? 1 : 0, expId, userId);

    if (saveToLibrary && !Boolean(row.saved_to_library)) {
      const subjectId = row.subject_id ? Number(row.subject_id) : null;
      const title = String(row.artifact_title || row.title || 'Time Machine Note');
      const noteText = [
        String(row.artifact_summary || ''),
        ...scenes.map((sc) => {
          const opt = sc.choices.find((c) => c.isOptimal) || sc.choices[0];
          return `${sc.yearOrPhase} — ${opt?.conceptNote || sc.dilemma}`;
        }),
      ]
        .filter(Boolean)
        .join('\n\n');

      db.prepare('INSERT INTO notes (user_id, subject_id, title, content) VALUES (?, ?, ?, ?)').run(
        userId,
        subjectId,
        title,
        noteText
      );

      const insCard = db.prepare(
        `INSERT INTO flashcards (user_id, subject_id, topic_name, front, back, hint, source_type)
         VALUES (?, ?, ?, ?, ?, ?, 'time_machine')`
      );
      for (const sc of scenes) {
        const opt = sc.choices.find((c) => c.isOptimal) || sc.choices[0];
        if (opt) {
          insCard.run(
            userId,
            subjectId,
            String(row.topic || '').slice(0, 80),
            sc.dilemma.slice(0, 240),
            opt.label.slice(0, 360),
            opt.conceptNote.slice(0, 120)
          );
        }
      }
    }
  });
  tx();

  let xpAwarded = 0;
  if (!alreadyCompleted) {
    xpAwarded = 35;
    awardPoints(
      userId,
      xpAwarded,
      'time_machine',
      expId,
      `Completed Time Machine Quest: ${String(row.title || '')}`,
      `أتممت رحلة آلة الزمن التفاعلية: ${String(row.title || '')}`
    );
    touchStudyStreak(userId);
  }

  res.json({
    ok: true,
    score,
    correctCount,
    totalStages: scenes.length,
    xpAwarded,
    savedToLibrary: saveToLibrary || Boolean(row.saved_to_library),
    snapshot: getDashboardSnapshot(userId),
  });
});

