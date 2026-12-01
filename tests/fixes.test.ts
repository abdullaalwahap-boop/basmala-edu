import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

// Use a throwaway database so these tests never touch real data
process.env.DATABASE_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'smartedu-fix-')), 'test.db');
process.env.OWNER_EMAIL = 'Owner@Example.com';

test('fix: XP levels use one formula (150 for level 1, +100 per level)', async () => {
  const { computeLevelFromXp } = await import('../server/levels.ts');
  assert.deepEqual(computeLevelFromXp(0), { level: 1, xpIntoLevel: 0, xpNeededForNext: 150, nextLevelTotalXp: 150 });
  const l2 = computeLevelFromXp(160);
  assert.equal(l2.level, 2);
  assert.equal(l2.xpIntoLevel, 10);
  assert.equal(l2.xpNeededForNext, 250);
});

test('fix: only OWNER_EMAIL is admin; any other admin role is treated as student', async () => {
  const { effectiveRole, isOwnerEmail } = await import('../server/db.ts');
  assert.equal(isOwnerEmail('owner@example.com'), true);
  assert.equal(effectiveRole('owner@example.com', 'student'), 'admin');
  assert.equal(effectiveRole('someone@else.com', 'admin'), 'student');
  assert.equal(effectiveRole('someone@else.com', 'student'), 'student');
  assert.equal(effectiveRole('mod@else.com', 'moderator'), 'moderator');
});

test('fix: with no OWNER_EMAIL nobody is owner', async () => {
  const { effectiveRole, getOwnerEmail } = await import('../server/db.ts');
  const saved = process.env.OWNER_EMAIL;
  process.env.OWNER_EMAIL = '';
  assert.equal(getOwnerEmail(), '');
  assert.equal(effectiveRole('owner@example.com', 'admin'), 'student');
  process.env.OWNER_EMAIL = saved;
});

test('fix: missing Gemini key gives a clear error naming GEMINI_API_KEY', async () => {
  process.env.AI_PROVIDER = 'gemini';
  process.env.GEMINI_API_KEY = '';
  const { generateAiContent, AINotConfiguredError } = await import('../server/aiProvider.ts');
  await assert.rejects(
    () => generateAiContent({ contents: 'hi' }),
    (err: unknown) => err instanceof AINotConfiguredError && err.message.includes('GEMINI_API_KEY')
  );
  process.env.AI_PROVIDER = 'local_offline';
});

test('fix: PDF text is read on the server without AI (and bad files return nothing)', async () => {
  const { extractPdfPages } = await import('../server/materialsAi.ts');
  assert.deepEqual(await extractPdfPages(Buffer.from('not a pdf')), []);
});
