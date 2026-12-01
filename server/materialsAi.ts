import zlib from 'zlib';
import { db } from './db.ts';
import { sanitizeText } from './validation.ts';
import {
  AINotConfiguredError,
  AIQuotaExceededError,
  AIUpstreamError,
  Type,
  classifyAiProviderError,
  generateAiContent,
  isAiConfigured,
} from './aiProvider.ts';

// Central-Directory-first ZIP reader supporting Data Descriptors (Word, Google Docs, PowerPoint exports)
function readZipEntries(buffer: Buffer): Array<{ name: string; data: Buffer }> {
  const entries: Array<{ name: string; data: Buffer }> = [];

  // 1. Locate End of Central Directory (PK\x05\x06) scanning backwards from end of file
  let eocdOffset = -1;
  const minSearch = Math.max(0, buffer.length - 65558);
  for (let i = buffer.length - 22; i >= minSearch; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset >= 0) {
    const cdSize = buffer.readUInt32LE(eocdOffset + 12);
    const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
    if (cdOffset + cdSize <= eocdOffset) {
      let ptr = cdOffset;
      while (ptr + 46 <= cdOffset + cdSize) {
        if (buffer.readUInt32LE(ptr) !== 0x02014b50) break;
        const method = buffer.readUInt16LE(ptr + 10);
        const compSize = buffer.readUInt32LE(ptr + 20);
        const nameLen = buffer.readUInt16LE(ptr + 28);
        const extraLen = buffer.readUInt16LE(ptr + 30);
        const commentLen = buffer.readUInt16LE(ptr + 32);
        const localHeaderOffset = buffer.readUInt32LE(ptr + 42);
        const name = buffer.toString('utf8', ptr + 46, ptr + 46 + nameLen);

        if (
          localHeaderOffset + 30 <= buffer.length &&
          buffer.readUInt32LE(localHeaderOffset) === 0x04034b50
        ) {
          const lNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
          const lExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
          const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
          if (compSize !== 0xffffffff && dataStart + compSize <= buffer.length) {
            const rawSlice = buffer.subarray(dataStart, dataStart + compSize);
            try {
              const data = method === 8 ? zlib.inflateRawSync(rawSlice) : rawSlice;
              entries.push({ name, data });
            } catch {
              // skip corrupt zip member
            }
          }
        }
        ptr += 46 + nameLen + extraLen + commentLen;
      }
      if (entries.length > 0) return entries;
    }
  }

  // 2. Fallback: sequential local file headers
  let offset = 0;
  while (offset + 30 < buffer.length) {
    const sig = buffer.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const method = buffer.readUInt16LE(offset + 8);
    const compSize = buffer.readUInt32LE(offset + 18);
    const nameLen = buffer.readUInt16LE(offset + 26);
    const extraLen = buffer.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = buffer.toString('utf8', nameStart, nameStart + nameLen);

    if (compSize === 0xffffffff || dataStart + compSize > buffer.length) break;
    const rawSlice = buffer.subarray(dataStart, dataStart + compSize);
    try {
      const data = method === 8 ? zlib.inflateRawSync(rawSlice) : rawSlice;
      entries.push({ name, data });
    } catch {
      // skip corrupt zip member
    }
    offset = dataStart + compSize;
  }
  return entries;
}

function stripXmlTags(xml: string): string {
  return xml
    .replace(/<w:p[^>]*>/g, '\n')
    .replace(/<a:p[^>]*>/g, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractOfficeDocumentPages(
  buffer: Buffer,
  ext: string
): Array<{ pageNumber: number; text: string }> {
  const entries = readZipEntries(buffer);
  if (ext === '.docx') {
    const docEntry = entries.find((e) => e.name === 'word/document.xml');
    if (!docEntry) return [];
    const text = stripXmlTags(docEntry.data.toString('utf8'));
    if (!text) return [];
    const pages: Array<{ pageNumber: number; text: string }> = [];
    for (let i = 0; i < text.length; i += 1400) {
      pages.push({ pageNumber: pages.length + 1, text: text.slice(i, i + 1400) });
    }
    return pages;
  }

  if (ext === '.pptx') {
    const slides = entries
      .filter((e) => /^ppt\/slides\/slide\d+\.xml$/i.test(e.name))
      .sort((a, b) => {
        const na = Number(a.name.match(/\d+/)?.[0] || 0);
        const nb = Number(b.name.match(/\d+/)?.[0] || 0);
        return na - nb;
      });
    const notesMap = new Map<number, string>();
    for (const e of entries) {
      const m = /^ppt\/notesSlides\/notesSlide(\d+)\.xml$/i.exec(e.name);
      if (m) {
        const nt = stripXmlTags(e.data.toString('utf8'));
        if (nt) notesMap.set(Number(m[1]), nt);
      }
    }
    return slides
      .map((s, idx) => {
        const slideNum = Number(s.name.match(/\d+/)?.[0] || idx + 1);
        const slideText = stripXmlTags(s.data.toString('utf8'));
        const noteText = notesMap.get(slideNum);
        const combined = noteText ? `${slideText}\n[ملاحظات الشريحة]\n${noteText}`.trim() : slideText;
        return { pageNumber: idx + 1, text: combined };
      })
      .filter((p) => p.text.length > 0);
  }
  return [];
}

function splitRawTextIntoPageChunks(clean: string): Array<{ pageNumber: number; content: string }> {
  const markerRegex = /(?:^|\n)\s*(?:\[(?:صفحة|Page)\s*(\d+)\]|(?:صفحة|Page)\s*(\d+)\s*:)/gi;
  const matches = Array.from(clean.matchAll(markerRegex));
  if (matches.length >= 2) {
    const chunks: Array<{ pageNumber: number; content: string }> = [];
    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const pageNum = Math.max(1, Number(m[1] || m[2]) || i + 1);
      const start = (m.index ?? 0) + m[0].length;
      const end = i + 1 < matches.length ? (matches[i + 1].index ?? clean.length) : clean.length;
      const body = clean.slice(start, end).trim();
      if (body) {
        chunks.push({ pageNumber: pageNum, content: body.slice(0, 4000) });
      }
    }
    if (chunks.length > 0) return chunks;
  }

  const chunks: Array<{ pageNumber: number; content: string }> = [];
  for (let i = 0; i < clean.length; i += 1200) {
    chunks.push({ pageNumber: chunks.length + 1, content: clean.slice(i, i + 1200) });
  }
  return chunks;
}

// Read the text of a normal (digital) PDF on the server, without AI. Returns [] for scanned or broken PDFs.
export async function extractPdfPages(buffer: Buffer): Promise<Array<{ pageNumber: number; text: string }>> {
  try {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: false });
    return (text as string[])
      .map((t, i) => ({ pageNumber: i + 1, text: String(t || '').replace(/\s+/g, ' ').trim() }))
      .filter((p) => p.text.length > 0);
  } catch {
    return [];
  }
}

export function isLinkOnlyMaterial(mat: {
  type?: unknown;
  content_category?: unknown;
  url?: unknown;
  raw_text?: unknown;
  title?: unknown;
}): boolean {
  const isLink = mat.type === 'link' || mat.content_category === 'link';
  if (!isLink) return false;
  const raw = String(mat.raw_text || '').trim();
  const title = String(mat.title || '').trim();
  const url = String(mat.url || '').trim();
  const stripped = raw
    .replace(url, '')
    .replace(title, '')
    .replace(/https?:\/\/\S+/gi, '')
    .trim();
  return stripped.length < 80;
}

export interface ExtractedMaterialOutput {
  extractedText: string;
  summary: string;
  chunks: Array<{ pageNumber: number; content: string }>;
  aiProcessed: boolean;
  status: 'ready' | 'failed';
  errorMessage?: string;
  aiErrorCode?: string;
}

export async function processMaterialContent(params: {
  buffer?: Buffer;
  mimeType?: string;
  ext?: string;
  rawText?: string;
  url?: string;
  title: string;
  language: 'en' | 'ar';
}): Promise<ExtractedMaterialOutput> {
  const langName = params.language === 'ar' ? 'Egyptian Arabic (العربية البسيطة)' : 'English';

  // 1. Direct text / notes / txt / md / csv
  if (params.rawText && params.rawText.trim()) {
    const clean = params.rawText.trim();
    const chunks = splitRawTextIntoPageChunks(clean);
    if (!isAiConfigured()) {
      return {
        extractedText: clean,
        summary: clean.slice(0, 260),
        chunks,
        aiProcessed: false,
        status: 'ready',
      };
    }
    try {
      const res = await generateAiContent({
        cacheTtlSeconds: 86400,
        contents: `لخص المادة التعليمية التالية بعنوان "${params.title}" في جملتين أو 3 جمل واضحة ومفيدة بـ ${langName}:\n\n${clean.slice(0, 12000)}`,
      });
      return {
        extractedText: clean,
        summary: (res.text || clean.slice(0, 260)).trim(),
        chunks,
        aiProcessed: true,
        status: 'ready',
      };
    } catch {
      return {
        extractedText: clean,
        summary: clean.slice(0, 260),
        chunks,
        aiProcessed: false,
        status: 'ready',
      };
    }
  }

  // 2. Reject legacy binary .doc / .ppt explicitly with actionable guidance
  if (
    params.ext === '.doc' ||
    params.ext === '.ppt' ||
    params.mimeType === 'application/msword' ||
    params.mimeType === 'application/vnd.ms-powerpoint'
  ) {
    const legacyMsg =
      params.language === 'ar'
        ? 'صيغ .doc و .ppt القديمة غير مدعومة لاستخراج النصوص. احفظ الملف بصيغة .docx أو .pptx أو .pdf ثم أعد رفعه.'
        : 'Legacy .doc and .ppt binary formats are not supported. Save the file as .docx, .pptx, or .pdf and upload again.';
    return {
      extractedText: '',
      summary: legacyMsg,
      chunks: [],
      aiProcessed: false,
      status: 'failed',
      errorMessage: legacyMsg,
    };
  }

  // 2b. Office XML (.docx / .pptx)
  if (params.buffer && (params.ext === '.docx' || params.ext === '.pptx')) {
    const pages = extractOfficeDocumentPages(params.buffer, params.ext);
    const combined = pages.map((p) => `[صفحة/شريحة ${p.pageNumber}]\n${p.text}`).join('\n\n');
    if (combined) {
      let summary = combined.slice(0, 260);
      let aiProcessed = false;
      if (isAiConfigured()) {
        try {
          const res = await generateAiContent({
            contents: `لخص محتوى الملف "${params.title}" في 2-3 جمل واضحة بـ ${langName}:\n\n${combined.slice(0, 12000)}`,
          });
          summary = (res.text || summary).trim();
          aiProcessed = true;
        } catch {
          // keep clean fallback summary
        }
      }
      return {
        extractedText: combined,
        summary,
        chunks: pages.map((p) => ({ pageNumber: p.pageNumber, content: p.text })),
        aiProcessed,
        status: 'ready',
      };
    }
  }

  // 3. Audio Lectures (.mp3, .wav, .m4a, .ogg) -> Gemini transcription & summary
  if (
    params.buffer &&
    (params.mimeType?.startsWith('audio/') || ['.mp3', '.wav', '.m4a', '.ogg'].includes((params.ext || '').toLowerCase()))
  ) {
    if (!isAiConfigured()) {
      const msg =
        params.language === 'ar'
          ? 'تم حفظ التسجيل الصوتي، ويمكنك تشغيله مباشرة، بينما تفريغ الصوت لنص يحتاج تفعيل خدمة الذكاء الاصطناعي.'
          : 'Audio saved and playable directly; AI transcription requires the server AI service.';
      return {
        extractedText: `ملف صوتي: ${params.title}`,
        summary: msg,
        chunks: [{ pageNumber: 1, content: `تسجيل صوتي محفوظ: ${params.title}` }],
        aiProcessed: false,
        status: 'ready',
      };
    }
    try {
      const audioMime =
        params.mimeType && params.mimeType.startsWith('audio/')
          ? params.mimeType
          : params.ext === '.wav'
            ? 'audio/wav'
            : params.ext === '.m4a'
              ? 'audio/mp4'
              : params.ext === '.ogg'
                ? 'audio/ogg'
                : 'audio/mpeg';
      const base64 = params.buffer.toString('base64');
      const res = await generateAiContent({
        modelOverride: 'gemini-3.5-transcribe',
        timeoutMs: 36_000,
        contents: {
          parts: [
            { inlineData: { mimeType: audioMime, data: base64 } },
            {
              text:
                params.language === 'ar'
                  ? `فرّغ هذا التسجيل الصوتي الدراسي بعنوان "${params.title}" بدقة كاملة مع الحفاظ على اللغة الأصلية للمصطلحات العلمية، ثم اكتب ملخصاً من 2-3 جمل بـ ${langName}. أرجع JSON فقط فيه summary و transcript.`
                  : `Transcribe this educational audio recording titled "${params.title}" accurately, and provide a concise 2-3 sentence summary in ${langName}. Return JSON with summary and transcript.`,
            },
          ],
        },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            transcript: { type: Type.STRING },
          },
          required: ['summary', 'transcript'],
        },
      });
      const parsed = JSON.parse((res.text || '{}').trim()) as { summary?: string; transcript?: string };
      const transcript = sanitizeText(parsed.transcript, 36000);
      const summary = sanitizeText(parsed.summary, 1000) || transcript.slice(0, 260);
      if (transcript) {
        return {
          extractedText: transcript,
          summary,
          chunks: splitRawTextIntoPageChunks(transcript),
          aiProcessed: true,
          status: 'ready',
        };
      }
    } catch {
      // Keep audio playable in library even if transcription fails transiently
    }
    return {
      extractedText: `تسجيل صوتي: ${params.title}`,
      summary:
        params.language === 'ar'
          ? `ملف صوتي محفوظ للاستماع والمراجعة: ${params.title}`
          : `Saved study audio recording: ${params.title}`,
      chunks: [{ pageNumber: 1, content: `تسجيل صوتي: ${params.title}` }],
      aiProcessed: false,
      status: 'ready',
    };
  }

  // 3b. Videos -> metadata ready (optional URL/title context)
  if (params.mimeType?.startsWith('video/')) {
    return {
      extractedText: `فيديو دراسي: ${params.title}`,
      summary: `ملف فيديو محفوظ للمذاكرة: ${params.title}`,
      chunks: [{ pageNumber: 1, content: `فيديو دراسي: ${params.title}` }],
      aiProcessed: false,
      status: 'ready',
    };
  }

  // 3c. Digital PDFs: read the text locally first, so the summary works even when AI is slow or unavailable
  if (params.buffer && (params.ext === '.pdf' || params.mimeType === 'application/pdf')) {
    const pages = await extractPdfPages(params.buffer);
    const combined = pages.map((p) => `[صفحة ${p.pageNumber}]\n${p.text}`).join('\n\n');
    if (combined.replace(/\[[^\]]*\]/g, '').trim().length >= 30) {
      let summary = pages.map((p) => p.text).join(' ').slice(0, 260);
      let aiProcessed = false;
      if (isAiConfigured()) {
        try {
          const res = await generateAiContent({
            contents: `لخص محتوى الملف "${params.title}" في 2-3 جمل واضحة بـ ${langName}:\n\n${combined.slice(0, 12000)}`,
          });
          summary = (res.text || summary).trim();
          aiProcessed = true;
        } catch {
          // keep the plain-text summary when AI is unavailable
        }
      }
      return {
        extractedText: combined,
        summary,
        chunks: pages.map((p) => ({ pageNumber: p.pageNumber, content: p.text.slice(0, 4000) })),
        aiProcessed,
        status: 'ready',
      };
    }
  }

  // 4. PDF or Image -> Gemini multimodal extraction (honest failure when unavailable or unreadable)
  if (params.buffer && params.mimeType) {
    if (!isAiConfigured()) {
      const msg =
        params.language === 'ar'
          ? 'تم حفظ الملف في مكتبتك، لكن استخراج النص من ملفات PDF والصور يحتاج تفعيل خدمة الذكاء الاصطناعي على الخادم.'
          : 'File saved, but text extraction for PDF/image files requires the server AI service to be configured.';
      return {
        extractedText: '',
        summary: msg,
        chunks: [],
        aiProcessed: false,
        status: 'failed',
        errorMessage: msg,
        aiErrorCode: 'AI_NOT_CONFIGURED',
      };
    }
    try {
      const base64 = params.buffer.toString('base64');
      const res = await generateAiContent({
        timeoutMs: 32_000,
        contents: {
          parts: [
            { inlineData: { mimeType: params.mimeType, data: base64 } },
            {
              text: `اقرأ الملف التعليمي "${params.title}" واستخرج كل النصوص والمفاهيم والقوانين بدقة مع تقسيم الصفحات إن أمكن. أرجع JSON يحتوي على:
- "summary": ملخص واضح في 2-3 جمل بـ ${langName}
- "pages": مصفوفة كائنات فيها { "pageNumber": 1, "text": "..." }`,
            },
          ],
        },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            pages: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  pageNumber: { type: Type.NUMBER },
                  text: { type: Type.STRING },
                },
                required: ['pageNumber', 'text'],
              },
            },
          },
          required: ['summary', 'pages'],
        },
      });
      const parsed = JSON.parse((res.text || '{}').trim()) as {
        summary?: string;
        pages?: Array<{ pageNumber?: number; text?: string }>;
      };
      const pages = Array.isArray(parsed.pages) && parsed.pages.length > 0
        ? parsed.pages
            .map((p, idx) => ({
              pageNumber: Math.max(1, Number(p.pageNumber) || idx + 1),
              content: sanitizeText(p.text, 8000),
            }))
            .filter((p) => p.content.length > 0)
        : [];
      const summaryText = sanitizeText(parsed.summary, 1000);
      const extractedText = pages.map((p) => `[صفحة ${p.pageNumber}]\n${p.content}`).join('\n\n');
      if (pages.length === 0 && !extractedText.trim()) {
        const emptyMsg =
          params.language === 'ar'
            ? 'تعذّر قراءة نص واضح من الملف. يمكنك إعادة المعالجة أو رفع نسخة أوضح.'
            : 'No readable text could be extracted from this file. Please reprocess or upload a clearer version.';
        return {
          extractedText: '',
          summary: emptyMsg,
          chunks: [],
          aiProcessed: false,
          status: 'failed',
          errorMessage: emptyMsg,
        };
      }
      const finalChunks: Array<{ pageNumber: number; content: string }> =
        pages.length > 0
          ? pages
          : Array.from({ length: Math.max(1, Math.ceil(extractedText.length / 1200)) }, (_, idx) => ({
              pageNumber: idx + 1,
              content: extractedText.slice(idx * 1200, (idx + 1) * 1200),
            })).filter((c) => c.content.trim().length > 0);
      return {
        extractedText: extractedText || summaryText,
        summary: summaryText || extractedText.slice(0, 260),
        chunks: finalChunks,
        aiProcessed: true,
        status: 'ready',
      };
    } catch (err) {
      const classified = classifyAiProviderError(err);
      const errMsg = classified instanceof Error ? classified.message : 'Extraction failed';
      const aiErrorCode =
        classified instanceof AINotConfiguredError
          ? 'AI_NOT_CONFIGURED'
          : classified instanceof AIQuotaExceededError
            ? 'AI_QUOTA_EXCEEDED'
            : 'AI_UNAVAILABLE';
      return {
        extractedText: '',
        summary:
          params.language === 'ar'
            ? 'تم حفظ الملف، لكن تعذّر استخراج النص تلقائياً. يمكنك إعادة المعالجة أو عرض الملف مباشرة.'
            : 'File saved, but automatic text extraction failed. You can retry processing or view the file directly.',
        chunks: [],
        aiProcessed: false,
        status: 'failed',
        errorMessage: errMsg,
        aiErrorCode,
      };
    }
  }

  return {
    extractedText: params.url ? `${params.title}\n${params.url}` : params.title,
    summary: params.url ? `مرجع إلكتروني: ${params.url}` : '',
    chunks: [{ pageNumber: 1, content: params.url ? `${params.title} (${params.url})` : params.title }],
    aiProcessed: false,
    status: 'ready',
  };
}

export type MaterialAiAction =
  | 'summarize_full'
  | 'summarize_page'
  | 'explain_concept'
  | 'key_ideas'
  | 'glossary'
  | 'flashcards'
  | 'practice_questions'
  | 'revision_sheet'
  | 'compare'
  | 'summarize_unit'
  | 'locate_info'
  | 'ask_question'
  | 'smart_organize';

export async function runMaterialAssistantAction(params: {
  userId: number;
  materialId?: number;
  compareMaterialId?: number;
  unitId?: number;
  action: MaterialAiAction;
  question?: string;
  pageNumber?: number;
  selectedText?: string;
  language: 'en' | 'ar';
}): Promise<{
  title: string;
  content: string;
  citations: string[];
  structured?: Record<string, unknown>;
  notFoundInMaterial?: boolean;
}> {
  const isAr = params.language === 'ar';
  const langInstruction = isAr
    ? 'استخدم اللغة العربية المصرية البسيطة والواضحة والمناسبة للطلاب.'
    : 'Use clear, concise student-friendly English.';

  let sourceLabel = '';
  let sourceText = '';
  const citations: string[] = [];

  if (params.action === 'summarize_unit' && params.unitId) {
    const unit = db
      .prepare('SELECT id, title FROM material_units WHERE id = ? AND user_id = ?')
      .get(params.unitId, params.userId) as { id: number; title: string } | undefined;
    if (!unit) throw new Error('Unit not found');
    const unitMats = db
      .prepare('SELECT id, title, raw_text, summary FROM materials WHERE unit_id = ? AND user_id = ? AND is_deleted = 0')
      .all(params.unitId, params.userId) as Array<{ id: number; title: string; raw_text: string; summary: string }>;
    sourceLabel = unit.title;
    sourceText = unitMats
      .map((m) => `### ملف: ${m.title}\n${m.raw_text || m.summary}`)
      .join('\n\n')
      .slice(0, 24000);
    unitMats.forEach((m) => citations.push(m.title));
  } else if (params.materialId) {
    const mat = db
      .prepare('SELECT * FROM materials WHERE id = ? AND user_id = ? AND is_deleted = 0')
      .get(params.materialId, params.userId) as Record<string, unknown> | undefined;
    if (!mat) throw new Error('Material not found');

    if (params.action !== 'smart_organize' && isLinkOnlyMaterial(mat)) {
      return {
        title: isAr ? 'الرابط لا يحتوي على نص مستخرج بعد' : 'Link Has No Extracted Text Yet',
        content: isAr
          ? 'هذا العنصر عبارة عن رابط خارجي فقط بدون نص درس محفوظ. أضف ملاحظاتك أو ملخص الدرس على العنصر أو ارفع ملف PDF / Word عشان الذكاء الاصطناعي يقدر يلخصه أو يجاوب بدقة بدون تخمين.'
          : 'This item is an external link without saved lesson text. Add study notes on it or upload the PDF/Word file so AI can summarize and answer accurately without guessing.',
        citations: [String(mat.title)],
        notFoundInMaterial: true,
      };
    }

    const chunks = db
      .prepare('SELECT page_number, content FROM material_chunks WHERE material_id = ? AND user_id = ? ORDER BY page_number ASC, chunk_index ASC')
      .all(params.materialId, params.userId) as Array<{ page_number: number; content: string }>;

    sourceLabel = String(mat.title);
    if (params.action === 'summarize_page' && params.pageNumber) {
      const pageChunks = chunks.filter((c) => c.page_number === params.pageNumber);
      sourceText =
        pageChunks.length > 0
          ? `[صفحة ${params.pageNumber}]\n${pageChunks.map((c) => c.content).join('\n')}`
          : String(mat.raw_text || mat.summary || mat.title);
      citations.push(`${mat.title} — صفحة ${params.pageNumber}`);
    } else {
      sourceText = chunks.length > 0
        ? chunks.map((c) => `[صفحة ${c.page_number}]\n${c.content}`).join('\n\n')
        : String(mat.raw_text || mat.summary || mat.title);
      citations.push(String(mat.title));
    }

    if (params.action === 'compare' && params.compareMaterialId) {
      const mat2 = db
        .prepare('SELECT * FROM materials WHERE id = ? AND user_id = ? AND is_deleted = 0')
        .get(params.compareMaterialId, params.userId) as Record<string, unknown> | undefined;
      if (mat2) {
        const chunks2 = db
          .prepare('SELECT page_number, content FROM material_chunks WHERE material_id = ? AND user_id = ? ORDER BY page_number ASC')
          .all(params.compareMaterialId, params.userId) as Array<{ page_number: number; content: string }>;
        const text2 = chunks2.length > 0
          ? chunks2.map((c) => `[صفحة ${c.page_number}]\n${c.content}`).join('\n\n')
          : String(mat2.raw_text || mat2.summary || mat2.title);
        sourceText = `=== الملف الأول: ${mat.title} ===\n${sourceText.slice(0, 11000)}\n\n=== الملف الثاني: ${mat2.title} ===\n${text2.slice(0, 11000)}`;
        citations.push(String(mat2.title));
      }
    }
  }

  // Smart Organize suggestion
  if (params.action === 'smart_organize' && params.materialId) {
    const mat = db
      .prepare('SELECT id, title, subject_id, summary, raw_text FROM materials WHERE id = ? AND user_id = ?')
      .get(params.materialId, params.userId) as Record<string, unknown> | undefined;
    const units = mat?.subject_id
      ? db.prepare('SELECT id, title, node_type FROM material_units WHERE subject_id = ? AND user_id = ?').all(mat.subject_id, params.userId)
      : [];
    const folders = mat?.subject_id
      ? db.prepare('SELECT id, name FROM material_folders WHERE subject_id = ? AND user_id = ? AND is_deleted = 0').all(mat.subject_id, params.userId)
      : [];
    const tags = db.prepare('SELECT id, name FROM tags WHERE user_id = ?').all(params.userId);

    const res = await generateAiContent({
      contents: `حلل الملف التعليمي التالي واقترح أفضل تنظيم له (مع التنبيه أن هذا اقتراح يحتاج موافقة الطالب):
عنوان الملف: ${mat?.title}
ملخص/محتوى: ${String(mat?.raw_text || mat?.summary || '').slice(0, 6000)}
الوحدات المتاحة في المادة: ${JSON.stringify(units)}
المجلدات المتاحة: ${JSON.stringify(folders)}
الوسوم المتاحة: ${JSON.stringify(tags)}

${langInstruction}`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          reason: { type: Type.STRING },
          suggestedUnitTitle: { type: Type.STRING },
          existingUnitId: { type: Type.NUMBER },
          suggestedFolderName: { type: Type.STRING },
          existingFolderId: { type: Type.NUMBER },
          suggestedCategory: { type: Type.STRING },
          suggestedTags: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['reason', 'suggestedCategory', 'suggestedTags'],
      },
    });
    const parsed = JSON.parse((res.text || '{}').trim()) as Record<string, unknown>;
    return {
      title: isAr ? 'اقتراح تنظيم ذكي للملف' : 'Smart Organization Proposal',
      content: String(parsed.reason || ''),
      citations,
      structured: parsed,
    };
  }

  // Flashcards structured output
  if (params.action === 'flashcards') {
    const res = await generateAiContent({
      contents: `استخرج 6 بطاقات مراجعة (Flashcards) مبنية حصرياً على محتوى الملف "${sourceLabel}". اذكر رقم الصفحة أو القسم في citation لكل بطاقة. ${langInstruction}\n\nالمحتوى:\n${sourceText.slice(0, 16000)}`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          cards: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                front: { type: Type.STRING },
                back: { type: Type.STRING },
                citation: { type: Type.STRING },
              },
              required: ['front', 'back'],
            },
          },
        },
        required: ['cards'],
      },
    });
    const parsed = JSON.parse((res.text || '{"cards":[]}').trim()) as {
      cards: Array<{ front: string; back: string; citation?: string }>;
    };
    const formatted = parsed.cards
      .map((c, idx) => `${idx + 1}. **س: ${c.front}**\n   ج: ${c.back}${c.citation ? ` _(${c.citation})_` : ''}`)
      .join('\n\n');
    return {
      title: isAr ? `بطاقات مراجعة: ${sourceLabel}` : `Flashcards: ${sourceLabel}`,
      content: formatted,
      citations,
      structured: { cards: parsed.cards },
    };
  }

  const actionInstructions: Record<string, string> = {
    summarize_full: `اعمل تلخيص منظم وواضح للملف كامل ("${sourceLabel}") بالنقاط الأساسية والقوانين مع ذكر رقم الصفحة/الجزء.`,
    summarize_page: `لخّص الصفحة رقم ${params.pageNumber || 1} من الملف "${sourceLabel}" ببساطة ووضوح.`,
    explain_concept: `اشرح المفهوم أو الجزء ده بأسلوب مبسط جداً مع مثال توضيحي من داخل الملف فقط: "${params.selectedText || params.question || ''}".`,
    key_ideas: `استخرج أهم الأفكار الرئيسية في الملف "${sourceLabel}" على هيئة نقاط مرتبة مع ذكر أرقام الصفحات.`,
    glossary: `استخرج كل المصطلحات والتعريفات المهمة الموجودة في الملف "${sourceLabel}" مع تعريف كل مصطلح حسب النص.`,
    practice_questions: `اعمل 5 أسئلة تدريبية متنوعة مع الحل النموذجي والشرح مبنية حصرياً على محتوى "${sourceLabel}".`,
    revision_sheet: `اعمل ورقة مراجعة نهائية شاملة ومنسقة (عناوين، قوانين، نقاط مهمة، تنبيهات امتحان) من محتوى "${sourceLabel}".`,
    compare: `قارن بين الملفين المرفقين من حيث الأفكار المشتركة، الاختلافات، والنقاط المكملة لبعضها بدقة.`,
    summarize_unit: `لخّص الوحدة الكاملة "${sourceLabel}" وادمج أهم المفاهيم والقوانين بين كل ملفاتها.`,
    locate_info: `دور داخل محتوى "${sourceLabel}" عن المعلومة: "${params.question || ''}". قول للطالب بالضبط موجودة في أي صفحة/جزء واقتبس الجملة الدالة. لو مش موجودة في الملف وضّح ده صراحة.`,
    ask_question: `أجب على سؤال الطالب: "${params.question || ''}". اعتمد فقط على محتوى الملف المرفق. لو المعلومة مش موجودة في الملف لازم توضح صراحة إن الإجابة مش موجودة داخل الملف.`,
  };

  const res = await generateAiContent({
    cacheTtlSeconds: 3600,
    contents: `${actionInstructions[params.action] || actionInstructions.ask_question}

قواعد صارمة:
1. التزم فقط بالمحتوى الموجود في الملف المرفق أدناه، ولا تخترع معلومات من خارج الملف.
2. اذكر المصدر (اسم الملف ورقم الصفحة أو الجزء) في إجابتك.
3. إذا لم تجد الإجابة داخل الملف، وضّح للطالب بصراحة إن المعلومة غير موجودة في الملف واذكر set notFoundInMaterial=true.
4. ${langInstruction}

المحتوى المرجعي:
${sourceText.slice(0, 20000)}`,
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        content: { type: Type.STRING },
        citations: { type: Type.ARRAY, items: { type: Type.STRING } },
        notFoundInMaterial: { type: Type.BOOLEAN },
      },
      required: ['title', 'content'],
    },
  });

  const parsed = JSON.parse((res.text || '{}').trim()) as {
    title?: string;
    content?: string;
    citations?: string[];
    notFoundInMaterial?: boolean;
  };

  if (!(parsed.content || '').trim()) {
    throw new AIUpstreamError(
      'The AI returned an empty answer. Please try again.',
      'الذكاء الاصطناعي رجّع رد فاضي. حاول مرة تانية.'
    );
  }

  return {
    title: sanitizeText(parsed.title, 200) || sourceLabel,
    content: (parsed.content || '').trim(),
    citations: Array.isArray(parsed.citations) && parsed.citations.length > 0 ? parsed.citations : citations,
    notFoundInMaterial: Boolean(parsed.notFoundInMaterial),
  };
}
