import { Language } from './types';

const TOKEN_KEY = 'smart_edu_token';

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  errorAr?: string;
  code?: string;
  retryable?: boolean;
  retryAfterSeconds?: number;
  payload?: Record<string, unknown>;
  constructor(message: string, status: number, errorAr?: string, code?: string, payload?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.errorAr = errorAr;
    this.code = code;
    this.retryable = typeof payload?.retryable === 'boolean' ? payload.retryable : undefined;
    this.retryAfterSeconds =
      typeof payload?.retryAfterSeconds === 'number' ? payload.retryAfterSeconds : undefined;
    this.payload = payload;
  }
}

export function getLocalizedError(err: unknown, lang: Language): string {
  if (err instanceof ApiError) {
    return lang === 'ar' && err.errorAr ? err.errorAr : err.message;
  }
  if (err instanceof Error) return err.message;
  return lang === 'ar' ? 'حدث خطأ غير متوقع.' : 'An unexpected error occurred.';
}

export interface ApiRequestOptions extends RequestInit {
  timeoutMs?: number;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const { timeoutMs = 55_000, signal: externalSignal, ...fetchOptions } = options;
  const token = getAuthToken();
  const headers = new Headers(fetchOptions.headers || {});
  if (!(fetchOptions.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const controller = new AbortController();
  let timedOut = false;
  let timerId: number | undefined;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  if (typeof window !== 'undefined' && timeoutMs > 0) {
    timerId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...fetchOptions,
      headers,
      credentials: 'include',
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw new ApiError(
        'Request timed out. Please check your connection and try again.',
        408,
        'انتهت مهلة الاتصال بالخادم، يرجى المحاولة مرة أخرى.',
        'REQUEST_TIMEOUT'
      );
    }
    const errName = err instanceof Error ? err.name : '';
    const errMessage = err instanceof Error ? err.message.toLowerCase() : String(err || '').toLowerCase();
    if (errName === 'AbortError' || controller.signal.aborted) {
      throw new ApiError(
        'Request was cancelled.',
        499,
        'تم إلغاء الطلب قبل اكتماله.',
        'REQUEST_ABORTED'
      );
    }
    if (
      err instanceof TypeError ||
      errMessage.includes('failed to fetch') ||
      errMessage.includes('networkerror') ||
      errMessage.includes('load failed') ||
      errMessage.includes('network error')
    ) {
      throw new ApiError(
        'Unable to reach the server. Please check your connection and try again.',
        0,
        'تعذر الاتصال بالخادم حالياً. تأكد من اتصالك وحاول مرة أخرى.',
        'NETWORK_ERROR'
      );
    }
    throw err;
  } finally {
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
    }
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }

  const rawText = await res.text().catch(() => '');
  let data: any = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      if (res.ok) {
        throw new ApiError(
          'Unexpected server response. Please refresh and try again.',
          res.status || 502,
          'استجابة غير متوقعة من الخادم، يرجى إعادة المحاولة.'
        );
      }
      data = {};
    }
  }
  if (!res.ok) {
    throw new ApiError(
      data?.error || `Request failed (${res.status})`,
      res.status,
      data?.errorAr,
      data?.code,
      data
    );
  }
  return data as T;
}
