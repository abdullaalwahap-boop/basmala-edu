import express from 'express';
import type { Response } from 'express';
import { db } from './db.ts';
import { rateLimit, requireAuth } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { asyncHandler } from './http.ts';
import {
  awardPoints,
  createNotification,
  recalculateStudentState,
  tryUnlockAchievement,
} from './engine.ts';
import { AINotConfiguredError, Type, generateAiContent, isAiConfigured, sendAiRouteError } from './aiProvider.ts';
import { sanitizeText, validateUrl } from './validation.ts';
import { broadcastHubEvent } from './realtime.ts';

export const studyHubRouter = express.Router();

export const HUB_CHANNELS = [
  { slug: 'general', nameAr: 'نقاش دراسي عام', nameEn: 'General Study Discussion', icon: 'message' },
  { slug: 'math', nameAr: 'ركن الرياضيات', nameEn: 'Math Corner', icon: 'calculator' },
  { slug: 'science', nameAr: 'ركن العلوم', nameEn: 'Science Corner', icon: 'atom' },
  { slug: 'languages', nameAr: 'ركن اللغات', nameEn: 'Languages Corner', icon: 'languages' },
  { slug: 'exam-prep', nameAr: 'الاستعداد للامتحانات', nameEn: 'Exam Preparation', icon: 'target' },
  { slug: 'study-tips', nameAr: 'نصائح المذاكرة', nameEn: 'Study Tips', icon: 'sparkles' },
  { slug: 'resources', nameAr: 'مصادر وملخصات', nameEn: 'Resources & Notes', icon: 'book' },
  { slug: 'projects', nameAr: 'مشاريع وأفكار', nameEn: 'Projects & Ideas', icon: 'folder' },
] as const;

const AVATAR_KEYS = ['girl_hijab', 'boy_glasses', 'girl_headphones', 'boy_hoodie', 'robot_scholar', 'star_explorer'] as const;

function parseJsonArr(raw: unknown): string[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((x) => String(x)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function getBlockedUserIds(userId: number): Set<number> {
  const rows = db
    .prepare('SELECT blocked_user_id FROM hub_blocks WHERE blocker_user_id = ?')
    .all(userId) as Array<{ blocked_user_id: number }>;
  return new Set(rows.map((r) => r.blocked_user_id));
}

function checkEducationalSafety(text: string): { safe: boolean; reasonAr?: string; reasonEn?: string } {
  const lower = text.toLowerCase();
  // Prevent personal contact info exposure (phone numbers, email addresses) for minor safety
  if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(text)) {
    return {
      safe: false,
      reasonAr: 'لحماية خصوصيتك، يُمنع نشر البريد الإلكتروني الشخصي في المشاركات العامة.',
      reasonEn: 'For student privacy, please do not share email addresses in public community content.',
    };
  }
  if (/(\+?\d[\d\s-]{8,}\d)/.test(text)) {
    return {
      safe: false,
      reasonAr: 'لحماية خصوصيتك، يُمنع نشر أرقام الهواتف في المشاركات العامة.',
      reasonEn: 'For student privacy, please do not share phone numbers in public community content.',
    };
  }
  const banned = ['hate', 'kill', 'spamlink', 'scam', 'شتم', 'قذر', 'حقير', 'غبي جداً'];
  if (banned.some((w) => lower.includes(w))) {
    return {
      safe: false,
      reasonAr: 'المحتوى لا يتوافق مع إرشادات المجتمع التعليمي المحترم.',
      reasonEn: 'Content does not comply with respectful educational community guidelines.',
    };
  }
  return { safe: true };
}

function ensureHubProfile(userId: number) {
  let profile = db.prepare('SELECT * FROM hub_profiles WHERE user_id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;
  if (!profile) {
    const user = db.prepare('SELECT full_name FROM users WHERE id = ?').get(userId) as
      | { full_name: string }
      | undefined;
    const subjs = db
      .prepare('SELECT name FROM subjects WHERE user_id = ? ORDER BY id ASC LIMIT 6')
      .all(userId) as Array<{ name: string }>;
    const displayName = (user?.full_name || 'SmartEdu Student').trim();
    db.prepare(`
      INSERT OR IGNORE INTO hub_profiles (user_id, display_name, avatar_id, bio, subjects_json, interests_json, collaboration_style, availability_hint)
      VALUES (?, ?, 'girl_headphones', '', ?, '[]', 'balanced', 'Evening')
    `).run(userId, displayName, JSON.stringify(subjs.map((s) => s.name)));
    profile = db.prepare('SELECT * FROM hub_profiles WHERE user_id = ?').get(userId) as Record<string, unknown>;
  }
  return {
    userId: Number(profile.user_id),
    displayName: String(profile.display_name),
    avatarId: String(profile.avatar_id || 'girl_headphones'),
    bio: String(profile.bio || ''),
    subjects: parseJsonArr(profile.subjects_json),
    interests: parseJsonArr(profile.interests_json),
    collaborationStyle: String(profile.collaboration_style || 'balanced'),
    availabilityHint: String(profile.availability_hint || 'Evening'),
    featuredOptIn: Boolean(profile.featured_opt_in),
    showAchievements: Boolean(profile.show_achievements),
    showSquads: Boolean(profile.show_squads),
    showActivity: Boolean(profile.show_activity),
  };
}

function getUnifiedProgress(userId: number) {
  const ptsRow = db.prepare('SELECT COALESCE(SUM(amount), 0) as total FROM points WHERE user_id = ?').get(userId) as {
    total: number;
  };
  const questProf = db
    .prepare('SELECT total_xp, level FROM quest_profiles WHERE user_id = ?')
    .get(userId) as { total_xp: number; level: number } | undefined;
  const totalPoints = Math.max(Number(ptsRow.total || 0), Number(questProf?.total_xp || 0));
  const level = Math.max(1, Math.floor(totalPoints / 150) + 1);
  const xpIntoLevel = totalPoints % 150;
  const xpForNext = 150;

  const achievements = db
    .prepare('SELECT code, title_en, title_ar, description_en, description_ar, points_reward, unlocked_at FROM achievements WHERE user_id = ? ORDER BY unlocked_at DESC')
    .all(userId) as Array<Record<string, unknown>>;

  return { totalPoints, level, xpIntoLevel, xpForNext, achievements };
}

function computeFeaturedStudents(viewerUserId: number) {
  const blocked = getBlockedUserIds(viewerUserId);
  const profiles = db
    .prepare(
      `SELECT hp.* FROM hub_profiles hp
       JOIN users u ON u.id = hp.user_id
       WHERE hp.featured_opt_in = 1 AND COALESCE(u.is_active, 1) = 1`
    )
    .all() as Array<Record<string, unknown>>;

  const scored = profiles
    .filter((p) => !blocked.has(Number(p.user_id)))
    .map((p) => {
      const uid = Number(p.user_id);
      const postStats = db
        .prepare(
          "SELECT COUNT(*) as posts, COALESCE(SUM(helpful_count), 0) as helpful FROM hub_posts WHERE user_id = ? AND moderation_status = 'approved'"
        )
        .get(uid) as { posts: number; helpful: number };
      const commentStats = db
        .prepare(
          "SELECT COUNT(*) as comments, COALESCE(SUM(is_helpful_answer), 0) as helpfulAnswers FROM hub_post_comments WHERE user_id = ? AND moderation_status = 'approved'"
        )
        .get(uid) as { comments: number; helpfulAnswers: number };
      const resourceStats = db
        .prepare(
          "SELECT COUNT(*) as resources, COALESCE(SUM(helpful_count), 0) as resHelpful FROM hub_resources WHERE user_id = ? AND moderation_status = 'approved'"
        )
        .get(uid) as { resources: number; resHelpful: number };
      const roomGoalStats = db
        .prepare('SELECT COUNT(*) as completedGoals FROM hub_room_goal_progress WHERE user_id = ? AND completed = 1')
        .get(uid) as { completedGoals: number };
      const challengeStats = db
        .prepare('SELECT COUNT(*) as passed FROM hub_challenge_attempts WHERE user_id = ? AND passed = 1')
        .get(uid) as { passed: number };
      const squadCount = (
        db.prepare("SELECT COUNT(*) as c FROM hub_squad_members WHERE user_id = ? AND status = 'joined'").get(uid) as {
          c: number;
        }
      ).c;
      const projectTasksDone = (
        db
          .prepare("SELECT COUNT(*) as c FROM hub_project_tasks WHERE assigned_user_id = ? AND status = 'done'")
          .get(uid) as { c: number }
      ).c;

      const contributorScore =
        postStats.posts * 8 + postStats.helpful * 2 + resourceStats.resources * 12 + resourceStats.resHelpful;
      const helperScore = commentStats.helpfulAnswers * 14 + commentStats.comments * 4 + postStats.helpful;
      const teamScore = squadCount * 10 + roomGoalStats.completedGoals * 12 + projectTasksDone * 14;
      const challengeScore = challengeStats.passed * 20 + postStats.helpful;
      const totalVerifiedScore = contributorScore + helperScore + teamScore + challengeScore;

      let category:
        | 'star_contributors'
        | 'helpful_learners'
        | 'team_players'
        | 'challenge_achievers'
        | 'rising_stars' = 'rising_stars';
      let categoryLabelAr = 'نجم صاعد';
      let categoryLabelEn = 'Rising Star';
      let reasonAr = 'مشاركة إيجابية وتطور مستمر في المجتمع التعليمي.';
      let reasonEn = 'Consistent positive participation and learning growth.';

      const maxDim = Math.max(contributorScore, helperScore, teamScore, challengeScore);
      if (maxDim === 0) {
        category = 'rising_stars';
      } else if (challengeScore === maxDim && challengeStats.passed > 0) {
        category = 'challenge_achievers';
        categoryLabelAr = 'بطل التحديات';
        categoryLabelEn = 'Challenge Achiever';
        reasonAr = 'أتم تحديات معرفية موثقة بنتائج متميزة.';
        reasonEn = 'Completed verified educational challenges with strong results.';
      } else if (teamScore === maxDim && teamScore >= 12) {
        category = 'team_players';
        categoryLabelAr = 'نجمة الفريق';
        categoryLabelEn = 'Team Player';
        reasonAr = 'مساهمات فعّالة في غرف المذاكرة والفرق والمشاريع الجماعية.';
        reasonEn = 'Active collaborator across study rooms, squads, and team projects.';
      } else if (helperScore === maxDim && helperScore >= 10) {
        category = 'helpful_learners';
        categoryLabelAr = 'مساهمة مميزة';
        categoryLabelEn = 'Helpful Learner';
        reasonAr = 'شروحات وإجابات مفيدة ساعدت الزملاء على فهم الدروس.';
        reasonEn = 'Clear answers and explanations that helped peers grasp tough topics.';
      } else if (contributorScore >= 15) {
        category = 'star_contributors';
        categoryLabelAr = 'صانع المعرفة';
        categoryLabelEn = 'Star Contributor';
        reasonAr = 'مشاركات وملخصات تعليمية قيّمة في المكتبة والمجتمع.';
        reasonEn = 'Consistent high-value educational posts and shared resources.';
      }

      const badges: Array<{ code: string; labelAr: string; labelEn: string }> = [];
      if (postStats.posts >= 1 || resourceStats.resources >= 1) {
        badges.push({ code: 'knowledge_sharer', labelAr: 'مشارك معرفة', labelEn: 'Knowledge Sharer' });
      }
      if (commentStats.helpfulAnswers >= 1) {
        badges.push({ code: 'helpful_contributor', labelAr: 'مساعد متعاون', labelEn: 'Helpful Contributor' });
      }
      if (roomGoalStats.completedGoals >= 1 || squadCount >= 1) {
        badges.push({ code: 'team_player', labelAr: 'روح الفريق', labelEn: 'Team Player' });
      }
      if (challengeStats.passed >= 1) {
        badges.push({ code: 'challenge_achiever', labelAr: 'بطل تحدي', labelEn: 'Challenge Achiever' });
      }

      return {
        userId: uid,
        displayName: String(p.display_name),
        avatarId: String(p.avatar_id || 'girl_hijab'),
        bio: String(p.bio || ''),
        subjects: parseJsonArr(p.subjects_json),
        interests: parseJsonArr(p.interests_json),
        category,
        categoryLabelAr,
        categoryLabelEn,
        reasonAr,
        reasonEn,
        badges: p.show_achievements ? badges : [],
        verifiedStats: {
          postsCount: postStats.posts,
          helpfulVotes: postStats.helpful + resourceStats.resHelpful,
          helpfulAnswers: commentStats.helpfulAnswers,
          resourcesShared: resourceStats.resources,
          roomsCompletedGoals: roomGoalStats.completedGoals,
          challengesPassed: challengeStats.passed,
          projectTasksDone,
          totalScore: totalVerifiedScore,
        },
      };
    })
    .filter((s) => s.verifiedStats.totalScore > 0)
    .sort((a, b) => b.verifiedStats.totalScore - a.verifiedStats.totalScore);

  // Rotating Student Spotlight (deterministic daily rotation among top verified contributors)
  const eligibleSpotlight = scored.filter((s) => s.verifiedStats.totalScore >= 15);
  const dayIndex = Math.floor(Date.now() / 86_400_000);
  const spotlight =
    eligibleSpotlight.length > 0 ? eligibleSpotlight[dayIndex % eligibleSpotlight.length] : scored[0] || null;

  return { students: scored, spotlight };
}

// =========================================================================
// 1. OVERVIEW, SEARCH & AI RECOMMENDATIONS
// =========================================================================
studyHubRouter.get('/study-hub/overview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const profile = ensureHubProfile(userId);
  const progress = getUnifiedProgress(userId);
  const blocked = getBlockedUserIds(userId);
  const featured = computeFeaturedStudents(userId);

  const followedChannels = (
    db.prepare('SELECT channel_slug FROM hub_channel_follows WHERE user_id = ?').all(userId) as Array<{
      channel_slug: string;
    }>
  ).map((r) => r.channel_slug);

  const rooms = db
    .prepare(`
      SELECT r.*, hp.display_name as creator_name, hp.avatar_id as creator_avatar,
        (SELECT COUNT(*) FROM hub_room_participants rp WHERE rp.room_id = r.id AND rp.status = 'joined') as participant_count,
        (SELECT status FROM hub_room_participants rp WHERE rp.room_id = r.id AND rp.user_id = ?) as my_status
      FROM hub_rooms r
      LEFT JOIN hub_profiles hp ON hp.user_id = r.creator_user_id
      WHERE r.status = 'active'
      ORDER BY participant_count DESC, r.id DESC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const silentRooms = rooms.filter((r) => r.room_type === 'silent');
  const discussionRooms = rooms.filter((r) => r.room_type === 'discussion');

  const squads = db
    .prepare(`
      SELECT s.*,
        (SELECT COUNT(*) FROM hub_squad_members sm WHERE sm.squad_id = s.id AND sm.status = 'joined') as member_count,
        (SELECT status FROM hub_squad_members sm WHERE sm.squad_id = s.id AND sm.user_id = ?) as my_status
      FROM hub_squads s
      ORDER BY (my_status = 'joined') DESC, member_count DESC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const mySquads = squads
    .filter((s) => s.my_status === 'joined')
    .map((s) => {
      const members = db
        .prepare(`
          SELECT hp.user_id, hp.display_name, hp.avatar_id
          FROM hub_squad_members sm
          JOIN hub_profiles hp ON hp.user_id = sm.user_id
          WHERE sm.squad_id = ? AND sm.status = 'joined'
          LIMIT 6
        `)
        .all(s.id) as Array<Record<string, unknown>>;
      return {
        ...s,
        subjects: parseJsonArr(s.subjects_json),
        members,
      };
    });

  const ATS_CH_SUBJECTS = ['programming_ai', 'plc_electrical', 'mechatronics', 'networks_telecom', 'renewable_energy', 'safety'];
  const viewer = db
    .prepare("SELECT sp.specialty, es.code as system_code FROM student_profiles sp LEFT JOIN educational_systems es ON es.id = sp.educational_system_id WHERE sp.user_id = ?")
    .get(userId) as { specialty?: string; system_code?: string } | undefined;
  const viewerSpec = String(viewer?.specialty || 'programming_ai').toLowerCase();
  const challenges = (db
    .prepare('SELECT id, challenge_type, title_ar, title_en, description_ar, description_en, subject_name, topic_name, difficulty, time_limit_minutes, xp_reward, ends_at, questions_json FROM hub_challenges ORDER BY id ASC')
    .all() as Array<Record<string, unknown>>).filter((c) => {
    const sn = String(c.subject_name || '').toLowerCase();
    if (!ATS_CH_SUBJECTS.includes(sn)) return true;
    if (viewer?.system_code !== 'applied_tech') return false;
    return sn === 'safety' || sn === viewerSpec;
  });

  // Put challenges that match the student's own subjects first, rotating daily among them
  try {
    const mine = new Set(
      (db.prepare('SELECT name FROM subjects WHERE user_id = ?').all(userId) as Array<{ name: string }>).map((x) =>
        String(x.name).toLowerCase()
      )
    );
    const atsRow = db
      .prepare("SELECT sp.specialty, es.code as system_code FROM student_profiles sp LEFT JOIN educational_systems es ON es.id = sp.educational_system_id WHERE sp.user_id = ?")
      .get(userId) as { specialty?: string; system_code?: string } | undefined;
    if (atsRow?.system_code === 'applied_tech') {
      mine.add(String(atsRow.specialty || 'programming_ai').toLowerCase());
      mine.add('safety');
    }
    const mineList = challenges.filter((c) => mine.has(String(c.subject_name || '').toLowerCase()));
    if (mineList.length > 0) {
      const dayIdx = Math.floor(Date.now() / 86400000) % mineList.length;
      const first = mineList[dayIdx];
      const rest = challenges.filter((c) => c !== first);
      challenges.splice(0, challenges.length, first, ...rest);
    }
  } catch {
    /* keep default order */
  }

  const recentPostsRaw = db
    .prepare(`
      SELECT p.*, hp.display_name, hp.avatar_id,
        (SELECT COUNT(*) FROM hub_post_comments c WHERE c.post_id = p.id AND c.moderation_status = 'approved') as comments_count,
        EXISTS(SELECT 1 FROM hub_post_reactions r WHERE r.post_id = p.id AND r.user_id = ?) as i_reacted,
        EXISTS(SELECT 1 FROM hub_post_saves sv WHERE sv.post_id = p.id AND sv.user_id = ?) as i_saved
      FROM hub_posts p
      LEFT JOIN hub_profiles hp ON hp.user_id = p.user_id
      WHERE p.moderation_status = 'approved'
      ORDER BY p.created_at DESC
      LIMIT 12
    `)
    .all(userId, userId) as Array<Record<string, unknown>>;

  const recentPosts = recentPostsRaw.filter((p) => !blocked.has(Number(p.user_id))).slice(0, 4);

  const upcomingEvents = db
    .prepare(`
      SELECT e.*, hp.display_name as host_name,
        (SELECT COUNT(*) FROM hub_event_registrations er WHERE er.event_id = e.id) as attendee_count,
        EXISTS(SELECT 1 FROM hub_event_registrations er WHERE er.event_id = e.id AND er.user_id = ?) as is_registered
      FROM hub_events e
      LEFT JOIN hub_profiles hp ON hp.user_id = e.host_user_id
      WHERE e.status = 'upcoming'
      ORDER BY e.starts_at ASC
      LIMIT 4
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const myProjects = db
    .prepare(`
      SELECT pr.*,
        (SELECT COUNT(*) FROM hub_project_tasks pt WHERE pt.project_id = pr.id) as total_tasks,
        (SELECT COUNT(*) FROM hub_project_tasks pt WHERE pt.project_id = pr.id AND pt.status = 'done') as done_tasks
      FROM hub_projects pr
      JOIN hub_project_members pm ON pm.project_id = pr.id
      WHERE pm.user_id = ?
      ORDER BY pr.id DESC
      LIMIT 4
    `)
    .all(userId)
    .map((pr: any) => {
      const members = db
        .prepare(`
          SELECT hp.user_id, hp.display_name, hp.avatar_id
          FROM hub_project_members pm
          JOIN hub_profiles hp ON hp.user_id = pm.user_id
          WHERE pm.project_id = ?
          LIMIT 5
        `)
        .all(pr.id);
      return {
        ...pr,
        progress_percent: pr.total_tasks > 0 ? Math.round((pr.done_tasks / pr.total_tasks) * 100) : 0,
        members,
      };
    });

  const resources = db
    .prepare(`
      SELECT r.*, hp.display_name as author_name
      FROM hub_resources r
      LEFT JOIN hub_profiles hp ON hp.user_id = r.user_id
      WHERE r.moderation_status = 'approved'
      ORDER BY r.helpful_count DESC, r.id DESC
      LIMIT 4
    `)
    .all() as Array<Record<string, unknown>>;

  const unreadNotifications = (
    db.prepare('SELECT COUNT(*) as c FROM notifications WHERE user_id = ? AND is_read = 0').get(userId) as {
      c: number;
    }
  ).c;

  // Dismissed recs
  const dismissedKeys = new Set(
    (
      db.prepare('SELECT rec_key FROM hub_dismissed_recs WHERE user_id = ?').all(userId) as Array<{
        rec_key: string;
      }>
    ).map((r) => r.rec_key)
  );

  // Build safe Recommendations strictly from public subjects & interests (NO private notes/reports/moods)
  const mySubjectsLower = new Set(profile.subjects.map((s) => s.toLowerCase()));
  const aiRecs: Array<{
    key: string;
    kind: 'room' | 'squad' | 'post' | 'resource' | 'challenge' | 'event';
    targetId: number;
    titleAr: string;
    titleEn: string;
    reasonAr: string;
    reasonEn: string;
  }> = [];

  const matchedRoom = rooms.find((r) => mySubjectsLower.has(String(r.subject_name || '').toLowerCase())) || rooms[0];
  if (matchedRoom && !dismissedKeys.has(`room-${matchedRoom.id}`)) {
    aiRecs.push({
      key: `room-${matchedRoom.id}`,
      kind: 'room',
      targetId: Number(matchedRoom.id),
      titleAr: String(matchedRoom.name),
      titleEn: String(matchedRoom.name),
      reasonAr: `تتناسب مع اهتماماتك الدراسية في ${matchedRoom.subject_name || 'المواد العامة'}`,
      reasonEn: `Matches your selected subjects (${matchedRoom.subject_name || 'General'})`,
    });
  }
  const matchedSquad =
    squads.find((s) => s.my_status !== 'joined') || squads[0];
  if (matchedSquad && !dismissedKeys.has(`squad-${matchedSquad.id}`)) {
    aiRecs.push({
      key: `squad-${matchedSquad.id}`,
      kind: 'squad',
      targetId: Number(matchedSquad.id),
      titleAr: String(matchedSquad.name),
      titleEn: String(matchedSquad.name),
      reasonAr: 'فريق نشط يشاركك نفس الأهداف الدراسية',
      reasonEn: 'Active squad aligned with your study interests',
    });
  }
  const matchedChallenge = challenges[0];
  if (matchedChallenge && !dismissedKeys.has(`challenge-${matchedChallenge.id}`)) {
    aiRecs.push({
      key: `challenge-${matchedChallenge.id}`,
      kind: 'challenge',
      targetId: Number(matchedChallenge.id),
      titleAr: String(matchedChallenge.title_ar),
      titleEn: String(matchedChallenge.title_en),
      reasonAr: 'تحدٍ سريع وموثق لتثبيت المفاهيم الأساسية',
      reasonEn: 'Verified short challenge to sharpen core skills',
    });
  }
  if (upcomingEvents[0] && !dismissedKeys.has(`event-${upcomingEvents[0].id}`)) {
    aiRecs.push({
      key: `event-${upcomingEvents[0].id}`,
      kind: 'event',
      targetId: Number(upcomingEvents[0].id),
      titleAr: String(upcomingEvents[0].title),
      titleEn: String(upcomingEvents[0].title),
      reasonAr: 'فعالية مراجعة قادمة مفتوحة للانضمام',
      reasonEn: 'Upcoming live group revision event',
    });
  }

  res.json({
    profile,
    progress,
    channels: HUB_CHANNELS,
    followedChannels,
    featuredStudents: featured.students.slice(0, 4),
    spotlight: featured.spotlight,
    rooms: {
      activeCount: rooms.length,
      silentTop: silentRooms[0] || null,
      discussionTop: discussionRooms[0] || null,
      allPreview: rooms.slice(0, 4),
    },
    mySquads,
    challenges: challenges.map((c) => {
      const qs = parseJsonArr(c.questions_json);
      return {
        id: c.id,
        challenge_type: c.challenge_type,
        title_ar: c.title_ar,
        title_en: c.title_en,
        description_ar: c.description_ar,
        description_en: c.description_en,
        subject_name: c.subject_name,
        topic_name: c.topic_name,
        difficulty: c.difficulty,
        time_limit_minutes: c.time_limit_minutes,
        xp_reward: c.xp_reward,
        ends_at: c.ends_at,
        question_count: qs.length,
      };
    }),
    recentPosts,
    upcomingEvents,
    myProjects,
    resources,
    unreadNotifications,
    recommendations: aiRecs,
  });
});

studyHubRouter.post('/study-hub/recommendations/dismiss', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const key = sanitizeText(req.body?.key, 80);
  if (!key) {
    res.status(400).json({ error: 'Missing recommendation key.' });
    return;
  }
  db.prepare('INSERT OR IGNORE INTO hub_dismissed_recs (user_id, rec_key) VALUES (?, ?)').run(req.user!.id, key);
  res.json({ ok: true });
});

studyHubRouter.get('/study-hub/search', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const blocked = getBlockedUserIds(userId);
  const q = sanitizeText(req.query.q, 120).toLowerCase();
  const subject = sanitizeText(req.query.subject, 60).toLowerCase();

  const matches = (text: string, subj = '') => {
    const qOk = !q || text.toLowerCase().includes(q) || subj.toLowerCase().includes(q);
    const sOk = !subject || subject === 'all' || subj.toLowerCase().includes(subject);
    return qOk && sOk;
  };

  const posts = (
    db
      .prepare(
        "SELECT p.*, hp.display_name FROM hub_posts p LEFT JOIN hub_profiles hp ON hp.user_id = p.user_id WHERE p.moderation_status = 'approved' ORDER BY p.created_at DESC LIMIT 40"
      )
      .all() as Array<Record<string, unknown>>
  ).filter((p) => !blocked.has(Number(p.user_id)) && matches(`${p.title} ${p.content} ${p.topic_name}`, String(p.subject_name)));

  const rooms = (db.prepare("SELECT * FROM hub_rooms WHERE status = 'active'").all() as Array<Record<string, unknown>>).filter(
    (r) => matches(`${r.name} ${r.description} ${r.topic_name}`, String(r.subject_name))
  );

  const squads = (db.prepare('SELECT * FROM hub_squads').all() as Array<Record<string, unknown>>).filter((s) =>
    matches(`${s.name} ${s.description} ${s.goals_text}`, String(s.subjects_json))
  );

  const resources = (
    db.prepare("SELECT * FROM hub_resources WHERE moderation_status = 'approved'").all() as Array<Record<string, unknown>>
  ).filter((r) => !blocked.has(Number(r.user_id)) && matches(`${r.title} ${r.description} ${r.topic_name}`, String(r.subject_name)));

  const events = (db.prepare('SELECT * FROM hub_events').all() as Array<Record<string, unknown>>).filter((e) =>
    matches(`${e.title} ${e.description} ${e.topic_name}`, String(e.subject_name))
  );

  const challenges = (db.prepare('SELECT id, challenge_type, title_ar, title_en, subject_name, topic_name FROM hub_challenges').all() as Array<Record<string, unknown>>).filter(
    (c) => matches(`${c.title_ar} ${c.title_en} ${c.topic_name}`, String(c.subject_name))
  );

  const students = computeFeaturedStudents(userId).students.filter((s) =>
    matches(`${s.displayName} ${s.bio} ${s.interests.join(' ')}`, s.subjects.join(' '))
  );

  res.json({
    channels: HUB_CHANNELS.filter((c) => matches(`${c.nameAr} ${c.nameEn}`)),
    posts: posts.slice(0, 8),
    rooms: rooms.slice(0, 8),
    squads: squads.slice(0, 8),
    resources: resources.slice(0, 8),
    events: events.slice(0, 8),
    challenges: challenges.slice(0, 8),
    students: students.slice(0, 8),
  });
});

// =========================================================================
// 2. FEATURED STUDENTS & PUBLIC PROFILES & PRIVACY
// =========================================================================
studyHubRouter.get('/study-hub/featured', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const result = computeFeaturedStudents(req.user!.id);
  res.json(result);
});

studyHubRouter.get('/study-hub/profiles/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const viewerId = req.user!.id;
  const targetUserId = Number(req.params.id);
  if (!targetUserId) {
    res.status(400).json({ error: 'Invalid student id.' });
    return;
  }
  const blocked = getBlockedUserIds(viewerId);
  if (blocked.has(targetUserId)) {
    res.status(403).json({ error: 'You have blocked this profile.', errorAr: 'لقد قمت بحظر هذا الحساب.' });
    return;
  }

  const userExists = db.prepare('SELECT id FROM users WHERE id = ?').get(targetUserId);
  if (!userExists) {
    res.status(404).json({ error: 'Student profile not found.' });
    return;
  }

  const profile = ensureHubProfile(targetUserId);
  const featured = computeFeaturedStudents(viewerId).students.find((s) => s.userId === targetUserId) || null;

  // NEVER expose email, phone, address, private timetable, or private academic reports
  const publicPosts = profile.showActivity
    ? (db
        .prepare(
          "SELECT id, channel_slug, post_type, subject_name, title, helpful_count, created_at FROM hub_posts WHERE user_id = ? AND moderation_status = 'approved' ORDER BY created_at DESC LIMIT 6"
        )
        .all(targetUserId) as Array<Record<string, unknown>>)
    : [];

  const publicResources = profile.showActivity
    ? (db
        .prepare(
          "SELECT id, title, subject_name, resource_type, helpful_count, created_at FROM hub_resources WHERE user_id = ? AND moderation_status = 'approved' ORDER BY created_at DESC LIMIT 6"
        )
        .all(targetUserId) as Array<Record<string, unknown>>)
    : [];

  const publicSquads = profile.showSquads
    ? (db
        .prepare(`
          SELECT s.id, s.name, s.avatar_key
          FROM hub_squad_members sm
          JOIN hub_squads s ON s.id = sm.squad_id
          WHERE sm.user_id = ? AND sm.status = 'joined' AND s.access_type = 'open'
          LIMIT 6
        `)
        .all(targetUserId) as Array<Record<string, unknown>>)
    : [];

  const completedChallenges = profile.showAchievements
    ? (db
        .prepare(`
          SELECT ca.id, c.title_ar, c.title_en, c.subject_name, ca.percentage, ca.completed_at
          FROM hub_challenge_attempts ca
          JOIN hub_challenges c ON c.id = ca.challenge_id
          WHERE ca.user_id = ? AND ca.passed = 1
          ORDER BY ca.completed_at DESC
          LIMIT 6
        `)
        .all(targetUserId) as Array<Record<string, unknown>>)
    : [];

  const achievements = profile.showAchievements
    ? (db
        .prepare('SELECT code, title_en, title_ar, unlocked_at FROM achievements WHERE user_id = ? ORDER BY unlocked_at DESC LIMIT 10')
        .all(targetUserId) as Array<Record<string, unknown>>)
    : [];

  res.json({
    profile: {
      userId: profile.userId,
      displayName: profile.displayName,
      avatarId: profile.avatarId,
      bio: profile.bio,
      subjects: profile.subjects,
      interests: profile.interests,
      collaborationStyle: profile.collaborationStyle,
      featuredOptIn: profile.featuredOptIn,
      showAchievements: profile.showAchievements,
      showSquads: profile.showSquads,
      showActivity: profile.showActivity,
    },
    recognition: featured
      ? {
          category: featured.category,
          categoryLabelAr: featured.categoryLabelAr,
          categoryLabelEn: featured.categoryLabelEn,
          reasonAr: featured.reasonAr,
          reasonEn: featured.reasonEn,
          verifiedStats: featured.verifiedStats,
        }
      : null,
    achievements,
    publicPosts,
    publicResources,
    publicSquads,
    completedChallenges,
    isSelf: viewerId === targetUserId,
  });
});

studyHubRouter.patch('/study-hub/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const current = ensureHubProfile(userId);
  const displayName = sanitizeText(req.body?.displayName, 60) || current.displayName;
  const safety = checkEducationalSafety(displayName + ' ' + String(req.body?.bio || ''));
  if (!safety.safe) {
    res.status(400).json({ error: safety.reasonEn, errorAr: safety.reasonAr });
    return;
  }

  const avatarRaw = sanitizeText(req.body?.avatarId, 40);
  const avatarId = (AVATAR_KEYS as readonly string[]).includes(avatarRaw) ? avatarRaw : current.avatarId;
  const bio = sanitizeText(req.body?.bio ?? current.bio, 260);
  const subjects = Array.isArray(req.body?.subjects)
    ? req.body.subjects.map((s: unknown) => sanitizeText(s, 40)).filter(Boolean).slice(0, 8)
    : current.subjects;
  const interests = Array.isArray(req.body?.interests)
    ? req.body.interests.map((s: unknown) => sanitizeText(s, 40)).filter(Boolean).slice(0, 10)
    : current.interests;
  const style = sanitizeText(req.body?.collaborationStyle, 30) || current.collaborationStyle;
  const availHint = sanitizeText(req.body?.availabilityHint ?? current.availabilityHint, 60);

  const featuredOptIn = req.body?.featuredOptIn !== undefined ? (req.body.featuredOptIn ? 1 : 0) : current.featuredOptIn ? 1 : 0;
  const showAchievements =
    req.body?.showAchievements !== undefined ? (req.body.showAchievements ? 1 : 0) : current.showAchievements ? 1 : 0;
  const showSquads = req.body?.showSquads !== undefined ? (req.body.showSquads ? 1 : 0) : current.showSquads ? 1 : 0;
  const showActivity =
    req.body?.showActivity !== undefined ? (req.body.showActivity ? 1 : 0) : current.showActivity ? 1 : 0;

  db.prepare(`
    UPDATE hub_profiles
    SET display_name = ?, avatar_id = ?, bio = ?, subjects_json = ?, interests_json = ?,
        collaboration_style = ?, availability_hint = ?, featured_opt_in = ?,
        show_achievements = ?, show_squads = ?, show_activity = ?, updated_at = datetime('now')
    WHERE user_id = ?
  `).run(
    displayName,
    avatarId,
    bio,
    JSON.stringify(subjects),
    JSON.stringify(interests),
    style,
    availHint,
    featuredOptIn,
    showAchievements,
    showSquads,
    showActivity,
    userId
  );

  res.json({ profile: ensureHubProfile(userId) });
});

// =========================================================================
// 3. COMMUNITY CHANNELS, POSTS, COMMENTS, REACTIONS, SAVES
// =========================================================================
studyHubRouter.get('/study-hub/community', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const blocked = getBlockedUserIds(userId);
  const channel = sanitizeText(req.query.channel, 40);
  const postType = sanitizeText(req.query.postType, 40);
  const subject = sanitizeText(req.query.subject, 60).toLowerCase();
  const q = sanitizeText(req.query.q, 120).toLowerCase();
  const sort = sanitizeText(req.query.sort, 30) || 'relevant';
  const limit = Math.min(30, Math.max(4, Number(req.query.limit) || 10));
  const offset = Math.max(0, Number(req.query.offset) || 0);

  const followed = new Set(
    (
      db.prepare('SELECT channel_slug FROM hub_channel_follows WHERE user_id = ?').all(userId) as Array<{
        channel_slug: string;
      }>
    ).map((r) => r.channel_slug)
  );
  const myProfile = ensureHubProfile(userId);
  const mySubjects = new Set(myProfile.subjects.map((s) => s.toLowerCase()));

  const rows = db
    .prepare(`
      SELECT p.*, hp.display_name, hp.avatar_id,
        (SELECT COUNT(*) FROM hub_post_comments c WHERE c.post_id = p.id AND c.moderation_status = 'approved') as comments_count,
        EXISTS(SELECT 1 FROM hub_post_reactions r WHERE r.post_id = p.id AND r.user_id = ?) as i_reacted,
        EXISTS(SELECT 1 FROM hub_post_saves sv WHERE sv.post_id = p.id AND sv.user_id = ?) as i_saved
      FROM hub_posts p
      LEFT JOIN hub_profiles hp ON hp.user_id = p.user_id
      WHERE p.moderation_status = 'approved'
      ORDER BY p.created_at DESC
    `)
    .all(userId, userId) as Array<Record<string, unknown>>;

  let filtered = rows.filter((p) => {
    if (blocked.has(Number(p.user_id))) return false;
    if (channel && channel !== 'all' && p.channel_slug !== channel) return false;
    if (postType && postType !== 'all' && p.post_type !== postType) return false;
    if (subject && subject !== 'all' && !String(p.subject_name || '').toLowerCase().includes(subject)) return false;
    if (sort === 'saved' && !p.i_saved) return false;
    if (sort === 'followed' && !followed.has(String(p.channel_slug))) return false;
    if (q) {
      const hay = `${p.title} ${p.content} ${p.subject_name} ${p.topic_name} ${p.display_name}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (sort === 'helpful') {
    filtered = filtered.sort((a, b) => Number(b.helpful_count) - Number(a.helpful_count));
  } else if (sort === 'relevant') {
    // Balanced relevance: subject match + followed channel + helpfulness + recency (NOT raw reaction count alone)
    filtered = filtered.sort((a, b) => {
      const score = (item: Record<string, unknown>) => {
        let sc = 0;
        if (followed.has(String(item.channel_slug))) sc += 20;
        if (mySubjects.has(String(item.subject_name || '').toLowerCase())) sc += 25;
        sc += Math.min(30, Number(item.helpful_count || 0) * 1.2);
        const ageHours = (Date.now() - new Date(String(item.created_at)).getTime()) / 3600000;
        sc += Math.max(0, 24 - Math.min(24, ageHours));
        return sc;
      };
      return score(b) - score(a);
    });
  }

  const total = filtered.length;
  const items = filtered.slice(offset, offset + limit).map((p) => {
    const comments = (
      db
        .prepare(`
          SELECT c.*, hp.display_name, hp.avatar_id
          FROM hub_post_comments c
          LEFT JOIN hub_profiles hp ON hp.user_id = c.user_id
          WHERE c.post_id = ? AND c.moderation_status = 'approved'
          ORDER BY c.is_helpful_answer DESC, c.created_at ASC
        `)
        .all(p.id) as Array<Record<string, unknown>>
    ).filter((c) => !blocked.has(Number(c.user_id)));

    return { ...p, comments };
  });

  res.json({
    channels: HUB_CHANNELS,
    followedChannels: Array.from(followed),
    posts: items,
    total,
    hasMore: offset + limit < total,
  });
});

studyHubRouter.post('/study-hub/channels/:slug/follow', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const slug = sanitizeText(req.params.slug, 40);
  if (!HUB_CHANNELS.some((c) => c.slug === slug)) {
    res.status(400).json({ error: 'Invalid channel.' });
    return;
  }
  const existing = db
    .prepare('SELECT id FROM hub_channel_follows WHERE user_id = ? AND channel_slug = ?')
    .get(userId, slug);
  if (existing) {
    db.prepare('DELETE FROM hub_channel_follows WHERE user_id = ? AND channel_slug = ?').run(userId, slug);
    res.json({ following: false });
  } else {
    db.prepare('INSERT INTO hub_channel_follows (user_id, channel_slug) VALUES (?, ?)').run(userId, slug);
    res.json({ following: true });
  }
});

studyHubRouter.post('/study-hub/posts', requireAuth, rateLimit('hub_post', 20, 60_000), (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  ensureHubProfile(userId);
  const title = sanitizeText(req.body?.title, 180);
  const content = sanitizeText(req.body?.content, 3000);
  const channelSlug = sanitizeText(req.body?.channelSlug, 40) || 'general';
  const postType = sanitizeText(req.body?.postType, 40) || 'discussion';
  const subjectName = sanitizeText(req.body?.subjectName, 80) || 'General';
  const topicName = sanitizeText(req.body?.topicName, 120);
  const attachmentTitle = sanitizeText(req.body?.attachmentTitle, 140);
  const attachmentUrlRaw = sanitizeText(req.body?.attachmentUrl, 400);

  if (!title || title.length < 3 || !content || content.length < 6) {
    res.status(400).json({
      error: 'Please write a clear title and educational content.',
      errorAr: 'يرجى كتابة عنوان ومحتوى تعليمي واضح للمنشور.',
    });
    return;
  }

  const safety = checkEducationalSafety(`${title} ${content}`);
  if (!safety.safe) {
    res.status(400).json({ error: safety.reasonEn, errorAr: safety.reasonAr });
    return;
  }

  let attachmentUrl = '';
  if (attachmentUrlRaw) {
    const v = validateUrl(attachmentUrlRaw);
    if (!v.valid) {
      res.status(400).json({ error: v.errorEn, errorAr: v.errorAr });
      return;
    }
    attachmentUrl = v.data || '';
  }

  const info = db
    .prepare(`
      INSERT INTO hub_posts (user_id, channel_slug, post_type, subject_name, topic_name, title, content, attachment_title, attachment_url)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(userId, channelSlug, postType, subjectName, topicName, title, content, attachmentTitle, attachmentUrl);

  tryUnlockAchievement(
    userId,
    'hub_helpful_contributor',
    'Helpful Contributor',
    'مساهم مفيد في المجتمع',
    'Shared your first educational contribution in Study Hub.',
    'شاركت أول منشور تعليمي مفيد في مجتمع Study Hub.',
    25
  );

  res.status(201).json({ postId: Number(info.lastInsertRowid) });
});

studyHubRouter.patch('/study-hub/posts/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const postId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM hub_posts WHERE id = ?').get(postId) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  if (Number(existing.user_id) !== userId) {
    res.status(403).json({ error: 'You can only edit your own posts.' });
    return;
  }
  const title = sanitizeText(req.body?.title, 180) || String(existing.title);
  const content = sanitizeText(req.body?.content, 3000) || String(existing.content);
  const safety = checkEducationalSafety(`${title} ${content}`);
  if (!safety.safe) {
    res.status(400).json({ error: safety.reasonEn, errorAr: safety.reasonAr });
    return;
  }
  db.prepare("UPDATE hub_posts SET title = ?, content = ?, updated_at = datetime('now') WHERE id = ?").run(
    title,
    content,
    postId
  );
  res.json({ ok: true });
});

studyHubRouter.delete('/study-hub/posts/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const postId = Number(req.params.id);
  const existing = db.prepare('SELECT user_id FROM hub_posts WHERE id = ?').get(postId) as { user_id: number } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  if (existing.user_id !== userId) {
    res.status(403).json({ error: 'You can only delete your own posts.' });
    return;
  }
  db.prepare('DELETE FROM hub_posts WHERE id = ?').run(postId);
  res.json({ ok: true });
});

studyHubRouter.post('/study-hub/posts/:id/react', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const postId = Number(req.params.id);
  const post = db.prepare('SELECT id, user_id, title FROM hub_posts WHERE id = ?').get(postId) as
    | { id: number; user_id: number; title: string }
    | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  const existing = db
    .prepare('SELECT id FROM hub_post_reactions WHERE post_id = ? AND user_id = ?')
    .get(postId, userId);
  if (existing) {
    db.prepare('DELETE FROM hub_post_reactions WHERE post_id = ? AND user_id = ?').run(postId, userId);
    db.prepare('UPDATE hub_posts SET helpful_count = MAX(0, helpful_count - 1) WHERE id = ?').run(postId);
    res.json({ reacted: false });
  } else {
    db.prepare('INSERT INTO hub_post_reactions (post_id, user_id) VALUES (?, ?)').run(postId, userId);
    db.prepare('UPDATE hub_posts SET helpful_count = helpful_count + 1 WHERE id = ?').run(postId);
    if (post.user_id !== userId) {
      createNotification(
        post.user_id,
        'goal',
        'Helpful Reaction on Your Post',
        'تفاعل مفيد على مشاركتك',
        `A peer found "${post.title}" helpful in Study Hub.`,
        `وجد أحد الطلاب مشاركتك "${post.title}" مفيدة في Study Hub.`,
        'study-hub'
      );
    }
    res.json({ reacted: true });
  }
});

studyHubRouter.post('/study-hub/posts/:id/save', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const postId = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM hub_post_saves WHERE post_id = ? AND user_id = ?').get(postId, userId);
  if (existing) {
    db.prepare('DELETE FROM hub_post_saves WHERE post_id = ? AND user_id = ?').run(postId, userId);
    res.json({ saved: false });
  } else {
    db.prepare('INSERT INTO hub_post_saves (post_id, user_id) VALUES (?, ?)').run(postId, userId);
    res.json({ saved: true });
  }
});

studyHubRouter.post('/study-hub/posts/:id/comments', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  ensureHubProfile(userId);
  const postId = Number(req.params.id);
  const content = sanitizeText(req.body?.content, 1200);
  if (!content || content.length < 2) {
    res.status(400).json({ error: 'Please write a helpful comment.' });
    return;
  }
  const safety = checkEducationalSafety(content);
  if (!safety.safe) {
    res.status(400).json({ error: safety.reasonEn, errorAr: safety.reasonAr });
    return;
  }
  const post = db.prepare('SELECT id, user_id, title FROM hub_posts WHERE id = ?').get(postId) as
    | { id: number; user_id: number; title: string }
    | undefined;
  if (!post) {
    res.status(404).json({ error: 'Post not found.' });
    return;
  }
  const info = db
    .prepare('INSERT INTO hub_post_comments (post_id, user_id, content) VALUES (?, ?, ?)')
    .run(postId, userId, content);

  if (post.user_id !== userId) {
    createNotification(
      post.user_id,
      'goal',
      'New Reply in Study Hub',
      'رد جديد على مشاركتك',
      `Someone replied to "${post.title}".`,
      `أضاف زميل رداً جديداً على "${post.title}".`,
      'study-hub'
    );
  }
  res.status(201).json({ commentId: Number(info.lastInsertRowid) });
});

studyHubRouter.patch('/study-hub/comments/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const commentId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM hub_post_comments WHERE id = ?').get(commentId) as
    | { user_id: number }
    | undefined;
  if (!existing || existing.user_id !== userId) {
    res.status(403).json({ error: 'You can only edit your own comments.' });
    return;
  }
  const content = sanitizeText(req.body?.content, 1200);
  if (!content) {
    res.status(400).json({ error: 'Comment cannot be empty.' });
    return;
  }
  const safety = checkEducationalSafety(content);
  if (!safety.safe) {
    res.status(400).json({ error: safety.reasonEn, errorAr: safety.reasonAr });
    return;
  }
  db.prepare("UPDATE hub_post_comments SET content = ?, updated_at = datetime('now') WHERE id = ?").run(content, commentId);
  res.json({ ok: true });
});

studyHubRouter.delete('/study-hub/comments/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const commentId = Number(req.params.id);
  const existing = db.prepare('SELECT user_id FROM hub_post_comments WHERE id = ?').get(commentId) as
    | { user_id: number }
    | undefined;
  if (!existing || existing.user_id !== userId) {
    res.status(403).json({ error: 'You can only delete your own comments.' });
    return;
  }
  db.prepare('DELETE FROM hub_post_comments WHERE id = ?').run(commentId);
  res.json({ ok: true });
});

// =========================================================================
// 4. VIRTUAL STUDY ROOMS (SILENT & GROUP DISCUSSION)
// =========================================================================
studyHubRouter.get('/study-hub/rooms', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const type = sanitizeText(req.query.type, 20);
  const rows = db
    .prepare(`
      SELECT r.*, hp.display_name as creator_name, hp.avatar_id as creator_avatar,
        (SELECT COUNT(*) FROM hub_room_participants rp WHERE rp.room_id = r.id AND rp.status = 'joined') as participant_count,
        (SELECT status FROM hub_room_participants rp WHERE rp.room_id = r.id AND rp.user_id = ?) as my_status,
        (SELECT role FROM hub_room_participants rp WHERE rp.room_id = r.id AND rp.user_id = ?) as my_role
      FROM hub_rooms r
      LEFT JOIN hub_profiles hp ON hp.user_id = r.creator_user_id
      WHERE r.status = 'active'
      ORDER BY r.id DESC
    `)
    .all(userId, userId) as Array<Record<string, unknown>>;

  const filtered = type && type !== 'all' ? rows.filter((r) => r.room_type === type) : rows;
  res.json({ rooms: filtered });
});

studyHubRouter.post('/study-hub/rooms', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  ensureHubProfile(userId);
  const roomType = req.body?.roomType === 'discussion' ? 'discussion' : 'silent';
  const name = sanitizeText(req.body?.name, 140);
  const description = sanitizeText(req.body?.description, 500);
  const subjectName = sanitizeText(req.body?.subjectName, 60) || 'General';
  const topicName = sanitizeText(req.body?.topicName, 120);
  const accessType = req.body?.accessType === 'restricted' ? 'restricted' : 'public';
  const participantLimit = Math.min(50, Math.max(2, Number(req.body?.participantLimit) || 15));
  const durationMinutes = Math.min(120, Math.max(15, Number(req.body?.durationMinutes) || 45));
  const initialGoal = sanitizeText(req.body?.initialGoal, 160);

  if (!name || name.length < 3) {
    res.status(400).json({ error: 'Please provide a room name.', errorAr: 'يرجى إدخال اسم واضح لغرفة المذاكرة.' });
    return;
  }
  const safety = checkEducationalSafety(`${name} ${description} ${initialGoal}`);
  if (!safety.safe) {
    res.status(400).json({ error: safety.reasonEn, errorAr: safety.reasonAr });
    return;
  }

  const info = db
    .prepare(`
      INSERT INTO hub_rooms (creator_user_id, room_type, name, description, subject_name, topic_name, access_type, participant_limit, duration_minutes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(userId, roomType, name, description, subjectName, topicName, accessType, participantLimit, durationMinutes);
  const roomId = Number(info.lastInsertRowid);

  db.prepare("INSERT INTO hub_room_participants (room_id, user_id, role, status) VALUES (?, ?, 'host', 'joined')").run(
    roomId,
    userId
  );

  if (initialGoal) {
    db.prepare('INSERT INTO hub_room_goals (room_id, created_by, title) VALUES (?, ?, ?)').run(roomId, userId, initialGoal);
  }

  res.status(201).json({ roomId });
});

studyHubRouter.get('/study-hub/rooms/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const roomId = Number(req.params.id);
  const blocked = getBlockedUserIds(userId);
  const room = db
    .prepare(`
      SELECT r.*, hp.display_name as creator_name, hp.avatar_id as creator_avatar
      FROM hub_rooms r
      LEFT JOIN hub_profiles hp ON hp.user_id = r.creator_user_id
      WHERE r.id = ?
    `)
    .get(roomId) as Record<string, unknown> | undefined;

  if (!room) {
    res.status(404).json({ error: 'Study room not found.' });
    return;
  }

  const participants = (
    db
      .prepare(`
        SELECT rp.user_id, rp.role, rp.status, rp.joined_at, hp.display_name, hp.avatar_id
        FROM hub_room_participants rp
        LEFT JOIN hub_profiles hp ON hp.user_id = rp.user_id
        WHERE rp.room_id = ? AND rp.status IN ('joined', 'pending')
        ORDER BY (rp.role = 'host') DESC, rp.joined_at ASC
      `)
      .all(roomId) as Array<Record<string, unknown>>
  ).filter((p) => !blocked.has(Number(p.user_id)));

  const myPart = participants.find((p) => Number(p.user_id) === userId);
  const goals = db
    .prepare(`
      SELECT g.*,
        COALESCE((SELECT gp.completed FROM hub_room_goal_progress gp WHERE gp.goal_id = g.id AND gp.user_id = ?), 0) as my_completed,
        (SELECT COUNT(*) FROM hub_room_goal_progress gp WHERE gp.goal_id = g.id AND gp.completed = 1) as completed_count
      FROM hub_room_goals g
      WHERE g.room_id = ?
      ORDER BY g.id ASC
    `)
    .all(userId, roomId);

  const messages = (
    db
      .prepare(`
        SELECT m.*, hp.display_name, hp.avatar_id
        FROM hub_room_messages m
        LEFT JOIN hub_profiles hp ON hp.user_id = m.user_id
        WHERE m.room_id = ? AND m.moderation_status = 'approved'
        ORDER BY m.created_at ASC
        LIMIT 80
      `)
      .all(roomId) as Array<Record<string, unknown>>
  ).filter((m) => !blocked.has(Number(m.user_id)));

  res.json({
    room,
    participants: participants.filter((p) => p.status === 'joined'),
    pendingRequests: room.creator_user_id === userId ? participants.filter((p) => p.status === 'pending') : [],
    myStatus: myPart ? myPart.status : 'none',
    myRole: myPart ? myPart.role : 'none',
    goals,
    messages,
  });
});

studyHubRouter.post('/study-hub/rooms/:id/join', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  ensureHubProfile(userId);
  const roomId = Number(req.params.id);
  const room = db.prepare('SELECT * FROM hub_rooms WHERE id = ?').get(roomId) as Record<string, unknown> | undefined;
  if (!room) {
    res.status(404).json({ error: 'Room not found.' });
    return;
  }

  const joinedCount = (
    db.prepare("SELECT COUNT(*) as c FROM hub_room_participants WHERE room_id = ? AND status = 'joined'").get(roomId) as {
      c: number;
    }
  ).c;
  if (joinedCount >= Number(room.participant_limit)) {
    res.status(409).json({ error: 'Room is at full capacity.', errorAr: 'الغرفة مكتملة العدد حالياً.' });
    return;
  }

  const nextStatus = room.access_type === 'restricted' && Number(room.creator_user_id) !== userId ? 'pending' : 'joined';
  db.prepare(`
    INSERT INTO hub_room_participants (room_id, user_id, role, status)
    VALUES (?, ?, 'member', ?)
    ON CONFLICT(room_id, user_id) DO UPDATE SET status = excluded.status
  `).run(roomId, userId, nextStatus);

  if (nextStatus === 'pending') {
    createNotification(
      Number(room.creator_user_id),
      'goal',
      'Study Room Join Request',
      'طلب انضمام لغرفة مذاكرة',
      `A student requested to join "${room.name}".`,
      `طلب طالب الانضمام إلى غرفة "${room.name}".`,
      'study-hub'
    );
  }
  broadcastHubEvent(`room:${roomId}`, 'room:participants', { roomId });
  res.json({ status: nextStatus });
});

studyHubRouter.post('/study-hub/rooms/:id/approve', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const roomId = Number(req.params.id);
  const targetId = Number(req.body?.targetUserId);
  const approve = Boolean(req.body?.approve);
  const room = db.prepare('SELECT creator_user_id, name FROM hub_rooms WHERE id = ?').get(roomId) as
    | { creator_user_id: number; name: string }
    | undefined;
  if (!room || room.creator_user_id !== userId) {
    res.status(403).json({ error: 'Only the room host can manage requests.' });
    return;
  }
  db.prepare('UPDATE hub_room_participants SET status = ? WHERE room_id = ? AND user_id = ?').run(
    approve ? 'joined' : 'removed',
    roomId,
    targetId
  );
  if (approve) {
    createNotification(
      targetId,
      'goal',
      'Room Request Approved',
      'تمت الموافقة على انضمامك',
      `You were admitted to "${room.name}".`,
      `تمت الموافقة على انضمامك إلى غرفة "${room.name}".`,
      'study-hub'
    );
  }
  broadcastHubEvent(`room:${roomId}`, 'room:participants', { roomId });
  res.json({ ok: true });
});

studyHubRouter.post('/study-hub/rooms/:id/leave', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const roomId = Number(req.params.id);
  db.prepare("UPDATE hub_room_participants SET status = 'left' WHERE room_id = ? AND user_id = ?").run(roomId, userId);
  broadcastHubEvent(`room:${roomId}`, 'room:participants', { roomId });
  res.json({ ok: true });
});

studyHubRouter.post('/study-hub/rooms/:id/goals', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const roomId = Number(req.params.id);
  const title = sanitizeText(req.body?.title, 180);
  if (!title) {
    res.status(400).json({ error: 'Goal title is required.' });
    return;
  }
  const part = db
    .prepare("SELECT id FROM hub_room_participants WHERE room_id = ? AND user_id = ? AND status = 'joined'")
    .get(roomId, userId);
  if (!part) {
    res.status(403).json({ error: 'Join the room to add shared goals.' });
    return;
  }
  const info = db.prepare('INSERT INTO hub_room_goals (room_id, created_by, title) VALUES (?, ?, ?)').run(roomId, userId, title);
  const goalId = Number(info.lastInsertRowid);
  const goalRow = db.prepare('SELECT * FROM hub_room_goals WHERE id = ?').get(goalId) as Record<string, unknown> | undefined;
  if (goalRow) {
    broadcastHubEvent(`room:${roomId}`, 'room:goal_added', {
      goal: { ...goalRow, my_completed: 0, completed_count: 0 },
    });
  }
  res.status(201).json({ goalId });
});

studyHubRouter.patch('/study-hub/rooms/:id/goals/:goalId/toggle', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const roomId = Number(req.params.id);
  const goalId = Number(req.params.goalId);
  const part = db
    .prepare("SELECT id FROM hub_room_participants WHERE room_id = ? AND user_id = ? AND status = 'joined'")
    .get(roomId, userId);
  if (!part) {
    res.status(403).json({ error: 'Join the room first.' });
    return;
  }
  const existing = db
    .prepare('SELECT completed FROM hub_room_goal_progress WHERE goal_id = ? AND user_id = ?')
    .get(goalId, userId) as { completed: number } | undefined;
  const nextVal = existing?.completed ? 0 : 1;
  db.prepare(`
    INSERT INTO hub_room_goal_progress (goal_id, user_id, completed, completed_at)
    VALUES (?, ?, ?, CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END)
    ON CONFLICT(goal_id, user_id) DO UPDATE SET
      completed = excluded.completed,
      completed_at = excluded.completed_at
  `).run(goalId, userId, nextVal, nextVal);

  if (nextVal === 1) {
    awardPoints(userId, 10, 'study_room', roomId, 'Completed shared Study Room goal', 'إتمام هدف مشترك في غرفة المذاكرة');
    tryUnlockAchievement(
      userId,
      'hub_study_room_supporter',
      'Study Room Supporter',
      'رفيق غرفة المذاكرة',
      'Completed a shared study goal inside a virtual Study Room.',
      'أتممت هدف مذاكرة مشترك داخل غرفة المذاكرة.',
      30
    );
    recalculateStudentState(userId);
  }
  const countRow = db
    .prepare('SELECT COUNT(*) as c FROM hub_room_goal_progress WHERE goal_id = ? AND completed = 1')
    .get(goalId) as { c: number };
  broadcastHubEvent(`room:${roomId}`, 'room:goal_toggled', {
    goalId,
    userId,
    completed: Boolean(nextVal),
    completed_count: Number(countRow?.c || 0),
  });
  res.json({ completed: Boolean(nextVal) });
});

studyHubRouter.post('/study-hub/rooms/:id/timer', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const roomId = Number(req.params.id);
  const action = req.body?.action === 'pause' ? 'pause' : req.body?.action === 'reset' ? 'reset' : 'start';
  const room = db.prepare('SELECT creator_user_id, duration_minutes FROM hub_rooms WHERE id = ?').get(roomId) as
    | { creator_user_id: number; duration_minutes: number }
    | undefined;
  const isJoined = db
    .prepare("SELECT id FROM hub_room_participants WHERE room_id = ? AND user_id = ? AND status = 'joined'")
    .get(roomId, userId);
  if (!room || !isJoined) {
    res.status(403).json({ error: 'Join the room to control the session timer.' });
    return;
  }
  const running = action === 'pause' ? 0 : 1;
  db.prepare("UPDATE hub_rooms SET timer_running = ?, timer_started_at = datetime('now') WHERE id = ?").run(running, roomId);
  broadcastHubEvent(`room:${roomId}`, 'room:timer', {
    timerRunning: Boolean(running),
    action,
    userId,
    durationMinutes: Number(room.duration_minutes || 45),
  });
  res.json({ timerRunning: Boolean(running) });
});

studyHubRouter.post('/study-hub/rooms/:id/messages', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  ensureHubProfile(userId);
  const roomId = Number(req.params.id);
  const part = db
    .prepare("SELECT id FROM hub_room_participants WHERE room_id = ? AND user_id = ? AND status = 'joined'")
    .get(roomId, userId);
  if (!part) {
    res.status(403).json({ error: 'Join the room to share notes or discussion.' });
    return;
  }
  const content = sanitizeText(req.body?.content, 1000);
  const msgType = sanitizeText(req.body?.messageType, 20) || 'discussion';
  const urlRaw = sanitizeText(req.body?.resourceUrl, 300);
  if (!content) {
    res.status(400).json({ error: 'Message cannot be empty.' });
    return;
  }
  const safety = checkEducationalSafety(content);
  if (!safety.safe) {
    res.status(400).json({ error: safety.reasonEn, errorAr: safety.reasonAr });
    return;
  }
  let cleanUrl = '';
  if (urlRaw) {
    const v = validateUrl(urlRaw);
    if (!v.valid) {
      res.status(400).json({ error: v.errorEn, errorAr: v.errorAr });
      return;
    }
    cleanUrl = v.data || '';
  }

  const info = db
    .prepare('INSERT INTO hub_room_messages (room_id, user_id, message_type, content, resource_url) VALUES (?, ?, ?, ?, ?)')
    .run(roomId, userId, msgType, content, cleanUrl);
  const msgRow = db
    .prepare(`
      SELECT m.*, hp.display_name, hp.avatar_id
      FROM hub_room_messages m
      LEFT JOIN hub_profiles hp ON hp.user_id = m.user_id
      WHERE m.id = ?
    `)
    .get(Number(info.lastInsertRowid));
  if (msgRow) {
    broadcastHubEvent(`room:${roomId}`, 'room:message', { message: msgRow });
  }
  res.status(201).json({ ok: true, message: msgRow });
});

// =========================================================================
// 5. STUDY SQUADS & WORKSPACES
// =========================================================================
studyHubRouter.get('/study-hub/squads', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const profile = ensureHubProfile(userId);
  const mySubjects = new Set(profile.subjects.map((s) => s.toLowerCase()));

  const rows = db
    .prepare(`
      SELECT s.*,
        (SELECT COUNT(*) FROM hub_squad_members sm WHERE sm.squad_id = s.id AND sm.status = 'joined') as member_count,
        (SELECT status FROM hub_squad_members sm WHERE sm.squad_id = s.id AND sm.user_id = ?) as my_status,
        (SELECT role FROM hub_squad_members sm WHERE sm.squad_id = s.id AND sm.user_id = ?) as my_role
      FROM hub_squads s
      ORDER BY (my_status = 'joined') DESC, s.id DESC
    `)
    .all(userId, userId) as Array<Record<string, unknown>>;

  const squads = rows.map((s) => {
    const subjects = parseJsonArr(s.subjects_json);
    const sharedSubjects = subjects.filter((sub) => mySubjects.has(sub.toLowerCase()));
    const matchScore =
      sharedSubjects.length * 30 + (s.collaboration_style === profile.collaborationStyle ? 20 : 0) + 10;
    const members = db
      .prepare(`
        SELECT hp.user_id, hp.display_name, hp.avatar_id, sm.role
        FROM hub_squad_members sm
        JOIN hub_profiles hp ON hp.user_id = sm.user_id
        WHERE sm.squad_id = ? AND sm.status = 'joined'
        LIMIT 6
      `)
      .all(s.id);
    return {
      ...s,
      subjects,
      sharedSubjects,
      matchScore: Math.min(99, matchScore),
      members,
    };
  });

  res.json({ squads });
});

studyHubRouter.post('/study-hub/squads', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  ensureHubProfile(userId);
  const name = sanitizeText(req.body?.name, 120);
  const description = sanitizeText(req.body?.description, 500);
  const goalsText = sanitizeText(req.body?.goalsText, 300);
  const avatarKey = sanitizeText(req.body?.avatarKey, 20) || 'flag';
  const style = sanitizeText(req.body?.collaborationStyle, 30) || 'balanced';
  const accessType = req.body?.accessType === 'approval' ? 'approval' : 'open';
  const limit = Math.min(30, Math.max(2, Number(req.body?.participantLimit) || 12));
  const subjects = Array.isArray(req.body?.subjects)
    ? req.body.subjects.map((s: unknown) => sanitizeText(s, 40)).filter(Boolean)
    : ['General'];

  if (!name || name.length < 3) {
    res.status(400).json({ error: 'Please provide a squad name.', errorAr: 'يرجى إدخال اسم الفريق الدراسي.' });
    return;
  }
  const safety = checkEducationalSafety(`${name} ${description} ${goalsText}`);
  if (!safety.safe) {
    res.status(400).json({ error: safety.reasonEn, errorAr: safety.reasonAr });
    return;
  }

  const info = db
    .prepare(`
      INSERT INTO hub_squads (creator_user_id, name, avatar_key, description, subjects_json, goals_text, collaboration_style, access_type, participant_limit)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(userId, name, avatarKey, description, JSON.stringify(subjects), goalsText, style, accessType, limit);
  const squadId = Number(info.lastInsertRowid);
  db.prepare("INSERT INTO hub_squad_members (squad_id, user_id, role, status) VALUES (?, ?, 'owner', 'joined')").run(
    squadId,
    userId
  );

  res.status(201).json({ squadId });
});

studyHubRouter.get('/study-hub/squads/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const squadId = Number(req.params.id);
  const blocked = getBlockedUserIds(userId);
  const squad = db.prepare('SELECT * FROM hub_squads WHERE id = ?').get(squadId) as Record<string, unknown> | undefined;
  if (!squad) {
    res.status(404).json({ error: 'Squad not found.' });
    return;
  }

  const members = (
    db
      .prepare(`
        SELECT sm.user_id, sm.role, sm.status, sm.joined_at, hp.display_name, hp.avatar_id
        FROM hub_squad_members sm
        LEFT JOIN hub_profiles hp ON hp.user_id = sm.user_id
        WHERE sm.squad_id = ? AND sm.status IN ('joined', 'pending')
      `)
      .all(squadId) as Array<Record<string, unknown>>
  ).filter((m) => !blocked.has(Number(m.user_id)));

  const myMember = members.find((m) => Number(m.user_id) === userId);
  const messages = (
    db
      .prepare(`
        SELECT m.*, hp.display_name, hp.avatar_id
        FROM hub_squad_messages m
        LEFT JOIN hub_profiles hp ON hp.user_id = m.user_id
        WHERE m.squad_id = ? AND m.moderation_status = 'approved'
        ORDER BY m.created_at ASC
        LIMIT 80
      `)
      .all(squadId) as Array<Record<string, unknown>>
  ).filter((m) => !blocked.has(Number(m.user_id)));

  const tasks = db.prepare('SELECT * FROM hub_squad_tasks WHERE squad_id = ? ORDER BY is_completed ASC, id DESC').all(squadId);

  res.json({
    squad: { ...squad, subjects: parseJsonArr(squad.subjects_json) },
    members: members.filter((m) => m.status === 'joined'),
    pendingRequests: myMember && (myMember.role === 'owner' || myMember.role === 'moderator')
      ? members.filter((m) => m.status === 'pending')
      : [],
    myStatus: myMember ? myMember.status : 'none',
    myRole: myMember ? myMember.role : 'none',
    messages,
    tasks,
  });
});

studyHubRouter.post('/study-hub/squads/:id/join', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  ensureHubProfile(userId);
  const squadId = Number(req.params.id);
  const squad = db.prepare('SELECT * FROM hub_squads WHERE id = ?').get(squadId) as Record<string, unknown> | undefined;
  if (!squad) {
    res.status(404).json({ error: 'Squad not found.' });
    return;
  }
  const status = squad.access_type === 'approval' && Number(squad.creator_user_id) !== userId ? 'pending' : 'joined';
  db.prepare(`
    INSERT INTO hub_squad_members (squad_id, user_id, role, status)
    VALUES (?, ?, 'member', ?)
    ON CONFLICT(squad_id, user_id) DO UPDATE SET status = excluded.status
  `).run(squadId, userId, status);

  if (status === 'joined') {
    tryUnlockAchievement(
      userId,
      'hub_team_player',
      'Team Player',
      'نجم العمل الجماعي',
      'Joined a Study Squad and collaborated with peers.',
      'انضممت إلى فريق دراسي وشاركت في التعلم التعاوني.',
      25
    );
  }
  res.json({ status });
});

studyHubRouter.post('/study-hub/squads/:id/leave', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM hub_squad_members WHERE squad_id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
  res.json({ ok: true });
});

studyHubRouter.post('/study-hub/squads/:id/messages', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const squadId = Number(req.params.id);
  const content = sanitizeText(req.body?.content, 1000);
  if (!content) {
    res.status(400).json({ error: 'Message required.' });
    return;
  }
  const safety = checkEducationalSafety(content);
  if (!safety.safe) {
    res.status(400).json({ error: safety.reasonEn, errorAr: safety.reasonAr });
    return;
  }
  const mem = db
    .prepare("SELECT id FROM hub_squad_members WHERE squad_id = ? AND user_id = ? AND status = 'joined'")
    .get(squadId, userId);
  if (!mem) {
    res.status(403).json({ error: 'Join the squad to participate in discussion.' });
    return;
  }
  const info = db
    .prepare('INSERT INTO hub_squad_messages (squad_id, user_id, content) VALUES (?, ?, ?)')
    .run(squadId, userId, content);
  const msgRow = db
    .prepare(`
      SELECT m.*, hp.display_name, hp.avatar_id
      FROM hub_squad_messages m
      LEFT JOIN hub_profiles hp ON hp.user_id = m.user_id
      WHERE m.id = ?
    `)
    .get(Number(info.lastInsertRowid));
  if (msgRow) {
    broadcastHubEvent(`squad:${squadId}`, 'squad:message', { message: msgRow });
  }
  res.status(201).json({ ok: true, message: msgRow });
});

studyHubRouter.post('/study-hub/squads/:id/tasks', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const squadId = Number(req.params.id);
  const title = sanitizeText(req.body?.title, 180);
  const subjectName = sanitizeText(req.body?.subjectName, 60);
  if (!title) {
    res.status(400).json({ error: 'Task title is required.' });
    return;
  }
  const mem = db
    .prepare("SELECT id FROM hub_squad_members WHERE squad_id = ? AND user_id = ? AND status = 'joined'")
    .get(squadId, userId);
  if (!mem) {
    res.status(403).json({ error: 'Join the squad to add shared goals.' });
    return;
  }
  const info = db
    .prepare('INSERT INTO hub_squad_tasks (squad_id, created_by, title, subject_name) VALUES (?, ?, ?, ?)')
    .run(squadId, userId, title, subjectName);
  const taskRow = db.prepare('SELECT * FROM hub_squad_tasks WHERE id = ?').get(Number(info.lastInsertRowid));
  if (taskRow) {
    broadcastHubEvent(`squad:${squadId}`, 'squad:task_added', { task: taskRow });
  }
  res.status(201).json({ ok: true, task: taskRow });
});

studyHubRouter.patch('/study-hub/squads/:id/tasks/:taskId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const squadId = Number(req.params.id);
  const taskId = Number(req.params.taskId);
  const mem = db
    .prepare("SELECT id FROM hub_squad_members WHERE squad_id = ? AND user_id = ? AND status = 'joined'")
    .get(squadId, userId);
  if (!mem) {
    res.status(403).json({ error: 'Join the squad first.' });
    return;
  }
  const task = db.prepare('SELECT is_completed FROM hub_squad_tasks WHERE id = ? AND squad_id = ?').get(taskId, squadId) as
    | { is_completed: number }
    | undefined;
  if (!task) {
    res.status(404).json({ error: 'Squad task not found.' });
    return;
  }
  const nextVal = task.is_completed ? 0 : 1;
  db.prepare('UPDATE hub_squad_tasks SET is_completed = ? WHERE id = ?').run(nextVal, taskId);
  broadcastHubEvent(`squad:${squadId}`, 'squad:task_toggled', { taskId, is_completed: nextVal });
  res.json({ ok: true, is_completed: nextVal });
});

// =========================================================================
// 6. CHALLENGE ARENA (VERIFIED QUESTIONS & REAL GRADING)
// =========================================================================
studyHubRouter.get('/study-hub/challenges', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const viewer2 = db
    .prepare("SELECT sp.specialty, es.code as system_code FROM student_profiles sp LEFT JOIN educational_systems es ON es.id = sp.educational_system_id WHERE sp.user_id = ?")
    .get(userId) as { specialty?: string; system_code?: string } | undefined;
  const spec2 = String(viewer2?.specialty || 'programming_ai').toLowerCase();
  const ATS_SUBJ = ['programming_ai', 'plc_electrical', 'mechatronics', 'networks_telecom', 'renewable_energy', 'safety'];
  const allRows = db.prepare('SELECT * FROM hub_challenges ORDER BY id ASC').all() as Array<Record<string, unknown>>;
  const rowsVisible = allRows.filter((c) => {
    const sn = String(c.subject_name || '').toLowerCase();
    if (!ATS_SUBJ.includes(sn)) return true;
    return viewer2?.system_code === 'applied_tech' && (sn === 'safety' || sn === spec2);
  });
  const rows = viewer2?.system_code === 'applied_tech'
    ? [...rowsVisible.filter((c) => ATS_SUBJ.includes(String(c.subject_name || '').toLowerCase())), ...rowsVisible.filter((c) => !ATS_SUBJ.includes(String(c.subject_name || '').toLowerCase()))]
    : rowsVisible;
  const myAttempts = db
    .prepare('SELECT * FROM hub_challenge_attempts WHERE user_id = ? ORDER BY completed_at DESC')
    .all(userId) as Array<Record<string, unknown>>;

  const challenges = rows.map((c) => {
    let qs: Array<Record<string, unknown>> = [];
    try {
      qs = JSON.parse(String(c.questions_json || '[]'));
    } catch {
      qs = [];
    }
    const attempts = myAttempts.filter((a) => Number(a.challenge_id) === Number(c.id));
    const bestScore = attempts.reduce((m, a) => Math.max(m, Number(a.percentage || 0)), 0);
    return {
      id: c.id,
      challenge_type: c.challenge_type,
      title_ar: c.title_ar,
      title_en: c.title_en,
      description_ar: c.description_ar,
      description_en: c.description_en,
      subject_name: c.subject_name,
      topic_name: c.topic_name,
      objective_ar: c.objective_ar,
      objective_en: c.objective_en,
      difficulty: c.difficulty,
      time_limit_minutes: c.time_limit_minutes,
      xp_reward: c.xp_reward,
      ends_at: c.ends_at,
      questions: qs.map((q) => ({
        id: q.id,
        prompt: q.prompt,
        options: q.options,
      })),
      myAttemptCount: attempts.length,
      myBestPercentage: bestScore,
      passed: attempts.some((a) => Boolean(a.passed)),
    };
  });

  res.json({ challenges, recentAttempts: myAttempts.slice(0, 10) });
});

studyHubRouter.post('/study-hub/challenges/:id/submit', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const challengeId = Number(req.params.id);
  const answersMap = (req.body?.answers || {}) as Record<string, string>;
  const challenge = db.prepare('SELECT * FROM hub_challenges WHERE id = ?').get(challengeId) as
    | Record<string, unknown>
    | undefined;
  if (!challenge) {
    res.status(404).json({ error: 'Challenge not found.' });
    return;
  }

  const questions = JSON.parse(String(challenge.questions_json || '[]')) as Array<{
    id: string;
    prompt: string;
    options: string[];
    correctAnswer: string;
    explanation: string;
  }>;

  if (questions.length === 0) {
    res.status(400).json({ error: 'Challenge has no verified questions.' });
    return;
  }

  let score = 0;
  const review = questions.map((q) => {
    const userAnswer = String(answersMap[q.id] || '').trim();
    const isCorrect = userAnswer === q.correctAnswer;
    if (isCorrect) score += 1;
    return {
      questionId: q.id,
      prompt: q.prompt,
      userAnswer,
      correctAnswer: q.correctAnswer,
      isCorrect,
      explanation: q.explanation,
    };
  });

  const percentage = Math.round((score / questions.length) * 100);
  const passed = percentage >= 60 ? 1 : 0;

  const priorPass = db
    .prepare('SELECT id FROM hub_challenge_attempts WHERE challenge_id = ? AND user_id = ? AND passed = 1 LIMIT 1')
    .get(challengeId, userId);

  let xpAwarded = 0;
  if (passed && !priorPass) {
    xpAwarded = Number(challenge.xp_reward || 60);
    awardPoints(
      userId,
      xpAwarded,
      'study_hub_challenge',
      challengeId,
      `Passed Study Hub challenge: ${challenge.title_en}`,
      `اجتياز تحدي Study Hub: ${challenge.title_ar}`
    );
    tryUnlockAchievement(
      userId,
      'hub_challenge_achiever',
      'Challenge Achiever',
      'بطل التحديات',
      'Completed a verified Study Hub Challenge with passing accuracy.',
      'أتممت تحدياً تعليمياً موثقاً في ساحة التحديات بنجاح.',
      40
    );
    recalculateStudentState(userId);
  }

  db.prepare(`
    INSERT INTO hub_challenge_attempts (challenge_id, user_id, score, total_questions, percentage, answers_json, passed, xp_awarded)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(challengeId, userId, score, questions.length, percentage, JSON.stringify(review), passed, xpAwarded);

  res.json({
    score,
    totalQuestions: questions.length,
    percentage,
    passed: Boolean(passed),
    xpAwarded,
    review,
  });
});

// =========================================================================
// 7. KNOWLEDGE LIBRARY & IMPORT TO MY MATERIALS
// =========================================================================
studyHubRouter.get('/study-hub/resources', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const blocked = getBlockedUserIds(userId);
  const subject = sanitizeText(req.query.subject, 60).toLowerCase();
  const type = sanitizeText(req.query.type, 40);
  const q = sanitizeText(req.query.q, 120).toLowerCase();

  const rows = (
    db
      .prepare(`
        SELECT r.*, hp.display_name as author_name, hp.avatar_id as author_avatar,
          EXISTS(SELECT 1 FROM hub_resource_saves rs WHERE rs.resource_id = r.id AND rs.user_id = ?) as i_saved,
          EXISTS(SELECT 1 FROM hub_resource_votes rv WHERE rv.resource_id = r.id AND rv.user_id = ?) as i_voted
        FROM hub_resources r
        LEFT JOIN hub_profiles hp ON hp.user_id = r.user_id
        WHERE r.moderation_status = 'approved'
        ORDER BY r.helpful_count DESC, r.created_at DESC
      `)
      .all(userId, userId) as Array<Record<string, unknown>>
  ).filter((r) => {
    if (blocked.has(Number(r.user_id))) return false;
    if (subject && subject !== 'all' && !String(r.subject_name || '').toLowerCase().includes(subject)) return false;
    if (type && type !== 'all' && r.resource_type !== type) return false;
    if (q) {
      const hay = `${r.title} ${r.description} ${r.subject_name} ${r.topic_name}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  res.json({ resources: rows });
});

studyHubRouter.post('/study-hub/resources', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  ensureHubProfile(userId);
  const title = sanitizeText(req.body?.title, 180);
  const description = sanitizeText(req.body?.description, 500);
  const subjectName = sanitizeText(req.body?.subjectName, 60) || 'General';
  const topicName = sanitizeText(req.body?.topicName, 120);
  const resourceType = sanitizeText(req.body?.resourceType, 40) || 'summary';
  const contentText = sanitizeText(req.body?.contentText, 8000);
  const urlRaw = sanitizeText(req.body?.externalUrl, 400);

  if (!title || (!contentText && !urlRaw)) {
    res.status(400).json({
      error: 'Please enter a resource title and content or link.',
      errorAr: 'يرجى إدخال عنوان المصدر والمحتوى أو الرابط التعليمي.',
    });
    return;
  }

  const safety = checkEducationalSafety(`${title} ${description} ${contentText}`);
  if (!safety.safe) {
    res.status(400).json({ error: safety.reasonEn, errorAr: safety.reasonAr });
    return;
  }

  let externalUrl = '';
  if (urlRaw) {
    const v = validateUrl(urlRaw);
    if (!v.valid) {
      res.status(400).json({ error: v.errorEn, errorAr: v.errorAr });
      return;
    }
    externalUrl = v.data || '';
  }

  const info = db
    .prepare(`
      INSERT INTO hub_resources (user_id, title, description, subject_name, topic_name, resource_type, content_text, external_url)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(userId, title, description, subjectName, topicName, resourceType, contentText, externalUrl);

  tryUnlockAchievement(
    userId,
    'hub_knowledge_sharer',
    'Knowledge Sharer',
    'ناشر المعرفة',
    'Shared an educational summary or learning resource in Knowledge Library.',
    'شاركت ملخصاً أو مصدراً تعليمياً في المكتبة المعرفية.',
    30
  );

  res.status(201).json({ resourceId: Number(info.lastInsertRowid) });
});

studyHubRouter.patch('/study-hub/resources/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const resourceId = Number(req.params.id);
  const existing = db.prepare('SELECT user_id FROM hub_resources WHERE id = ?').get(resourceId) as
    | { user_id: number }
    | undefined;
  if (!existing || existing.user_id !== userId) {
    res.status(403).json({ error: 'You can only edit your own resources.' });
    return;
  }
  const description = sanitizeText(req.body?.description, 500);
  db.prepare("UPDATE hub_resources SET description = ?, updated_at = datetime('now') WHERE id = ?").run(
    description,
    resourceId
  );
  res.json({ ok: true });
});

studyHubRouter.delete('/study-hub/resources/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const resourceId = Number(req.params.id);
  const existing = db.prepare('SELECT user_id FROM hub_resources WHERE id = ?').get(resourceId) as
    | { user_id: number }
    | undefined;
  if (!existing || existing.user_id !== userId) {
    res.status(403).json({ error: 'You can only remove your own resources.' });
    return;
  }
  db.prepare('DELETE FROM hub_resources WHERE id = ?').run(resourceId);
  res.json({ ok: true });
});

studyHubRouter.post('/study-hub/resources/:id/save', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const resourceId = Number(req.params.id);
  const existing = db
    .prepare('SELECT id FROM hub_resource_saves WHERE resource_id = ? AND user_id = ?')
    .get(resourceId, userId);
  if (existing) {
    db.prepare('DELETE FROM hub_resource_saves WHERE resource_id = ? AND user_id = ?').run(resourceId, userId);
    db.prepare('UPDATE hub_resources SET saves_count = MAX(0, saves_count - 1) WHERE id = ?').run(resourceId);
    res.json({ saved: false });
  } else {
    db.prepare('INSERT INTO hub_resource_saves (resource_id, user_id) VALUES (?, ?)').run(resourceId, userId);
    db.prepare('UPDATE hub_resources SET saves_count = saves_count + 1 WHERE id = ?').run(resourceId);
    res.json({ saved: true });
  }
});

studyHubRouter.post('/study-hub/resources/:id/vote', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const resourceId = Number(req.params.id);
  const existing = db
    .prepare('SELECT id FROM hub_resource_votes WHERE resource_id = ? AND user_id = ?')
    .get(resourceId, userId);
  if (existing) {
    db.prepare('DELETE FROM hub_resource_votes WHERE resource_id = ? AND user_id = ?').run(resourceId, userId);
    db.prepare('UPDATE hub_resources SET helpful_count = MAX(0, helpful_count - 1) WHERE id = ?').run(resourceId);
    res.json({ voted: false });
  } else {
    db.prepare('INSERT INTO hub_resource_votes (resource_id, user_id) VALUES (?, ?)').run(resourceId, userId);
    db.prepare('UPDATE hub_resources SET helpful_count = helpful_count + 1 WHERE id = ?').run(resourceId);
    res.json({ voted: true });
  }
});

studyHubRouter.post('/study-hub/resources/:id/copy-to-materials', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const resourceId = Number(req.params.id);
  const resource = db.prepare('SELECT * FROM hub_resources WHERE id = ?').get(resourceId) as
    | Record<string, unknown>
    | undefined;
  if (!resource) {
    res.status(404).json({ error: 'Resource not found.' });
    return;
  }

  const matchedSubject = db
    .prepare('SELECT id FROM subjects WHERE user_id = ? AND lower(name) = lower(?) LIMIT 1')
    .get(userId, String(resource.subject_name || '')) as { id: number } | undefined;

  const matType = resource.external_url ? 'link' : 'note';
  const bodyText = String(resource.content_text || resource.description || resource.title);
  const info = db
    .prepare(`
      INSERT INTO materials (user_id, subject_id, title, description, type, content_category, url, summary, raw_text, ai_processed, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'ready')
    `)
    .run(
      userId,
      matchedSubject?.id ?? null,
      String(resource.title),
      String(resource.description || ''),
      matType,
      'note',
      String(resource.external_url || ''),
      String(resource.description || bodyText.slice(0, 200)),
      bodyText
    );
  const materialId = Number(info.lastInsertRowid);
  db.prepare('INSERT INTO material_chunks (material_id, user_id, chunk_index, page_number, content) VALUES (?, ?, 0, 1, ?)').run(
    materialId,
    userId,
    bodyText
  );
  res.status(201).json({ materialId });
});

// =========================================================================
// 8. PROJECT COLLABORATION
// =========================================================================
studyHubRouter.get('/study-hub/projects', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const rows = db
    .prepare(`
      SELECT pr.*, hp.display_name as owner_name
      FROM hub_projects pr
      LEFT JOIN hub_profiles hp ON hp.user_id = pr.owner_user_id
      LEFT JOIN hub_project_members pm ON pm.project_id = pr.id AND pm.user_id = ?
      WHERE pm.user_id = ? OR pr.owner_user_id = ?
      ORDER BY pr.id DESC
    `)
    .all(userId, userId, userId) as Array<Record<string, unknown>>;

  const projects = rows.map((pr) => {
    const tasks = db
      .prepare(`
        SELECT pt.*, hp.display_name as assignee_name, hp.avatar_id as assignee_avatar
        FROM hub_project_tasks pt
        LEFT JOIN hub_profiles hp ON hp.user_id = pt.assigned_user_id
        WHERE pt.project_id = ?
        ORDER BY pt.id ASC
      `)
      .all(pr.id) as Array<Record<string, unknown>>;
    const members = db
      .prepare(`
        SELECT pm.user_id, pm.role, hp.display_name, hp.avatar_id
        FROM hub_project_members pm
        LEFT JOIN hub_profiles hp ON hp.user_id = pm.user_id
        WHERE pm.project_id = ?
      `)
      .all(pr.id);
    const activity = db
      .prepare(`
        SELECT pa.*, hp.display_name
        FROM hub_project_activity pa
        LEFT JOIN hub_profiles hp ON hp.user_id = pa.user_id
        WHERE pa.project_id = ?
        ORDER BY pa.id DESC
        LIMIT 12
      `)
      .all(pr.id);

    const total = tasks.length;
    const completed = tasks.filter((t) => t.status === 'done').length;
    const todayStr = new Date().toISOString().slice(0, 10);
    const overdue = tasks.filter((t) => t.status !== 'done' && t.deadline && String(t.deadline) < todayStr).length;

    return {
      ...pr,
      totalTasks: total,
      completedTasks: completed,
      remainingTasks: total - completed,
      overdueTasks: overdue,
      progressPercent: total > 0 ? Math.round((completed / total) * 100) : 0,
      tasks,
      members,
      activity,
    };
  });

  res.json({ projects });
});

studyHubRouter.post('/study-hub/projects', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  ensureHubProfile(userId);
  const title = sanitizeText(req.body?.title, 160);
  const description = sanitizeText(req.body?.description, 500);
  const subjectName = sanitizeText(req.body?.subjectName, 60) || 'General';
  const objective = sanitizeText(req.body?.objective, 300);
  const deadline = sanitizeText(req.body?.deadline, 20);

  if (!title || title.length < 3) {
    res.status(400).json({ error: 'Project title is required.' });
    return;
  }

  const info = db
    .prepare(
      'INSERT INTO hub_projects (owner_user_id, title, description, subject_name, objective, deadline) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(userId, title, description, subjectName, objective, deadline);
  const projectId = Number(info.lastInsertRowid);
  db.prepare("INSERT INTO hub_project_members (project_id, user_id, role) VALUES (?, ?, 'owner')").run(projectId, userId);
  db.prepare('INSERT INTO hub_project_activity (project_id, user_id, action_text) VALUES (?, ?, ?)').run(
    projectId,
    userId,
    `أنشأ المشروع: ${title}`
  );

  res.status(201).json({ projectId });
});

studyHubRouter.post('/study-hub/projects/:id/tasks', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const projectId = Number(req.params.id);
  const mem = db.prepare('SELECT id FROM hub_project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId);
  if (!mem) {
    res.status(403).json({ error: 'Only project members can add tasks.' });
    return;
  }
  const title = sanitizeText(req.body?.title, 180);
  const notes = sanitizeText(req.body?.notes, 400);
  const deadline = sanitizeText(req.body?.deadline, 20);
  const assignedUserId = req.body?.assignedUserId ? Number(req.body.assignedUserId) : userId;
  if (!title) {
    res.status(400).json({ error: 'Task title is required.' });
    return;
  }
  const info = db
    .prepare('INSERT INTO hub_project_tasks (project_id, assigned_user_id, title, notes, deadline) VALUES (?, ?, ?, ?, ?)')
    .run(projectId, assignedUserId, title, notes, deadline);
  db.prepare('INSERT INTO hub_project_activity (project_id, user_id, action_text) VALUES (?, ?, ?)').run(
    projectId,
    userId,
    `أضاف مهمة جديدة: ${title}`
  );
  res.status(201).json({ taskId: Number(info.lastInsertRowid) });
});

studyHubRouter.patch('/study-hub/projects/:id/tasks/:taskId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const projectId = Number(req.params.id);
  const taskId = Number(req.params.taskId);
  const mem = db.prepare('SELECT role FROM hub_project_members WHERE project_id = ? AND user_id = ?').get(projectId, userId);
  if (!mem) {
    res.status(403).json({ error: 'Unauthorized to update project tasks.' });
    return;
  }
  const task = db.prepare('SELECT * FROM hub_project_tasks WHERE id = ? AND project_id = ?').get(taskId, projectId) as
    | Record<string, unknown>
    | undefined;
  if (!task) {
    res.status(404).json({ error: 'Task not found.' });
    return;
  }
  const status = ['todo', 'in_progress', 'done'].includes(String(req.body?.status))
    ? String(req.body.status)
    : String(task.status);
  const notes = req.body?.notes !== undefined ? sanitizeText(req.body.notes, 400) : String(task.notes || '');

  db.prepare("UPDATE hub_project_tasks SET status = ?, notes = ?, updated_at = datetime('now') WHERE id = ?").run(
    status,
    notes,
    taskId
  );

  if (status === 'done' && task.status !== 'done') {
    db.prepare('INSERT INTO hub_project_activity (project_id, user_id, action_text) VALUES (?, ?, ?)').run(
      projectId,
      userId,
      `أتم مهمة: ${task.title}`
    );
    tryUnlockAchievement(
      userId,
      'hub_project_collaborator',
      'Project Collaborator',
      'شريك المشاريع التعاونية',
      'Completed a collaborative project task with your team.',
      'أتممت مهمة في مشروع تعاوني مع فريقك.',
      35
    );
  }
  res.json({ ok: true });
});

// =========================================================================
// 9. EVENTS & STUDY MEETUPS
// =========================================================================
studyHubRouter.get('/study-hub/events', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const rows = db
    .prepare(`
      SELECT e.*, hp.display_name as host_name, hp.avatar_id as host_avatar,
        (SELECT COUNT(*) FROM hub_event_registrations er WHERE er.event_id = e.id) as attendee_count,
        EXISTS(SELECT 1 FROM hub_event_registrations er WHERE er.event_id = e.id AND er.user_id = ?) as is_registered
      FROM hub_events e
      LEFT JOIN hub_profiles hp ON hp.user_id = e.host_user_id
      ORDER BY (e.status = 'upcoming') DESC, e.starts_at ASC
    `)
    .all(userId);
  res.json({ events: rows });
});

studyHubRouter.post('/study-hub/events', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  ensureHubProfile(userId);
  const title = sanitizeText(req.body?.title, 160);
  const description = sanitizeText(req.body?.description, 500);
  const subjectName = sanitizeText(req.body?.subjectName, 60) || 'General';
  const topicName = sanitizeText(req.body?.topicName, 120);
  const eventType = sanitizeText(req.body?.eventType, 30) || 'revision';
  const startsAt = sanitizeText(req.body?.startsAt, 40) || new Date(Date.now() + 86400000).toISOString();
  const durationMinutes = Math.min(180, Math.max(15, Number(req.body?.durationMinutes) || 60));
  const limit = Math.min(100, Math.max(2, Number(req.body?.participantLimit) || 40));

  if (!title) {
    res.status(400).json({ error: 'Event title is required.' });
    return;
  }

  const info = db
    .prepare(`
      INSERT INTO hub_events (host_user_id, title, description, subject_name, topic_name, event_type, starts_at, duration_minutes, participant_limit)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(userId, title, description, subjectName, topicName, eventType, startsAt, durationMinutes, limit);
  const eventId = Number(info.lastInsertRowid);
  db.prepare('INSERT OR IGNORE INTO hub_event_registrations (event_id, user_id) VALUES (?, ?)').run(eventId, userId);
  res.status(201).json({ eventId });
});

studyHubRouter.post('/study-hub/events/:id/register', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const eventId = Number(req.params.id);
  const ev = db.prepare('SELECT * FROM hub_events WHERE id = ?').get(eventId) as Record<string, unknown> | undefined;
  if (!ev) {
    res.status(404).json({ error: 'Event not found.' });
    return;
  }
  const existing = db
    .prepare('SELECT id FROM hub_event_registrations WHERE event_id = ? AND user_id = ?')
    .get(eventId, userId);
  if (existing) {
    db.prepare('DELETE FROM hub_event_registrations WHERE event_id = ? AND user_id = ?').run(eventId, userId);
    res.json({ registered: false });
  } else {
    db.prepare('INSERT INTO hub_event_registrations (event_id, user_id) VALUES (?, ?)').run(eventId, userId);
    createNotification(
      userId,
      'goal',
      `Registered: ${ev.title}`,
      `تم تأكيد تسجيلك: ${ev.title}`,
      'We added an in-app reminder for this upcoming Study Hub meetup.',
      'تم تفعيل تذكير داخل التطبيق لموعد هذه الفعالية القادمة.',
      'study-hub'
    );
    res.json({ registered: true });
  }
});

// =========================================================================
// 10. SAFETY, REPORTING & BLOCKING
// =========================================================================
studyHubRouter.post('/study-hub/report', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const targetType = sanitizeText(req.body?.targetType, 30);
  const targetId = Number(req.body?.targetId);
  const reason = sanitizeText(req.body?.reason, 120) || 'Inappropriate content';
  const details = sanitizeText(req.body?.details, 500);
  if (!targetType || !targetId) {
    res.status(400).json({ error: 'Missing report target.' });
    return;
  }
  db.prepare(
    'INSERT INTO hub_reports (reporter_user_id, target_type, target_id, reason, details) VALUES (?, ?, ?, ?, ?)'
  ).run(userId, targetType, targetId, reason, details);

  const countRow = db
    .prepare('SELECT COUNT(DISTINCT reporter_user_id) as c FROM hub_reports WHERE target_type = ? AND target_id = ?')
    .get(targetType, targetId) as { c: number };
  if (countRow.c >= 3) {
    if (targetType === 'post') {
      db.prepare("UPDATE hub_posts SET moderation_status = 'under_review' WHERE id = ?").run(targetId);
    } else if (targetType === 'comment') {
      db.prepare("UPDATE hub_post_comments SET moderation_status = 'under_review' WHERE id = ?").run(targetId);
    } else if (targetType === 'resource') {
      db.prepare("UPDATE hub_resources SET moderation_status = 'under_review' WHERE id = ?").run(targetId);
    }
  }
  res.json({ ok: true });
});

studyHubRouter.get('/study-hub/reports/mine', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const rows = db
    .prepare(
      `SELECT id, target_type, target_id, reason, details, status, created_at
       FROM hub_reports
       WHERE reporter_user_id = ?
       ORDER BY id DESC
       LIMIT 30`
    )
    .all(userId);
  res.json({ reports: rows });
});

studyHubRouter.get('/study-hub/moderation/reports', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.user?.role !== 'admin' && req.user?.role !== 'moderator') {
    res.status(403).json({
      error: 'Moderator access required.',
      errorAr: 'صلاحيات الإشراف مطلوبة لعرض البلاغات.',
    });
    return;
  }
  const status = sanitizeText(String(req.query.status || ''), 30);
  const rows = status
    ? db
        .prepare(
          `SELECT r.*, u.full_name as reporter_name
           FROM hub_reports r
           LEFT JOIN users u ON u.id = r.reporter_user_id
           WHERE r.status = ?
           ORDER BY r.id DESC
           LIMIT 100`
        )
        .all(status)
    : db
        .prepare(
          `SELECT r.*, u.full_name as reporter_name
           FROM hub_reports r
           LEFT JOIN users u ON u.id = r.reporter_user_id
           ORDER BY r.id DESC
           LIMIT 100`
        )
        .all();
  res.json({ reports: rows });
});

studyHubRouter.patch('/study-hub/moderation/reports/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.user?.role !== 'admin' && req.user?.role !== 'moderator') {
    res.status(403).json({
      error: 'Moderator access required.',
      errorAr: 'صلاحيات الإشراف مطلوبة لاتخاذ إجراء.',
    });
    return;
  }
  const reportId = Number(req.params.id);
  const nextStatus = sanitizeText(req.body?.status, 30);
  if (!['open', 'under_review', 'resolved', 'dismissed'].includes(nextStatus)) {
    res.status(400).json({ error: 'Invalid status value.', errorAr: 'قيمة الحالة غير صالحة.' });
    return;
  }
  const report = db.prepare('SELECT id, target_type, target_id FROM hub_reports WHERE id = ?').get(reportId) as
    | { id: number; target_type: string; target_id: number }
    | undefined;
  if (!report) {
    res.status(404).json({ error: 'Report not found.', errorAr: 'البلاغ غير موجود.' });
    return;
  }
  db.prepare('UPDATE hub_reports SET status = ? WHERE id = ?').run(nextStatus, reportId);
  if (nextStatus === 'resolved') {
    if (report.target_type === 'post') {
      db.prepare("UPDATE hub_posts SET moderation_status = 'hidden' WHERE id = ?").run(report.target_id);
    } else if (report.target_type === 'comment') {
      db.prepare("UPDATE hub_post_comments SET moderation_status = 'hidden' WHERE id = ?").run(report.target_id);
    } else if (report.target_type === 'resource') {
      db.prepare("UPDATE hub_resources SET moderation_status = 'hidden' WHERE id = ?").run(report.target_id);
    }
  } else if (nextStatus === 'dismissed') {
    if (report.target_type === 'post') {
      db.prepare("UPDATE hub_posts SET moderation_status = 'approved' WHERE id = ?").run(report.target_id);
    } else if (report.target_type === 'comment') {
      db.prepare("UPDATE hub_post_comments SET moderation_status = 'approved' WHERE id = ?").run(report.target_id);
    } else if (report.target_type === 'resource') {
      db.prepare("UPDATE hub_resources SET moderation_status = 'approved' WHERE id = ?").run(report.target_id);
    }
  }
  res.json({ ok: true, id: reportId, status: nextStatus });
});

studyHubRouter.post('/study-hub/block', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const targetUserId = Number(req.body?.targetUserId);
  if (!targetUserId || targetUserId === userId) {
    res.status(400).json({ error: 'Invalid user to block.' });
    return;
  }
  const existing = db
    .prepare('SELECT id FROM hub_blocks WHERE blocker_user_id = ? AND blocked_user_id = ?')
    .get(userId, targetUserId);
  if (existing) {
    db.prepare('DELETE FROM hub_blocks WHERE blocker_user_id = ? AND blocked_user_id = ?').run(userId, targetUserId);
    res.json({ blocked: false });
  } else {
    db.prepare('INSERT INTO hub_blocks (blocker_user_id, blocked_user_id) VALUES (?, ?)').run(userId, targetUserId);
    res.json({ blocked: true });
  }
});

// Optional AI Tip / Recommendation Generator strictly using public subjects (no private notes/reports/mood)
studyHubRouter.post('/study-hub/ai-suggest-discussion', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const profile = ensureHubProfile(userId);
  const lang = req.body?.language === 'en' ? 'en' : 'ar';
  const subject = sanitizeText(req.body?.subject, 60) || profile.subjects[0] || 'Physics';

  try {
    if (!isAiConfigured()) {
      throw new AINotConfiguredError();
    }
    const out = await generateAiContent({
      contents: `Generate one friendly, constructive student community discussion prompt in ${
        lang === 'ar' ? 'natural Egyptian Arabic' : 'clear English'
      } about the subject "${subject}". Return JSON with "title" and "content".`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          content: { type: Type.STRING },
        },
        required: ['title', 'content'],
      },
    });
    const parsed = JSON.parse((out.text || '{}').trim());
    const cleanTitle = sanitizeText(parsed.title, 140);
    const cleanContent = sanitizeText(parsed.content, 600);
    if (!cleanTitle || !cleanContent) {
      throw new Error('AI returned an incomplete discussion prompt.');
    }
    res.json({
      title: cleanTitle,
      content: cleanContent,
    });
  } catch (err) {
    sendAiRouteError(res, err);
  }
}));
