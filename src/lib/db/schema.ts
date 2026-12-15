import type Database from 'better-sqlite3';

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS admin_users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('superadmin', 'admin')),
  created_by TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_admin_users_email ON admin_users(email);
CREATE INDEX IF NOT EXISTS idx_admin_users_role ON admin_users(role);

CREATE TRIGGER IF NOT EXISTS enforce_max_two_superadmins
BEFORE INSERT ON admin_users
WHEN NEW.role = 'superadmin'
BEGIN
  SELECT CASE
    WHEN (SELECT COUNT(*) FROM admin_users WHERE role = 'superadmin') >= 2
    THEN RAISE(ABORT, 'SUPERADMIN_LIMIT_REACHED: Maksimal hanya 2 akun superadmin.')
  END;
END;

CREATE TABLE IF NOT EXISTS teachers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  mapel TEXT NOT NULL DEFAULT 'DE' CHECK (mapel IN ('EN', 'ID', 'DE')),
  password_hash TEXT NOT NULL,
  preferred_language TEXT NOT NULL DEFAULT 'id' CHECK (preferred_language IN ('id', 'en', 'de')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS student_accounts (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  kelas TEXT NOT NULL,
  email TEXT UNIQUE COLLATE NOCASE,
  nis TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_student_accounts_nis ON student_accounts(nis);
CREATE INDEX IF NOT EXISTS idx_student_accounts_email ON student_accounts(email);

CREATE TABLE IF NOT EXISTS classes (
  id TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'de' CHECK (language IN ('id', 'en', 'de')),
  class_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  leaderboard_enabled INTEGER NOT NULL DEFAULT 0,
  point_weights_json TEXT NOT NULL DEFAULT '{"easy":100,"medium":200,"hard":300}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_classes_teacher ON classes(teacher_id);
CREATE INDEX IF NOT EXISTS idx_classes_code ON classes(class_code);

-- Privacy-first students table: classroom participation only, NO email column.
CREATE TABLE IF NOT EXISTS students (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  account_id TEXT REFERENCES student_accounts(id) ON DELETE SET NULL,
  nickname TEXT NOT NULL,
  pin_hash TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(class_id, nickname COLLATE NOCASE)
);

CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  board_state_json TEXT NOT NULL DEFAULT '[]',
  active_quiz_json TEXT,
  edit_lock_student_id TEXT REFERENCES students(id) ON DELETE SET NULL,
  edit_requests_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sessions_class_active ON sessions(class_id, is_active);

CREATE TABLE IF NOT EXISTS attendance (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'absent')),
  joined_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(session_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_attendance_session ON attendance(session_id);

CREATE TABLE IF NOT EXISTS materials (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'id' CHECK (language IN ('id', 'en', 'de')),
  board_elements_json TEXT NOT NULL DEFAULT '[]',
  share_token TEXT NOT NULL UNIQUE,
  is_published INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_materials_class ON materials(class_id);
CREATE INDEX IF NOT EXISTS idx_materials_share_token ON materials(share_token);

CREATE TABLE IF NOT EXISTS quizzes (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'id' CHECK (language IN ('id', 'en', 'de')),
  questions_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_quizzes_class ON quizzes(class_id);

CREATE TABLE IF NOT EXISTS quiz_responses (
  id TEXT PRIMARY KEY,
  quiz_id TEXT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  answer TEXT NOT NULL,
  is_correct INTEGER NOT NULL DEFAULT 0,
  score REAL NOT NULL DEFAULT 0,
  answered_at TEXT NOT NULL,
  UNIQUE(quiz_id, student_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_quiz_responses_quiz ON quiz_responses(quiz_id);

CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'de' CHECK (language IN ('id', 'en', 'de')),
  difficulty TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  questions_json TEXT NOT NULL DEFAULT '[]',
  due_at TEXT,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  share_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_challenges_class ON challenges(class_id);
CREATE INDEX IF NOT EXISTS idx_challenges_share_code ON challenges(share_code);

CREATE TABLE IF NOT EXISTS challenge_shares (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  source_teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  target_class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(challenge_id, target_class_id)
);

CREATE INDEX IF NOT EXISTS idx_challenge_shares_target ON challenge_shares(target_class_id);

CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  challenge_id TEXT NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  answers_json TEXT NOT NULL DEFAULT '{}',
  score REAL NOT NULL DEFAULT 0,
  max_score REAL NOT NULL DEFAULT 0,
  points_awarded INTEGER NOT NULL DEFAULT 0,
  submitted_at TEXT NOT NULL,
  UNIQUE(challenge_id, student_id, attempt_number)
);

CREATE INDEX IF NOT EXISTS idx_submissions_challenge_student ON submissions(challenge_id, student_id);
CREATE INDEX IF NOT EXISTS idx_submissions_class ON submissions(class_id);

-- Privacy-first speaking_attempts table: stores text evaluation metrics ONLY, NEVER audio.
CREATE TABLE IF NOT EXISTS speaking_attempts (
  id TEXT PRIMARY KEY,
  class_id TEXT REFERENCES classes(id) ON DELETE SET NULL,
  session_id TEXT REFERENCES sessions(id) ON DELETE SET NULL,
  student_id TEXT REFERENCES students(id) ON DELETE SET NULL,
  sentence_id TEXT,
  target_sentence TEXT NOT NULL,
  spoken_text TEXT NOT NULL,
  language TEXT NOT NULL CHECK (language IN ('id', 'en', 'de')),
  accuracy REAL NOT NULL DEFAULT 0,
  wrong_words_json TEXT NOT NULL DEFAULT '[]',
  feedback_key TEXT NOT NULL DEFAULT 'needs_practice',
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_speaking_attempts_student ON speaking_attempts(student_id);
CREATE INDEX IF NOT EXISTS idx_speaking_attempts_class ON speaking_attempts(class_id);

CREATE TABLE IF NOT EXISTS mading_entries (
  id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  material_id TEXT REFERENCES materials(id) ON DELETE SET NULL,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  content_json TEXT NOT NULL DEFAULT '[]',
  language TEXT NOT NULL DEFAULT 'id' CHECK (language IN ('id', 'en', 'de')),
  pinned INTEGER NOT NULL DEFAULT 0,
  published_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mading_class ON mading_entries(class_id);

CREATE TABLE IF NOT EXISTS custom_dictionary_entries (
  id TEXT PRIMARY KEY,
  teacher_id TEXT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  class_id TEXT REFERENCES classes(id) ON DELETE SET NULL,
  word TEXT NOT NULL,
  language TEXT NOT NULL CHECK (language IN ('id', 'en', 'de')),
  article TEXT CHECK (article IS NULL OR article IN ('der', 'die', 'das')),
  part_of_speech TEXT NOT NULL DEFAULT 'noun',
  translations_json TEXT NOT NULL DEFAULT '{}',
  definition_json TEXT NOT NULL DEFAULT '{}',
  example_sentence TEXT NOT NULL DEFAULT '',
  example_translations_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS password_reset_codes (
  email TEXT PRIMARY KEY COLLATE NOCASE,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  requested_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_custom_dict_lang_word ON custom_dictionary_entries(language, word COLLATE NOCASE);
`;

export function initializeSchema(db: Database.Database): void {
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA_SQL);

  // Idempotent migrations for existing SQLite files
  const teacherCols = db.pragma('table_info(teachers)') as Array<{ name: string }>;
  if (!teacherCols.some((c) => c.name === 'mapel')) {
    db.exec(
      `ALTER TABLE teachers ADD COLUMN mapel TEXT NOT NULL DEFAULT 'DE' CHECK (mapel IN ('EN', 'ID', 'DE'))`
    );
  }

  const studentCols = db.pragma('table_info(students)') as Array<{ name: string }>;
  if (!studentCols.some((c) => c.name === 'account_id')) {
    db.exec(
      `ALTER TABLE students ADD COLUMN account_id TEXT REFERENCES student_accounts(id) ON DELETE SET NULL`
    );
  }
}
