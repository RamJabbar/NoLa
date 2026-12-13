# AGENT.md — NoLa Codebase Guide

> **NoLa** (*kNOwledge LAnguage* — *Papan Tulis Pintar untuk Pembelajaran Bahasa*) is a zero-config, privacy-first interactive language whiteboard web application for **Indonesian (`id`)**, **English (`en`)**, and **German (`de`)** classrooms.

Use this document as the authoritative technical reference before planning, modifying, or extending any part of this repository.

---

## 1. Core Architecture & Tech Stack

- **Framework:** Next.js 15 (`15.3.0`, App Router), React 19, TypeScript (`strict: true`), Tailwind CSS v4 (`@tailwindcss/postcss`), Lucide icons (`lucide-react`).
- **Real-Time Sync:** Hybrid REST-verified mutations + **Firebase Realtime Database (RTDB)** WebSocket push (`src/lib/realtime/firebase-rtdb.ts` & `src/lib/firebase-client.ts`), with automatic fallback to Socket.IO (`4.8.1` via `server.ts` on `/socket.io`) when RTDB is disabled or rejects connections.
- **Database:** Local SQLite via `better-sqlite3` (`13.2.0`), WAL mode (for file DBs), `PRAGMA foreign_keys = ON`, `busy_timeout = 5000`, idempotent demo seed on boot.
- **Validation:** `zod` (`3.24.2`) via `parseJsonBody()` in `src/app/api/_lib/helpers.ts`.
- **Speech & Audio:** 100% client-side W3C Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition` & `SpeechSynthesis`) with mandatory text-input fallbacks. **Zero audio is ever uploaded or stored.**
- **AI Engine:** Hybrid deterministic local fast-path (`< 50 ms`, works with **zero API keys**) + optional server-side OpenAI / Gemini enhancement (4-second `AbortController` timeout, sliding-window rate limit, automatic fallback).
- **Testing:** Vitest (`3.0.0`, `environment: 'node'`, path alias `@ -> ./src`).

### Commands

```bash
npm run dev        # Runs `tsx server.ts` (Next.js dev + Socket.IO on http://localhost:3000)
npm run build      # Runs `next build`
npm start          # Runs `NODE_ENV=production tsx server.ts`
npm run typecheck  # Runs `tsc --noEmit`
npm test           # Runs `vitest run` (all 8 test suites in tests/)
```

### Critical Runtime Rules

1. **Running Live Features (`server.ts` vs Vercel Serverless):** `server.ts` initializes Socket.IO and stores the singleton on `globalThis.__nolaIo`, which Next.js API routes read via `getIo()` / `emitToSession()` (`src/app/api/_lib/helpers.ts`). All API route broadcasters also publish student-safe updates unconditionally to Firebase RTDB (`nola_sessions/<sessionId>/*`), so live sync works both on custom `server.ts` and serverless deployments (`src/lib/db/index.ts` redirects default DB path to `os.tmpdir()/nola.db` when `process.env.VERCEL` is set).
2. **`better-sqlite3` is a native C++ addon.** It is listed in `next.config.ts` under `serverExternalPackages: ['better-sqlite3']`. Avoid mixing package managers (`npm` vs `bun`) or switching Node major versions without rebuilding (`npm rebuild better-sqlite3`); an ABI mismatch causes `SIGSEGV` / Vitest `ERR_IPC_CHANNEL_CLOSED` on DB tests.
3. **Built-in Demo Data (Idempotent Seed):**
   - Demo Teacher: `guru@nola.edu` / `nola2026` (1-click via `POST /api/auth/teacher/demo`, ID `teacher-demo-1`).
   - Demo Class: `Bahasa Jerman & Inggris 10A`, code `NOLA26` (`class-demo-1`), active session `session-demo-1`, students `Raka` & `Alya`, saved material `material-demo-1` (share token `nola-demo-siklus-air`), Mading entry `mading-demo-1`, quiz `quiz-demo-1`, challenge `challenge-demo-1` (share code `ALAM2026`).

---

## 2. Non-Negotiable Product & Privacy Invariants

Never break these rules when adding or modifying features:

1. **Privacy-First Students (No Email / PII):**
   - `students` table has ONLY `id`, `class_id`, `nickname`, optional `pin_hash` (4-digit PIN hashed with `scrypt`). **Never add email, phone, or cross-school tracking fields.**
   - Students join using an unambiguous 6-char class code (excludes `0, O, 1, I, L`) or QR link (`/join?code=...`).
2. **Zero Audio Storage:**
   - `speaking_attempts` MUST remain strictly text/metric columns (`target_sentence`, `spoken_text`, `language`, `accuracy`, `wrong_words_json`, `feedback_key`). Never accept, upload, or persist audio blobs/URLs.
3. **Honest Speaking Evaluation (No Accent Scoring):**
   - `compareSpokenSentence()` (`src/lib/logic/speaking.ts`) uses Needleman-Wunsch global word alignment returning word statuses (`correct` | `wrong` | `missed`) and word accuracy. **Never add accent scoring.**
   - **German Linguistic Rules:** Umlaut differences (`ä, ö, ü` vs `a, o, u`, e.g. `schön` vs `schon`) are real pronunciation errors and MUST be marked `wrong`. Standard `ß <-> ss` equivalence (`Straße` <-> `Strasse`) and 0–10 digit/word equivalents (`3` <-> `tiga`/`three`/`drei`) ARE tolerated.
   - Always preserve the text-input fallback when microphone access is denied, silent, or unsupported.
4. **Zero-API-Key Deterministic Fast-Path & Safe AI Fallbacks:**
   - All AI endpoints (`/api/ai/voice-command`, `/api/ai/translate`, `/api/ai/generate-quiz`) MUST function offline/locally without `OPENAI_API_KEY` or `GEMINI_API_KEY`.
   - External LLM calls MUST stay strictly server-side, honor a 4s `AbortController` timeout, enforce sliding-window rate limiting (`checkAiRateLimit`), and fall back gracefully.
   - On translation error (or `simulateFailure: true`), original whiteboard elements MUST remain completely untouched.
5. **UTF-8 NFC Normalization Everywhere:**
   - Always call `.normalize('NFC')` on user input, translations, answers, dictionary entries, and board content so German `ä, ö, ü, Ä, Ö, Ü, ß` and `der/die/das` articles are never corrupted.
6. **Gamification & Classroom Safety Defaults:**
   - `classes.leaderboard_enabled` MUST default to `0` (OFF). `GET /api/student/profile` MUST return `leaderboard: null` unless the teacher explicitly enables it.
   - **Mading Digital (`/mading`)** is strictly read-only for students (no comments, no student uploads).
   - **Single-Student Edit Lock (P2):** At most ONE student (`sessions.edit_lock_student_id`) may edit the board at a time, and may only update `boardElements` (never session title, active state, or lock state).
   - **Cross-Teacher Challenge Sharing (P2):** Shared challenges enter `challenge_shares` with `status = 'pending'` and only clone into the target class after the target class's teacher explicitly accepts (`action: 'accept'`).
7. **Honest Offline Scope (PWA):**
   - Offline-capable: single-device teacher board snapshot (`localStorage`), bundled offline dictionary (`src/data/dictionary.json`, 186 entries, `< 150 KB`, CC0 1.0), local speaking practice & local quiz.
   - Network-required (explicitly bypassed in `public/sw.js`): Socket.IO sync, auth, sessions, attendance/wheel, mading, challenges, submissions, points, dashboard, AI endpoints.
8. **Explicit Non-Goals (Do Not Build Without Explicit Request):**
   - No standalone `/translate` page (translation lives inline on the whiteboard).
   - No global/cross-school leaderboards, no voice/video calling, no paid course catalog/marketplace, no open-ended AI chat partner, no Japanese data pack yet (`src/lib/i18n` is extension-ready).

---

## 3. Repository Map

```text
server.ts                               # Custom HTTP + Next.js + Socket.IO server (globalThis.__nolaIo)
public/
  manifest.json                         # PWA manifest (theme #e0530a, lang id)
  sw.js                                 # Service worker enforcing honest offline cache scope
data/
  nola.db                               # Default local SQLite database (auto-created + seeded)
docs/
  AUDIT.md                              # PRD audit, KP checklist, PRD 5.1a element architecture
  ASSUMPTIONS.md                        # Minimal technical & design assumptions
  IDEAS.md                              # Post-v1.0 roadmap & explicit non-goals
src/
  types/index.ts                        # Single source of truth for all TS domain & Socket.IO contracts
  hooks/useLiveSession.ts               # Client Socket.IO + REST fallback + localStorage offline board hook
  data/
    dictionary.json                     # 186 trilingual entries (62/lang, ~118 KB, CC0 1.0)
    speaking-sentences.json             # 48 curated sentences (16/lang: ID/EN/DE, CC0 1.0)
  lib/
    auth.ts                             # scrypt hashing, HMAC-SHA256 cookies (teacher & student side-by-side)
    security.ts                         # Input/board sanitization, crypto codes/IDs, SlidingWindowRateLimiter
    export-board.ts                     # Client-side 2x high-DPI Canvas PNG & print-to-PDF export
    db/
      schema.ts                         # 14 SQLite tables + indexes + initializeSchema()
      index.ts                          # Singleton getDb(), createDb(), closeDb(), seedDemoData(), DEMO_IDS
    ai/
      voice-parser.ts                   # Fast-path voice/text command parser (<50ms) + optional LLM
      language-elements.ts              # PRD 5.1a builders: vocab_card, sentence_analysis, language_compare
      translator.ts                     # Language detection + trilingual glossary translator + optional LLM
      quiz-generator.ts                 # Board-grounded MCQ/fill_blank/speaking + German article generator
    logic/
      attendance.ts                     # Present-only spin wheel picker & balanced Fisher-Yates group splitter
      scoring.ts                        # Answer normalization, challenge grading, retry decay, level math
      speaking.ts                       # Needleman-Wunsch DP word alignment & frequent missed-word aggregation
    i18n/
      types.ts                          # Strongly-typed Messages schema & dot-separated MessageKey union
      index.ts                          # LANGUAGE_REGISTRY (id/en/de), t(), getSpeechLocale(), helpers
      id.ts, en.ts, de.ts               # Complete localized message catalogs (id is default)
  components/
    AppShell.tsx                        # Wraps app in I18nProvider + Navbar + Footer (/privacy, /credits)
    I18nProvider.tsx                    # Language, root fontScale (A/A+/A++), online state, SW registration, notifyAuthChanged()
    Navbar.tsx                          # Top navigation, lang & font-scale switchers, dual-role badges, offline banner
    whiteboard/
      WhiteboardCanvas.tsx              # Pan/zoom canvas, drag/resize, renders all 9 BoardElementTypes + floating toolbar
      ElementEditorModal.tsx            # Manual create/edit forms for all 9 BoardElementTypes
    class/
      VoiceCommandBar.tsx               # Web Speech API + text fallback command bar & blank template fallback
      AttendanceWheelPanel.tsx          # Auto attendance list, manual toggle, spin wheel, group split, history
      LiveQuizPanel.tsx                 # Teacher live quiz draft/review/edit/launch/close/results drawer
      StudentQuizModal.tsx              # Student live quiz answer submission modal (1x per question)
      SaveMaterialModal.tsx             # Save board snapshot + optional publish to Mading + share link
      ClassQrModal.tsx                  # Class join code + QR code display modal
      ChallengeSharePanel.tsx           # P2 cross-teacher challenge share request & accept/decline UI
    speaking/
      SpeakingPracticeWidget.tsx        # Reusable W3C Web Speech STT + TTS + text fallback + word diff UI
  app/
    layout.tsx                          # Root layout (<html lang="id">, metadata, AppShell)
    globals.css                         # Tailwind v4 @theme tokens, WCAG AA palette, .nola-* utilities, @media print
    page.tsx                            # Landing page (Mode Kelas & Mode Mandiri overview, 1-click Demo Teacher)
    login/page.tsx                      # Teacher login / register / 1-click demo login
    join/page.tsx                       # Student join via classCode (?code=) + nickname + optional 4-digit PIN
    teacher/page.tsx                    # Teacher hub: classes list, create class, QR modal, saved materials
    teacher/class/[id]/page.tsx         # Live Teacher Whiteboard studio (canvas, voice, undo/redo, drawer tabs, export)
    teacher/challenges/page.tsx         # Challenge CRUD, AI generation from material, results, P2 share panel
    teacher/dashboard/page.tsx          # Progress analytics, SVG charts, missed words, point weights, leaderboard toggle
    class/[code]/page.tsx               # Student Live Classroom view (filters !el.isDraft, quiz modal, P2 edit request)
    student/challenges/page.tsx         # Student challenge list with attempts & best scores
    student/challenges/[id]/page.tsx    # Student challenge solver (MCQ, fill_blank, speaking) & graded feedback
    student/profile/page.tsx            # Student level, points, submissions, speaking history, optional leaderboard
    speaking/page.tsx                   # Standalone speaking practice (reads ?sentence=&lang=&title=&hint= from board)
    mading/page.tsx                     # Class Digital Bulletin (teacher CRUD, student read-only + filter/search)
    dictionary/page.tsx                 # Offline-first bundled dictionary + custom class words + teacher add form
    materials/[token]/page.tsx          # Public read-only material viewer + PNG/PDF export
    privacy/page.tsx                    # Privacy policy & honest offline scope
    credits/page.tsx                    # Open-source attributions & CC0 1.0 lexicon license
    api/...                             # 34 Route Handlers + api/_lib/helpers.ts
tests/                                  # 8 Vitest unit & end-to-end API integration test suites
```

---

## 4. Database Schema (`src/lib/db/schema.ts`)

SQLite with `PRAGMA foreign_keys = ON`. Complex nested structures are persisted as JSON strings (`*_json`) and parsed safely via `safeJsonParse()`.

| Table | Key Columns & Constraints | Notes |
| :--- | :--- | :--- |
| `teachers` | `id`, `email` (`UNIQUE NOCASE`), `password_hash`, `preferred_language` | Scrypt password hash |
| `classes` | `id`, `teacher_id`, `class_code` (`UNIQUE NOCASE`), `leaderboard_enabled` (default `0`), `point_weights_json` | Default weights `{"easy":100,"medium":200,"hard":300}` |
| `students` | `id`, `class_id`, `nickname`, `pin_hash` (`NULL` ok), `UNIQUE(class_id, nickname NOCASE)` | **NO email column** |
| `sessions` | `id`, `class_id`, `board_state_json`, `active_quiz_json`, `edit_lock_student_id`, `edit_requests_json`, `is_active` | Only 1 active session per class when creating new sessions |
| `attendance` | `id`, `session_id`, `student_id`, `status` (`present`\|`absent`), `UNIQUE(session_id, student_id)` | Upserted to `present` on join |
| `materials` | `id`, `class_id`, `session_id`, `teacher_id`, `board_elements_json`, `share_token` (`UNIQUE`), `is_published` | Publicly readable by unguessable `share_token` |
| `quizzes` | `id`, `class_id`, `session_id`, `teacher_id`, `questions_json`, `is_active` (`0=draft`, `1=live`, `2=closed`) | Tri-state integer mapped via `quizStatusFromDb/ToDb` |
| `quiz_responses` | `id`, `quiz_id`, `student_id`, `question_id`, `answer`, `is_correct`, `score`, `UNIQUE(quiz_id, student_id, question_id)` | Enforces 1 submission per student per question (`409` on duplicate) |
| `challenges` | `id`, `class_id`, `teacher_id`, `difficulty`, `questions_json`, `due_at`, `max_attempts`, `share_code` (`UNIQUE NOCASE`), `is_active` | Supports `mcq`, `fill_blank`, `speaking` |
| `challenge_shares` | `id`, `challenge_id`, `source_teacher_id`, `target_class_id`, `status` (`pending`\|`accepted`\|`declined`), `UNIQUE(challenge_id, target_class_id)` | P2 teacher-approved cross-class sharing |
| `submissions` | `id`, `challenge_id`, `class_id`, `student_id`, `attempt_number`, `answers_json`, `score`, `max_score`, `points_awarded`, `UNIQUE(challenge_id, student_id, attempt_number)` | Total student points = `SUM(MAX(points_awarded) per challenge)` |
| `speaking_attempts` | `id`, `class_id`, `session_id`, `student_id`, `sentence_id`, `target_sentence`, `spoken_text`, `language`, `accuracy`, `wrong_words_json`, `feedback_key` | **NO audio column** |
| `mading_entries` | `id`, `class_id`, `material_id`, `teacher_id`, `content_json`, `language`, `pinned` | Syncs `materials.is_published` on publish/delete |
| `custom_dictionary_entries` | `id`, `teacher_id`, `class_id`, `word`, `language`, `article`, `part_of_speech`, `translations_json`, `definition_json`, `example_sentence`, `example_translations_json` | Merged with bundled dictionary and fed into `/api/ai/translate` |

---

## 5. Authentication & Dual-Session Design (`src/lib/auth.ts`)

- **Two Independent Cookies:**
  - `nola_teacher_session` (`TeacherSessionUser`)
  - `nola_student_session` (`StudentSessionUser`)
  - Both are `HttpOnly`, `SameSite=Lax`, HMAC-SHA256 signed (`<base64url-payload>.<base64url-sig>`), 7-day TTL, verified with `crypto.timingSafeEqual`.
  - Both cookies can coexist in the same browser so a presenter/judge can run Teacher and Student tabs side-by-side.
- **Disambiguating Dual Sessions:**
  - Use `getTeacherSession(req)`, `getStudentSession(req)`, or `getBothSessions(req)`.
  - `GET /api/challenges` and `GET /api/challenges/[id]` accept `?role=student` so student pages always receive the answer-stripped student view even when a teacher cookie is also present.
  - Client components call `notifyAuthChanged()` (`src/components/I18nProvider.tsx`) after login/join/logout so `Navbar` refreshes `/api/auth/me`.

---

## 6. Real-Time Hybrid Sync Contract (`firebase-rtdb.ts`, `server.ts`, & `src/hooks/useLiveSession.ts`)

- **Primary Transport (Firebase RTDB):** Client `useLiveSession` subscribes to `nola_sessions/<sessionId>` (`board`, `attendance`, `activeQuiz`, `wheelResult`, `editAccess` JSON envelopes) via `src/lib/firebase-client.ts`, while mutations flow through authenticated REST API routes (`PATCH /api/sessions/[id]`, `PATCH /api/sessions/[id]/attendance`, `POST /api/sessions/[id]/edit-access`, `POST /api/sessions/[id]/wheel`, `PATCH /api/quizzes/[id]`) which publish updates via `publishSessionEventToFirebase()`.
- **Draft Confidentiality on RTDB:** `buildSafeBoardBroadcastPayload()` ALWAYS strips `isDraft: true` elements before publishing to Firebase RTDB or Socket.IO student rooms.
- **Socket.IO Fallback (`server.ts`):** If RTDB fails (e.g., permission-denied) or `NEXT_PUBLIC_NOLA_REALTIME_TRANSPORT=socketio`, `useLiveSession` automatically switches to Socket.IO (`/socket.io`, cookie auth middleware, `session:<sessionId>` & `class:<classId>` rooms).
- **Live Quiz Answer Stripping:** Whenever `activeQuiz.isOpen === true`, both `server.ts` (`sanitizeActiveQuizForSocket`) and REST routes (`stripQuizAnswers`) remove `correctAnswer` and `explanation` before sending to students.
- **Offline Teacher Board Snapshot:** `useLiveSession` saves teacher board edits to `localStorage` under `nola_offline_board:<sessionId>` and coalesces rapid REST `PATCH /api/sessions/[id]` calls cleanly, flushing pending edits upon reconnect.

---

## 7. API Route Inventory (`src/app/api/`)

| Endpoint | Methods | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `/api/auth/teacher/register` | `POST` | Public | Create teacher account (`scrypt`) & set teacher cookie |
| `/api/auth/teacher/login` | `POST` | Public | Verify credentials & set teacher cookie |
| `/api/auth/teacher/demo` | `POST` | Public | Re-seed idempotently & log into `guru@nola.edu` |
| `/api/auth/student/join` | `POST` | Public | Join class by code + nickname (+ optional 4-digit PIN), auto-mark attendance `present` |
| `/api/auth/me` | `GET` | Any | Return active `{ teacher, student }` with live student stats |
| `/api/auth/logout` | `POST` | Any | Clear `teacher`, `student`, or `all` session cookies |
| `/api/classes` | `GET`, `POST` | Teacher | List teacher classes with counts; create class + unique 6-char code + initial active session + QR |
| `/api/classes/[id]` | `GET`, `PATCH` | Owner / Class Student (`GET`); Owner (`PATCH`) | Class details, sessions, roster, QR; update metadata, `leaderboardEnabled`, `pointWeights` |
| `/api/sessions` | `GET`, `POST` | Teacher | List session history with attendance; start new session (closes prior active session, optional `carryOverBoard`) |
| `/api/sessions/[id]` | `GET`, `PATCH` | Owner / Student (`GET`); Owner or Edit-Lock Student (`PATCH`) | Hydrate session state; update board (sanitized + broadcast), title, active flag, or edit lock |
| `/api/sessions/[id]/attendance` | `GET`, `PATCH` | Owner / Student (`GET`); Owner (`PATCH`) | Roster + attendance list; toggle student `present`/`absent` & broadcast |
| `/api/sessions/[id]/edit-access` | `POST` | Class Student (`request`); Owner (`grant`/`revoke`) | Request, grant (max 1 student), or revoke P2 board edit lock & broadcast |
| `/api/sessions/[id]/wheel` | `POST` | Teacher Owner | Spin wheel (`pick_one`) or `split_groups` strictly from present students; optional `postToBoard` |
| `/api/ai/voice-command` | `POST` | Teacher or Edit-Lock Student | Rate-limited; parses voice/text command → board elements or `create_quiz` intent; returns `fallbackTemplate` on failure |
| `/api/ai/translate` | `POST` | Teacher or Edit-Lock Student | Rate-limited; inline ID/EN/DE translation merging custom DB + bundled dictionary + optional LLM |
| `/api/ai/generate-quiz` | `POST` | Teacher | Rate-limited; generates MCQ/fill_blank/speaking questions grounded in board elements |
| `/api/quizzes` | `GET`, `POST` | Auth (`GET`); Teacher (`POST`) | List class/session quizzes; create draft quiz (`is_active = 0`) |
| `/api/quizzes/[id]` | `GET`, `PATCH`, `DELETE` | Auth (`GET`); Owner (`PATCH`/`DELETE`) | Detail + stats; edit draft, launch `live`, close `closed`, broadcast `quiz_state` |
| `/api/quizzes/[id]/respond` | `POST` | Class Student | Submit 1 answer per question (`409` on duplicate), broadcast live stats |
| `/api/materials` | `GET`, `POST` | Teacher | List saved materials; snapshot board + generate crypto `shareToken` + optional publish to Mading |
| `/api/materials/[id]` | `GET`, `PATCH`, `DELETE` | Teacher Owner | Manage saved material |
| `/api/materials/share/[token]` | `GET` | Public | Read-only material view excluding teacher email, class code, student PII |
| `/api/mading` | `GET`, `POST` | Public (`GET`); Teacher (`POST`) | Filterable/searchable class bulletin; publish saved material to Mading |
| `/api/mading/[id]` | `PATCH`, `DELETE` | Teacher Owner | Edit/pin/delete Mading entry (syncs `materials.is_published`) |
| `/api/challenges` | `GET`, `POST` | Auth (`GET`, supports `?role=student`); Teacher (`POST`) | List challenges with attempts/stats; create challenge (MCQ/fill_blank/speaking) |
| `/api/challenges/[id]` | `GET`, `PATCH`, `DELETE` | Auth (`GET`, `?role=student`); Owner (`PATCH`/`DELETE`) | Challenge detail (answer-stripped for student); edit/delete |
| `/api/challenges/[id]/submit` | `POST` | Class Student | Enforces deadline & `maxAttempts`; server-side grades & re-verifies speaking text; awards decayed points; logs `speaking_attempts` |
| `/api/challenges/[id]/results` | `GET` | Teacher Owner | Per-student aggregated challenge scores & attempt history |
| `/api/challenges/shares` | `GET`, `POST` | Teacher | List incoming/outgoing P2 share requests; send share request by target class code |
| `/api/challenges/shares/[id]` | `PATCH` | Target Class Owner | Accept (clones challenge in a transaction) or decline pending share request |
| `/api/dashboard` | `GET` | Teacher | Class progress summary, per-student metrics, `topMissedWords` aggregation |
| `/api/student/profile` | `GET` | Student | Personal level/points, submissions, speaking summary, class leaderboard (`null` unless enabled) |
| `/api/dictionary` | `GET`, `POST` | Public (`GET`); Teacher (`POST`) | Search custom (+ optional `includeBundled=true`) dictionary; add custom class word |
| `/api/speaking/sentences` | `GET` | Public/Auth | Extracts sentences from class/published teacher materials + bundled `speaking-sentences.json` |
| `/api/speaking/attempts` | `GET`, `POST` | Student (`GET`); Public/Student (`POST`) | Evaluates spoken text server-side; persists text-only metrics if authenticated as student |

---

## 8. Whiteboard Element System & Lockstep Checklist

All 9 supported `BoardElementType` values (`src/types/index.ts`):
- **General elements:** `text`, `concept_map`, `list`, `table`, `translation`, `groups`
- **PRD 5.1a Language elements (default `isDraft: true` until teacher publishes):**
  - `vocab_card`: `{ topic, items: VocabCardItem[] }` — pulls from `src/data/dictionary.json` first, includes German `der/die/das` articles, Indonesian meaning, example sentence, TTS button, and actions for Speaking Practice / Quiz / Save to Dictionary.
  - `sentence_analysis`: `{ sentence, parts: SentencePart[], grammarNote }` — color-coded grammar roles (`subject`, `verb`, `object`, `adverbial`) following ID SPOK, EN SVO, and DE V2 (including inverted V2).
  - `language_compare`: `{ leftLanguage, rightLanguage, leftSentence, rightSentence, leftParts, rightParts, orderHighlights, summaryNote }` — side-by-side comparison with word-order highlights.

**Whenever you add or modify a `BoardElementType` or its `content` shape, update ALL of these files in lockstep:**
1. `src/types/index.ts` (`BoardElementType` + payload interfaces)
2. `src/lib/security.ts` (`VALID_BOARD_TYPES` + `sanitizeBoardElements` — otherwise unknown types silently downgrade to `'text'`)
3. `src/lib/ai/language-elements.ts` & `src/lib/ai/voice-parser.ts` (fast-path intent detection, builder, blank fallback template)
4. `src/lib/ai/quiz-generator.ts` (extract terms, German nouns, candidate speaking sentences, and questions)
5. `src/app/api/speaking/sentences/route.ts` (`extractSentencesFromBoard`)
6. `src/components/whiteboard/WhiteboardCanvas.tsx` (`TYPE_META`, `TypeIcon`, `renderElementBody`, floating action bar)
7. `src/components/whiteboard/ElementEditorModal.tsx` (manual editing form)
8. `src/app/teacher/class/[id]/page.tsx` (`extractReadableTextFromElement` for inline translation + manual toolbar buttons)
9. `src/lib/export-board.ts` (`TYPE_LABELS`, `TYPE_DEFAULTS`, `measureElementHeight`, `drawElementCard`, PDF HTML renderer)

### Voice Parser Intent Precedence (`src/lib/ai/voice-parser.ts`)

`parseVoiceCommandFastPath()` checks intents in strict order:
1. `create_quiz` (guarded against concept map / table / vocab card / sentence analysis keywords)
2. `sentence_analysis` (*bedah kalimat*, *SPOK*, *sentence analysis*, *Satzanalyse*)
3. `language_compare` (*bandingkan kalimat*, *perbandingan dua bahasa*, *compare sentence*)
4. `vocab_card` (*kartu kosakata*, *vocabulary cards*, *flashcards*, *Vokabelkarten*)
5. `concept_map` (*peta konsep*, *mind map*, *diagram*, *Konzeptkarte*)
6. `table` (*tabel*, *table*, *Tabelle*, *perbandingan*)
7. `vocabulary_list` (*kosakata*, *tulis tiga kosakata...* — kept distinct from `vocab_card` for backwards compatibility!)
8. `text` (default fallback note; if `OPENAI_API_KEY` or `GEMINI_API_KEY` is configured, unstructured commands may invoke LLM)

---

## 9. Domain Logic & Scoring Invariants

- **Challenge Grading (`src/lib/logic/scoring.ts`):**
  - `mcq`: exact match via `normalizeAnswer()` (NFC, lowercase, strip outer quotes & trailing punctuation).
  - `fill_blank`: exact match, German `ß <-> ss` equivalence, and omitted leading article tolerance (e.g. `Apfel` matches `der Apfel`), while **strictly rejecting** wrong articles (`die Apfel` != `der Apfel`) and umlaut errors.
  - `speaking`: server-side recomputed via `compareSpokenSentence()` (never trusts client-submitted accuracy); passes at `accuracy >= 0.75`.
- **Points & Retry Decay:**
  - `points = Math.round(basePoints * accuracy * multiplier)`
  - Multipliers: Attempt 1 → `1.0`, Attempt 2 → `0.75`, Attempt 3 → `0.5`, Attempt ≥ 4 → `0.25`.
  - Default weights: `easy: 100`, `medium: 200`, `hard: 300` (configurable per class via `PATCH /api/classes/[id]`).
  - Student cumulative points = sum of **best** `points_awarded` per distinct `challenge_id`.
- **Level Thresholds:** `L1=0, L2=200, L3=500, L4=900, L5=1400, L6=2000`, then `+700` per level.
- **Attendance & Spin Wheel (`src/lib/logic/attendance.ts`):**
  - `pickRandomPresentStudent` and `splitPresentIntoGroups` MUST ONLY operate on `status === 'present'` students.
  - Groups use Fisher-Yates shuffle + round-robin distribution (size difference ≤ 1, clamped to `[1, present.length]`).

---

## 10. i18n & Frontend Design System

### i18n (`src/lib/i18n/`)
- Default language is Indonesian (`id`). Supported: `id` (`id-ID`), `en` (`en-US`), `de` (`de-DE`).
- Single registry: `LANGUAGE_REGISTRY` in `src/lib/i18n/index.ts`.
- Adding a new UI language (e.g., `ja`) only requires creating `src/lib/i18n/ja.ts` satisfying `Messages` (`src/lib/i18n/types.ts`) and registering one entry in `LANGUAGE_REGISTRY`.
- Whenever adding a UI translation key, add it to `types.ts`, `id.ts`, `en.ts`, and `de.ts` together so `npm run typecheck` stays green.

### Styling & Accessibility (`src/app/globals.css`)
- **Warm Paper & Archival Ink Studio Palette (WCAG AA >= 4.5:1):** Warm Paper background (`--nola-bg: #faf8f5`, `--nola-surface: #ffffff`, `--nola-surface-subtle: #f4f0e8`), Archival Ink (`--nola-ink: #1a1918`), Terracotta primary (`--nola-primary: #c2410c`), Slate Blue accent (`--nola-accent: #1e40af`), Crimson (`--nola-danger: #b91c1c`).
- Reuse semantic classes: `.font-editorial`, `.tabular-nums`, `.nola-card`, `.nola-btn-primary`, `.nola-btn-accent`, `.nola-btn-secondary`, `.touch-target` (min `44x44px` for mobile), `.board-grid-bg`, `.no-print` (`.nola-brand-bar` has been removed).
- Respect root font scaling (`normal` 100% / `large` 112.5% / `xlarge` 125% controlled by `I18nProvider`) by using `rem`-based Tailwind classes rather than hardcoded `px` font sizes.
- User-facing API error messages are written in clear Indonesian (matching the app's primary classroom locale).

---

## 11. Environment Variables

All environment variables read in `src/` and `server.ts`:

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP + Socket.IO listen port |
| `HOSTNAME` | `0.0.0.0` | Bind host in `server.ts` |
| `NODE_ENV` | `development` | Controls Next.js dev vs prod mode and secret warning |
| `NOLA_DB_PATH` | `data/nola.db` (or `/tmp/nola.db` on `VERCEL`) | SQLite file path or `:memory:` |
| `NOLA_SKIP_SEED` | unset | Set `'1'` to skip automatic demo seeding |
| `NOLA_AUTH_SECRET` | dev fallback | HMAC-SHA256 signing secret (min 16 chars; set strong value in prod) |
| `NOLA_COOKIE_SECURE` | auto (`https` / `x-forwarded-proto`) | Optional explicit `'true'` or `'false'` override |
| `OPENAI_API_KEY` | unset | Optional server-side OpenAI key (takes precedence over Gemini if both set) |
| `OPENAI_MODEL` | `gpt-4o-mini` | OpenAI model name read by `src/lib/ai/*` |
| `GEMINI_API_KEY` | unset | Optional server-side Gemini key |
| `GEMINI_MODEL` | `gemini-2.0-flash` | Gemini model name read by `src/lib/ai/*` |
| `NOLA_AI_RATE_LIMIT_MAX` | `30` | Max AI requests per window per user/IP |
| `NOLA_AI_RATE_LIMIT_WINDOW_MS` | `60000` | Sliding window duration in ms |
| `NEXT_PUBLIC_FIREBASE_*` | built-in NoLa RTDB config | Optional override for browser Firebase SDK config (`API_KEY`, `AUTH_DOMAIN`, `DATABASE_URL`, `PROJECT_ID`, `STORAGE_BUCKET`, `MESSAGING_SENDER_ID`, `APP_ID`, `MEASUREMENT_ID`) |
| `NEXT_PUBLIC_NOLA_REALTIME_TRANSPORT` | unset | Set `'socketio'` to force Socket.IO and skip Firebase RTDB on the client |
| `FIREBASE_DATABASE_URL` | `NEXT_PUBLIC_FIREBASE_DATABASE_URL` fallback | Server-side RTDB REST publisher URL |
| `FIREBASE_DATABASE_SECRET` | unset | Optional legacy RTDB database secret appended as `?auth=...` on server writes |
| `NOLA_DISABLE_FIREBASE` | unset | Set `'1'` to disable server-side Firebase RTDB REST publishing |

---

## 12. Testing Conventions (`tests/`)

- **Unit Suites:** `ai-engines.test.ts`, `attendance.test.ts`, `language-elements.test.ts`, `scoring.test.ts`, `security.test.ts`, `speaking.test.ts`.
  - `speaking.test.ts` asserts **0 false positives** across `>= 10` sentences each in ID, EN, and DE, plus umlaut error detection (`schön` vs `schon`) and `ß <-> ss` equivalence.
- **API Integration Suites:** `p0-api-integration.test.ts` and `p1-p2-integration.test.ts`.
  - Import Next.js route handlers (`GET`, `POST`, `PATCH`, `DELETE`) directly and pass standard Web `Request` objects with extracted `cookie` headers.
  - Isolate SQLite per suite using `fs.mkdtempSync(path.join(os.tmpdir(), ...))`, setting `process.env.NOLA_DB_PATH`, and calling `closeDb()` + `getDb()` in `beforeAll` / `afterAll` (restoring `process.env` and removing temp dir on teardown).
- Always run `npm run typecheck && npm test` after changes.

---

## 13. Known Quirks & Gotchas to Keep in Mind

1. **Env Var Name Mismatch:** `.env.example` documents `NOLA_AI_MODEL`, whereas `src/lib/ai/voice-parser.ts`, `translator.ts`, and `quiz-generator.ts` actually read `OPENAI_MODEL` and `GEMINI_MODEL`.
