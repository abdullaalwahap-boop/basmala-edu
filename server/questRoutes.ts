import express from 'express';
import type { Response } from 'express';
import { db } from './db.ts';
import { requireAuth, rateLimit } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { asyncHandler } from './http.ts';
import {
  awardPoints,
  getDashboardSnapshot,
  recalculateStudentState,
  tryUnlockAchievement,
} from './engine.ts';
import { isAiConfigured, sendAiRouteError } from './ai.ts';
import { getCachedQuestOverview, invalidateQuestCache, setCachedQuestOverview } from './overviewCache.ts';
import { generateVerifiedQuestChallenge } from './questAiService.ts';
import type { QuestChallengeQuestion, QuestVerifiedSourceChunk } from './questAiService.ts';
import { sanitizeText } from './validation.ts';
import { shouldRun } from './throttle.ts';

export const questRouter = express.Router();

// =========================================================================
// CATALOGS: 4 WORLDS, 12 STAGES, 6 CHARACTERS, 7 SHARED SKILLS, SHOP, BADGES
// =========================================================================

export interface QuestWorldDef {
  id: number;
  slug: string;
  titleEn: string;
  titleAr: string;
  subtitleAr: string;
  subtitleEn: string;
  educationalPurposeAr: string;
  educationalPurposeEn: string;
  theme: 'forest' | 'mountains' | 'ocean' | 'kingdom';
  stages: Array<{
    stageId: number;
    worldId: number;
    orderInWorld: number;
    titleAr: string;
    titleEn: string;
    descriptionAr: string;
    descriptionEn: string;
    rewardXp: number;
    rewardGems: number;
    minMissionsCompleted: number;
    minLevel: number;
    requiresKnowledgeCheck?: boolean;
    requiresSkillAvgLevel?: number;
  }>;
}

export const QUEST_WORLDS: QuestWorldDef[] = [
  {
    id: 1,
    slug: 'learning-forest',
    titleEn: 'World 1 – The Learning Forest',
    titleAr: 'عالم الغابة — التعلّم',
    subtitleAr: 'بداية رحلتك في بناء الأساسيات وعادات المذاكرة',
    subtitleEn: 'Foundations, understanding lessons & steady study habits',
    educationalPurposeAr: 'تأسيس الفهم، متابعة الدروس، وبناء عادات مذاكرة منتظمة.',
    educationalPurposeEn: 'Learning foundations, lesson understanding, and consistent habits.',
    theme: 'forest',
    stages: [
      {
        stageId: 1,
        worldId: 1,
        orderInWorld: 1,
        titleAr: 'جذور الفهم',
        titleEn: 'Roots of Understanding',
        descriptionAr: 'أول خطوة: خلّص أول مهمة دراسية موثقة من خطتك أو ملفاتك.',
        descriptionEn: 'Complete your first verified mission or study task.',
        rewardXp: 60,
        rewardGems: 15,
        minMissionsCompleted: 1,
        minLevel: 1,
      },
      {
        stageId: 2,
        worldId: 1,
        orderInWorld: 2,
        titleAr: 'جسر المثابرة',
        titleEn: 'Bridge of Consistency',
        descriptionAr: 'واصل التقدم بإتمام مهمتين موثقتين وبناء روتين المذاكرة.',
        descriptionEn: 'Complete 2 verified missions to strengthen your study routine.',
        rewardXp: 80,
        rewardGems: 20,
        minMissionsCompleted: 2,
        minLevel: 1,
      },
      {
        stageId: 3,
        worldId: 1,
        orderInWorld: 3,
        titleAr: 'بوابة الغابة',
        titleEn: 'Forest Gate Trial',
        descriptionAr: 'أكمل 3 مهام مع اجتياز تحدي معرفي أو اختبار موثق.',
        descriptionEn: 'Complete 3 missions including a verified knowledge challenge or quiz.',
        rewardXp: 100,
        rewardGems: 35,
        minMissionsCompleted: 3,
        minLevel: 1,
        requiresKnowledgeCheck: true,
      },
    ],
  },
  {
    id: 2,
    slug: 'knowledge-mountains',
    titleEn: 'World 2 – Knowledge Mountains',
    titleAr: 'عالم الجبال — المعرفة',
    subtitleAr: 'تطبيق المفاهيم وربط الأفكار ببعضها',
    subtitleEn: 'Applying concepts & connecting ideas',
    educationalPurposeAr: 'تطبيق المعرفة، ربط المفاهيم، وتطوير المهارات الدراسية.',
    educationalPurposeEn: 'Applying knowledge, connecting concepts, and practicing skills.',
    theme: 'mountains',
    stages: [
      {
        stageId: 4,
        worldId: 2,
        orderInWorld: 1,
        titleAr: 'مسار الكريستال',
        titleEn: 'Crystal Path',
        descriptionAr: 'ابدأ صعود جبال المعرفة بعد فتح العالم الأول (4 مهام ومستوى 2).',
        descriptionEn: 'Begin climbing Knowledge Mountains (4 missions, Level 2).',
        rewardXp: 110,
        rewardGems: 25,
        minMissionsCompleted: 4,
        minLevel: 2,
      },
      {
        stageId: 5,
        worldId: 2,
        orderInWorld: 2,
        titleAr: 'كهف التطبيق',
        titleEn: 'Cavern of Practice',
        descriptionAr: 'أثبت الفهم العملي بإتمام 5 مهام وتحدي موثق.',
        descriptionEn: 'Complete 5 verified missions and practice core concepts.',
        rewardXp: 120,
        rewardGems: 30,
        minMissionsCompleted: 5,
        minLevel: 2,
        requiresKnowledgeCheck: true,
      },
      {
        stageId: 6,
        worldId: 2,
        orderInWorld: 3,
        titleAr: 'قمة المعرفة',
        titleEn: 'Summit of Knowledge',
        descriptionAr: 'اختتم عالم الجبال بـ 6 مهام موثقة وأداء قوي في التحديات.',
        descriptionEn: 'Reach the summit with 6 verified missions.',
        rewardXp: 150,
        rewardGems: 50,
        minMissionsCompleted: 6,
        minLevel: 2,
        requiresKnowledgeCheck: true,
      },
    ],
  },
  {
    id: 3,
    slug: 'mystery-ocean',
    titleEn: 'World 3 – The Mystery Ocean',
    titleAr: 'عالم المحيط — التحليل',
    subtitleAr: 'التفكير النقدي وحل المشكلات وفهم العلاقات',
    subtitleEn: 'Analysis, critical thinking & problem solving',
    educationalPurposeAr: 'التحليل العميق، التفكير النقدي، حل المشكلات، وفهم العلاقات بين الأفكار.',
    educationalPurposeEn: 'Deep analysis, critical thinking, and problem-solving.',
    theme: 'ocean',
    stages: [
      {
        stageId: 7,
        worldId: 3,
        orderInWorld: 1,
        titleAr: 'شعاب التحليل',
        titleEn: 'Reef of Analysis',
        descriptionAr: 'افتح أعماق المحيط عند المستوى 3 وإتمام 7 مهام موثقة.',
        descriptionEn: 'Enter The Mystery Ocean at Level 3 with 7 verified missions.',
        rewardXp: 160,
        rewardGems: 35,
        minMissionsCompleted: 7,
        minLevel: 3,
      },
      {
        stageId: 8,
        worldId: 3,
        orderInWorld: 2,
        titleAr: 'الكهف الغامض',
        titleEn: 'Mysterious Trench',
        descriptionAr: 'تجاوز تحديات التحليل وحل المشكلات (8 مهام موثقة).',
        descriptionEn: 'Overcome analytical challenges with 8 verified missions.',
        rewardXp: 180,
        rewardGems: 40,
        minMissionsCompleted: 8,
        minLevel: 3,
        requiresKnowledgeCheck: true,
      },
      {
        stageId: 9,
        worldId: 3,
        orderInWorld: 3,
        titleAr: 'قلب المحيط',
        titleEn: 'Heart of the Ocean',
        descriptionAr: 'أكمل 9 مهام موثقة مع تطور حقيقي في مهاراتك لفتح المملكة.',
        descriptionEn: 'Complete 9 missions and strengthen core skills.',
        rewardXp: 200,
        rewardGems: 60,
        minMissionsCompleted: 9,
        minLevel: 3,
        requiresKnowledgeCheck: true,
      },
    ],
  },
  {
    id: 4,
    slug: 'mastery-kingdom',
    titleEn: 'World 4 – The Mastery Kingdom',
    titleAr: 'مملكة الإتقان — التميز',
    subtitleAr: 'دمج المهارات وتحقيق الإتقان المتقدم',
    subtitleEn: 'Advanced synthesis & mastery',
    educationalPurposeAr: 'تحديات متقدمة، توظيف عدة مهارات معاً، وإثبات الفهم الشامل.',
    educationalPurposeEn: 'Advanced challenges and multi-skill mastery.',
    theme: 'kingdom',
    stages: [
      {
        stageId: 10,
        worldId: 4,
        orderInWorld: 1,
        titleAr: 'أبراج التميز',
        titleEn: 'Towers of Excellence',
        descriptionAr: 'ادخل مملكة الإتقان (مستوى 4 + 10 مهام + تطور مهارات).',
        descriptionEn: 'Enter the Mastery Kingdom at Level 4 with 10 missions.',
        rewardXp: 220,
        rewardGems: 50,
        minMissionsCompleted: 10,
        minLevel: 4,
        requiresSkillAvgLevel: 2,
      },
      {
        stageId: 11,
        worldId: 4,
        orderInWorld: 2,
        titleAr: 'ساحة التحدي الملكية',
        titleEn: 'Royal Courtyard',
        descriptionAr: 'تطبيق متعدد المهارات مع 11 مهمة موثقة وتحدي ناجح.',
        descriptionEn: 'Complete 11 missions with multi-skill mastery.',
        rewardXp: 250,
        rewardGems: 60,
        minMissionsCompleted: 11,
        minLevel: 4,
        requiresKnowledgeCheck: true,
      },
      {
        stageId: 12,
        worldId: 4,
        orderInWorld: 3,
        titleAr: 'العرش العلمي',
        titleEn: 'The Grand Crown',
        descriptionAr: 'المرحلة النهائية للإتقان الكامل (12 مهمة موثقة ومستوى 5).',
        descriptionEn: 'Final mastery stage with 12 verified missions.',
        rewardXp: 300,
        rewardGems: 100,
        minMissionsCompleted: 12,
        minLevel: 5,
        requiresKnowledgeCheck: true,
      },
    ],
  },
];

export const QUEST_CHARACTERS = [
  {
    id: 'explorer',
    nameEn: 'Explorer',
    nameAr: 'المستكشف',
    taglineAr: 'بيحب يكتشف طرق جديدة ويكمّل رحلته خطوة بخطوة.',
    taglineEn: 'Curious pathfinder mapping new knowledge step by step.',
    palette: { primary: '#7C3AED', secondary: '#38BDF8', cloak: '#4C1D95', accent: '#FBBF24' },
  },
  {
    id: 'scholar',
    nameEn: 'Scholar',
    nameAr: 'الباحث',
    taglineAr: 'بيحب القراءة العميقة وتلخيص الدروس بوضوح.',
    taglineEn: 'Dedicated reader turning materials into sharp understanding.',
    palette: { primary: '#6366F1', secondary: '#A78BFA', cloak: '#312E81', accent: '#34D399' },
  },
  {
    id: 'inventor',
    nameEn: 'Inventor',
    nameAr: 'المبتكر',
    taglineAr: 'بيفكّر بره الصندوق ويحل المشكلات بأفكار ذكية.',
    taglineEn: 'Creative problem-solver crafting smart solutions.',
    palette: { primary: '#0EA5E9', secondary: '#FBBF24', cloak: '#0369A1', accent: '#A855F7' },
  },
  {
    id: 'guardian',
    nameEn: 'Guardian',
    nameAr: 'الحارس',
    taglineAr: 'ملتزم بجدوله وبيحافظ على تركيزه واستمراريته.',
    taglineEn: 'Steadfast planner protecting focus and daily consistency.',
    palette: { primary: '#10B981', secondary: '#38BDF8', cloak: '#065F46', accent: '#FBBF24' },
  },
  {
    id: 'mage',
    nameEn: 'Mage',
    nameAr: 'حكيم المعرفة',
    taglineAr: 'بيربط المفاهيم الصعبة ببعضها ويحوّلها لفهم بسيط.',
    taglineEn: 'Analytical thinker connecting complex principles cleanly.',
    palette: { primary: '#A855F7', secondary: '#EC4899', cloak: '#581C87', accent: '#38BDF8' },
  },
  {
    id: 'adventurer',
    nameEn: 'Adventurer',
    nameAr: 'المغامر',
    taglineAr: 'دايماً جاهز للتحديات الصعبة ومراجعة أخطائه.',
    taglineEn: 'Bold learner embracing tough challenges and feedback.',
    palette: { primary: '#F59E0B', secondary: '#7C3AED', cloak: '#78350F', accent: '#38BDF8' },
  },
];

export const QUEST_SKILLS_CATALOG = [
  {
    key: 'critical_thinking',
    nameEn: 'Critical Thinking',
    nameAr: 'التفكير النقدي',
    descriptionAr: 'تقييم الأفكار والتمييز بين الصح والغلط بالدليل.',
    descriptionEn: 'Evaluating claims and reasoning carefully with evidence.',
  },
  {
    key: 'problem_solving',
    nameEn: 'Problem Solving',
    nameAr: 'حل المشكلات',
    descriptionAr: 'تطبيق القواعد لحل المسائل والتحديات خطوة بخطوة.',
    descriptionEn: 'Applying rules to solve exercises and challenges cleanly.',
  },
  {
    key: 'reading_comprehension',
    nameEn: 'Reading Comprehension',
    nameAr: 'الفهم القرائي',
    descriptionAr: 'استيعاب الملفات والملخصات واستخراج الأفكار الأساسية.',
    descriptionEn: 'Understanding study materials and extracting core ideas.',
  },
  {
    key: 'analytical_skills',
    nameEn: 'Analytical Skills',
    nameAr: 'المهارات التحليلية',
    descriptionAr: 'تحليل أخطاء الاختبارات وفهم العلاقات بين المفاهيم.',
    descriptionEn: 'Analyzing mistakes and connecting concepts logically.',
  },
  {
    key: 'time_management',
    nameEn: 'Time Management',
    nameAr: 'إدارة الوقت',
    descriptionAr: 'تنفيذ مهام خطتي الدراسية بانتظام وتوازن.',
    descriptionEn: 'Completing scheduled study plan tasks consistently.',
  },
  {
    key: 'memory_recall',
    nameEn: 'Memory & Recall',
    nameAr: 'الذاكرة والاسترجاع',
    descriptionAr: 'تثبيت المعلومات عبر المراجعة النشطة وجلسات الاستدعاء.',
    descriptionEn: 'Retaining knowledge via active recall and spaced reviews.',
  },
  {
    key: 'focus_concentration',
    nameEn: 'Focus & Concentration',
    nameAr: 'التركيز والانتباه',
    descriptionAr: 'إتمام جلسات الشرح والتركيز بدون تشتت.',
    descriptionEn: 'Completing guided study and Focus Mode sessions.',
  },
];

export const QUEST_SHOP_ITEMS = [
  {
    key: 'outfit_starlight_cloak',
    category: 'outfit' as const,
    nameAr: 'رداء النجوم الملكي',
    nameEn: 'Starlight Cloak',
    descriptionAr: 'رداء بنفسجي لامع بتفاصيل ذهبية لشخصيتك.',
    descriptionEn: 'Deep violet cosmic cloak with subtle gold trim.',
    costGems: 30,
  },
  {
    key: 'outfit_emerald_scholar',
    category: 'outfit' as const,
    nameAr: 'زي مستكشف الغابة',
    nameEn: 'Forest Ranger Attire',
    descriptionAr: 'ملابس أنيقة مستوحاة من عالم الغابة السحرية.',
    descriptionEn: 'Emerald adventurer attire inspired by The Learning Forest.',
    costGems: 45,
  },
  {
    key: 'acc_golden_compass',
    category: 'accessory' as const,
    nameAr: 'بوصلة المعرفة الذهبية',
    nameEn: 'Golden Compass Pin',
    descriptionAr: 'إكسسوار ذهبي يظهر على شارة شخصيتك.',
    descriptionEn: 'Signature golden compass emblem accessory.',
    costGems: 25,
  },
  {
    key: 'acc_wisdom_crown',
    category: 'accessory' as const,
    nameAr: 'تاج الحكمة الصغير',
    nameEn: 'Circlet of Wisdom',
    descriptionAr: 'تاج أزرق سماوي بسيط يميز رحلتك.',
    descriptionEn: 'Minimalist cyan-gold circlet for your character.',
    costGems: 60,
  },
  {
    key: 'effect_aurora_aura',
    category: 'effect' as const,
    nameAr: 'هالة الشفق البنفسجي',
    nameEn: 'Aurora Halo Effect',
    descriptionAr: 'توهج هادئ يحيط بشخصيتك على خريطة العوالم.',
    descriptionEn: 'Soft violet-cyan glow surrounding your character on the map.',
    costGems: 40,
  },
  {
    key: 'deco_floating_lanterns',
    category: 'decoration' as const,
    nameAr: 'فوانيس المعرفة الطائرة',
    nameEn: 'Sky Lanterns Map Deco',
    descriptionAr: 'زينة فوانيس ذهبية تضيء سماء خريطة Smart Quest.',
    descriptionEn: 'Warm golden lanterns illuminating your World Map sky.',
    costGems: 35,
  },
];

export const QUEST_BADGES_CATALOG = [
  {
    code: 'quest_first_mission',
    titleAr: 'أول مهمة مكتملة',
    titleEn: 'First Mission Completed',
    descriptionAr: 'أنهيت أول مهمة حقيقية في Smart Quest.',
    descriptionEn: 'Completed your first verified Smart Quest mission.',
    requirementAr: 'إكمال مهمة واحدة موثقة على الأقل.',
    requirementEn: 'Complete at least 1 verified mission.',
  },
  {
    code: 'quest_first_world',
    titleAr: 'بطل العالم الأول',
    titleEn: 'First World Completed',
    descriptionAr: 'اجتزت جميع مراحل عالم الغابة بنجاح.',
    descriptionEn: 'Cleared all 3 stages of The Learning Forest.',
    requirementAr: 'إتمام المراحل الثلاث في عالم الغابة.',
    requirementEn: 'Complete all 3 stages in World 1.',
  },
  {
    code: 'quest_consistent_learner',
    titleAr: 'متعلم منتظم',
    titleEn: 'Consistent Learner',
    descriptionAr: 'حافظت على استمرارية المذاكرة لـ 3 أيام متتالية.',
    descriptionEn: 'Studied consistently across a 3+ day streak.',
    requirementAr: 'سلسلة مذاكرة 3 أيام متتالية على الأقل.',
    requirementEn: 'Reach a 3-day study streak.',
  },
  {
    code: 'quest_problem_solver',
    titleAr: 'حلّال التحديات',
    titleEn: 'Problem Solver',
    descriptionAr: 'نجحت في تحديين معرفيين موثقين بنسبة 60% أو أعلى.',
    descriptionEn: 'Passed 2+ verified Knowledge Challenges.',
    requirementAr: 'اجتياز تحديين معرفيين موثقين.',
    requirementEn: 'Pass 2 verified Knowledge Challenges.',
  },
  {
    code: 'quest_memory_progress',
    titleAr: 'ذاكرة قوية',
    titleEn: 'Memory Progress',
    descriptionAr: 'طوّرت مهارة الذاكرة والاسترجاع أو راجعت ملخصاتك.',
    descriptionEn: 'Built verified evidence in Memory & Recall.',
    requirementAr: 'إتمام 2 نشاط في الملخصات أو Focus Mode.',
    requirementEn: 'Complete 2 summary review or Focus Mode activities.',
  },
  {
    code: 'quest_quiz_improvement',
    titleAr: 'تطور في الاختبارات',
    titleEn: 'Quiz Improvement',
    descriptionAr: 'حققت 75% أو أكثر في اختبار فعلي أو حسّنت نتيجتك.',
    descriptionEn: 'Achieved 75%+ or improved across quiz attempts.',
    requirementAr: 'الحصول على 75%+ أو تحسن ملموس في Quizzes.',
    requirementEn: 'Score 75%+ or improve across Quizzes.',
  },
];

// =========================================================================
// LEVEL & PROGRESSION MATH
// =========================================================================
import { computeLevelFromXp } from './levels.ts';
export { computeLevelFromXp };

const TOTAL_QUEST_STAGES = QUEST_WORLDS.reduce((acc, w) => acc + w.stages.length, 0);

function getOrCreateQuestProfile(userId: number): Record<string, unknown> {
  let row = db.prepare('SELECT * FROM quest_profiles WHERE user_id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;

  if (row) {
    const counts = db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM quest_skills WHERE user_id = ?) as skillsCount,
          (SELECT COUNT(*) FROM quest_stage_progress WHERE user_id = ?) as stagesCount
      `)
      .get(userId, userId) as { skillsCount: number; stagesCount: number };
    if (counts.skillsCount >= QUEST_SKILLS_CATALOG.length && counts.stagesCount >= TOTAL_QUEST_STAGES) {
      return row;
    }
  }

  const initTx = db.transaction(() => {
    if (!row) {
      db.prepare('INSERT OR IGNORE INTO quest_profiles (user_id) VALUES (?)').run(userId);
      row = db.prepare('SELECT * FROM quest_profiles WHERE user_id = ?').get(userId) as Record<string, unknown>;
    }
    const insSkill = db.prepare('INSERT OR IGNORE INTO quest_skills (user_id, skill_key) VALUES (?, ?)');
    for (const sk of QUEST_SKILLS_CATALOG) {
      insSkill.run(userId, sk.key);
    }
    const insStage = db.prepare(
      'INSERT OR IGNORE INTO quest_stage_progress (user_id, world_id, stage_id, status) VALUES (?, ?, ?, ?)'
    );
    for (const w of QUEST_WORLDS) {
      for (const st of w.stages) {
        insStage.run(userId, w.id, st.stageId, st.stageId === 1 ? 'available' : 'locked');
      }
    }
  });
  initTx();

  return row!;
}

function awardQuestRewardTx(
  userId: number,
  params: {
    xp: number;
    gems: number;
    eventType: string;
    titleAr: string;
    titleEn: string;
    sourceRef: string;
    pointSourceType: string;
    pointSourceId?: number | null;
  }
): void {
  const prof = getOrCreateQuestProfile(userId);
  const nextXp = Number(prof.total_xp || 0) + Math.max(0, params.xp);
  const nextGems = Number(prof.gems || 0) + Math.max(0, params.gems);
  const lvlInfo = computeLevelFromXp(nextXp);

  db.prepare(
    "UPDATE quest_profiles SET total_xp = ?, level = ?, gems = ?, updated_at = datetime('now') WHERE user_id = ?"
  ).run(nextXp, lvlInfo.level, nextGems, userId);

  db.prepare(
    'INSERT INTO quest_activity_log (user_id, event_type, title_ar, title_en, xp_delta, gems_delta, source_reference) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(userId, params.eventType, params.titleAr, params.titleEn, params.xp, params.gems, params.sourceRef);

  if (params.xp > 0) {
    awardPoints(
      userId,
      params.xp,
      params.pointSourceType,
      params.pointSourceId || null,
      params.titleEn,
      params.titleAr
    );
  }
}

function addSkillEvidenceTx(userId: number, skillKey: string, xpGain: number, evidenceNote: string): void {
  const validKey = QUEST_SKILLS_CATALOG.some((s) => s.key === skillKey) ? skillKey : 'reading_comprehension';
  db.prepare('INSERT OR IGNORE INTO quest_skills (user_id, skill_key) VALUES (?, ?)').run(userId, validKey);
  const row = db
    .prepare('SELECT * FROM quest_skills WHERE user_id = ? AND skill_key = ?')
    .get(userId, validKey) as { id: number; level: number; xp: number; evidence_count: number };

  const totalSkillXp = Number(row.xp || 0) + Math.max(5, Math.min(35, xpGain));
  const nextLevel = Math.min(10, 1 + Math.floor(totalSkillXp / 100));

  db.prepare(`
    UPDATE quest_skills
    SET xp = ?, level = ?, evidence_count = evidence_count + 1, last_evidence_note = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(totalSkillXp, nextLevel, sanitizeText(evidenceNote, 180), row.id);
}

// =========================================================================
// REAL DATA SYNC ENGINE (READS STUDY PLAN, MATERIALS, AI ASSISTANT, QUIZZES)
// =========================================================================
export function syncQuestBoardAndProgress(userId: number, force = false): void {
  // This reconciler runs before the quest board is read. It is idempotent but it costs
  // dozens of statements, so it is throttled per user: the board looks the same, the
  // request does not pay for the sync every time. force=true (explicit refresh) skips it.
  if (!force && !shouldRun(`quest-sync:${userId}`, 45_000)) return;
  syncQuestBoardAndProgressUncached(userId);
}

function syncQuestBoardAndProgressUncached(userId: number): void {
  const syncTx = db.transaction(() => {
    getOrCreateQuestProfile(userId);

    // Preload existing mission keys & logged activity references to avoid per-item queries inside loops
    const existingMissionRows = db
      .prepare('SELECT id, mission_key, status FROM quest_board_missions WHERE user_id = ?')
      .all(userId) as Array<{ id: number; mission_key: string; status: string }>;
    const missionMap = new Map(existingMissionRows.map((m) => [m.mission_key, m]));

    const loggedRefRows = db
      .prepare('SELECT DISTINCT source_reference FROM quest_activity_log WHERE user_id = ?')
      .all(userId) as Array<{ source_reference: string }>;
    const loggedRefSet = new Set(loggedRefRows.map((r) => r.source_reference));

    // 1. Sync real pending Study Plan tasks as Daily Task Missions (never invents tasks!)
    const realTasks = db
      .prepare(`
        SELECT t.*, s.name as subject_name, s.name_ar as subject_name_ar
        FROM tasks t
        LEFT JOIN subjects s ON s.id = t.subject_id
        WHERE t.user_id = ? AND t.task_type != 'break'
        ORDER BY CASE WHEN t.status = 'pending' THEN 0 ELSE 1 END, t.scheduled_date ASC, t.id DESC
        LIMIT 8
      `)
      .all(userId) as Array<Record<string, unknown>>;

    for (const t of realTasks) {
      const taskId = Number(t.id);
      const missionKey = `study_task_${taskId}`;
      const existing = missionMap.get(missionKey);

      const isDoneInPlan = String(t.status) === 'completed';
    const subjLabel = String(t.subject_name_ar || t.subject_name || 'الدراسة');
    const isProject = String(t.task_type) === 'project' || String(t.task_type) === 'assignment' || String(t.task_type) === 'exam';
    const category = isProject ? 'special' : 'daily';
    const skillKey = isProject ? 'problem_solving' : 'time_management';
    const xpReward = isProject ? 70 : 40;
    const gemsReward = isProject ? 20 : 10;

    if (!existing) {
      db.prepare(`
        INSERT INTO quest_board_missions (
          user_id, mission_key, category, mission_kind, title, description, objective, why_suggested,
          source_type, source_id, source_label, subject_id, difficulty, estimated_minutes,
          xp_reward, gems_reward, skill_key, status, completed_at
        ) VALUES (?, ?, ?, 'task', ?, ?, ?, ?, 'study_plan', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        userId,
        missionKey,
        category,
        String(t.title),
        `مهمة من خطتك الدراسية في مادة ${subjLabel} (${t.scheduled_date}).`,
        `إتمام "${String(t.title)}" داخل خطتي الدراسية.`,
        'المهمة دي اتقترحت عليك لأنها مجدولة بالفعل في خطتي الدراسية بتاعك.',
        taskId,
        `خطتي الدراسية · ${subjLabel}`,
        t.subject_id || null,
        isProject ? 'hard' : 'medium',
        Number(t.duration_minutes || 25),
        xpReward,
        gemsReward,
        skillKey,
        isDoneInPlan ? 'completed' : 'available',
        isDoneInPlan ? String(t.completed_at || new Date().toISOString()) : null
      );

      // If task was already verified completed before opening Smart Quest, credit idempotently once
      if (isDoneInPlan) {
        awardQuestRewardTx(userId, {
          xp: xpReward,
          gems: gemsReward,
          eventType: 'mission_completed',
          titleAr: `إتمام مهمة خطة: ${String(t.title)}`,
          titleEn: `Completed Study Plan task: ${String(t.title)}`,
          sourceRef: `My Study Plan #${taskId}`,
          pointSourceType: 'quest_board_mission',
          pointSourceId: taskId,
        });
        addSkillEvidenceTx(userId, skillKey, 20, `أتممت مهمة "${String(t.title)}"`);
      }
    } else if (isDoneInPlan && existing.status !== 'completed') {
      db.prepare("UPDATE quest_board_missions SET status = 'completed', completed_at = datetime('now') WHERE id = ?").run(
        existing.id
      );
      awardQuestRewardTx(userId, {
        xp: xpReward,
        gems: gemsReward,
        eventType: 'mission_completed',
        titleAr: `إتمام مهمة خطة: ${String(t.title)}`,
        titleEn: `Completed Study Plan task: ${String(t.title)}`,
        sourceRef: `My Study Plan #${taskId}`,
        pointSourceType: 'quest_board_mission',
        pointSourceId: existing.id,
      });
      addSkillEvidenceTx(userId, skillKey, 20, `أتممت مهمة "${String(t.title)}"`);
    }
  }

  // 2. Sync Weekly Study Milestone Mission from real completed tasks this week
  const completedTasksTotal = (
    db.prepare("SELECT COUNT(*) as c FROM tasks WHERE user_id = ? AND status = 'completed' AND task_type != 'break'").get(userId) as {
      c: number;
    }
  ).c;
  const weeklyTarget = 3;
  const weeklyKey = `weekly_milestone_tasks_3`;
  const existingWeekly = missionMap.get(weeklyKey) as { id: number; status: string } | undefined;
  const weeklyDone = completedTasksTotal >= weeklyTarget;

  if (!existingWeekly) {
    db.prepare(`
      INSERT INTO quest_board_missions (
        user_id, mission_key, category, mission_kind, title, description, objective, why_suggested,
        source_type, source_label, difficulty, estimated_minutes, xp_reward, gems_reward, skill_key, status, completed_at
      ) VALUES (?, ?, 'weekly', 'task', ?, ?, ?, ?, 'study_plan', 'خطتي الدراسية', 'medium', 45, 90, 25, 'time_management', ?, ?)
    `).run(
      userId,
      weeklyKey,
      'إتمام 3 مهام مذاكرة حقيقية من خطتك',
      `أكملت حتى الآن ${Math.min(completedTasksTotal, weeklyTarget)} من ${weeklyTarget} مهام دراسية حقيقية.`,
      'الحفاظ على الانتظام في تنفيذ جدول المذاكرة.',
      'تحدي أسبوعي مبني على عدد المهام المكتملة فعلياً في جدولك.',
      weeklyDone ? 'completed' : 'available',
      weeklyDone ? new Date().toISOString() : null
    );
    if (weeklyDone) {
      awardQuestRewardTx(userId, {
        xp: 90,
        gems: 25,
        eventType: 'mission_completed',
        titleAr: 'إتمام التحدي الأسبوعي للمذاكرة (3 مهام)',
        titleEn: 'Weekly Study Milestone (3 Tasks)',
        sourceRef: 'My Study Plan Weekly',
        pointSourceType: 'quest_weekly',
      });
      addSkillEvidenceTx(userId, 'time_management', 25, 'أتممت 3 مهام حقيقية في خطتك');
    }
  } else {
    db.prepare('UPDATE quest_board_missions SET description = ? WHERE id = ?').run(
      `أكملت حتى الآن ${Math.min(completedTasksTotal, weeklyTarget)} من ${weeklyTarget} مهام دراسية حقيقية.`,
      existingWeekly.id
    );
    if (weeklyDone && existingWeekly.status !== 'completed') {
      db.prepare("UPDATE quest_board_missions SET status = 'completed', completed_at = datetime('now') WHERE id = ?").run(
        existingWeekly.id
      );
      awardQuestRewardTx(userId, {
        xp: 90,
        gems: 25,
        eventType: 'mission_completed',
        titleAr: 'إتمام التحدي الأسبوعي للمذاكرة (3 مهام)',
        titleEn: 'Weekly Study Milestone (3 Tasks)',
        sourceRef: 'My Study Plan Weekly',
        pointSourceType: 'quest_weekly',
      });
      addSkillEvidenceTx(userId, 'time_management', 25, 'أتممت 3 مهام حقيقية في خطتك');
    }
  }

  // 3. Sync real saved AI Assistant Summaries & Focus Sessions
  const recentSummaries = db
    .prepare(`
      SELECT ls.id, ls.lesson_title, ls.subject_id, ls.material_id, s.name_ar as subject_name_ar, s.name as subject_name
      FROM lesson_summaries ls
      LEFT JOIN subjects s ON s.id = ls.subject_id
      WHERE ls.user_id = ?
      ORDER BY ls.id DESC LIMIT 3
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const focusDoneSummaryIds = new Set(
    (
      db
        .prepare("SELECT DISTINCT summary_id FROM focus_sessions WHERE user_id = ? AND status = 'completed' AND summary_id IS NOT NULL")
        .all(userId) as Array<{ summary_id: number }>
    ).map((r) => Number(r.summary_id))
  );

  for (const sm of recentSummaries) {
    const sumId = Number(sm.id);
    const mKey = `review_summary_${sumId}`;
    const existing = missionMap.get(mKey) as { id: number; status: string } | undefined;

    const focusDone = focusDoneSummaryIds.has(sumId);

    if (!existing) {
      db.prepare(`
        INSERT INTO quest_board_missions (
          user_id, mission_key, category, mission_kind, title, description, objective, why_suggested,
          source_type, source_id, source_label, subject_id, difficulty, estimated_minutes,
          xp_reward, gems_reward, skill_key, status, completed_at
        ) VALUES (?, ?, 'daily', 'task', ?, ?, ?, ?, 'ai_assistant', ?, ?, ?, 'easy', 10, 45, 12, 'memory_recall', ?, ?)
      `).run(
        userId,
        mKey,
        `مراجعة ملخص: ${String(sm.lesson_title)}`,
        'راجع الملخص المحفوظ أو استرجع نقاطه في Focus Mode لتثبيت الدرس.',
        `استرجاع وتثبيت "${String(sm.lesson_title)}".`,
        'المهمة دي اتقترحت لأنك ذاكرت الدرس ده في AI Assistant وحفظت ملخصه.',
        sumId,
        `AI Assistant · ${String(sm.lesson_title)}`,
        sm.subject_id || null,
        focusDone ? 'completed' : 'available',
        focusDone ? new Date().toISOString() : null
      );
      if (focusDone) {
        awardQuestRewardTx(userId, {
          xp: 45,
          gems: 12,
          eventType: 'mission_completed',
          titleAr: `مراجعة ملخص: ${String(sm.lesson_title)}`,
          titleEn: `Reviewed summary: ${String(sm.lesson_title)}`,
          sourceRef: `AI Assistant Summary #${sumId}`,
          pointSourceType: 'quest_summary',
          pointSourceId: sumId,
        });
        addSkillEvidenceTx(userId, 'memory_recall', 20, `أنهيت استرجاع "${String(sm.lesson_title)}"`);
      }
    } else if (focusDone && existing.status !== 'completed') {
      db.prepare("UPDATE quest_board_missions SET status = 'completed', completed_at = datetime('now') WHERE id = ?").run(
        existing.id
      );
      awardQuestRewardTx(userId, {
        xp: 45,
        gems: 12,
        eventType: 'mission_completed',
        titleAr: `مراجعة ملخص: ${String(sm.lesson_title)}`,
        titleEn: `Reviewed summary: ${String(sm.lesson_title)}`,
        sourceRef: `AI Assistant Summary #${sumId}`,
        pointSourceType: 'quest_summary',
        pointSourceId: existing.id,
      });
      addSkillEvidenceTx(userId, 'memory_recall', 20, `أنهيت استرجاع "${String(sm.lesson_title)}"`);
    }
  }

  // 4. Sync real Focus Mode completions into Focus & Concentration skill (idempotently by activity log check)
  const completedFocus = db
    .prepare("SELECT id, lesson_title FROM focus_sessions WHERE user_id = ? AND status = 'completed' ORDER BY id DESC LIMIT 5")
    .all(userId) as Array<{ id: number; lesson_title: string }>;
  for (const fsRow of completedFocus) {
    const refTag = `Focus Mode #${fsRow.id}`;
    if (!loggedRefSet.has(refTag)) {
      loggedRefSet.add(refTag);
      awardQuestRewardTx(userId, {
        xp: 35,
        gems: 10,
        eventType: 'mission_completed',
        titleAr: `جلسة تركيز مكتملة: ${fsRow.lesson_title}`,
        titleEn: `Focus Mode mastered: ${fsRow.lesson_title}`,
        sourceRef: refTag,
        pointSourceType: 'quest_focus',
        pointSourceId: fsRow.id,
      });
      addSkillEvidenceTx(userId, 'focus_concentration', 25, `أنهيت Focus Mode لـ "${fsRow.lesson_title}"`);
      addSkillEvidenceTx(userId, 'memory_recall', 15, `استرجاع نشط: "${fsRow.lesson_title}"`);
    }
  }

  // 5. Sync real completed Quizzes & Weaknesses
  const recentQuizzes = db
    .prepare(`
      SELECT qa.id as attempt_id, qa.percentage, q.id as quiz_id, q.title, q.subject_id, q.topic_name
      FROM quiz_attempts qa
      JOIN quizzes q ON q.id = qa.quiz_id
      WHERE qa.user_id = ? AND COALESCE(qa.attempt_status, 'completed') = 'completed'
      ORDER BY qa.id DESC LIMIT 4
    `)
    .all(userId) as Array<{
    attempt_id: number;
    percentage: number;
    quiz_id: number;
    title: string;
    subject_id: number | null;
    topic_name: string;
  }>;

  const improvedQuizIds = new Set(
    (
      db
        .prepare(
          "SELECT DISTINCT quiz_id FROM quiz_attempts WHERE user_id = ? AND percentage >= 80 AND COALESCE(attempt_status, 'completed') = 'completed'"
        )
        .all(userId) as Array<{ quiz_id: number }>
    ).map((r) => Number(r.quiz_id))
  );

  for (const qa of recentQuizzes) {
    const refTag = `Quiz Attempt #${qa.attempt_id}`;
    if (!loggedRefSet.has(refTag)) {
      loggedRefSet.add(refTag);
      const bonusXp = qa.percentage >= 75 ? 40 : 20;
      const bonusGems = qa.percentage >= 75 ? 12 : 5;
      awardQuestRewardTx(userId, {
        xp: bonusXp,
        gems: bonusGems,
        eventType: 'challenge_passed',
        titleAr: `نتيجة كويز (${Math.round(qa.percentage)}%): ${qa.title}`,
        titleEn: `Quiz scored (${Math.round(qa.percentage)}%): ${qa.title}`,
        sourceRef: refTag,
        pointSourceType: 'quest_quiz_evidence',
        pointSourceId: qa.attempt_id,
      });
      if (qa.percentage >= 60) {
        addSkillEvidenceTx(userId, 'analytical_skills', 20, `أداء ${Math.round(qa.percentage)}% في "${qa.title}"`);
        addSkillEvidenceTx(userId, 'critical_thinking', 15, `تقييم "${qa.title}"`);
      }
    }

    // If student got < 80% on this quiz, ensure a Practice Quiz Mission exists for improving it
    if (qa.percentage < 80) {
      const improveKey = `improve_quiz_${qa.quiz_id}`;
      const existingImp = missionMap.get(improveKey) as { id: number; status: string } | undefined;
      const laterBetter = improvedQuizIds.has(Number(qa.quiz_id));

      if (!existingImp) {
        db.prepare(`
          INSERT INTO quest_board_missions (
            user_id, mission_key, category, mission_kind, title, description, objective, why_suggested,
            source_type, source_id, source_label, subject_id, difficulty, estimated_minutes,
            xp_reward, gems_reward, skill_key, status
          ) VALUES (?, ?, 'weekly', 'task', ?, ?, ?, ?, 'quizzes', ?, ?, ?, 'medium', 15, 65, 18, 'analytical_skills', ?)
        `).run(
          userId,
          improveKey,
          `حسّن نتيجتك في: ${qa.title}`,
          `نتيجتك الحالية ${Math.round(qa.percentage)}%. راجع أخطاءك وحقق 80%+ في Quizzes.`,
          'تحويل الأخطاء السابقة لفهم متقن.',
          'المهمة دي اتقترحت لأن نتيجتك في الاختبار ده محتاجة شوية تدريب إضافي.',
          qa.quiz_id,
          `Quizzes · ${qa.title}`,
          qa.subject_id || null,
          laterBetter ? 'completed' : 'available'
        );
      } else if (laterBetter && existingImp.status !== 'completed') {
        db.prepare("UPDATE quest_board_missions SET status = 'completed', completed_at = datetime('now') WHERE id = ?").run(
          existingImp.id
        );
        awardQuestRewardTx(userId, {
          xp: 65,
          gems: 18,
          eventType: 'mission_completed',
          titleAr: `تحسين نتيجة كويز: ${qa.title}`,
          titleEn: `Improved quiz mastery: ${qa.title}`,
          sourceRef: `Quiz Mastery #${qa.quiz_id}`,
          pointSourceType: 'quest_quiz_improve',
          pointSourceId: existingImp.id,
        });
      }
    }
  }

  // 6. Seed 1 verified Knowledge Challenge directly from ready موادي الدراسية if none created yet and ready material has chunks
  const readyChallengeCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM quest_board_missions WHERE user_id = ? AND mission_kind = 'knowledge_challenge'")
      .get(userId) as { c: number }
  ).c;

  if (readyChallengeCount === 0) {
    const readyMat = db
      .prepare(`
        SELECT m.id, m.title, m.subject_id
        FROM materials m
        WHERE m.user_id = ? AND COALESCE(m.is_deleted, 0) = 0 AND m.status = 'ready'
          AND EXISTS (SELECT 1 FROM material_chunks mc WHERE mc.material_id = m.id)
        ORDER BY m.id DESC LIMIT 1
      `)
      .get(userId) as { id: number; title: string; subject_id: number | null } | undefined;

    if (readyMat) {
      const mKey = `material_review_task_${readyMat.id}`;
      db.prepare(`
        INSERT OR IGNORE INTO quest_board_missions (
          user_id, mission_key, category, mission_kind, title, description, objective, why_suggested,
          source_type, source_id, source_label, subject_id, difficulty, estimated_minutes,
          xp_reward, gems_reward, skill_key, status
        ) VALUES (?, ?, 'special', 'task', ?, ?, ?, ?, 'materials', ?, ?, ?, 'medium', 20, 55, 15, 'reading_comprehension', 'available')
      `).run(
        userId,
        mKey,
        `مراجعة ملف: ${readyMat.title}`,
        'افتح الملف من مكتبتك أو أنشئ منه تحدي معرفي موثق لاختبار فهمك.',
        `فهم وتطبيق محتوى "${readyMat.title}".`,
        'المهمة دي اتقترحت لأن الملف ده جاهز ومرفوع في موادي الدراسية بتاعك.',
        readyMat.id,
        `موادي الدراسية · ${readyMat.title}`,
        readyMat.subject_id || null
      );
    }
  }

  // 6b. Applied Technology missions: first ones are quick wins, each verified from real data.
  const atsProfile = db
    .prepare("SELECT es.code as system_code FROM student_profiles sp LEFT JOIN educational_systems es ON es.id = sp.educational_system_id WHERE sp.user_id = ?")
    .get(userId) as { system_code?: string } | undefined;
  if (atsProfile?.system_code === 'applied_tech') {
    const atsMissions: Array<[string, string, string, string, string, number, number, number]> = [
      ['ats_start_competency', 'ابدأ أول جدارة عملية', 'في «مساحة التخصص» افتح «سجل الجدارات» واضغط على حالة أي جدارة لتبقى «قيد التدريب».', 'الجدارات هي أساس تقييمك العملي.', 'easy', 3, 30, 10],
      ['ats_training_log', 'سجّل أول يوم تدريب', 'في «مساحة التخصص» سجّل اسم المصنع أو الورشة وساعات التدريب وما طبقته.', 'توثيق التدريب بيتحسب في تقاريرك.', 'easy', 5, 40, 12],
      ['ats_specialty_challenge', 'حل تحدي تخصصك', 'افتح «مركز المذاكرة» ثم «التحديات» وحل التحدي الفني الخاص بتخصصك.', 'أسئلة جاهزة على أساسيات تخصصك.', 'medium', 8, 60, 15],
      ['ats_master_competency', 'أتقن جدارة وثبّت دليلها', 'نفّذ مهارة عملية وغيّر حالتها لـ «مُتقَنة» مع كتابة دليل التنفيذ.', 'أول جدارة متقنة بتفتح لك مكافأة خبرة.', 'medium', 20, 80, 20],
    ];
    const insAts = db.prepare(`
      INSERT OR IGNORE INTO quest_board_missions (
        user_id, mission_key, category, mission_kind, title, description, objective, why_suggested,
        source_type, source_id, source_label, subject_id, difficulty, estimated_minutes,
        xp_reward, gems_reward, skill_key, status
      ) VALUES (?, ?, 'special', 'task', ?, ?, ?, ?, 'ats', NULL, 'مساحة التخصص', NULL, ?, ?, ?, ?, 'problem_solving', 'available')
    `);
    for (const [key, title, desc, why, diff, mins, xp, gems] of [...atsMissions].reverse()) {
      insAts.run(userId, key, title, desc, title, why, diff, mins, xp, gems);
    }
  }

  // 7. Evaluate Stages & Worlds Unlocks (anti-XP-only mastery: uses verified completed missions + level + knowledge checks + skills)
  evaluateStagesAndBadges(userId);
  });
  syncTx();
}

function evaluateStagesAndBadges(userId: number): void {
  const profile = getOrCreateQuestProfile(userId);
  const currentLevel = Number(profile.level || 1);

  const completedMissionsCount = (
    db.prepare("SELECT COUNT(*) as c FROM quest_board_missions WHERE user_id = ? AND status = 'completed'").get(userId) as {
      c: number;
    }
  ).c;
  const legacyCompletedCount = (
    db.prepare("SELECT COUNT(*) as c FROM quest_missions WHERE user_id = ? AND status = 'completed'").get(userId) as {
      c: number;
    }
  ).c;
  const verifiedTotalCompleted = completedMissionsCount + legacyCompletedCount;

  const knowledgeChecksPassed = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM quest_board_missions WHERE user_id = ? AND mission_kind = 'knowledge_challenge' AND status = 'completed'"
      )
      .get(userId) as { c: number }
  ).c;
  const quizAttemptsPassed = (
    db
      .prepare("SELECT COUNT(*) as c FROM quiz_attempts WHERE user_id = ? AND percentage >= 60 AND COALESCE(attempt_status,'completed')='completed'")
      .get(userId) as { c: number }
  ).c;
  const hasKnowledgeProof = knowledgeChecksPassed + quizAttemptsPassed >= 1;

  const skillRows = db.prepare('SELECT * FROM quest_skills WHERE user_id = ?').all(userId) as Array<{
    skill_key: string;
    level: number;
    xp: number;
    evidence_count: number;
  }>;
  const skillsAtLevel2 = skillRows.filter((s) => s.level >= 2 || s.xp >= 40).length;

  let prevStageCompleted = true;
  let latestAvailableWorld = 1;
  let latestAvailableStage = 1;

  for (const world of QUEST_WORLDS) {
    for (const st of world.stages) {
      const existingRow = db
        .prepare('SELECT * FROM quest_stage_progress WHERE user_id = ? AND stage_id = ?')
        .get(userId, st.stageId) as { id: number; status: string } | undefined;

      const meetsMissions = verifiedTotalCompleted >= st.minMissionsCompleted;
      const meetsLevel = currentLevel >= st.minLevel;
      const meetsKnowledge = !st.requiresKnowledgeCheck || hasKnowledgeProof;
      const meetsSkills = !st.requiresSkillAvgLevel || skillsAtLevel2 >= 3;

      let nextStatus: 'locked' | 'available' | 'completed' = 'locked';
      let progressPct = 0;

      if (prevStageCompleted && meetsMissions && meetsLevel && meetsKnowledge && meetsSkills) {
        nextStatus = 'completed';
        progressPct = 100;
      } else if (prevStageCompleted && meetsLevel && (!st.requiresSkillAvgLevel || skillsAtLevel2 >= 1)) {
        nextStatus = 'available';
        progressPct = Math.min(90, Math.round((verifiedTotalCompleted / Math.max(1, st.minMissionsCompleted)) * 100));
      } else {
        nextStatus = 'locked';
        progressPct = 0;
      }

      if (existingRow) {
        const wasCompleted = existingRow.status === 'completed';
        db.prepare(
          "UPDATE quest_stage_progress SET status = ?, progress_percent = ?, completed_at = CASE WHEN ? = 'completed' AND completed_at IS NULL THEN datetime('now') ELSE completed_at END WHERE id = ?"
        ).run(nextStatus, progressPct, nextStatus, existingRow.id);

        if (!wasCompleted && nextStatus === 'completed') {
          awardQuestRewardTx(userId, {
            xp: st.rewardXp,
            gems: st.rewardGems,
            eventType: 'stage_unlocked',
            titleAr: `عاش! فتحت وأنهيت مرحلة "${st.titleAr}"`,
            titleEn: `Stage conquered: ${st.titleEn}`,
            sourceRef: `World ${world.id} · Stage ${st.stageId}`,
            pointSourceType: 'quest_stage',
            pointSourceId: st.stageId,
          });
        }
      }

      if (nextStatus === 'available' || nextStatus === 'completed') {
        latestAvailableWorld = world.id;
        latestAvailableStage = st.stageId;
      }

      prevStageCompleted = nextStatus === 'completed';
    }
  }

  db.prepare('UPDATE quest_profiles SET current_world_id = ?, current_stage_id = ? WHERE user_id = ?').run(
    latestAvailableWorld,
    latestAvailableStage,
    userId
  );

  // Evaluate Smart Quest Badges strictly from verified DB evidence
  if (verifiedTotalCompleted >= 1) {
    tryUnlockAchievement(
      userId,
      'quest_first_mission',
      'First Mission Completed',
      'أول مهمة مكتملة',
      'Completed your first verified Smart Quest mission.',
      'أنهيت أول مهمة حقيقية في Smart Quest.',
      30
    );
  }

  const world1StagesDone = (
    db
      .prepare("SELECT COUNT(*) as c FROM quest_stage_progress WHERE user_id = ? AND world_id = 1 AND status = 'completed'")
      .get(userId) as { c: number }
  ).c;
  if (world1StagesDone >= 3) {
    tryUnlockAchievement(
      userId,
      'quest_first_world',
      'First World Completed',
      'بطل العالم الأول',
      'Cleared all 3 stages of The Learning Forest.',
      'اجتزت جميع مراحل عالم الغابة بنجاح.',
      75
    );
  }

  const streakRow = db.prepare('SELECT current_streak FROM streaks WHERE user_id = ?').get(userId) as
    | { current_streak: number }
    | undefined;
  if ((streakRow?.current_streak || 0) >= 3) {
    tryUnlockAchievement(
      userId,
      'quest_consistent_learner',
      'Consistent Learner',
      'متعلم منتظم',
      'Studied consistently across a 3+ day streak.',
      'حافظت على استمرارية المذاكرة لـ 3 أيام متتالية.',
      50
    );
  }

  if (knowledgeChecksPassed >= 2) {
    tryUnlockAchievement(
      userId,
      'quest_problem_solver',
      'Problem Solver',
      'حلّال التحديات',
      'Passed 2+ verified Knowledge Challenges.',
      'نجحت في تحديين معرفيين موثقين.',
      60
    );
  }

  const memCount = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM focus_sessions WHERE user_id = ? AND status = 'completed'"
      )
      .get(userId) as { c: number }
  ).c;
  if (memCount >= 2) {
    tryUnlockAchievement(
      userId,
      'quest_memory_progress',
      'Memory Progress',
      'ذاكرة قوية',
      'Built verified evidence in Memory & Recall.',
      'طوّرت مهارة الذاكرة والاسترجاع عبر الاستدعاء النشط.',
      50
    );
  }

  const highQuiz = db
    .prepare("SELECT id FROM quiz_attempts WHERE user_id = ? AND percentage >= 75 AND COALESCE(attempt_status,'completed')='completed' LIMIT 1")
    .get(userId);
  if (highQuiz) {
    tryUnlockAchievement(
      userId,
      'quest_quiz_improvement',
      'Quiz Improvement',
      'تطور في الاختبارات',
      'Achieved 75%+ on a verified quiz.',
      'حققت 75% أو أكثر في اختبار فعلي.',
      60
    );
  }
}

// =========================================================================
// BUILD FULL OVERVIEW PAYLOAD
// =========================================================================
function buildQuestOverview(userId: number, bypassCache = false) {
  if (!bypassCache) {
    const cached = getCachedQuestOverview<Record<string, unknown>>(userId);
    if (cached) return cached;
  }
  syncQuestBoardAndProgress(userId, bypassCache);

  const profileRow = db.prepare('SELECT * FROM quest_profiles WHERE user_id = ?').get(userId) as Record<string, unknown>;
  const levelStats = computeLevelFromXp(Number(profileRow.total_xp || 0));

  const stageRows = db
    .prepare('SELECT * FROM quest_stage_progress WHERE user_id = ? ORDER BY stage_id ASC')
    .all(userId) as Array<{ world_id: number; stage_id: number; status: string; progress_percent: number; completed_at: string | null }>;
  const stageMap = new Map(stageRows.map((s) => [s.stage_id, s]));

  const worlds = QUEST_WORLDS.map((w, idx) => {
    const stages = w.stages.map((st) => {
      const prog = stageMap.get(st.stageId);
      const status = (prog?.status || (st.stageId === 1 ? 'available' : 'locked')) as 'locked' | 'available' | 'completed';

      const missingReasonsAr: string[] = [];
      const missingReasonsEn: string[] = [];
      if (status === 'locked') {
        if (idx > 0) {
          missingReasonsAr.push(`مطلوب: إكمال ${QUEST_WORLDS[idx - 1].titleAr}`);
          missingReasonsEn.push(`Requires completing World ${idx}`);
        }
        if (levelStats.level < st.minLevel) {
          missingReasonsAr.push(`الوصول للمستوى ${st.minLevel}`);
          missingReasonsEn.push(`Reach Level ${st.minLevel}`);
        }
        if (st.requiresKnowledgeCheck) {
          missingReasonsAr.push('اجتياز تحدي معرفي أو اختبار موثق');
          missingReasonsEn.push('Pass a verified Knowledge Challenge or Quiz');
        }
        if (st.requiresSkillAvgLevel) {
          missingReasonsAr.push('تطوير 3 مهارات للمستوى 2+');
          missingReasonsEn.push('Develop 3 skills to Level 2+');
        }
      }

      return {
        ...st,
        status,
        progressPercent: prog?.progress_percent || 0,
        completedAt: prog?.completed_at || null,
        unlockHintAr: missingReasonsAr.join(' · ') || `أكمل ${st.minMissionsCompleted} مهام موثقة لفتح المرحلة`,
        unlockHintEn: missingReasonsEn.join(' · ') || `Complete ${st.minMissionsCompleted} verified missions to unlock`,
      };
    });

    const completedCount = stages.filter((s) => s.status === 'completed').length;
    const anyAvailable = stages.some((s) => s.status === 'available');
    const worldStatus: 'completed' | 'available' | 'locked' =
      completedCount === stages.length ? 'completed' : anyAvailable || completedCount > 0 ? 'available' : 'locked';

    return {
      ...w,
      status: worldStatus,
      completedStages: completedCount,
      totalStages: stages.length,
      unlockRequirementAr:
        worldStatus === 'locked'
          ? idx === 1
            ? 'مطلوب: إكمال عالم الغابة + المستوى 2'
            : idx === 2
              ? 'مطلوب: إكمال عالم الجبال + المستوى 3'
              : 'مطلوب: إكمال عالم المحيط + المستوى 4'
          : '',
      unlockRequirementEn:
        worldStatus === 'locked'
          ? `Requires completing World ${idx} & Level ${idx + 1}`
          : '',
      stages,
    };
  });

  const missions = db
    .prepare(`
      SELECT qbm.*, s.name as subject_name, s.name_ar as subject_name_ar
      FROM quest_board_missions qbm
      LEFT JOIN subjects s ON s.id = qbm.subject_id
      WHERE qbm.user_id = ?
      ORDER BY CASE WHEN qbm.status = 'available' THEN 0 ELSE 1 END, qbm.id DESC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const questLang = (
    db.prepare('SELECT preferred_language FROM student_profiles WHERE user_id = ?').get(userId) as { preferred_language?: string } | undefined
  )?.preferred_language;
  const localizeMission = (m: Record<string, unknown>): Record<string, unknown> => {
    if (questLang !== 'en') {
      const tr = (v: unknown) =>
        typeof v === 'string'
          ? v.replace(/My Study Plan/g, 'خطتي الدراسية').replace(/My Materials/g, 'موادي الدراسية').replace(/AI Assistant/g, 'المساعد الذكي')
          : v;
      m = { ...m, source_label: tr(m.source_label), title: tr(m.title), description: tr(m.description) };
    }
    if (questLang !== 'en' || m.mission_key !== 'weekly_milestone_tasks_3') return m;
    const done = String(m.description || '').match(/(\d+)\s+\S+\s+(\d+)/);
    return {
      ...m,
      title: 'Complete 3 real study tasks from your plan',
      description: done ? `You have completed ${done[1]} of ${done[2]} real study tasks so far.` : 'Complete 3 real study tasks.',
      objective: 'Stay consistent with your study schedule.',
      why_suggested: 'A weekly challenge based on the tasks you really finished in your plan.',
      source_label: 'خطتي الدراسية',
    };
  };

  const formattedMissions = missions.map(localizeMission).map((m) => {
    let parsedQuestions: QuestChallengeQuestion[] = [];
    try {
      parsedQuestions = JSON.parse(String(m.challenge_questions_json || '[]')) as QuestChallengeQuestion[];
    } catch {
      parsedQuestions = [];
    }
    return {
      ...m,
      status: String(m.status || 'available'),
      questions: parsedQuestions,
    };
  });

  const skillsDb = db.prepare('SELECT * FROM quest_skills WHERE user_id = ?').all(userId) as Array<{
    skill_key: string;
    level: number;
    xp: number;
    evidence_count: number;
    last_evidence_note: string;
    updated_at: string;
  }>;
  const skillMap = new Map(skillsDb.map((s) => [s.skill_key, s]));
  const skills = QUEST_SKILLS_CATALOG.map((cat) => {
    const sRow = skillMap.get(cat.key);
    const xpVal = Number(sRow?.xp || 0);
    return {
      ...cat,
      level: Number(sRow?.level || 1),
      xp: xpVal,
      xpIntoLevel: xpVal % 100,
      evidenceCount: Number(sRow?.evidence_count || 0),
      lastEvidenceNote: sRow?.last_evidence_note || '',
    };
  });

  const ownedRows = db.prepare('SELECT item_key, purchased_at FROM quest_inventory WHERE user_id = ?').all(userId) as Array<{
    item_key: string;
    purchased_at: string;
  }>;
  const ownedSet = new Set(ownedRows.map((o) => o.item_key));
  const shopItems = QUEST_SHOP_ITEMS.map((item) => ({
    ...item,
    owned: ownedSet.has(item.key),
    equipped:
      profileRow.equipped_outfit === item.key ||
      profileRow.equipped_accessory === item.key ||
      profileRow.equipped_effect === item.key ||
      profileRow.equipped_decoration === item.key,
  }));

  const unlockedBadges = db.prepare('SELECT * FROM achievements WHERE user_id = ?').all(userId) as Array<{
    code: string;
    unlocked_at: string;
  }>;
  const badgeMap = new Map(unlockedBadges.map((b) => [b.code, b.unlocked_at]));
  const badges = QUEST_BADGES_CATALOG.map((b) => ({
    ...b,
    earned: badgeMap.has(b.code),
    unlockedAt: badgeMap.get(b.code) || null,
  }));

  const legacyQuests = db
    .prepare(`
      SELECT sq.*, s.name as subject_name, s.name_ar as subject_name_ar
      FROM smart_quests sq
      LEFT JOIN subjects s ON s.id = sq.subject_id
      WHERE sq.user_id = ?
      ORDER BY sq.id DESC
    `)
    .all(userId) as Array<Record<string, unknown>>;
  const allLegacyMissions = db
    .prepare('SELECT * FROM quest_missions WHERE user_id = ? ORDER BY step_order ASC')
    .all(userId) as Array<Record<string, unknown>>;
  const legacyMissionMap = new Map<number, Array<Record<string, unknown>>>();
  for (const m of allLegacyMissions) {
    const qid = Number(m.quest_id);
    const list = legacyMissionMap.get(qid);
    if (list) list.push(m);
    else legacyMissionMap.set(qid, [m]);
  }
  const enrichedLegacy = legacyQuests.map((q) => ({
    ...q,
    missions: legacyMissionMap.get(Number(q.id)) || [],
  }));

  const activityLog = db
    .prepare('SELECT * FROM quest_activity_log WHERE user_id = ? ORDER BY id DESC LIMIT 15')
    .all(userId);

  const eligibleSources = {
    materials: db
      .prepare(`
        SELECT m.id, m.title, m.subject_id, s.name_ar as subject_name_ar, s.name as subject_name
        FROM materials m
        LEFT JOIN subjects s ON s.id = m.subject_id
        WHERE m.user_id = ? AND COALESCE(m.is_deleted, 0) = 0 AND m.status = 'ready'
          AND EXISTS (SELECT 1 FROM material_chunks mc WHERE mc.material_id = m.id)
        ORDER BY m.id DESC LIMIT 12
      `)
      .all(userId),
    summaries: db
      .prepare(`
        SELECT ls.id, ls.lesson_title, ls.subject_id, s.name_ar as subject_name_ar
        FROM lesson_summaries ls
        LEFT JOIN subjects s ON s.id = ls.subject_id
        WHERE ls.user_id = ?
        ORDER BY ls.id DESC LIMIT 8
      `)
      .all(userId),
    hasQuizMistakes: Boolean(
      db
        .prepare("SELECT 1 FROM quiz_answers qans JOIN quiz_attempts qa ON qa.id = qans.attempt_id WHERE qa.user_id = ? AND qans.is_correct = 0 LIMIT 1")
        .get(userId)
    ),
  };

  const completedStagesTotal = worlds.reduce((acc, w) => acc + w.completedStages, 0);
  const completedMissionsTotal = formattedMissions.filter((m) => m.status === 'completed').length;
  const availableMission = formattedMissions.find((m) => m.status === 'available') || null;

  // Next reward preview milestone
  const nextLockedStage = worlds.flatMap((w) => w.stages).find((st) => st.status !== 'completed') || null;

  const overviewPayload = {
    profile: {
      selectedCharacter: String(profileRow.selected_character || 'explorer'),
      totalXp: Number(profileRow.total_xp || 0),
      level: levelStats.level,
      xpIntoLevel: levelStats.xpIntoLevel,
      xpNeededForNext: levelStats.xpNeededForNext,
      gems: Number(profileRow.gems || 0),
      equippedOutfit: String(profileRow.equipped_outfit || 'default'),
      equippedAccessory: String(profileRow.equipped_accessory || 'none'),
      equippedEffect: String(profileRow.equipped_effect || 'none'),
      equippedDecoration: String(profileRow.equipped_decoration || 'none'),
      currentWorldId: Number(profileRow.current_world_id || 1),
      currentStageId: Number(profileRow.current_stage_id || 1),
    },
    worlds,
    characters: QUEST_CHARACTERS,
    skills,
    missions: formattedMissions,
    nextMission: availableMission,
    nextRewardPreview: nextLockedStage
      ? {
          gemsReward: nextLockedStage.rewardGems,
          xpReward: nextLockedStage.rewardXp,
          stageTitleAr: nextLockedStage.titleAr,
          stageTitleEn: nextLockedStage.titleEn,
          progressPercent: nextLockedStage.progressPercent,
        }
      : {
          gemsReward: 50,
          xpReward: 150,
          stageTitleAr: 'تحدي التميز المستمر',
          stageTitleEn: 'Continuous Mastery',
          progressPercent: 100,
        },
    shopItems,
    badges,
    activityLog,
    legacyQuests: enrichedLegacy,
    eligibleSources,
    summary: {
      worldsUnlocked: worlds.filter((w) => w.status !== 'locked').length,
      totalWorlds: worlds.length,
      completedStages: completedStagesTotal,
      totalStages: 12,
      completedMissions: completedMissionsTotal,
      earnedBadges: badges.filter((b) => b.earned).length,
      totalBadges: badges.length,
    },
    aiConfigured: isAiConfigured(),
  };

  setCachedQuestOverview(userId, overviewPayload);
  return overviewPayload;
}

// =========================================================================
// ENDPOINTS
// =========================================================================

questRouter.get('/quest/overview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const bypassCache = req.query.refresh === '1' || req.query.refresh === 'true';
  const overview = buildQuestOverview(req.user!.id, bypassCache);
  res.json(overview);
});

questRouter.patch('/quest/character', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const charId = sanitizeText(req.body?.characterId, 40);
  if (!QUEST_CHARACTERS.some((c) => c.id === charId)) {
    res.status(400).json({ error: 'Invalid character selection.', errorAr: 'الشخصية المختارة غير صالحة.' });
    return;
  }
  getOrCreateQuestProfile(userId);
  db.prepare("UPDATE quest_profiles SET selected_character = ?, updated_at = datetime('now') WHERE user_id = ?").run(
    charId,
    userId
  );
  invalidateQuestCache(userId);
  res.json({ overview: buildQuestOverview(userId, true) });
});

questRouter.post(
  '/quest/board/generate-challenge',
  requireAuth,
  rateLimit('ai', 12, 60_000),
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    try {
      const userId = req.user!.id;
      const language = req.body?.language === 'en' ? 'en' : 'ar';
      const sourceKind = (['material', 'ai_summary', 'quiz_weakness'].includes(req.body?.sourceKind)
        ? req.body.sourceKind
        : 'material') as 'material' | 'ai_summary' | 'quiz_weakness';
      const sourceId = req.body?.sourceId ? Number(req.body.sourceId) : null;
      const skillKey = QUEST_SKILLS_CATALOG.some((s) => s.key === req.body?.skillKey)
        ? String(req.body.skillKey)
        : sourceKind === 'quiz_weakness'
          ? 'analytical_skills'
          : sourceKind === 'ai_summary'
            ? 'memory_recall'
            : 'reading_comprehension';

      let topicLabel = '';
      let subjectId: number | null = null;
      let materialChunks: QuestVerifiedSourceChunk[] = [];
      let summaryText = '';
      let weakMistakes: Array<{
        prompt: string;
        correctAnswer: string;
        topicTag: string;
        sourcePage: number | null;
        sourceMaterialId: number | null;
      }> = [];
      let whySuggested = '';
      let sourceLabel = '';
      let dbSourceType = 'materials';

      if (sourceKind === 'material') {
        const mat = sourceId
          ? (db
              .prepare("SELECT * FROM materials WHERE id = ? AND user_id = ? AND COALESCE(is_deleted, 0) = 0 AND status = 'ready'")
              .get(sourceId, userId) as Record<string, unknown> | undefined)
          : (db
              .prepare(`
                SELECT m.* FROM materials m
                WHERE m.user_id = ? AND COALESCE(m.is_deleted, 0) = 0 AND m.status = 'ready'
                  AND EXISTS (SELECT 1 FROM material_chunks mc WHERE mc.material_id = m.id)
                ORDER BY m.id DESC LIMIT 1
              `)
              .get(userId) as Record<string, unknown> | undefined);

        if (!mat) {
          res.status(422).json({
            error: 'No ready material with extracted text is available.',
            errorAr: 'مفيش ملف جاهز بمحتوى مقروء حالياً في موادي الدراسية. ارفع ملف جاهز الأول عشان نطلعلك تحدي موثق.',
          });
          return;
        }

        const chunks = db
          .prepare('SELECT page_number, content FROM material_chunks WHERE material_id = ? ORDER BY chunk_index ASC LIMIT 6')
          .all(Number(mat.id)) as Array<{ page_number: number; content: string }>;

        if (chunks.length === 0) {
          res.status(422).json({
            error: 'This file has no extracted text chunks yet.',
            errorAr: 'الملف ده لسه مفيهوش نص مستخرج كافي لتكوين تحدي موثق.',
          });
          return;
        }

        materialChunks = chunks.map((c) => ({
          materialId: Number(mat.id),
          materialTitle: String(mat.title),
          pageNumber: Number(c.page_number || 1),
          content: String(c.content || ''),
        }));
        topicLabel = String(mat.title);
        subjectId = mat.subject_id ? Number(mat.subject_id) : null;
        sourceLabel = `موادي الدراسية · ${topicLabel}`;
        whySuggested = 'التحدي ده مبني مباشرة على محتوى ملفك المرفوع في موادي الدراسية.';
        dbSourceType = 'materials';
      } else if (sourceKind === 'ai_summary') {
        const sm = sourceId
          ? (db
              .prepare('SELECT * FROM lesson_summaries WHERE id = ? AND user_id = ?')
              .get(sourceId, userId) as Record<string, unknown> | undefined)
          : (db
              .prepare('SELECT * FROM lesson_summaries WHERE user_id = ? ORDER BY id DESC LIMIT 1')
              .get(userId) as Record<string, unknown> | undefined);

        if (!sm) {
          res.status(422).json({
            error: 'No saved AI Assistant lesson summary available yet.',
            errorAr: 'مفيش ملخص درس محفوظ في AI Assistant لسه. ذاكر درس واحفظ ملخصه الأول.',
          });
          return;
        }
        topicLabel = String(sm.lesson_title);
        subjectId = sm.subject_id ? Number(sm.subject_id) : null;
        summaryText = `${sm.overview || ''}\n${sm.full_markdown || ''}`;
        sourceLabel = `AI Assistant · ${topicLabel}`;
        whySuggested = 'التحدي ده اتولد عشان تراجع وتثبت الدرس اللي ذاكرته في AI Assistant.';
        dbSourceType = 'ai_assistant';
      } else {
        const wrongRows = db
          .prepare(`
            SELECT qq.prompt, qq.correct_answer, qq.topic_tag, qq.source_page, qq.source_material_id, q.subject_id
            FROM quiz_answers qans
            JOIN quiz_questions qq ON qq.id = qans.question_id
            JOIN quiz_attempts qa ON qa.id = qans.attempt_id
            JOIN quizzes q ON q.id = qa.quiz_id
            WHERE qa.user_id = ? AND qans.is_correct = 0
            ORDER BY qans.id DESC LIMIT 5
          `)
          .all(userId) as Array<Record<string, unknown>>;

        if (wrongRows.length === 0) {
          res.status(422).json({
            error: 'No missed quiz concepts found yet.',
            errorAr: 'مفيش أخطاء سابقة متسجلة في Quizzes لسه. جرّب تحل كويز الأول أو اختار تحدي من ملفاتك.',
          });
          return;
        }
        weakMistakes = wrongRows.map((r) => ({
          prompt: String(r.prompt || ''),
          correctAnswer: String(r.correct_answer || ''),
          topicTag: String(r.topic_tag || ''),
          sourcePage: r.source_page ? Number(r.source_page) : null,
          sourceMaterialId: r.source_material_id ? Number(r.source_material_id) : null,
        }));
        topicLabel = Array.from(new Set(weakMistakes.map((m) => m.topicTag).filter(Boolean))).slice(0, 2).join(' · ') || 'مفاهيم تحتاج مراجعة';
        subjectId = wrongRows[0].subject_id ? Number(wrongRows[0].subject_id) : null;
        sourceLabel = `Quizzes · ${topicLabel}`;
        whySuggested = 'التحدي ده اتقترح عليك عشان تتدرب على نقاط أخطأت فيها في اختبار سابق.';
        dbSourceType = 'quizzes';
      }

      const generated = await generateVerifiedQuestChallenge({
        sourceKind,
        topicLabel,
        skillKey,
        difficulty: 'medium',
        language,
        materialChunks,
        summaryText,
        weakMistakes,
      });

      if (generated.insufficientContent || generated.questions.length === 0) {
        res.status(422).json({
          error: generated.insufficientReason || 'Insufficient verified content.',
          errorAr: generated.insufficientReason || 'المحتوى المتاح مش كافي لتوليد تحدي معرفي موثق.',
        });
        return;
      }

      const missionKey = `ai_challenge_${sourceKind}_${sourceId || 0}_${Date.now()}`;
      const info = db
        .prepare(`
          INSERT INTO quest_board_missions (
            user_id, mission_key, category, mission_kind, title, description, objective, why_suggested,
            source_type, source_id, source_page, source_label, subject_id, difficulty, estimated_minutes,
            xp_reward, gems_reward, skill_key, challenge_questions_json, status
          ) VALUES (?, ?, 'daily', 'knowledge_challenge', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'medium', 10, 65, 18, ?, ?, 'available')
        `)
        .run(
          userId,
          missionKey,
          generated.title,
          generated.description,
          generated.objective,
          whySuggested,
          dbSourceType,
          sourceId || null,
          generated.questions[0]?.source_page || null,
          sourceLabel,
          subjectId,
          skillKey,
          JSON.stringify(generated.questions)
        );

      invalidateQuestCache(userId);
      res.status(201).json({
        missionId: Number(info.lastInsertRowid),
        overview: buildQuestOverview(userId, true),
      });
    } catch (err) {
      sendAiRouteError(res, err);
    }
  })
);

questRouter.post('/quest/board/:id/submit-challenge', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const missionId = Number(req.params.id);
  const answersMap = (req.body?.answers || {}) as Record<string, string>;

  const mission = db
    .prepare("SELECT * FROM quest_board_missions WHERE id = ? AND user_id = ? AND mission_kind = 'knowledge_challenge'")
    .get(missionId, userId) as Record<string, unknown> | undefined;

  if (!mission) {
    res.status(404).json({ error: 'Challenge mission not found.', errorAr: 'التحدي غير موجود.' });
    return;
  }

  let questions: QuestChallengeQuestion[] = [];
  try {
    questions = JSON.parse(String(mission.challenge_questions_json || '[]')) as QuestChallengeQuestion[];
  } catch {
    questions = [];
  }

  if (questions.length === 0) {
    res.status(400).json({ error: 'Challenge has no questions.', errorAr: 'لا توجد أسئلة في هذا التحدي.' });
    return;
  }

  let correctCount = 0;
  const feedbackItems = questions.map((q) => {
    const userAnswer = String(answersMap[q.id] || '').trim();
    const isCorrect = userAnswer.toLowerCase() === q.correct_answer.trim().toLowerCase();
    if (isCorrect) correctCount += 1;
    return {
      questionId: q.id,
      userAnswer,
      correctAnswer: q.correct_answer,
      isCorrect,
      explanation: q.explanation,
      concept: q.concept,
      sourceLabel: q.source_label,
      sourcePage: q.source_page,
      sourceMaterialId: q.source_material_id,
    };
  });

  const percentage = Math.round((correctCount / questions.length) * 100);
  const passed = percentage >= 60;
  const wasAlreadyCompleted = String(mission.status) === 'completed';

  let xpEarned = 0;
  let gemsEarned = 0;

  if (passed && !wasAlreadyCompleted) {
    xpEarned = Number(mission.xp_reward || 60);
    gemsEarned = Number(mission.gems_reward || 15);
    const tx = db.transaction(() => {
      db.prepare(
        "UPDATE quest_board_missions SET status = 'completed', score = ?, total_questions = ?, completed_at = datetime('now') WHERE id = ?"
      ).run(correctCount, questions.length, missionId);

      awardQuestRewardTx(userId, {
        xp: xpEarned,
        gems: gemsEarned,
        eventType: 'challenge_passed',
        titleAr: `اجتياز تحدي: ${String(mission.title)} (${correctCount}/${questions.length})`,
        titleEn: `Passed challenge: ${String(mission.title)} (${correctCount}/${questions.length})`,
        sourceRef: String(mission.source_label || 'Smart Quest Challenge'),
        pointSourceType: 'quest_challenge',
        pointSourceId: missionId,
      });

      addSkillEvidenceTx(
        userId,
        String(mission.skill_key || 'problem_solving'),
        percentage >= 85 ? 30 : 20,
        `اجتزت "${String(mission.title)}" بنسبة ${percentage}%`
      );
      recalculateStudentState(userId);
    });
    tx();
  } else if (passed) {
    // Allow non-punitive practice replay without duplicate XP
    db.prepare('UPDATE quest_board_missions SET score = ?, total_questions = ? WHERE id = ?').run(
      Math.max(Number(mission.score || 0), correctCount),
      questions.length,
      missionId
    );
  }

  invalidateQuestCache(userId);
  const overview = buildQuestOverview(userId, true);
  res.json({
    passed,
    alreadyRewarded: wasAlreadyCompleted,
    score: correctCount,
    totalQuestions: questions.length,
    percentage,
    xpEarned,
    gemsEarned,
    feedbackItems,
    messageAr: passed
      ? wasAlreadyCompleted
        ? 'أحسنت! أعدت التمرين بنجاح لتثبيت المعلومة.'
        : 'برافو عليك! خلصت التحدي وحصلت على المكافأة 🎉'
      : 'لسه محتاج شوية تدريب على النقطة دي — راجع الشرح وجرّب مرة تانية بدون أي خسارة في XP.',
    overview,
    snapshot: getDashboardSnapshot(userId),
  });
});

questRouter.post('/quest/board/:id/verify-task', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const missionId = Number(req.params.id);

  const mission = db
    .prepare('SELECT * FROM quest_board_missions WHERE id = ? AND user_id = ?')
    .get(missionId, userId) as Record<string, unknown> | undefined;

  if (!mission) {
    res.status(404).json({ error: 'Mission not found.', errorAr: 'المهمة غير موجودة.' });
    return;
  }

  if (String(mission.status) === 'completed') {
    res.json({
      verified: true,
      alreadyCompleted: true,
      messageAr: 'المهمة دي مكتملة بالفعل وتم احتساب مكافأتها.',
      overview: buildQuestOverview(userId),
      snapshot: getDashboardSnapshot(userId),
    });
    return;
  }

  // Verify real completion from linked SmartEdu source — never grant XP for empty clicks!
  const sourceType = String(mission.source_type);
  const sourceId = mission.source_id ? Number(mission.source_id) : null;
  let verified = false;
  let guidanceAr = 'نفّذ النشاط من القسم الأصلي الأول وبعدها اضغط تأكيد الإتمام.';

  if (sourceType === 'study_plan' && sourceId) {
    const task = db.prepare("SELECT status FROM tasks WHERE id = ? AND user_id = ?").get(sourceId, userId) as
      | { status: string }
      | undefined;
    verified = task?.status === 'completed';
    if (!verified) {
      guidanceAr = 'المهمة دي لسه مش متعلمة كمكتملة في خطتي الدراسية. افتح خطتك وأنهِ المهمة هناك الأول.';
    }
  } else if (sourceType === 'study_plan' && String(mission.mission_key).startsWith('weekly_milestone')) {
    const c = (
      db.prepare("SELECT COUNT(*) as c FROM tasks WHERE user_id = ? AND status = 'completed' AND task_type != 'break'").get(userId) as {
        c: number;
      }
    ).c;
    verified = c >= 3;
    if (!verified) {
      guidanceAr = `أكملت ${c} من 3 مهام حتى الآن. خلّص باقي المهام في خطتي الدراسية الأول!`;
    }
  } else if (sourceType === 'materials' && sourceId) {
    const mat = db.prepare('SELECT completed_reading FROM materials WHERE id = ? AND user_id = ?').get(sourceId, userId) as
      | { completed_reading: number }
      | undefined;
    const quizCount = (
      db.prepare('SELECT COUNT(*) as c FROM quizzes WHERE material_id = ? AND user_id = ?').get(sourceId, userId) as { c: number }
    ).c;
    verified = mat?.completed_reading === 1 || quizCount >= 1;
    if (!verified) {
      guidanceAr = 'افتح الملف من موادي الدراسية وعلّمه كمذاكر أو أنشئ منه كويز الأول عشان يتأكد إتمام المهمة.';
    }
  } else if (sourceType === 'ats') {
    const key = String(mission.mission_key);
    const n = (sql: string): number => (db.prepare(sql).get(userId) as { c: number }).c;
    if (key === 'ats_start_competency') {
      verified = n("SELECT COUNT(*) as c FROM applied_competencies WHERE user_id = ? AND status IN ('practicing','mastered')") > 0;
      if (!verified) guidanceAr = 'غيّر حالة جدارة واحدة على الأقل لـ «قيد التدريب» من سجل الجدارات.';
    } else if (key === 'ats_training_log') {
      verified = n('SELECT COUNT(*) as c FROM applied_training_logs WHERE user_id = ?') > 0;
      if (!verified) guidanceAr = 'سجّل يوم تدريب واحد في مساحة التخصص أولاً.';
    } else if (key === 'ats_specialty_challenge') {
      verified = n('SELECT COUNT(*) as c FROM hub_challenge_attempts WHERE user_id = ?') > 0;
      if (!verified) guidanceAr = 'حل تحدي واحد من مركز المذاكرة أولاً.';
    } else if (key === 'ats_master_competency') {
      verified = n("SELECT COUNT(*) as c FROM applied_competencies WHERE user_id = ? AND status = 'mastered'") > 0;
      if (!verified) guidanceAr = 'خلّي جدارة واحدة على الأقل «مُتقَنة» أولاً.';
    }
  } else if (sourceType === 'ai_assistant' && sourceId) {
    const focusDone = db
      .prepare("SELECT id FROM focus_sessions WHERE user_id = ? AND summary_id = ? AND status = 'completed' LIMIT 1")
      .get(userId, sourceId);
    verified = Boolean(focusDone);
    if (!verified) {
      guidanceAr = 'جرّب جلسة Focus Mode السريعة على الملخص ده لتأكيد الاسترجاع والمراجعة.';
    }
  } else if (sourceType === 'quizzes' && sourceId) {
    const passed = db
      .prepare(
        "SELECT id FROM quiz_attempts WHERE user_id = ? AND quiz_id = ? AND percentage >= 80 AND COALESCE(attempt_status,'completed')='completed' LIMIT 1"
      )
      .get(userId, sourceId);
    verified = Boolean(passed);
    if (!verified) {
      guidanceAr = 'أعد الاختبار في Quizzes وحقق 80% على الأقل لإتمام مهمة التحسين.';
    }
  }

  if (!verified) {
    res.status(409).json({
      verified: false,
      error: guidanceAr,
      errorAr: guidanceAr,
      overview: buildQuestOverview(userId),
    });
    return;
  }

  const xp = Number(mission.xp_reward || 45);
  const gems = Number(mission.gems_reward || 12);
  const tx = db.transaction(() => {
    db.prepare("UPDATE quest_board_missions SET status = 'completed', completed_at = datetime('now') WHERE id = ?").run(missionId);
    awardQuestRewardTx(userId, {
      xp,
      gems,
      eventType: 'mission_completed',
      titleAr: `إتمام مهمة: ${String(mission.title)}`,
      titleEn: `Mission completed: ${String(mission.title)}`,
      sourceRef: String(mission.source_label || 'SmartEdu'),
      pointSourceType: 'quest_verified_task',
      pointSourceId: missionId,
    });
    addSkillEvidenceTx(userId, String(mission.skill_key || 'time_management'), 20, String(mission.title));
    recalculateStudentState(userId);
  });
  tx();

  res.json({
    verified: true,
    xpEarned: xp,
    gemsEarned: gems,
    messageAr: 'برافو عليك! خلصت المهمة بنجاح 🎉',
    overview: buildQuestOverview(userId),
    snapshot: getDashboardSnapshot(userId),
  });
});

questRouter.post('/quest/shop/buy', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const itemKey = sanitizeText(req.body?.itemKey, 80);
  const catalogItem = QUEST_SHOP_ITEMS.find((i) => i.key === itemKey);
  if (!catalogItem) {
    res.status(404).json({ error: 'Reward item not found.', errorAr: 'العنصر غير موجود.' });
    return;
  }

  const profile = getOrCreateQuestProfile(userId);
  const alreadyOwned = db
    .prepare('SELECT id FROM quest_inventory WHERE user_id = ? AND item_key = ?')
    .get(userId, itemKey);

  if (alreadyOwned) {
    res.status(400).json({ error: 'Already owned!', errorAr: 'أنت فعلاً فاتح العنصر ده!' });
    return;
  }

  const currentGems = Number(profile.gems || 0);
  if (currentGems < catalogItem.costGems) {
    res.status(400).json({
      error: `Not enough Gems. Need ${catalogItem.costGems} Gems.`,
      errorAr: `معاك ${currentGems} جوهرة بس، ومحتاج ${catalogItem.costGems} جوهرة. كمّل مهمة أو مرحلة عشان تجمع جواهر أكتر!`,
    });
    return;
  }

  const tx = db.transaction(() => {
    db.prepare("UPDATE quest_profiles SET gems = gems - ?, updated_at = datetime('now') WHERE user_id = ?").run(
      catalogItem.costGems,
      userId
    );
    db.prepare('INSERT INTO quest_inventory (user_id, item_key, category) VALUES (?, ?, ?)').run(
      userId,
      catalogItem.key,
      catalogItem.category
    );

    const equipCol =
      catalogItem.category === 'outfit'
        ? 'equipped_outfit'
        : catalogItem.category === 'accessory'
          ? 'equipped_accessory'
          : catalogItem.category === 'effect'
            ? 'equipped_effect'
            : 'equipped_decoration';
    db.prepare(`UPDATE quest_profiles SET ${equipCol} = ? WHERE user_id = ?`).run(catalogItem.key, userId);

    db.prepare(
      'INSERT INTO quest_activity_log (user_id, event_type, title_ar, title_en, xp_delta, gems_delta, source_reference) VALUES (?, ?, ?, ?, 0, ?, ?)'
    ).run(
      userId,
      'item_purchased',
      `شراء وتجهيز: ${catalogItem.nameAr}`,
      `Unlocked cosmetic: ${catalogItem.nameEn}`,
      -catalogItem.costGems,
      'Rewards Shop'
    );
  });
  tx();

  res.json({
    ok: true,
    messageAr: `مبروك! اشتريت وجهّزت "${catalogItem.nameAr}" ✨`,
    overview: (invalidateQuestCache(userId), buildQuestOverview(userId, true)),
  });
});

questRouter.patch('/quest/shop/equip', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const itemKey = sanitizeText(req.body?.itemKey, 80);
  const category = sanitizeText(req.body?.category, 30);

  if (!['outfit', 'accessory', 'effect', 'decoration'].includes(category)) {
    res.status(400).json({ error: 'Invalid category.', errorAr: 'تصنيف غير صالح.' });
    return;
  }

  const equipCol =
    category === 'outfit'
      ? 'equipped_outfit'
      : category === 'accessory'
        ? 'equipped_accessory'
        : category === 'effect'
          ? 'equipped_effect'
          : 'equipped_decoration';

  if (itemKey === 'default' || itemKey === 'none') {
    db.prepare(`UPDATE quest_profiles SET ${equipCol} = ? WHERE user_id = ?`).run(
      category === 'outfit' ? 'default' : 'none',
      userId
    );
    invalidateQuestCache(userId);
    res.json({ overview: buildQuestOverview(userId, true) });
    return;
  }

  const owned = db
    .prepare('SELECT id FROM quest_inventory WHERE user_id = ? AND item_key = ? AND category = ?')
    .get(userId, itemKey, category);
  if (!owned) {
    res.status(403).json({ error: 'Unlock this cosmetic item first.', errorAr: 'لازم تفتح العنصر ده الأول من متجر المكافآت.' });
    return;
  }

  db.prepare(`UPDATE quest_profiles SET ${equipCol} = ? WHERE user_id = ?`).run(itemKey, userId);
  invalidateQuestCache(userId);
  res.json({ overview: buildQuestOverview(userId, true) });
});

// =========================================================================
// REPORTS ANALYTICS HELPER
// =========================================================================
export function getQuestAnalyticsForReports(userId: number) {
  syncQuestBoardAndProgress(userId);
  const prof = db.prepare('SELECT * FROM quest_profiles WHERE user_id = ?').get(userId) as Record<string, unknown>;
  const completedMissions = (
    db.prepare("SELECT COUNT(*) as c FROM quest_board_missions WHERE user_id = ? AND status = 'completed'").get(userId) as {
      c: number;
    }
  ).c;
  const completedStages = (
    db.prepare("SELECT COUNT(*) as c FROM quest_stage_progress WHERE user_id = ? AND status = 'completed'").get(userId) as {
      c: number;
    }
  ).c;
  const skills = db
    .prepare('SELECT skill_key, level, xp, evidence_count, last_evidence_note FROM quest_skills WHERE user_id = ?')
    .all(userId) as Array<{
    skill_key: string;
    level: number;
    xp: number;
    evidence_count: number;
    last_evidence_note: string;
  }>;

  const enrichedSkills = QUEST_SKILLS_CATALOG.map((cat) => {
    const row = skills.find((s) => s.skill_key === cat.key);
    return {
      key: cat.key,
      nameEn: cat.nameEn,
      nameAr: cat.nameAr,
      level: row?.level || 1,
      xp: row?.xp || 0,
      evidenceCount: row?.evidence_count || 0,
      lastEvidenceNote: row?.last_evidence_note || '',
    };
  });

  return {
    level: Number(prof.level || 1),
    totalXp: Number(prof.total_xp || 0),
    gems: Number(prof.gems || 0),
    completedMissions,
    completedStages,
    totalStages: 12,
    skills: enrichedSkills,
  };
}
