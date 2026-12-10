import { NextResponse } from 'next/server';
import { z } from 'zod';
import { clearSessionCookie } from '@/lib/auth';
import type { UserRole } from '@/types';

const logoutSchema = z
  .object({
    role: z.enum(['teacher', 'student', 'all']).optional().default('all'),
  })
  .optional();

export async function POST(request: Request): Promise<NextResponse> {
  let role: UserRole | 'all' = 'all';

  try {
    const text = await request.text();
    if (text.trim()) {
      const parsed = logoutSchema.safeParse(JSON.parse(text));
      if (parsed.success && parsed.data?.role) {
        role = parsed.data.role;
      }
    }
  } catch {
    // Ignore malformed/empty body and clear all cookies safely
  }

  const response = NextResponse.json({ ok: true, cleared: role }, { status: 200 });
  clearSessionCookie(response, role, request);
  return response;
}
