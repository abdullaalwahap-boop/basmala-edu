import test, { after } from 'node:test';
import assert from 'node:assert/strict';

const BASE_URL = process.env.TEST_BASE_URL || 'http://127.0.0.1:3000';
const TEST_EMAIL = `e2e_${Date.now()}_${Math.random().toString(36).slice(2, 7)}@smartedu.test`;
const TEST_PASS_1 = 'TestPass123!';
const TEST_PASS_2 = 'UpdatedPass456!';

let authToken = '';
let currentPassword = TEST_PASS_1;

async function api<T = Record<string, unknown>>(
  path: string,
  options: RequestInit = {},
  tokenOverride?: string
): Promise<{ status: number; headers: Headers; data: T }> {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const activeToken = tokenOverride ?? authToken;
  if (activeToken) {
    headers.set('Authorization', `Bearer ${activeToken}`);
  }
  const res = await fetch(`${BASE_URL}${path}`, { ...options, headers });
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  return { status: res.status, headers: res.headers, data: data as T };
}

after(async () => {
  if (!authToken) return;
  try {
    await api('/api/auth/account', {
      method: 'DELETE',
      body: JSON.stringify({ password: currentPassword }),
    });
  } catch {
    // ignore cleanup failure if already deleted
  }
});

test('1. Health & HTTP Security Headers + Demo Video Asset', async () => {
  const health = await api<{ status: string; db?: string }>('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');
  assert.equal(health.data.db, 'ok');
  assert.ok(health.headers.get('x-request-id'), 'Expected X-Request-Id header');
  assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(health.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(health.headers.get('x-powered-by'), null);

  const videoRes = await fetch(`${BASE_URL}/assets/smartedu-demo.mp4`, { method: 'HEAD' });
  assert.equal(videoRes.status, 200);
  const contentType = videoRes.headers.get('content-type') || '';
  assert.ok(contentType.includes('video/mp4'), `Expected video/mp4, got ${contentType}`);
});

test('2. Student Auth Lifecycle (Signup, Onboarding, Forgot/Reset, Login)', async () => {
  const signup = await api<{ token: string; user: { id: number; email: string } }>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({
      email: TEST_EMAIL,
      password: TEST_PASS_1,
      fullName: 'Automated Student',
    }),
  });
  assert.equal(signup.status, 201);
  assert.ok(signup.data.token);
  authToken = signup.data.token;

  const me = await api<{ user: { email: string } }>('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.data.user.email, TEST_EMAIL);

  const tax = await api<{ systems: Array<{ id: number }>; grades: Array<{ id: number; system_id: number }> }>(
    '/api/taxonomy'
  );
  assert.equal(tax.status, 200);
  const sysId = tax.data.systems[0]?.id || 1;
  const gradeId = tax.data.grades.find((g) => g.system_id === sysId)?.id || tax.data.grades[0]?.id || 1;

  const onboarding = await api('/api/onboarding', {
    method: 'POST',
    body: JSON.stringify({
      educationalSystemId: sysId,
      gradeId,
      preferredLanguage: 'en',
      studyStyle: 'active_recall',
      dailyAvailableMinutes: 120,
      weeklyGoalTitle: 'Automate test coverage',
      subjects: [
        { name: 'Computer Science', nameAr: 'علوم الحاسب' },
        { name: 'Mathematics', nameAr: 'الرياضيات' },
      ],
    }),
  });
  assert.equal(onboarding.status, 200);

  const forgot = await api<{ ok: boolean; resetCode?: string; emailConfigured?: boolean }>('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email: TEST_EMAIL }),
  });
  // Security requirement: resetCode must NEVER be exposed in HTTP responses
  assert.equal(forgot.data.resetCode, undefined);
  assert.ok(forgot.status === 200 || forgot.status === 503);

  const changed = await api<{ ok: boolean }>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({
      currentPassword: TEST_PASS_1,
      newPassword: TEST_PASS_2,
    }),
  });
  assert.equal(changed.status, 200);
  currentPassword = TEST_PASS_2;

  const relogin = await api<{ token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: TEST_EMAIL, password: currentPassword }),
  });
  assert.equal(relogin.status, 200);
  authToken = relogin.data.token;
});

test('3. Materials Upload MIME Security Guard', async () => {
  const form = new FormData();
  const badBlob = new Blob(['MZ_FAKE_BINARY'], { type: 'application/x-msdownload' });
  form.append('file', badBlob, 'malware.exe');

  const upload = await api<{ error?: string }>('/api/materials/upload', {
    method: 'POST',
    body: form,
  });
  assert.equal(upload.status, 400);
  assert.ok(upload.data.error, 'Rejected upload must return JSON error message');
});

test('4. Study Plan Task CRUD & .ics Calendar Export', async () => {
  const dash = await api<{ subjects: Array<{ id: number }> }>('/api/dashboard');
  assert.equal(dash.status, 200);
  const subjectId = dash.data.subjects[0]?.id || null;

  const taskRes = await api<{ ok: boolean; task?: { id: number } }>('/api/tasks', {
    method: 'POST',
    body: JSON.stringify({
      title: 'Automated E2E Study Block',
      subjectId,
      scheduledDate: new Date().toISOString().slice(0, 10),
      startTime: '17:00',
      endTime: '17:45',
      taskType: 'study',
    }),
  });
  assert.equal(taskRes.status, 201);
  assert.ok(taskRes.data.task?.id);

  const icsRes = await fetch(`${BASE_URL}/api/study-plan/export.ics`, {
    headers: { Authorization: `Bearer ${authToken}` },
  });
  assert.equal(icsRes.status, 200);
  const icsBody = await icsRes.text();
  assert.ok(icsBody.includes('BEGIN:VCALENDAR'));
});

test('5. Flashcards SM-2 Spaced Repetition & Standalone Focus Session', async () => {
  const created = await api<{ card?: { id: number }; id?: number }>('/api/flashcards', {
    method: 'POST',
    body: JSON.stringify({
      front: 'What does SM-2 optimize?',
      back: 'Long-term memory intervals',
      deckName: 'E2E Deck',
    }),
  });
  assert.ok(created.status === 200 || created.status === 201);
  const cardId = created.data.card?.id || created.data.id;
  assert.ok(cardId);

  const reviewed = await api<{ card?: { repetitions: number } }>(`/api/flashcards/${cardId}/review`, {
    method: 'POST',
    body: JSON.stringify({ quality: 5 }),
  });
  assert.equal(reviewed.status, 200);

  const deleted = await api(`/api/flashcards/${cardId}`, { method: 'DELETE' });
  assert.equal(deleted.status, 200);

  const focusStart = await api<{ focusSession?: { id: number } }>('/api/focus/sessions', {
    method: 'POST',
    body: JSON.stringify({ durationMinutes: 25, lessonTitle: 'Automated Focus Session' }),
  });
  assert.equal(focusStart.status, 201);
  const sessionId = focusStart.data.focusSession?.id;
  assert.ok(sessionId);

  const focusEnd = await api(`/api/focus/sessions/${sessionId}`, {
    method: 'PATCH',
    body: JSON.stringify({
      status: 'completed',
      elapsedSeconds: 600,
    }),
  });
  assert.equal(focusEnd.status, 200);
});

test('6. Study Hub Safety Reporting, Moderator RBAC Guard & Realtime WebSocket', async () => {
  const hubOverview = await api<{
    profile?: { displayName?: string; avatarId?: string };
    recommendations?: unknown[];
    rooms?: { silentTop?: unknown[]; discussionTop?: unknown[] };
  }>('/api/study-hub/overview');
  assert.equal(hubOverview.status, 200);
  assert.ok(hubOverview.data.profile && typeof hubOverview.data.profile.displayName === 'string');
  assert.ok(hubOverview.data.profile.displayName.length > 0);
  assert.ok(Array.isArray(hubOverview.data.recommendations));
  assert.ok(hubOverview.data.rooms && typeof hubOverview.data.rooms === 'object');

  const createdPost = await api<{ postId: number }>('/api/study-hub/posts', {
    method: 'POST',
    body: JSON.stringify({
      title: 'E2E Study Hub Check',
      content: 'Verifying Study Hub posting and moderation without seeded demo data.',
      channelSlug: 'general',
      postType: 'discussion',
      subjectName: 'Physics',
    }),
  });
  assert.equal(createdPost.status, 201);
  const targetPostId = createdPost.data.postId;
  assert.ok(targetPostId);

  const report = await api<{ ok: boolean }>('/api/study-hub/report', {
    method: 'POST',
    body: JSON.stringify({
      targetType: 'post',
      targetId: targetPostId,
      reason: 'off_topic',
      details: 'Automated E2E moderation test report',
    }),
  });
  assert.equal(report.status, 200);
  assert.equal(report.data.ok, true);

  const myReports = await api<{ reports: Array<{ target_id: number; status: string }> }>(
    '/api/study-hub/reports/mine'
  );
  assert.equal(myReports.status, 200);
  assert.ok(myReports.data.reports.some((r) => r.target_id === targetPostId));

  const delPost = await api<{ ok: boolean }>(`/api/study-hub/posts/${targetPostId}`, {
    method: 'DELETE',
  });
  assert.equal(delPost.status, 200);

  const modAttempt = await api('/api/study-hub/moderation/reports');
  assert.equal(modAttempt.status, 403, 'Regular students must not access moderator queues');

  const wsUrl = BASE_URL.replace(/^http/, 'ws') + `/ws/hub?token=${encodeURIComponent(authToken)}`;
  await new Promise<void>((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('WebSocket handshake timed out'));
    }, 5000);

    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'join_room', roomId: 1 }));
    });
    ws.addEventListener('message', () => {
      clearTimeout(timer);
      ws.close();
      resolve();
    });
    ws.addEventListener('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
});

test('7. Restricted CORS Whitelist, Error Telemetry, Feedback & PWA Manifest', async () => {
  const evilCors = await fetch(`${BASE_URL}/api/health`, {
    headers: { Origin: 'https://untrusted-evil-site.example' },
  });
  assert.equal(evilCors.status, 403);

  const okCors = await fetch(`${BASE_URL}/api/health`, {
    headers: { Origin: 'http://localhost:3000' },
  });
  assert.equal(okCors.status, 200);
  assert.equal(okCors.headers.get('access-control-allow-origin'), 'http://localhost:3000');

  const feedback = await api<{ ok: boolean; id?: number }>('/api/feedback', {
    method: 'POST',
    body: JSON.stringify({
      category: 'general',
      rating: 5,
      message: 'Automated feedback submission verification',
    }),
  });
  assert.equal(feedback.status, 201);
  assert.equal(feedback.data.ok, true);
  if (feedback.data.id) {
    const delFb = await api<{ ok: boolean }>(`/api/feedback/${feedback.data.id}`, { method: 'DELETE' });
    assert.equal(delFb.status, 200);
  }

  const manifestRes = await fetch(`${BASE_URL}/manifest.webmanifest`);
  assert.equal(manifestRes.status, 200);
  const manifest = (await manifestRes.json()) as { short_name?: string; display?: string; icons?: Array<unknown> };
  assert.equal(manifest.short_name, 'SmartEdu');
  assert.equal(manifest.display, 'standalone');
  assert.ok((manifest.icons?.length || 0) >= 3);
});

test('8. Auth Config, Existing Account Login Enforcement & Owner Portal RBAC Guard', async () => {
  const cfg = await api<{ registrationMode: string; emailDeliveryConfigured: boolean }>('/api/auth/config');
  assert.equal(cfg.status, 200);
  assert.ok(cfg.data.registrationMode === 'open' || cfg.data.registrationMode === 'invite_only');

  const fakeLogin = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: `nonexistent_${Date.now()}@smartedu.test`, password: 'SomePassword123' }),
  }, '');
  assert.equal(fakeLogin.status, 401);

  const studentAdminTry = await api('/api/admin/overview');
  assert.equal(studentAdminTry.status, 403, 'Non-admin students must not access Owner Dashboard endpoints');

  const studentListTry = await api('/api/admin/students');
  assert.equal(studentListTry.status, 403);

  const studentExportTry = await api('/api/admin/export-code');
  assert.equal(studentExportTry.status, 403, 'Non-admin students must not download source code archive');

  const studentFullExportTry = await api('/api/admin/export-code?includeData=1');
  assert.equal(studentFullExportTry.status, 403, 'Non-admin students must not download full owner backup archive');
});

test('9. Smart Exam Readiness Coach & Student Voice Wishlist Board + Upvotes', async () => {
  const futureDate = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
  const createdExam = await api<{ ok: boolean; id: number }>('/api/exams', {
    method: 'POST',
    body: JSON.stringify({
      title: 'Automated Physics Midterm',
      examDate: futureDate,
      targetScore: 92,
    }),
  });
  assert.equal(createdExam.status, 201);
  assert.ok(createdExam.data.id > 0);

  const readiness = await api<{
    exams: Array<{ id: number; readinessScore: number; daysLeft: number }>;
    summary: { avgReadiness: number | null };
  }>('/api/exams/readiness');
  assert.equal(readiness.status, 200);
  const foundExam = readiness.data.exams.find((e) => e.id === createdExam.data.id);
  assert.ok(foundExam, 'Created exam must appear in readiness endpoint');
  assert.ok(foundExam!.readinessScore >= 15 && foundExam!.readinessScore <= 100);

  const boosted = await api<{ ok: boolean; snapshot: { todayTasks: Array<unknown> } }>(
    `/api/exams/${createdExam.data.id}/boost-plan`,
    { method: 'POST' }
  );
  assert.equal(boosted.status, 201);
  assert.equal(boosted.data.ok, true);

  const deletedExam = await api<{ ok: boolean }>(`/api/exams/${createdExam.data.id}`, {
    method: 'DELETE',
  });
  assert.equal(deletedExam.status, 200);

  const wishRes = await api<{ ok: boolean; id: number }>('/api/feedback', {
    method: 'POST',
    body: JSON.stringify({
      feedbackType: 'wishlist',
      category: 'feature',
      title: 'Automated E2E Study Duel Wish',
      message: 'Would love weekly friendly quiz duels with classmates!',
    }),
  });
  assert.equal(wishRes.status, 201);
  assert.ok(wishRes.data.id > 0);

  const board = await api<{
    items: Array<{ id: number; feedbackType: string; upvotesCount: number; hasUpvoted: boolean }>;
  }>('/api/feedback/board?type=wishlist');
  assert.equal(board.status, 200);
  assert.ok(board.data.items.some((item) => item.id === wishRes.data.id));

  const upvote1 = await api<{ upvoted: boolean }>(`/api/feedback/${wishRes.data.id}/upvote`, {
    method: 'POST',
  });
  assert.equal(upvote1.status, 200);
  assert.equal(upvote1.data.upvoted, true);

  const upvote2 = await api<{ upvoted: boolean }>(`/api/feedback/${wishRes.data.id}/upvote`, {
    method: 'POST',
  });
  assert.equal(upvote2.status, 200);
  assert.equal(upvote2.data.upvoted, false);

  const deletedWish = await api<{ ok: boolean }>(`/api/feedback/${wishRes.data.id}`, {
    method: 'DELETE',
  });
  assert.equal(deletedWish.status, 200);
});

test('10. Zero-Cost AI Status, Cooldown Reset & Core Non-AI Materials Continuity', async () => {
  const aiStatusRes = await api<{
    aiStatus: {
      provider: string;
      configured: boolean;
      model: string;
      freeTierOnly: boolean;
      autoBillingBlocked: boolean;
      quotaLimited: boolean;
    };
  }>('/api/ai/status');
  assert.equal(aiStatusRes.status, 200);
  assert.ok(['gemini', 'openai_compatible', 'local_offline', 'disabled'].includes(aiStatusRes.data.aiStatus.provider));
  assert.equal(aiStatusRes.data.aiStatus.freeTierOnly, true);
  assert.equal(aiStatusRes.data.aiStatus.autoBillingBlocked, true);
  assert.equal(JSON.stringify(aiStatusRes.data).includes('AIza'), false);

  const resetRes = await api<{ ok: boolean; aiStatus: { quotaLimited: boolean } }>('/api/ai/retry-reset', {
    method: 'POST',
  });
  assert.equal(resetRes.status, 200);
  assert.equal(resetRes.data.ok, true);
  assert.equal(resetRes.data.aiStatus.quotaLimited, false);

  const matsRes = await api<{ materials: Array<unknown> }>('/api/materials');
  assert.equal(matsRes.status, 200);
  assert.ok(Array.isArray(matsRes.data.materials));
});

test('11. High-Concurrency Burst (30 Parallel Student Reads & Writes) + Gzip Compression', async () => {
  const startedAt = performance.now();

  const burstRequests: Array<Promise<{ status: number; data: Record<string, unknown> }>> = [];
  for (let i = 0; i < 6; i++) {
    burstRequests.push(api('/api/health'));
    burstRequests.push(api('/api/taxonomy'));
    burstRequests.push(api('/api/dashboard'));
    burstRequests.push(api('/api/study-plan/overview'));
    burstRequests.push(
      api('/api/notes', {
        method: 'POST',
        body: JSON.stringify({
          title: `Concurrent Burst Note ${i + 1}`,
          content: 'Parallel write contention check under SQLite WAL + busy_timeout.',
        }),
      })
    );
  }

  const results = await Promise.all(burstRequests);
  const elapsedMs = Math.round(performance.now() - startedAt);

  for (const r of results) {
    assert.ok(r.status === 200 || r.status === 201, `Expected 200/201 under concurrency, got ${r.status}: ${JSON.stringify(r.data)}`);
  }
  assert.ok(elapsedMs < 5000, `30 concurrent requests took ${elapsedMs}ms (expected < 5000ms)`);

  // Verify HTTP gzip compression on larger JSON payload
  const dashGzRes = await fetch(`${BASE_URL}/api/study-plan/overview`, {
    headers: {
      Authorization: `Bearer ${authToken}`,
      'Accept-Encoding': 'gzip',
    },
  });
  assert.equal(dashGzRes.status, 200);
  const enc = dashGzRes.headers.get('content-encoding') || '';
  const body = await dashGzRes.json();
  assert.ok(Boolean(body));
  // Compression kicks in whenever serialized JSON >= 1024 bytes
  if (JSON.stringify(body).length >= 1024) {
    assert.ok(enc.includes('gzip'), `Expected gzip compression header on >=1KB response, got "${enc}"`);
  }
});

test('12. Power Features: Global Search, Mistake Notebook, and Feynman Studio', async () => {
  // Global Spotlight Search finds existing note created by student
  const searchRes = await api('/api/search/global?q=Concurrent');
  assert.equal(searchRes.status, 200);
  const searchNotes = (searchRes.data.notes as Array<{ title: string }>) || [];
  assert.ok(searchNotes.some((n) => n.title.includes('Concurrent Burst Note')));

  // Mistake Notebook endpoint responds with stats & list
  const mistakesRes = await api('/api/mistakes');
  assert.equal(mistakesRes.status, 200);
  assert.ok(Array.isArray(mistakesRes.data.mistakes));
  assert.ok(typeof (mistakesRes.data.stats as { total: number }).total === 'number');

  // Feynman Studio evaluates concept offline/online cleanly with referenceNotes and persists session
  const feynmanRes = await api('/api/feynman/evaluate', {
    method: 'POST',
    body: JSON.stringify({
      topicTitle: 'Newton Second Law',
      explanation:
        'Newton second law means force equals mass times acceleration because heavier objects need more push to speed up.',
      referenceNotes: 'Force equals mass multiplied by acceleration (F = m * a) measured in Newtons.',
      language: 'en',
    }),
  });
  assert.equal(feynmanRes.status, 201);
  const sess = feynmanRes.data.session as { id: number; clarity_score: number; coach_feedback: string };
  assert.ok(sess.id > 0);
  assert.ok(sess.clarity_score >= 25 && sess.clarity_score <= 100);
  assert.ok(sess.coach_feedback.includes('Evaluation basis:'));
  assert.equal(feynmanRes.data.xpAwarded, 25);

  const listFeynman = await api('/api/feynman/sessions');
  assert.equal(listFeynman.status, 200);
  assert.ok((listFeynman.data.sessions as Array<{ id: number }>).some((s) => s.id === sess.id));

  const delFeynman = await api(`/api/feynman/${sess.id}`, { method: 'DELETE' });
  assert.equal(delFeynman.status, 200);
});

test('13. Creative Studio: Living Garden & Shield, Future Letters, Micro-Steps Destress, and Mind Maps', async () => {
  // 1. Living Garden loads + waters Cosmic Lotus (+10 XP) + Streak Shield check
  const gardenRes = await api<{
    items: Array<{ itemKey: string; unlocked: boolean; stage: number }>;
    streakShields: number;
  }>('/api/creative/garden');
  assert.equal(gardenRes.status, 200);
  assert.ok(gardenRes.data.items.some((i) => i.itemKey === 'cosmic_lotus' && i.unlocked));

  const waterRes = await api<{ xpAwarded: number; items: Array<{ itemKey: string; wateredCount: number }> }>(
    '/api/creative/garden/water',
    {
      method: 'POST',
      body: JSON.stringify({ itemKey: 'cosmic_lotus' }),
    }
  );
  assert.equal(waterRes.status, 200);
  assert.equal(waterRes.data.xpAwarded, 10);

  // 2. Time-Capsule Letters: create, open, and delete
  const letterCreate = await api<{ letter: { id: number; title: string; isSealed: boolean }; xpAwarded: number }>(
    '/api/creative/letters',
    {
      method: 'POST',
      body: JSON.stringify({
        title: 'E2E Calm Reminder',
        body: 'Breathe deeply — you solved tougher problems before.',
        moodTrigger: 'stressed',
      }),
    }
  );
  assert.equal(letterCreate.status, 201);
  assert.equal(letterCreate.data.xpAwarded, 10);
  const letterId = letterCreate.data.letter.id;

  const letterOpen = await api<{ letter: { id: number; body: string; isOpened: boolean } }>(
    `/api/creative/letters/${letterId}/open`,
    { method: 'POST', body: JSON.stringify({ emergencyComfort: true }) }
  );
  assert.equal(letterOpen.status, 200);
  assert.equal(letterOpen.data.letter.isOpened, true);
  assert.ok(letterOpen.data.letter.body.includes('Breathe deeply'));

  const letterDel = await api(`/api/creative/letters/${letterId}`, { method: 'DELETE' });
  assert.equal(letterDel.status, 200);

  // 3. Mountain-to-Microsteps Destress generator
  const stepsRes = await api<{ steps: Array<{ title: string; durationMinutes: number }> }>(
    '/api/creative/destress/micro-steps',
    {
      method: 'POST',
      body: JSON.stringify({
        worryText: 'Overwhelmed by Electromagnetic Induction chapter',
        language: 'en',
        addToPlan: false,
      }),
    }
  );
  assert.equal(stepsRes.status, 200);
  assert.equal(stepsRes.data.steps.length, 3);

  // 4. Interactive Mind Map generate (built-in preset + sourceNotes) + patch + delete
  const mapGen = await api<{
    mindMap: {
      id: number;
      nodes: { center: string; sourceBasis?: string; branches: Array<{ id: string; title: string }> };
    };
    xpAwarded: number;
  }>('/api/creative/mind-maps/generate', {
    method: 'POST',
    body: JSON.stringify({
      topicTitle: 'Faraday Law of Induction',
      language: 'en',
    }),
  });
  assert.equal(mapGen.status, 201);
  assert.equal(mapGen.data.xpAwarded, 20);
  assert.ok(mapGen.data.mindMap.nodes.branches.length >= 2);
  assert.ok(typeof mapGen.data.mindMap.nodes.sourceBasis === 'string' && mapGen.data.mindMap.nodes.sourceBasis.length > 0);
  const mapId = mapGen.data.mindMap.id;

  const mapFromNotes = await api<{
    mindMap: {
      id: number;
      nodes: { center: string; sourceBasis?: string; branches: Array<{ id: string; title: string; children?: string[]; items?: string[] }> };
    };
  }>('/api/creative/mind-maps/generate', {
    method: 'POST',
    body: JSON.stringify({
      topicTitle: 'Cell Respiration',
      sourceNotes:
        'Glycolysis: breaks glucose into pyruvate in the cytoplasm.\nKrebs Cycle: produces NADH and FADH2 in mitochondria.\nElectron Transport Chain: yields most ATP using oxygen.',
      language: 'en',
    }),
  });
  assert.equal(mapFromNotes.status, 201);
  assert.ok(mapFromNotes.data.mindMap.nodes.sourceBasis?.includes('pasted'));
  assert.ok(
    mapFromNotes.data.mindMap.nodes.branches.some(
      (b) => b.title.includes('Glycolysis') || (b.children ?? b.items ?? []).some((i) => i.includes('Glycolysis'))
    )
  );
  await api(`/api/creative/mind-maps/${mapFromNotes.data.mindMap.id}`, { method: 'DELETE' });

  const mapPatch = await api<{ ok: boolean }>(`/api/creative/mind-maps/${mapId}`, {
    method: 'PATCH',
    body: JSON.stringify({
      title: 'Faraday Law Updated',
      nodes: mapGen.data.mindMap.nodes,
    }),
  });
  assert.equal(mapPatch.status, 200);

  const mapDel = await api(`/api/creative/mind-maps/${mapId}`, { method: 'DELETE' });
  assert.equal(mapDel.status, 200);
});

test('14. AI Voice TTS Endpoint (/api/ai/tts)', async () => {
  const emptyTts = await api('/api/ai/tts', {
    method: 'POST',
    body: JSON.stringify({ text: ' ', language: 'ar' }),
  });
  assert.equal(emptyTts.status, 400);

  const ttsRes = await api<{
    audioBase64: string | null;
    mimeType: string | null;
    provider: 'gemini' | 'browser_fallback';
    modelUsed: string;
  }>('/api/ai/tts', {
    method: 'POST',
    body: JSON.stringify({
      text: 'Welcome to SmartEdu interactive AI voice!',
      language: 'en',
      voiceName: 'Kore',
    }),
  });
  assert.equal(ttsRes.status, 200);
  assert.ok(ttsRes.data.provider === 'gemini' || ttsRes.data.provider === 'browser_fallback');
  assert.ok(typeof ttsRes.data.modelUsed === 'string' && ttsRes.data.modelUsed.length > 0);
  if (ttsRes.data.provider === 'gemini') {
    assert.ok(typeof ttsRes.data.audioBase64 === 'string' && ttsRes.data.audioBase64.length > 100);
    assert.ok(ttsRes.data.mimeType?.includes('audio'));
  }
});

test('15. Creative Studio: AI Oral Examiner & Audio Story/Podcast Studio', async () => {
  const askRes = await api<{ question: string; expectedHint: string }>('/api/creative/oral-exam/ask', {
    method: 'POST',
    body: JSON.stringify({ topic: 'Cellular Respiration', difficulty: 'standard', lang: 'en' }),
  });
  assert.equal(askRes.status, 200);
  assert.ok(askRes.data.question.length > 10);

  const evalRes = await api<{
    session: { id: number; score: number; coveredPoints: string[]; feedback: string };
    xpAwarded: number;
  }>('/api/creative/oral-exam/evaluate', {
    method: 'POST',
    body: JSON.stringify({
      topic: 'Cellular Respiration',
      question: askRes.data.question,
      transcript: 'Cellular respiration converts glucose and oxygen into ATP energy inside the mitochondria because cells need energy to function.',
      difficulty: 'standard',
      lang: 'en',
    }),
  });
  assert.equal(evalRes.status, 201);
  assert.ok(evalRes.data.session.score >= 0 && evalRes.data.session.score <= 100);
  assert.ok(evalRes.data.session.feedback.length > 5);
  assert.ok(evalRes.data.xpAwarded > 0);

  const epRes = await api<{
    episode: { id: number; title: string; lines: Array<{ speaker: string; text: string }> };
    xpAwarded: number;
  }>('/api/creative/audio-studio/generate', {
    method: 'POST',
    body: JSON.stringify({ topic: 'Newton Laws', style: 'podcast', lang: 'ar' }),
  });
  assert.equal(epRes.status, 201);
  assert.ok(epRes.data.episode.title.length > 3);
  assert.ok(epRes.data.episode.lines.length >= 2);

  const listEp = await api<{ episodes: Array<{ id: number }> }>('/api/creative/audio-studio');
  assert.equal(listEp.status, 200);
  assert.ok(listEp.data.episodes.some((e) => e.id === epRes.data.episode.id));

  const delEp = await api(`/api/creative/audio-studio/${epRes.data.episode.id}`, { method: 'DELETE' });
  assert.equal(delEp.status, 200);
});

test('16. Practical Utilities: Snap & Solve Photo Scanner + Exam Night Rescue Planner', async () => {
  // 1x1 transparent PNG data URL for vision/upload endpoint verification
  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

  const snapRes = await api<{
    scan: { id: number; title: string; steps: string[]; flashcards: Array<{ front: string; back: string }> };
    xpAwarded: number;
  }>('/api/creative/snap-solve', {
    method: 'POST',
    body: JSON.stringify({
      imageDataUrl: tinyPng,
      promptText: 'Solve 2x + 6 = 14',
      mode: 'solve',
      lang: 'en',
    }),
  });
  assert.equal(snapRes.status, 201);
  assert.ok(snapRes.data.scan.id > 0);
  assert.ok(snapRes.data.scan.steps.length >= 1);
  assert.equal(snapRes.data.xpAwarded, 25);

  const listSnaps = await api<{ scans: Array<{ id: number }> }>('/api/creative/snap-solve');
  assert.equal(listSnaps.status, 200);
  assert.ok(listSnaps.data.scans.some((s) => s.id === snapRes.data.scan.id));

  const saveSnap = await api<{ ok: boolean; cardsSaved: number }>(
    `/api/creative/snap-solve/${snapRes.data.scan.id}/save`,
    { method: 'POST' }
  );
  assert.equal(saveSnap.status, 200);
  assert.equal(saveSnap.data.ok, true);
  assert.ok(saveSnap.data.cardsSaved > 0);

  const rescueRes = await api<{
    examTitle: string;
    blocks: Array<{ blockTitle: string; durationMinutes: number; priority: string }>;
    goldenRules: string[];
    tasksCreated: number;
  }>('/api/creative/exam-rescue', {
    method: 'POST',
    body: JSON.stringify({
      examTitle: 'Calculus Midterm',
      hoursAvailable: 8,
      topicsText: 'Limits, Derivatives, Chain Rule',
      pushToPlan: true,
      lang: 'en',
    }),
  });
  assert.equal(rescueRes.status, 200);
  assert.ok(rescueRes.data.blocks.length >= 2);
  assert.ok(rescueRes.data.goldenRules.length >= 1);
  assert.ok(rescueRes.data.tasksCreated >= 2);
});

test('17. Applied Technology Track: Separate Taxonomy, Overview, Factory Logbook, Competencies, Capstone & Debugger', async () => {
  const tax = await api<{
    systems: Array<{ id: number; code: string }>;
    grades: Array<{ id: number; system_id: number; code: string }>;
  }>('/api/taxonomy');
  assert.equal(tax.status, 200);
  const appliedSys = tax.data.systems.find((s) => s.code === 'applied_tech');
  assert.ok(appliedSys, 'applied_tech educational system must exist in taxonomy');
  const appliedGrade = tax.data.grades.find((g) => g.system_id === appliedSys!.id);
  assert.ok(appliedGrade, 'applied_tech must have grades');

  const switchRes = await api<{ snapshot: { profile: { system_code?: string; specialty?: string } } }>('/api/profile', {
    method: 'PATCH',
    body: JSON.stringify({
      educationalSystemId: appliedSys!.id,
      gradeId: appliedGrade!.id,
      specialty: 'mechatronics',
    }),
  });
  assert.equal(switchRes.status, 200);
  assert.equal(switchRes.data.snapshot.profile.system_code, 'applied_tech');
  assert.equal(switchRes.data.snapshot.profile.specialty, 'mechatronics');

  const overview = await api<{
    specialty: string;
    dayMode: string;
    systemCode: string;
    competencies: Array<{ id: number; status: string }>;
    capstones: Array<{ id: number; milestones: Array<{ id: string; title: string; role: string; done: boolean }> }>;
  }>('/api/applied-tech/overview');
  assert.equal(overview.status, 200);
  assert.equal(overview.data.systemCode, 'applied_tech');
  assert.ok(overview.data.competencies.length >= 3);
  assert.ok(overview.data.capstones.length >= 1);

  const modeRes = await api<{ dayMode: string }>('/api/applied-tech/mode', {
    method: 'PATCH',
    body: JSON.stringify({ dayMode: 'factory_day' }),
  });
  assert.equal(modeRes.status, 200);
  assert.equal(modeRes.data.dayMode, 'factory_day');

  const compId = overview.data.competencies[0].id;
  const compRes = await api<{ xpAwarded: number; competencies: Array<{ id: number; status: string }> }>(
    `/api/applied-tech/competencies/${compId}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ status: 'mastered', evidenceNote: 'Verified in lab test' }),
    }
  );
  assert.equal(compRes.status, 200);
  assert.equal(compRes.data.xpAwarded, 20);

  const logRes = await api<{ xpAwarded: number; trainingLogs: Array<{ id: number; site_name: string }> }>(
    '/api/applied-tech/training-logs',
    {
      method: 'POST',
      body: JSON.stringify({
        siteName: 'E2E Partner Factory',
        hoursLogged: 6,
        skillsPracticed: 'PLC Ladder & motor interlock testing',
        dayType: 'factory',
      }),
    }
  );
  assert.equal(logRes.status, 201);
  assert.equal(logRes.data.xpAwarded, 15);
  const createdLog = logRes.data.trainingLogs.find((l) => l.site_name === 'E2E Partner Factory');
  assert.ok(createdLog);

  const delLog = await api<{ ok: boolean }>(`/api/applied-tech/training-logs/${createdLog!.id}`, {
    method: 'DELETE',
  });
  assert.equal(delLog.status, 200);

  const capstone = overview.data.capstones[0];
  const updatedMilestones = capstone.milestones.map((m, idx) => (idx === 0 ? { ...m, done: true } : m));
  const capRes = await api<{ capstones: Array<{ id: number; progress_percent: number }> }>(
    `/api/applied-tech/capstone/${capstone.id}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        title: 'E2E Automated Smart Conveyor',
        milestones: updatedMilestones,
      }),
    }
  );
  assert.equal(capRes.status, 200);
  assert.ok(capRes.data.capstones[0].progress_percent > 0);

  const diagRes = await api<{
    diagnosis: { rootCause: string; safetyWarning: string; fixSteps: string[]; correctedSnippet: string };
    xpAwarded: number;
  }>('/api/applied-tech/diagnose', {
    method: 'POST',
    body: JSON.stringify({
      domain: 'arduino_cpp',
      title: 'Servo jitter check',
      codeOrSymptom: 'Servo motor jitters rapidly when ultrasonic sensor reads distance on Arduino Uno.',
      saveToNotes: true,
      lang: 'en',
    }),
  });
  assert.equal(diagRes.status, 201);
  assert.equal(diagRes.data.xpAwarded, 20);
  assert.ok(diagRes.data.diagnosis.rootCause.length > 5);
  assert.ok(diagRes.data.diagnosis.fixSteps.length >= 1);
});

test('18. Thanawiya Upgrades: Stream Goal (/320), Projected Score, Materials & Flashcards Starter Packs', async () => {
  const tax = await api<{
    systems: Array<{ id: number; code: string }>;
    grades: Array<{ id: number; system_id: number; code: string }>;
  }>('/api/taxonomy');
  assert.equal(tax.status, 200);
  const thanSys = tax.data.systems.find((s) => s.code !== 'applied_tech') || tax.data.systems[0];
  const thanGrade = tax.data.grades.find((g) => g.system_id === thanSys.id) || tax.data.grades[0];

  const profRes = await api<{
    snapshot: {
      profile: { thanawiya_stream?: string; target_score_goal?: number; target_college?: string };
      stats: { projectedScore320?: number; targetScoreGoal?: number; targetScoreTotal?: number };
    };
  }>('/api/profile', {
    method: 'PATCH',
    body: JSON.stringify({
      educationalSystemId: thanSys.id,
      gradeId: thanGrade.id,
      thanawiyaStream: 'science_bio',
      targetScoreGoal: 312,
      targetScoreTotal: 320,
      targetCollege: 'Faculty of Medicine',
    }),
  });
  assert.equal(profRes.status, 200);
  assert.equal(profRes.data.snapshot.profile.thanawiya_stream, 'science_bio');
  assert.equal(profRes.data.snapshot.profile.target_score_goal, 312);
  assert.equal(profRes.data.snapshot.profile.target_college, 'Faculty of Medicine');
  assert.equal(profRes.data.snapshot.stats.targetScoreTotal, 320);
  assert.ok(typeof profRes.data.snapshot.stats.projectedScore320 === 'number');

  const matStarter = await api<{ ok: boolean; added: number }>('/api/materials/starter-pack', {
    method: 'POST',
    body: JSON.stringify({ stream: 'science_bio' }),
  });
  assert.equal(matStarter.status, 201);
  assert.equal(matStarter.data.ok, true);
  assert.ok(matStarter.data.added >= 1);

  const fcStarter = await api<{ ok: boolean; added: number; cards: Array<{ id: number }> }>(
    '/api/flashcards/starter-pack',
    {
      method: 'POST',
      body: JSON.stringify({ stream: 'science_bio' }),
    }
  );
  assert.equal(fcStarter.status, 201);
  assert.equal(fcStarter.data.ok, true);
  assert.ok(fcStarter.data.added >= 1);
  assert.ok(fcStarter.data.cards.length >= 1);
});

test('19. Global API Error Handler: Malformed JSON Returns 400 with Request ID', async () => {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Request-Id': 'e2e_req_check_1' },
    body: '{"email": "broken',
  });
  assert.equal(res.status, 400);
  assert.equal(res.headers.get('x-request-id'), 'e2e_req_check_1');
  const body = (await res.json()) as { code?: string; requestId?: string };
  assert.equal(body.code, 'INVALID_JSON');
  assert.equal(body.requestId, 'e2e_req_check_1');
});




test('Security: a brand-new signup is a student and cannot open any owner route', async () => {
  const email = `plain_${Date.now()}@smartedu.test`;
  const su = await api<{ token: string; user: { role: string } }>('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email, password: TEST_PASS_1, fullName: 'Plain Student' }),
  });
  assert.equal(su.status, 201);
  assert.equal(su.data.user.role, 'student');
  for (const path of ['/api/admin/overview', '/api/admin/students', '/api/admin/export-code', '/api/admin/feedback']) {
    const res = await api(path, {}, su.data.token);
    assert.equal(res.status, 403, `${path} must be owner-only`);
  }
  const promote = await api('/api/admin/students/1', { method: 'PATCH', body: JSON.stringify({ role: 'admin' }) }, su.data.token);
  assert.equal(promote.status, 403);
  await api('/api/auth/account', { method: 'DELETE', body: JSON.stringify({ password: TEST_PASS_1 }) }, su.data.token);
});
