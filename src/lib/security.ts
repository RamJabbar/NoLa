import crypto from 'node:crypto';
import type { BoardElement } from '@/types';

/**
 * Unambiguous uppercase alphanumeric characters:
 * excludes 0, O, 1, I, L to prevent misreading class codes on classroom projectors.
 */
const UNAMBIGUOUS_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

const VALID_BOARD_TYPES = new Set([
  'text',
  'concept_map',
  'list',
  'table',
  'translation',
  'groups',
  'vocab_card',
  'sentence_analysis',
  'language_compare',
  'sketch',
]);

/**
 * Escapes HTML special characters for safe rendering in HTML contexts.
 */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Sanitizes untrusted user text:
 * - removes null bytes and control characters (retaining \n and \t)
 * - strips <script> / <style> blocks and HTML tags
 * - trims and enforces maxLength
 */
export function sanitizeText(input: unknown, maxLength = 4000): string {
  if (typeof input !== 'string') {
    return '';
  }

  let cleaned = input
    // Remove null bytes and control chars except \n (0x0A) and \t (0x09)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    // Remove script/style tags and their contents
    .replace(/<\s*(script|style)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    // Strip remaining HTML tags (including unclosed tags)
    .replace(/<\/?[a-zA-Z][^>]*>?/g, '')
    // Neutralize javascript:/vbscript:/data: URI injections if present inline
    .replace(/\b(?:javascript|vbscript|data):/gi, '')
    .trim();

  if (maxLength > 0 && cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength);
  }

  return cleaned;
}

/**
 * Sanitizes student nicknames (single line, max 32 chars, safe punctuation).
 */
export function sanitizeNickname(input: unknown): string {
  const cleaned = sanitizeText(input, 64)
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 32);
}

/**
 * Normalizes and validates class code input (uppercase alphanumeric).
 */
export function normalizeClassCode(input: unknown): string {
  if (typeof input !== 'string') return '';
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

/**
 * Recursively sanitizes plain JSON values inside a BoardElement content payload.
 */
function sanitizeContentValue(value: unknown, depth = 0): unknown {
  if (depth > 6) {
    return null;
  }
  if (typeof value === 'string') {
    return sanitizeText(value, 5000);
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'boolean' || value === null) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 200).map((item) => sanitizeContentValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    const entries = Object.entries(value as Record<string, unknown>).slice(0, 100);
    for (const [k, v] of entries) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') {
        continue;
      }
      const cleanKey = sanitizeText(k, 80);
      if (cleanKey) {
        out[cleanKey] = sanitizeContentValue(v, depth + 1);
      }
    }
    return out;
  }
  return undefined;
}

/**
 * Sanitizes an array of BoardElement objects before persistence or broadcast.
 */
export function sanitizeBoardElements(elements: unknown): BoardElement[] {
  if (!Array.isArray(elements)) {
    return [];
  }

  const now = new Date().toISOString();
  const sanitized: BoardElement[] = [];

  for (const raw of elements.slice(0, 150)) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const type = typeof item.type === 'string' && VALID_BOARD_TYPES.has(item.type)
      ? (item.type as BoardElement['type'])
      : 'text';

    const id = sanitizeText(item.id, 80) || generateId('el');
    const x = typeof item.x === 'number' && Number.isFinite(item.x) ? Math.max(-5000, Math.min(10000, item.x)) : 40;
    const y = typeof item.y === 'number' && Number.isFinite(item.y) ? Math.max(-5000, Math.min(10000, item.y)) : 40;
    const width = typeof item.width === 'number' && Number.isFinite(item.width) ? Math.max(120, Math.min(2400, item.width)) : 320;
    const height = typeof item.height === 'number' && Number.isFinite(item.height) ? Math.max(80, Math.min(2400, item.height)) : 200;

    const cleanContent = sanitizeContentValue(item.content ?? {}, 0);
    const contentObj =
      cleanContent && typeof cleanContent === 'object' && !Array.isArray(cleanContent)
        ? (cleanContent as Record<string, unknown>)
        : {};

    const el: BoardElement = {
      id,
      type,
      x,
      y,
      width,
      height,
      content: contentObj,
      createdAt: typeof item.createdAt === 'string' && item.createdAt ? item.createdAt.slice(0, 40) : now,
      updatedAt: typeof item.updatedAt === 'string' && item.updatedAt ? item.updatedAt.slice(0, 40) : now,
    };

    if (typeof item.title === 'string') {
      el.title = sanitizeText(item.title, 200);
    }
    if (typeof item.color === 'string') {
      const color = item.color.trim();
      if (/^(#[0-9a-fA-F]{3,8}|[a-zA-Z0-9_-]{1,32})$/.test(color)) {
        el.color = color;
      }
    }
    if (item.language === 'id' || item.language === 'en' || item.language === 'de') {
      el.language = item.language;
    }
    if (typeof item.isDraft === 'boolean') {
      el.isDraft = item.isDraft;
    }
    if (typeof item.sourceElementId === 'string' && item.sourceElementId.trim()) {
      el.sourceElementId = sanitizeText(item.sourceElementId, 80);
    }

    sanitized.push(el);
  }

  return sanitized;
}

/**
 * Generates a cryptographically random, unambiguous 6-character class join code.
 */
export function generateClassCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += UNAMBIGUOUS_ALPHABET[crypto.randomInt(0, UNAMBIGUOUS_ALPHABET.length)];
  }
  return code;
}

/**
 * Generates a cryptographically random URL-safe share token (e.g. for Mading / Materials).
 */
export function generateShareToken(byteLength = 18): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

/**
 * Generates an unambiguous short share code for cross-class Challenges.
 */
export function generateShareCode(length = 8): string {
  return generateClassCode(length);
}

/**
 * Generates a cryptographically random entity ID with an optional prefix.
 */
export function generateId(prefix?: string): string {
  const uuid = crypto.randomUUID();
  return prefix ? `${prefix}-${uuid}` : uuid;
}

// ============================================================================
// Server-Side Sliding-Window Rate Limiter
// ============================================================================

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  maxBuckets?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSeconds: number;
}

export class SlidingWindowRateLimiter {
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly maxBuckets: number;
  private readonly buckets = new Map<string, number[]>();

  constructor(options: RateLimitOptions) {
    this.windowMs = Math.max(1000, options.windowMs);
    this.maxRequests = Math.max(1, options.maxRequests);
    this.maxBuckets = options.maxBuckets ?? 5000;
  }

  check(key: string, now = Date.now()): RateLimitResult {
    const windowStart = now - this.windowMs;
    const existing = this.buckets.get(key) ?? [];
    const recent = existing.filter((ts) => ts > windowStart);

    if (recent.length >= this.maxRequests) {
      const oldestInWindow = recent[0] ?? now;
      const resetAt = oldestInWindow + this.windowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
      this.buckets.set(key, recent);
      return {
        allowed: false,
        limit: this.maxRequests,
        remaining: 0,
        resetAt,
        retryAfterSeconds,
      };
    }

    recent.push(now);
    this.buckets.set(key, recent);

    if (this.buckets.size > this.maxBuckets) {
      this.prune(now);
    }

    const oldestInWindow = recent[0] ?? now;
    const resetAt = oldestInWindow + this.windowMs;
    return {
      allowed: true,
      limit: this.maxRequests,
      remaining: Math.max(0, this.maxRequests - recent.length),
      resetAt,
      retryAfterSeconds: 0,
    };
  }

  reset(key?: string): void {
    if (key) {
      this.buckets.delete(key);
    } else {
      this.buckets.clear();
    }
  }

  private prune(now: number): void {
    const windowStart = now - this.windowMs;
    for (const [k, timestamps] of this.buckets.entries()) {
      const recent = timestamps.filter((ts) => ts > windowStart);
      if (recent.length === 0) {
        this.buckets.delete(k);
      } else {
        this.buckets.set(k, recent);
      }
    }
  }
}

export function createRateLimiter(options: RateLimitOptions): SlidingWindowRateLimiter {
  return new SlidingWindowRateLimiter(options);
}

const globalForRateLimit = globalThis as unknown as {
  __nolaAiRateLimiter?: SlidingWindowRateLimiter;
  __nolaPinRateLimiter?: SlidingWindowRateLimiter;
};

function getPinRateLimiter(): SlidingWindowRateLimiter {
  if (!globalForRateLimit.__nolaPinRateLimiter) {
    globalForRateLimit.__nolaPinRateLimiter = new SlidingWindowRateLimiter({
      maxRequests: 12,
      windowMs: 5 * 60_000,
    });
  }
  return globalForRateLimit.__nolaPinRateLimiter;
}

/**
 * Limits 4-digit PIN verification attempts per client+class+nickname to block brute force
 * without blocking classmates sharing a school NAT IP.
 */
export function checkStudentPinRateLimit(key: string): RateLimitResult {
  return getPinRateLimiter().check(key);
}

function getAiRateLimiter(): SlidingWindowRateLimiter {
  if (!globalForRateLimit.__nolaAiRateLimiter) {
    const maxRequests = Number.parseInt(process.env.NOLA_AI_RATE_LIMIT_MAX || '30', 10);
    const windowMs = Number.parseInt(process.env.NOLA_AI_RATE_LIMIT_WINDOW_MS || '60000', 10);
    globalForRateLimit.__nolaAiRateLimiter = new SlidingWindowRateLimiter({
      maxRequests: Number.isFinite(maxRequests) && maxRequests > 0 ? maxRequests : 30,
      windowMs: Number.isFinite(windowMs) && windowMs >= 1000 ? windowMs : 60_000,
    });
  }
  return globalForRateLimit.__nolaAiRateLimiter;
}

/**
 * Extracts a client identifier from Request headers for server-side rate limiting.
 */
export function getClientIdentifier(request: Request, userId?: string): string {
  if (userId) {
    return `user:${userId}`;
  }
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const firstIp = forwarded.split(',')[0]?.trim();
    if (firstIp) return `ip:${firstIp}`;
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return `ip:${realIp}`;
  return 'ip:local';
}

/**
 * Applies the shared sliding-window rate limiter for AI endpoints.
 */
export function checkAiRateLimit(key: string): RateLimitResult {
  return getAiRateLimiter().check(key);
}
