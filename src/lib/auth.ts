import crypto from 'node:crypto';
import type { NextResponse } from 'next/server';
import type {
  SessionUser,
  StudentSessionUser,
  TeacherSessionUser,
  UserRole,
} from '@/types';

export const TEACHER_COOKIE_NAME = 'nola_teacher_session';
export const STUDENT_COOKIE_NAME = 'nola_student_session';

const DEFAULT_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 } as const;

const DEV_FALLBACK_SECRET = 'nola-local-dev-secret-change-in-production-2026';
let warnedMissingSecret = false;

function getAuthSecret(): string {
  const configured = process.env.NOLA_AUTH_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production' && !warnedMissingSecret) {
    warnedMissingSecret = true;
    console.warn(
      '[NoLa Auth] NOLA_AUTH_SECRET is not set; using local fallback secret. Set NOLA_AUTH_SECRET in production.'
    );
  }
  return DEV_FALLBACK_SECRET;
}

// ============================================================================
// Scrypt Password & Optional Student PIN Hashing
// ============================================================================

/**
 * Hashes a password or optional student PIN using Node's built-in crypto.scryptSync.
 * Format: scrypt$<saltHex>$<derivedKeyHex>
 */
export function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, SCRYPT_KEY_LENGTH, SCRYPT_OPTIONS);
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

export const hashPassword = hashSecret;
export const hashPin = hashSecret;

/**
 * Verifies a plaintext password or PIN against a stored scrypt hash in constant time.
 */
export function verifySecret(plain: string, storedHash: string): boolean {
  if (!plain || !storedHash) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const actualBuf = crypto.scryptSync(plain, salt, expectedBuf.length, SCRYPT_OPTIONS);
    if (actualBuf.length !== expectedBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  } catch {
    return false;
  }
}

export const verifyPassword = verifySecret;
export const verifyPin = verifySecret;

// ============================================================================
// HMAC-SHA256 Signed Session Tokens
// ============================================================================

interface SignedTokenPayload {
  user: SessionUser;
  iat: number;
  exp: number;
}

function signPayload(encodedPayload: string): string {
  return crypto
    .createHmac('sha256', getAuthSecret())
    .update(encodedPayload)
    .digest('base64url');
}

/**
 * Signs a SessionUser into a compact HMAC-SHA256 token (<base64url-payload>.<base64url-sig>).
 */
export function signSessionToken(
  user: SessionUser,
  ttlSeconds = DEFAULT_SESSION_TTL_SECONDS
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: SignedTokenPayload = {
    user,
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signPayload(encodedPayload);
  return `${encodedPayload}.${signature}`;
}

/**
 * Verifies an HMAC-SHA256 signed session token and returns the SessionUser if valid and unexpired.
 */
export function verifySessionToken(token: string | null | undefined): SessionUser | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) return null;

  const encodedPayload = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  const expectedSig = signPayload(encodedPayload);

  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as SignedTokenPayload;
    if (!parsed || typeof parsed !== 'object' || !parsed.user) {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof parsed.exp !== 'number' || parsed.exp <= nowSec) {
      return null;
    }
    const user = parsed.user;
    if (user.role !== 'teacher' && user.role !== 'student') {
      return null;
    }
    return user;
  } catch {
    return null;
  }
}

// ============================================================================
// HTTP-Only Cookie Helpers (supports Teacher & Student sessions side-by-side)
// ============================================================================

/**
 * Parses a raw HTTP Cookie header string into a key/value map.
 */
export function parseCookieHeader(cookieHeader: string | null | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function shouldUseSecureCookie(request?: Request): boolean {
  if (process.env.NOLA_COOKIE_SECURE === 'true') return true;
  if (process.env.NOLA_COOKIE_SECURE === 'false') return false;
  if (request) {
    const proto = request.headers.get('x-forwarded-proto');
    if (proto === 'https') return true;
    if (request.url.startsWith('https://')) return true;
  }
  return false;
}

export function getCookieNameForRole(role: UserRole): string {
  return role === 'teacher' ? TEACHER_COOKIE_NAME : STUDENT_COOKIE_NAME;
}

/**
 * Sets an HTTP-only HMAC-signed session cookie on a NextResponse.
 */
export function setSessionCookie(
  response: NextResponse,
  user: SessionUser,
  options?: { request?: Request; ttlSeconds?: number }
): void {
  const ttlSeconds = options?.ttlSeconds ?? DEFAULT_SESSION_TTL_SECONDS;
  const token = signSessionToken(user, ttlSeconds);
  const cookieName = getCookieNameForRole(user.role);

  response.cookies.set(cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: shouldUseSecureCookie(options?.request),
    path: '/',
    maxAge: ttlSeconds,
  });
}

/**
 * Clears Teacher, Student, or both session cookies on a NextResponse.
 */
export function clearSessionCookie(
  response: NextResponse,
  role: UserRole | 'all' = 'all',
  request?: Request
): void {
  const secure = shouldUseSecureCookie(request);
  const names =
    role === 'all'
      ? [TEACHER_COOKIE_NAME, STUDENT_COOKIE_NAME]
      : [getCookieNameForRole(role)];

  for (const name of names) {
    response.cookies.set(name, '', {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
      maxAge: 0,
    });
  }
}

async function readCookieValue(name: string, request?: Request): Promise<string | undefined> {
  if (request) {
    const parsed = parseCookieHeader(request.headers.get('cookie'));
    return parsed[name];
  }
  try {
    const { cookies } = await import('next/headers');
    const cookieStore = await cookies();
    return cookieStore.get(name)?.value;
  } catch {
    return undefined;
  }
}

/**
 * Reads and verifies the current Teacher session cookie.
 */
export async function getTeacherSession(
  request?: Request
): Promise<TeacherSessionUser | null> {
  const token = await readCookieValue(TEACHER_COOKIE_NAME, request);
  const user = verifySessionToken(token);
  return user?.role === 'teacher' ? user : null;
}

/**
 * Reads and verifies the current Student session cookie.
 */
export async function getStudentSession(
  request?: Request
): Promise<StudentSessionUser | null> {
  const token = await readCookieValue(STUDENT_COOKIE_NAME, request);
  const user = verifySessionToken(token);
  return user?.role === 'student' ? user : null;
}

/**
 * Reads both active Teacher and Student sessions (useful for dual-tab classroom demos).
 */
export async function getBothSessions(request?: Request): Promise<{
  teacher: TeacherSessionUser | null;
  student: StudentSessionUser | null;
}> {
  const [teacher, student] = await Promise.all([
    getTeacherSession(request),
    getStudentSession(request),
  ]);
  return { teacher, student };
}

/**
 * Reads the active session, preferring teacher unless preferredRole is specified.
 */
export async function getSession(
  request?: Request,
  preferredRole?: UserRole
): Promise<SessionUser | null> {
  const { teacher, student } = await getBothSessions(request);
  if (preferredRole === 'student') {
    return student ?? teacher ?? null;
  }
  return teacher ?? student ?? null;
}
