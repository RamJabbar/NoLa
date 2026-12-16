import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';

// Must run before any `next` or `next/server` import (ESM hoists static imports in source order).
if (typeof (globalThis as Record<string, unknown>).AsyncLocalStorage !== 'function') {
  (globalThis as Record<string, unknown>).AsyncLocalStorage = AsyncLocalStorage;
}

// Auto-load .env and .env.local before any server module reads process.env at module init time.
for (const envFile of ['.env', '.env.local']) {
  const envPath = path.resolve(process.cwd(), envFile);
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(envPath);
    } catch {
      // Ignore parse errors; Next.js also loads env files
    }
  }
}
