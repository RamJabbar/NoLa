import {
  ManagementError,
  type ProvisionResult,
} from '@/lib/admin/provisioning';
import { sanitizeText } from '@/lib/security';
import type { AdminSessionUser, MapelCode } from '@/types';

const MAX_SANDBOX_OPERATIONS = 500;

export interface AgentPlan {
  target: 'admin' | 'teacher' | 'student' | 'class';
  toolName: 'createAdmin' | 'createTeacher' | 'createStudent' | 'createClass';
  mode: 'named_list' | 'batch_range';
  estimatedCount: number;
  summary: string;
  script: string;
}

export interface SandboxExecutionReport {
  ok: boolean;
  script: string;
  logs: string[];
  summary: {
    totalOperations: number;
    created: number;
    skipped: number;
    errors: number;
  };
  results: ProvisionResult[];
  durationMs: number;
}

function slugifyEmailLocal(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '') || 'user'
  );
}

function padNumber(num: number, width = 3): string {
  return String(num).padStart(width, '0');
}

function extractNamesList(prompt: string, forClass: boolean): string[] {
  const pattern = forClass
    ? /(?:kelas|classes?)\s+(?:bernama|dengan\s+nama\s+)?([^\n.]+?)(?=\s+(?:bahasa|mapel|dengan\s+bahasa|sebanyak)\b|$)/i
    : /(?:dengan\s+nama|bernama|nama|names?)\s+([^\n.]+?)(?=\s+(?:dan\s+masing|masing[- ]masing|dengan\s+password|password(?:nya)?|pw(?:nya)?|mapel|kelas|nis|sebanyak)\b|$)/i;

  const match = pattern.exec(prompt);
  if (!match?.[1]) return [];
  return match[1]
    .replace(/\s+dan\s+/gi, ',')
    .split(/[,;]+/)
    .map((s) => s.trim().replace(/^["']|["']$/g, ''))
    .filter((s) => s.length >= 1);
}

/**
 * Compiles a natural-language management command into a compact, zero-waste JS Sandbox script.
 */
export function planManagementScript(
  rawPrompt: string,
  actor: AdminSessionUser
): AgentPlan {
  const prompt = sanitizeText(rawPrompt, 2000);
  if (prompt.length < 4) {
    throw new ManagementError('Perintah AI Agent minimal 4 karakter.', 400);
  }

  const lower = prompt.toLowerCase();

  let target: AgentPlan['target'] = 'student';
  if (/\bsuperadmin\b/.test(lower)) {
    throw new ManagementError(
      'Tidak bisa membuat akun Superadmin via AI Agent. Sistem membatasi maksimal 2 Superadmin.',
      403
    );
  } else if (/\badmin\b/.test(lower)) {
    target = 'admin';
  } else if (/\bguru\b|\bteacher\b/.test(lower)) {
    target = 'teacher';
  } else if (/\bkelas\b|\bclass\b/.test(lower) && /\bbuat(?:kan)?\s+kelas\b|\bcreate\s+class/i.test(lower)) {
    target = 'class';
  } else if (/\bsiswa\b|\bmurid\b|\bstudent\b/.test(lower)) {
    target = 'student';
  }

  if (target === 'admin' && actor.role !== 'superadmin') {
    throw new ManagementError('Hanya Superadmin yang boleh membuat akun Admin.', 403);
  }

  const pwMatch = /(?:password(?:nya)?|kata\s*sandi(?:nya)?|pw(?:nya)?)\s*(?:adalah|=|:|\s)\s*["']?([^\s,"']{4,64})["']?/i.exec(
    prompt
  );
  const extractedPassword = pwMatch?.[1] ?? 'NoLa2026!';
  if (extractedPassword.length < 8) {
    throw new ManagementError(
      `Password "${extractedPassword}" hanya ${extractedPassword.length} karakter. Wajib minimal 8 karakter.`,
      400
    );
  }

  const mapelMatch = /\b(EN|ID|DE)\b/i.exec(prompt);
  const mapel: MapelCode = (mapelMatch?.[1]?.toUpperCase() as MapelCode) || 'DE';

  const kelasMatch = /\bkelas\s+([A-Za-z0-9_-]{2,20})\b/i.exec(prompt);
  const kelas = kelasMatch?.[1] ?? '10A';

  const nisStartMatch = /\bnis\s*(?:mulai|dari|start|=|:)?\s*(\d{4,12})\b/i.exec(prompt);
  const startNis = nisStartMatch ? Number(nisStartMatch[1]) : 20260100;

  const countMatch = /\b(\d{1,3})\s*(?:akun|orang|buah|siswa|guru|admin|kelas)?\b/i.exec(
    prompt.replace(/nis\s*(?:mulai|dari|start|=|:)?\s*\d+/gi, '').replace(/password\S*\s+\S+/gi, '')
  );
  const requestedCount = countMatch ? Math.min(Math.max(Number(countMatch[1]), 1), MAX_SANDBOX_OPERATIONS) : 0;

  const names = extractNamesList(prompt, target === 'class');
  const pwLiteral = JSON.stringify(extractedPassword);

  if (target === 'admin') {
    if (names.length > 0) {
      const script = [
        `// AI Agent JS Sandbox — Tambah ${names.length} akun Admin`,
        `const names = ${JSON.stringify(names)};`,
        `for (const nama of names) {`,
        `  createAdmin({`,
        `    nama,`,
        `    email: \`\${slug(nama)}@admin.nola.edu\`,`,
        `    password: ${pwLiteral},`,
        `  });`,
        `}`,
      ].join('\n');

      return {
        target: 'admin',
        toolName: 'createAdmin',
        mode: 'named_list',
        estimatedCount: names.length,
        summary: `Membuat ${names.length} akun Admin (${names.join(', ')}) dengan password terenkripsi.`,
        script,
      };
    }

    const total = requestedCount || 3;
    const script = [
      `// AI Agent JS Sandbox — Batch ${total} akun Admin`,
      `for (let i = 1; i <= ${total}; i++) {`,
      `  const nama = \`Admin \${pad(i, 2)}\`;`,
      `  createAdmin({`,
      `    nama,`,
      `    email: \`admin\${i}@admin.nola.edu\`,`,
      `    password: ${pwLiteral},`,
      `  });`,
      `}`,
    ].join('\n');

    return {
      target: 'admin',
      toolName: 'createAdmin',
      mode: 'batch_range',
      estimatedCount: total,
      summary: `Membuat ${total} akun Admin secara otomatis.`,
      script,
    };
  }

  if (target === 'teacher') {
    if (names.length > 0) {
      const script = [
        `// AI Agent JS Sandbox — Tambah ${names.length} akun Guru (mapel ${mapel})`,
        `const names = ${JSON.stringify(names)};`,
        `for (const nama of names) {`,
        `  createTeacher({`,
        `    nama,`,
        `    email: \`\${slug(nama)}@guru.nola.edu\`,`,
        `    mapel: ${JSON.stringify(mapel)},`,
        `    password: ${pwLiteral},`,
        `  });`,
        `}`,
      ].join('\n');

      return {
        target: 'teacher',
        toolName: 'createTeacher',
        mode: 'named_list',
        estimatedCount: names.length,
        summary: `Membuat ${names.length} akun Guru mapel ${mapel}.`,
        script,
      };
    }

    const total = requestedCount || 5;
    const script = [
      `// AI Agent JS Sandbox — Batch ${total} akun Guru (mapel ${mapel})`,
      `for (let i = 1; i <= ${total}; i++) {`,
      `  createTeacher({`,
      `    nama: \`Guru \${pad(i, 2)}\`,`,
      `    email: \`guru\${i}.${mapel.toLowerCase()}@guru.nola.edu\`,`,
      `    mapel: ${JSON.stringify(mapel)},`,
      `    password: ${pwLiteral},`,
      `  });`,
      `}`,
    ].join('\n');

    return {
      target: 'teacher',
      toolName: 'createTeacher',
      mode: 'batch_range',
      estimatedCount: total,
      summary: `Membuat ${total} akun Guru mapel ${mapel} secara otomatis.`,
      script,
    };
  }

  if (target === 'class') {
    const classNames = names.length > 0 ? names : Array.from({ length: requestedCount || 3 }, (_, idx) => `Kelas Bahasa ${idx + 1}`);
    const script = [
      `// AI Agent JS Sandbox — Buat ${classNames.length} Kelas baru (${mapel.toLowerCase()})`,
      `const classes = ${JSON.stringify(classNames)};`,
      `for (const name of classes) {`,
      `  createClass({`,
      `    name,`,
      `    language: ${JSON.stringify(mapel.toLowerCase())},`,
      `    description: \`Kelas bahasa \${name} dikelola oleh Manajemen NoLa.\`,`,
      `  });`,
      `}`,
    ].join('\n');

    return {
      target: 'class',
      toolName: 'createClass',
      mode: names.length > 0 ? 'named_list' : 'batch_range',
      estimatedCount: classNames.length,
      summary: `Membuat ${classNames.length} kelas baru.`,
      script,
    };
  }

  // Student massive batch or named list
  if (names.length > 0 && requestedCount <= names.length) {
    const script = [
      `// AI Agent JS Sandbox — Tambah ${names.length} akun Siswa kelas ${kelas}`,
      `const names = ${JSON.stringify(names)};`,
      `const startNis = ${startNis};`,
      `names.forEach((nama, i) => {`,
      `  createStudent({`,
      `    nama,`,
      `    kelas: ${JSON.stringify(kelas)},`,
      `    nis: String(startNis + i),`,
      `    password: ${pwLiteral},`,
      `  });`,
      `});`,
    ].join('\n');

    return {
      target: 'student',
      toolName: 'createStudent',
      mode: 'named_list',
      estimatedCount: names.length,
      summary: `Membuat ${names.length} akun Siswa kelas ${kelas} (mulai NIS ${startNis}).`,
      script,
    };
  }

  const total = requestedCount || 20;
  const script = [
    `// AI Agent JS Sandbox — Massive Batch ${total} Siswa kelas ${kelas}`,
    `const startNis = ${startNis};`,
    `for (let i = 0; i < ${total}; i++) {`,
    `  const nis = String(startNis + i);`,
    `  createStudent({`,
    `    nama: \`Siswa \${pad(i + 1, 3)}\`,`,
    `    kelas: ${JSON.stringify(kelas)},`,
    `    nis,`,
    `    password: ${pwLiteral},`,
    `  });`,
    `}`,
  ].join('\n');

  return {
    target: 'student',
    toolName: 'createStudent',
    mode: 'batch_range',
    estimatedCount: total,
    summary: `Menjalankan batch cepat ${total} akun Siswa kelas ${kelas} (NIS ${startNis}–${startNis + total - 1}).`,
    script,
  };
}

