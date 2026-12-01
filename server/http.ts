import crypto from 'crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

export interface RequestWithContext extends Request {
  requestId?: string;
}

export class HttpError extends Error {
  statusCode: number;
  errorAr: string;
  code?: string;
  expose: boolean;

  constructor(statusCode: number, message: string, errorAr?: string, code?: string) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.errorAr = errorAr || message;
    this.code = code;
    this.expose = statusCode >= 400 && statusCode < 500;
  }
}

export interface ClientBodyErrorInfo {
  statusCode: number;
  code: string;
  error: string;
  errorAr: string;
  isAborted?: boolean;
}

const BODY_PARSER_CLIENT_ERROR_TYPES = new Set([
  'encoding.unsupported',
  'charset.unsupported',
  'request.size.invalid',
  'stream.not.readable',
  'stream.encoding.set',
]);

export function classifyClientBodyError(err: unknown): ClientBodyErrorInfo | null {
  if (!err || typeof err !== 'object') return null;
  const candidate = err as { type?: string; status?: number; statusCode?: number; name?: string; message?: string };
  const status = typeof candidate.status === 'number' ? candidate.status : candidate.statusCode;

  if (
    candidate.type === 'request.aborted' ||
    (candidate.name === 'BadRequestError' && candidate.message === 'request aborted')
  ) {
    return {
      statusCode: 400,
      code: 'REQUEST_ABORTED',
      error: 'Request was aborted before completion.',
      errorAr: 'تم إلغاء الطلب قبل اكتماله.',
      isAborted: true,
    };
  }

  if ((err instanceof SyntaxError && status === 400) || candidate.type === 'entity.parse.failed') {
    return {
      statusCode: 400,
      code: 'INVALID_JSON',
      error: 'Invalid JSON request body.',
      errorAr: 'صيغة البيانات المرسلة غير صالحة.',
    };
  }

  if (candidate.type === 'entity.too.large' || status === 413) {
    return {
      statusCode: 413,
      code: 'PAYLOAD_TOO_LARGE',
      error: 'Request payload is too large.',
      errorAr: 'حجم البيانات المرسلة يتجاوز الحد المسموح به.',
    };
  }

  if (candidate.type && BODY_PARSER_CLIENT_ERROR_TYPES.has(candidate.type)) {
    return {
      statusCode: typeof status === 'number' && status >= 400 && status < 500 ? status : 400,
      code: 'INVALID_REQUEST_BODY',
      error: candidate.message || 'Invalid request body.',
      errorAr: 'بيانات الطلب غير صالحة.',
    };
  }

  return null;
}

export function asyncHandler<TReq extends Request = Request>(
  fn: (req: TReq, res: Response, next: NextFunction) => unknown | Promise<unknown>
): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req as TReq, res, next)).catch(next);
  };
}

const REDACT_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'authorization',
  'apikey',
  'gemini_api_key',
  'smartedu_gemini_api_key',
  'secret',
]);

function sanitizeLogValue(value: unknown, depth = 0): unknown {
  if (depth > 3) return '[depth-limit]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value
      .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
      .slice(0, 600);
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.slice(0, 12).map((item) => sanitizeLogValue(item, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (REDACT_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeLogValue(v, depth + 1);
      }
    }
    return out;
  }
  return String(value);
}

export function structuredLog(
  level: 'info' | 'warn' | 'error',
  event: string,
  meta: Record<string, unknown> = {}
): void {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    ...(sanitizeLogValue(meta) as Record<string, unknown>),
  };
  const line = JSON.stringify(payload);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export function requestContextMiddleware(req: RequestWithContext, res: Response, next: NextFunction): void {
  const incoming = typeof req.headers['x-request-id'] === 'string' ? req.headers['x-request-id'].trim() : '';
  const validIncoming = /^[a-zA-Z0-9_-]{4,64}$/.test(incoming) ? incoming : '';
  const requestId = validIncoming || crypto.randomUUID().slice(0, 12);

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const startedAt = Date.now();
  res.on('finish', () => {
    if (!req.path.startsWith('/api')) return;
    const durationMs = Date.now() - startedAt;
    if (res.statusCode >= 500 || durationMs > 10_000) {
      structuredLog(res.statusCode >= 500 ? 'error' : 'warn', 'api_request', {
        requestId,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        durationMs,
      });
    }
  });

  next();
}
