import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { db, effectiveRole } from './db.ts';

export interface AuthenticatedRequest extends Request {
  user?: {
    id: number;
    email: string;
    fullName: string;
    role: string;
  };
  sessionToken?: string;
}

const SESSION_DURATION_DAYS = 14;
export const SESSION_COOKIE_NAME = 'smart_edu_session';

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 10);
}

export function verifyPassword(password: string, hash: string): boolean {
  return bcrypt.compareSync(password, hash);
}

export function createSession(userId: number): { token: string; expiresAt: string } {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_DURATION_DAYS * 86400 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (user_id, token, expires_at) VALUES (?, ?, ?)').run(
    userId,
    token,
    expiresAt
  );
  return { token, expiresAt };
}

export function deleteSession(token: string): void {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function purgeExpiredSessions(): number {
  const result = db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now')").run();
  return Number(result.changes || 0);
}

// Run periodic expired session cleanup without keeping the event loop alive
const sessionCleanupTimer = setInterval(() => {
  try {
    purgeExpiredSessions();
  } catch {
    // ignore cleanup error during shutdown
  }
}, 60 * 60 * 1000);
sessionCleanupTimer.unref?.();

export function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookieToken = (req as Request & { cookies?: Record<string, string> }).cookies?.[SESSION_COOKIE_NAME];
  if (cookieToken) {
    return cookieToken;
  }
  return null;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.', errorAr: 'يجب تسجيل الدخول أولاً.' });
    return;
  }

  const row = db
    .prepare(`
      SELECT s.token, s.expires_at, u.id, u.email, u.full_name, u.role, COALESCE(u.is_active, 1) as is_active
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token = ?
    `)
    .get(token) as
    | {
        token: string;
        expires_at: string;
        id: number;
        email: string;
        full_name: string;
        role: string;
        is_active: number;
      }
    | undefined;

  if (!row || new Date(row.expires_at).getTime() < Date.now()) {
    if (row) deleteSession(token);
    res.status(401).json({ error: 'Session expired. Please login again.', errorAr: 'انتهت الجلسة. يرجى تسجيل الدخول مرة أخرى.' });
    return;
  }

  if (row.is_active === 0) {
    deleteSession(token);
    res.status(403).json({
      error: 'This account has been suspended by the platform owner.',
      errorAr: 'تم إيقاف هذا الحساب من قِبل مالك المنصة.',
    });
    return;
  }

  req.user = {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: effectiveRole(row.email, row.role),
  };
  req.sessionToken = row.token;
  next();
}

// Sliding-window rate limiter per IP + bucket with bounded memory pruning
const buckets = new Map<string, number[]>();
const bucketWindows = new Map<string, number>();

const rateCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, timestamps] of buckets.entries()) {
    const windowMs = bucketWindows.get(key) || 120_000;
    const active = timestamps.filter((ts) => now - ts < windowMs);
    if (active.length === 0) {
      buckets.delete(key);
      bucketWindows.delete(key);
    } else {
      buckets.set(key, active);
    }
  }
}, 5 * 60 * 1000);
rateCleanupTimer.unref?.();

export function rateLimit(bucketName: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const authReq = req as AuthenticatedRequest;
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const actorKey = authReq.user?.id ? `u:${authReq.user.id}` : `ip:${ip}`;
    const key = `${bucketName}:${actorKey}`;
    const now = Date.now();
    const history = (buckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (history.length === 0) {
      buckets.delete(key);
      bucketWindows.delete(key);
    }
    if (history.length >= maxRequests) {
      res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
        errorAr: 'طلبات كثيرة جداً. يرجى الانتظار قليلاً والمحاولة مرة أخرى.',
      });
      return;
    }
    history.push(now);
    buckets.set(key, history);
    bucketWindows.set(key, windowMs);
    next();
  };
}
