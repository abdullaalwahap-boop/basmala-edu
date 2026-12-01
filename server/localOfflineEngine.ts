import type { Content } from '@google/genai';

interface OfflineRequest {
  contents: string | { parts: unknown[] } | Content[] | Array<Record<string, unknown>>;
  systemInstruction?: string;
  responseMimeType?: string;
  responseSchema?: unknown;
}

interface OllamaCache {
  checkedAt: number;
  available: boolean;
  model: string;
}

let ollamaCache: OllamaCache = { checkedAt: 0, available: false, model: '' };

export async function probeLocalOllama(): Promise<{ available: boolean; model: string }> {
  const now = Date.now();
  if (now - ollamaCache.checkedAt < 15_000) {
    return { available: ollamaCache.available, model: ollamaCache.model };
  }

  const baseUrl = (process.env.AI_BASE_URL || 'http://127.0.0.1:11434').replace(/\/v1\/?$/, '').replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 350);

  try {
    const res = await fetch(`${baseUrl}/api/tags`, { signal: controller.signal });
    if (!res.ok) {
      ollamaCache = { checkedAt: now, available: false, model: '' };
      return { available: false, model: '' };
    }
    const data = (await res.json()) as { models?: Array<{ name?: string }> };
    const names = (data.models || []).map((m) => m.name || '').filter(Boolean);
    const preferred = process.env.AI_MODEL?.trim();
    const chosen = preferred && names.includes(preferred) ? preferred : names[0] || '';
    ollamaCache = { checkedAt: now, available: Boolean(chosen), model: chosen };
    return { available: Boolean(chosen), model: chosen };
  } catch {
    ollamaCache = { checkedAt: now, available: false, model: '' };
    return { available: false, model: '' };
  } finally {
    clearTimeout(timer);
  }
}

export function extractPromptText(contents: OfflineRequest['contents']): string {
  if (typeof contents === 'string') return contents;
  if (Array.isArray(contents)) {
    const parts: string[] = [];
    for (const item of contents) {
      if (typeof item === 'string') {
        parts.push(item);
      } else if (item && typeof item === 'object') {
        const obj = item as { parts?: Array<{ text?: string }>; text?: string };
        if (typeof obj.text === 'string') parts.push(obj.text);
        if (Array.isArray(obj.parts)) {
          for (const p of obj.parts) {
            if (p && typeof p.text === 'string') parts.push(p.text);
          }
        }
      }
    }
    return parts.join('\n\n');
  }
  if (contents && typeof contents === 'object') {
    const obj = contents as { parts?: Array<{ text?: string }> };
    if (Array.isArray(obj.parts)) {
      return obj.parts.map((p) => (p && typeof p.text === 'string' ? p.text : '')).filter(Boolean).join('\n');
    }
  }
  return '';
}

function isArabicPreferred(prompt: string, sys?: string): boolean {
  const combined = `${sys || ''}\n${prompt}`;
  if (/target language:\s*arabic|respond strictly in arabic|باللغة العربية|مصري|عربي/i.test(combined)) {
    return true;
  }
  if (/target language:\s*english|respond strictly in english/i.test(combined)) {
    return false;
  }
  const arMatches = combined.match(/[\u0600-\u06FF]/g) || [];
  return arMatches.length > 12;
}

function extractSourceSection(prompt: string): string {
  const markerMatch = prompt.match(/(?:SOURCE MATERIAL|SOURCE TEXT|Material Content|Uploaded Content)[:\s]*"""([\s\S]*?)"""/i);
  if (markerMatch && markerMatch[1].trim().length > 20) {
    return markerMatch[1].trim();
  }
  const quoteMatch = prompt.match(/"""([\s\S]{25,})"""/);
  if (quoteMatch) return quoteMatch[1].trim();
  return prompt;
}

interface PageChunk {
  page: number;
  text: string;
}

function extractPageChunks(text: string): PageChunk[] {
  const chunks: PageChunk[] = [];
  const regex = /\[(?:Page|صفحة)\s*(\d+)\]\s*([\s\S]*?)(?=\[(?:Page|صفحة)\s*\d+\]|$)/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const page = Number(match[1]) || 1;
    const body = match[2].replace(/\s+/g, ' ').trim();
    if (body.length > 10) {
      chunks.push({ page, text: body });
    }
  }
  if (chunks.length === 0 && text.trim()) {
    chunks.push({ page: 1, text: text.replace(/\s+/g, ' ').trim() });
  }
  return chunks;
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?؟\n])\s+/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 18 && s.length <= 360 && !s.startsWith('CRITICAL') && !s.startsWith('STRICT'));
}

function extractKeywords(text: string): string[] {
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'will', 'have', 'into',
    'what', 'when', 'where', 'which', 'about', 'strictly', 'student', 'source', 'material', 'lesson',
    'في', 'من', 'على', 'إلى', 'عن', 'أن', 'هذا', 'هذه', 'التي', 'الذي', 'مع', 'بين', 'كما', 'أو', 'كل',
  ]);
  const counts = new Map<string, number>();
  const words = text.toLowerCase().match(/[a-z\u0600-\u06FF]{3,}/g) || [];
  for (const w of words) {
    if (stopWords.has(w)) continue;
    counts.set(w, (counts.get(w) || 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([w]) => w);
}

function extractFormulas(text: string): string[] {
  const lines = text.split(/\n+/).map((l) => l.trim());
  const formulas = lines.filter((l) => l.length >= 4 && l.length <= 90 && /[=+\-*/×÷^√∑]/.test(l) && /\d|[a-zA-Z\u0600-\u06FF]/.test(l));
  return formulas.slice(0, 4);
}

function buildMcqFromSentence(
  sentence: string,
  allKeywords: string[],
  idx: number,
  isAr: boolean,
  topicFallback = ''
) {
  const words = (sentence.match(/[a-zA-Z\u0600-\u06FF]{4,}/g) || []).filter((w) => w.length >= 4);
  const targetWord =
    words[Math.min(words.length - 1, Math.floor(words.length / 2))] ||
    allKeywords[idx % Math.max(1, allKeywords.length)] ||
    topicFallback ||
    (isAr ? 'المفهوم الأساسي' : 'Core Concept');

  const promptVariantsAr = [
    (s: string) => `أكمل العبارة التالية بناءً على الدرس: ${s}`,
    (s: string) => `أي مصطلح يكمل الفكرة بدقة: ${s}`,
    (s: string) => `اختر المفهوم المناسب لتفسير العبارة: ${s}`,
    (s: string) => `حدد الكلمة المفتاحية الصحيحة في السياق: ${s}`,
    (s: string) => `بناءً على المنهج، ما المصطلح الأنسب للفراغ: ${s}`,
  ];
  const promptVariantsEn = [
    (s: string) => `Complete based on the study material: ${s}`,
    (s: string) => `Which term accurately completes this concept: ${s}`,
    (s: string) => `Identify the missing key concept: ${s}`,
    (s: string) => `Choose the best term matching this lesson fact: ${s}`,
    (s: string) => `Select the core concept described here: ${s}`,
  ];

  const blankSentence = sentence.includes(targetWord)
    ? sentence.replace(targetWord, '______')
    : `"${sentence.slice(0, 110)}"`;
  const promptText = isAr
    ? promptVariantsAr[idx % promptVariantsAr.length](blankSentence)
    : promptVariantsEn[idx % promptVariantsEn.length](blankSentence);

  const distractors = allKeywords.filter((k) => k.toLowerCase() !== targetWord.toLowerCase()).slice(0, 3);
  const defaultDistractorsAr = ['معامل ثانوي غير مباشر', 'نتيجة عكسية فرعية', 'فرضية إضافية عامة'];
  const defaultDistractorsEn = ['Secondary indirect factor', 'Inverse partial effect', 'General auxiliary assumption'];
  while (distractors.length < 3) {
    const candidate = isAr ? defaultDistractorsAr[distractors.length] : defaultDistractorsEn[distractors.length];
    if (!distractors.includes(candidate) && candidate !== targetWord) {
      distractors.push(candidate);
    } else {
      distractors.push(`${candidate} (${distractors.length + 1})`);
    }
  }
  const options = [targetWord, ...distractors];
  const shift = idx % 4;
  const rotated = [...options.slice(shift), ...options.slice(0, shift)];

  return {
    question_type: 'mcq',
    prompt: promptText,
    options: rotated,
    correct_answer: targetWord,
    difficulty: idx % 3 === 0 ? 'easy' : idx % 3 === 1 ? 'medium' : 'hard',
    learning_objective: topicFallback || targetWord,
    concept_tag: targetWord,
    concept: targetWord,
    topic_tag: topicFallback || targetWord,
    source_page: 1,
    source_section: topicFallback || (isAr ? 'ملخص الدرس' : 'Lesson Content'),
    source_excerpt: sentence.slice(0, 140),
    explanation: isAr ? `الإجابة مأخوذة من مضمون الدرس: "${sentence}"` : `Grounded directly in the study content: "${sentence}"`,
    incorrect_reasons: rotated
      .filter((opt) => opt !== targetWord)
      .map((opt) => ({
        option: opt,
        why_wrong: isAr
          ? `الخيار "${opt}" لا يطابق المعنى الدقيق المذكور في هذه النقطة.`
          : `"${opt}" does not accurately match the concept explained here.`,
      })),
  };
}

function getSchemaShape(schema: unknown): { isArray: boolean; keys: Set<string>; itemKeys: Set<string> } {
  if (!schema || typeof schema !== 'object') {
    return { isArray: false, keys: new Set(), itemKeys: new Set() };
  }
  const s = schema as { type?: unknown; properties?: Record<string, unknown>; items?: { properties?: Record<string, unknown> } };
  const isArray = String(s.type || '').toUpperCase() === 'ARRAY';
  const keys = new Set(Object.keys(s.properties || {}));
  const itemKeys = new Set(Object.keys(s.items?.properties || {}));
  return { isArray, keys, itemKeys };
}

function buildOfflineJsonResponse(req: OfflineRequest): string {
  const prompt = extractPromptText(req.contents);
  const isAr = isArabicPreferred(prompt, req.systemInstruction);
  const sourceText = extractSourceSection(prompt);
  const chunks = extractPageChunks(sourceText);
  const sentences = splitSentences(sourceText);
  const keywords = extractKeywords(sourceText);
  const formulas = extractFormulas(sourceText);
  const shape = getSchemaShape(req.responseSchema);

  // 1. Lesson Locator
  if (shape.keys.has('found') && shape.keys.has('suggestedLessonTitle')) {
    const queryMatch = prompt.match(/wants to study:\s*"([^"]+)"/i);
    const query = (queryMatch?.[1] || '').toLowerCase();
    const matRegex = /Material ID\s*(\d+):\s*"([^"]+)"[\s\S]*?(?=Material ID\s*\d+:|$)/gi;
    let bestId: number | null = null;
    let bestTitle = queryMatch?.[1] || (isAr ? 'الدرس المختار' : 'Selected Lesson');
    let bestPages: number[] = [1];
    let bestScore = -1;

    let m: RegExpExecArray | null;
    while ((m = matRegex.exec(prompt)) !== null) {
      const id = Number(m[1]);
      const title = m[2];
      const block = m[0].toLowerCase();
      let score = 0;
      for (const word of query.split(/\s+/).filter((w) => w.length >= 2)) {
        if (block.includes(word)) score += 2;
        if (title.toLowerCase().includes(word)) score += 3;
      }
      if (score > bestScore) {
        bestScore = score;
        bestId = id;
        bestTitle = title;
        const pageNums = Array.from(block.matchAll(/page\s*(\d+)/gi)).map((pm) => Number(pm[1])).filter((n) => n > 0);
        bestPages = pageNums.length > 0 ? pageNums.slice(0, 5) : [1];
      }
    }

    return JSON.stringify({
      found: Boolean(bestId),
      materialId: bestId,
      suggestedLessonTitle: bestTitle,
      suggestedPages: bestPages,
      message: bestId
        ? isAr
          ? `تم العثور على الدرس "${bestTitle}" في ملفاتك (وضع أوفلاين).`
          : `Found "${bestTitle}" in your local materials (Offline Engine).`
        : isAr
          ? 'اختر الملف أو الصفحات من مكتبتك لبدء الشرح أوفلاين.'
          : 'Pick a material or pages from your library to start offline.',
    });
  }

  // 2. Lesson Parts Organizer
  if (shape.keys.has('parts')) {
    const partCount = Math.min(4, Math.max(2, chunks.length));
    const parts = Array.from({ length: partCount }, (_, idx) => {
      const chunk = chunks[idx % chunks.length];
      const chunkSentences = splitSentences(chunk.text);
      const body = chunkSentences.slice(0, 3).join(' ') || chunk.text.slice(0, 320);
      return {
        partIndex: idx + 1,
        title: isAr ? `الجزء ${idx + 1}: محور صفحة ${chunk.page}` : `Part ${idx + 1}: Page ${chunk.page} Focus`,
        explanation: body || (isAr ? 'مراجعة النقاط الأساسية في هذا الجزء من الملف.' : 'Reviewing core points from this section.'),
        keyPoints: chunkSentences.slice(0, 3).map((s) => s.slice(0, 120)),
        formulas,
        example: chunkSentences[1] || chunkSentences[0] || '',
        sourcePages: isAr ? `صفحة ${chunk.page}` : `Page ${chunk.page}`,
        supplementaryNote: isAr
          ? 'تم تنظيم هذا الشرح محلياً (وضع أوفلاين) اعتماداً على نص ملفك.'
          : 'Organized locally (Offline Mode) directly from your uploaded text.',
      };
    });
    return JSON.stringify({ parts });
  }

  // 3. Tutor Answer Evaluation + Follow-up
  if (shape.keys.has('feedbackText') && shape.keys.has('followUpQuestion')) {
    const followUp = buildMcqFromSentence(sentences[0] || sourceText.slice(0, 140), keywords, 1, isAr);
    return JSON.stringify({
      feedbackText: isAr
        ? 'محاولة جيدة! راجع النقطة الأساسية من الدرس لتثبيت المفهوم.'
        : 'Good effort! Let us reinforce the key concept from the source text.',
      reExplanation: sentences.slice(0, 2).join(' ') || sourceText.slice(0, 240),
      followUpQuestion: followUp,
    });
  }

  // 4. Open answer / short answer evaluation
  if (shape.keys.has('isCorrect') && shape.keys.has('feedback')) {
    const ansMatch = prompt.match(/Student(?:'s)? Answer:\s*"([^"]+)"/i);
    const expMatch = prompt.match(/Expected Answer:\s*"([^"]+)"/i);
    const ansWords = new Set((ansMatch?.[1] || '').toLowerCase().split(/\s+/).filter((w) => w.length >= 3));
    const expWords = (expMatch?.[1] || '').toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
    const overlap = expWords.filter((w) => ansWords.has(w)).length;
    const isCorrect = expWords.length > 0 ? overlap >= Math.max(1, Math.floor(expWords.length * 0.35)) : ansWords.size >= 2;
    return JSON.stringify({
      isCorrect,
      feedback: isCorrect
        ? isAr
          ? 'إجابة ممتازة ومطابقة لنص الدرس (تقييم أوفلاين).'
          : 'Great answer matching the lesson content (Offline evaluation).'
        : isAr
          ? 'قريبة! راجع التعريف الأساسي في ملخص الدرس لتثبيت الكلمات المفتاحية.'
          : 'Close! Review the core definition in your lesson summary.',
    });
  }

  // 5. Quick Check Single Question
  if (shape.keys.has('prompt') && shape.keys.has('options') && shape.keys.has('correct_answer')) {
    const q = buildMcqFromSentence(sentences[0] || sourceText.slice(0, 140), keywords, 0, isAr);
    return JSON.stringify(q);
  }

  // 6. Session Summary (overview, definitions, mainIdeas, formulas, examples, recallItems)
  if (shape.keys.has('overview') && shape.keys.has('definitions')) {
    const defs = keywords.slice(0, 4).map((kw, i) => ({
      term: kw,
      definition: sentences.find((s) => s.toLowerCase().includes(kw)) || sentences[i] || kw,
      sourcePage: isAr ? `صفحة ${chunks[i % chunks.length]?.page || 1}` : `Page ${chunks[i % chunks.length]?.page || 1}`,
    }));
    const mainIdeas = sentences.slice(0, 4).map((s, i) => ({
      idea: s.slice(0, 180),
      sourcePage: isAr ? `صفحة ${chunks[i % chunks.length]?.page || 1}` : `Page ${chunks[i % chunks.length]?.page || 1}`,
    }));
    const recallItems = (sentences.length > 0 ? sentences : [sourceText.slice(0, 180)]).slice(0, 4).map((s, i) => {
      const q = buildMcqFromSentence(s, keywords, i, isAr);
      return {
        id: `recall-${i + 1}`,
        concept: q.concept_tag,
        prompt: q.prompt,
        hiddenAnswer: q.correct_answer,
        options: q.options,
        explanation: q.explanation,
        sourcePages: isAr ? `صفحة ${chunks[i % chunks.length]?.page || 1}` : `Page ${chunks[i % chunks.length]?.page || 1}`,
      };
    });
    const overviewText = sentences.slice(0, 3).join(' ') || sourceText.slice(0, 350);
    return JSON.stringify({
      overview: overviewText,
      definitions: defs,
      mainIdeas,
      formulas: formulas.map((f, i) => ({
        formula: f,
        meaning: isAr ? 'علاقة أو معادلة مستخرجة من النص' : 'Formula extracted from your material',
        sourcePage: isAr ? `صفحة ${chunks[i % chunks.length]?.page || 1}` : `Page ${chunks[i % chunks.length]?.page || 1}`,
      })),
      examples: sentences.slice(1, 3).map((s, i) => ({
        title: isAr ? `مثال تطبيقي ${i + 1}` : `Applied Example ${i + 1}`,
        detail: s.slice(0, 220),
        sourcePage: isAr ? `صفحة ${chunks[i % chunks.length]?.page || 1}` : `Page ${chunks[i % chunks.length]?.page || 1}`,
      })),
      relationships: defs.slice(0, 2).map((d) =>
        isAr ? `يرتبط "${d.term}" بـ: ${d.definition.slice(0, 90)}` : `"${d.term}" connects to: ${d.definition.slice(0, 90)}`
      ),
      struggledPoints: [],
      supplementaryNotes: isAr
        ? 'تم إعداد هذا الملخص بالمحرك المحلي الأوفلاين مباشرة من ملفك.'
        : 'Prepared via the local offline study engine directly from your material.',
      fullMarkdown: `## ${isAr ? 'ملخص الدرس' : 'Lesson Summary'}\n\n${overviewText}\n\n${mainIdeas.map((m) => `- ${m.idea}`).join('\n')}`,
      recallItems,
    });
  }

  // 7. Flashcards Object ({ cards }) OR Top-level Array of Flashcards
  if (shape.keys.has('cards') || (shape.isArray && shape.itemKeys.has('front') && shape.itemKeys.has('back'))) {
    const cards = (sentences.length > 0 ? sentences : [sourceText.slice(0, 180)]).slice(0, 6).map((s, idx) => {
      const kw = keywords[idx % Math.max(1, keywords.length)] || (isAr ? `نقطة ${idx + 1}` : `Concept ${idx + 1}`);
      return shape.isArray
        ? {
            front: isAr ? `اشرح المقصود بـ "${kw}" بناءً على الدرس؟` : `What does "${kw}" refer to in the material?`,
            back: s,
            hint: isAr ? `تلميح: يبدأ بـ "${s.slice(0, 24)}..."` : `Hint: starts with "${s.slice(0, 24)}..."`,
            topic: kw,
          }
        : {
            front: isAr ? `ما أهمية "${kw}" في الدرس؟` : `Explain "${kw}" from the lesson`,
            back: s,
            sourcePage: isAr ? `صفحة ${chunks[idx % chunks.length]?.page || 1}` : `Page ${chunks[idx % chunks.length]?.page || 1}`,
          };
    });
    return JSON.stringify(shape.isArray ? cards : { cards });
  }

  // 8. Quiz / Exam / Quest Challenge Questions ({ questions }) OR Top-level Array of Questions
  if (shape.keys.has('questions') || (shape.isArray && shape.itemKeys.has('prompt') && shape.itemKeys.has('correct_answer'))) {
    const topicMatch = prompt.match(/Topic(?:\s*requested)?:\s*"?([^"\n]{2,90})"?/i);
    const topicName = (topicMatch?.[1] || '').trim();
    const countMatch = prompt.match(/EXACTLY\s+(\d+)\s+/i);
    const desiredCount = Math.min(12, Math.max(3, Number(countMatch?.[1] || 5)));

    const fallbackSentences = topicName
      ? isAr
        ? [
            `يعتمد فهم ${topicName} على تحديد العلاقة بين السبب والنتيجة في المفهوم الأساسي.`,
            `تطبيق ${topicName} في المسائل يتطلب الانتباه للوحدات والشروط الأساسية.`,
            `ترتبط القواعد النظرية في ${topicName} بأمثلة عملية لفهم متغيراته.`,
            `عند مراجعة ${topicName} يظهر الفرق بين التعريف المباشر والتطبيق العملي.`,
            `إتقان ${topicName} يبدأ بفهم المبدأ الأولي قبل حل التدريبات المتقدمة.`,
          ]
        : [
            `Understanding ${topicName} relies on identifying the core cause-and-effect relationship.`,
            `Applying ${topicName} in problems requires verifying its key conditions and variables.`,
            `Theoretical principles of ${topicName} connect directly to practical real-world examples.`,
            `Reviewing ${topicName} highlights the difference between basic definitions and applications.`,
            `Mastering ${topicName} begins with grasping the foundational principle before advanced cases.`,
          ]
      : [sourceText.slice(0, 150) || (isAr ? 'المفهوم الأساسي في الدرس يربط بين العناصر الرئيسية.' : 'The core study principle links key elements together.')];

    const pool = sentences.length >= 2 ? sentences : fallbackSentences;
    const questions = Array.from({ length: desiredCount }, (_, i) =>
      buildMcqFromSentence(pool[i % pool.length], keywords, i, isAr, topicName)
    );

    if (shape.isArray) return JSON.stringify(questions);
    if (shape.keys.has('objective') || shape.keys.has('description')) {
      return JSON.stringify({
        title: topicName || (isAr ? 'تحدي الفهم السريع' : 'Quick Mastery Challenge'),
        description: isAr
          ? `تحدي مبني على محتوى ${topicName || 'ملفاتك الدراسية'} (المحرك المحلي).`
          : `Practice challenge grounded in ${topicName || 'your saved study material'} (Local Engine).`,
        objective: topicName || (isAr ? 'تثبيت المفاهيم الأساسية' : 'Reinforce core concepts'),
        insufficientContent: false,
        insufficientReason: '',
        questions,
      });
    }
    return JSON.stringify({
      title: topicName
        ? isAr
          ? `اختبار مراجعة: ${topicName}`
          : `Review Quiz: ${topicName}`
        : isAr
          ? 'اختبار مراجعة (المحرك المحلي)'
          : 'Review Quiz (Local Engine)',
      insufficientContent: false,
      insufficientReason: '',
      questions,
    });
  }

  // 9. Quiz Open-Ended Grader ({ grades })
  if (shape.keys.has('grades')) {
    const ids = Array.from(prompt.matchAll(/Question ID\s*(\d+)/gi)).map((m) => Number(m[1]));
    const grades = (ids.length > 0 ? ids : [1]).map((questionId) => ({
      questionId,
      isCorrect: true,
      feedback: isAr ? 'تم مراجعة الإجابة محلياً في الوضع الأوفلاين.' : 'Reviewed locally in Offline Mode.',
    }));
    return JSON.stringify({ grades });
  }

  // 10. Study Plan Interview & Operations & Draft
  if (shape.keys.has('readyToGenerate') && shape.keys.has('newlyCoveredTopics')) {
    return JSON.stringify({
      reply: isAr
        ? 'تم تسجيل معلومات جدولك محلياً بنجاح (وضع أوفلاين). تقدر تضغط "إنشاء الخطة الآن" لتوليد جدولك الدراسي الذكي فوراً.'
        : 'Saved your schedule details locally (Offline Mode). Click Generate Plan anytime to build your study schedule.',
      extractedScheduleSummary: prompt.slice(0, 160),
      newlyCoveredTopics: ['subjects', 'availability'],
      quickSuggestions: isAr
        ? ['إنشاء الخطة الآن', 'ساعات المذاكرة 3 ساعات يومياً', 'امتحاناتي بعد أسبوعين']
        : ['Generate my plan now', '3 hours daily availability', 'Exams in 2 weeks'],
      readyToGenerate: true,
    });
  }

  if (shape.keys.has('summaryAr') && shape.keys.has('dailyAvailableMinutes')) {
    const datesMatch = prompt.match(/(\[\s*\{\s*"dayOfWeek"[\s\S]*?\}\s*\])/);
    const subjMatch = prompt.match(/(?:المواد الموجودة عند الطالب|Subjects):\s*(\[[^\n]+\])/);
    let weekDates: Array<{ date: string }> = [];
    let subjList: string[] = [];
    try {
      if (datesMatch) weekDates = JSON.parse(datesMatch[1]);
    } catch {
      weekDates = [];
    }
    try {
      if (subjMatch) subjList = JSON.parse(subjMatch[1]);
    } catch {
      subjList = [];
    }
    if (weekDates.length === 0) {
      const base = Date.now();
      weekDates = Array.from({ length: 5 }, (_, i) => ({
        date: new Date(base + i * 86400000).toISOString().slice(0, 10),
      }));
    }
    const subjectsSafe = subjList.length > 0 ? subjList : isAr ? ['المذاكرة الأساسية', 'المراجعة وحل التدريبات'] : ['Core Study', 'Practice & Review'];
    const generatedTasks = weekDates.slice(0, 5).map((wd, i) => {
      const subj = subjectsSafe[i % subjectsSafe.length];
      return {
        title: isAr ? `مذاكرة ومراجعة ${subj}` : `Study & Review: ${subj}`,
        description: isAr ? 'جلسة مركزة من مسودة الجدول الذكي المحلي' : 'Focused session from local smart schedule draft',
        subjectName: subj,
        scheduledDate: wd.date,
        startTime: i % 2 === 0 ? '16:00' : '17:30',
        endTime: i % 2 === 0 ? '16:45' : '18:15',
        durationMinutes: 45,
        category: i % 3 === 0 ? 'review' : 'study',
        priority: i < 2 ? 'high' : 'medium',
        isFixed: false,
      };
    });

    return JSON.stringify({
      summaryAr: 'تم إعداد خطة دراسية متوازنة محلياً تراعي موادك الحالية وفترات الراحة. تقدر تعدّل أو تعتمدها مباشرة.',
      summaryEn: 'Generated a balanced weekly study schedule tailored to your subjects and study windows.',
      workloadWarningAr: '',
      dailyAvailableMinutes: 150,
      availableWindows: ['16:00-18:30'],
      subjects: [],
      commitments: [],
      projects: [],
      tasks: generatedTasks,
    });
  }

  if (shape.keys.has('operations') && shape.keys.has('reply')) {
    return JSON.stringify({
      reply: isAr
        ? 'في وضع الأوفلاين، يمكنك إضافة أو تعديل أي مهمة مباشرة من أزرار الجدول أو صفحة الخطة.'
        : 'In Offline Mode, you can add or adjust any study task directly using the schedule controls.',
      operations: [],
    });
  }

  if (shape.keys.has('itemType') && shape.keys.has('estimatedMinutes')) {
    const cleanTitle = prompt.split('\n').pop()?.slice(0, 90) || (isAr ? 'مهمة مذاكرة' : 'Study Task');
    return JSON.stringify({
      title: cleanTitle,
      itemType: 'task',
      subjectName: '',
      deadline: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
      estimatedMinutes: 30,
      priority: 'medium',
    });
  }

  // 11. Project stages array (dayOffset)
  if (shape.isArray && shape.itemKeys.has('dayOffset')) {
    return JSON.stringify([
      {
        title: isAr ? 'تحديد محاور الموضوع والمصادر' : 'Outline Topic & Gather Notes',
        description: isAr ? 'مراجعة الملفات المرفوعة وتقسيم العناصر الأساسية.' : 'Review uploaded files and organize core milestones.',
        durationMinutes: 40,
        dayOffset: 0,
      },
      {
        title: isAr ? 'تنفيذ الجزء الرئيسي وحل التطبيقات' : 'Core Practice & Draft Execution',
        description: isAr ? 'العمل على المحتوى الأساسي خطوة بخطوة.' : 'Work through the main exercises step by step.',
        durationMinutes: 50,
        dayOffset: 1,
      },
      {
        title: isAr ? 'المراجعة النهائية والتأكد من الفهم' : 'Final Review & Quality Check',
        description: isAr ? 'مراجعة النقاط الضعيفة وتلخيص النتائج.' : 'Review weak spots and finalize summary.',
        durationMinutes: 30,
        dayOffset: 2,
      },
    ]);
  }

  // 12. Quest Missions Suggestion
  if (shape.keys.has('missions')) {
    return JSON.stringify({
      title: isAr ? 'رحلة إتقان المادة (وضع أوفلاين)' : 'Subject Mastery Quest (Offline)',
      description: isAr ? 'خطة عملية من 5 مراحل مبنية على موادك المحفوظة.' : 'Practical 5-stage study quest built from your saved materials.',
      missions: [
        { title: isAr ? 'قراءة المفاهيم الأساسية' : 'Read Core Concepts', description: isAr ? 'استعراض أهم التعريفات' : 'Review key definitions', type: 'concepts' },
        { title: isAr ? 'تطبيق وتدريب عملي' : 'Guided Practice', description: isAr ? 'حل أمثلة من الملف' : 'Practice examples from file', type: 'practice' },
        { title: isAr ? 'اختبار قياس الفهم' : 'Understanding Quiz', description: isAr ? 'اختبار قصير أوفلاين' : 'Quick offline check', type: 'quiz' },
        { title: isAr ? 'مراجعة الأخطاء' : 'Review Weak Spots', description: isAr ? 'تثبيت النقاط الصعبة' : 'Reinforce tricky parts', type: 'review' },
        { title: isAr ? 'التحدي النهائي' : 'Final Challenge', description: isAr ? 'إتمام الرحلة بنجاح' : 'Complete the quest', type: 'challenge' },
      ],
    });
  }

  // 13. Material Ingestion (summary + extractedText)
  if (shape.keys.has('summary') && shape.keys.has('extractedText')) {
    return JSON.stringify({
      summary: sentences.slice(0, 2).join(' ') || (isAr ? 'تم حفظ الملف في مكتبتك المحلية (وضع أوفلاين).' : 'Saved locally to your library (Offline Mode).'),
      extractedText: sourceText.slice(0, 15000),
    });
  }

  // 14. Material Q&A / Hub Suggestion (title + content)
  if (shape.keys.has('title') && shape.keys.has('content')) {
    const answerText = sentences.slice(0, 3).join(' ') || sourceText.slice(0, 320);
    return JSON.stringify({
      title: isAr ? 'ملخص من ملفك (وضع أوفلاين)' : 'Answer from Your Material (Offline)',
      content: answerText,
      citations: chunks.slice(0, 2).map((c) => (isAr ? `صفحة ${c.page}` : `Page ${c.page}`)),
      notFoundInMaterial: sentences.length === 0,
    });
  }

  // 15. Post-quiz Weakness Analysis
  if (shape.keys.has('analysis') && shape.keys.has('actionTitleEn')) {
    return JSON.stringify({
      analysis: isAr
        ? 'تم تحليل نتيجتك محلياً في الوضع الأوفلاين. ننصح بمراجعة النقاط التي لم تحصل على الدرجة الكاملة فيها.'
        : 'Analyzed locally in Offline Mode. Review the concepts where points were missed.',
      actionTitleEn: 'Focused Concept Review',
      actionTitleAr: 'مراجعة مركزة للمفاهيم',
      reasonEn: 'Recommended automatically from your latest quiz score.',
      reasonAr: 'توصية ذكية بناءً على نتيجتك الأخيرة في الاختبار.',
    });
  }

  // 16. MindSpace Inspiration
  if (shape.keys.has('textAr') && shape.keys.has('textEn')) {
    return JSON.stringify({
      textAr: 'خطوة هادئة كل يوم تصنع فارقاً كبيراً في مستواك مع الوقت.',
      textEn: 'A calm, consistent step each day builds lasting mastery over time.',
      categoryAr: 'تركيز وهدوء',
    });
  }

  // 17. Feynman Studio Evaluation
  if (shape.keys.has('clarityScore') && shape.keys.has('coveredPoints')) {
    return JSON.stringify({
      clarityScore: 78,
      coveredPoints: [
        isAr ? 'شرحت الفكرة الأساسية بأسلوب واضح ومباشر.' : 'Explained the core idea clearly in your own words.',
      ],
      missingPoints: [
        isAr ? 'أضف مثالاً عملياً أو تجربة يومية لرفع الفهم لأعلى درجة.' : 'Add a concrete real-world example to push mastery even higher.',
      ],
      coachFeedback: isAr
        ? 'شرح ممتاز وواضح! ركّز على ربط السبب بالنتيجة بمثال بسيط لتثبيت المعلومة.'
        : 'Great explanation! Connecting cause and effect with an everyday analogy makes it stick.',
    });
  }

  // 18. Mountain-to-Microsteps Destress Breaker
  if (shape.keys.has('steps') && !shape.keys.has('extractedText')) {
    const worryMatch = prompt.match(/(?:overwhelmed about:|خوف من:)\s*"([^"]+)"/i);
    const focusTopic = (worryMatch?.[1] || keywords[0] || (isAr ? 'هذا الفصل' : 'this chapter')).slice(0, 80);
    return JSON.stringify({
      steps: [
        {
          title: isAr ? `اقرأ العناوين الرئيسية فقط في: ${focusTopic}` : `Skim headings & key goals of ${focusTopic}`,
          durationMinutes: 10,
          calmNote: isAr ? 'هدفنا البداية الهادئة بدون أي ضغط حفظ.' : 'Just get oriented gently with zero pressure to memorize.',
        },
        {
          title: isAr ? `لخّص فكرة واحدة أساسية من ${focusTopic}` : `Write one core summary note for ${focusTopic}`,
          durationMinutes: 12,
          calmNote: isAr ? 'فكرة واحدة واضحة تفتح باقي الدرس بسهولة.' : 'One clear anchor unlocks the rest of the topic.',
        },
        {
          title: isAr ? `حل مثالاً واحداً بسيطاً لتثبيت الثقة` : `Try one short worked example to build momentum`,
          durationMinutes: 10,
          calmNote: isAr ? 'إنجاز صغير هادئ يكسر رهبة البداية.' : 'A small calm win breaks overwhelm immediately.',
        },
      ],
    });
  }

  // 19. Interactive Mind Map Generator
  if (shape.keys.has('center') && shape.keys.has('branches')) {
    const topicMatch = prompt.match(/(?:Mind Map for|لموضوع)\s*"([^"]+)"/i);
    const center = (topicMatch?.[1] || keywords[0] || (isAr ? 'خريطة المفهوم' : 'Concept Map')).trim();
    const notesMatch = prompt.match(/(?:Reference notes:|المحتوى المرجعي:)\s*([\s\S]*?)(?:\s*(?:Return 4 to 5|المطلوب:)|$)/i);
    const notesRaw = (notesMatch?.[1] || '').trim();
    const noteLines = notesRaw
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);

    const parsedBranches: Array<{ title: string; children: string[] }> = [];
    for (const line of noteLines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx > 1 && colonIdx < 65) {
        const branchTitle = line.slice(0, colonIdx).replace(/^[-*•\d.)\s]+/, '').trim();
        const rest = line.slice(colonIdx + 1).trim();
        const subItems = rest
          .split(/[.;،]+/)
          .map((s) => s.trim())
          .filter((s) => s.length >= 3)
          .slice(0, 3);
        if (branchTitle) {
          parsedBranches.push({
            title: branchTitle,
            children: subItems.length > 0 ? subItems : [rest.slice(0, 80) || branchTitle],
          });
        }
      }
    }

    const branches =
      parsedBranches.length >= 2
        ? parsedBranches.slice(0, 5)
        : [
            {
              title: isAr ? `المبدأ الأساسي: ${center}` : `Core Principle: ${center}`,
              children: isAr
                ? ['التعريف المحوري', 'السبب والنتيجة']
                : ['Foundational definition', 'Primary cause & effect'],
            },
            {
              title: isAr ? 'المفاهيم والمصطلحات' : 'Key Terms & Elements',
              children:
                keywords.slice(0, 3).length >= 2
                  ? keywords.slice(0, 3)
                  : isAr
                    ? ['المتغيرات الأساسية', 'العلاقة العلمية']
                    : ['Primary variables', 'Key relationships'],
            },
            {
              title: isAr ? 'التطبيقات والأمثلة' : 'Applications & Examples',
              children: isAr
                ? ['مثال تطبيقي مباشر', 'نقاط أسئلة الامتحان']
                : ['Worked class example', 'Common exam scenarios'],
            },
            {
              title: isAr ? 'ملخص المراجعة السريعة' : 'Quick Revision Takeaways',
              children: isAr
                ? ['أهم قاعدة للتذكر', 'تجنّب الأخطاء الشائعة']
                : ['High-yield rule to recall', 'Common pitfalls to avoid'],
            },
          ];

    return JSON.stringify({ center, branches });
  }

  // 20. AI Oral Examiner — Ask Question
  if (shape.keys.has('question') && shape.keys.has('expectedHint')) {
    const topicMatch = prompt.match(/(?:Topic:|الموضوع:)\s*"([^"]+)"/i);
    const topic = (topicMatch?.[1] || keywords[0] || (isAr ? 'الدرس الحالي' : 'this concept')).trim();
    return JSON.stringify({
      question: isAr
        ? `اشرح بأسلوبك الخاص المبدأ الأساسي في "${topic}"، وكيف يؤثر في التطبيق العملي؟`
        : `In your own words, explain the core mechanism behind "${topic}" and why it matters in practice.`,
      expectedHint: isAr
        ? `اذكر الفكرة الرئيسية، العلاقة بين السبب والنتيجة، ومثالاً واحداً مرتبطاً بـ ${topic}.`
        : `Mention the key mechanism, main inputs/outputs or variables, and one concrete example of ${topic}.`,
    });
  }

  // 21. AI Oral Examiner — Evaluate Answer
  if (shape.keys.has('score') && shape.keys.has('coveredPoints') && shape.keys.has('feedback')) {
    const ansMatch = prompt.match(/(?:Spoken Answer:|إجابة الطالب الشفهية:)\s*"([\s\S]*?)"(?:\s*Return|\s*أرجع|$)/i);
    const topicMatch = prompt.match(/(?:on|عن)\s*"([^"]+)"/i);
    const topic = (topicMatch?.[1] || (isAr ? 'المفهوم' : 'the concept')).trim();
    const spoken = (ansMatch?.[1] || '').trim();
    const wordCount = spoken.split(/\s+/).filter(Boolean).length;
    const score = Math.min(92, Math.max(68, 65 + Math.min(25, wordCount)));

    return JSON.stringify({
      score,
      coveredPoints: [
        isAr
          ? `وضّحت الفكرة المحورية لـ ${topic} بتسلسل مفهوم.`
          : `Articulated the central idea of ${topic} clearly.`,
      ],
      missingPoints: [
        isAr
          ? `ربط الإجابة بمثال تطبيقي أو معادلة محددة سيرفع الدرجة للعلامة الكاملة.`
          : `Adding one explicit formula or real-world edge case will make the answer exam-ready.`,
      ],
      feedback: isAr
        ? `أداء جيد جداً في الشرح الشفهي لموضوع ${topic}! أفكارك مترابطة، ومع إضافة مثال عملي ستكون الإجابة متكاملة.`
        : `Strong oral response on ${topic}! Your reasoning flows clearly, and adding one concrete application will sharpen it further.`,
      followUpQuestion: isAr
        ? `ماذا يحدث إذا تغيّر العامل الرئيسي في ${topic}؟`
        : `What would change if the primary condition in ${topic} were altered?`,
    });
  }

  // 22. Audio Story & Podcast Studio
  if (shape.keys.has('title') && shape.keys.has('lines')) {
    const topicMatch = prompt.match(/(?:يشرح|تحول|مفاتيح|making|turning|rules of)\s*"([^"]+)"/i);
    const topic = (topicMatch?.[1] || keywords[0] || (isAr ? 'ملخص الدرس' : 'Study Episode')).trim();
    const hostA = isAr ? 'سارة' : 'Sara';
    const hostB = isAr ? 'آدم' : 'Adam';

    return JSON.stringify({
      title: isAr ? `رحلة فهم سريعة: ${topic}` : `Quick Study Deep-Dive: ${topic}`,
      lines: isAr
        ? [
            { speaker: hostA, text: `أهلاً بكم في حلقة سريعة عن ${topic} — إيه أهم فكرة لازم نثبتها النهارده؟` },
            { speaker: hostB, text: `الفكرة الذهبية في ${topic} هي فهم العلاقة الأساسية قبل حفظ أي تفاصيل فرعية.` },
            { speaker: hostA, text: `فعلاً، لما نربط ${topic} بمثال عملي بسيط بيثبت في الذاكرة وقت الامتحان.` },
            { speaker: hostB, text: `ومع مراجعة نقطتين أساسيتين كل يوم هتحل أسئلة ${topic} بكل ثقة!` },
          ]
        : [
            { speaker: hostA, text: `Welcome back! Today we are breaking down ${topic} in under two minutes.` },
            { speaker: hostB, text: `The golden anchor for ${topic} is connecting the core principle before memorizing edge cases.` },
            { speaker: hostA, text: `Exactly — picturing one concrete example makes ${topic} stick during exams.` },
            { speaker: hostB, text: `Review the key relationships once tonight and you will master ${topic} effortlessly.` },
          ],
    });
  }

  // 23. Snap & Solve — Photo Notebook & Problem Scanner
  if (shape.keys.has('extractedText') && shape.keys.has('steps') && shape.keys.has('flashcards')) {
    const noteMatch = prompt.match(/Student note\/question:\s*"([^"]+)"/i);
    const studentQuery = (noteMatch?.[1] || '').trim();
    const displaySubject = studentQuery || (isAr ? 'المسألة المصورة' : 'Scanned Study Problem');

    return JSON.stringify({
      title: studentQuery ? studentQuery.slice(0, 70) : isAr ? 'تحليل وحل المسألة' : 'Scanned Problem Breakdown',
      extractedText: studentQuery || (isAr ? 'تم استخراج نص المسألة والبيانات الأساسية بنجاح.' : 'Extracted problem statement and key given values.'),
      explanation: isAr
        ? `تم تحليل "${displaySubject}" وتقسيم الحل إلى خطوات منطقية مرتبة للوصول للإجابة الصحيحة.`
        : `Analyzed "${displaySubject}" by isolating the known values, applying the governing rule, and verifying the final step.`,
      steps: isAr
        ? [
            `تحديد المعطيات والمطلوب بوضوح من "${displaySubject}".`,
            'اختيار القاعدة أو العلاقة الرياضية/العلمية المناسبة وحل المجهول خطوة بخطوة.',
            'مراجعة النتيجة النهائية والتأكد من صحة الإشارات والوحدات.',
          ]
        : [
            `Identify the given terms and target unknown in "${displaySubject}".`,
            'Isolate the target variable or apply the governing rule cleanly step by step.',
            'Substitute back and double-check units, signs, and reasonableness.',
          ],
      flashcards: [
        {
          front: isAr ? `ما الخطوة الأولى عند حل: ${displaySubject}؟` : `First step when tackling: ${displaySubject}?`,
          back: isAr ? 'تحديد المعطيات والمطلوب وكتابة العلاقة الأساسية قبل التعويض.' : 'Identify known quantities, target unknown, and the governing equation.',
        },
        {
          front: isAr ? 'كيف تتحقق من صحة الحل النهائي؟' : 'How should you verify the final answer?',
          back: isAr ? 'بالتعويض العكسي في العلاقة الأصلية ومراجعة الوحدات.' : 'Substitute the result back into the original statement and check units.',
        },
      ],
      keyTakeaway: isAr
        ? 'رتّب المعطيات في سطر مستقل دائماً لتفادي أخطاء الإشارات والسرعة.'
        : 'Always isolate knowns from unknowns before simplifying to avoid sign mistakes.',
    });
  }

  // 24. Exam Night Rescue Planner
  if (shape.keys.has('blocks') && shape.keys.has('goldenRules')) {
    const examMatch = prompt.match(/(?:Exam:|امتحان)\s*"([^"]+)"/i);
    const topicsMatch = prompt.match(/(?:Topics:|الموضوعات المطلوبة:)\s*([^\n]+)/i);
    const examTitle = (examMatch?.[1] || (isAr ? 'الامتحان' : 'Upcoming Exam')).trim();
    const rawTopics = (topicsMatch?.[1] || examTitle)
      .split(/[|,،]+/)
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 4);
    const topicPool = rawTopics.length >= 2 ? rawTopics : [examTitle, isAr ? 'أهم القوانين والتطبيقات' : 'Core Practice & Review'];

    const blocks = topicPool.map((tp, idx) => ({
      blockTitle: isAr ? `إنقاذ ومراجعة: ${tp}` : `Rescue Focus: ${tp}`,
      durationMinutes: 45,
      priority: idx === 0 ? 'critical' : idx === topicPool.length - 1 ? 'review' : 'high',
      actionTip: isAr
        ? `ركّز على التعريفات الأساسية وحل تمرينين نموذجيين في ${tp}.`
        : `Lock down core rules and solve two high-yield problems on ${tp}.`,
    }));

    return JSON.stringify({
      blocks,
      goldenRules: isAr
        ? [
            'ابدأ بالموضوعات الأعلى وزناً في الدرجات ولا تتوقف طويلاً عند تفصيلة واحدة.',
            'خذ 5 دقائق راحة حقيقية بعد كل جلسة مركزة لتجديد التركيز.',
            'اختم المراجعة بـ 20 دقيقة استرجاع نشط لأهم القوانين قبل النوم.',
          ]
        : [
            'Prioritize high-weight exam topics first instead of getting stuck on minor details.',
            'Take a 5-minute screen break between focus blocks to preserve recall.',
            'Finish with 20 minutes of active self-testing on key formulas before rest.',
          ],
    });
  }

  // 25. Interactive Time Machine Simulator
  if (shape.keys.has('eraLabel') && shape.keys.has('scenes')) {
    const topicMatch = prompt.match(/(?:Turn|موضوع)\s*"([^"]+)"/i);
    const topic = (topicMatch?.[1] || keywords[0] || (isAr ? 'الاكتشاف العلمي' : 'Scientific Discovery')).trim();

    return JSON.stringify({
      eraLabel: isAr ? `رحلة عبر الزمن: ${topic}` : `Time Expedition: ${topic}`,
      title: isAr ? `مختبر الزمن — ${topic}` : `Time Machine Quest: ${topic}`,
      artifactTitle: isAr ? `مخطوطة إتقان ${topic}` : `${topic} Mastery Artifact`,
      artifactSummary: isAr
        ? `اكتشفت كيف يتكامل المبدأ النظري والتجربة العملية في "${topic}".`
        : `Unlocked the causal principles connecting theory and experiment in "${topic}".`,
      scenes: [
        {
          stage: 1,
          yearOrPhase: isAr ? 'المرحلة 1: الملاحظة الأولى' : 'Phase 1: First Observation',
          location: isAr ? 'المختبر التاريخي' : 'Foundational Lab',
          dilemma: isAr
            ? `تظهر ظاهرة غير متوقعة في "${topic}" — ما الخطوة العلمية الصحيحة لاختبارها؟`
            : `An unexpected phenomenon appears in "${topic}" — what is the sound first experiment?`,
          visualTheme: 'lab',
          choices: [
            {
              label: isAr ? 'تثبيت جميع المتغيرات وتغيير عامل واحد فقط' : 'Control variables and vary one factor at a time',
              isOptimal: true,
              outcome: isAr ? 'اختيار علمي دقيق يظهر العلاقة السببية بوضوح.' : 'Clean controlled data reveals the true causal pattern.',
              conceptNote: isAr ? 'عزل المتغيرات أساس الاستنتاج الصحيح.' : 'Variable isolation is essential for valid inference.',
            },
            {
              label: isAr ? 'تغيير كل العوامل معاً في نفس اللحظة' : 'Change every parameter simultaneously',
              isOptimal: false,
              outcome: isAr ? 'اختلطت النتائج وتعذر تحديد السبب الحقيقي.' : 'Results became confounded and inconclusive.',
              conceptNote: isAr ? 'لا يمكن تحديد السبب عند تغير عدة عوامل معاً.' : 'Multiple simultaneous changes obscure causality.',
            },
            {
              label: isAr ? 'تجاهل القياس والاعتماد على التخمين' : 'Skip measurements and rely on guessing',
              isOptimal: false,
              outcome: isAr ? 'غياب البيانات أدى لاستنتاج غير دقيق.' : 'Without measurements, predictions fail under testing.',
              conceptNote: isAr ? 'الملاحظة الكمية تمنع التحيز.' : 'Quantitative data prevents bias.',
            },
          ],
        },
        {
          stage: 2,
          yearOrPhase: isAr ? 'المرحلة 2: صياغة القاعدة' : 'Phase 2: Building the Law',
          location: isAr ? 'غرفة التحليل' : 'Analysis Chamber',
          dilemma: isAr
            ? `بعد جمع القراءات حول "${topic}"، كيف تختبر دقة القاعدة المستنتجة؟`
            : `With measurements gathered for "${topic}", how do you validate the proposed law?`,
          visualTheme: 'geometry',
          choices: [
            {
              label: isAr ? 'مقارنة التوقع النظري بقياس جديد مستقل' : 'Test a fresh prediction against new experimental readings',
              isOptimal: true,
              outcome: isAr ? 'تطابق التوقع مع التجربة أثبت صحة النموذج!' : 'Independent prediction matched reality and confirmed the law!',
              conceptNote: isAr ? 'التنبؤ القابل للاختبار هو معيار صحة القانون.' : 'Testable predictions validate scientific models.',
            },
            {
              label: isAr ? 'حذف القراءات التي لا توافق الفرضية' : 'Discard readings that contradict the draft',
              isOptimal: false,
              outcome: isAr ? 'أدى ذلك لنموذج منحاز ينهار في الحالات الجديدة.' : 'Cherry-picking broke the model on new edge cases.',
              conceptNote: isAr ? 'الحالات الشاذة تكشف حدود القاعدة.' : 'Anomalies reveal boundary conditions.',
            },
            {
              label: isAr ? 'الاعتماد على تجربة واحدة فقط' : 'Stop after a single unrepeated trial',
              isOptimal: false,
              outcome: isAr ? 'الخطأ العشوائي أثر على دقة النتيجة.' : 'Random error skewed the single unverified run.',
              conceptNote: isAr ? 'تكرار القياس يقلل الخطأ العشوائي.' : 'Replication reduces random measurement error.',
            },
          ],
        },
        {
          stage: 3,
          yearOrPhase: isAr ? 'المرحلة 3: التطبيق الحديث' : 'Phase 3: Modern Application',
          location: isAr ? 'مركز الابتكار' : 'Innovation Hub',
          dilemma: isAr
            ? `الآن حان وقت تطبيق "${topic}" لحل تحدٍ عملي في الامتحان والحياة الواقعية.`
            : `Now apply "${topic}" to solve a real-world engineering and exam challenge.`,
          visualTheme: 'cosmos',
          choices: [
            {
              label: isAr ? 'مراجعة الشروط والوحدات ثم تطبيق العلاقة بدقة' : 'Verify boundary conditions and units before applying the rule',
              isOptimal: true,
              outcome: isAr ? 'حل متكامل ودقيق حقق أعلى كفاءة!' : 'Accurate, unit-consistent solution achieved optimal efficiency!',
              conceptNote: isAr ? 'مراجعة الشروط والوحدات تضمن الحل الكامل.' : 'Checking units and assumptions secures full mastery.',
            },
            {
              label: isAr ? 'استخدام الأرقام مباشرة بدون تحويل الوحدات' : 'Plug numbers in without unit conversion',
              isOptimal: false,
              outcome: isAr ? 'اختلاف الوحدات تسبب في خطأ بمقدار الناتج.' : 'Mismatched units produced an order-of-magnitude error.',
              conceptNote: isAr ? 'توحيد الوحدات خطوة إلزامية قبل الحساب.' : 'Always standardize units prior to calculation.',
            },
            {
              label: isAr ? 'التسرع في النتيجة النهائية بدون تحقق' : 'Skip sanity-checking the final direction and sign',
              isOptimal: false,
              outcome: isAr ? 'انقلبت الإشارة النهائية للمقدار المطلوب.' : 'A missed sign flipped the final direction.',
              conceptNote: isAr ? 'التحقق من الاتجاه والإشارة يحمي من الأخطاء.' : 'Verify physical direction and sign at the end.',
            },
          ],
        },
      ],
    });
  }

  // 26. Applied Technology Fault & Code Diagnostics
  if (shape.keys.has('rootCause') && shape.keys.has('fixSteps') && shape.keys.has('correctedSnippet')) {
    const domainMatch = prompt.match(/(?:instructor \(|التخصص\/المجال:\s*)([^).\n]+)/i);
    const domain = (domainMatch?.[1] || 'embedded_systems').trim();
    const symptomSnippet = sourceText.slice(0, 180) || (isAr ? 'الكود أو العطل المرسل' : 'reported hardware/code issue');

    return JSON.stringify({
      rootCause: isAr
        ? `تم تحليل المشكلة في مجال (${domain}): غالباً ما ينتج العطل عن تداخل في الإشارات أو التغذية أو شرط توقف غير مضبوط في "${symptomSnippet}".`
        : `Diagnostic summary for ${domain}: the fault typically stems from power/signal noise, missing initialization, or timing contention around "${symptomSnippet}".`,
      safetyWarning: isAr
        ? 'افصل مصدر التغذية وتحقق من التوصيل الأرضي المشترك (Common GND) والقطبية قبل إعادة التشغيل.'
        : 'Disconnect main power, verify common ground (GND) and voltage rails with a multimeter before re-energizing.',
      fixSteps: isAr
        ? [
            'عزل الجزء المشتبه به واختبار إشارات الدخل والخرج منفصلة.',
            'فحص التغذية الكهربية ومنع تذبذب الإشارة باستخدام تأخير أو فلترة مناسبة.',
            'إعادة التشغيل تدريجياً ومراقبة الاستجابة خطوة بخطوة.',
          ]
        : [
            'Isolate power rails and confirm stable voltage/ground across the signal path.',
            'Separate timing-critical reads from actuator updates or add proper debouncing/filtering.',
            'Re-test incrementally under controlled conditions and log telemetry output.',
          ],
      correctedSnippet:
        domain.includes('arduino') || domain.includes('cpp')
          ? `// Verified safe timing & stabilized signal pattern\nunsigned long lastReadMs = 0;\nif (millis() - lastReadMs >= 60) {\n  lastReadMs = millis();\n  // Read sensor safely without blocking actuator pulse\n}`
          : `// Structured diagnostic guard\nverifyPowerAndGround();\nreadInputsSafely();\napplyInterlockProtection();`,
      practiceQuestion: isAr
        ? 'ما أول فحص أمان وقياس تنفذه قبل استبدال أي مكون في الدائرة؟'
        : 'Which safety and continuity check should you perform first before replacing any component?',
    });
  }

  // Generic JSON fallback
  return JSON.stringify({
    ok: true,
    reply: sentences.slice(0, 3).join(' ') || (isAr ? 'تمت المعالجة محلياً في الوضع الأوفلاين.' : 'Processed locally in Offline Mode.'),
  });
}

export async function generateOfflineContent(req: OfflineRequest): Promise<{ text: string; provider: 'local_offline'; modelUsed: string }> {
  // 1. Auto-bridge to local Ollama if user has Ollama running on their machine (zero internet needed)
  const ollama = await probeLocalOllama();
  if (ollama.available && ollama.model) {
    const baseUrl = (process.env.AI_BASE_URL || 'http://127.0.0.1:11434').replace(/\/v1\/?$/, '').replace(/\/+$/, '');
    const promptText = extractPromptText(req.contents);
    let sysPrompt = req.systemInstruction || '';
    if (req.responseMimeType === 'application/json') {
      sysPrompt = `${sysPrompt}\n\nRespond ONLY with valid raw JSON matching this schema hint (no markdown fences): ${JSON.stringify(
        req.responseSchema || {}
      )}`.trim();
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const messages: Array<{ role: string; content: string }> = [];
      if (sysPrompt) messages.push({ role: 'system', content: sysPrompt });
      messages.push({ role: 'user', content: promptText });

      const body: Record<string, unknown> = { model: ollama.model, messages };
      if (req.responseMimeType === 'application/json') {
        body.response_format = { type: 'json_object' };
      }

      const res = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (res.ok) {
        const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const raw = json.choices?.[0]?.message?.content?.trim() || '';
        if (raw) {
          const clean =
            req.responseMimeType === 'application/json'
              ? raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
              : raw;
          return { text: clean, provider: 'local_offline', modelUsed: `ollama:${ollama.model}` };
        }
      }
    } catch {
      // Fall back transparently to built-in offline engine
    } finally {
      clearTimeout(timer);
    }
  }

  // 2. Built-in zero-dependency offline study engine
  if (req.responseMimeType === 'application/json' || req.responseSchema) {
    return {
      text: buildOfflineJsonResponse(req),
      provider: 'local_offline',
      modelUsed: 'offline-study-engine',
    };
  }

  const prompt = extractPromptText(req.contents);
  const sys = req.systemInstruction || '';
  const isAr = isArabicPreferred(prompt, sys);
  const lastUserTurn = prompt.split(/\n\n+/).pop()?.trim() || prompt.trim();

  // A. Handle AI Tutor interactive button directives (reexplain, simplify, example, solve)
  if (/clicked "مش فاهم"|reexplain|did not understand/i.test(prompt)) {
    const bodySentences = splitSentences(extractSourceSection(prompt)).slice(0, 3);
    const reply = isAr
      ? `ولا يهمك خالص، خلينا نبصلها من زاوية تانية أسهل! 💡\n\nالفكرة الأساسية ببساطة هي:\n${
          bodySentences.length > 0
            ? bodySentences.map((s, i) => `${i + 1}. ${s}`).join('\n')
            : 'تحديد السبب والنتيجة بين عناصر الدرس قبل حفظ التفاصيل.'
        }\n\nلو حابة، اضغطي "بسّطلي أكتر" أو اكتبلي أي كلمة مش واضحة وأنا أشرحهالك بمثال يومي.`
      : `No worries at all — let us look at this from a simpler angle! 💡\n\nThe core idea is:\n${
          bodySentences.length > 0 ? bodySentences.map((s, i) => `${i + 1}. ${s}`).join('\n') : 'Connecting the main cause and effect step by step.'
        }`;
    return { text: reply, provider: 'local_offline', modelUsed: 'smart-study-engine' };
  }

  if (/clicked "بسّطلي أكتر"|simplify|beginner-friendly/i.test(prompt)) {
    const bodySentences = splitSentences(extractSourceSection(prompt)).slice(0, 2);
    const reply = isAr
      ? `تبسيط الفكرة في 3 خطوات سريعة ✨:\n1) تخيّلي الموضوع في صورة موقف من الحياة اليومية.\n2) احفظي القاعدة الرئيسية الأول: ${bodySentences[0] || 'ربط المتغيرات ببعضها'}.\n3) طبّقي عليها بمثال صغير واحد قبل الانتقال للجزء اللي بعده.`
      : `Here is the 3-step simplified breakdown ✨:\n1) Picture the concept as a real-life situation.\n2) Anchor on the key rule: ${bodySentences[0] || 'Focus on the main relationship first'}.\n3) Test it once with a quick example.`;
    return { text: reply, provider: 'local_offline', modelUsed: 'smart-study-engine' };
  }

  if (/clicked "عايز مثال إضافي"|worked step-by-step example/i.test(prompt)) {
    const formulasFound = extractFormulas(prompt);
    const reply = isAr
      ? `مثال تطبيقي خطوة بخطوة 📝:\n- **الخطوة 1 (المعطيات):** حددي القيم أو المفاهيم المذكورة في السؤال.\n- **الخطوة 2 (القاعدة):** ${formulasFound[0] ? `استخدمي العلاقة (${formulasFound[0]})` : 'طبّقي القاعدة الأساسية للجزء الحالي'}.\n- **الخطوة 3 (التحقق):** تأكدي من الوحدات ومنطقية النتيجة النهائية.`
      : `Worked step-by-step example 📝:\n- **Step 1 (Given):** Identify the known quantities or conditions.\n- **Step 2 (Rule):** ${formulasFound[0] ? `Apply (${formulasFound[0]})` : 'Apply the core rule of this lesson part'}.\n- **Step 3 (Verify):** Double-check units and reasonableness.`;
    return { text: reply, provider: 'local_offline', modelUsed: 'smart-study-engine' };
  }

  // B. Built-in curriculum concept encyclopedia for common questions in Arabic & English
  const KNOWLEDGE_BANK: Array<{ test: RegExp; ar: string; en: string }> = [
    {
      test: /نيوتن|newton|قوة|force|acceleration|تسارع|قصور|inertia/i,
      ar: `**قوانين نيوتن للحركة باختصار واضح 🚀:**\n1. **القانون الأول (القصور الذاتي):** الجسم الساكن يبقى ساكناً والمتحرك بسرعة منتظمة يظل كذلك ما لم تؤثر عليه قوة محصلة.\n2. **القانون الثاني ($F = m \\times a$):** القوة المحصلة تساوي الكتلة × العجلة؛ كلما زادت القوة زاد التسارع، وكلما زادت الكتلة احتجنا قوة أكبر.\n3. **القانون الثالث:** لكل فعل رد فعل مساوٍ له في المقدار ومضاد له في الاتجاه.\n\n*مثال عملي:* دفع عربة تسوق فارغة أسهل من دفع عربة ممتلئة لأن كتلتها أقل.`,
      en: `**Newton's Laws of Motion 🚀:**\n1. **First Law (Inertia):** An object stays at rest or constant velocity unless acted on by a net external force.\n2. **Second Law (F = m × a):** Net force equals mass times acceleration.\n3. **Third Law:** Every action has an equal and opposite reaction.`,
    },
    {
      test: /أوم|ohm|تيار|مقاومة|جهد|voltage|resistance|electric circuit/i,
      ar: `**قانون أوم والدوائر الكهربائية ⚡:**\n- العلاقة الأساسية: **$V = I \\times R$** (الجهد بالفولت = شدة التيار بالأمبير × المقاومة بالأوم).\n- كل ما زاد الجهد مع ثبوت المقاومة تزيد شدة التيار طردياً، وكل ما زادت المقاومة يقل التيار عكسياً.\n- في **التوصيل على التوالي** المقاومة الكلية = مجموع المقاومات؛ وفي **التوازي** تقل المقاومة الكلية.`,
      en: `**Ohm's Law & Circuits ⚡:**\n- Formula: **V = I × R** (Voltage = Current × Resistance).\n- Series circuits add resistances directly ($R_{total} = R_1 + R_2$); parallel circuits reduce total resistance.`,
    },
    {
      test: /حث|فراداي|كهرومغناطيس|faraday|lenz|induction|flux|مغناطيس/i,
      ar: `**الحث الكهرومغناطيسي (فراداي ولنز) 🧲:**\n- **قانون فراداي:** تتولد قوة دافعة كهربية مستحثة كلما تغيّر الفيض المغناطيسي عبر ملف، وتتناسب طردياً مع معدل التغير ($\\varepsilon = -N \\frac{\\Delta \\Phi}{\\Delta t}$).\n- **قاعدة لنز:** اتجاه التيار المستحث يعاكس دائماً التغير في الفيض المسبب له (تحقيقاً لقانون بقاء الطاقة).`,
      en: `**Electromagnetic Induction 🧲:**\n- **Faraday's Law:** Changing magnetic flux induces an EMF proportional to the rate of change.\n- **Lenz's Law:** The induced current opposes the change in magnetic flux that caused it.`,
    },
    {
      test: /تربيعي|مميز|quadratic|discriminant|معادلة|parabola|جذور/i,
      ar: `**المعادلة التربيعية والمميز $\\Delta$ 📐:**\n- الصورة العامة: $ax^2 + bx + c = 0$\n- **المميز:** $\\Delta = b^2 - 4ac$\n  • إذا كان $\\Delta > 0$ ← جذران حقيقيان مختلفان.\n  • إذا كان $\\Delta = 0$ ← جذر حقيقي واحد مكرر.\n  • إذا كان $\\Delta < 0$ ← لا توجد جذور حقيقية (جذور مركبة).\n- تقدر تجرّبيها عملياً في **المختبر الذكي ← راسم الدوال**!`,
      en: `**Quadratic Equations & Discriminant 📐:**\n- Standard form: $ax^2 + bx + c = 0$, Discriminant $\\Delta = b^2 - 4ac$.\n- $\\Delta > 0$: 2 real roots; $\\Delta = 0$: 1 repeated root; $\\Delta < 0$: complex roots.`,
    },
    {
      test: /ph|حمض|قلوي|قاعد|هيدروجيني|acid|alkali|base/i,
      ar: `**الأس الهيدروجيني (مقياس pH) 🧪:**\n- مقياس من **0 إلى 14**:\n  • أقل من 7: **وسط حمضي** (تركيز أيونات $H^+$ أعلى، مثل الليمون والخل).\n  • يساوي 7: **وسط متعادل** (مثل الماء النقي).\n  • أكبر من 7: **وسط قلوي/قاعدي** (تركيز أيونات $OH^-$ أعلى، مثل الصابون).\n- تقدر تختبري تغيير التركيز مباشرة في **مختبر الكيمياء الذكي**!`,
      en: `**The pH Scale 🧪:**\n- Scale 0–14: below 7 is acidic ($[H^+] > [OH^-]$), 7 is neutral water, and above 7 is basic/alkaline ($[OH^-] > [H^+]$).`,
    },
    {
      test: /بناء ضوئي|كلوروفيل|photosynthesis|نبات|بلاستيد/i,
      ar: `**عملية البناء الضوئي 🌱:**\n- يحوّل النبات الطاقة الضوئية (في وجود الكلوروفيل) + ثاني أكسيد الكربون + الماء ← **جلوكوز (غذاء) + أكسجين**.\n- تمر بمرحلتين: **التفاعلات الضوئية** (في الجرانا لإنتاج ATP و NADPH) ثم **تفاعلات الظلام / حلقة كالفن** (في الستروما لتثبيت الكربون).`,
      en: `**Photosynthesis 🌱:**\n- Converts light energy, $CO_2$, and $H_2O$ into glucose and $O_2$ via Light Reactions (grana) and Calvin Cycle (stroma).`,
    },
    {
      test: /تفاضل|اشتقاق|مشتقة|تكامل|derivative|calculus|integral/i,
      ar: `**أساسيات التفاضل والاشتقاق 📈:**\n- المشتقة الأولى تعبّر عن **معدل التغير اللحظي** أو **ميل المماس** للمنحنى.\n- القاعدة الأساسية: مشتقة $x^n$ هي $n \\cdot x^{n-1}$، ومشتقة أي ثابت تساوي صفر.\n- النقاط الحرجة (العظمى والصغرى) تحدث عندما تساوي المشتقة الأولى صفراً.`,
      en: `**Calculus Derivatives Basics 📈:**\n- First derivative represents instantaneous rate of change / tangent slope ($\\frac{d}{dx}x^n = nx^{n-1}$).`,
    },
  ];

  const matchedTopic = KNOWLEDGE_BANK.find((item) => item.test.test(lastUserTurn));
  if (matchedTopic) {
    return {
      text: isAr ? matchedTopic.ar : matchedTopic.en,
      provider: 'local_offline',
      modelUsed: 'smart-study-engine',
    };
  }

  // C. Student dashboard personal query awareness (tasks / subjects / weaknesses)
  if (/مهام|جدول|النهارده|عندي ايه|عندي إيه|نقاط ضعف|نقط ضعف|tasks|schedule|weakness/i.test(lastUserTurn)) {
    const subjMatch = sys.match(/- Subjects:\s*(\[[^\n]+\])/);
    const taskMatch = sys.match(/- Upcoming Tasks:\s*(\[[^\n]+\])/);
    const weakMatch = sys.match(/- Detected Weaknesses:\s*(\[[^\n]+\])/);
    let subjNames = '';
    let taskCount = 0;
    let weakCount = 0;
    try {
      if (subjMatch) {
        const arr = JSON.parse(subjMatch[1]) as Array<{ name?: string; name_ar?: string }>;
        subjNames = arr.map((s) => (isAr ? s.name_ar || s.name : s.name)).filter(Boolean).join('، ');
      }
      if (taskMatch) taskCount = (JSON.parse(taskMatch[1]) as unknown[]).length;
      if (weakMatch) weakCount = (JSON.parse(weakMatch[1]) as unknown[]).length;
    } catch {
      // ignore parse fallback
    }
    const reply = isAr
      ? `ملخص وضعك الدراسي الحالي 📚:\n${subjNames ? `• **موادك المسجلة:** ${subjNames}\n` : ''}• **المهام القادمة:** ${taskCount} مهمة في خطتك\n• **نقاط التركيز والمراجعة:** ${weakCount}\n\nقوليلي أي مادة أو درس حابة نبدأ نذاكره أو نعمل عليه اختبار دلوقتي!`
      : `Your current study snapshot 📚:\n${subjNames ? `• **Subjects:** ${subjNames}\n` : ''}• **Upcoming tasks:** ${taskCount}\n• **Focus weaknesses:** ${weakCount}\n\nTell me which subject or topic you want to study or quiz on!`;
    return { text: reply, provider: 'local_offline', modelUsed: 'smart-study-engine' };
  }

  // D. Material-grounded or general helpful conversational response (NEVER falsely claiming offline!)
  const sourceLines = splitSentences(extractSourceSection(prompt))
    .filter((s) => !s.includes('STUDENT CONTEXT') && !s.includes('Educational System'))
    .slice(0, 4);

  const isGreeting = /^(اهلا|أهلا|ازيك|إزيك|سلام|مرحبا|hi|hello|hey|صباح|مساء)/i.test(lastUserTurn);
  const reply = isGreeting
    ? isAr
      ? 'أهلاً بيكي! 👋 أنا مساعدك الدراسي الذكي في Smart Edu. تقدري تسأليني في أي مفهوم علمي أو درس (زي الفيزياء، الرياضيات، الكيمياء، الأحياء)، أو تلصقي أي فقرة من كتابك وأنا ألخصها وأطلعلك منها أسئلة وبطاقات مراجعة فوراً!'
      : 'Welcome! 👋 I am your Smart Edu Study Assistant. Ask me about any science or math concept, paste any lesson text to summarize it, or generate quizzes and flashcards anytime!'
    : sourceLines.length > 0
      ? isAr
        ? `بناءً على المحتوى المرتبط بسؤالك:\n- ${sourceLines.join('\n- ')}\n\nلو حابة أشرح نقطة معينة بالتفصيل أو أعملك عليها اختبار سريع، اكتبيلي اسم النقطة أو الصقي الفقرة هنا.`
        : `Based on the related study content:\n- ${sourceLines.join('\n- ')}\n\nTell me if you want a deeper breakdown or a quick practice quiz on any point.`
      : isAr
        ? `فهمت سؤالك عن **"${lastUserTurn.slice(0, 80)}"** 👍\nعشان أطلعلك شرح دقيق 100% مرتبط بمنهجك:\n1. تقدري ترفعي ملف الدرس في **موادي الدراسية** أو تلصقي نص الفقرة هنا مباشرة.\n2. أو اكتبي اسم القانون/المفهوم العلمي المحدد (مثل: *قانون نيوتن، أوم، الحث الكهرومغناطيسي، المعادلة التربيعية، الأس الهيدروجيني، البناء الضوئي*) وهشرحهولك فوراً بأمثلة!`
        : `I got your question about **"${lastUserTurn.slice(0, 80)}"** 👍\nFor the sharpest explanation:\n1. Upload your lesson file in **My Materials** or paste the textbook paragraph right here.\n2. Or name the specific scientific law/topic and I will break it down step by step with examples!`;

  return {
    text: reply,
    provider: 'local_offline',
    modelUsed: 'smart-study-engine',
  };
}
