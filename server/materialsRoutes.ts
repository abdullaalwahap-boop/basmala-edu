import express from 'express';
import type { NextFunction, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { db, effectiveRole, uploadsDir, loadFileBlob } from './db.ts';
import { rateLimit, requireAuth, SESSION_COOKIE_NAME } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { asyncHandler } from './http.ts';
import { ATS_CORE_SHEETS, ATS_GROUP_SHEETS } from './data/atsStarterSheets.ts';
import { createNotification, createStudyTaskSafe, getDashboardSnapshot, recalculateStudentState, todayIso } from './engine.ts';
import { AINotConfiguredError, Type, generateAiContent, isAiConfigured, sendAiRouteError } from './aiProvider.ts';
import { runMaterialAssistantAction, processMaterialContent } from './materialsAi.ts';
import type { MaterialAiAction } from './materialsAi.ts';
import {
  attachTagNamesToMaterial,
  createOrSaveMaterial,
  enrichMaterialsList,
  getMaterialsOverview,
  getUserStorageOverview,
  logMaterialActivity,
  replaceMaterialFileVersion,
  searchMaterialsLibrary,
} from './materialsService.ts';
import {
  ALLOWED_UPLOAD_MIMES,
  BLOCKED_UPLOAD_EXTENSIONS,
  MAX_UPLOAD_BYTES,
  SAFE_UPLOAD_EXTENSIONS,
  sanitizeText,
} from './validation.ts';

export const materialsRouter = express.Router();

const materialUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadsDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().slice(0, 10);
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (BLOCKED_UPLOAD_EXTENSIONS.has(ext)) {
      cb(new Error('Dangerous file type blocked for security.'));
      return;
    }
    if (ext === '.doc' || ext === '.ppt' || file.mimetype === 'application/msword' || file.mimetype === 'application/vnd.ms-powerpoint') {
      cb(new Error('Legacy .doc and .ppt formats are not supported. Save as .docx, .pptx, or .pdf instead.'));
      return;
    }
    if (SAFE_UPLOAD_EXTENSIONS.has(ext) && ALLOWED_UPLOAD_MIMES.has(file.mimetype)) {
      cb(null, true);
      return;
    }
    if (ALLOWED_UPLOAD_MIMES.has(file.mimetype) && file.mimetype !== 'application/octet-stream') {
      cb(null, true);
      return;
    }
    cb(new Error('Unsupported file format. Supported: PDF, DOCX, PPTX, Images, Audio (MP3/WAV/M4A/OGG), Video, TXT, MD, CSV.'));
  },
});

// Supports Bearer header, httpOnly cookie, or ?token= for <img>/<video>/<iframe>/<a download>
function requireMediaAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  const cookieToken = (req as express.Request & { cookies?: Record<string, string> }).cookies?.[SESSION_COOKIE_NAME];
  const token =
    authHeader && authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : queryToken || cookieToken || '';

  if (!token) {
    res.status(401).json({ error: 'Authentication required.', errorAr: 'يجب تسجيل الدخول أولاً.' });
    return;
  }

  const row = db
    .prepare(`
      SELECT s.token, s.expires_at, u.id, u.email, u.full_name, u.role
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token = ?
    `)
    .get(token) as
    | { token: string; expires_at: string; id: number; email: string; full_name: string; role: string }
    | undefined;

  if (!row || new Date(row.expires_at).getTime() < Date.now()) {
    res.status(401).json({ error: 'Session expired.', errorAr: 'انتهت الجلسة.' });
    return;
  }
  req.user = { id: row.id, email: row.email, fullName: row.full_name, role: effectiveRole(row.email, row.role) };
  next();
}

function handleError(res: Response, err: unknown) {
  sendAiRouteError(res, err);
}

function getPreferredLang(userId: number): 'en' | 'ar' {
  const row = db.prepare('SELECT preferred_language FROM student_profiles WHERE user_id = ?').get(userId) as
    | { preferred_language: string }
    | undefined;
  return row?.preferred_language === 'en' ? 'en' : 'ar';
}

// =========================================================================
// 1. SUBJECT MANAGEMENT (EDIT, ARCHIVE, RESTORE, SAFE DELETE)
// =========================================================================
materialsRouter.patch('/subjects/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const subjectId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Subject not found.', errorAr: 'المادة مش موجودة.' });
    return;
  }
  const name = sanitizeText(req.body?.name, 80) || String(existing.name);
  const nameAr = sanitizeText(req.body?.nameAr, 80) || name;
  const description =
    req.body?.description !== undefined ? sanitizeText(req.body.description, 400) : String(existing.description || '');
  const color = sanitizeText(req.body?.color, 20) || String(existing.color || '#6D28D9');
  const icon = sanitizeText(req.body?.icon, 30) || String(existing.icon || 'book');

  db.prepare(`
    UPDATE subjects
    SET name = ?, name_ar = ?, description = ?, color = ?, icon = ?, updated_at = datetime('now')
    WHERE id = ? AND user_id = ?
  `).run(name, nameAr, description, color, icon, subjectId, userId);

  res.json({
    ok: true,
    subject: db.prepare('SELECT * FROM subjects WHERE id = ?').get(subjectId),
    snapshot: getDashboardSnapshot(userId),
  });
});

materialsRouter.post('/subjects/:id/archive', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const subjectId = Number(req.params.id);
  const info = db
    .prepare("UPDATE subjects SET is_archived = 1, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
    .run(subjectId, userId);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Subject not found.', errorAr: 'المادة مش موجودة.' });
    return;
  }
  res.json({ ok: true, snapshot: getDashboardSnapshot(userId) });
});

materialsRouter.post('/subjects/:id/restore', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const subjectId = Number(req.params.id);
  const info = db
    .prepare("UPDATE subjects SET is_archived = 0, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
    .run(subjectId, userId);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Subject not found.', errorAr: 'المادة مش موجودة.' });
    return;
  }
  res.json({ ok: true, snapshot: getDashboardSnapshot(userId) });
});

materialsRouter.delete('/subjects/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const subjectId = Number(req.params.id);
  const subj = db.prepare('SELECT id, name, name_ar FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId) as
    | { id: number; name: string; name_ar: string }
    | undefined;
  if (!subj) {
    res.status(404).json({ error: 'Subject not found.', errorAr: 'المادة مش موجودة.' });
    return;
  }

  const moveFilesToTrash = req.query.trashFiles === '1';
  const tx = db.transaction(() => {
    if (moveFilesToTrash) {
      db.prepare("UPDATE materials SET is_deleted = 1, deleted_at = datetime('now'), subject_id = NULL WHERE subject_id = ? AND user_id = ?").run(
        subjectId,
        userId
      );
    } else {
      db.prepare('UPDATE materials SET subject_id = NULL, unit_id = NULL, chapter_id = NULL, lesson_id = NULL, folder_id = NULL WHERE subject_id = ? AND user_id = ?').run(
        subjectId,
        userId
      );
    }
    // Historical quizzes, attempts, tasks, and reports stay intact (subject_id becomes NULL via FK ON DELETE SET NULL)
    db.prepare('DELETE FROM subjects WHERE id = ? AND user_id = ?').run(subjectId, userId);
  });
  tx();

  recalculateStudentState(userId);
  res.json({ ok: true, snapshot: getDashboardSnapshot(userId) });
});

// =========================================================================
// 2. LIBRARY OVERVIEW, STORAGE, SEARCH, TRASH
// =========================================================================
materialsRouter.get('/materials/overview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json(getMaterialsOverview(req.user!.id));
});

materialsRouter.get('/materials/storage', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json(getUserStorageOverview(req.user!.id));
});

materialsRouter.get('/materials/trash', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const overview = getMaterialsOverview(req.user!.id);
  res.json({ trash: overview.trash, storage: overview.storage });
});

materialsRouter.get('/materials/search', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const results = searchMaterialsLibrary(req.user!.id, {
    q: typeof req.query.q === 'string' ? req.query.q : undefined,
    subjectId: req.query.subjectId ? Number(req.query.subjectId) : undefined,
    category: typeof req.query.category === 'string' ? req.query.category : undefined,
    folderId: req.query.folderId ? Number(req.query.folderId) : undefined,
    unitId: req.query.unitId ? Number(req.query.unitId) : undefined,
    favoritesOnly: req.query.favorites === '1',
    dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
    tagId: req.query.tagId ? Number(req.query.tagId) : undefined,
  });
  res.json({ results });
});

// =========================================================================
// 3. UNITS / CHAPTERS / LESSONS & FOLDERS
// =========================================================================
materialsRouter.post('/materials/units', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const subjectId = Number(req.body?.subjectId);
  const title = sanitizeText(req.body?.title, 150);
  const nodeType = ['unit', 'chapter', 'lesson'].includes(String(req.body?.nodeType)) ? String(req.body.nodeType) : 'unit';
  const parentId = req.body?.parentId ? Number(req.body.parentId) : null;
  if (!subjectId || !title) {
    res.status(400).json({ error: 'Subject and unit title are required.', errorAr: 'اختر المادة واكتب عنوان الوحدة.' });
    return;
  }
  const ownSubj = db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId);
  if (!ownSubj) {
    res.status(403).json({ error: 'Invalid subject.', errorAr: 'المادة غير صالحة.' });
    return;
  }
  const info = db
    .prepare(
      'INSERT INTO material_units (user_id, subject_id, parent_id, node_type, title, description, order_index) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(userId, subjectId, parentId, nodeType, title, sanitizeText(req.body?.description, 300), Number(req.body?.orderIndex) || 0);

  res.status(201).json({
    unit: db.prepare('SELECT * FROM material_units WHERE id = ?').get(Number(info.lastInsertRowid)),
  });
});

materialsRouter.patch('/materials/units/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const unitId = Number(req.params.id);
  const title = sanitizeText(req.body?.title, 150);
  if (!title) {
    res.status(400).json({ error: 'Title required.', errorAr: 'اكتب العنوان الجديد.' });
    return;
  }
  const info = db
    .prepare('UPDATE material_units SET title = ?, description = COALESCE(?, description) WHERE id = ? AND user_id = ?')
    .run(title, req.body?.description !== undefined ? sanitizeText(req.body.description, 300) : null, unitId, userId);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Unit not found.', errorAr: 'الوحدة غير موجودة.' });
    return;
  }
  res.json({ ok: true, unit: db.prepare('SELECT * FROM material_units WHERE id = ?').get(unitId) });
});

materialsRouter.delete('/materials/units/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const unitId = Number(req.params.id);
  db.prepare('UPDATE materials SET unit_id = NULL WHERE unit_id = ? AND user_id = ?').run(unitId, userId);
  db.prepare('UPDATE materials SET chapter_id = NULL WHERE chapter_id = ? AND user_id = ?').run(unitId, userId);
  db.prepare('DELETE FROM material_units WHERE id = ? AND user_id = ?').run(unitId, userId);
  res.json({ ok: true });
});

materialsRouter.post('/materials/folders', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const name = sanitizeText(req.body?.name, 100);
  if (!name) {
    res.status(400).json({ error: 'Folder name is required.', errorAr: 'اكتب اسم المجلد الأول.' });
    return;
  }
  const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
  const parentId = req.body?.parentId ? Number(req.body.parentId) : null;
  const color = sanitizeText(req.body?.color, 20) || '#7C3AED';
  const info = db
    .prepare('INSERT INTO material_folders (user_id, subject_id, parent_id, name, color) VALUES (?, ?, ?, ?, ?)')
    .run(userId, subjectId, parentId, name, color);
  res.status(201).json({ folder: db.prepare('SELECT * FROM material_folders WHERE id = ?').get(Number(info.lastInsertRowid)) });
});

materialsRouter.patch('/materials/folders/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const folderId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM material_folders WHERE id = ? AND user_id = ?').get(folderId, userId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Folder not found.', errorAr: 'المجلد غير موجود.' });
    return;
  }
  const name = sanitizeText(req.body?.name, 100) || String(existing.name);
  const parentId = req.body?.parentId !== undefined ? (req.body.parentId ? Number(req.body.parentId) : null) : existing.parent_id;
  if (parentId === folderId) {
    res.status(400).json({ error: 'Cannot move folder inside itself.', errorAr: 'مينفعش تنقل المجلد جوه نفسه.' });
    return;
  }
  db.prepare('UPDATE material_folders SET name = ?, parent_id = ? WHERE id = ? AND user_id = ?').run(name, parentId, folderId, userId);
  res.json({ ok: true, folder: db.prepare('SELECT * FROM material_folders WHERE id = ?').get(folderId) });
});

materialsRouter.delete('/materials/folders/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const folderId = Number(req.params.id);
  db.prepare('UPDATE materials SET folder_id = NULL WHERE folder_id = ? AND user_id = ?').run(folderId, userId);
  db.prepare('DELETE FROM material_folders WHERE id = ? AND user_id = ?').run(folderId, userId);
  res.json({ ok: true });
});

// =========================================================================
// 4. UPLOAD / CREATE MATERIAL + DUPLICATE DETECTION + BULK ACTIONS
// =========================================================================
materialsRouter.post('/materials/upload', requireAuth, (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  materialUpload.single('file')(req, res, (uploadErr) => {
    if (uploadErr) {
      res.status(400).json({
        error: uploadErr.message,
        errorAr: uploadErr.message.includes('Dangerous')
          ? 'نوع الملف ده محظور لأسباب الأمان.'
          : 'صيغة الملف غير مدعومة أو حجمه أكبر من الحد المسموح (50 ميجابايت).',
      });
      return;
    }

    void Promise.resolve((async () => {
    try {
      const userId = req.user!.id;
      const file = req.file;
      const title = sanitizeText(req.body?.title, 200) || file?.originalname || '';
      const rawText = sanitizeText(req.body?.content, 80000);
      const url = sanitizeText(req.body?.url, 1000);

      if (!file && !rawText && !url) {
        res.status(400).json({
          error: 'Please upload a file, write study notes, or add a link.',
          errorAr: 'من فضلك اختار ملف أو اكتب ملاحظة أو حط رابط تعليمي.',
        });
        return;
      }

      const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
      if (subjectId) {
        const own = db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId);
        if (!own) {
          if (file?.path && fs.existsSync(file.path)) fs.unlinkSync(file.path);
          res.status(403).json({ error: 'Invalid subject.', errorAr: 'المادة المحددة غير صالحة.' });
          return;
        }
      }

      let tagNames: string[] = [];
      if (typeof req.body?.tags === 'string') {
        try {
          const parsed = JSON.parse(req.body.tags);
          if (Array.isArray(parsed)) tagNames = parsed.map(String);
        } catch {
          tagNames = req.body.tags.split(',').map((s: string) => s.trim()).filter(Boolean);
        }
      } else if (Array.isArray(req.body?.tags)) {
        tagNames = req.body.tags.map(String);
      }

      const result = await createOrSaveMaterial({
        userId,
        file,
        title: title || 'ملف دراسي جديد',
        description: sanitizeText(req.body?.description, 500),
        subjectId,
        unitId: req.body?.unitId ? Number(req.body.unitId) : null,
        chapterId: req.body?.chapterId ? Number(req.body.chapterId) : null,
        lessonId: req.body?.lessonId ? Number(req.body.lessonId) : null,
        folderId: req.body?.folderId ? Number(req.body.folderId) : null,
        requestedCategory: sanitizeText(req.body?.category || req.body?.type, 30),
        rawText,
        url,
        tagNames,
        allowDuplicate: req.body?.allowDuplicate === 'true' || req.body?.allowDuplicate === true,
        language: getPreferredLang(userId),
      });

      if (result.duplicateDetected) {
        res.status(409).json({
          duplicateDetected: true,
          existingMaterial: result.existingMaterial,
          error: 'This file already exists in your library.',
          errorAr: 'الملف ده موجود عندك بالفعل. تحب تستخدم النسخة الموجودة ولا تضيف نسخة جديدة؟',
        });
        return;
      }

      res.status(201).json({
        duplicateDetected: false,
        material: result.material,
        storageWarning: result.storageWarning,
        snapshot: getDashboardSnapshot(userId),
      });
    } catch (err) {
      if (req.file?.path && fs.existsSync(req.file.path)) {
        try {
          fs.unlinkSync(req.file.path);
        } catch {
          // ignore
        }
      }
      handleError(res, err);
    }
    })()).catch(next);
  });
});

materialsRouter.post('/materials/bulk-action', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const ids = Array.isArray(req.body?.materialIds)
    ? req.body.materialIds.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)
    : [];
  const action = sanitizeText(req.body?.action, 30);

  if (ids.length === 0) {
    res.status(400).json({ error: 'Select at least one material.', errorAr: 'اختار ملف واحد على الأقل الأول.' });
    return;
  }

  const placeholders = ids.map(() => '?').join(',');
  if (action === 'delete') {
    db.prepare(`UPDATE materials SET is_deleted = 1, deleted_at = datetime('now') WHERE user_id = ? AND id IN (${placeholders})`).run(
      userId,
      ...ids
    );
  } else if (action === 'move') {
    const folderId = req.body?.folderId ? Number(req.body.folderId) : null;
    const unitId = req.body?.unitId ? Number(req.body.unitId) : null;
    const subjectId = req.body?.subjectId !== undefined ? (req.body.subjectId ? Number(req.body.subjectId) : null) : undefined;
    if (subjectId !== undefined) {
      db.prepare(`UPDATE materials SET subject_id = ?, folder_id = ?, unit_id = ?, updated_at = datetime('now') WHERE user_id = ? AND id IN (${placeholders})`).run(
        subjectId,
        folderId,
        unitId,
        userId,
        ...ids
      );
    } else {
      db.prepare(`UPDATE materials SET folder_id = ?, unit_id = ?, updated_at = datetime('now') WHERE user_id = ? AND id IN (${placeholders})`).run(
        folderId,
        unitId,
        userId,
        ...ids
      );
    }
  } else if (action === 'favorite') {
    const ins = db.prepare('INSERT OR IGNORE INTO material_favorites (user_id, material_id) VALUES (?, ?)');
    for (const id of ids) ins.run(userId, id);
  } else if (action === 'unfavorite') {
    db.prepare(`DELETE FROM material_favorites WHERE user_id = ? AND material_id IN (${placeholders})`).run(userId, ...ids);
  }

  res.json({ ok: true, count: ids.length, snapshot: getDashboardSnapshot(userId) });
});

// =========================================================================
// 5. MATERIAL DETAILS, PROTECTED FILE STREAMING, VERSIONS, NOTES, BOOKMARKS
// =========================================================================
materialsRouter.get('/materials/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const materialId = Number(req.params.id);
  const raw = db
    .prepare(`
      SELECT m.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             u.title as unit_title, f.name as folder_name
      FROM materials m
      LEFT JOIN subjects s ON s.id = m.subject_id
      LEFT JOIN material_units u ON u.id = m.unit_id
      LEFT JOIN material_folders f ON f.id = m.folder_id
      WHERE m.id = ? AND m.user_id = ?
    `)
    .get(materialId, userId) as Record<string, unknown> | undefined;

  if (!raw) {
    res.status(404).json({ error: 'Material not found.', errorAr: 'الملف مش موجود.' });
    return;
  }

  // Record access timestamp for "آخر الملفات"
  if (Number(raw.is_deleted) === 0) {
    db.prepare("UPDATE materials SET last_accessed_at = datetime('now') WHERE id = ? AND user_id = ?").run(materialId, userId);
    logMaterialActivity(userId, materialId, raw.subject_id ? Number(raw.subject_id) : null, 'opened', String(raw.title));
  }

  const material = enrichMaterialsList(userId, [raw])[0];
  const chunks = db
    .prepare('SELECT id, chunk_index, page_number, content FROM material_chunks WHERE material_id = ? AND user_id = ? ORDER BY page_number ASC, chunk_index ASC')
    .all(materialId, userId);
  const versions = db
    .prepare('SELECT id, version_number, file_size, mime_type, original_name, url, summary, status, notes, created_at FROM material_versions WHERE material_id = ? AND user_id = ? ORDER BY version_number DESC')
    .all(materialId, userId);
  const bookmarks = db
    .prepare('SELECT * FROM material_bookmarks WHERE material_id = ? AND user_id = ? ORDER BY page_number ASC, timestamp_seconds ASC, id DESC')
    .all(materialId, userId);
  const notes = db
    .prepare('SELECT * FROM notes WHERE material_id = ? AND user_id = ? ORDER BY id DESC')
    .all(materialId, userId);

  const relatedRaw = db
    .prepare(`
      SELECT m.id, m.title, m.content_category, m.type, m.subject_id, m.unit_id, s.name_ar as subject_name_ar
      FROM materials m
      LEFT JOIN subjects s ON s.id = m.subject_id
      WHERE m.user_id = ? AND m.id != ? AND m.is_deleted = 0
        AND (m.unit_id = ? OR m.subject_id = ?)
      ORDER BY CASE WHEN m.unit_id = ? THEN 0 ELSE 1 END, m.id DESC
      LIMIT 6
    `)
    .all(userId, materialId, raw.unit_id || -1, raw.subject_id || -1, raw.unit_id || -1);

  const linkedTasks = db
    .prepare('SELECT id, title, scheduled_date, status FROM tasks WHERE material_id = ? AND user_id = ? ORDER BY id DESC')
    .all(materialId, userId);
  const linkedQuizzes = db
    .prepare('SELECT id, title, material_version_id, created_at FROM quizzes WHERE material_id = ? AND user_id = ? ORDER BY id DESC')
    .all(materialId, userId);
  const linkedQuests = db
    .prepare('SELECT id, title, status FROM smart_quests WHERE material_id = ? AND user_id = ? ORDER BY id DESC')
    .all(materialId, userId);

  res.json({
    material,
    chunks,
    versions,
    bookmarks,
    notes,
    related: relatedRaw,
    linked: { tasks: linkedTasks, quizzes: linkedQuizzes, quests: linkedQuests },
  });
});

function streamFileWithAuth(
  req: AuthenticatedRequest,
  res: Response,
  filePath: string | null,
  mimeType: string | null,
  originalName: string | null
) {
  if (!filePath) {
    res.status(404).json({ error: 'Stored file missing on disk.', errorAr: 'الملف الفعلي غير متوفر.' });
    return;
  }

  const resolvedUploadsDir = path.resolve(uploadsDir);
  const resolvedPath = path.resolve(filePath);
  const rel = path.relative(resolvedUploadsDir, resolvedPath);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    res.status(403).json({ error: 'Invalid file path access.', errorAr: 'مسار الملف غير مصرح به.' });
    return;
  }

  if (!fs.existsSync(resolvedPath)) {
    // Cold start on Vercel: the /tmp file is gone, serve the database copy.
    const blob = loadFileBlob(resolvedPath);
    if (!blob) {
      res.status(404).json({ error: 'Stored file missing on disk.', errorAr: 'الملف الفعلي غير متوفر.' });
      return;
    }
    const safeBlobName = encodeURIComponent(originalName || path.basename(resolvedPath));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader(
      'Content-Disposition',
      `${req.query.download === '1' ? 'attachment' : 'inline'}; filename*=UTF-8''${safeBlobName}`
    );
    res.setHeader('Content-Type', mimeType || blob.mime || 'application/octet-stream');
    res.setHeader('Content-Length', blob.data.length);
    res.end(blob.data);
    return;
  }

  const stat = fs.statSync(resolvedPath);
  const totalSize = stat.size;
  const safeName = encodeURIComponent(originalName || path.basename(resolvedPath));
  const downloadMode = req.query.download === '1';
  const contentType = mimeType || 'application/octet-stream';

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader(
    'Content-Disposition',
    `${downloadMode ? 'attachment' : 'inline'}; filename*=UTF-8''${safeName}`
  );

  // Support HTTP Range requests for video streaming
  const range = req.headers.range;
  if (range && totalSize > 0) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
    if (!match || (!match[1] && !match[2])) {
      res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
      res.end();
      return;
    }

    let start: number;
    let end: number;
    if (!match[1] && match[2]) {
      const suffixLen = parseInt(match[2], 10);
      if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
        res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
        res.end();
        return;
      }
      start = Math.max(0, totalSize - suffixLen);
      end = totalSize - 1;
    } else {
      start = parseInt(match[1], 10);
      end = match[2] ? Math.min(totalSize - 1, parseInt(match[2], 10)) : totalSize - 1;
    }

    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= totalSize || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${totalSize}` });
      res.end();
      return;
    }

    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${totalSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType,
    });
    fs.createReadStream(resolvedPath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Length': totalSize,
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
  });
  fs.createReadStream(resolvedPath).pipe(res);
}

materialsRouter.get('/materials/:id/file', requireMediaAuth, (req: AuthenticatedRequest, res: Response) => {
  const mat = db
    .prepare('SELECT file_path, mime_type, original_name, title FROM materials WHERE id = ? AND user_id = ?')
    .get(Number(req.params.id), req.user!.id) as
    | { file_path: string | null; mime_type: string | null; original_name: string | null; title: string }
    | undefined;
  if (!mat) {
    res.status(404).json({ error: 'Material not found.', errorAr: 'الملف غير موجود أو غير مصرح بالوصول.' });
    return;
  }
  streamFileWithAuth(req, res, mat.file_path, mat.mime_type, mat.original_name || mat.title);
});

materialsRouter.get('/materials/versions/:versionId/file', requireMediaAuth, (req: AuthenticatedRequest, res: Response) => {
  const ver = db
    .prepare('SELECT file_path, mime_type, original_name FROM material_versions WHERE id = ? AND user_id = ?')
    .get(Number(req.params.versionId), req.user!.id) as
    | { file_path: string | null; mime_type: string | null; original_name: string | null }
    | undefined;
  if (!ver) {
    res.status(404).json({ error: 'Version file not found.', errorAr: 'النسخة المطلوبة غير موجودة.' });
    return;
  }
  streamFileWithAuth(req, res, ver.file_path, ver.mime_type, ver.original_name || 'version-file');
});

materialsRouter.patch('/materials/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const materialId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM materials WHERE id = ? AND user_id = ?').get(materialId, userId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Material not found.', errorAr: 'الملف غير موجود.' });
    return;
  }

  const title = sanitizeText(req.body?.title, 200) || String(existing.title);
  const description =
    req.body?.description !== undefined ? sanitizeText(req.body.description, 500) : String(existing.description || '');
  const subjectId =
    req.body?.subjectId !== undefined ? (req.body.subjectId ? Number(req.body.subjectId) : null) : existing.subject_id;
  const unitId = req.body?.unitId !== undefined ? (req.body.unitId ? Number(req.body.unitId) : null) : existing.unit_id;
  const chapterId =
    req.body?.chapterId !== undefined ? (req.body.chapterId ? Number(req.body.chapterId) : null) : existing.chapter_id;
  const lessonId =
    req.body?.lessonId !== undefined ? (req.body.lessonId ? Number(req.body.lessonId) : null) : existing.lesson_id;
  const folderId =
    req.body?.folderId !== undefined ? (req.body.folderId ? Number(req.body.folderId) : null) : existing.folder_id;
  const contentCategory =
    req.body?.contentCategory !== undefined
      ? sanitizeText(req.body.contentCategory, 30)
      : String(existing.content_category || 'document');
  const lastPositionSeconds =
    req.body?.lastPositionSeconds !== undefined
      ? Math.max(0, Math.round(Number(req.body.lastPositionSeconds) || 0))
      : Number(existing.last_position_seconds || 0);
  const completedReading =
    req.body?.completedReading !== undefined
      ? req.body.completedReading
        ? 1
        : 0
      : Number(existing.completed_reading || 0);

  db.prepare(`
    UPDATE materials
    SET title = ?, description = ?, subject_id = ?, unit_id = ?, chapter_id = ?, lesson_id = ?, folder_id = ?,
        content_category = ?, last_position_seconds = ?, completed_reading = ?, updated_at = datetime('now')
    WHERE id = ? AND user_id = ?
  `).run(
    title,
    description,
    subjectId,
    unitId,
    chapterId,
    lessonId,
    folderId,
    contentCategory,
    lastPositionSeconds,
    completedReading,
    materialId,
    userId
  );

  if (req.body?.completedReading === true) {
    logMaterialActivity(userId, materialId, subjectId ? Number(subjectId) : null, 'completed_reading', title);
  } else if (title !== String(existing.title)) {
    logMaterialActivity(userId, materialId, subjectId ? Number(subjectId) : null, 'renamed', title);
  }

  const updated = db.prepare('SELECT * FROM materials WHERE id = ?').get(materialId) as Record<string, unknown>;
  res.json({ ok: true, material: enrichMaterialsList(userId, [updated])[0] });
});

materialsRouter.post('/materials/:id/replace', requireAuth, (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  materialUpload.single('file')(req, res, (uploadErr) => {
    if (uploadErr) {
      res.status(400).json({ error: uploadErr.message, errorAr: 'صيغة أو حجم الملف الجديد غير صالح.' });
      return;
    }
    void Promise.resolve((async () => {
    try {
      const userId = req.user!.id;
      const materialId = Number(req.params.id);
      const rawText = sanitizeText(req.body?.content, 80000);
      if (!req.file && !rawText) {
        res.status(400).json({ error: 'Provide a replacement file or text.', errorAr: 'ارفع ملف جديد أو اكتب المحتوى البديل.' });
        return;
      }
      const updated = await replaceMaterialFileVersion({
        userId,
        materialId,
        file: req.file,
        rawText,
        notes: sanitizeText(req.body?.notes, 200),
        language: getPreferredLang(userId),
      });
      const updatedObj = updated as Record<string, unknown>;
      if (updatedObj?.status === 'failed') {
        createNotification(
          userId,
          'task',
          'Material Updated — Extraction Failed',
          'اتحفظت النسخة الجديدة لكن تعذّر استخراج النص',
          String(updatedObj.processing_error || `Saved new version of "${String(updatedObj.title)}", but automatic extraction could not complete.`),
          `اتحفظت النسخة الجديدة من "${String(updatedObj.title)}" لكن تعذّر استخراج النص تلقائياً. تقدر تعيد المعالجة لاحقاً.`,
          'materials'
        );
      } else {
        createNotification(
          userId,
          'task',
          'Material Updated',
          'تم استبدال الملف بنسخة أحدث',
          `A new version of "${String(updatedObj.title)}" was saved safely.`,
          `اتحفظت نسخة جديدة من "${String(updatedObj.title)}" مع الاحتفاظ بسجل النسخ القديمة.`,
          'materials'
        );
      }
      res.json({ ok: true, material: enrichMaterialsList(userId, [updatedObj])[0] });
    } catch (err) {
      handleError(res, err);
    }
    })()).catch(next);
  });
});

materialsRouter.post('/materials/:id/versions/:versionId/restore', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const materialId = Number(req.params.id);
  const versionId = Number(req.params.versionId);

  const ver = db
    .prepare('SELECT * FROM material_versions WHERE id = ? AND material_id = ? AND user_id = ?')
    .get(versionId, materialId, userId) as Record<string, unknown> | undefined;
  const mat = db.prepare('SELECT * FROM materials WHERE id = ? AND user_id = ?').get(materialId, userId) as
    | Record<string, unknown>
    | undefined;
  if (!ver || !mat) {
    res.status(404).json({ error: 'Version not found.', errorAr: 'النسخة غير موجودة.' });
    return;
  }

  const nextVer = Number(mat.current_version || 1) + 1;
  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO material_versions (material_id, user_id, version_number, file_path, file_size, mime_type, original_name, file_hash, url, raw_text, summary, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?)
    `).run(
      materialId,
      userId,
      nextVer,
      ver.file_path || null,
      Number(ver.file_size || 0),
      ver.mime_type || null,
      ver.original_name || null,
      ver.file_hash || null,
      ver.url || null,
      String(ver.raw_text || ''),
      String(ver.summary || ''),
      `استرجاع النسخة رقم ${ver.version_number}`
    );

    db.prepare(`
      UPDATE materials
      SET file_path = ?, file_size = ?, mime_type = ?, original_name = ?, file_hash = ?, url = ?,
          raw_text = ?, summary = ?, current_version = ?, updated_at = datetime('now')
      WHERE id = ? AND user_id = ?
    `).run(
      ver.file_path || null,
      Number(ver.file_size || 0),
      ver.mime_type || null,
      ver.original_name || null,
      ver.file_hash || null,
      ver.url || null,
      String(ver.raw_text || ''),
      String(ver.summary || ''),
      nextVer,
      materialId,
      userId
    );
    logMaterialActivity(userId, materialId, mat.subject_id ? Number(mat.subject_id) : null, 'restored', `v${ver.version_number} -> v${nextVer}`);
  });
  tx();

  res.json({ ok: true, material: db.prepare('SELECT * FROM materials WHERE id = ?').get(materialId) });
});

async function handleMaterialReprocess(req: AuthenticatedRequest, res: Response) {
  try {
    const userId = req.user!.id;
    const materialId = Number(req.params.id);
    const mat = db
      .prepare('SELECT * FROM materials WHERE id = ? AND user_id = ? AND COALESCE(is_deleted, 0) = 0')
      .get(materialId, userId) as Record<string, unknown> | undefined;
    if (!mat) {
      res.status(404).json({ error: 'Material not found.', errorAr: 'الملف غير موجود.' });
      return;
    }

    const rawFilePath = mat.file_path ? String(mat.file_path) : '';
    const lang = getPreferredLang(userId);
    let extracted;

    if (rawFilePath) {
      const uploadsRoot = path.resolve(uploadsDir);
      const resolvedFile = path.resolve(rawFilePath);
      if (resolvedFile !== uploadsRoot && !resolvedFile.startsWith(uploadsRoot + path.sep)) {
        res.status(403).json({ error: 'Invalid stored file path.', errorAr: 'مسار الملف المحفوظ غير صالح.' });
        return;
      }
      const ext = path.extname(resolvedFile).toLowerCase();
      const mimeType = String(mat.mime_type || '');
      // Cold start on Vercel: /tmp is wiped, so fall back to the database copy.
      const blob = fs.existsSync(resolvedFile) ? null : loadFileBlob(resolvedFile);
      if (!fs.existsSync(resolvedFile) && !blob) {
        res.status(404).json({
          error: 'Source file is missing from storage.',
          errorAr: 'الملف الأصلي غير موجود على الخادم. يرجى إعادة رفعه.',
        });
        return;
      }
      const fileBuf = blob ? blob.data : fs.readFileSync(resolvedFile);
      if (mimeType.startsWith('text/') || ['.txt', '.md', '.csv'].includes(ext)) {
        extracted = await processMaterialContent({
          rawText: fileBuf.toString('utf8'),
          title: String(mat.title),
          language: lang,
        });
      } else {
        extracted = await processMaterialContent({
          buffer: fileBuf,
          mimeType: mimeType || 'application/pdf',
          ext,
          title: String(mat.title),
          language: lang,
        });
      }
    } else if (String(mat.raw_text || '').trim()) {
      extracted = await processMaterialContent({
        rawText: String(mat.raw_text),
        url: mat.url ? String(mat.url) : undefined,
        title: String(mat.title),
        language: lang,
      });
    } else if (String(mat.url || '').trim()) {
      extracted = await processMaterialContent({
        url: String(mat.url),
        title: String(mat.title),
        language: lang,
      });
    } else {
      res.status(422).json({
        error: 'Material has no stored file or text to reprocess.',
        errorAr: 'لا يوجد ملف أو نص مخزن لإعادة معالجته.',
      });
      return;
    }

    const tx = db.transaction(() => {
      db.prepare(`
        UPDATE materials
        SET summary = ?, raw_text = ?, ai_processed = ?, status = ?, processing_error = ?, updated_at = datetime('now')
        WHERE id = ? AND user_id = ?
      `).run(
        extracted.summary,
        extracted.extractedText,
        extracted.aiProcessed ? 1 : 0,
        extracted.status,
        extracted.errorMessage || '',
        materialId,
        userId
      );
      db.prepare('DELETE FROM material_chunks WHERE material_id = ? AND user_id = ?').run(materialId, userId);
      const chunkIns = db.prepare(
        'INSERT INTO material_chunks (material_id, user_id, chunk_index, page_number, content) VALUES (?, ?, ?, ?, ?)'
      );
      extracted.chunks.forEach((ch, idx) => chunkIns.run(materialId, userId, idx, ch.pageNumber, ch.content));
      logMaterialActivity(
        userId,
        materialId,
        mat.subject_id ? Number(mat.subject_id) : null,
        extracted.status === 'failed' ? 'reprocess_failed' : 'reprocessed',
        String(mat.title)
      );
    });
    tx();

    const updated = db.prepare('SELECT * FROM materials WHERE id = ?').get(materialId) as Record<string, unknown>;
    const enriched = enrichMaterialsList(userId, [updated])[0];

    if (extracted.status === 'failed') {
      const code = extracted.aiErrorCode || (!isAiConfigured() ? 'AI_NOT_CONFIGURED' : 'EXTRACTION_FAILED');
      const status =
        code === 'AI_QUOTA_EXCEEDED'
          ? 429
          : code === 'AI_NOT_CONFIGURED' || code === 'AI_UNAVAILABLE'
            ? 503
            : 422;
      res.status(status).json({
        ok: false,
        code,
        error: extracted.errorMessage || 'Failed to extract readable text from this file.',
        errorAr: extracted.errorMessage || 'تعذر استخراج نص مقروء من هذا الملف.',
        material: enriched,
      });
      return;
    }

    res.json({ ok: true, material: enriched });
  } catch (err) {
    handleError(res, err);
  }
}

materialsRouter.post('/materials/:id/retry', requireAuth, handleMaterialReprocess);
materialsRouter.post('/materials/:id/reprocess', requireAuth, handleMaterialReprocess);

materialsRouter.post('/materials/:id/favorite', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const materialId = Number(req.params.id);
  const exists = db
    .prepare('SELECT 1 FROM material_favorites WHERE user_id = ? AND material_id = ?')
    .get(userId, materialId);
  if (exists) {
    db.prepare('DELETE FROM material_favorites WHERE user_id = ? AND material_id = ?').run(userId, materialId);
    res.json({ ok: true, isFavorite: false });
  } else {
    db.prepare('INSERT OR IGNORE INTO material_favorites (user_id, material_id) VALUES (?, ?)').run(userId, materialId);
    res.json({ ok: true, isFavorite: true });
  }
});

materialsRouter.post('/materials/:id/tags', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const materialId = Number(req.params.id);
  const own = db.prepare('SELECT id FROM materials WHERE id = ? AND user_id = ?').get(materialId, userId);
  if (!own) {
    res.status(404).json({ error: 'Material not found.', errorAr: 'الملف غير موجود.' });
    return;
  }
  const tagNames = Array.isArray(req.body?.tags)
    ? req.body.tags.map(String)
    : req.body?.name
      ? [String(req.body.name)]
      : [];
  attachTagNamesToMaterial(userId, materialId, tagNames);
  const tags = db
    .prepare('SELECT t.id, t.name, t.color FROM material_tags mt JOIN tags t ON t.id = mt.tag_id WHERE mt.material_id = ? AND mt.user_id = ?')
    .all(materialId, userId);
  res.json({ ok: true, tags });
});

materialsRouter.delete('/materials/:id/tags/:tagId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM material_tags WHERE material_id = ? AND tag_id = ? AND user_id = ?').run(
    Number(req.params.id),
    Number(req.params.tagId),
    req.user!.id
  );
  res.json({ ok: true });
});

materialsRouter.post('/materials/:id/bookmarks', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const materialId = Number(req.params.id);
  const own = db.prepare('SELECT id, subject_id FROM materials WHERE id = ? AND user_id = ?').get(materialId, userId) as
    | { id: number; subject_id: number | null }
    | undefined;
  if (!own) {
    res.status(404).json({ error: 'Material not found.', errorAr: 'الملف غير موجود.' });
    return;
  }
  const pageNumber = Math.max(1, Number(req.body?.pageNumber) || 1);
  const timestampSeconds = Math.max(0, Number(req.body?.timestampSeconds) || 0);
  const label = sanitizeText(req.body?.label, 120) || `علامة صفحة ${pageNumber}`;
  const noteText = sanitizeText(req.body?.noteText, 2000);
  const highlightText = sanitizeText(req.body?.highlightText, 1000);

  const info = db
    .prepare(`
      INSERT INTO material_bookmarks (material_id, user_id, page_number, timestamp_seconds, label, note_text, highlight_text)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `)
    .run(materialId, userId, pageNumber, timestampSeconds, label, noteText, highlightText);

  logMaterialActivity(userId, materialId, own.subject_id, 'note_added', label);
  res.status(201).json({ bookmark: db.prepare('SELECT * FROM material_bookmarks WHERE id = ?').get(Number(info.lastInsertRowid)) });
});

materialsRouter.delete('/materials/:id/bookmarks/:bookmarkId', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM material_bookmarks WHERE id = ? AND material_id = ? AND user_id = ?').run(
    Number(req.params.bookmarkId),
    Number(req.params.id),
    req.user!.id
  );
  res.json({ ok: true });
});

materialsRouter.post('/materials/:id/notes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const materialId = Number(req.params.id);
  const mat = db.prepare('SELECT id, subject_id, unit_id FROM materials WHERE id = ? AND user_id = ?').get(materialId, userId) as
    | { id: number; subject_id: number | null; unit_id: number | null }
    | undefined;
  if (!mat) {
    res.status(404).json({ error: 'Material not found.', errorAr: 'الملف غير موجود.' });
    return;
  }
  const title = sanitizeText(req.body?.title, 150) || 'ملاحظة دراسية';
  const content = sanitizeText(req.body?.content, 10000);
  if (!content) {
    res.status(400).json({ error: 'Note content required.', errorAr: 'اكتب محتوى الملاحظة الأول.' });
    return;
  }
  const info = db
    .prepare(`
      INSERT INTO notes (user_id, subject_id, material_id, unit_id, page_number, timestamp_seconds, highlight_text, title, content)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      userId,
      mat.subject_id,
      materialId,
      mat.unit_id,
      req.body?.pageNumber ? Number(req.body.pageNumber) : null,
      req.body?.timestampSeconds ? Number(req.body.timestampSeconds) : null,
      sanitizeText(req.body?.highlightText, 500),
      title,
      content
    );
  logMaterialActivity(userId, materialId, mat.subject_id, 'note_added', title);
  res.status(201).json({ note: db.prepare('SELECT * FROM notes WHERE id = ?').get(Number(info.lastInsertRowid)) });
});

materialsRouter.post('/materials/:id/check-link', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const mat = db.prepare('SELECT url FROM materials WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user!.id) as
    | { url: string | null }
    | undefined;
  if (!mat?.url) {
    res.status(404).json({ reachable: false, errorAr: 'مفيش رابط متسجل للملف ده.' });
    return;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(mat.url, { method: 'HEAD', signal: controller.signal });
    clearTimeout(timer);
    res.json({ reachable: resp.ok || resp.status < 405, status: resp.status });
  } catch {
    res.json({ reachable: false, errorAr: 'الرابط مش بيستجيب دلوقتي أو فيه مشكلة في الاتصال.' });
  }
}));

// Soft Delete -> Restore -> Permanent Delete
materialsRouter.delete('/materials/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const materialId = Number(req.params.id);
  const mat = db.prepare('SELECT * FROM materials WHERE id = ? AND user_id = ?').get(materialId, userId) as
    | Record<string, unknown>
    | undefined;
  if (!mat) {
    res.status(404).json({ error: 'Material not found.', errorAr: 'الملف غير موجود.' });
    return;
  }

  const permanent = req.query.permanent === '1';
  if (!permanent && Number(mat.is_deleted) === 0) {
    db.prepare("UPDATE materials SET is_deleted = 1, deleted_at = datetime('now') WHERE id = ? AND user_id = ?").run(materialId, userId);
    res.json({ ok: true, movedToTrash: true, snapshot: getDashboardSnapshot(userId) });
    return;
  }

  // Permanent deletion: remove physical files for this material & its versions, preserve historical quiz attempts / reports via ON DELETE SET NULL
  const versions = db
    .prepare('SELECT file_path FROM material_versions WHERE material_id = ? AND user_id = ?')
    .all(materialId, userId) as Array<{ file_path: string | null }>;
  const pathsToDelete = new Set<string>();
  if (mat.file_path) pathsToDelete.add(String(mat.file_path));
  for (const v of versions) {
    if (v.file_path) pathsToDelete.add(v.file_path);
  }
  for (const fp of pathsToDelete) {
    if (fs.existsSync(fp)) {
      try {
        fs.unlinkSync(fp);
      } catch {
        // ignore fs cleanup error
      }
    }
  }

  db.prepare('DELETE FROM materials WHERE id = ? AND user_id = ?').run(materialId, userId);
  res.json({ ok: true, permanentlyDeleted: true, snapshot: getDashboardSnapshot(userId) });
});

materialsRouter.post('/materials/:id/restore', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const materialId = Number(req.params.id);
  const info = db
    .prepare("UPDATE materials SET is_deleted = 0, deleted_at = NULL, updated_at = datetime('now') WHERE id = ? AND user_id = ?")
    .run(materialId, userId);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Material not found.', errorAr: 'الملف غير موجود في سلة المحذوفات.' });
    return;
  }
  const mat = db.prepare('SELECT subject_id, title FROM materials WHERE id = ?').get(materialId) as { subject_id: number | null; title: string };
  logMaterialActivity(userId, materialId, mat?.subject_id || null, 'restored', mat?.title || '');
  createNotification(
    userId,
    'task',
    'Material Restored',
    'تم استرجاع الملف بنجاح',
    `"${mat?.title}" was restored to your library.`,
    `تم استرجاع "${mat?.title}" إلى مكتبتك بنجاح.`,
    'materials'
  );
  res.json({ ok: true, snapshot: getDashboardSnapshot(userId) });
});

// =========================================================================
// 6. AI MATERIAL ASSISTANT & SMART ORGANIZE
// =========================================================================
materialsRouter.post('/materials/ai/assist', requireAuth, rateLimit('ai', 30, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const action = (sanitizeText(req.body?.action, 40) || 'ask_question') as MaterialAiAction;
    const result = await runMaterialAssistantAction({
      userId,
      materialId: req.body?.materialId ? Number(req.body.materialId) : undefined,
      compareMaterialId: req.body?.compareMaterialId ? Number(req.body.compareMaterialId) : undefined,
      unitId: req.body?.unitId ? Number(req.body.unitId) : undefined,
      action,
      question: sanitizeText(req.body?.question, 2000),
      pageNumber: req.body?.pageNumber ? Number(req.body.pageNumber) : undefined,
      selectedText: sanitizeText(req.body?.selectedText, 3000),
      language: req.body?.language === 'en' ? 'en' : getPreferredLang(userId),
    });
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
}));

// Saves AI output to library ONLY after explicit student approval
materialsRouter.post('/materials/ai/save-output', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const materialId = req.body?.materialId ? Number(req.body.materialId) : null;
  const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
  const unitId = req.body?.unitId ? Number(req.body.unitId) : null;
  const outputType = sanitizeText(req.body?.outputType, 40) || 'summary';
  const title = sanitizeText(req.body?.title, 200);
  const content = sanitizeText(req.body?.content, 40000);
  if (!title || !content) {
    res.status(400).json({ error: 'Title and content required.', errorAr: 'العنوان والمحتوى مطلوبان للحفظ.' });
    return;
  }

  let savedMaterialId: number | null = null;
  const saveAsMaterial = Boolean(req.body?.saveAsMaterial);

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO material_ai_outputs (user_id, material_id, subject_id, unit_id, output_type, title, content, metadata_json, saved_to_library)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(userId, materialId, subjectId, unitId, outputType, title, content, JSON.stringify(req.body?.metadata || {}));

    if (saveAsMaterial) {
      const mRes = db
        .prepare(`
          INSERT INTO materials (
            user_id, subject_id, unit_id, title, description, type, content_category, mime_type,
            file_size, summary, raw_text, ai_processed, status, current_version
          ) VALUES (?, ?, ?, ?, 'تم إنشاؤه وحفظه بموافقتك عبر مساعد الملفات الذكي', 'note', 'note', 'text/plain', ?, ?, ?, 1, 'ready', 1)
        `)
        .run(
          userId,
          subjectId,
          unitId,
          title,
          Buffer.byteLength(content, 'utf8'),
          content.slice(0, 240),
          content
        );
      savedMaterialId = Number(mRes.lastInsertRowid);
      db.prepare('INSERT INTO material_chunks (material_id, user_id, chunk_index, page_number, content) VALUES (?, ?, 0, 1, ?)').run(
        savedMaterialId,
        userId,
        content
      );
    } else if (materialId) {
      db.prepare('INSERT INTO notes (user_id, subject_id, material_id, unit_id, title, content) VALUES (?, ?, ?, ?, ?, ?)').run(
        userId,
        subjectId,
        materialId,
        unitId,
        title,
        content
      );
    }
  });
  tx();

  res.status(201).json({ ok: true, savedMaterialId });
});

materialsRouter.post('/materials/:id/ai/apply-organize', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const materialId = Number(req.params.id);
  const mat = db.prepare('SELECT * FROM materials WHERE id = ? AND user_id = ?').get(materialId, userId) as
    | Record<string, unknown>
    | undefined;
  if (!mat) {
    res.status(404).json({ error: 'Material not found.', errorAr: 'الملف غير موجود.' });
    return;
  }

  let unitId = req.body?.existingUnitId ? Number(req.body.existingUnitId) : null;
  let folderId = req.body?.existingFolderId ? Number(req.body.existingFolderId) : null;
  const suggestedUnitTitle = sanitizeText(req.body?.suggestedUnitTitle, 140);
  const suggestedFolderName = sanitizeText(req.body?.suggestedFolderName, 100);
  const suggestedCategory = sanitizeText(req.body?.suggestedCategory, 30);
  const suggestedTags = Array.isArray(req.body?.suggestedTags) ? req.body.suggestedTags.map(String) : [];

  const tx = db.transaction(() => {
    if (!unitId && suggestedUnitTitle && mat.subject_id) {
      const existingU = db
        .prepare('SELECT id FROM material_units WHERE user_id = ? AND subject_id = ? AND LOWER(title) = LOWER(?) LIMIT 1')
        .get(userId, mat.subject_id, suggestedUnitTitle) as { id: number } | undefined;
      if (existingU) unitId = existingU.id;
      else {
        const uRes = db
          .prepare("INSERT INTO material_units (user_id, subject_id, node_type, title) VALUES (?, ?, 'unit', ?)")
          .run(userId, mat.subject_id, suggestedUnitTitle);
        unitId = Number(uRes.lastInsertRowid);
      }
    }

    if (!folderId && suggestedFolderName) {
      const existingF = db
        .prepare('SELECT id FROM material_folders WHERE user_id = ? AND COALESCE(subject_id, 0) = COALESCE(?, 0) AND LOWER(name) = LOWER(?) AND is_deleted = 0 LIMIT 1')
        .get(userId, mat.subject_id || null, suggestedFolderName) as { id: number } | undefined;
      if (existingF) folderId = existingF.id;
      else {
        const fRes = db
          .prepare('INSERT INTO material_folders (user_id, subject_id, name) VALUES (?, ?, ?)')
          .run(userId, mat.subject_id || null, suggestedFolderName);
        folderId = Number(fRes.lastInsertRowid);
      }
    }

    db.prepare(`
      UPDATE materials
      SET unit_id = COALESCE(?, unit_id),
          folder_id = COALESCE(?, folder_id),
          content_category = COALESCE(NULLIF(?, ''), content_category),
          updated_at = datetime('now')
      WHERE id = ? AND user_id = ?
    `).run(unitId, folderId, suggestedCategory, materialId, userId);

    if (suggestedTags.length > 0) {
      attachTagNamesToMaterial(userId, materialId, suggestedTags);
    }
    logMaterialActivity(userId, materialId, mat.subject_id ? Number(mat.subject_id) : null, 'moved', 'تنظيم ذكي بموافقة الطالب');
  });
  tx();

  res.json({ ok: true, material: db.prepare('SELECT * FROM materials WHERE id = ?').get(materialId) });
});

// =========================================================================
// 7. SMART QUEST SUGGESTION & CREATION FROM MATERIALS (NO DUPLICATION)
// =========================================================================
materialsRouter.post('/quests/suggest-from-materials', requireAuth, rateLimit('ai', 15, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const materialIds: number[] = Array.isArray(req.body?.materialIds) ? req.body.materialIds.map(Number) : [];
    const unitId = req.body?.unitId ? Number(req.body.unitId) : null;
    const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;

    let mats: Array<{ id: number; title: string; summary: string; subject_id: number | null }> = [];
    if (materialIds.length > 0) {
      const ph = materialIds.map(() => '?').join(',');
      mats = db
        .prepare(`SELECT id, title, summary, subject_id FROM materials WHERE user_id = ? AND is_deleted = 0 AND id IN (${ph})`)
        .all(userId, ...materialIds) as typeof mats;
    } else if (unitId) {
      mats = db
        .prepare('SELECT id, title, summary, subject_id FROM materials WHERE user_id = ? AND is_deleted = 0 AND unit_id = ?')
        .all(userId, unitId) as typeof mats;
    } else if (subjectId) {
      mats = db
        .prepare('SELECT id, title, summary, subject_id FROM materials WHERE user_id = ? AND is_deleted = 0 AND subject_id = ? LIMIT 5')
        .all(userId, subjectId) as typeof mats;
    }

    if (mats.length === 0) {
      res.status(400).json({ error: 'Select materials first.', errorAr: 'اختار ملف أو وحدة الأول عشان نقترحلك رحلة مذاكرة.' });
      return;
    }

    if (!isAiConfigured()) {
      throw new AINotConfiguredError();
    }

    const response = await generateAiContent({
      contents: `اقترح رحلة Smart Quest تعليمية من 5 مراحل باللغة العربية المصرية للطالب بناءً على المواد التالية:\n${mats
        .map((m) => `- ${m.title}: ${m.summary}`)
        .join('\n')}`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          description: { type: Type.STRING },
          missions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
                type: { type: Type.STRING },
              },
              required: ['title', 'description'],
            },
          },
        },
        required: ['title', 'description', 'missions'],
      },
    });
    const parsed = JSON.parse((response.text || '{}').trim()) as {
      title?: string;
      description?: string;
      missions?: Array<{ title: string; description: string; type?: string }>;
    };
    const missions = (parsed.missions || [])
      .slice(0, 5)
      .filter((m) => m && m.title && m.description)
      .map((m, idx) => ({
        order: idx + 1,
        type: m.type || ['concepts', 'practice', 'quiz', 'review', 'challenge'][idx] || 'concepts',
        title: sanitizeText(m.title, 160),
        description: sanitizeText(m.description, 300),
        xp: [50, 60, 70, 60, 100][idx] || 60,
      }));

    if (missions.length === 0) {
      throw new Error('AI did not return quest missions.');
    }

    const baseTitle = mats.length === 1 ? mats[0].title : `${mats[0].title} (+${mats.length - 1})`;
    res.json({
      title: sanitizeText(parsed.title, 160) || `رحلة إتقان: ${baseTitle}`,
      description: sanitizeText(parsed.description, 400) || 'رحلة مذاكرة مقترحة من موادك الدراسية.',
      subjectId: mats[0].subject_id || subjectId,
      materialIds: mats.map((m) => m.id),
      unitId,
      missions,
    });
  } catch (err) {
    handleError(res, err);
  }
}));

materialsRouter.post('/quests/from-materials', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const title = sanitizeText(req.body?.title, 160);
  const description = sanitizeText(req.body?.description, 400);
  const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
  const materialIds: number[] = Array.isArray(req.body?.materialIds) ? req.body.materialIds.map(Number) : [];
  const primaryMaterialId = materialIds[0] || (req.body?.materialId ? Number(req.body.materialId) : null);
  const unitId = req.body?.unitId ? Number(req.body.unitId) : null;
  const missions = Array.isArray(req.body?.missions) ? req.body.missions : [];

  if (!title) {
    res.status(400).json({ error: 'Quest title required.', errorAr: 'عنوان الرحلة مطلوب.' });
    return;
  }

  let questId = 0;
  const today = todayIso();
  const tx = db.transaction(() => {
    const qRes = db
      .prepare(`
        INSERT INTO smart_quests (user_id, subject_id, material_id, unit_id, source_material_ids_json, is_suggested, title, description, xp_reward, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 340, 'active')
      `)
      .run(userId, subjectId, primaryMaterialId, unitId, JSON.stringify(materialIds), req.body?.isSuggested ? 1 : 0, title, description);
    questId = Number(qRes.lastInsertRowid);

    const steps =
      missions.length > 0
        ? missions
        : [
            { order: 1, type: 'concepts', title: 'مراجعة المفاهيم الأساسية', description: 'ذاكر النقاط الرئيسية من الملف', xp: 50 },
            { order: 2, type: 'practice', title: 'تطبيق وتدريب', description: 'حل مسائل أو اكتب ملخص', xp: 60 },
            { order: 3, type: 'quiz', title: 'اختبار سريع', description: 'اختبر فهمك للمادة', xp: 70 },
            { order: 4, type: 'review', title: 'مراجعة الأخطاء', description: 'تثبيت الأجزاء الصعبة', xp: 60 },
            { order: 5, type: 'challenge', title: 'التحدي النهائي', description: 'إتمام إتقان الدرس', xp: 100 },
          ];

    const mIns = db.prepare(`
      INSERT INTO quest_missions (quest_id, user_id, step_order, mission_type, title, description, xp_reward, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    let firstMissionId = 0;
    steps.forEach((st: Record<string, unknown>, idx: number) => {
      const mId = Number(
        mIns.run(
          questId,
          userId,
          idx + 1,
          String(st.type || 'concepts'),
          sanitizeText(st.title, 150) || `مرحلة ${idx + 1}`,
          sanitizeText(st.description, 300),
          Number(st.xp) || 50,
          idx === 0 ? 'active' : 'locked'
        ).lastInsertRowid
      );
      if (idx === 0) firstMissionId = mId;
    });

    if (firstMissionId && primaryMaterialId) {
      createStudyTaskSafe(userId, {
        title: `${title} — المرحلة 1`,
        subjectId,
        materialId: primaryMaterialId,
        unitId,
        questMissionId: firstMissionId,
        scheduledDate: today,
        durationMinutes: 25,
        taskType: 'study',
        priority: 'high',
        source: 'quest',
      });
    }
    if (primaryMaterialId) {
      logMaterialActivity(userId, primaryMaterialId, subjectId, 'quest_linked', title);
    }
  });
  tx();

  res.status(201).json({ ok: true, questId, snapshot: getDashboardSnapshot(userId) });
});

materialsRouter.post('/materials/starter-pack', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const profile = db
    .prepare(
      `SELECT sp.thanawiya_stream, sp.specialty, es.code as system_code
       FROM student_profiles sp
       LEFT JOIN educational_systems es ON es.id = sp.educational_system_id
       WHERE sp.user_id = ?`
    )
    .get(userId) as { thanawiya_stream?: string; specialty?: string; system_code?: string } | undefined;

  const systemCode = String(profile?.system_code || 'thanawiya');
  const specialty = String(req.body?.specialty || profile?.specialty || 'programming_ai');
  const stream = String(req.body?.stream || profile?.thanawiya_stream || 'general');

  const SUBJECT_SHEETS: Record<string, Array<{ title: string; summary: string; rawText: string }>> = {
    science_bio: [
      {
        title: 'ملخص قوانين الفيزياء الكهربائية والحث — ثانوية عامة',
        summary: 'قانون أوم، توصيل المقاومات، قانونا كيرشوف، وقانون فاراداي والحث المتبادل والذاتي.',
        rawText:
          '1) شدة التيار I = Q / t ، فرق الجهد V = I · R ، المقاومة النوعية R = ρe · (L / A).\n2) التوصيل على التوالي: R_eq = R1 + R2 + ... | التوالي يثبت التيار.\n3) التوصيل على التوازي: 1/R_eq = 1/R1 + 1/R2 | التوازي يثبت الجهد.\n4) قانون كيرشوف الأول: ΣI_in = ΣI_out (حفظ الشحنة).\n5) قانون كيرشوف الثاني: ΣV_B = ΣI·R (حفظ الطاقة).\n6) قانون فاراداي: emf = -N · (ΔΦ / Δt) ، قاعدة لنز تعاكس التغير في الفيض.',
      },
      {
        title: 'مراجعة الكيمياء العضوية والعناصر الانتقالية — أهم المعادلات',
        summary: 'تفاعلات الحديد وأكاسيده + تسمية الألكانات والألكينات والألكاينات وتفاعلات الأسترة.',
        rawText:
          '1) العناصر الانتقالية (3d): تتميز بتعدد حالات التأكسد والألوان والخواص البارامغناطيسية.\n2) تحضير الإيثين مخبرياً: نزع ماء من الإيثانول بحمض كبريتيك مركز عند 180°C.\n3) قاعدة ماركونيكوف: عند إضافة متفاعل غير متماثل إلى ألكين غير متماثل يضاف الجزء الموجب لذرة الكربون الغنية بالهيدروجين.',
      },
    ],
    science_math: [
      {
        title: 'ملخص التفاضل والتكامل والديناميكا — قوانين المراجعة النهائية',
        summary: 'الاشتقاق، المعدلات الزمنية المرتبطة، القيم العظمى والصغرى، وقوانين نيوتن الثلاثة.',
        rawText:
          '1) مشتقة حاصل ضرب دالتين = الأولى × مشتقة الثانية + الثانية × مشتقة الأولى.\n2) عند النقاط الحرجة: د′(س) = 0 أو غير معرفة.\n3) نيوتن الثاني: ق = د/دن (ك · ع) = ك · جـ عند ثبوت الكتلة.\n4) الدفع = التغير في كمية الحركة: ق × ن = ك (ع2 - ع1).',
      },
      {
        title: 'ملخص قوانين الفيزياء الحديثة والتيار المتردد',
        summary: 'دوائر RLC، المفاعلة الحثية والسعوية، وتأثير كومتون والظاهرة الكهروضوئية.',
        rawText:
          '1) المفاعلة الحثية XL = 2πfL | المفاعلة السعوية XC = 1 / (2πfC).\n2) في حالة الرنين: XL = XC وتكون المعاوقة أقل ما يمكن Z = R.\n3) معادلة أينشتاين الكهروضوئية: KE_max = hν - Ew.',
      },
    ],
    literary: [
      {
        title: 'مراجعة التاريخ والجغرافيا السياسية — مفاتيح أسئلة الفهم',
        summary: 'تطور نظام الحكم في مصر، أنواع الحدود السياسية، ومقومات الدولة القوية.',
        rawText:
          '1) معاهدة 1936 وأحداث 4 فبراير 1942 وثورة 23 يوليو 1952.\n2) المقومات الطبيعية للدولة: الموقع، المساحة، الشكل (مندمج/شريطي/مجزا)، التضاريس، والمناخ.\n3) الحدود السياسية الطبيعية مقابل الهندسية والحضارية.',
      },
      {
        title: 'ثوابت النحو والبلاغة — دليل المراجعة النهائية',
        summary: 'الأسماء الخمسة، الممنوع من الصرف، أساليب التعجب والاختصاص، والمحسنات البديعية.',
        rawText:
          '1) الممنوع من الصرف يجر بالفتحة إذا خلا من أل والإضافة.\n2) أسلوب التعجب: ما أفعلَ + المتعجب منه (مفعول به منصوب) / أفعلْ بـ + المتعجب منه (فاعل مجرور لفظاً مرفوع محلاً).\n3) المحسنات المعنوية: الطباق، المقابلة، التورية، الالتفات.',
      },
    ],
    general: [
      {
        title: 'بنك القوانين وثوابت النحو والفيزياء — الثانوية العامة',
        summary: 'ملخص مركز لأهم القواعد والثوابت المتكررة في امتحانات الوزارة الاسترشادية.',
        rawText:
          '1) في الفيزياء: تأكد من تحويل الوحدات للنظام الدولي (m, kg, s, A) قبل التعويض.\n2) في النحو: فرق بين ما التعجبية وما النافية وما الموصولة حسب سياق الجملة.\n3) في الإنجليزي: راجع أزمنة التام والمبني للمجهول وروابط السبب والنتيجة.',
      },
    ],
  };

  const APPLIED_TECH_SHEETS: Record<string, Array<{ title: string; summary: string; rawText: string }>> = {
    programming_ai: [
      {
        title: 'مرجع أساسيات Python وهياكل البيانات — تكنولوجيا تطبيقية',
        summary: 'قواعد الدوال والقوائم والقواميس ومعالجة الأخطاء وربط قواعد البيانات SQL عملياً.',
        rawText:
          '1) الدوال والمعالجة الآمنة: استخدم try/except لمنع توقف البرنامج عند إدخال بيانات خاطئة.\n2) هياكل البيانات: List للترتيب القابل للتعديل، Dict للبحث السريع بالمفتاح، Set لمنع التكرار.\n3) SQL الأساسية: SELECT ... FROM ... WHERE ... JOIN ON ... ولا تدمج مدخلات المستخدم مباشرة في نص الاستعلام.',
      },
      {
        title: 'دليل تقييم نماذج الذكاء الاصطناعي وأساسيات Git للمشاريع',
        summary: 'تقسيم Train/Test، قراءة Precision و Recall، وأوامر Git اليومية في فريق العمل.',
        rawText:
          '1) التقييم الصحيح: قسّم البيانات Train/Test قبل المعالجة لمنع Data Leakage.\n2) مقاييس الأداء: Accuracy لا تكفي عند عدم توازن الفئات؛ افحص Confusion Matrix و F1-Score.\n3) Git عملياً: git status للمراجعة، git checkout -b لفرع الميزة، git commit برسالة واضحة.',
      },
    ],
    plc_electrical: [
      {
        title: 'مرجع برمجة PLC وأساسيات Ladder Logic ودوائر القوى',
        summary: 'بوابات التشغيل والتشبيك الذاتي (Latching)، المؤقتات TON/TOF، وفحص الحماية.',
        rawText:
          '1) دائرة التشغيل والإيقاف (Start/Stop Latch): زر Start (NO) بالتوازي مع تلامس الخرج، وزر Stop (NC) + الأوفرلود على التوالي.\n2) المؤقتات: TON يؤخر التشغيل، TOF يؤخر الفصل، والعدادات CTU تعد نبضات الحساس.\n3) السلامة المهنية (LOTO): افصل القاطع الرئيسي، علّق بطاقة التحذير، وتحقق من انعدام الجهد بالملتيميتر قبل لمس اللوحة.',
      },
      {
        title: 'قواعد فحص الأعطال بالملتيميتر — لوحات التحكم الصناعية',
        summary: 'خطوات قياس الاستمرارية، الجهد المتردد والمستمر، وكشف تلف الريلاي والكونتاكتور.',
        rawText:
          '1) قياس الجهد دائماً على التوازي مع اختيار مدى أعلى من القيمة المتوقعة.\n2) قياس الاستمرارية (Continuity) يتم فقط والدائرة مفصولة تماماً عن الكهرباء.\n3) تأكد من إحكام مسامير التوصيل في البارات لمنع السخونة وفقدان الطور.',
      },
    ],
    mechatronics: [
      {
        title: 'مرجع ربط الحساسات والمحركات على Arduino و ESP32',
        summary: 'إشارات PWM للسيرفو، قراءة الحساسات بالموجات فوق الصوتية، وحماية المداخل.',
        rawText:
          '1) PWM للتحكم في السرعة وزاوية السيرفو: حافظ على أرضي مشترك (Common GND) بين المتحكم ومصدر التغذية الخارجي.\n2) الحساسات الصناعية 24V تحتاج مجزئ جهد أو Optocoupler قبل دخولها على منافذ 5V/3.3V.\n3) في النيوماتيك: افحص ضغط الكمبريسور ثم إشارة الصمام 5/2 قبل تغيير الأسطوانة.',
      },
    ],
    networks_telecom: [
      {
        title: 'دليل تأريج كابلات الشبكة وإعداد VLAN و Subnetting عملياً',
        summary: 'ترتيب ألوان T568B، تقسيم الشبكات الفرعية /24 /26، وأدوات تتبع الأعطال.',
        rawText:
          '1) ترتيب T568B القياسي: أبيض برتقالي، برتقالي، أبيض أخضر، أزرق، أبيض أزرق، أخضر، أبيض بني، بني.\n2) عزل الشبكات بـ VLANs يقلل البث العشوائي ويرفع الأمان بين الأقسام.\n3) تسلسل الفحص: الطبقة الفيزيائية (الرابط واللمبة) -> IP/Gateway -> ping -> traceroute -> DNS.',
      },
    ],
    renewable_energy: [
      {
        title: 'مرجع أنظمة الطاقة الشمسية PV وضبط منظم الشحن MPPT',
        summary: 'حساب التوالي والتوازي للألواح، جهد الدائرة المفتوحة Voc، وحماية التيار المستمر DC.',
        rawText:
          '1) توصيل التوالي يجمع الجهود ويثبت التيار؛ التوازي يجمع التيارات ويثبت الجهد.\n2) لا تتجاوز أبداً أقصى جهد دخل مسموح للإنفرتر أو منظم MPPT عند أقل درجة حرارة متوقعة (Voc).\n3) ركّب فيوزات وقواطع DC وموانع الصواعق SPD مع تأريض هياكل الألواح.',
      },
    ],
  };

  const INTERNATIONAL_SHEETS: Array<{ title: string; summary: string; rawText: string }> = [
    {
      title: 'Core Exam Technique & Scientific Method Reference',
      summary: 'High-yield structured formulas, command terms (Describe, Explain, Evaluate), and exam check framework.',
      rawText:
        '1) Command Words: State = brief fact | Describe = what happens (pattern/trend) | Explain = why/mechanism | Evaluate = pros, cons & justified conclusion.\n2) Quantitative Answers: Always write Formula -> Substitution with SI units -> Final value rounded to correct significant figures.\n3) Experimental Design: Identify Independent Variable, Dependent Variable, Control Variables, and Safety precaution.',
    },
    {
      title: 'ملخص مهارات التحليل وحل المسائل العلمية والبحثية',
      summary: 'خطوات منهجية لفهم السؤال المقالي، التحقق من الوحدات القياسية، وتنظيم المراجعة النشطة.',
      rawText:
        '1) اقرأ الكلمة المفتاحية في السؤال (صف / اشرح / قارن / قيّم) قبل بدء الإجابة.\n2) اكتب القانون أو المبدأ أولاً ثم عوّض بالوحدات القياسية.\n3) راجع أخطاءك السابقة عبر بطاقات الاسترجاع النشط قبل الامتحان بـ 48 ساعة.',
    },
  ];

  const atsTechSheets = [
    ...(APPLIED_TECH_SHEETS[specialty] || APPLIED_TECH_SHEETS.programming_ai),
    ...(ATS_GROUP_SHEETS[specialty] || ATS_GROUP_SHEETS.programming_ai),
  ];
  const sheets =
    systemCode === 'applied_tech'
      ? [...atsTechSheets, ...ATS_CORE_SHEETS]
      : systemCode === 'thanawiya'
        ? SUBJECT_SHEETS[stream] || SUBJECT_SHEETS.general
        : INTERNATIONAL_SHEETS;

  const userSubj = db.prepare('SELECT id FROM subjects WHERE user_id = ? AND COALESCE(is_archived, 0) = 0 ORDER BY id ASC LIMIT 1').get(userId) as
    | { id: number }
    | undefined;
  const subjId = userSubj?.id || null;

  // Put each Thanawiya sheet under its own subject (not always the first subject).
  const SHEET_SUBJECT_HINTS: Array<[string, string]> = [
    ['الفيزياء', 'Physics'],
    ['الكيمياء', 'Chemistry'],
    ['التفاضل', 'Mathematics'],
    ['التاريخ', 'History'],
    ['النحو', 'Arabic'],
  ];
  const userSubjects = db
    .prepare('SELECT id, name FROM subjects WHERE user_id = ? AND COALESCE(is_archived, 0) = 0')
    .all(userId) as Array<{ id: number; name: string }>;
  const atsSpecSubjectId = (() => {
    if (systemCode !== 'applied_tech') return null;
    const row = db
      .prepare(
        `SELECT s.id FROM student_profiles sp
         JOIN ats_specializations a ON a.id = sp.ats_specialization_id
         JOIN subjects s ON s.user_id = sp.user_id AND s.name = a.name_ar
         WHERE sp.user_id = ? LIMIT 1`
      )
      .get(userId) as { id: number } | undefined;
    return row?.id ?? null;
  })();
  const subjectIdForSheet = (title: string): number | null => {
    if (systemCode === 'applied_tech') {
      const core = ATS_CORE_SHEETS.find((x) => x.title === title);
      if (core?.subject) {
        const f0 = userSubjects.find((x) => x.name.toLowerCase() === core.subject!.toLowerCase());
        if (f0) return f0.id;
      }
      const hitAts = SHEET_SUBJECT_HINTS.find(([kw]) => title.includes(kw));
      if (hitAts) {
        const f = userSubjects.find((x) => x.name.toLowerCase() === hitAts[1].toLowerCase());
        if (f) return f.id;
      }
      return atsSpecSubjectId || subjId;
    }
    if (systemCode !== 'thanawiya') return subjId;
    const hit = SHEET_SUBJECT_HINTS.find(([kw]) => title.includes(kw));
    if (!hit) return subjId;
    const found = userSubjects.find((x) => x.name.toLowerCase() === hit[1].toLowerCase());
    return found ? found.id : subjId;
  };

  const existsStmt = db.prepare('SELECT id FROM materials WHERE user_id = ? AND title = ? AND COALESCE(is_deleted, 0) = 0');
  const insMat = db.prepare(`
    INSERT INTO materials (user_id, subject_id, title, type, content_category, summary, raw_text, ai_processed, status)
    VALUES (?, ?, ?, 'note', 'note', ?, ?, 1, 'ready')
  `);
  const insChunk = db.prepare('INSERT INTO material_chunks (material_id, user_id, chunk_index, page_number, content) VALUES (?, ?, 0, 1, ?)');

  let added = 0;
  const tx = db.transaction(() => {
    for (const s of sheets) {
      if (!existsStmt.get(userId, s.title)) {
        const info = insMat.run(userId, subjectIdForSheet(s.title), s.title, s.summary, s.rawText);
        insChunk.run(Number(info.lastInsertRowid), userId, s.rawText);
        added += 1;
      }
    }
  });
  tx();

  res.status(201).json({
    ok: true,
    added,
    createdCount: added,
    overview: getMaterialsOverview(userId),
    snapshot: getDashboardSnapshot(userId),
  });
});

