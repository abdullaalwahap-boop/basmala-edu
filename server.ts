import { startBackupScheduler } from './server/backup.ts';
import 'dotenv/config';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import http from 'http';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { initializeDatabase, getPublicBranding, seedOwnerAccountFromEnv, getSchemaVersion, markSchemaReady } from './server/db.ts';
import { USING_TURSO, runWithDbStats, instanceQueries } from './server/sqlite.ts';
import type { DbStats } from './server/sqlite.ts';
import { purgeExpiredSessions, hashPassword } from './server/auth.ts';
import { authRouter } from './server/authRoutes.ts';
import { studyPlanRouter } from './server/studyPlanRoutes.ts';
import { platformRouter } from './server/platformRoutes.ts';
import { materialsRouter } from './server/materialsRoutes.ts';
import { aiTutorRouter } from './server/aiTutorRoutes.ts';
import { quizRouter } from './server/quizRoutes.ts';
import { questRouter } from './server/questRoutes.ts';
import { mindSpaceRouter } from './server/mindSpaceRoutes.ts';
import { reportsRouter } from './server/reportsRoutes.ts';
import { studyHubRouter } from './server/studyHubRoutes.ts';
import { flashcardsRouter } from './server/flashcardsRoutes.ts';
import { adminRouter } from './server/adminRoutes.ts';
import { powerToolsRouter } from './server/powerToolsRoutes.ts';
import { creativeStudioRouter } from './server/creativeStudioRoutes.ts';
import { appliedTechRouter } from './server/appliedTechRoutes.ts';
import { initRealtimeWs } from './server/realtime.ts';
import { HttpError, classifyClientBodyError, requestContextMiddleware, structuredLog } from './server/http.ts';
import type { RequestWithContext } from './server/http.ts';
import { getActiveAiProvider, isAiConfigured, AINotConfiguredError, AIQuotaExceededError, AIUpstreamError, sendAiRouteError, logAiKeyShape } from './server/aiProvider.ts';

const IS_VERCEL = !!process.env.VERCEL;
// Hosted on Vercel with Turso: skip the heavy schema setup when this schema version is
// already recorded in the cloud database.
//
// The old gate read `PRAGMA user_version`. Turso always answers that with 0, so the gate
// never held and every cold start re-ran the whole schema (117 CREATE TABLE + 103
// PRAGMA table_info + all seed data) as hundreds of network round trips - about 45
// seconds before the first request was answered. A row in platform_settings is one
// round trip and does persist.
const SCHEMA_VERSION = 2;
let schemaReady = false;
if (USING_TURSO) {
  schemaReady = getSchemaVersion() >= SCHEMA_VERSION;
}
if (!schemaReady) {
  initializeDatabase();
  if (USING_TURSO) markSchemaReady(SCHEMA_VERSION);
}
seedOwnerAccountFromEnv(hashPassword);
if (!isAiConfigured()) {
  console.warn(`[ai] AI is OFF: AI_PROVIDER=${getActiveAiProvider()} has no valid key. Add GEMINI_API_KEY to the server environment (.env) and restart.`);
}
logAiKeyShape();
// Expired sessions are rejected on read anyway (requireAuth checks expires_at), so the
// purge is housekeeping: run it occasionally instead of on every cold start, where it
// used to cost a write before the instance could answer anything.
if (!IS_VERCEL || Math.random() < 0.1) purgeExpiredSessions();

const app = express();
// The Turso client in use is a direct remote connection: it has no local replica to
// sync, and db.sync() throws SyncNotSupported("Remote"). The old middleware called it
// every three seconds and logged the failure, which only produced noise.
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');

app.disable('x-powered-by');
app.set('trust proxy', true);
app.use(
  compression({
    threshold: 1024,
    filter: (req, res) => {
      if (req.headers['x-no-compression']) return false;
      return compression.filter(req, res);
    },
  })
);

const configuredOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

function isOriginAllowed(origin: string, reqHost?: string): boolean {
  if (configuredOrigins.includes(origin)) return true;
  try {
    const u = new URL(origin);
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return true;
    if (reqHost && u.host === reqHost) return true;
    if (process.env.APP_URL) {
      try {
        if (origin === new URL(process.env.APP_URL).origin) return true;
      } catch {
        // ignore invalid APP_URL
      }
    }
  } catch {
    return false;
  }
  return false;
}

function escapeHtmlAttr(val: string): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function resolveRequestOrigin(req: Request): string {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && envUrl !== 'MY_APP_URL') {
    try {
      return new URL(envUrl).origin;
    } catch {
      // fallback to request host
    }
  }
  const proto = req.headers['x-forwarded-proto']?.toString().split(',')[0]?.trim() || req.protocol || 'http';
  const host = req.headers['x-forwarded-host']?.toString().split(',')[0]?.trim() || req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function injectPublicBrandingHtml(templateHtml: string, req: Request): string {
  const b = getPublicBranding();
  const origin = resolveRequestOrigin(req);
  const safeAppName = escapeHtmlAttr(b.appName);
  const safeTitle = escapeHtmlAttr(b.shareTitle);
  const safeDesc = escapeHtmlAttr(b.shareDescription);
  const safeCreator = escapeHtmlAttr(b.creatorName || b.appName);
  const safeImage = escapeHtmlAttr(`${origin}/pwa-512x512.png`);
  const safeUrl = escapeHtmlAttr(`${origin}${req.originalUrl === '/' ? '' : req.path}`);

  const ldJson = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: b.appName,
    description: b.shareDescription,
    applicationCategory: 'EducationalApplication',
    operatingSystem: 'All',
    url: origin,
    ...(b.creatorName
      ? {
          author: {
            '@type': 'Person',
            name: b.creatorName,
            ...(b.creatorRole ? { jobTitle: b.creatorRole } : {}),
          },
        }
      : {}),
  }).replace(/</g, '\\u003c');

  return templateHtml
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${safeDesc}" />`
    )
    .replace(
      /<meta\s+name="author"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="author" content="${safeCreator}" />`
    )
    .replace(
      /<meta\s+property="og:site_name"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:site_name" content="${safeAppName}" />`
    )
    .replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:title" content="${safeTitle}" />`
    )
    .replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:description" content="${safeDesc}" />`
    )
    .replace(
      /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:image" content="${safeImage}" />`
    )
    .replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:url" content="${safeUrl}" />`
    )
    .replace(
      /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:title" content="${safeTitle}" />`
    )
    .replace(
      /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:description" content="${safeDesc}" />`
    )
    .replace(
      /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:image" content="${safeImage}" />`
    )
    .replace(
      /<script\s+type="application\/ld\+json"[^>]*>[\s\S]*?<\/script>/i,
      `<script type="application/ld+json">${ldJson}</script>`
    );
}

app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');

  const origin = req.headers.origin;
  if (origin) {
    if (isOriginAllowed(origin, req.headers.host)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Request-Id');
      res.setHeader('Access-Control-Expose-Headers', 'X-Request-Id');
    } else if (req.path.startsWith('/api')) {
      res.status(403).json({ error: 'Origin not allowed.', errorAr: 'المصدر غير مصرح به.' });
      return;
    }
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

app.use(requestContextMiddleware);

// Per-request database accounting: X-DB-Queries and Server-Timing on every API reply.
// The number is what tells us whether an endpoint is cheap (Turso bills and waits per
// round trip, not per row).
app.use((req: Request, res: Response, next: NextFunction) => {
  if (!req.path.startsWith('/api')) {
    next();
    return;
  }
  const startedAt = Date.now();
  const stats: DbStats = { queries: 0, dbMs: 0 };
  const originalEnd = res.end.bind(res) as (...args: unknown[]) => Response;
  (res as unknown as { end: (...args: unknown[]) => Response }).end = (...args: unknown[]) => {
    if (!res.headersSent) {
      res.setHeader('X-DB-Queries', String(stats.queries));
      res.setHeader('X-DB-Queries-Instance', String(instanceQueries()));
      res.setHeader(
        'Server-Timing',
        `db;dur=${stats.dbMs};desc="${stats.queries} queries", app;dur=${Date.now() - startedAt}`
      );
    }
    return originalEnd(...args);
  };
  runWithDbStats(stats, () => next());
});

app.use(express.json({ limit: '15mb' }));
app.use(cookieParser());

// Mount clean, modular domain routers
app.use('/api', authRouter);
app.use('/api', studyPlanRouter);
app.use('/api', platformRouter);
app.use('/api', materialsRouter);
app.use('/api', aiTutorRouter);
app.use('/api', quizRouter);
app.use('/api', questRouter);
app.use('/api', mindSpaceRouter);
app.use('/api', reportsRouter);
app.use('/api', studyHubRouter);
app.use('/api', flashcardsRouter);
app.use('/api', adminRouter);
app.use('/api', powerToolsRouter);
app.use('/api', creativeStudioRouter);
app.use('/api', appliedTechRouter);

// Unified JSON error handler distinguishing operational, upload, AI, aborted/body-parser, and internal 500 errors
app.use('/api', (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  const requestId = (req as RequestWithContext).requestId;

  const clientBodyErr = classifyClientBodyError(err);
  if (clientBodyErr) {
    if (clientBodyErr.isAborted) {
      structuredLog('warn', 'api_request_aborted', {
        requestId,
        method: req.method,
        path: req.path,
      });
    }
    if (!res.headersSent && !res.writableEnded) {
      res.status(clientBodyErr.statusCode).json({
        error: clientBodyErr.error,
        errorAr: clientBodyErr.errorAr,
        code: clientBodyErr.code,
        requestId,
      });
    }
    return;
  }

  if (err instanceof multer.MulterError) {
    const isSize = err.code === 'LIMIT_FILE_SIZE';
    if (!res.headersSent && !res.writableEnded) {
      res.status(400).json({
        error: isSize ? 'File exceeds the maximum allowed upload size.' : err.message,
        errorAr: isSize ? 'حجم الملف يتجاوز الحد الأقصى المسموح به للرفع.' : 'حدث خطأ أثناء رفع الملف.',
        requestId,
      });
    }
    return;
  }

  if (
    err instanceof AINotConfiguredError ||
    err instanceof AIQuotaExceededError ||
    err instanceof AIUpstreamError
  ) {
    if (!res.headersSent && !res.writableEnded) {
      sendAiRouteError(res, err);
    }
    return;
  }

  if (err instanceof HttpError) {
    if (err.statusCode >= 500) {
      structuredLog('error', 'api_http_error', {
        requestId,
        method: req.method,
        path: req.path,
        statusCode: err.statusCode,
        message: err.message,
      });
    }
    if (!res.headersSent && !res.writableEnded) {
      res.status(err.statusCode).json({
        error: err.expose ? err.message : 'Unexpected server error.',
        errorAr: err.expose ? err.errorAr : 'حدث خطأ غير متوقع في الخادم.',
        ...(err.code ? { code: err.code } : {}),
        requestId,
      });
    }
    return;
  }

  const errObj = err instanceof Error ? err : new Error(String(err || 'Unknown server error'));
  structuredLog('error', 'api_unhandled_error', {
    requestId,
    method: req.method,
    path: req.path,
    errorName: errObj.name,
    message: errObj.message,
    stack: errObj.stack?.split('\n').slice(0, 5).join(' | '),
  });

  if (!res.headersSent && !res.writableEnded) {
    res.status(500).json({
      error: 'Unexpected server error.',
      errorAr: 'حدث خطأ غير متوقع في الخادم.',
      requestId,
    });
  }
});

// Fallback 404 JSON for unmatched API routes so POST/GET /api/* never hangs or returns HTML
app.all('/api/*', (_req: Request, res: Response) => {
  res.status(404).json({
    error: 'API endpoint not found.',
    errorAr: 'مسار الخدمة غير موجود.',
  });
});

// ---------- VITE / STATIC FRONTEND ----------
async function startServer() {
  const server = http.createServer(app);

  if (!IS_PROD) {
    app.get('/manifest.webmanifest', (_req, res) => {
      const b = getPublicBranding();
      res.type('application/manifest+json').json({
        id: '/',
        name: b.shareTitle,
        short_name: b.appName.replace(/\s+/g, '') || 'SmartEdu',
        description: b.shareDescription,
        theme_color: '#17144D',
        background_color: '#0D0A28',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      });
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server },
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
    app.get('*', async (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      try {
        const rawHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf-8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).setHeader('Content-Type', 'text/html').end(injectPublicBrandingHtml(transformed, req));
      } catch (e) {
        next(e);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    // Serve pre-built Brotli files (made by scripts/precompress.mjs) when the browser supports them.
    const BR_TYPES: Record<string, string> = { '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8' };
    app.get('/assets/:file', (req, res, next) => {
      const ext = path.extname(req.params.file);
      const type = BR_TYPES[ext];
      if (!type || !String(req.headers['accept-encoding'] || '').includes('br')) return next();
      const brFile = path.join(distDir, 'assets', path.basename(req.params.file) + '.br');
      if (!fs.existsSync(brFile)) return next();
      res.setHeader('Content-Type', type);
      res.setHeader('Content-Encoding', 'br');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.sendFile(brFile);
    });
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '365d',
        immutable: true,
      })
    );
    app.use(
      express.static(distDir, {
        index: false,
        maxAge: '1h',
      })
    );
    app.get('*', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        const rawHtml = fs.readFileSync(indexFile, 'utf-8');
        res.status(200).setHeader('Content-Type', 'text/html').end(injectPublicBrandingHtml(rawHtml, req));
      } else {
        res.status(503).send('Production bundle not built yet. Run "npm run build" first.');
      }
    });
  }

  if (IS_VERCEL) return; // serverless: no WebSocket hub, no backup timer, no listening port
  initRealtimeWs(server);
  startBackupScheduler();

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Smart Edu server running on http://localhost:${PORT} (${IS_PROD ? 'production' : 'development'} mode, WebSocket /ws/hub ready)`);
  });
}

startServer();

export default app;
