import crypto from 'node:crypto';
import type express from 'express';
import { getSetting, setSetting } from './db.js';

const COOKIE_NAME = 'hesabyar_session';

function getSessionSecret(): string {
  let secret = getSetting('session_secret').trim();
  if (!secret) {
    secret = crypto.randomBytes(32).toString('hex');
    setSetting('session_secret', secret);
  }
  return secret;
}

export function getAppPassword(): string {
  return getSetting('app_password').trim() || (process.env.APP_PASSWORD || '').trim();
}

export function setAppPassword(password: string): void {
  setSetting('app_password', password.trim());
}

export function isAuthEnabled(): boolean {
  return getAppPassword().length > 0;
}

function signToken(expTs: number): string {
  const payload = String(expTs);
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('hex');
  return `${payload}.${sig}`;
}

function verifyToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const exp = Number(payload);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  const expected = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

function parseCookies(cookieHeader?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

export function isRequestAuthenticated(req: express.Request): boolean {
  if (!isAuthEnabled()) return true;
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[COOKIE_NAME];
  return Boolean(token && verifyToken(token));
}

export function setSessionCookie(req: express.Request, res: express.Response): void {
  const maxAgeSec = 30 * 24 * 60 * 60; // 30 days
  const token = signToken(Date.now() + maxAgeSec * 1000);
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const secureAttr = isHttps ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secureAttr}`,
  );
}

// Simple in-memory brute-force protection for login (max 10 failures per IP per 15 min)
const loginFailures = new Map<string, { count: number; resetAt: number }>();

export function checkLoginRateLimit(ip: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  const entry = loginFailures.get(ip);
  if (!entry || entry.resetAt <= now) return { allowed: true };
  if (entry.count >= 10) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

export function recordLoginFailure(ip: string): void {
  const now = Date.now();
  const entry = loginFailures.get(ip);
  if (!entry || entry.resetAt <= now) {
    loginFailures.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
  } else {
    entry.count += 1;
  }
}

export function clearLoginFailures(ip: string): void {
  loginFailures.delete(ip);
}

export function clearSessionCookie(res: express.Response): void {
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
  );
}

export function requireAuthMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): void {
  // Always allow health check, auth routes, and token-protected SMS webhook
  if (
    req.path === '/health' ||
    req.path.startsWith('/auth/') ||
    req.path === '/webhook/sms'
  ) {
    return next();
  }
  if (!isRequestAuthenticated(req)) {
    res.status(401).json({ error: 'لطفاً ابتدا وارد حساب کاربری شوید.', auth_required: true });
    return;
  }
  next();
}
