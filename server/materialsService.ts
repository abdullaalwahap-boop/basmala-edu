import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { db, saveFileBlob } from './db.ts';
import { createNotification } from './engine.ts';
import { processMaterialContent } from './materialsAi.ts';
import { sanitizeText, USER_STORAGE_QUOTA_BYTES, validateUrl } from './validation.ts';

export function computeFileSha256(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

export function computeTextSha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

export function getUserStorageOverview(userId: number) {
  // Real bytes across active + trash files + archived versions owned by this student
  const activeRow = db
    .prepare('SELECT COALESCE(SUM(file_size), 0) as bytes, COUNT(*) as count FROM materials WHERE user_id = ? AND is_deleted = 0')
    .get(userId) as { bytes: number; count: number };
  const trashRow = db
    .prepare('SELECT COALESCE(SUM(file_size), 0) as bytes, COUNT(*) as count FROM materials WHERE user_id = ? AND is_deleted = 1')
    .get(userId) as { bytes: number; count: number };
  const olderVersionsRow = db
    .prepare(`
      SELECT COALESCE(SUM(mv.file_size), 0) as bytes
      FROM material_versions mv
      JOIN materials m ON m.id = mv.material_id
      WHERE mv.user_id = ? AND mv.version_number < m.current_version
    `)
    .get(userId) as { bytes: number };

  const activeBytes = Number(activeRow.bytes || 0);
  const trashBytes = Number(trashRow.bytes || 0);
  const versionBytes = Number(olderVersionsRow.bytes || 0);
  const usedBytes = activeBytes + trashBytes + versionBytes;
  const quotaBytes = USER_STORAGE_QUOTA_BYTES;
  const remainingBytes = Math.max(0, quotaBytes - usedBytes);
  const usedPercent = Math.min(100, Math.round((usedBytes / quotaBytes) * 100));

  const bySubject = db
    .prepare(`
      SELECT s.id as subject_id, s.name, s.name_ar, s.color,
             COALESCE(SUM(m.file_size), 0) as bytes, COUNT(m.id) as files_count
      FROM subjects s
      LEFT JOIN materials m ON m.subject_id = s.id AND m.user_id = s.user_id AND m.is_deleted = 0
      WHERE s.user_id = ?
      GROUP BY s.id
      ORDER BY bytes DESC
    `)
    .all(userId);

  const byCategory = db
    .prepare(`
      SELECT COALESCE(content_category, type) as category, COALESCE(SUM(file_size), 0) as bytes, COUNT(*) as files_count
      FROM materials
      WHERE user_id = ? AND is_deleted = 0
      GROUP BY category
      ORDER BY bytes DESC
    `)
    .all(userId);

  return {
    usedBytes,
    activeBytes,
    trashBytes,
    versionBytes,
    quotaBytes,
    remainingBytes,
    usedPercent,
    nearLimit: usedPercent >= 80,
    atLimit: usedBytes >= quotaBytes,
    activeFilesCount: Number(activeRow.count || 0),
    trashFilesCount: Number(trashRow.count || 0),
    bySubject,
    byCategory,
  };
}

export function logMaterialActivity(
  userId: number,
  materialId: number | null,
  subjectId: number | null,
  actionType: string,
  details = ''
): void {
  db.prepare(
    'INSERT INTO material_activity (user_id, material_id, subject_id, action_type, details) VALUES (?, ?, ?, ?, ?)'
  ).run(userId, materialId, subjectId, actionType, details);
}

export function enrichMaterialsList(
  userId: number,
  rows: Array<Record<string, unknown>>
): Array<Record<string, unknown> & { is_favorite: boolean; tags: Array<{ id: number; name: string; color: string }> }> {
  if (rows.length === 0) return [];
  const favRows = db
    .prepare('SELECT material_id FROM material_favorites WHERE user_id = ?')
    .all(userId) as Array<{ material_id: number }>;
  const favSet = new Set(favRows.map((f) => f.material_id));

  const tagRows = db
    .prepare(`
      SELECT mt.material_id, t.id, t.name, t.color
      FROM material_tags mt
      JOIN tags t ON t.id = mt.tag_id
      WHERE mt.user_id = ?
    `)
    .all(userId) as Array<{ material_id: number; id: number; name: string; color: string }>;

  const tagMap = new Map<number, Array<{ id: number; name: string; color: string }>>();
  for (const tr of tagRows) {
    if (!tagMap.has(tr.material_id)) tagMap.set(tr.material_id, []);
    tagMap.get(tr.material_id)!.push({ id: tr.id, name: tr.name, color: tr.color });
  }

  return rows.map((m) => ({
    ...m,
    is_favorite: favSet.has(Number(m.id)),
    tags: tagMap.get(Number(m.id)) || [],
  }));
}

export function getMaterialsOverview(userId: number) {
  const subjects = db
    .prepare(`
      SELECT s.*,
             (SELECT COUNT(*) FROM materials m WHERE m.subject_id = s.id AND m.user_id = s.user_id AND m.is_deleted = 0) as files_count,
             (SELECT COUNT(*) FROM material_units u WHERE u.subject_id = s.id AND u.user_id = s.user_id AND u.node_type = 'unit') as units_count,
             (SELECT COUNT(*) FROM material_folders f WHERE f.subject_id = s.id AND f.user_id = s.user_id AND f.is_deleted = 0) as folders_count
      FROM subjects s
      WHERE s.user_id = ?
      ORDER BY s.is_archived ASC, s.id ASC
    `)
    .all(userId);

  const activeMaterialsRaw = db
    .prepare(`
      SELECT m.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             u.title as unit_title, f.name as folder_name
      FROM materials m
      LEFT JOIN subjects s ON s.id = m.subject_id
      LEFT JOIN material_units u ON u.id = m.unit_id
      LEFT JOIN material_folders f ON f.id = m.folder_id
      WHERE m.user_id = ? AND m.is_deleted = 0
      ORDER BY m.id DESC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const materials = enrichMaterialsList(userId, activeMaterialsRaw);

  const recentlyOpened = [...materials]
    .filter((m) => Boolean(m.last_accessed_at))
    .sort((a, b) => String(b.last_accessed_at || '').localeCompare(String(a.last_accessed_at || '')))
    .slice(0, 10);

  const recentlyAdded = materials.slice(0, 10);
  const completedReading = materials.filter((m) => Number(m.completed_reading) === 1).slice(0, 10);
  const favorites = materials.filter((m) => m.is_favorite);

  const trash = db
    .prepare(`
      SELECT m.*, s.name as subject_name, s.name_ar as subject_name_ar,
             (SELECT COUNT(*) FROM quizzes q WHERE q.material_id = m.id) as linked_quizzes_count,
             (SELECT COUNT(*) FROM tasks t WHERE t.material_id = m.id) as linked_tasks_count
      FROM materials m
      LEFT JOIN subjects s ON s.id = m.subject_id
      WHERE m.user_id = ? AND m.is_deleted = 1
      ORDER BY m.deleted_at DESC, m.id DESC
    `)
    .all(userId);

  const units = db
    .prepare('SELECT * FROM material_units WHERE user_id = ? ORDER BY order_index ASC, id ASC')
    .all(userId);

  const folders = db
    .prepare('SELECT * FROM material_folders WHERE user_id = ? AND is_deleted = 0 ORDER BY id ASC')
    .all(userId);

  const tags = db.prepare('SELECT * FROM tags WHERE user_id = ? ORDER BY is_system DESC, name ASC').all(userId);
  const storage = getUserStorageOverview(userId);

  return {
    subjects,
    materials,
    recentlyOpened,
    recentlyAdded,
    completedReading,
    favorites,
    trash,
    units,
    folders,
    tags,
    storage,
  };
}

export function searchMaterialsLibrary(
  userId: number,
  params: {
    q?: string;
    subjectId?: number;
    category?: string;
    folderId?: number;
    unitId?: number;
    favoritesOnly?: boolean;
    dateFrom?: string;
    tagId?: number;
  }
) {
  const q = sanitizeText(params.q, 200).toLowerCase();
  const baseRows = db
    .prepare(`
      SELECT m.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             u.title as unit_title, f.name as folder_name
      FROM materials m
      LEFT JOIN subjects s ON s.id = m.subject_id
      LEFT JOIN material_units u ON u.id = m.unit_id
      LEFT JOIN material_folders f ON f.id = m.folder_id
      WHERE m.user_id = ? AND m.is_deleted = 0
      ORDER BY m.id DESC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  let items = enrichMaterialsList(userId, baseRows);

  if (params.subjectId) {
    items = items.filter((m) => Number(m.subject_id) === params.subjectId);
  }
  if (params.category && params.category !== 'all') {
    items = items.filter((m) => m.content_category === params.category || m.type === params.category);
  }
  if (params.folderId) {
    items = items.filter((m) => Number(m.folder_id) === params.folderId);
  }
  if (params.unitId) {
    items = items.filter((m) => Number(m.unit_id) === params.unitId);
  }
  if (params.favoritesOnly) {
    items = items.filter((m) => m.is_favorite);
  }
  if (params.dateFrom) {
    items = items.filter((m) => String(m.created_at || '').slice(0, 10) >= params.dateFrom!);
  }
  if (params.tagId) {
    items = items.filter((m) => (m.tags as Array<{ id: number }>).some((t) => t.id === params.tagId));
  }

  if (!q) {
    return items.map((m) => ({ ...m, snippet: String(m.summary || '').slice(0, 160), matchedIn: [] as string[] }));
  }

  const chunkMatches = db
    .prepare('SELECT material_id, page_number, content FROM material_chunks WHERE user_id = ? AND LOWER(content) LIKE ?')
    .all(userId, `%${q}%`) as Array<{ material_id: number; page_number: number; content: string }>;
  const chunkMap = new Map<number, { page_number: number; content: string }>();
  for (const ch of chunkMatches) {
    if (!chunkMap.has(ch.material_id)) chunkMap.set(ch.material_id, ch);
  }

  const results: Array<Record<string, unknown>> = [];
  for (const m of items) {
    const matchedIn: string[] = [];
    if (String(m.title || '').toLowerCase().includes(q)) matchedIn.push('العنوان');
    if (String(m.description || '').toLowerCase().includes(q)) matchedIn.push('الوصف');
    if (String(m.subject_name || '').toLowerCase().includes(q) || String(m.subject_name_ar || '').toLowerCase().includes(q)) {
      matchedIn.push('المادة');
    }
    if (String(m.unit_title || '').toLowerCase().includes(q)) matchedIn.push('الوحدة');
    if (String(m.folder_name || '').toLowerCase().includes(q)) matchedIn.push('المجلد');
    if ((m.tags as Array<{ name: string }>).some((t) => t.name.toLowerCase().includes(q))) matchedIn.push('الوسوم');

    let snippet = String(m.summary || '');
    const ch = chunkMap.get(Number(m.id));
    if (ch || String(m.raw_text || '').toLowerCase().includes(q)) {
      matchedIn.push(ch ? `المحتوى (صفحة ${ch.page_number})` : 'المحتوى');
      const fullText = ch ? ch.content : String(m.raw_text || '');
      const idx = fullText.toLowerCase().indexOf(q);
      if (idx >= 0) {
        const start = Math.max(0, idx - 50);
        const end = Math.min(fullText.length, idx + q.length + 90);
        snippet = `${start > 0 ? '...' : ''}${fullText.slice(start, end)}${end < fullText.length ? '...' : ''}`;
      }
    }

    if (matchedIn.length > 0) {
      results.push({ ...m, matchedIn, snippet });
    }
  }
  return results;
}

export function detectContentCategory(mimeType?: string, ext?: string, requestedCategory?: string): { type: string; category: string } {
  const cleanCat = sanitizeText(requestedCategory, 30);
  if (cleanCat && ['worksheet', 'assignment', 'scanned', 'video_link', 'note', 'link'].includes(cleanCat)) {
    const typeMap: Record<string, string> = {
      worksheet: mimeType?.startsWith('image/') ? 'image' : mimeType === 'application/pdf' ? 'pdf' : 'document',
      assignment: mimeType === 'application/pdf' ? 'pdf' : 'document',
      scanned: 'image',
      video_link: 'link',
      note: 'note',
      link: 'link',
    };
    return { type: typeMap[cleanCat] || 'document', category: cleanCat };
  }
  const e = (ext || '').toLowerCase();
  if (e === '.pdf' || mimeType === 'application/pdf') return { type: 'pdf', category: 'pdf' };
  if (e === '.docx' || mimeType?.includes('wordprocessingml')) {
    return { type: 'document', category: 'word' };
  }
  if (e === '.pptx' || mimeType?.includes('presentationml')) {
    return { type: 'document', category: 'powerpoint' };
  }
  if (mimeType?.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.webp'].includes(e)) {
    return { type: 'image', category: 'image' };
  }
  if (mimeType?.startsWith('audio/') || ['.mp3', '.wav', '.m4a', '.ogg'].includes(e)) {
    return { type: 'audio', category: 'audio' };
  }
  if (mimeType?.startsWith('video/') || ['.mp4', '.webm', '.mov'].includes(e)) {
    return { type: 'video', category: 'video' };
  }
  if (mimeType?.startsWith('text/') || ['.txt', '.md', '.csv', '.json'].includes(e)) {
    return { type: 'text', category: 'text' };
  }
  return { type: 'document', category: 'other' };
}

export async function createOrSaveMaterial(params: {
  userId: number;
  file?: Express.Multer.File;
  title: string;
  description?: string;
  subjectId: number | null;
  unitId?: number | null;
  chapterId?: number | null;
  lessonId?: number | null;
  folderId?: number | null;
  requestedCategory?: string;
  rawText?: string;
  url?: string;
  tagNames?: string[];
  allowDuplicate?: boolean;
  language: 'en' | 'ar';
}): Promise<
  | { duplicateDetected: true; existingMaterial: Record<string, unknown> }
  | { duplicateDetected: false; material: Record<string, unknown>; storageWarning?: string }
> {
  const storage = getUserStorageOverview(params.userId);
  const incomingSize = params.file ? params.file.size : Buffer.byteLength(params.rawText || params.url || '', 'utf8');
  if (storage.usedBytes + incomingSize > storage.quotaBytes) {
    if (params.file?.path && fs.existsSync(params.file.path)) {
      fs.unlinkSync(params.file.path);
    }
    throw Object.assign(
      new Error('Storage quota exceeded. Please delete unused files from Trash or free up space.'),
      { statusCode: 413, errorAr: 'مساحة التخزين ممتلئة. امسح بعض الملفات القديمة أو فضّي سلة المحذوفات الأول.' }
    );
  }

  const ext = params.file ? path.extname(params.file.originalname).toLowerCase() : '';
  const fileHash = params.file
    ? computeFileSha256(params.file.path)
    : params.rawText
      ? computeTextSha256(params.rawText)
      : params.url
        ? computeTextSha256(params.url)
        : null;

  if (fileHash && !params.allowDuplicate) {
    const existing = db
      .prepare('SELECT id, title, subject_id, content_category, created_at FROM materials WHERE user_id = ? AND file_hash = ? AND is_deleted = 0 LIMIT 1')
      .get(params.userId, fileHash) as Record<string, unknown> | undefined;
    if (existing) {
      if (params.file?.path && fs.existsSync(params.file.path)) {
        fs.unlinkSync(params.file.path);
      }
      return { duplicateDetected: true, existingMaterial: existing };
    }
  }

  let validatedUrl = '';
  if (params.url) {
    const uCheck = validateUrl(params.url);
    if (!uCheck.valid || !uCheck.data) {
      if (params.file?.path && fs.existsSync(params.file.path)) fs.unlinkSync(params.file.path);
      throw Object.assign(new Error(uCheck.errorEn || 'Invalid URL'), { errorAr: uCheck.errorAr });
    }
    validatedUrl = uCheck.data;
  }

  const { type, category } = params.file
    ? detectContentCategory(params.file.mimetype, ext, params.requestedCategory)
    : params.url
      ? detectContentCategory(undefined, undefined, params.requestedCategory === 'video_link' ? 'video_link' : 'link')
      : { type: 'note', category: params.requestedCategory || 'note' };

  let extracted;
  if (params.file) {
    // Vercel's filesystem is ephemeral: keep the bytes in the database too.
    saveFileBlob(params.file.path, params.file.mimetype);
    if (params.file.mimetype.startsWith('text/') || ['.txt', '.md', '.csv'].includes(ext)) {
      const txt = fs.readFileSync(params.file.path, 'utf8');
      extracted = await processMaterialContent({ rawText: txt, title: params.title, language: params.language });
    } else {
      const buf = fs.readFileSync(params.file.path);
      extracted = await processMaterialContent({
        buffer: buf,
        mimeType: params.file.mimetype,
        ext,
        title: params.title,
        language: params.language,
      });
    }
  } else {
    extracted = await processMaterialContent({
      rawText: params.rawText,
      url: validatedUrl,
      title: params.title,
      language: params.language,
    });
  }

  let matId = 0;
  const tx = db.transaction(() => {
    const mRes = db
      .prepare(`
        INSERT INTO materials (
          user_id, subject_id, unit_id, chapter_id, lesson_id, folder_id,
          title, description, type, content_category, mime_type, file_path, file_size, original_name, url,
          summary, raw_text, ai_processed, status, processing_error, file_hash, current_version, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))
      `)
      .run(
        params.userId,
        params.subjectId,
        params.unitId || null,
        params.chapterId || null,
        params.lessonId || null,
        params.folderId || null,
        params.title,
        params.description || '',
        type,
        category,
        params.file?.mimetype || (validatedUrl ? 'text/uri-list' : 'text/plain'),
        params.file?.path || null,
        incomingSize,
        params.file?.originalname || null,
        validatedUrl || null,
        extracted.summary,
        extracted.extractedText,
        extracted.aiProcessed ? 1 : 0,
        extracted.status,
        extracted.errorMessage || '',
        fileHash
      );
    matId = Number(mRes.lastInsertRowid);

    const chunkIns = db.prepare(
      'INSERT INTO material_chunks (material_id, user_id, chunk_index, page_number, content) VALUES (?, ?, ?, ?, ?)'
    );
    extracted.chunks.forEach((ch, idx) => chunkIns.run(matId, params.userId, idx, ch.pageNumber, ch.content));

    db.prepare(`
      INSERT INTO material_versions (material_id, user_id, version_number, file_path, file_size, mime_type, original_name, file_hash, url, raw_text, summary, status, notes)
      VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      matId,
      params.userId,
      params.file?.path || null,
      incomingSize,
      params.file?.mimetype || (validatedUrl ? 'text/uri-list' : 'text/plain'),
      params.file?.originalname || null,
      fileHash,
      validatedUrl || null,
      extracted.extractedText,
      extracted.summary,
      extracted.status,
      'النسخة الأولى'
    );

    if (params.tagNames && params.tagNames.length > 0) {
      attachTagNamesToMaterial(params.userId, matId, params.tagNames);
    }

    logMaterialActivity(params.userId, matId, params.subjectId, 'uploaded', params.title);
  });
  tx();

  const updatedStorage = getUserStorageOverview(params.userId);
  let storageWarning: string | undefined;
  if (updatedStorage.nearLimit) {
    storageWarning = 'قربت توصل للحد الأقصى لمساحة التخزين (أكثر من 80%). تقدر تمسح الملفات القديمة من سلة المحذوفات.';
    createNotification(
      params.userId,
      'ai',
      'Storage Space Running Low',
      'اقتربت مساحة التخزين من الامتلاء',
      `You have used ${updatedStorage.usedPercent}% of your My Materials storage.`,
      storageWarning,
      'materials'
    );
  }

  if (extracted.status === 'failed') {
    createNotification(
      params.userId,
      'task',
      'Material Uploaded — Text Extraction Failed',
      'تم حفظ الملف لكن تعذّر استخراج النص',
      extracted.errorMessage || `"${params.title}" was saved, but automatic text extraction could not complete.`,
      extracted.errorMessage || `تم حفظ "${params.title}" لكن لم تكتمل قراءة النص تلقائياً. يمكنك إعادة المعالجة لاحقاً.`,
      'materials'
    );
  } else {
    createNotification(
      params.userId,
      'task',
      'Material Ready',
      'الملف اترفع بنجاح',
      `"${params.title}" is now ready in your library.`,
      `تم تجهيز "${params.title}" في مكتبتك الدراسية.`,
      'materials'
    );
  }

  const created = db.prepare('SELECT * FROM materials WHERE id = ?').get(matId) as Record<string, unknown>;
  return { duplicateDetected: false, material: enrichMaterialsList(params.userId, [created])[0], storageWarning };
}

export function attachTagNamesToMaterial(userId: number, materialId: number, tagNames: string[]): void {
  const findTag = db.prepare('SELECT id FROM tags WHERE user_id = ? AND LOWER(name) = LOWER(?)');
  const insTag = db.prepare('INSERT INTO tags (user_id, name, color, is_system) VALUES (?, ?, ?, 0)');
  const linkTag = db.prepare('INSERT OR IGNORE INTO material_tags (material_id, tag_id, user_id) VALUES (?, ?, ?)');

  for (const rawName of tagNames) {
    const name = sanitizeText(rawName, 40);
    if (!name) continue;
    let row = findTag.get(userId, name) as { id: number } | undefined;
    if (!row) {
      const res = insTag.run(userId, name, '#7C3AED');
      row = { id: Number(res.lastInsertRowid) };
    }
    linkTag.run(materialId, row.id, userId);
  }
}

export async function replaceMaterialFileVersion(params: {
  userId: number;
  materialId: number;
  file?: Express.Multer.File;
  rawText?: string;
  notes?: string;
  language: 'en' | 'ar';
}) {
  const mat = db
    .prepare('SELECT * FROM materials WHERE id = ? AND user_id = ? AND is_deleted = 0')
    .get(params.materialId, params.userId) as Record<string, unknown> | undefined;
  if (!mat) {
    if (params.file?.path && fs.existsSync(params.file.path)) fs.unlinkSync(params.file.path);
    throw Object.assign(new Error('Material not found'), { statusCode: 404, errorAr: 'الملف غير موجود.' });
  }

  const incomingSize = params.file ? params.file.size : Buffer.byteLength(params.rawText || '', 'utf8');
  const storage = getUserStorageOverview(params.userId);
  if (storage.usedBytes + incomingSize > storage.quotaBytes) {
    if (params.file?.path && fs.existsSync(params.file.path)) fs.unlinkSync(params.file.path);
    throw Object.assign(new Error('Storage quota exceeded'), {
      statusCode: 413,
      errorAr: 'مساحة التخزين غير كافية لإضافة نسخة جديدة.',
    });
  }

  const nextVersion = Number(mat.current_version || 1) + 1;
  const ext = params.file ? path.extname(params.file.originalname).toLowerCase() : '';
  const fileHash = params.file ? computeFileSha256(params.file.path) : computeTextSha256(params.rawText || '');

  const extracted = params.file
    ? params.file.mimetype.startsWith('text/') || ['.txt', '.md', '.csv'].includes(ext)
      ? await processMaterialContent({
          rawText: fs.readFileSync(params.file.path, 'utf8'),
          title: String(mat.title),
          language: params.language,
        })
      : await processMaterialContent({
          buffer: fs.readFileSync(params.file.path),
          mimeType: params.file.mimetype,
          ext,
          title: String(mat.title),
          language: params.language,
        })
    : await processMaterialContent({
        rawText: params.rawText || '',
        title: String(mat.title),
        language: params.language,
      });

  const { type, category } = params.file
    ? detectContentCategory(params.file.mimetype, ext, String(mat.content_category || ''))
    : { type: String(mat.type), category: String(mat.content_category || 'note') };

  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO material_versions (material_id, user_id, version_number, file_path, file_size, mime_type, original_name, file_hash, raw_text, summary, status, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      params.materialId,
      params.userId,
      nextVersion,
      params.file?.path || null,
      incomingSize,
      params.file?.mimetype || String(mat.mime_type || 'text/plain'),
      params.file?.originalname || String(mat.original_name || ''),
      fileHash,
      extracted.extractedText,
      extracted.summary,
      extracted.status,
      params.notes || `نسخة رقم ${nextVersion}`
    );

    db.prepare(`
      UPDATE materials
      SET type = ?, content_category = ?, mime_type = ?, file_path = ?, file_size = ?, original_name = ?,
          file_hash = ?, summary = ?, raw_text = ?, ai_processed = ?, status = ?, processing_error = ?, current_version = ?, updated_at = datetime('now')
      WHERE id = ? AND user_id = ?
    `).run(
      type,
      category,
      params.file?.mimetype || String(mat.mime_type || 'text/plain'),
      params.file?.path || mat.file_path || null,
      incomingSize,
      params.file?.originalname || mat.original_name || null,
      fileHash,
      extracted.summary,
      extracted.extractedText,
      extracted.aiProcessed ? 1 : 0,
      extracted.status,
      extracted.errorMessage || '',
      nextVersion,
      params.materialId,
      params.userId
    );

    db.prepare('DELETE FROM material_chunks WHERE material_id = ? AND user_id = ?').run(params.materialId, params.userId);
    const chunkIns = db.prepare(
      'INSERT INTO material_chunks (material_id, user_id, chunk_index, page_number, content) VALUES (?, ?, ?, ?, ?)'
    );
    extracted.chunks.forEach((ch, idx) => chunkIns.run(params.materialId, params.userId, idx, ch.pageNumber, ch.content));
    logMaterialActivity(params.userId, params.materialId, mat.subject_id ? Number(mat.subject_id) : null, 'replaced', `v${nextVersion}`);
  });
  tx();

  return db.prepare('SELECT * FROM materials WHERE id = ?').get(params.materialId);
}

export function getMaterialsAnalytics(userId: number) {
  const subjectsCount = (
    db.prepare('SELECT COUNT(*) as c FROM subjects WHERE user_id = ? AND is_archived = 0').get(userId) as { c: number }
  ).c;
  const activeFilesCount = (
    db.prepare('SELECT COUNT(*) as c FROM materials WHERE user_id = ? AND is_deleted = 0').get(userId) as { c: number }
  ).c;

  const byType = db
    .prepare(`
      SELECT COALESCE(content_category, type) as category, COUNT(*) as count
      FROM materials
      WHERE user_id = ? AND is_deleted = 0
      GROUP BY category
      ORDER BY count DESC
    `)
    .all(userId);

  const mostUsedSubjects = db
    .prepare(`
      SELECT s.id, s.name, s.name_ar, s.color,
             COUNT(DISTINCT m.id) as files_count,
             COUNT(DISTINCT ma.id) as activity_count
      FROM subjects s
      LEFT JOIN materials m ON m.subject_id = s.id AND m.user_id = s.user_id AND m.is_deleted = 0
      LEFT JOIN material_activity ma ON ma.subject_id = s.id AND ma.user_id = s.user_id
      WHERE s.user_id = ? AND s.is_archived = 0
      GROUP BY s.id
      ORDER BY activity_count DESC, files_count DESC
      LIMIT 5
    `)
    .all(userId);

  const taskLinkedMaterials = db
    .prepare(`
      SELECT t.id as task_id, t.title as task_title, t.status as task_status, t.scheduled_date,
             m.id as material_id, m.title as material_title, m.content_category
      FROM tasks t
      JOIN materials m ON m.id = t.material_id
      WHERE t.user_id = ? AND t.material_id IS NOT NULL
      ORDER BY t.id DESC
      LIMIT 8
    `)
    .all(userId);

  const materialSourcedQuizzes = db
    .prepare(`
      SELECT q.id as quiz_id, q.title as quiz_title, q.material_id, m.title as material_title,
             (SELECT qa.percentage FROM quiz_attempts qa WHERE qa.quiz_id = q.id AND qa.user_id = q.user_id ORDER BY qa.id DESC LIMIT 1) as latest_score
      FROM quizzes q
      LEFT JOIN materials m ON m.id = q.material_id
      WHERE q.user_id = ? AND q.material_id IS NOT NULL
      ORDER BY q.id DESC
      LIMIT 8
    `)
    .all(userId);

  const materialLinkedQuests = db
    .prepare(`
      SELECT sq.id as quest_id, sq.title as quest_title, sq.status, sq.material_id, m.title as material_title
      FROM smart_quests sq
      LEFT JOIN materials m ON m.id = sq.material_id
      WHERE sq.user_id = ? AND sq.material_id IS NOT NULL
      ORDER BY sq.id DESC
      LIMIT 8
    `)
    .all(userId);

  const recentActivity = db
    .prepare(`
      SELECT ma.*, m.title as material_title, s.name_ar as subject_name_ar, s.name as subject_name
      FROM material_activity ma
      LEFT JOIN materials m ON m.id = ma.material_id
      LEFT JOIN subjects s ON s.id = ma.subject_id
      WHERE ma.user_id = ?
      ORDER BY ma.id DESC
      LIMIT 12
    `)
    .all(userId);

  const storage = getUserStorageOverview(userId);

  return {
    subjectsCount,
    activeFilesCount,
    completedReadingCount: (
      db.prepare('SELECT COUNT(*) as c FROM materials WHERE user_id = ? AND is_deleted = 0 AND completed_reading = 1').get(userId) as { c: number }
    ).c,
    byType,
    mostUsedSubjects,
    taskLinkedMaterials,
    materialSourcedQuizzes,
    materialLinkedQuests,
    recentActivity,
    storage,
  };
}
