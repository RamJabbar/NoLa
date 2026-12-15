import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { hashPassword } from '@/lib/auth';
import { initializeSchema } from '@/lib/db/schema';
import type { BoardElement, PointWeights, QuizQuestion } from '@/types';

export const DEMO_IDS = {
  superadmin1Id: 'superadmin-demo-1',
  superadmin2Id: 'superadmin-demo-2',
  teacherId: 'teacher-demo-1',
  studentAccountId: 'student-acct-demo-1',
  classId: 'class-demo-1',
  classCode: 'NOLA26',
  sessionId: 'session-demo-1',
  student1Id: 'student-demo-1',
  student2Id: 'student-demo-2',
  materialId: 'material-demo-1',
  materialShareToken: 'nola-demo-siklus-air',
  madingId: 'mading-demo-1',
  quizId: 'quiz-demo-1',
  challengeId: 'challenge-demo-1',
  challengeShareCode: 'ALAM2026',
} as const;

export const DEFAULT_POINT_WEIGHTS: PointWeights = {
  easy: 100,
  medium: 200,
  hard: 300,
};

const globalForDb = globalThis as unknown as {
  __nolaDb?: Database.Database;
  __nolaDbPath?: string;
};

function resolveDbPath(overridePath?: string): string {
  const defaultPath = process.env.VERCEL
    ? path.join(os.tmpdir(), 'nola.db')
    : 'data/nola.db';
  const configured = overridePath ?? process.env.NOLA_DB_PATH ?? defaultPath;
  if (configured === ':memory:') {
    return ':memory:';
  }
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(process.cwd(), configured);
}

/**
 * Opens a SQLite database with WAL mode (for file DBs), foreign keys enabled,
 * schema initialized, and optional idempotent demo seed.
 */
export function createDb(
  dbPath?: string,
  options?: { seed?: boolean }
): Database.Database {
  const resolved = resolveDbPath(dbPath);
  if (resolved !== ':memory:') {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
  }

  const db = new Database(resolved);
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  if (resolved !== ':memory:') {
    db.pragma('journal_mode = WAL');
  }

  initializeSchema(db);

  const shouldSeed = options?.seed ?? (process.env.NODE_ENV !== 'production' && process.env.NOLA_SKIP_SEED !== '1');
  if (shouldSeed) {
    seedDemoData(db);
  }

  return db;
}

/**
 * Returns the singleton SQLite database handle.
 * Respects process.env.NOLA_DB_PATH (defaulting to data/nola.db).
 */
export function getDb(): Database.Database {
  const targetPath = resolveDbPath();
  if (globalForDb.__nolaDb && globalForDb.__nolaDbPath === targetPath) {
    try {
      if (globalForDb.__nolaDb.open) {
        return globalForDb.__nolaDb;
      }
    } catch {
      // Fall through and recreate
    }
  }

  if (globalForDb.__nolaDb && globalForDb.__nolaDb.open) {
    try {
      globalForDb.__nolaDb.close();
    } catch {
      // Ignore close error during path switch
    }
  }

  const db = createDb(targetPath);
  globalForDb.__nolaDb = db;
  globalForDb.__nolaDbPath = targetPath;
  return db;
}

/**
 * Closes and clears the cached singleton DB handle (useful for clean test teardown).
 */
export function closeDb(): void {
  if (globalForDb.__nolaDb && globalForDb.__nolaDb.open) {
    globalForDb.__nolaDb.close();
  }
  globalForDb.__nolaDb = undefined;
  globalForDb.__nolaDbPath = undefined;
}

/**
 * Idempotently seeds realistic demo data so judges and teachers can test immediately:
 * - Demo Teacher: guru@nola.edu / nola2026
 * - Demo Class: "Bahasa Jerman & Inggris 10A" (code: NOLA26, leaderboard disabled by default)
 * - 2 Sample Students: Raka, Alya (nickname only, NO email)
 * - 1 Active Session with trilingual Water Cycle board elements
 * - 1 Saved Material "Siklus Air & Kosakata Alam" published to Mading
 * - 1 Sample Quiz & 1 Sample Challenge
 */
export function seedDemoData(db: Database.Database): void {
  const now = '2026-04-01T08:00:00.000Z';
  const dueAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

  const existingTeacher = db
    .prepare('SELECT id FROM teachers WHERE id = ? OR email = ?')
    .get(DEMO_IDS.teacherId, 'guru@nola.edu') as { id: string } | undefined;

  const teacherId = existingTeacher?.id ?? DEMO_IDS.teacherId;

  const demoBoardElements: BoardElement[] = [
    {
      id: 'el-demo-title',
      type: 'text',
      x: 40,
      y: 32,
      width: 460,
      height: 150,
      title: 'Siklus Air & Kosakata Alam',
      color: '#fff0e5',
      language: 'id',
      content: {
        text: 'Hari ini kita belajar kosakata alam dalam tiga bahasa: Indonesia, Inggris, dan Jerman (lengkap dengan artikel der/die/das). Klik kata atau gunakan kamus untuk melihat definisi!',
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'el-demo-concept',
      type: 'concept_map',
      x: 530,
      y: 32,
      width: 440,
      height: 250,
      title: 'Peta Konsep: Der Wasserkreislauf',
      color: '#e0ecff',
      language: 'de',
      content: {
        center: 'das Wasser (Air / Water)',
        nodes: [
          { id: 'n1', label: 'die Verdunstung — Penguapan (Evaporation)' },
          { id: 'n2', label: 'die Wolke — Awan (Cloud)' },
          { id: 'n3', label: 'der Regen — Hujan (Rain)' },
          { id: 'n4', label: 'der Fluss — Sungai (River)' },
        ],
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'el-demo-table',
      type: 'table',
      x: 40,
      y: 210,
      width: 460,
      height: 230,
      title: 'Tabel Kosakata Trilingual (ID / EN / DE)',
      color: '#f0f9ff',
      language: 'de',
      content: {
        headers: ['Indonesia', 'English', 'Deutsch (Artikel)'],
        rows: [
          ['Air', 'Water', 'das Wasser'],
          ['Matahari', 'Sun', 'die Sonne'],
          ['Hujan', 'Rain', 'der Regen'],
          ['Awan', 'Cloud', 'die Wolke'],
        ],
      },
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'el-demo-translation',
      type: 'translation',
      x: 530,
      y: 305,
      width: 440,
      height: 145,
      title: 'Terjemahan Cepat',
      color: '#fee2e2',
      language: 'de',
      sourceElementId: 'el-demo-title',
      content: {
        sourceLanguage: 'id',
        targetLanguage: 'de',
        sourceText: 'Matahari menghangatkan air di laut dan membentuk awan.',
        translatedText: 'Die Sonne erwärmt das Wasser im Meer und bildet Wolken.',
        englishText: 'The sun warms the water in the sea and forms clouds.',
      },
      createdAt: now,
      updatedAt: now,
    },
  ];

  const demoQuestions: QuizQuestion[] = [
    {
      id: 'q-demo-1',
      type: 'mcq',
      prompt: 'Apa artikel bahasa Jerman yang tepat untuk kata "Wasser" (air)?',
      options: ['der Wasser', 'die Wasser', 'das Wasser', 'den Wasser'],
      correctAnswer: 'das Wasser',
      explanation: '"Wasser" adalah kata benda netral dalam bahasa Jerman sehingga memakai artikel "das".',
      language: 'de',
    },
    {
      id: 'q-demo-2',
      type: 'fill_blank',
      prompt: 'Lengkapi kalimat bahasa Inggris: "The ___ warms the ocean water."',
      correctAnswer: 'sun',
      explanation: 'Matahari dalam bahasa Inggris adalah "sun".',
      language: 'en',
    },
    {
      id: 'q-demo-3',
      type: 'speaking',
      prompt: 'Ucapkan kalimat bahasa Jerman berikut dengan jelas:',
      correctAnswer: 'Die Sonne scheint und das Wasser ist warm.',
      targetSentence: 'Die Sonne scheint und das Wasser ist warm.',
      explanation: 'Artinya: Matahari bersinar dan airnya hangat.',
      language: 'de',
    },
  ];

  const runSeed = db.transaction(() => {
    // Exactly 2 Superadmin credentials (DB trigger prevents creating a 3rd superadmin)
    const super1Email = (process.env.NOLA_SUPERADMIN_1_EMAIL || 'superadmin1@nola.edu').toLowerCase();
    const super1Pw = process.env.NOLA_SUPERADMIN_1_PW || 'SuperAdmin1!2026';
    const super2Email = (process.env.NOLA_SUPERADMIN_2_EMAIL || 'superadmin2@nola.edu').toLowerCase();
    const super2Pw = process.env.NOLA_SUPERADMIN_2_PW || 'SuperAdmin2#2026';

    const existingSupers = db
      .prepare("SELECT COUNT(*) AS cnt FROM admin_users WHERE role = 'superadmin'")
      .get() as { cnt: number };

    if (existingSupers.cnt === 0) {
      db.prepare(
        `INSERT OR IGNORE INTO admin_users (id, name, email, password_hash, role, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'superadmin', NULL, ?, ?)`
      ).run(DEMO_IDS.superadmin1Id, 'Superadmin Utama', super1Email, hashPassword(super1Pw), now, now);

      db.prepare(
        `INSERT OR IGNORE INTO admin_users (id, name, email, password_hash, role, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'superadmin', NULL, ?, ?)`
      ).run(DEMO_IDS.superadmin2Id, 'Superadmin Kedua', super2Email, hashPassword(super2Pw), now, now);
    }

    if (!existingTeacher) {
      const passwordHash = hashPassword('nola2026');
      db.prepare(
        `INSERT OR IGNORE INTO teachers (id, name, email, mapel, password_hash, preferred_language, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        teacherId,
        'Ibu Sari Wulandari',
        'guru@nola.edu',
        'DE',
        passwordHash,
        'id',
        now,
        now
      );
    }

    const demoStudentPw = hashPassword('siswa2026');
    db.prepare(
      `INSERT OR IGNORE INTO student_accounts (id, nama, kelas, email, nis, password_hash, created_at, updated_at)
       VALUES (?, ?, ?, NULL, ?, ?, ?, ?)`
    ).run(
      DEMO_IDS.studentAccountId,
      'Raka',
      DEMO_IDS.classCode,
      '20260001',
      demoStudentPw,
      now,
      now
    );

    db.prepare(
      `INSERT OR IGNORE INTO classes (
         id, teacher_id, name, description, language, class_code,
         leaderboard_enabled, point_weights_json, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      DEMO_IDS.classId,
      teacherId,
      'Bahasa Jerman & Inggris 10A',
      'Kelas lintas bahasa interaktif untuk pemula (A1) dengan papan tulis pintar NoLa.',
      'de',
      DEMO_IDS.classCode,
      0,
      JSON.stringify(DEFAULT_POINT_WEIGHTS),
      now,
      now
    );

    db.prepare(
      `INSERT OR IGNORE INTO students (id, class_id, account_id, nickname, pin_hash, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?)`
    ).run(DEMO_IDS.student1Id, DEMO_IDS.classId, DEMO_IDS.studentAccountId, 'Raka', now, now);

    db.prepare(
      `INSERT OR IGNORE INTO students (id, class_id, nickname, pin_hash, created_at, updated_at)
       VALUES (?, ?, ?, NULL, ?, ?)`
    ).run(DEMO_IDS.student2Id, DEMO_IDS.classId, 'Alya', now, now);

    db.prepare(
      `INSERT OR IGNORE INTO sessions (
         id, class_id, title, board_state_json, active_quiz_json,
         edit_lock_student_id, edit_requests_json, is_active,
         started_at, ended_at, updated_at
       ) VALUES (?, ?, ?, ?, NULL, NULL, '[]', 1, ?, NULL, ?)`
    ).run(
      DEMO_IDS.sessionId,
      DEMO_IDS.classId,
      'Pertemuan 1: Siklus Air & Kosakata Alam',
      JSON.stringify(demoBoardElements),
      now,
      now
    );

    db.prepare(
      `INSERT OR IGNORE INTO attendance (id, session_id, student_id, status, joined_at, updated_at)
       VALUES (?, ?, ?, 'present', ?, ?)`
    ).run('att-demo-1', DEMO_IDS.sessionId, DEMO_IDS.student1Id, now, now);

    db.prepare(
      `INSERT OR IGNORE INTO attendance (id, session_id, student_id, status, joined_at, updated_at)
       VALUES (?, ?, ?, 'present', ?, ?)`
    ).run('att-demo-2', DEMO_IDS.sessionId, DEMO_IDS.student2Id, now, now);

    db.prepare(
      `INSERT OR IGNORE INTO materials (
         id, class_id, session_id, teacher_id, title, summary, language,
         board_elements_json, share_token, is_published, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(
      DEMO_IDS.materialId,
      DEMO_IDS.classId,
      DEMO_IDS.sessionId,
      teacherId,
      'Siklus Air & Kosakata Alam',
      'Ringkasan peta konsep siklus air dan daftar kosakata alam trilingual (Indonesia, Inggris, Jerman).',
      'de',
      JSON.stringify(demoBoardElements),
      DEMO_IDS.materialShareToken,
      now,
      now
    );

    db.prepare(
      `INSERT OR IGNORE INTO mading_entries (
         id, class_id, material_id, teacher_id, title, summary,
         content_json, language, pinned, published_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(
      DEMO_IDS.madingId,
      DEMO_IDS.classId,
      DEMO_IDS.materialId,
      teacherId,
      'Siklus Air & Kosakata Alam',
      'Materi papan tulis pertemuan pertama lengkap dengan artikel der/die/das dan terjemahan.',
      JSON.stringify(demoBoardElements),
      'de',
      now,
      now
    );

    db.prepare(
      `INSERT OR IGNORE INTO quizzes (
         id, class_id, session_id, teacher_id, title, language,
         questions_json, is_active, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(
      DEMO_IDS.quizId,
      DEMO_IDS.classId,
      DEMO_IDS.sessionId,
      teacherId,
      'Kuis Cepat: Kosakata Alam & Artikel Jerman',
      'de',
      JSON.stringify(demoQuestions),
      now,
      now
    );

    db.prepare(
      `INSERT OR IGNORE INTO challenges (
         id, class_id, teacher_id, title, description, language, difficulty,
         questions_json, due_at, max_attempts, share_code, is_active, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, 'medium', ?, ?, 3, ?, 1, ?, ?)`
    ).run(
      DEMO_IDS.challengeId,
      DEMO_IDS.classId,
      teacherId,
      'Tantangan Kosakata Alam (A1)',
      'Latihan mandiri 3 soal (pilihan ganda, isian singkat, dan pelafalan) tentang siklus air & alam.',
      'de',
      JSON.stringify(demoQuestions),
      dueAt,
      DEMO_IDS.challengeShareCode,
      now,
      now
    );
  });

  runSeed();
}
