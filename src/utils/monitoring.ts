import { API_ENDPOINTS } from '../constants';

export interface ClientErrorPayload {
  message: string;
  stack?: string;
  componentStack?: string;
  source?: string;
  url?: string;
}

export function reportClientError(payload: ClientErrorPayload): void {
  try {
    const safePayload: ClientErrorPayload = {
      message: String(payload.message || 'Unknown error').slice(0, 500),
      stack: payload.stack ? String(payload.stack).slice(0, 1500) : undefined,
      componentStack: payload.componentStack ? String(payload.componentStack).slice(0, 1500) : undefined,
      source: payload.source ? String(payload.source).slice(0, 80) : 'frontend',
      url: typeof window !== 'undefined' ? window.location.pathname : '',
    };

    if (typeof fetch !== 'undefined') {
      fetch(API_ENDPOINTS.TELEMETRY_ERRORS, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(safePayload),
        keepalive: true,
      }).catch(() => {
        // Never fail loudly inside error reporting
      });
    }
  } catch {
    // ignore monitoring errors
  }
}

let initialized = false;

export function initClientMonitoring(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('error', (event) => {
    reportClientError({
      message: event.message || 'Uncaught window error',
      stack: event.error?.stack,
      source: 'window.error',
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    reportClientError({
      message: reason instanceof Error ? reason.message : String(reason || 'Unhandled promise rejection'),
      stack: reason instanceof Error ? reason.stack : undefined,
      source: 'unhandledrejection',
    });
  });
}
