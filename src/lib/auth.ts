import crypto from 'node:crypto';
import type { NextResponse } from 'next/server';
import type {
  AdminSessionUser,
  SessionUser,
  StudentSessionUser,
  TeacherSessionUser,
  UserRole,
} from '@/types';

/**
 * Single unified HTTP-only session cookie holding an HMAC-SHA256 (HS256) JWT.
 * Storing only one session token per browser prevents dual Teacher + Student logins.
 */
export const AUTH_COOKIE_NAME = 'nola_auth_token';
export const TEACHER_COOKIE_NAME = AUTH_COOKIE_NAME;
export const STUDENT_COOKIE_NAME = AUTH_COOKIE_NAME;

const LEGACY_COOKIE_NAMES = ['nola_teacher_session', 'nola_student_session'] as const;

export const MIN_PASSWORD_LENGTH = 8;

const DEFAULT_JWT_TTL_SECONDS = 60 * 60 * 24; // 24 hours — online-only roles (admin/superadmin)
export const OFFLINE_ROLE_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days sliding — Teacher & Student PWA offline support
const MIN_PROD_TTL_SECONDS = 300;
const MAX_PROD_TTL_SECONDS = 60 * 60 * 24 * 7;
const CLOCK_SKEW_LEEWAY_SECONDS = 30;
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 } as const;

const DEV_FALLBACK_SECRET = 'nola-local-dev-secret-change-in-production-2026';

function getAuthSecret(): string {
  const configured = process.env.NOLA_AUTH_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('NOLA_AUTH_SECRET must be configured with at least 16 characters.');
  }
  return DEV_FALLBACK_SECRET;
}

export function getProductionJwtTtlSeconds(): number {
  const raw = Number(process.env.NOLA_JWT_TTL_SECONDS);
  if (Number.isFinite(raw) && raw >= MIN_PROD_TTL_SECONDS) {
    return Math.min(Math.floor(raw), MAX_PROD_TTL_SECONDS);
  }
  return DEFAULT_JWT_TTL_SECONDS;
}

// ============================================================================
// Password & Optional PIN Hashing (scrypt + constant-time verification)
// ============================================================================

/**
 * Hashes a password or optional PIN using Node's crypto.scryptSync with CSPRNG salt.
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
 * Fast CSPRNG-salted PBKDF2-SHA256 hash (~2ms per account) for massive JS sandbox batches.
 */
export function hashPasswordBatch(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.pbkdf2Sync(plain, salt, 10_000, 32, 'sha256');
  return `pbkdf2_sha256$10000$${salt}$${derived.toString('hex')}`;
}

/**
 * Verifies a plaintext secret against a stored scrypt or PBKDF2-SHA256 hash in constant time.
 */
export function verifySecret(plain: string, storedHash: string): boolean {
  if (!plain || !storedHash) return false;
  const parts = storedHash.split('$');

  if (parts[0] === 'scrypt' && parts.length === 3) {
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

  if (parts[0] === 'pbkdf2_sha256' && parts.length === 4) {
    const iterations = Number(parts[1]);
    const salt = parts[2];
    const expectedHex = parts[3];
    if (!Number.isFinite(iterations) || iterations < 10_000 || !salt || !expectedHex) {
      return false;
    }
    try {
      const expectedBuf = Buffer.from(expectedHex, 'hex');
      const actualBuf = crypto.pbkdf2Sync(plain, salt, iterations, expectedBuf.length, 'sha256');
      if (actualBuf.length !== expectedBuf.length) {
        return false;
      }
      return crypto.timingSafeEqual(actualBuf, expectedBuf);
    } catch {
      return false;
    }
  }

  return false;
}

export const verifyPassword = verifySecret;
export const verifyPin = verifySecret;

// ============================================================================
// Standard RFC 7519 HS256 (HMAC-SHA256) JWT Signing & Verification
// ============================================================================

const JWT_HEADER_B64 = Buffer.from(
  JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
  'utf8'
).toString('base64url');

export interface JwtDeviceMeta {
  fpHash?: string;
  devName?: string;
  lastLoginAt?: string;
}

export interface JwtClaims {
  sub: string;
  role: UserRole;
  isGuru: boolean;
  user: SessionUser;
  iss: 'nola-auth';
  aud: 'nola-web';
  jti: string;
  iat: number;
  nbf: number;
  exp: number;
  fpHash?: string;
  devName?: string;
  lastLoginAt?: string;
}

export interface IssuedJwtResult {
  token: string;
  tokenType: 'Bearer';
  expiresIn: number;
  expiresAt: string;
  claims: JwtClaims;
}

function hmacSha256Base64Url(input: string): string {
  return crypto
    .createHmac('sha256', getAuthSecret())
    .update(input)
    .digest('base64url');
}

/**
 * Signs a SessionUser into a standard RFC 7519 HS256 JWT along with expiry metadata.
 */
export function getDefaultTtlForRole(role: UserRole): number {
  if (role === 'teacher' || role === 'student') {
    return OFFLINE_ROLE_TTL_SECONDS;
  }
  return getProductionJwtTtlSeconds();
}

export function issueAuthToken(
  user: SessionUser,
  ttlSeconds = getDefaultTtlForRole(user.role),
  deviceMeta?: JwtDeviceMeta
): IssuedJwtResult {
  const nowSec = Math.floor(Date.now() / 1000);
  const exp = nowSec + ttlSeconds;
  const claims: JwtClaims = {
    sub: user.id,
    role: user.role,
    isGuru: user.role === 'teacher',
    user,
    iss: 'nola-auth',
    aud: 'nola-web',
    jti: crypto.randomBytes(16).toString('hex'),
    iat: nowSec,
    nbf: nowSec,
    exp,
    ...(deviceMeta?.fpHash ? { fpHash: deviceMeta.fpHash.slice(0, 64) } : {}),
    ...(deviceMeta?.devName ? { devName: deviceMeta.devName.slice(0, 80) } : {}),
    ...(deviceMeta?.lastLoginAt ? { lastLoginAt: deviceMeta.lastLoginAt } : {}),
  };
  const encodedPayload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const signingInput = `${JWT_HEADER_B64}.${encodedPayload}`;
  const signature = hmacSha256Base64Url(signingInput);
  return {
    token: `${signingInput}.${signature}`,
    tokenType: 'Bearer',
    expiresIn: ttlSeconds,
    expiresAt: new Date(exp * 1000).toISOString(),
    claims,
  };
}

/**
 * Signs a SessionUser into a standard HS256 JWT string.
 */
export function signSessionToken(
  user: SessionUser,
  ttlSeconds = getProductionJwtTtlSeconds()
): string {
  return issueAuthToken(user, ttlSeconds).token;
}

/**
 * Verifies an HS256 JWT signature (constant-time), algorithm header, issuer, audience, nbf, and exp.
 */
export function verifyJwtClaims(token: string | null | undefined): JwtClaims | null {
  if (!token || typeof token !== 'string') return null;
  const trimmed = token.trim();
  const segments = trimmed.split('.');
  if (segments.length !== 3) return null;

  const [headerB64, payloadB64, providedSig] = segments;
  if (!headerB64 || !payloadB64 || !providedSig) return null;

  // Reject algorithm confusion / "alg: none" before trusting payload
  try {
    const header = JSON.parse(
      Buffer.from(headerB64, 'base64url').toString('utf8')
    ) as { alg?: string; typ?: string };
    if (header?.alg !== 'HS256' || (header.typ && header.typ !== 'JWT')) {
      return null;
    }
  } catch {
    return null;
  }

  const expectedSig = hmacSha256Base64Url(`${headerB64}.${payloadB64}`);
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
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as JwtClaims;
    if (!parsed || typeof parsed !== 'object' || !parsed.user) {
      return null;
    }
    if (parsed.iss !== 'nola-auth' || parsed.aud !== 'nola-web') {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof parsed.exp !== 'number' || parsed.exp <= nowSec) {
      return null;
    }
    if (typeof parsed.nbf === 'number' && parsed.nbf > nowSec + CLOCK_SKEW_LEEWAY_SECONDS) {
      return null;
    }
    const user = parsed.user;
    if (
      user.role !== 'teacher' &&
      user.role !== 'student' &&
      user.role !== 'admin' &&
      user.role !== 'superadmin'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function verifySessionToken(token: string | null | undefined): SessionUser | null {
  return verifyJwtClaims(token)?.user ?? null;
}

// ============================================================================
// Password Reset Token Helpers (HMAC-SHA256 signed, 15-min TTL)
// ============================================================================

interface ResetTokenPayload {
  sub: string;
  role: UserRole;
  email: string;
  pwSig: string;
  purpose: 'password_reset';
  exp: number;
}

function passwordFingerprint(passwordHash: string): string {
  return crypto.createHash('sha256').update(passwordHash).digest('hex').slice(0, 16);
}

export function signPasswordResetToken(params: {
  id: string;
  role: UserRole;
  email: string;
  passwordHash: string;
}): string {
  const payload: ResetTokenPayload = {
    sub: params.id,
    role: params.role,
    email: params.email.toLowerCase(),
    pwSig: passwordFingerprint(params.passwordHash),
    purpose: 'password_reset',
    exp: Math.floor(Date.now() / 1000) + 60 * 15,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacSha256Base64Url(`reset.${encoded}`);
  return `${encoded}.${sig}`;
}

export function verifyPasswordResetToken(
  token: string,
  currentPasswordHash: string
): ResetTokenPayload | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = hmacSha256Base64Url(`reset.${encoded}`);
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as ResetTokenPayload;
    if (
      parsed.purpose !== 'password_reset' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Math.floor(Date.now() / 1000) ||
      parsed.pwSig !== passwordFingerprint(currentPasswordHash)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// ============================================================================
// Single-Session HTTP Cookie & Bearer Header Helpers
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

export function extractBearerToken(request?: Request): string | undefined {
  if (!request) return undefined;
  const authHeader = request.headers.get('authorization') ?? request.headers.get('Authorization');
  if (!authHeader) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match?.[1]?.trim() || undefined;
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

export function getCookieNameForRole(_role: UserRole): string {
  return AUTH_COOKIE_NAME;
}

/**
 * Sets the single HTTP-only HS256 JWT cookie and clears legacy dual-role cookies.
 * Guarantees at most ONE active account session per browser.
 */
export function setSessionCookie(
  response: NextResponse,
  user: SessionUser,
  options?: { request?: Request; ttlSeconds?: number; token?: string; deviceMeta?: JwtDeviceMeta }
): IssuedJwtResult {
  const ttlSeconds = options?.ttlSeconds ?? getDefaultTtlForRole(user.role);
  const issued = issueAuthToken(user, ttlSeconds, options?.deviceMeta);
  const secure = shouldUseSecureCookie(options?.request);

  response.cookies.set(AUTH_COOKIE_NAME, options?.token ?? issued.token, {
    httpOnly: true,
    sameSite: 'lax',
    secure,
    path: '/',
    maxAge: ttlSeconds,
  });

  // Purge legacy dual-role cookies so browsers never hold teacher + student simultaneously
  for (const legacyName of LEGACY_COOKIE_NAMES) {
    response.cookies.set(legacyName, '', {
      httpOnly: true,
      sameSite: 'lax',
      secure,
      path: '/',
      maxAge: 0,
    });
  }

  return issued;
}

/**
 * Clears active unified session cookie (and any legacy cookies) on a NextResponse.
 */
export function clearSessionCookie(
  response: NextResponse,
  _role: UserRole | 'all' = 'all',
  request?: Request
): void {
  const secure = shouldUseSecureCookie(request);
  for (const name of [AUTH_COOKIE_NAME, ...LEGACY_COOKIE_NAMES]) {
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

async function readActiveJwt(request?: Request): Promise<string | undefined> {
  const bearer = extractBearerToken(request);
  if (bearer) return bearer;
  return readCookieValue(AUTH_COOKIE_NAME, request);
}

/**
 * Reads and verifies the current JWT claims (from Bearer header or unified cookie).
 */
export async function getActiveJwtClaims(request?: Request): Promise<JwtClaims | null> {
  const token = await readActiveJwt(request);
  return verifyJwtClaims(token);
}

/**
 * Reads and verifies the current session ONLY if the active single account is a Teacher.
 */
export async function getTeacherSession(
  request?: Request
): Promise<TeacherSessionUser | null> {
  const token = await readActiveJwt(request);
  const user = verifySessionToken(token);
  return user?.role === 'teacher' ? user : null;
}

/**
 * Reads and verifies the current session ONLY if the active single account is a Student.
 */
export async function getStudentSession(
  request?: Request
): Promise<StudentSessionUser | null> {
  const token = await readActiveJwt(request);
  const user = verifySessionToken(token);
  return user?.role === 'student' ? user : null;
}

/**
 * Reads and verifies the current session if active account is Admin or Superadmin.
 */
export async function getAdminSession(
  request?: Request
): Promise<AdminSessionUser | null> {
  const token = await readActiveJwt(request);
  const user = verifySessionToken(token);
  return user?.role === 'admin' || user?.role === 'superadmin' ? user : null;
}

/**
 * Reads and verifies the current session ONLY if active account is Superadmin.
 */
export async function getSuperadminSession(
  request?: Request
): Promise<AdminSessionUser | null> {
  const admin = await getAdminSession(request);
  return admin?.role === 'superadmin' ? admin : null;
}

/**
 * Returns mutually exclusive `{ teacher, student, admin }` based on the single active JWT.
 * Only ONE role will EVER be non-null at a time in one browser session.
 */
export async function getBothSessions(request?: Request): Promise<{
  teacher: TeacherSessionUser | null;
  student: StudentSessionUser | null;
  admin: AdminSessionUser | null;
}> {
  const token = await readActiveJwt(request);
  const user = verifySessionToken(token);
  if (user?.role === 'teacher') {
    return { teacher: user, student: null, admin: null };
  }
  if (user?.role === 'student') {
    return { teacher: null, student: user, admin: null };
  }
  if (user?.role === 'admin' || user?.role === 'superadmin') {
    return { teacher: null, student: null, admin: user };
  }
  return { teacher: null, student: null, admin: null };
}

/**
 * Reads the active session (single account).
 */
export async function getSession(
  request?: Request,
  _preferredRole?: UserRole
): Promise<SessionUser | null> {
  const token = await readActiveJwt(request);
  return verifySessionToken(token);
}
