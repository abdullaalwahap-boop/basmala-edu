import { Router } from 'express';
import type { Response } from 'express';
import { db } from './db.ts';
import { requireAuth } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { awardPoints, getDashboardSnapshot, recalculateStudentState } from './engine.ts';
import { AINotConfiguredError, Type, generateAiContent, isAiConfigured, sendAiRouteError } from './aiProvider.ts';
import { isLinkOnlyMaterial } from './materialsAi.ts';
import { sanitizeText } from './validation.ts';
import { asyncHandler } from './http.ts';

export const flashcardsRouter = Router();

function getFlashcardStats(userId: number) {
  const rows = db
    .prepare(`
      SELECT f.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title
      FROM flashcards f
      LEFT JOIN subjects s ON s.id = f.subject_id
      LEFT JOIN materials m ON m.id = f.material_id
      WHERE f.user_id = ?
      ORDER BY
        CASE WHEN f.next_review_at IS NULL OR f.next_review_at <= datetime('now') THEN 0 ELSE 1 END ASC,
        f.next_review_at ASC,
        f.id DESC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const nowMs = Date.now();
  let dueNow = 0;
  let masteredCount = 0;
  let totalReviews = 0;
  let correctReviews = 0;

  const cards = rows.map((r) => {
    const isDue = !r.next_review_at || new Date(String(r.next_review_at)).getTime() <= nowMs;
    if (isDue) dueNow += 1;
    if (Number(r.repetitions || 0) >= 2 && Number(r.interval_days || 0) >= 3) {
      masteredCount += 1;
    }
    totalReviews += Number(r.total_reviews || 0);
    correctReviews += Number(r.correct_reviews || 0);
    return {
      ...r,
      is_due: isDue,
    };
  });

  const accuracyPct = totalReviews > 0 ? Math.round((correctReviews / totalReviews) * 100) : 0;

  return {
    cards,
    stats: {
      total: cards.length,
      dueNow,
      masteredCount,
      accuracyPct,
    },
  };
}

// ---------- GET /api/flashcards ----------
flashcardsRouter.get('/flashcards', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const subjectId = req.query.subjectId ? Number(req.query.subjectId) : null;
  const dueOnly = req.query.dueOnly === '1';

  const { cards, stats } = getFlashcardStats(userId);
  const filtered = cards.filter((c: Record<string, unknown>) => {
    if (subjectId && Number(c.subject_id) !== subjectId) return false;
    if (dueOnly && !c.is_due) return false;
    return true;
  });

  const subjects = db
    .prepare('SELECT id, name, name_ar, color FROM subjects WHERE user_id = ? AND COALESCE(is_archived, 0) = 0 ORDER BY id ASC')
    .all(userId);
  const materials = db
    .prepare('SELECT id, title, subject_id, summary FROM materials WHERE user_id = ? AND COALESCE(is_deleted, 0) = 0 ORDER BY id DESC LIMIT 30')
    .all(userId);
  const weaknesses = db
    .prepare("SELECT id, subject_id, topic_name, average_score FROM weaknesses WHERE user_id = ? AND status = 'active' ORDER BY average_score ASC LIMIT 12")
    .all(userId);

  res.json({
    cards: filtered,
    stats,
    subjects,
    materials,
    weaknesses,
    aiConfigured: isAiConfigured(),
  });
});

// ---------- POST /api/flashcards (Manual Card) ----------
flashcardsRouter.post('/flashcards', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const front = sanitizeText(req.body?.front, 600);
  const back = sanitizeText(req.body?.back, 1500);
  const hint = sanitizeText(req.body?.hint, 300);
  const topicName = sanitizeText(req.body?.topicName, 120) || 'General';
  const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
  const materialId = req.body?.materialId ? Number(req.body.materialId) : null;

  if (!front || front.length < 2 || !back) {
    res.status(400).json({
      error: 'Please enter both the question (front) and answer (back) for your flashcard.',
      errorAr: 'يرجى إدخال السؤال (الوجه الأمامي) والإجابة (الوجه الخلفي) للبطاقة.',
    });
    return;
  }

  const info = db
    .prepare(`
      INSERT INTO flashcards (user_id, subject_id, material_id, topic_name, front, back, hint, source_type)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'manual')
    `)
    .run(userId, subjectId, materialId, topicName, front, back, hint);

  const created = db
    .prepare(`
      SELECT f.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color
      FROM flashcards f
      LEFT JOIN subjects s ON s.id = f.subject_id
      WHERE f.id = ?
    `)
    .get(Number(info.lastInsertRowid)) as Record<string, unknown> | undefined;

  res.status(201).json({ card: { ...(created || {}), is_due: true }, stats: getFlashcardStats(userId).stats });
});

// ---------- POST /api/flashcards/generate (AI / Material / Weakness Generator) ----------
flashcardsRouter.post('/flashcards/generate', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const materialId = req.body?.materialId ? Number(req.body.materialId) : null;
  const weaknessId = req.body?.weaknessId ? Number(req.body.weaknessId) : null;
  let subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
  let topicName = sanitizeText(req.body?.topicName, 120);
  const count = Math.min(8, Math.max(3, Number(req.body?.count) || 5));
  const language = req.body?.language === 'ar' ? 'ar' : 'en';

  let sourceContext = '';
  let sourceType = 'ai_topic';

  if (materialId) {
    const mat = db
      .prepare('SELECT id, title, subject_id, type, content_category, url, status, summary, raw_text FROM materials WHERE id = ? AND user_id = ?')
      .get(materialId, userId) as
      | { id: number; title: string; subject_id: number | null; type?: string; content_category?: string; url?: string; status?: string; summary: string; raw_text: string }
      | undefined;
    if (!mat) {
      res.status(404).json({ error: 'Material not found.', errorAr: 'المادة الدراسية غير موجودة.' });
      return;
    }
    if (mat.status && mat.status !== 'ready') {
      res.status(422).json({
        error: `Material "${mat.title}" is not ready for flashcard generation yet.`,
        errorAr: `الملف "${mat.title}" لسه متحللش بالكامل أو مفهوش نص مقروء لإنشاء بطاقات منه.`,
      });
      return;
    }
    if (isLinkOnlyMaterial(mat)) {
      res.status(422).json({
        error: `Link "${mat.title}" has no extracted study text yet. Add notes or upload a file first.`,
        errorAr: `الرابط "${mat.title}" مفهوش نص دراسة مستخرج لسه. أضف ملاحظات عليه أو ارفع ملف عشان نعمل بطاقات مراجعة دقيقة منه.`,
      });
      return;
    }
    subjectId = subjectId || mat.subject_id;
    topicName = topicName || mat.title;
    sourceType = 'material';
    const chunks = db
      .prepare('SELECT content FROM material_chunks WHERE material_id = ? ORDER BY chunk_index ASC LIMIT 4')
      .all(materialId) as Array<{ content: string }>;
    sourceContext = [mat.summary, mat.raw_text, ...chunks.map((c) => c.content)].filter(Boolean).join('\n').slice(0, 5000);
  } else if (weaknessId) {
    const weak = db
      .prepare('SELECT id, subject_id, topic_name, recommended_action FROM weaknesses WHERE id = ? AND user_id = ?')
      .get(weaknessId, userId) as
      | { id: number; subject_id: number | null; topic_name: string; recommended_action: string }
      | undefined;
    if (!weak) {
      res.status(404).json({ error: 'Weakness topic not found.', errorAr: 'نقطة الضعف غير موجودة.' });
      return;
    }
    subjectId = subjectId || weak.subject_id;
    topicName = topicName || weak.topic_name;
    sourceType = 'weakness';
    sourceContext = `Weak topic requiring mastery: ${weak.topic_name}. Recommended action: ${weak.recommended_action}`;
  }

  if (!materialId && !weaknessId && (!topicName || topicName.trim().length < 2)) {
    res.status(400).json({
      error: 'Please enter a specific study topic (at least 2 characters) or pick a material.',
      errorAr: 'من فضلك اكتب موضوع المراجعة (حرفين على الأقل) أو اختار ملف من موادي.',
    });
    return;
  }

  const studentMeta = db
    .prepare(
      `SELECT sp.specialty, sp.thanawiya_stream, es.code as system_code, es.name_en as system_en, g.name_en as grade_en
       FROM student_profiles sp
       LEFT JOIN educational_systems es ON es.id = sp.educational_system_id
       LEFT JOIN grades g ON g.id = sp.grade_id
       WHERE sp.user_id = ?`
    )
    .get(userId) as
    | { specialty?: string; thanawiya_stream?: string; system_code?: string; system_en?: string; grade_en?: string }
    | undefined;

  const trackSummary = [
    studentMeta?.system_en || studentMeta?.system_code,
    studentMeta?.grade_en,
    studentMeta?.system_code === 'applied_tech' && studentMeta?.specialty ? `Specialty: ${studentMeta.specialty}` : null,
    studentMeta?.system_code === 'thanawiya' && studentMeta?.thanawiya_stream ? `Stream: ${studentMeta.thanawiya_stream}` : null,
  ]
    .filter(Boolean)
    .join(' | ');

  const subjectRow = subjectId
    ? (db.prepare('SELECT name, name_ar FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId) as
        | { name: string; name_ar: string }
        | undefined)
    : undefined;
  const subjectLabel = subjectRow ? (language === 'ar' ? subjectRow.name_ar || subjectRow.name : subjectRow.name) : 'General Study';
  const finalTopic = topicName || subjectLabel;

  let generatedCards: Array<{ front: string; back: string; hint: string; topic: string }> = [];

  try {
    if (!isAiConfigured()) {
      throw new AINotConfiguredError();
    }

    const promptText =
      language === 'ar'
        ? `أنت معلم خبير تصمم بطاقات مراجعة ذكية (Spaced Repetition Flashcards) لطالب.
${trackSummary ? `المسار الدراسي للطالب: ${trackSummary}` : ''}
المادة: ${subjectLabel}
الموضوع: ${finalTopic}
${sourceContext ? `المحتوى المرجعي:\n${sourceContext}` : ''}

أنشئ ${count} بطاقات مراجعة مركزة وعملية باللغة العربية الواضحة (مع الإبقاء على الرموز أو المعادلات العلمية بدقة).
كل بطاقة يجب أن تحتوي على سؤال اختباري مباشر (front)، إجابة دقيقة وموجزة (back)، وتلميح صغير يساعد على التذكر (hint).`
        : `You are an expert tutor creating high-yield spaced-repetition flashcards.
${trackSummary ? `Student Track: ${trackSummary}` : ''}
Subject: ${subjectLabel}
Topic: ${finalTopic}
${sourceContext ? `Reference Content:\n${sourceContext}` : ''}

Create ${count} focused active-recall flashcards in clear English. Each card must have a sharp question/prompt (front), a concise accurate answer (back), and a brief memory cue (hint).`;

    const response = await generateAiContent({
      contents: promptText,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            front: { type: Type.STRING, description: 'Clear active recall question' },
            back: { type: Type.STRING, description: 'Concise accurate answer' },
            hint: { type: Type.STRING, description: 'Short memory hint' },
            topic: { type: Type.STRING, description: 'Subtopic tag' },
          },
          required: ['front', 'back', 'hint'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '[]').trim());
    if (Array.isArray(parsed)) {
      generatedCards = parsed
        .map((item: Record<string, unknown>) => ({
          front: sanitizeText(item.front, 500),
          back: sanitizeText(item.back, 1200),
          hint: sanitizeText(item.hint, 250),
          topic: sanitizeText(item.topic, 100) || finalTopic,
        }))
        .filter((c) => c.front.length > 3 && c.back.length > 2)
        .slice(0, count);
    }

    if (generatedCards.length === 0) {
      throw new Error('AI did not return valid flashcards.');
    }
  } catch (err) {
    sendAiRouteError(res, err);
    return;
  }

  const ins = db.prepare(`
    INSERT INTO flashcards (user_id, subject_id, material_id, topic_name, front, back, hint, source_type)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const tx = db.transaction(() => {
    for (const c of generatedCards) {
      ins.run(userId, subjectId, materialId, c.topic || finalTopic, c.front, c.back, c.hint, sourceType);
    }
  });
  tx();

  const payload = getFlashcardStats(userId);
  res.status(201).json({
    createdCount: generatedCards.length,
    ...payload,
  });
}));

// ---------- POST /api/flashcards/:id/review (SM-2 Spaced Repetition) ----------
flashcardsRouter.post('/flashcards/:id/review', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const cardId = Number(req.params.id);
  const rating = String(req.body?.rating || 'good') as 'again' | 'hard' | 'good' | 'easy';
  if (!['again', 'hard', 'good', 'easy'].includes(rating)) {
    res.status(400).json({ error: 'Invalid rating.', errorAr: 'تقييم غير صالح.' });
    return;
  }

  const card = db.prepare('SELECT * FROM flashcards WHERE id = ? AND user_id = ?').get(cardId, userId) as
    | {
        id: number;
        ease_factor: number;
        interval_days: number;
        repetitions: number;
        total_reviews: number;
        correct_reviews: number;
        topic_name: string;
      }
    | undefined;

  if (!card) {
    res.status(404).json({ error: 'Flashcard not found.', errorAr: 'البطاقة غير موجودة.' });
    return;
  }

  // SM-2 adaptation: quality 1=again, 3=hard, 4=good, 5=easy
  const quality = rating === 'again' ? 1 : rating === 'hard' ? 3 : rating === 'easy' ? 5 : 4;
  let ef = Number(card.ease_factor || 2.5);
  let reps = Number(card.repetitions || 0);
  let interval = Number(card.interval_days || 0);

  if (quality < 3) {
    reps = 0;
    interval = 1;
  } else {
    if (reps === 0) interval = 1;
    else if (reps === 1) interval = 6;
    else interval = Math.max(1, Math.round(interval * ef));
    if (rating === 'hard') interval = Math.max(1, Math.round(interval * 0.8));
    if (rating === 'easy') interval = Math.max(2, Math.round(interval * 1.3));
    reps += 1;
  }

  ef = ef + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  if (ef < 1.3) ef = 1.3;

  const nextReviewDate = new Date(Date.now() + interval * 86400 * 1000).toISOString();
  const isCorrect = quality >= 3 ? 1 : 0;

  db.prepare(`
    UPDATE flashcards
    SET ease_factor = ?,
        interval_days = ?,
        repetitions = ?,
        next_review_at = ?,
        last_reviewed_at = datetime('now'),
        total_reviews = total_reviews + 1,
        correct_reviews = correct_reviews + ?
    WHERE id = ? AND user_id = ?
  `).run(Number(ef.toFixed(2)), interval, reps, nextReviewDate, isCorrect, cardId, userId);

  if (isCorrect) {
    awardPoints(userId, 5, 'flashcard', cardId, `Reviewed flashcard: ${card.topic_name}`, `مراجعة بطاقة: ${card.topic_name}`);
    recalculateStudentState(userId);
  }

  const { cards, stats } = getFlashcardStats(userId);
  const updated = cards.find((c: Record<string, unknown>) => Number(c.id) === cardId);

  res.json({
    card: updated,
    stats,
    nextIntervalDays: interval,
    snapshot: getDashboardSnapshot(userId),
  });
});

// ---------- DELETE /api/flashcards/:id ----------
flashcardsRouter.delete('/flashcards/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const cardId = Number(req.params.id);
  const info = db.prepare('DELETE FROM flashcards WHERE id = ? AND user_id = ?').run(cardId, userId);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Flashcard not found.', errorAr: 'البطاقة غير موجودة.' });
    return;
  }
  res.json({ ok: true, stats: getFlashcardStats(userId).stats });
});

// ---------- POST /api/flashcards/starter-pack ----------
flashcardsRouter.post('/flashcards/starter-pack', requireAuth, (req: AuthenticatedRequest, res: Response) => {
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

  const PACKS: Record<string, Array<{ front: string; back: string; hint: string; topic: string }>> = {
    science_bio: [
      { front: 'ما هي وحدة قياس شدة التيار الكهربي وما علاقتها بكمية الشحنة والزمن؟', back: 'الأمبير (A) = كولوم / ثانية (I = Q / t).', hint: 'قانون أوم الفصل الأول فيزياء', topic: 'فيزياء — التيار الكهربي' },
      { front: 'ما الصيغة العامة للألكانات والألكينات والألكاينات؟', back: 'الألكانات: CnH2n+2 | الألكينات: CnH2n | الألكاينات: CnH2n-2', hint: 'كيمياء عضوية — الهيدروكربونات', topic: 'كيمياء عضوية' },
      { front: 'ما هو الموقع الوظيفي لإنزيم البلمرة RNA Polymerase أثناء النسخ؟', back: 'يرتبط بالمحفز (Promoter) على شريط DNA لنسخ mRNA في اتجاه 5′ إلى 3′.', hint: 'البيولوجيا الجزيئية — DNA و RNA', topic: 'أحياء — DNA' },
      { front: 'ما قاعدة إعراب الاسم الواقع بعد "لولا" دائماً؟', back: 'يعرب مبتدأ مرفوع خبره محذوف وجوباً تقديره (موجود).', hint: 'ثوابت نحوية — المبتدأ والخبر', topic: 'نحو — ثوابت إعرابية' },
    ],
    science_math: [
      { front: 'ما مشتقة الدالة الأسية e^(g(x)) بالنسبة إلى x؟', back: 'تساوي نفس الدالة الأسية مضروبة في مشتقة الأس: g′(x) · e^(g(x)).', hint: 'تفاضل — الدوال الأسية', topic: 'تفاضل وتكامل' },
      { front: 'متى يكون الجسم على وشك الحركة على مستوى مائل خشن؟', back: 'عندما تبلغ قوة الاحتكاك السكوني نهايتها العظمى: ح س = م س × ر.', hint: 'استاتيكا — الاحتكاك', topic: 'استاتيكا' },
      { front: 'ما قانون فاراداي الأول في الحث الكهرومغناطيسي؟', back: 'emf = -N · (ΔΦ / Δt) وتتناسب القوة الدافعة طردياً مع معدل تغير الفيض.', hint: 'فيزياء — الحث الكهرومغناطيسي', topic: 'فيزياء' },
      { front: 'What is the difference between Present Perfect and Past Simple?', back: 'Past Simple: finished time in the past (yesterday). Present Perfect: unspecified time or ongoing effect (already / since / for).', hint: 'English Grammar — Tenses', topic: 'English Grammar' },
    ],
    literary: [
      { front: 'ما أسباب الحملة الفرنسية على مصر عام 1798؟', back: 'تهديد مصالح إنجلترا وقطع طريقها للهند، وتأسيس مستعمرة فرنسية في الشرق.', hint: 'التاريخ — الفصل الأول', topic: 'تاريخ' },
      { front: 'ما الفرق بين الدولة الوحدوية والدولة الفيدرالية؟', back: 'الوحدوية: حكومة ومجلس نيابي واحد (مثل مصر وفرنسا). الفيدرالية: تنقسم لولايات لكل منها استقلال ذاتي عدا الدفاع والخارجية.', hint: 'جغرافيا سياسية — أنواع الدول', topic: 'جغرافيا سياسية' },
      { front: 'ما شرط إعمال اسم الفاعل إذا كان نكرة غير مقترن بـ (أل)؟', back: 'أن يدل على الحال أو الاستقبال ويعتمد على (مبتدأ / نفي / استفهام / موصوف).', hint: 'نحو — المشتقات العاملة', topic: 'نحو' },
      { front: 'ما معنى المعرفة القبلية والبعدية في الفلسفة؟', back: 'القبلية: مستقلة عن التجربة الحسية (مثل مبادئ المنطق والرياضيات). البعدية: ناتجة عن الملاحظة والتجربة.', hint: 'فلسفة ومنطق', topic: 'فلسفة' },
    ],
    general: [
      { front: 'كيف تحدد اتجاه التيار المستحث باستخدام قاعدة لنز؟', back: 'يكون دائماً بحيث يقاوم التغير في الفيض المغناطيسي المسبب له.', hint: 'فيزياء — قاعدة لنز', topic: 'فيزياء' },
      { front: 'ما الفرق بين التغير الفيزيائي والتغير الكيميائي؟', back: 'الفيزيائي يغير الشكل أو الحالة دون تركيب المادة، أما الكيميائي فينتج مواد جديدة بخصائص مختلفة.', hint: 'مفاهيم كيمياء أساسية', topic: 'كيمياء' },
      { front: 'ما الفرق بين التشبيه البليغ والاستعارة المكنية؟', back: 'التشبيه البليغ يذكر الطرفين (المشبه والمشبه به)، أما الاستعارة المكنية فتحذف المشبه به وتترك صفة من لوازمه.', hint: 'بلاغة — الصور البيانية', topic: 'بلاغة' },
      { front: 'When do we use "since" vs "for" in Present Perfect?', back: '"since" + starting point (since 2022), "for" + duration of time (for 3 years).', hint: 'English Grammar', topic: 'English' },
    ],
  };

  const APPLIED_TECH_PACKS: Record<string, Array<{ front: string; back: string; hint: string; topic: string }>> = {
    programming_ai: [
      { front: 'لماذا نستخدم Parameterized Queries في SQL بدل دمج المتغيرات بالنص؟', back: 'لمنع هجمات SQL Injection وحماية قاعدة البيانات من حقن أوامر خبيثة.', hint: 'أمان البرمجيات وقواعد البيانات', topic: 'SQL & Security' },
      { front: 'ما الفرق بين List و Dictionary في Python من حيث الأداء والوصول للعناصر؟', back: 'List تخزن العناصر بترتيب وفهرس رقمي O(1)، بينما Dictionary يخزن أزواج Key:Value ويبحث بالمفتاح في وقت O(1).', hint: 'هياكل بيانات Python', topic: 'Python' },
      { front: 'لماذا نقسم البيانات إلى Train و Test قبل تطبيق Scaler أو Feature Engineering؟', back: 'لتجنب تسرب بيانات الاختبار (Data Leakage) وضمان قياس حقيقي لتعميم النموذج.', hint: 'أساسيات تعلم الآلة', topic: 'AI & ML' },
      { front: 'ما الفرق العملي بين git merge و git pull؟', back: 'git pull يقوم بجلب التحديثات من المستودع البعيد ودمجها مع فرعك الحالي، بينما git merge يدمج فرعاً محلياً آخر فقط.', hint: 'إدارة الكود بـ Git', topic: 'Git' },
    ],
    plc_electrical: [
      { front: 'ما وظيفة تلامس التشبيك الذاتي (Latching Contact) في دائرة Start/Stop؟', back: 'يحافظ على استمرار تشغيل الموتور أو الخرج بعد رفع اليد عن زر التشغيل Start اللحظي.', hint: 'Ladder Logic', topic: 'PLC Control' },
      { front: 'ما هي خطوات إجراء العزل الآمن LOTO قبل صيانة لوحة كهرباء؟', back: 'فصل الحمل، فصل القاطع الرئيسي، وضع القفل وبطاقة التحذير، ثم قياس الجهد للتأكد من الصفر.', hint: 'السلامة المهنية بالورشة', topic: 'LOTO Safety' },
      { front: 'كيف نقيس الجهد vs التيار باستخدام الملتيميتر الرقمي؟', back: 'الجهد يُقاس على التوازي مع الحمل، بينما التيار يُقاس على التوالي أو باستخدام كلامب أمبير.', hint: 'قياسات كهربية', topic: 'Multimeter' },
      { front: 'ما الفرق بين المؤقت TON والمؤقت TOF في برمجة الـ PLC؟', back: 'TON يؤخر التشغيل بعد وصول إشارة الدخل، بينما TOF يؤخر فصل الخرج بعد زوال إشارة الدخل.', hint: 'مؤقتات PLC', topic: 'PLC Timers' },
    ],
    mechatronics: [
      { front: 'لماذا يجب وجود أرضي مشترك (Common GND) عند تشغيل Servo من مصدر 5V خارجي مع Arduino؟', back: 'لضمان وجود مرجع جهد واحد تقاس عليه إشارة التحكم PWM بشكل صحيح دون تشويش.', hint: 'إلكترونيات وتحكم', topic: 'Arduino & Actuators' },
      { front: 'كيف تتحكم في سرعة محرك DC باستخدام إشارة PWM؟', back: 'بتغيير نسبة التشغيل (Duty Cycle) بين 0% و100% عبر ترانزستور أو H-Bridge.', hint: 'ميكاترونكس', topic: 'PWM Control' },
      { front: 'ما فائدة صمام 5/2 في دوائر النيوماتيك؟', back: 'يتحكم في اتجاه حركة الأسطوانة مزدوجة الفعل (Double-Acting Cylinder) ذهاباً وإياباً.', hint: 'دوائر النيوماتيك', topic: 'Pneumatics' },
      { front: 'كيف نحمي مدخل ميكروكنترولر 3.3V عند قراءة حساس يعمل بـ 24V صناعي؟', back: 'باستخدام Optocoupler للعزل الضوئي أو مقسم جهد محسوب مع حماية ديود زينر.', hint: 'واجهات الحساسات', topic: 'Sensors & Interfacing' },
    ],
    networks_telecom: [
      { front: 'ما الغرض الأساسي من تقسيم الشبكة إلى VLANs على السويتش؟', back: 'تقسيم نطاق البث (Broadcast Domain)، رفع الأمان، وتنظيم حركة البيانات بين الأقسام.', hint: 'شبكات محلية', topic: 'VLANs' },
      { front: 'كم عنوان Host متاح فعلياً في شبكة فرعية بقناع /26؟', back: '62 عنوان جهاز متاح (64 عنواناً إجمالياً ناقص عنوان الشبكة وعنوان البث).', hint: 'Subnetting', topic: 'IP Subnetting' },
      { front: 'ما الترتيب الصحيح لتشخيص انقطاع اتصال الإنترنت عند جهاز موظف؟', back: 'فحص الكابل ولمبة المنفذ -> التحقق من IP/Subnet/Gateway -> ping للبوابة ثم DNS.', hint: 'أعطال الشبكات', topic: 'Troubleshooting' },
      { front: 'ما الفرق العملي بين كابل Cat6 و كابل الألياف الضوئية Fiber؟', back: 'Cat6 ينقل إشارات كهربية لمسافات حتى 100م، بينما Fiber ينقل نبضات ضوئية لمسافات أطول وسرعات أعلى ومناعة ضد التداخل.', hint: 'وسائط النقل', topic: 'Cabling' },
    ],
    renewable_energy: [
      { front: 'ماذا يحدث لجهد وتيار مصفوفة ألواح شمسية عند توصيل لوحين متماثلين على التوالي؟', back: 'يتضاعف الجهد (V_total = 2V) ويبقى التيار ثابتاً بنفس قيمة اللوح الواحد.', hint: 'توصيل الألواح PV', topic: 'Solar PV' },
      { front: 'ما ميزة منظم الشحن MPPT مقارنة بـ PWM؟', back: 'يتتبع نقطة القدرة القصوى للوح ويحوّل فائض الجهد إلى تيار شحن أعلى بكفاءة تصل إلى ~95-98%.', hint: 'منظمات الشحن', topic: 'MPPT' },
      { front: 'لماذا نهتم بجهد الدائرة المفتوحة Voc عند أقل درجة حرارة شتاءً؟', back: 'لأن جهد اللوح يرتفع بانخفاض الحرارة، وإذا تجاوز حد الإنفرتر قد يتلف دوائر الدخل.', hint: 'تصميم وحماية الأنظمة', topic: 'DC Safety' },
      { front: 'كيف نحسب السعة التقريبية المطلوبة لبطارية 12V لتشغيل حمل 120W لمدة 5 ساعات (باعتبار DoD=50%)؟', back: 'الطاقة = 600Wh؛ عند 50% تفريغ نحتاج 1200Wh أي حوالي 100Ah عند 12V.', hint: 'تحجيم البطاريات', topic: 'Battery Sizing' },
    ],
  };

  const INTERNATIONAL_PACK: Array<{ front: string; back: string; hint: string; topic: string }> = [
    { front: 'In science exams, what is the difference between "Describe" and "Explain"?', back: '"Describe" states what happens (pattern/trend from data); "Explain" states WHY it happens using underlying scientific mechanisms.', hint: 'Exam Command Terms', topic: 'Exam Technique' },
    { front: 'What are the 3 variable types in experimental design?', back: 'Independent (changed), Dependent (measured), and Control variables (kept constant for a fair test).', hint: 'Scientific Method', topic: 'Lab Design' },
    { front: 'Why is spaced repetition more effective than passive rereading before exams?', back: 'Active recall strengthens memory retrieval pathways each time you retrieve an answer right before forgetting.', hint: 'Learning Science', topic: 'Active Recall' },
    { front: 'When solving physics/math problems, what three items earn full method marks?', back: 'State the formula clearly, show substitution with SI units, and round the final unit-labeled answer appropriately.', hint: 'Structured Calculations', topic: 'Problem Solving' },
  ];

  const selected =
    systemCode === 'applied_tech'
      ? APPLIED_TECH_PACKS[specialty] || APPLIED_TECH_PACKS.programming_ai
      : systemCode === 'thanawiya'
        ? PACKS[stream] || PACKS.general
        : INTERNATIONAL_PACK;

  const userSubj = db.prepare('SELECT id FROM subjects WHERE user_id = ? AND COALESCE(is_archived, 0) = 0 ORDER BY id ASC LIMIT 1').get(userId) as
    | { id: number }
    | undefined;
  const subjId = userSubj?.id || null;
  const today = new Date().toISOString().slice(0, 10);

  let added = 0;
  const ins = db.prepare(`
    INSERT INTO flashcards (user_id, subject_id, topic_name, front, back, hint, source_type, next_review_at)
    VALUES (?, ?, ?, ?, ?, ?, 'starter_pack', ?)
  `);
  const existsStmt = db.prepare('SELECT id FROM flashcards WHERE user_id = ? AND front = ?');
  const tx = db.transaction(() => {
    for (const c of selected) {
      if (!existsStmt.get(userId, c.front)) {
        ins.run(userId, subjId, c.topic, c.front, c.back, c.hint, today);
        added += 1;
      }
    }
  });
  tx();

  const { cards, stats } = getFlashcardStats(userId);
  res.status(201).json({ ok: true, added, createdCount: added, cards, stats, snapshot: getDashboardSnapshot(userId) });
});

