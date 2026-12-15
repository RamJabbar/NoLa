import vm from 'node:vm';
import type Database from 'better-sqlite3';
import {
  ManagementError,
  createManagedAccount,
  createManagedClass,
  type ProvisionResult,
} from '@/lib/admin/provisioning';
import { sanitizeText } from '@/lib/security';
import type { AdminSessionUser, MapelCode } from '@/types';

const MAX_SANDBOX_OPERATIONS = 500;
const SANDBOX_TIMEOUT_MS = 2500;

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

type QueuedOp =
  | { kind: 'admin'; payload: { nama: string; email?: string; password: string } }
  | { kind: 'teacher'; payload: { nama: string; email?: string; mapel?: string; password: string } }
  | { kind: 'student'; payload: { nama: string; kelas: string; nis: string; email?: string; password: string } }
  | { kind: 'class'; payload: { name: string; description?: string; language?: string; teacherId?: string; teacherEmail?: string } };

/**
 * Executes a generated or edited JS script inside an isolated Node VM sandbox with
 * zero host globals and strictly rate-limited tool bindings, committing cleanly in SQLite.
 */
export function executeSandboxScript(
  db: Database.Database,
  actor: AdminSessionUser,
  script: string
): SandboxExecutionReport {
  const startedAt = Date.now();
  const cleanScript = typeof script === 'string' ? script.trim() : '';
  if (!cleanScript) {
    throw new ManagementError('Script JS Sandbox tidak boleh kosong.', 400);
  }
  if (cleanScript.length > 25_000) {
    throw new ManagementError('Script JS Sandbox maksimal 25.000 karakter.', 400);
  }

  const queue: QueuedOp[] = [];
  const logs: string[] = [];

  const enqueue = (op: QueuedOp) => {
    if (queue.length >= MAX_SANDBOX_OPERATIONS) {
      throw new Error(`Batas maksimum ${MAX_SANDBOX_OPERATIONS} operasi per eksekusi tercapai.`);
    }
    queue.push(op);
  };

  const sandboxApi = {
    createAdmin: (item: { nama?: string; name?: string; email?: string; password?: string; pw?: string }) => {
      if (actor.role !== 'superadmin') {
        throw new Error('PERMISSION_DENIED: Hanya Superadmin yang dapat membuat akun Admin.');
      }
      if (!item || typeof item !== 'object') throw new Error('Parameter createAdmin harus objek.');
      enqueue({
        kind: 'admin',
        payload: {
          nama: String(item.nama ?? item.name ?? ''),
          email: item.email ? String(item.email) : undefined,
          password: String(item.password ?? item.pw ?? ''),
        },
      });
    },
    createTeacher: (item: { nama?: string; name?: string; email?: string; mapel?: string; password?: string; pw?: string }) => {
      if (!item || typeof item !== 'object') throw new Error('Parameter createTeacher harus objek.');
      enqueue({
        kind: 'teacher',
        payload: {
          nama: String(item.nama ?? item.name ?? ''),
          email: item.email ? String(item.email) : undefined,
          mapel: item.mapel ? String(item.mapel) : 'DE',
          password: String(item.password ?? item.pw ?? ''),
        },
      });
    },
    createStudent: (item: { nama?: string; name?: string; kelas?: string; nis?: string; email?: string; password?: string; pw?: string }) => {
      if (!item || typeof item !== 'object') throw new Error('Parameter createStudent harus objek.');
      enqueue({
        kind: 'student',
        payload: {
          nama: String(item.nama ?? item.name ?? ''),
          kelas: String(item.kelas ?? '10A'),
          nis: String(item.nis ?? ''),
          email: item.email ? String(item.email) : undefined,
          password: String(item.password ?? item.pw ?? ''),
        },
      });
    },
    createClass: (item: { name?: string; nama?: string; description?: string; language?: string; teacherId?: string; teacherEmail?: string }) => {
      if (!item || typeof item !== 'object') throw new Error('Parameter createClass harus objek.');
      enqueue({
        kind: 'class',
        payload: {
          name: String(item.name ?? item.nama ?? ''),
          description: item.description ? String(item.description) : undefined,
          language: item.language ? String(item.language) : 'de',
          teacherId: item.teacherId ? String(item.teacherId) : undefined,
          teacherEmail: item.teacherEmail ? String(item.teacherEmail) : undefined,
        },
      });
    },
    slug: slugifyEmailLocal,
    pad: padNumber,
    log: (...args: unknown[]) => {
      if (logs.length < 100) {
        logs.push(args.map((a) => String(a)).join(' '));
      }
    },
  };

  // Strict sandbox isolation: disallow eval/Function codegen inside VM
  const context = vm.createContext(sandboxApi, {
    name: 'NoLaAdminSandbox',
    codeGeneration: { strings: false, wasm: false },
  });

  try {
    vm.runInContext(cleanScript, context, {
      timeout: SANDBOX_TIMEOUT_MS,
      filename: 'nola-sandbox.js',
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error menjalankan script sandbox.';
    const status = msg.includes('PERMISSION_DENIED') ? 403 : 400;
    throw new ManagementError(`JS Sandbox Error: ${msg}`, status);
  }

  const useFastBatchHash = queue.length > 10;
  const results: ProvisionResult[] = [];
  let created = 0;
  let skipped = 0;
  let errors = 0;

  const commitBatch = db.transaction(() => {
    for (const op of queue) {
      try {
        let res: ProvisionResult;
        if (op.kind === 'admin') {
          res = createManagedAccount(
            db,
            actor,
            { role: 'admin', ...op.payload },
            { fastHash: useFastBatchHash, onDuplicate: 'skip' }
          );
        } else if (op.kind === 'teacher') {
          res = createManagedAccount(
            db,
            actor,
            { role: 'teacher', ...op.payload },
            { fastHash: useFastBatchHash, onDuplicate: 'skip' }
          );
        } else if (op.kind === 'student') {
          res = createManagedAccount(
            db,
            actor,
            { role: 'student', ...op.payload },
            { fastHash: useFastBatchHash, onDuplicate: 'skip' }
          );
        } else {
          res = createManagedClass(db, op.payload);
        }

        if (res.status === 'created') created++;
        else if (res.status === 'skipped') skipped++;
        results.push(res);
      } catch (itemErr) {
        errors++;
        const actionMap = {
          admin: 'create_admin',
          teacher: 'create_teacher',
          student: 'create_student',
          class: 'create_class',
        } as const;
        results.push({
          action: actionMap[op.kind],
          status: 'error',
          detail: itemErr instanceof Error ? itemErr.message : 'Gagal memproses entitas.',
        });
      }
    }
  });

  commitBatch();

  return {
    ok: errors === 0,
    script: cleanScript,
    logs,
    summary: {
      totalOperations: queue.length,
      created,
      skipped,
      errors,
    },
    results,
    durationMs: Date.now() - startedAt,
  };
}
