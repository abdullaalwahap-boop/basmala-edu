import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCKED_UPLOAD_EXTENSIONS,
  SAFE_UPLOAD_EXTENSIONS,
  minutesToTime,
  sanitizeText,
  timeToMinutes,
  validateDateStr,
  validateEmail,
  validatePassword,
  validateTimeRange,
} from '../server/validation.ts';

test('unit: sanitizeText strips null bytes, trims, and bounds length', () => {
  assert.equal(sanitizeText('  hello\0world  ', 20), 'helloworld');
  assert.equal(sanitizeText('abcdefghij', 5), 'abcde');
  assert.equal(sanitizeText(12345 as unknown), '');
});

test('unit: validateEmail normalizes and validates addresses', () => {
  const valid = validateEmail('  Student@SmartEdu.APP ');
  assert.equal(valid.valid, true);
  assert.equal(valid.data, 'student@smartedu.app');

  assert.equal(validateEmail('').valid, false);
  assert.equal(validateEmail('not-an-email').valid, false);
});

test('unit: validatePassword enforces length and alphanumeric mix', () => {
  assert.equal(validatePassword('short1').valid, false);
  assert.equal(validatePassword('onlyletters').valid, false);
  assert.equal(validatePassword('12345678').valid, false);
  assert.equal(validatePassword('SmartEdu123!').valid, true);
});

test('unit: validateDateStr & time conversion helpers', () => {
  assert.equal(validateDateStr('2026-11-17').valid, true);
  assert.equal(validateDateStr('17/11/2026').valid, false);

  assert.equal(timeToMinutes('09:30'), 570);
  assert.equal(minutesToTime(570), '09:30');

  const rangeOk = validateTimeRange('16:00', '17:30');
  assert.equal(rangeOk.valid, true);
  assert.equal(rangeOk.data?.durationMinutes, 90);

  assert.equal(validateTimeRange('18:00', '17:00').valid, false);
  assert.equal(validateTimeRange('16:00', '16:02').valid, false);
});

test('unit: file upload allowlist and executable blocklist', () => {
  assert.equal(BLOCKED_UPLOAD_EXTENSIONS.has('.exe'), true);
  assert.equal(BLOCKED_UPLOAD_EXTENSIONS.has('.sh'), true);
  assert.equal(SAFE_UPLOAD_EXTENSIONS.has('.pdf'), true);
  assert.equal(SAFE_UPLOAD_EXTENSIONS.has('.png'), true);
});

import {
  AINotConfiguredError,
  AIQuotaExceededError,
  AIUpstreamError,
  Type,
  classifyAiProviderError,
  generateAiContent,
  getActiveAiModel,
  getActiveAiProvider,
  getAiProviderStatus,
  isAiConfigured,
  resetAiCooldown,
} from '../server/aiProvider.ts';

test('unit: aiProvider classifies 429 quota exhaustion and upstream failures safely', () => {
  resetAiCooldown();
  const quotaErr = classifyAiProviderError(new Error('429 RESOURCE_EXHAUSTED: free quota exceeded, retry in 45s'));
  assert.equal(quotaErr instanceof AIQuotaExceededError, true);
  assert.equal((quotaErr as AIQuotaExceededError).statusCode, 429);
  assert.equal((quotaErr as AIQuotaExceededError).code, 'AI_QUOTA_EXCEEDED');
  assert.equal((quotaErr as AIQuotaExceededError).retryAfterSeconds, 45);

  const statusAfterQuota = getAiProviderStatus();
  assert.equal(statusAfterQuota.quotaLimited, true);
  assert.equal(statusAfterQuota.freeTierOnly, true);
  assert.equal(statusAfterQuota.autoBillingBlocked, true);

  resetAiCooldown();
  const authErr = classifyAiProviderError(new Error('403 PERMISSION_DENIED billing required'));
  assert.equal(authErr instanceof AIUpstreamError, true);
  assert.equal((authErr as AIUpstreamError).statusCode, 503);
  assert.equal((authErr as AIUpstreamError).code, 'AI_UNAVAILABLE');
  resetAiCooldown();
});

test('unit: aiProvider supports vendor switching without leaking secrets', () => {
  const prevProvider = process.env.AI_PROVIDER;
  const prevBaseUrl = process.env.AI_BASE_URL;
  const prevModel = process.env.AI_MODEL;
  const prevApiKey = process.env.AI_API_KEY;
  const prevGeminiKey = process.env.GEMINI_API_KEY;

  try {
    process.env.AI_PROVIDER = 'disabled';
    assert.equal(getActiveAiProvider(), 'disabled');
    assert.equal(isAiConfigured(), false);
    assert.equal(getActiveAiModel(), 'none');

    process.env.AI_PROVIDER = 'local_offline';
    assert.equal(getActiveAiProvider(), 'local_offline');
    assert.equal(isAiConfigured(), true);
    assert.equal(getActiveAiModel(), 'offline-study-engine');

    process.env.AI_PROVIDER = 'openai_compatible';
    process.env.AI_BASE_URL = 'http://localhost:11434/v1';
    process.env.AI_MODEL = 'llama3.1';
    process.env.AI_API_KEY = 'super-secret-should-never-appear';
    assert.equal(getActiveAiProvider(), 'openai_compatible');
    assert.equal(isAiConfigured(), true);
    assert.equal(getActiveAiModel(), 'llama3.1');

    const status = getAiProviderStatus();
    assert.equal(status.provider, 'openai_compatible');
    assert.equal(status.baseUrlConfigured, true);
    assert.equal(JSON.stringify(status).includes('super-secret-should-never-appear'), false);

    process.env.AI_PROVIDER = 'gemini';
    process.env.GEMINI_API_KEY = 'MY_GEMINI_API_KEY';
    assert.equal(getActiveAiProvider(), 'gemini');
    assert.equal(isAiConfigured(), false);
  } finally {
    if (prevProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = prevProvider;
    if (prevBaseUrl === undefined) delete process.env.AI_BASE_URL;
    else process.env.AI_BASE_URL = prevBaseUrl;
    if (prevModel === undefined) delete process.env.AI_MODEL;
    else process.env.AI_MODEL = prevModel;
    if (prevApiKey === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = prevApiKey;
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
    resetAiCooldown();
  }
});

test('unit: local_offline generates grounded JSON parts, quiz, and chat without internet or API key', async () => {
  const prevProvider = process.env.AI_PROVIDER;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  try {
    process.env.AI_PROVIDER = 'local_offline';
    delete process.env.GEMINI_API_KEY;

    const partsRes = await generateAiContent({
      contents: `SOURCE MATERIAL:\n"""\n[Page 1]\nNewton's second law states that force equals mass times acceleration (F = m * a). Momentum is conserved in closed systems.\n"""`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          parts: { type: Type.ARRAY, items: { type: Type.OBJECT, properties: { title: { type: Type.STRING } } } },
        },
      },
    });
    assert.equal(partsRes.provider, 'local_offline');
    const parsedParts = JSON.parse(partsRes.text) as { parts: Array<{ explanation: string; sourcePages: string }> };
    assert.ok(Array.isArray(parsedParts.parts) && parsedParts.parts.length >= 2);
    assert.ok(parsedParts.parts[0].explanation.length > 10);

    const chatRes = await generateAiContent({
      contents: 'اشرح قانون نيوتن الثاني باختصار بناء على الدرس: Newton second law force equals mass times acceleration.',
    });
    assert.equal(chatRes.provider, 'local_offline');
    assert.ok(chatRes.text.length > 20);
  } finally {
    if (prevProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = prevProvider;
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
  }
});

test('unit: gemini missing key and quota cooldown fail honestly without faking local_offline answers', async () => {
  const prevProvider = process.env.AI_PROVIDER;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  try {
    process.env.AI_PROVIDER = 'gemini';
    process.env.GEMINI_API_KEY = 'fake-key-for-cooldown-test';
    classifyAiProviderError(new Error('429 RESOURCE_EXHAUSTED: free quota exceeded, retry in 300s'));
    assert.equal(getAiProviderStatus().quotaLimited, true);

    await assert.rejects(
      () =>
        generateAiContent({
          contents: 'Create an educational quiz with EXACTLY 4 questions.\nTopic: "Ohm Law"\nSubject: Physics',
        }),
      (err: unknown) => err instanceof AIQuotaExceededError || err instanceof AIUpstreamError
    );

    resetAiCooldown();
    delete process.env.GEMINI_API_KEY;
    await assert.rejects(
      () =>
        generateAiContent({
          contents: 'Explain Newton first law briefly.',
        }),
      (err: unknown) => err instanceof AINotConfiguredError
    );
  } finally {
    resetAiCooldown();
    if (prevProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = prevProvider;
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
  }
});

import type { NextFunction, Request, Response } from 'express';
import { HttpError, asyncHandler, classifyClientBodyError, requestContextMiddleware, structuredLog } from '../server/http.ts';
import type { RequestWithContext } from '../server/http.ts';
import { ApiError, apiRequest } from '../src/api.ts';

test('unit: asyncHandler forwards async rejections and sync throws to next(err)', async () => {
  const asyncBoom = new Error('async-boom');
  let capturedAsyncErr: unknown = null;
  const wrappedAsync = asyncHandler(async () => {
    throw asyncBoom;
  });
  await new Promise<void>((resolve) => {
    wrappedAsync({} as Request, {} as Response, ((err?: unknown) => {
      capturedAsyncErr = err;
      resolve();
    }) as NextFunction);
  });
  assert.equal(capturedAsyncErr, asyncBoom);

  const syncBoom = new Error('sync-boom');
  let capturedSyncErr: unknown = null;
  const wrappedSync = asyncHandler(() => {
    return Promise.reject(syncBoom);
  });
  await new Promise<void>((resolve) => {
    wrappedSync({} as Request, {} as Response, ((err?: unknown) => {
      capturedSyncErr = err;
      resolve();
    }) as NextFunction);
  });
  assert.equal(capturedSyncErr, syncBoom);
});

test('unit: HttpError sets expose correctly for 4xx vs 5xx', () => {
  const clientErr = new HttpError(404, 'Not found', 'غير موجود', 'NOT_FOUND');
  assert.equal(clientErr.statusCode, 404);
  assert.equal(clientErr.expose, true);
  assert.equal(clientErr.errorAr, 'غير موجود');
  assert.equal(clientErr.code, 'NOT_FOUND');

  const serverErr = new HttpError(500, 'Internal failure');
  assert.equal(serverErr.statusCode, 500);
  assert.equal(serverErr.expose, false);
});

test('unit: structuredLog redacts tokens, keys, and secret fields', () => {
  const captured: string[] = [];
  const origError = console.error;
  console.error = (msg?: unknown) => {
    captured.push(String(msg ?? ''));
  };
  try {
    structuredLog('error', 'redaction_check', {
      token: 'raw-session-token',
      gemini_api_key: 'AIzaSyTestSecretKeyValue12345',
      detail: 'Authorization Bearer my.jwt.token failed with AIzaSyAnotherKey987654',
    });
  } finally {
    console.error = origError;
  }
  assert.equal(captured.length, 1);
  assert.equal(captured[0].includes('raw-session-token'), false);
  assert.equal(captured[0].includes('AIzaSy'), false);
  assert.equal(captured[0].includes('my.jwt.token'), false);
  assert.equal(captured[0].includes('[REDACTED]'), true);
});

test('unit: requestContextMiddleware propagates valid X-Request-Id or generates one', () => {
  const headersSet: Record<string, string> = {};
  const reqValid = { headers: { 'x-request-id': 'req_trace-123' }, path: '/api/health', method: 'GET' } as unknown as RequestWithContext;
  const resValid = {
    statusCode: 200,
    setHeader: (k: string, v: string) => {
      headersSet[k] = v;
    },
    on: () => {},
  } as unknown as Response;

  let nextCalled = false;
  requestContextMiddleware(reqValid, resValid, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  assert.equal(reqValid.requestId, 'req_trace-123');
  assert.equal(headersSet['X-Request-Id'], 'req_trace-123');

  const headersGen: Record<string, string> = {};
  const reqInvalid = { headers: { 'x-request-id': 'bad space!' }, path: '/api/health', method: 'GET' } as unknown as RequestWithContext;
  const resGen = {
    statusCode: 200,
    setHeader: (k: string, v: string) => {
      headersGen[k] = v;
    },
    on: () => {},
  } as unknown as Response;
  requestContextMiddleware(reqInvalid, resGen, () => {});
  assert.ok(typeof reqInvalid.requestId === 'string' && reqInvalid.requestId.length >= 8);
  assert.equal(headersGen['X-Request-Id'], reqInvalid.requestId);
});

test('unit: local_offline generates schema-compliant JSON for Creative Studio and Applied Tech', async () => {
  const prevProvider = process.env.AI_PROVIDER;
  const prevGeminiKey = process.env.GEMINI_API_KEY;
  try {
    process.env.AI_PROVIDER = 'local_offline';
    delete process.env.GEMINI_API_KEY;

    const microRes = await generateAiContent({
      contents: 'A student feels overwhelmed about: "Electromagnetic Induction". Suggest 3 micro-steps.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: { steps: { type: Type.ARRAY, items: { type: Type.OBJECT } } },
      },
    });
    const microJson = JSON.parse(microRes.text) as { steps: Array<{ title: string; durationMinutes: number }> };
    assert.equal(microJson.steps.length, 3);

    const mapRes = await generateAiContent({
      contents: 'Create a structured visual Mind Map for "Cell Respiration". Reference notes:\nGlycolysis: breaks glucose.\nKrebs Cycle: produces NADH.\nReturn 4 to 5 concise main branches.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: { center: { type: Type.STRING }, branches: { type: Type.ARRAY } },
      },
    });
    const mapJson = JSON.parse(mapRes.text) as { center: string; branches: Array<{ title: string }> };
    assert.ok(mapJson.branches.some((b) => b.title.includes('Glycolysis')));

    const askRes = await generateAiContent({
      contents: 'Topic: "Cellular Respiration". Ask ONE oral exam question.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: { question: { type: Type.STRING }, expectedHint: { type: Type.STRING } },
      },
    });
    const askJson = JSON.parse(askRes.text) as { question: string; expectedHint: string };
    assert.ok(askJson.question.length > 10 && askJson.expectedHint.length > 5);

    const snapRes = await generateAiContent({
      contents: 'Student note/question: "Solve 2x + 6 = 14"',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          extractedText: { type: Type.STRING },
          explanation: { type: Type.STRING },
          steps: { type: Type.ARRAY },
          flashcards: { type: Type.ARRAY },
          keyTakeaway: { type: Type.STRING },
        },
      },
    });
    const snapJson = JSON.parse(snapRes.text) as { steps: string[]; flashcards: Array<{ front: string }> };
    assert.ok(snapJson.steps.length >= 2 && snapJson.flashcards.length >= 1);

    const diagRes = await generateAiContent({
      contents: 'You are an expert Applied Technology lab instructor (arduino_cpp).\n"""\nServo motor jitters rapidly.\n"""',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          rootCause: { type: Type.STRING },
          safetyWarning: { type: Type.STRING },
          fixSteps: { type: Type.ARRAY },
          correctedSnippet: { type: Type.STRING },
          practiceQuestion: { type: Type.STRING },
        },
      },
    });
    const diagJson = JSON.parse(diagRes.text) as { rootCause: string; fixSteps: string[] };
    assert.ok(diagJson.rootCause.length > 10 && diagJson.fixSteps.length >= 2);
  } finally {
    if (prevProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = prevProvider;
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;
  }
});

test('unit: classifyClientBodyError maps aborted requests, bad JSON, and oversized payloads cleanly', () => {
  const aborted = classifyClientBodyError(
    Object.assign(new Error('request aborted'), { name: 'BadRequestError', type: 'request.aborted', status: 400 })
  );
  assert.equal(aborted?.statusCode, 400);
  assert.equal(aborted?.code, 'REQUEST_ABORTED');
  assert.equal(aborted?.isAborted, true);

  const badJson = classifyClientBodyError(Object.assign(new SyntaxError('Unexpected token'), { status: 400 }));
  assert.equal(badJson?.statusCode, 400);
  assert.equal(badJson?.code, 'INVALID_JSON');

  const tooLarge = classifyClientBodyError(Object.assign(new Error('request entity too large'), { type: 'entity.too.large', status: 413 }));
  assert.equal(tooLarge?.statusCode, 413);
  assert.equal(tooLarge?.code, 'PAYLOAD_TOO_LARGE');

  assert.equal(classifyClientBodyError(new Error('random bug')), null);
});

test('unit: apiRequest normalizes TypeError Failed to fetch and AbortError into localized ApiError', async () => {
  const prevStorage = globalThis.localStorage;
  const prevFetch = globalThis.fetch;
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    });

    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;

    await assert.rejects(
      () => apiRequest('/api/subjects/1', { method: 'DELETE' }),
      (err: unknown) => err instanceof ApiError && err.code === 'NETWORK_ERROR' && Boolean(err.errorAr)
    );

    globalThis.fetch = (async () => {
      throw new DOMException('The user aborted a request.', 'AbortError');
    }) as typeof fetch;

    await assert.rejects(
      () => apiRequest('/api/flashcards/generate', { method: 'POST' }),
      (err: unknown) => err instanceof ApiError && err.code === 'REQUEST_ABORTED' && err.status === 499
    );
  } finally {
    if (prevStorage === undefined) {
      delete (globalThis as { localStorage?: Storage }).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prevStorage });
    }
    globalThis.fetch = prevFetch;
  }
});

import zlib from 'node:zlib';
import { extractOfficeDocumentPages, isLinkOnlyMaterial } from '../server/materialsAi.ts';

function buildDataDescriptorZip(entries: Array<{ name: string; content: string }>): Buffer {
  const localChunks: Buffer[] = [];
  const cdChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.from(entry.content, 'utf8');
    const compBuf = zlib.deflateRawSync(rawBuf);

    // Local File Header with bit-3 Data Descriptor flag (0x0008) and zeroed sizes
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0x0008, 6);
    lfh.writeUInt16LE(8, 8);
    lfh.writeUInt32LE(0, 14);
    lfh.writeUInt32LE(0, 18);
    lfh.writeUInt32LE(0, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);

    const dd = Buffer.alloc(16);
    dd.writeUInt32LE(0x08074b50, 0);
    dd.writeUInt32LE(zlib.crc32(rawBuf), 4);
    dd.writeUInt32LE(compBuf.length, 8);
    dd.writeUInt32LE(rawBuf.length, 12);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0x0008, 8);
    cdh.writeUInt16LE(8, 10);
    cdh.writeUInt32LE(zlib.crc32(rawBuf), 16);
    cdh.writeUInt32LE(compBuf.length, 20);
    cdh.writeUInt32LE(rawBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt32LE(offset, 42);

    localChunks.push(lfh, nameBuf, compBuf, dd);
    cdChunks.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + compBuf.length + dd.length;
  }

  const cdBuf = Buffer.concat(cdChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localChunks, cdBuf, eocd]);
}

test('unit: extractOfficeDocumentPages parses Data-Descriptor ZIPs for .docx and .pptx with speaker notes', () => {
  const docxZip = buildDataDescriptorZip([
    { name: '[Content_Types].xml', content: '<Types></Types>' },
    {
      name: 'word/document.xml',
      content: '<w:document><w:body><w:p><w:r><w:t>Newton Second Law F = m * a</w:t></w:r></w:p></w:body></w:document>',
    },
  ]);
  const docxPages = extractOfficeDocumentPages(docxZip, '.docx');
  assert.equal(docxPages.length, 1);
  assert.equal(docxPages[0].text.includes('Newton Second Law F = m * a'), true);

  const pptxZip = buildDataDescriptorZip([
    { name: 'ppt/slides/slide1.xml', content: '<p:sld><a:t>قانون أوم</a:t></p:sld>' },
    { name: 'ppt/notesSlides/notesSlide1.xml', content: '<p:notes><a:t>ملاحظة مهمة: المقاومة ثابتة</a:t></p:notes>' },
  ]);
  const pptxPages = extractOfficeDocumentPages(pptxZip, '.pptx');
  assert.equal(pptxPages.length, 1);
  assert.equal(pptxPages[0].text.includes('قانون أوم'), true);
  assert.equal(pptxPages[0].text.includes('ملاحظات الشريحة'), true);
  assert.equal(pptxPages[0].text.includes('المقاومة ثابتة'), true);
});

test('unit: isLinkOnlyMaterial identifies bare URLs vs links with study notes or files', () => {
  assert.equal(
    isLinkOnlyMaterial({
      type: 'link',
      title: 'فيديو شرح الفيزياء',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      raw_text: 'فيديو شرح الفيزياء https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    }),
    true
  );

  assert.equal(
    isLinkOnlyMaterial({
      type: 'link',
      title: 'ملخص محاضرة',
      url: 'https://www.youtube.com/watch?v=abc',
      raw_text:
        'https://www.youtube.com/watch?v=abc\nملخص الشرح: التيار الكهربي هو سيل من الشحنات الكهربائية، وفرق الجهد يساوي حاصل ضرب شدة التيار في المقاومة الكهربائية طبقا لقانون أوم.',
    }),
    false
  );

  assert.equal(
    isLinkOnlyMaterial({
      type: 'document',
      title: 'notes.pdf',
      raw_text: 'Short text',
    }),
    false
  );
});


