import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { Content, FunctionCall } from '@google/genai';
import type { Response } from 'express';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { generateOfflineContent } from './localOfflineEngine.ts';

export { Type };

export type AiProviderType = 'gemini' | 'openai_compatible' | 'local_offline' | 'disabled';

// Free tier (per project and per model): Flash-Lite ~500 requests/day and 10/min; Hydrogen and Flash only ~20/day and 5/min.
// So the high-volume Flash-Lite model goes first, and the strong models are kept as backups. GEMINI_MODEL in .env overrides the first choice.
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const SECONDARY_GEMINI_MODEL = 'gemini-3.1-flash-lite';
export const FALLBACK_GEMINI_MODELS = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen', 'gemini-3.8-flash'] as const;

export class AINotConfiguredError extends Error {
  statusCode = 503;
  code = 'AI_NOT_CONFIGURED';
  retryable = false;
  constructor(message?: string) {
    super(
      message ||
        'The AI helper is not available right now. Please try again later. Everything else in the app and your saved data keep working.'
    );
  }
}

export class AIQuotaExceededError extends Error {
  statusCode = 429;
  code = 'AI_QUOTA_EXCEEDED';
  retryable = true;
  retryAfterSeconds: number;
  constructor(retryAfterSeconds = 60, message?: string) {
    super(
      message ||
        `Free AI usage quota has been reached. No paid requests or automatic charges were made. Please retry after ${retryAfterSeconds}s — all saved data remains safe.`
    );
    this.retryAfterSeconds = Math.max(5, Math.round(retryAfterSeconds));
  }
}

export class AIUpstreamError extends Error {
  statusCode = 503;
  code = 'AI_UNAVAILABLE';
  retryable = true;
  messageAr?: string;
  constructor(message?: string, messageAr?: string) {
    super(
      message ||
        'External AI service is temporarily unavailable. Saved data and all core study features continue to work normally.'
    );
    this.messageAr = messageAr;
  }
}

// In-memory per-model circuit breakers & healthy-model promotion
let quotaCooldownUntil = 0;
let lastQuotaOrFailureAllAt = 0;
const modelCooldownUntil = new Map<string, number>();
const modelDiagnostics = new Map<string, string>();
const modelLastSuccessAt = new Map<string, number>();
const retiredModelsUntil = new Map<string, number>();
let retiredForApiKey: string | null = null;
let lastHealthyModel: string | null = null;
let discoveredFreeModels: string[] = [];
let discoveredModelsFetchedAt = 0;
let lastErrorCode: string | null = null;
let lastErrorAt: string | null = null;
let lastErrorHint: string | null = null;
let lastModelUsed: string | null = null;
let lastProviderUsed: AiProviderType | null = null;

function isModelRetired(modelName: string, now = Date.now()): boolean {
  const until = retiredModelsUntil.get(modelName) || 0;
  if (until > now) return true;
  if (until > 0) retiredModelsUntil.delete(modelName);
  return false;
}

function sanitizeSafeErrorHint(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  return raw.replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED]').replace(/\s+/g, ' ').trim().slice(0, 140);
}


/** One honest terminal line per failed Gemini call: tells a bad key, a rate limit (per minute / per day), and a wrong model name apart. */
const lastLogAt = new Map<string, number>();
export function logAiFailure(modelName: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();
  const st = Number((err as { status?: number; statusCode?: number })?.status || (err as { statusCode?: number })?.statusCode || 0);
  let kind: string;
  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('api key expired') || ((st === 400 || st === 401 || st === 403) && lower.includes('api key'))) {
    kind = 'BAD KEY: Google rejected the API key (wrong, mis-pasted, expired or from a deleted project). Check GEMINI_API_KEY in .env';
  } else if (st === 403 || lower.includes('permission_denied')) {
    kind = 'KEY NOT ALLOWED: the key has no permission for this model/project (check the project in Google AI Studio)';
  } else if (st === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    const perDay = /perday|per day|daily/i.test(msg);
    const perMin = /perminute|per minute/i.test(msg);
    const zero = /limit:\s*0\b/.test(msg);
    kind = zero
      ? 'RATE LIMIT with limit 0: this model is not available on this key/project free tier'
      : perDay
        ? 'DAILY QUOTA used up for this model (resets about midnight Pacific time, roughly 10-11 AM Cairo)'
        : perMin
          ? 'PER-MINUTE LIMIT hit for this model (wait about a minute). Extra keys from the SAME Google project share one quota'
          : 'RATE LIMIT / QUOTA (429) from Google for this model';
  } else if (st === 404 || lower.includes('not_found') || lower.includes('is not found')) {
    kind = 'MODEL NOT FOUND: this model name is not available to this key. Set GEMINI_MODEL in .env to a valid model';
  } else if (st >= 500 || lower.includes('unavailable') || lower.includes('high demand')) {
    kind = 'GOOGLE OVERLOADED (5xx), not your key. Usually clears in seconds';
  } else if (lower.includes('timeout') || lower.includes('abort') || lower.includes('fetch failed') || lower.includes('enotfound')) {
    kind = 'NETWORK/TIMEOUT: cannot reach Google (internet, VPN, firewall or antivirus)';
  } else {
    kind = 'OTHER ERROR';
  }
  const key = `${modelName}|${kind}`;
  const now = Date.now();
  if (now - (lastLogAt.get(key) || 0) < 15_000) return;
  lastLogAt.set(key, now);
  console.warn(`[ai] ${modelName} -> HTTP ${st || '?'} ${kind} | ${sanitizeSafeErrorHint(err).slice(0, 110)}`);
}

/** Startup check of the key shape (never prints a key). */
export function logAiKeyShape(): void {
  const raw = [process.env.GEMINI_API_KEY || '', ...(process.env.GEMINI_API_KEYS || '').split(/[,;]+/)].map((k) => k.trim()).filter(Boolean);
  if (raw.length === 0) return;
  raw.forEach((k, i) => {
    const problems: string[] = [];
    if (/^["']|["']$/.test(k)) problems.push('has quote marks around it');
    if (/\s/.test(k)) problems.push('contains a space');
    if (!k.startsWith('AIza')) problems.push('does not start with "AIza" (Gemini keys usually do)');
    if (k.length < 35 || k.length > 45) problems.push(`has an unusual length (${k.length}, usually 39)`);
    console.log(`[ai] key #${i + 1}: ends with ...${k.slice(-4)}${problems.length ? '  WARNING: ' + problems.join(', ') : '  (looks well-formed)'}`);
  });
  console.log(`[ai] first model: ${process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL}. Run "npm run check-ai" to test the key(s) against Google.`);
}

export function getActiveAiProvider(): AiProviderType {
  const raw = (process.env.AI_PROVIDER || 'gemini').trim().toLowerCase();
  if (raw === 'disabled' || raw === 'none' || raw === 'off') return 'disabled';
  if (raw === 'local_offline' || raw === 'local-offline' || raw === 'offline' || raw === 'builtin') {
    return 'local_offline';
  }
  if (raw === 'openai_compatible' || raw === 'openai-compatible' || raw === 'ollama' || raw === 'local') {
    return 'openai_compatible';
  }
  return 'gemini';
}

export function getActiveAiModel(provider: AiProviderType = getActiveAiProvider()): string {
  if (provider === 'disabled') return 'none';
  if (provider === 'local_offline') {
    return process.env.AI_MODEL?.trim() || 'offline-study-engine';
  }
  if (provider === 'openai_compatible') {
    return process.env.AI_MODEL?.trim() || 'llama3.1';
  }
  // Default strictly to free-tier-capable Gemini model unless explicitly overridden
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

const PLACEHOLDER_API_KEYS = new Set([
  '',
  'MY_GEMINI_API_KEY',
  'PUT_YOUR_FREE_GEMINI_KEY_HERE',
  'YOUR_GEMINI_API_KEY',
  'YOUR_API_KEY',
  'GEMINI_API_KEY_HERE',
  'CHANGE_ME',
]);

function isValidApiKeyValue(val: string | undefined): string | undefined {
  const trimmed = (val || '').trim();
  if (!trimmed || PLACEHOLDER_API_KEYS.has(trimmed.toUpperCase())) return undefined;
  return trimmed;
}

// ---- Gemini key pool: GEMINI_API_KEY (single) + optional GEMINI_API_KEYS (comma-separated) ----
const keyCooldownUntil = new Map<string, number>();
const keyStore = new AsyncLocalStorage<{ key: string }>();
let keyRoundRobin = 0;

function getGeminiKeyPool(): string[] {
  const all = [process.env.GEMINI_API_KEY || '', ...(process.env.GEMINI_API_KEYS || '').split(/[\s,;]+/)];
  const seen = new Set<string>();
  const pool: string[] = [];
  for (const raw of all) {
    const k = isValidApiKeyValue(raw);
    if (k && !seen.has(k)) {
      seen.add(k);
      pool.push(k);
    }
  }
  return pool;
}

function keysReady(): string[] {
  const now = Date.now();
  return getGeminiKeyPool().filter((k) => (keyCooldownUntil.get(k) || 0) <= now);
}

function nextRotatingKey(exclude: Set<string>): string | undefined {
  const ready = keysReady().filter((k) => !exclude.has(k));
  if (ready.length === 0) return undefined;
  keyRoundRobin = (keyRoundRobin + 1) % 1000000;
  return ready[keyRoundRobin % ready.length];
}

function getGeminiApiKey(): string | undefined {
  const scoped = keyStore.getStore()?.key;
  if (scoped) return scoped;
  const pool = getGeminiKeyPool();
  if (pool.length === 0) return undefined;
  return nextRotatingKey(new Set()) || pool[0];
}

function isGeminiConfigured(): boolean {
  return getGeminiKeyPool().length > 0;
}

export function isAiConfigured(): boolean {
  const provider = getActiveAiProvider();
  if (provider === 'disabled') return false;
  if (provider === 'local_offline') return true;
  if (provider === 'openai_compatible') {
    const baseUrl = (process.env.AI_BASE_URL || '').trim();
    const model = (process.env.AI_MODEL || '').trim();
    return Boolean(baseUrl && model);
  }
  return isGeminiConfigured();
}

export function isAiExplicitlyDisabled(): boolean {
  return getActiveAiProvider() === 'disabled';
}

export function resetAiCooldown(clearRetired = false): void {
  quotaCooldownUntil = 0;
  lastQuotaOrFailureAllAt = 0;
  modelCooldownUntil.clear();
  modelDiagnostics.clear();
  if (clearRetired) {
    retiredModelsUntil.clear();
    discoveredFreeModels = [];
    discoveredModelsFetchedAt = 0;
  }
  lastErrorCode = null;
  lastErrorAt = null;
  lastErrorHint = null;
}

export function getAiProviderStatus() {
  const provider = getActiveAiProvider();
  const now = Date.now();
  const quotaLimited = quotaCooldownUntil > now;
  const retryAfterSeconds = quotaLimited ? Math.max(1, Math.ceil((quotaCooldownUntil - now) / 1000)) : 0;

  return {
    provider,
    configured: isAiConfigured(),
    offlineFallbackReady: provider === 'local_offline',
    model: lastHealthyModel || getActiveAiModel(provider),
    primaryModel: getActiveAiModel(provider),
    freeTierOnly: true,
    autoBillingBlocked: true,
    quotaLimited,
    retryAfterSeconds,
    lastErrorCode,
    lastErrorAt,
    lastErrorHint,
    lastModelUsed,
    lastProviderUsed,
    discoveredModels: discoveredFreeModels.filter((m) => !isModelRetired(m, now)).slice(0, 8),
    modelDiagnostics: Object.fromEntries(modelDiagnostics.entries()),
    baseUrlConfigured: provider === 'openai_compatible' ? Boolean(process.env.AI_BASE_URL?.trim()) : false,
  };
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new AINotConfiguredError();
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'SmartEdu-WebApp/1.0',
      },
      retryOptions: {
        attempts: 1,
      },
    },
  });
}

function parseRetryAfterSeconds(err: unknown): number {
  const msg = err instanceof Error ? err.message : String(err || '');
  const secMatch = msg.match(/retry[^\d]{0,20}(\d+)\s*(?:s|sec|second)/i);
  if (secMatch) {
    return Math.min(300, Math.max(15, Number(secMatch[1])));
  }
  const obj = err as { retryAfter?: number; status?: number; statusCode?: number };
  if (typeof obj?.retryAfter === 'number' && Number.isFinite(obj.retryAfter)) {
    return Math.min(300, Math.max(15, obj.retryAfter));
  }
  return 60;
}

export function classifyAiProviderError(err: unknown, updateGlobalState = true): Error {
  if (
    err instanceof AINotConfiguredError ||
    err instanceof AIQuotaExceededError ||
    err instanceof AIUpstreamError
  ) {
    return err;
  }

  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();
  const rawObj = err as { status?: number; statusCode?: number; code?: string | number };
  const statusNum = Number(rawObj?.status || rawObj?.statusCode || 0);
  if (updateGlobalState) {
    lastErrorHint = sanitizeSafeErrorHint(err);
  }

  if (
    statusNum === 429 ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit') ||
    lower.includes('too many requests')
  ) {
    const retrySec = parseRetryAfterSeconds(err);
    if (updateGlobalState) {
      quotaCooldownUntil = Date.now() + retrySec * 1000;
      lastErrorCode = 'AI_QUOTA_EXCEEDED';
      lastErrorAt = new Date().toISOString();
    }
    return new AIQuotaExceededError(retrySec);
  }

  if (
    statusNum === 401 ||
    statusNum === 403 ||
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('api key expired') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthorized') ||
    lower.includes('billing') ||
    lower.includes('payment required') ||
    statusNum === 402
  ) {
    if (updateGlobalState) {
      quotaCooldownUntil = 0;
      lastErrorCode = 'AI_AUTH_OR_BILLING_REQUIRED';
      lastErrorAt = new Date().toISOString();
    }
    return new AIUpstreamError(
      'The AI helper is temporarily unavailable. Please try again later. Everything else keeps working.',
      'المساعد الذكي مش متاح دلوقتي، جرّب بعد شوية. باقي الموقع شغال عادي.'
    );
  }

  if (
    statusNum === 404 ||
    statusNum >= 500 ||
    lower.includes('not_found') ||
    lower.includes('timeout') ||
    lower.includes('abort') ||
    lower.includes('fetch failed') ||
    lower.includes('econnrefused') ||
    lower.includes('enotfound') ||
    lower.includes('high demand') ||
    lower.includes('unavailable')
  ) {
    if (updateGlobalState) {
      lastErrorCode = 'AI_UPSTREAM_ERROR';
      lastErrorAt = new Date().toISOString();
    }
    return new AIUpstreamError();
  }

  return err instanceof Error ? err : new AIUpstreamError(msg);
}

function isAllowedFreeTextModel(rawName: string): boolean {
  const id = rawName.replace(/^models\//i, '').trim().toLowerCase();
  if (!id.startsWith('gemini-')) return false;
  // Strictly block prohibited/deprecated 1.x and 2.0 models (allow 2.5+, 3.x, 4.x)
  if (/^gemini-(?:1\.|2\.0)/.test(id)) return false;
  // Strictly block paid-only, specialized non-text, or reasoning-pro models
  if (
    /(carbon|neon|argon|pro|ultra|image|nano-banana|omni|genie|lyria|tts|live|transcribe|translate|embedding|decision|robotics|computer-use|customtools)/i.test(
      id
    )
  ) {
    return false;
  }
  return id.includes('flash') || id.includes('hydrogen');
}

async function discoverFreeTextModels(ai: GoogleGenAI): Promise<string[]> {
  const now = Date.now();
  if (now - discoveredModelsFetchedAt < 15 * 60_000 && discoveredFreeModels.length > 0) {
    return discoveredFreeModels;
  }
  discoveredModelsFetchedAt = now;
  try {
    const pagerPromise = ai.models.list({ config: { pageSize: 60 } });
    const pager = await Promise.race([
      pagerPromise,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('list-models-timeout')), 4000)),
    ]);
    const found: string[] = [];
    for await (const m of pager) {
      const name = String((m as { name?: string }).name || '').replace(/^models\//i, '').trim();
      const methods = (m as { supportedActions?: string[]; supportedGenerationMethods?: string[] }).supportedActions ||
        (m as { supportedGenerationMethods?: string[] }).supportedGenerationMethods ||
        [];
      const supportsGen =
        methods.length === 0 || methods.some((act) => String(act).toLowerCase().includes('generatecontent'));
      if (name && supportsGen && isAllowedFreeTextModel(name) && !isModelRetired(name)) {
        found.push(name);
      }
      if (found.length >= 20) break;
    }
    // Prefer lite & hydrogen models first as reliable free-tier low-latency candidates
    found.sort((a, b) => {
      const score = (id: string) =>
        (id.includes('lite') ? 25 : 0) +
        (id.includes('hydrogen') ? 18 : 0) +
        (id.includes('3.5') || id.includes('3.1') ? 12 : id.includes('3.') ? 6 : 4) -
        (id.includes('preview') || id.includes('exp') ? 4 : 0);
      return score(b) - score(a);
    });
    if (found.length > 0) {
      discoveredFreeModels = found;
    }
  } catch {
    // Model listing is best-effort only; static candidate chain remains active
  }
  return discoveredFreeModels;
}

function errMsg(rawErr: unknown): string {
  return rawErr instanceof Error ? rawErr.message : String(rawErr || '');
}

function recordModelFailureCooldown(modelName: string, rawErr: unknown, classified: Error): void {
  const msg = errMsg(rawErr);
  const lower = msg.toLowerCase();
  const rawObj = rawErr as { status?: number; statusCode?: number };
  const statusNum = Number(rawObj?.status || rawObj?.statusCode || 0);
  const isTrustedFallback =
    modelName === lastHealthyModel ||
    modelName === DEFAULT_GEMINI_MODEL ||
    FALLBACK_GEMINI_MODELS.includes(modelName as (typeof FALLBACK_GEMINI_MODELS)[number]);
  const isTimeout = lower.includes('timeout') || lower.includes('abort');

  modelDiagnostics.set(modelName, `${statusNum || classified.name}: ${sanitizeSafeErrorHint(rawErr).slice(0, 80)}`);

  if (statusNum === 404 || lower.includes('not_found') || lower.includes('no longer available')) {
    retiredModelsUntil.set(modelName, Date.now() + 60 * 60_000);
    modelCooldownUntil.set(modelName, Date.now() + 60 * 60_000);
    if (lastHealthyModel === modelName) {
      lastHealthyModel = null;
    }
  } else if (classified instanceof AIQuotaExceededError) {
    const isPlanZero = lower.includes('check your plan') || lower.includes('limit: 0');
    if (isPlanZero) {
      retiredModelsUntil.set(modelName, Date.now() + 60 * 60_000);
      modelCooldownUntil.set(modelName, Date.now() + 60 * 60_000);
    } else {
      modelCooldownUntil.set(
        modelName,
        Date.now() + Math.min(60, classified.retryAfterSeconds) * 1000
      );
    }
    if (lastHealthyModel === modelName) {
      lastHealthyModel = null;
    }
  } else if (isTrustedFallback) {
    // Brief cooldown on transient 503/timeout so the next healthy candidate tries immediately,
    // without erasing historical preference for proven models once the spike passes.
    if (isTimeout) {
      modelCooldownUntil.set(modelName, Date.now() + 12_000);
    } else {
      modelCooldownUntil.set(modelName, Date.now() + 3_000);
    }
  } else {
    // Unproven or secondary overloaded models: cool down longer on timeouts (10m) or 503 spikes (3m)
    const pauseMs = isTimeout ? 10 * 60_000 : 180_000;
    modelCooldownUntil.set(modelName, Date.now() + pauseMs);
  }
}

// Convert Gemini-style contents (string | { parts } | Content[]) into OpenAI Chat Completions messages
function toOpenAiMessages(contents: unknown, systemInstruction?: string): Array<Record<string, unknown>> {
  const messages: Array<Record<string, unknown>> = [];
  if (systemInstruction) {
    messages.push({ role: 'system', content: systemInstruction });
  }

  const convertParts = (parts: unknown[]): unknown => {
    const out: Array<Record<string, unknown>> = [];
    for (const p of parts) {
      if (!p || typeof p !== 'object') continue;
      const part = p as Record<string, unknown>;
      if (typeof part.text === 'string') {
        out.push({ type: 'text', text: part.text });
      } else if (part.inlineData && typeof part.inlineData === 'object') {
        const inline = part.inlineData as { mimeType?: string; data?: string };
        if (inline.mimeType && inline.data) {
          out.push({
            type: 'image_url',
            image_url: { url: `data:${inline.mimeType};base64,${inline.data}` },
          });
        }
      }
    }
    if (out.length === 1 && out[0].type === 'text') {
      return out[0].text;
    }
    return out;
  };

  if (typeof contents === 'string') {
    messages.push({ role: 'user', content: contents });
  } else if (Array.isArray(contents)) {
    for (const item of contents) {
      if (typeof item === 'string') {
        messages.push({ role: 'user', content: item });
      } else if (item && typeof item === 'object') {
        const obj = item as { role?: string; parts?: unknown[]; text?: string };
        const role = obj.role === 'model' || obj.role === 'assistant' ? 'assistant' : 'user';
        if (Array.isArray(obj.parts)) {
          messages.push({ role, content: convertParts(obj.parts) });
        } else if (typeof obj.text === 'string') {
          messages.push({ role, content: obj.text });
        }
      }
    }
  } else if (contents && typeof contents === 'object') {
    const obj = contents as { parts?: unknown[] };
    if (Array.isArray(obj.parts)) {
      messages.push({ role: 'user', content: convertParts(obj.parts) });
    }
  }

  return messages;
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }
  return trimmed;
}

export interface GenerateAiRequest {
  contents: string | { parts: unknown[] } | Content[] | Array<Record<string, unknown>>;
  systemInstruction?: string;
  responseMimeType?: string;
  responseSchema?: unknown;
  tools?: unknown[];
  timeoutMs?: number;
  modelOverride?: string;
  /** Opt-in: reuse an identical earlier answer for this many seconds (text-only requests). */
  cacheTtlSeconds?: number;
}

export interface GenerateAiResponse {
  text: string;
  functionCalls?: FunctionCall[];
  candidates?: Array<{ content?: Content }>;
  provider: AiProviderType;
}

async function runOfflineFallback(req: GenerateAiRequest): Promise<GenerateAiResponse> {
  const out = await generateOfflineContent(req);
  lastModelUsed = out.modelUsed;
  lastProviderUsed = 'local_offline';
  return {
    text: out.text,
    provider: 'local_offline',
  };
}

const aiAnswerCache = new Map<string, { at: number; value: GenerateAiResponse }>();
const AI_CACHE_MAX = 300;

export async function generateAiContent(req: GenerateAiRequest): Promise<GenerateAiResponse> {
  const ttl = req.cacheTtlSeconds && typeof req.contents === 'string' && !req.tools ? req.cacheTtlSeconds * 1000 : 0;
  if (!ttl) return generateAiContentRouted(req);
  const cacheKey = createHash('sha256')
    .update(JSON.stringify([req.contents, req.systemInstruction || '', req.responseMimeType || '', req.modelOverride || '']))
    .digest('hex');
  const hit = aiAnswerCache.get(cacheKey);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  const value = await generateAiContentRouted(req);
  if (value.text && value.text.trim()) {
    if (aiAnswerCache.size >= AI_CACHE_MAX) {
      const oldest = aiAnswerCache.keys().next().value;
      if (oldest !== undefined) aiAnswerCache.delete(oldest);
    }
    aiAnswerCache.set(cacheKey, { at: Date.now(), value });
  }
  return value;
}

async function generateAiContentRouted(req: GenerateAiRequest): Promise<GenerateAiResponse> {
  const provider = getActiveAiProvider();
  if (provider !== 'gemini' || getGeminiKeyPool().length <= 1 || keyStore.getStore()) {
    return generateAiContentWithKey(req);
  }
  // Several keys: rotate, and fail over to the next key on quota errors
  const tried = new Set<string>();
  let lastErr: unknown = null;
  for (let i = 0; i < getGeminiKeyPool().length; i++) {
    const key = nextRotatingKey(tried);
    if (!key) break;
    tried.add(key);
    try {
      return await keyStore.run({ key }, () => generateAiContentWithKey(req));
    } catch (err) {
      lastErr = err;
      if (err instanceof AIQuotaExceededError) {
        const wait = Math.max(30, Math.min(300, err.retryAfterSeconds || 60));
        keyCooldownUntil.set(key, Date.now() + wait * 1000);
        quotaCooldownUntil = 0;
        lastErrorCode = null;
        modelCooldownUntil.clear();
        continue;
      }
      if (lastErrorCode === 'AI_AUTH_OR_BILLING_REQUIRED' && getGeminiKeyPool().length > 1) {
        // This key is rejected by Google: skip it for a while and try the next key.
        keyCooldownUntil.set(key, Date.now() + 10 * 60_000);
        continue;
      }
      throw err;
    }
  }
  if (lastErr instanceof AIQuotaExceededError) {
    const soonest = Math.min(...getGeminiKeyPool().map((k) => keyCooldownUntil.get(k) || 0));
    const retry = Math.max(5, Math.ceil((soonest - Date.now()) / 1000));
    quotaCooldownUntil = Date.now() + retry * 1000;
    lastErrorCode = 'AI_QUOTA_EXCEEDED';
    throw new AIQuotaExceededError(retry);
  }
  if (lastErr) throw lastErr;
  // every key is cooling down
  const soonest = Math.min(...getGeminiKeyPool().map((k) => keyCooldownUntil.get(k) || 0));
  throw new AIQuotaExceededError(Math.max(5, Math.ceil((soonest - Date.now()) / 1000)));
}

async function generateAiContentWithKey(req: GenerateAiRequest): Promise<GenerateAiResponse> {
  const provider = getActiveAiProvider();

  if (provider === 'disabled') {
    throw new AINotConfiguredError(
      'AI features are explicitly turned off (AI_PROVIDER=disabled). Core study features and saved data continue normally.'
    );
  }

  if (provider === 'local_offline') {
    quotaCooldownUntil = 0;
    lastErrorCode = null;
    return runOfflineFallback(req);
  }

  // Fail honestly when external AI is selected without a valid API key.
  if (!isAiConfigured()) {
    throw new AINotConfiguredError();
  }

  const now = Date.now();
  // Guard against hammering when ALL quota is genuinely exhausted
  if (quotaCooldownUntil > now && lastErrorCode === 'AI_QUOTA_EXCEEDED' && now - lastQuotaOrFailureAllAt < 5000) {
    const retryAfter = Math.max(5, Math.ceil((quotaCooldownUntil - now) / 1000));
    throw new AIQuotaExceededError(retryAfter);
  }

  if (provider === 'openai_compatible') {
    const baseUrl = (process.env.AI_BASE_URL || 'http://localhost:11434/v1').trim().replace(/\/+$/, '');
    const model = getActiveAiModel('openai_compatible');
    const apiKey = process.env.AI_API_KEY?.trim();

    let sysPrompt = req.systemInstruction || '';
    if (req.responseMimeType === 'application/json') {
      sysPrompt = `${sysPrompt}\n\nRespond ONLY with valid raw JSON matching this schema hint (no markdown fences): ${JSON.stringify(
        req.responseSchema || {}
      )}`.trim();
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), req.timeoutMs || 30000);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

      const body: Record<string, unknown> = {
        model,
        messages: toOpenAiMessages(req.contents, sysPrompt || undefined),
      };
      if (req.responseMimeType === 'application/json') {
        body.response_format = { type: 'json_object' };
      }

      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        const err = new Error(`OpenAI-compatible endpoint error (${res.status}): ${errBody.slice(0, 240)}`) as Error & {
          status?: number;
        };
        err.status = res.status;
        throw err;
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const rawText = json.choices?.[0]?.message?.content || '';
      const cleanText = req.responseMimeType === 'application/json' ? stripJsonCodeFences(rawText) : rawText;

      quotaCooldownUntil = 0;
      lastErrorCode = null;
      return {
        text: cleanText,
        provider: 'openai_compatible',
      };
    } catch (err) {
      throw classifyAiProviderError(err);
    } finally {
      clearTimeout(timer);
    }
  }

  // Default provider: Gemini free-tier-capable SDK with smart healthy-model promotion & fast failover
  const currentKey = getGeminiApiKey() || '';
  if (retiredForApiKey !== null && retiredForApiKey !== currentKey) {
    retiredModelsUntil.clear();
    discoveredFreeModels = [];
    discoveredModelsFetchedAt = 0;
  }
  retiredForApiKey = currentKey;

  const ai = createGeminiClient();
  const primaryModel = getActiveAiModel('gemini');
  const totalBudgetMs = Math.min(50_000, Math.max(30_000, (req.timeoutMs || 20_000) + 20_000));
  const deadline = Date.now() + totalBudgetMs;

  // Warm up discovered free models asynchronously in the background if not yet populated
  if (discoveredFreeModels.length === 0 && Date.now() - discoveredModelsFetchedAt > 60_000) {
    void discoverFreeTextModels(ai);
  }

  const callGeminiModel = async (modelName: string): Promise<GenerateAiResponse> => {
    const remainingMs = deadline - Date.now();
    if (remainingMs < 1500) {
      throw new Error('AI request timeout budget exhausted');
    }
    const isTrustedFastModel =
      modelName === lastHealthyModel ||
      modelName === DEFAULT_GEMINI_MODEL ||
      FALLBACK_GEMINI_MODELS.includes(modelName as (typeof FALLBACK_GEMINI_MODELS)[number]);
    const requestedPerAttempt = Math.round((req.timeoutMs || 20_000) * 0.8);
    const perAttemptMs = Math.max(10_100, Math.min(
      remainingMs,
      isTrustedFastModel
        ? Math.max(10_500, Math.min(28_000, requestedPerAttempt))
        : Math.max(10_500, Math.min(16_000, Math.round(requestedPerAttempt * 0.6)))
    ));

    const attemptController = new AbortController();
    const attemptTimer = setTimeout(() => attemptController.abort(), perAttemptMs);

    const config: Record<string, unknown> = {
      abortSignal: attemptController.signal,
      httpOptions: { timeout: perAttemptMs },
    };
    if (req.systemInstruction) config.systemInstruction = req.systemInstruction;
    if (req.responseMimeType) config.responseMimeType = req.responseMimeType;
    if (req.responseSchema) config.responseSchema = req.responseSchema;
    if (req.tools) config.tools = req.tools;
    if (
      /^gemini-(?:4-(?:hydrogen|neon)|3\.[5-9])/.test(modelName) &&
      !modelName.includes('tts') &&
      !modelName.includes('image') &&
      !modelName.includes('transcribe')
    ) {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
    }

    let response;
    try {
      const call = ai.models.generateContent({
        model: modelName,
        contents: req.contents as Content[],
        config,
      });

      response = await Promise.race([
        call,
        new Promise<never>((_, reject) =>
          setTimeout(() => {
            attemptController.abort();
            reject(new Error(`AI request timeout after ${perAttemptMs}ms`));
          }, perAttemptMs + 50)
        ),
      ]);
    } finally {
      clearTimeout(attemptTimer);
    }

    // Clear ONLY this successful model's cooldown; preserve cooldowns on overloaded/broken models
    quotaCooldownUntil = 0;
    modelCooldownUntil.delete(modelName);
    modelDiagnostics.set(modelName, '200 ok');
    modelLastSuccessAt.set(modelName, Date.now());
    lastHealthyModel = modelName;
    lastErrorCode = null;
    lastErrorHint = null;
    lastModelUsed = modelName;
    lastProviderUsed = 'gemini';

    const rawText = response.text || '';
    // A blank or broken JSON answer is a failed attempt (so the next model is tried), not a "success" with nothing in it.
    if (!response.functionCalls?.length) {
      if (!rawText.trim()) throw new Error('AI returned an empty answer');
      if (req.responseMimeType === 'application/json') {
        try {
          JSON.parse(stripJsonCodeFences(rawText));
        } catch {
          throw new Error('AI returned an unreadable (invalid JSON) answer');
        }
      }
    }
    return {
      text: req.responseMimeType === 'application/json' ? stripJsonCodeFences(rawText) : rawText,
      functionCalls: response.functionCalls,
      candidates: response.candidates as Array<{ content?: Content }> | undefined,
      provider: 'gemini',
    };
  };

  // Build ordered unique candidate list: recently healthy models first, then primary/fallbacks -> discovered probes
  const staticSet = new Set([primaryModel, SECONDARY_GEMINI_MODEL, ...FALLBACK_GEMINI_MODELS]);
  const freshDiscovered = discoveredFreeModels
    .filter((m) => !staticSet.has(m) && !isModelRetired(m) && (modelCooldownUntil.get(m) || 0) <= Date.now())
    .slice(0, 3);
  const provenByRecency = [...staticSet, ...discoveredFreeModels]
    .filter((m) => !isModelRetired(m) && (modelLastSuccessAt.get(m) || 0) > 0 && (modelCooldownUntil.get(m) || 0) <= Date.now())
    .sort((a, b) => (modelLastSuccessAt.get(b) || 0) - (modelLastSuccessAt.get(a) || 0));
  const orderedStatic = [
    ...(lastHealthyModel && (modelCooldownUntil.get(lastHealthyModel) || 0) <= Date.now() ? [lastHealthyModel] : []),
    ...provenByRecency,
    primaryModel,
    SECONDARY_GEMINI_MODEL,
    ...FALLBACK_GEMINI_MODELS,
    ...freshDiscovered,
  ];
  const uniqueBase = Array.from(new Set(orderedStatic)).filter((m) => !isModelRetired(m));
  let activeCandidates = uniqueBase.filter((m) => (modelCooldownUntil.get(m) || 0) <= Date.now());
  if (req.modelOverride) {
    const override = req.modelOverride.trim();
    if (override) {
      activeCandidates = [override, ...activeCandidates.filter((m) => m !== override)];
    }
  }

  // If all known static/cached candidates are cooling down, dynamically discover any other active free-tier Gemini models on this key
  if (activeCandidates.length === 0 && Date.now() - discoveredModelsFetchedAt > 60_000) {
    const discovered = await discoverFreeTextModels(ai);
    for (const d of discovered.slice(0, 4)) {
      if (!uniqueBase.includes(d) && !isModelRetired(d)) uniqueBase.push(d);
    }
    activeCandidates = uniqueBase.filter((m) => (modelCooldownUntil.get(m) || 0) <= Date.now());
  }

  // If all candidates are cooling down: only short-circuit on real 429 quota lockouts; on 503 spikes always probe quickest-recovering candidates
  if (activeCandidates.length === 0) {
    if (quotaCooldownUntil > Date.now() && lastErrorCode === 'AI_QUOTA_EXCEEDED' && Date.now() - lastQuotaOrFailureAllAt < 4000) {
      throw new AIQuotaExceededError(Math.max(5, Math.ceil((quotaCooldownUntil - Date.now()) / 1000)));
    }
    const preferredProbe = [...uniqueBase]
      .filter((m) => !isModelRetired(m))
      .sort((a, b) => (modelCooldownUntil.get(a) || 0) - (modelCooldownUntil.get(b) || 0));
    activeCandidates = preferredProbe.slice(0, 3);
  }

  let lastClassifiedErr: Error | null = null;
  let lastNonQuotaErr: Error | null = null;
  let allWereQuota = activeCandidates.length > 0;
  let authOrBillingFailed = false;
  let nonRetryableClientErr = false;
  const tried = new Set<string>();

  const tryList = async (list: string[], allowRepeat = false) => {
    for (let i = 0; i < list.length; i++) {
      const modelName = list[i];
      if ((!allowRepeat && tried.has(modelName)) || isModelRetired(modelName)) continue;
      if (deadline - Date.now() < 1800) break;
      tried.add(modelName);

      try {
        return await callGeminiModel(modelName);
      } catch (err) {
        const lower = errMsg(err).toLowerCase();
        const statusNum = Number((err as { status?: number; statusCode?: number })?.status || (err as { status?: number; statusCode?: number })?.statusCode || 0);
        const classified = classifyAiProviderError(err, false);
        lastClassifiedErr = classified;
        logAiFailure(modelName, err);
        lastErrorHint = `[${modelName}] ${sanitizeSafeErrorHint(err)}`.slice(0, 140);
        if (!(classified instanceof AIQuotaExceededError)) {
          allWereQuota = false;
          lastNonQuotaErr = classified;
        }

        if (lower.includes('api key not valid') || lower.includes('api_key_invalid') || lower.includes('api key expired')) {
          recordModelFailureCooldown(modelName, err, classified);
          authOrBillingFailed = true;
          return null;
        }

        if (
          (statusNum === 400 || lower.includes('contents are required')) &&
          !lower.includes('thinking') &&
          !lower.includes('model')
        ) {
          nonRetryableClientErr = true;
          return null;
        }

        recordModelFailureCooldown(modelName, err, classified);

        if (
          statusNum === 401 ||
          statusNum === 403 ||
          statusNum === 402 ||
          lower.includes('api_key_invalid') ||
          lower.includes('api key not valid') ||
          lower.includes('permission_denied') ||
          lower.includes('billing')
        ) {
          authOrBillingFailed = true;
          return null;
        }
      }
    }
    return undefined;
  };

  const firstPass = await tryList(activeCandidates);
  if (firstPass) return firstPass;

  // Pass 2: Try any untried discovered free-tier models right away
  if (!authOrBillingFailed && !nonRetryableClientErr && deadline - Date.now() > 3500) {
    if (discoveredFreeModels.length === 0 || Date.now() - discoveredModelsFetchedAt > 15 * 60_000) {
      await discoverFreeTextModels(ai);
    }
    const freshBackups = discoveredFreeModels
      .filter((m) => !tried.has(m) && !isModelRetired(m) && (modelCooldownUntil.get(m) || 0) <= Date.now())
      .slice(0, 4);
    if (freshBackups.length > 0) {
      const secondPass = await tryList(freshBackups);
      if (secondPass) return secondPass;
    }
  }

  // Pass 3: Concise exponential backoff recovery across active free models for transient 503 spikes without freezing callers
  const backoffDelaysMs = [500, 1000, 1800];
  const recoveryPool = Array.from(
    new Set([
      ...(lastHealthyModel ? [lastHealthyModel] : []),
      ...FALLBACK_GEMINI_MODELS,
      SECONDARY_GEMINI_MODEL,
      primaryModel,
      ...discoveredFreeModels.slice(0, 3),
    ])
  ).filter((m) => !isModelRetired(m));

  for (const delayMs of backoffDelaysMs) {
    if (
      authOrBillingFailed ||
      nonRetryableClientErr ||
      allWereQuota ||
      deadline - Date.now() < delayMs + 2500
    ) {
      break;
    }
    const jitter = Math.floor(Math.random() * 250);
    await new Promise((r) => setTimeout(r, delayMs + jitter));
    const waveCandidates = recoveryPool.filter((m) => !isModelRetired(m)).slice(0, 3);
    const waveResult = await tryList(waveCandidates, true);
    if (waveResult) return waveResult;
  }

  const finalClassifiedErr = lastClassifiedErr as Error | null;
  const finalNonQuotaErr = lastNonQuotaErr as Error | null;

  lastQuotaOrFailureAllAt = Date.now();
  lastErrorAt = new Date().toISOString();
  if (authOrBillingFailed) {
    quotaCooldownUntil = 0;
    lastErrorCode = 'AI_AUTH_OR_BILLING_REQUIRED';
    throw finalNonQuotaErr || finalClassifiedErr || new AIUpstreamError();
  }
  if (allWereQuota && finalClassifiedErr instanceof AIQuotaExceededError) {
    quotaCooldownUntil = Date.now() + finalClassifiedErr.retryAfterSeconds * 1000;
    lastErrorCode = 'AI_QUOTA_EXCEEDED';
    throw finalClassifiedErr;
  }
  quotaCooldownUntil = 0;
  lastErrorCode = 'AI_UPSTREAM_ERROR';
  throw finalNonQuotaErr || finalClassifiedErr || new AIUpstreamError();
}

export interface GenerateSpeechRequest {
  text: string;
  language?: 'en' | 'ar';
  voiceName?: 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';
}

export interface GenerateSpeechResponse {
  audioBase64: string | null;
  mimeType: string | null;
  provider: 'gemini' | 'browser_fallback';
  modelUsed: string;
}

function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[#*_~>|[\]]+/g, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900);
}

export async function generateAiSpeech(req: GenerateSpeechRequest): Promise<GenerateSpeechResponse> {
  const cleanText = cleanTextForSpeech(req.text || '');
  if (!cleanText || getActiveAiProvider() !== 'gemini' || !isAiConfigured()) {
    return { audioBase64: null, mimeType: null, provider: 'browser_fallback', modelUsed: 'web-speech-api' };
  }

  if ((modelCooldownUntil.get('gemini-3.8-flash-lite-tts') || 0) > Date.now()) {
    return { audioBase64: null, mimeType: null, provider: 'browser_fallback', modelUsed: 'web-speech-api' };
  }

  const allowedVoices = new Set(['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir']);
  const voiceName = req.voiceName && allowedVoices.has(req.voiceName) ? req.voiceName : 'Kore';

  try {
    const ai = createGeminiClient();
    const call = ai.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [{ text: cleanText }],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    });

    const response = await Promise.race([
      call,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('tts-timeout')), 12000)),
    ]);

    const part = response.candidates?.[0]?.content?.parts?.[0] as
      | { inlineData?: { data?: string; mimeType?: string } }
      | undefined;
    const base64Audio = part?.inlineData?.data;
    if (base64Audio) {
      quotaCooldownUntil = 0;
      lastErrorCode = null;
      lastErrorHint = null;
      lastModelUsed = 'gemini-3.8-flash-lite-tts';
      lastProviderUsed = 'gemini';
      return {
        audioBase64: base64Audio,
        mimeType: part?.inlineData?.mimeType || 'audio/wav',
        provider: 'gemini',
        modelUsed: 'gemini-3.8-flash-lite-tts',
      };
    }
  } catch (err) {
    const msg = errMsg(err).toLowerCase();
    const isQuotaOrMissing = msg.includes('429') || msg.includes('quota') || msg.includes('404') || msg.includes('not_found');
    modelCooldownUntil.set('gemini-3.8-flash-lite-tts', Date.now() + (isQuotaOrMissing ? 10 * 60_000 : 15_000));
  }

  return { audioBase64: null, mimeType: null, provider: 'browser_fallback', modelUsed: 'web-speech-api' };
}

export async function generateMultiSpeakerPodcastSpeech(
  turns: Array<{ speaker: string; text: string }>,
  _language?: 'en' | 'ar'
): Promise<GenerateSpeechResponse> {
  const cleanedTurns = turns
    .map((t) => ({
      speaker: String(t.speaker || '').replace(/[\u0000-\u001F\u007F]+/g, ' ').trim().slice(0, 40) || 'Sara',
      text: cleanTextForSpeech(t.text || '').slice(0, 320),
    }))
    .filter((t) => t.text.length >= 2)
    .slice(0, 8);

  if (cleanedTurns.length === 0 || getActiveAiProvider() !== 'gemini' || !isAiConfigured()) {
    return { audioBase64: null, mimeType: null, provider: 'browser_fallback', modelUsed: 'web-speech-api' };
  }

  if ((modelCooldownUntil.get('gemini-3.8-flash-tts') || 0) > Date.now()) {
    return { audioBase64: null, mimeType: null, provider: 'browser_fallback', modelUsed: 'web-speech-api' };
  }

  // Normalize arbitrary host names into two consistent speaker aliases matching multiSpeakerVoiceConfig
  const normalizedTurns = cleanedTurns.map((t, idx) => {
    const lower = t.speaker.toLowerCase();
    const isAdam =
      lower.includes('adam') ||
      lower.includes('آدم') ||
      lower.includes('أحمد') ||
      lower.includes('ahmed') ||
      lower.includes('host 2') ||
      (idx % 2 === 1 && !lower.includes('sara') && !lower.includes('سارة'));
    return {
      speaker: isAdam ? 'Adam' : 'Sara',
      text: t.text,
    };
  });

  const uniqueSpeakers = Array.from(new Set(normalizedTurns.map((t) => t.speaker)));
  if (uniqueSpeakers.length < 2) {
    return generateAiSpeech({ text: normalizedTurns.map((t) => t.text).join(' '), language: _language, voiceName: 'Kore' });
  }

  const transcript = normalizedTurns.map((t) => `${t.speaker}: ${t.text}`).join('\n');

  try {
    const ai = createGeminiClient();
    const call = ai.models.generateContent({
      model: 'gemini-3.8-flash-tts',
      contents: [
        {
          role: 'user',
          parts: [{ text: `Read this two-host educational podcast dialogue naturally with distinct warm voices:\n${transcript}` }],
        },
      ],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          multiSpeakerVoiceConfig: {
            speakerVoiceConfigs: [
              { speaker: 'Sara', voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
              { speaker: 'Adam', voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } } },
            ],
          },
        },
      },
    });

    const response = await Promise.race([
      call,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('podcast-tts-timeout')), 22_000)),
    ]);

    const part = response.candidates?.[0]?.content?.parts?.[0] as
      | { inlineData?: { data?: string; mimeType?: string } }
      | undefined;
    const base64Audio = part?.inlineData?.data;
    if (base64Audio) {
      quotaCooldownUntil = 0;
      lastErrorCode = null;
      lastErrorHint = null;
      lastModelUsed = 'gemini-3.8-flash-tts';
      lastProviderUsed = 'gemini';
      return {
        audioBase64: base64Audio,
        mimeType: part?.inlineData?.mimeType || 'audio/wav',
        provider: 'gemini',
        modelUsed: 'gemini-3.8-flash-tts',
      };
    }
  } catch (err) {
    const msg = errMsg(err).toLowerCase();
    const isQuotaOrMissing = msg.includes('429') || msg.includes('quota') || msg.includes('404') || msg.includes('not_found');
    modelCooldownUntil.set('gemini-3.8-flash-tts', Date.now() + (isQuotaOrMissing ? 10 * 60_000 : 15_000));
  }

  return { audioBase64: null, mimeType: null, provider: 'browser_fallback', modelUsed: 'web-speech-api' };
}

export function sendAiRouteError(res: Response, err: unknown): void {
  const classified =
    err instanceof AINotConfiguredError ||
    err instanceof AIQuotaExceededError ||
    err instanceof AIUpstreamError
      ? err
      : classifyAiProviderError(err);

  if (classified instanceof AIQuotaExceededError) {
    res.status(429).json({
      error: classified.message,
      errorAr: `المساعد الذكي مشغول دلوقتي عشان الضغط عليه كبير. جرّب تاني بعد ${classified.retryAfterSeconds} ثانية، وفي الوقت ده كمّل مذاكرتك وخطتك وملفاتك عادي، وكل بياناتك محفوظة.`,
      code: classified.code,
      retryable: true,
      retryAfterSeconds: classified.retryAfterSeconds,
      preservedData: true,
    });
    return;
  }

  if (classified instanceof AINotConfiguredError) {
    res.status(503).json({
      error: classified.message,
      errorAr:
        'المساعد الذكي مش متاح دلوقتي، جرّب بعد شوية. باقي الموقع وملفاتك وبياناتك شغالة عادي.',
      code: classified.code,
      retryable: false,
      preservedData: true,
    });
    return;
  }

  if (classified instanceof AIUpstreamError) {
    res.status(503).json({
      error: classified.message,
      errorAr:
        classified.messageAr ||
        'تعذر الاتصال بمزود الذكاء الاصطناعي مؤقتاً. تم الحفاظ على كل بياناتك ونتائجك السابقة، وتستطيع المحاولة مجدداً أو استكمال المذاكرة بدون ذكاء اصطناعي.',
      code: classified.code,
      retryable: true,
      preservedData: true,
    });
    return;
  }

  const e = err as Error & { statusCode?: number; errorAr?: string };
  const status = e.statusCode || 500;
  res.status(status).json({
    error: e.message || 'Server error',
    errorAr: e.errorAr || 'حصلت مشكلة غير متوقعة، جرب تاني.',
  });
}
