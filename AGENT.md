# AGENT.md — NoLa AI Engineering & Design Handbook

> **NoLa** (*kNOwledge LAnguage* — *Papan Tulis Pintar untuk Pembelajaran Bahasa*) is a privacy-first interactive language classroom web application for **Indonesian (`id`)**, **English (`en`)**, and **German (`de`)**.

Read this handbook first before planning, designing, refactoring, or extending NoLa. It reflects the current codebase (`HEAD` at `097b69f`+) and serves as the authoritative reference for **product scope**, **Graphify codebase navigation**, **NoLa v2 design & typography**, **unified JWT auth & RBAC**, **private Firebase RTDB SSE + Socket.IO sync**, **ADK board agent**, and **improvement priorities**.

---

## 1. Project Overview & Core Workflows

NoLa separates its public showcase landing page at **`/`** (`src/app/page.tsx`) from the interactive core application under **`/app/*`** (`src/app/app/*`):

1. **Mode Kelas (Live Classroom Studio):**
   - **Teacher Studio (`/app/teacher/class/[id]`):** Pan/zoom dot-grid whiteboard with **9 structured element types** (`vocab_card`, `sentence_analysis` SPOK/SVO/V2, `language_compare`, `concept_map`, `table`, `list`, `text`, `translation`, `groups`), voice/text commands (`< 50ms` deterministic fast-path + optional LLM), experimental **ADK Whiteboard Agent** (`POST /api/ai/board-agent`), inline trilingual translation, undo/redo, 2× high-DPI PNG & print-to-PDF export, attendance tracking, present-only spin wheel & balanced group splitter, AI-assisted live board quizzes, single-student P2 edit lock, and 1-click board snapshots saved as Materials / Mading entries.
   - **Student Live View (`/app/class/[code]`):** Joins via 6-char class code or QR (`/app/join?code=...`) + nickname + optional 4-digit PIN (or unified student account via `/app/login`). Receives `< 1s` live board updates (excluding unpublished teacher drafts), live quiz modals (answers stripped while open), spin wheel announcements, mobile auto-fit canvas, fullscreen view, and P2 edit-access requests.
2. **Mode Mandiri (Self-Study & Review):**
   - **Mading Digital (`/app/mading`):** Read-only class bulletin published by teachers from saved whiteboard snapshots.
   - **Latihan Bicara (`/app/speaking`):** Browser-side W3C Web Speech API pronunciation practice + text fallback with honest word-by-word Needleman-Wunsch alignment (**zero audio storage, zero accent scoring**).
   - **Kamus Offline (`/app/dictionary`):** Bundled CC0 trilingual dictionary (`src/data/dictionary.json` + expanded `public/data/langle.json` with related word suggestions & machine translations) merged with custom teacher class vocabulary.
   - **Tantangan & Progres (`/app/student/challenges`, `/app/student/profile`, `/app/teacher/challenges`, `/app/teacher/dashboard`):** Practice challenges (`mcq`, `fill_blank`, `speaking`), transparent retry point decay (`100% -> 75% -> 50% -> 25%`), progressive levels, frequent missed-word analytics, and opt-in class leaderboard (**OFF by default**).
3. **Manajemen Console (`/app/manajemen/*`):**
   - Modular left-sidebar RBAC console for **Superadmin** and **Admin** accounts (`/app/manajemen/login`, `/app/manajemen/admin`, `/app/manajemen/guru`, `/app/manajemen/siswa`, `/app/manajemen/kelas`, `/app/manajemen/scripting`) backed by `src/lib/admin/provisioning.ts` and `/api/admin/manage`.

### Built-in Demo Credentials (Idempotent Auto-Seed)
- **Demo Teacher (1-click via `/app/login` or `POST /api/auth/teacher/demo`):** `guru@nola.edu` / `nola2026` (`teacher-demo-1`)
- **Demo Class:** `Bahasa Jerman & Inggris 10A`, join code **`NOLA26`** (`class-demo-1`), active session `session-demo-1`, demo students `Raka` & `Alya`, saved material `material-demo-1` (`/app/materials/nola-demo-siklus-air`), Mading entry `mading-demo-1`, live quiz `quiz-demo-1`, challenge `challenge-demo-1` (share code `ALAM2026`).

---

## 2. Codebase Navigation with Graphify (`graphify-out/`)

> **API Protocol Clarification:** NoLa does **NOT** use GraphQL — it uses **Next.js App Router REST APIs** (`src/app/api/**`) paired with **server-proxied Firebase RTDB SSE** and **Socket.IO**. When prompts mention "graph" or "graphql" in this repo, they refer to the local **Graphify AST knowledge graph** in `graphify-out/`.

Always query **Graphify** before doing broad file searches or reading large files so you save context tokens and immediately inspect cross-file impact:

```bash
# Fast structural lookups (terse file:line output, tens of tokens)
graphify def <SymbolName>              # Exact definition location (e.g. graphify def emitBoardState)
graphify callers <SymbolName>          # All call sites into a function (cross-checked with rg)
graphify callees <SymbolName>          # Functions called by a symbol
graphify callers <SymbolName> --depth 3 # Blast-radius trace ("what breaks if I change X?")
graphify chain <FromSymbol> <ToSymbol> # Hop-by-hop call path between two symbols
graphify importers <FileOrModule>      # Files importing a module
graphify tests <SymbolName>            # Test files exercising a symbol
graphify outline <FilePath>            # Symbol outline with line numbers before reading whole file

# Broad concept / cross-file traversal
graphify query "<question>"            # BFS subgraph traversal
graphify query "<question>" --dfs --budget 1500
graphify path "<ConceptA>" "<ConceptB>"
graphify explain "<NodeName>"
```

### Graph Artifacts & Hygiene
- `graphify-out/GRAPH_REPORT.md` — Corpus summary, **God Nodes** (`getDb()`, `jsonError()`, `LanguageCode`, `useI18n()`, `parseJsonBody()`, `sanitizeText()`, `getTeacherSession()`, `generateId()`), communities, and import-cycle audit.
- `graphify-out/graph.json` — Queryable GraphRAG/NetworkX graph.
- `graphify-out/graph.html` — Interactive visual graph explorer.
- **Keeping it fresh after commits/pulls:** Run `/graphify . --update` (or full rebuild `/graphify . --force` if files were deleted/renamed) via the installed skill at `~/.claude/skills/graphify/SKILL.md`.
- **Git Hygiene:** Keep `graphify-out/` and `bun.lock` **untracked / excluded from commits** unless explicitly requested.

---

## 3. Core Architecture, Tech Stack & Runtime Playbook

- **Framework:** Next.js 15 (`15.3.0` / `15.5.x`, App Router), React 19, TypeScript (`strict: true`), Tailwind CSS v4 (`@tailwindcss/postcss`), Lucide icons (`lucide-react`).
- **AI / Agents:** Deterministic local fast-path (`< 50ms`) + optional OpenAI / Gemini + **`@google/adk` (`^2.6.0`)** whiteboard agent harness (`src/lib/ai/board/`).
- **Real-Time Sync:** Private server-only **Firebase RTDB** (`/nola_private_sessions/<id>/<channel>.json`) proxied via authenticated SSE (`GET /api/sessions/[id]/stream`), with automatic fallback to **Socket.IO** (`4.8.1` on `/socket.io` via `server.ts`).
- **Database:** SQLite via `better-sqlite3` (`13.2.0`), WAL mode (file DBs), `PRAGMA foreign_keys = ON`, `busy_timeout = 5000`.
- **Email / OTP:** `nodemailer` (`^10.6.7`, TLS required) for password reset OTP codes (`/api/auth/reset-password`).
- **Validation:** `zod` (`3.24.2`) via `parseJsonBody()`.
- **Speech & Audio:** 100% client-side W3C Web Speech API + mandatory text fallbacks.

### Commands & Critical Bun vs Node Rules
```bash
# Recommended when node_modules/better-sqlite3 is compiled for Bun ABI
npm run typecheck                                   # TypeScript check (tsc --noEmit)
bun test tests/                                     # Runs all 10 test suites (~2-4s)
rm -rf .next && bun run build                       # Production Next.js build
NOLA_AUTH_SECRET="dev-secret-at-least-16-chars" NODE_ENV=production bun server.ts

# Standard npm scripts (use when better-sqlite3 matches your Node ABI)
npm run dev                                         # tsx server.ts (Node dev hot-reload)
npm run start                                       # NODE_ENV=production tsx server.ts
npm test                                            # vitest run
```

> **CRITICAL RUNTIME PITFALLS:**
> 1. **Never run `bun --watch server.ts` (Next.js dev mode under Bun):** Next.js 15 dev webpack hangs/crashes under Bun (`Illegal constructor at ResolveMessage`) AND deletes `.next/BUILD_ID`. Always build first (`bun run build`) and run with `NODE_ENV=production bun server.ts` (with `NOLA_AUTH_SECRET` set to >= 16 chars!).
> 2. **`NOLA_AUTH_SECRET` required in production:** `src/lib/auth.ts` throws an error if `NODE_ENV=production` and `NOLA_AUTH_SECRET` is unset or `< 16` chars.
> 3. **`better-sqlite3` ABI mismatch:** `better-sqlite3` is in `next.config.ts` `serverExternalPackages`. Mixing Bun and Node without `npm rebuild better-sqlite3` causes `SIGSEGV` / `ERR_IPC_CHANNEL_CLOSED` on DB tests.
> 4. **Vercel Serverless SQLite caveat:** `src/lib/db/index.ts` uses `/tmp/nola.db` when `process.env.VERCEL` is set (ephemeral across cold starts). For durable production persistence, host on VPS/Railway/Render/Fly.io OR migrate `src/lib/db` to Turso/LibSQL/Postgres.

---

## 4. NoLa v2 Design System, Typography & Motion Rules

NoLa v2 blends **Warm Cream editorial stationery** with **Deep Navy ink**, **Vibrant Orange & Cobalt Blue** accents, tactile spring physics, and high-contrast classroom legibility.

### 4.1 Color Tokens (`src/app/globals.css`)

| Token | Hex | Role & Usage |
| :--- | :--- | :--- |
| `--nola-bg` | `#FBF6EE` | Warm Cream page canvas |
| `--nola-surface` | `#FFFFFF` | Cards, modals, whiteboard canvas, navbar |
| `--nola-surface-subtle` | `#F7F1E6` | Secondary surfaces, panels, chips, tabs |
| `--nola-border` | `#E7DFD3` | Subtle structural borders |
| `--nola-border-strong` | `#D5CBBF` | Interactive borders (inputs, outlines, board cards) |
| `--nola-ink` | `#0B1A33` | Deep Navy primary ink (headings, body copy) |
| `--nola-ink-secondary` | `#4A5568` | Secondary copy, descriptions |
| `--nola-ink-muted` | `#64748B` | Captions, metadata, placeholders |
| `--nola-primary` | `#FF6B1A` | Vibrant Orange primary CTA (`hover: #EA580C`, `soft: #FFF3EB`, `ink: #B94100`) |
| `--nola-accent` | `#165DFC` | Vibrant Cobalt Blue accent (`soft: #EEF4FF`, `ink: #0B1A33`) |
| `--nola-success` | `#166534` | Connected sync, correct answers (`soft: #ecfdf3`) |
| `--nola-warning` | `#a16207` | Reconnecting, offline, limits (`soft: #fef9e7`) |
| `--nola-danger` | `#b91c1c` | Errors, destructive actions (`soft: #fef2f2`) |

**Semantic Linguistic Accents:**
- **German Articles:** `der` = Blue (`#eef3fc`/`#1e3a8a`), `die` = Crimson (`#fef2f2`/`#991b1b`), `das` = Terracotta/Orange (`#fdf0e8`/`#7c2d12`).
- **Sentence Analysis (`SPOK`/`SVO`/`V2`):** Subject = Blue, Verb = Orange, Object = Emerald, Adverbial = Red.
- **Whiteboard Cards (`WhiteboardCanvas.tsx` & `export-board.ts`):** Crisp `#FFFFFF` cards with `border-l-4` semantic accents.

### 4.2 Typography (`src/app/layout.tsx` & `src/app/globals.css`)
- **Fonts loaded via `next/font/google` in `src/app/layout.tsx`:**
  - **Sans (`--font-plus-jakarta` / `--nola-font-sans`):** `Plus Jakarta Sans` (`400, 500, 600, 700, 800`) — default UI & headings (`letter-spacing: -0.025em`).
  - **Editorial Display Serif (`--font-instrument-serif` / `--nola-font-serif` / `.font-editorial`):** `Instrument Serif` (`400` normal & italic) — hero & editorial display accents.
  - **Monospace (`--font-jetbrains-mono` / `--nola-font-mono`):** `JetBrains Mono` (`400, 600, 700`) — class codes (`NOLA26`), eyebrows, numeric counters (paired with `.tabular-nums`).
- **Scaling & Responsiveness:**
  - Root font scale (`A` 100% / `A+` 112.5% / `A++` 125% via `I18nProvider`) — always use `rem`-based Tailwind classes.
  - Desktop navbar links stay visible down to `1024px` (`lg:`) cleanly across font scales (`85f351c`); `html` and `body` enforce `overflow-x: clip`.
  - Mobile (`390×844`): auto-fit whiteboard (`WhiteboardCanvas.tsx`), wrapped speaking language tabs (`e90d661`), `.touch-target` (`min-height: 2.75rem` / `44px`), zero horizontal overflow (`61f1f8d`).

### 4.3 Motion, Branding & Layout Guardrails
- **Components:** `NolaLogo` (`public/nola-logo.png`), `NolaBackdrop` (ambient layered backdrop in `RootLayout`), `MotionPrimitives` (spring entrance & 3D mouse-depth cards), spring curves `--nola-spring` (`cubic-bezier(0.34, 1.56, 0.64, 1)`) and `--nola-spring-soft`.
- **CRITICAL Fullscreen / Modal Containing-Block Rule (`d130c8e`):** Never leave an ancestor CSS `transform` on wrappers that contain `position: fixed` fullscreen whiteboard or exit modals — a transformed ancestor traps `fixed` overlays inside its box! Use `.no-nola-motion` or clear transforms on modal ancestors.
- **CRITICAL No Nested `<form>` Rule:** `SpeakingPracticeWidget` uses `<div>` + `onKeyDown` (`Enter`) + `<button type="button">` (never `<form>`) because it embeds inside quiz/challenge solvers.
- **ARIA Tabs:** Always pair `role="tablist"` + `role="tab"` (`id`, `aria-selected`, `aria-controls`) with `role="tabpanel"` (`id`, `aria-labelledby`).

---

## 5. Non-Negotiable Product, Security & Privacy Invariants

1. **Privacy-First Classroom Participation:** `students` table has NO email column; optional accounts live separately in `student_accounts`. Unauthenticated callers cannot claim/attach a PIN onto an existing PIN-less student (`409` guard).
2. **Zero Audio Storage:** `speaking_attempts` stores strictly text/metric fields — never upload or store audio blobs/URLs.
3. **Honest Speaking Evaluation (No Accent Scoring):** `compareSpokenSentence()` uses Needleman-Wunsch DP alignment (`correct` | `wrong` | `missed`). German umlaut errors (`schön` vs `schon`) MUST be marked `wrong`; `ß <-> ss` (`Straße` <-> `Strasse`) and 0–10 digit/word pairs ARE tolerated. Always keep text fallback working.
4. **Zero-API-Key Deterministic Fast-Path:** `/api/ai/voice-command`, `/api/ai/translate`, `/api/ai/generate-quiz` MUST function without external API keys, enforce `checkAiRateLimit`, `4s` LLM timeouts, and never mutate existing board cards on failure.
5. **UTF-8 NFC Normalization Everywhere:** Call `.normalize('NFC')` on inputs, dictionary entries, answers, and translations so German `ä, ö, ü, Ä, Ö, Ü, ß` and `der/die/das` stay intact.
6. **Server-Side Confidentiality (Drafts & Live Quizzes):**
   - `isDraft: true` board elements MUST NEVER be sent to students via REST, Socket.IO (`session:<id>:student`), or Firebase RTDB (`buildSafeBoardBroadcastPayload`).
   - Edit-lock students (`PATCH /api/sessions/[id]`) can only modify non-draft `boardElements`; the server preserves teacher drafts.
   - Open live quizzes (`isOpen === true`) MUST strip `correctAnswer` AND `explanation` (`stripQuizAnswers`, `sanitizeActiveQuizForSocket`). Draft quizzes (`is_active = 0`) are hidden from students (`403` on direct GET).
7. **Admin & Sandbox Safety (`097b69f`):**
   - SQLite trigger `enforce_max_two_superadmins` caps `superadmin` accounts at 2.
   - `POST /api/admin/agent` ONLY permits `mode: 'plan'`; `execute`/`run` are intentionally disabled (`503`) to prevent arbitrary code execution. **Do NOT re-enable `vm`/sandbox script execution without explicit user approval and isolation.**
   - Password resets (`/api/auth/reset-password`) require hashed OTP verification stored in `password_reset_codes` with expiry + attempt limits and TLS SMTP.
8. **Classroom Safety Defaults:** `classes.leaderboard_enabled` defaults to `0` (OFF); `/app/mading` is read-only for students; max 1 student holds P2 edit lock; P2 challenge shares require target-teacher approval; spin wheel/groups operate strictly on `present` students.
9. **Honest Offline Scope (`public/sw.js`):** Caches static assets, `/api/dictionary`, and offline-capable shells network-first; bypasses live auth, sessions, attendance, mading, challenges, dashboard, and AI routes.

---

## 6. Repository Map

```text
database.rules.json                     # Locked Firebase RTDB rules ({ ".read": false, ".write": false })
server.ts                               # Custom HTTP + Next.js + Socket.IO server (globalThis.__nolaIo)
public/
  manifest.json, sw.js, nola-logo.png
  data/langle.json                      # Expanded trilingual lexicon + related words & translations
docs/
  AUDIT.md, ASSUMPTIONS.md, IDEAS.md
  board-agent.md                        # ADK Whiteboard Agent harness contract
src/
  types/index.ts                        # Single source of truth for all TS domain & realtime contracts
  hooks/useLiveSession.ts               # Authenticated SSE (/api/sessions/[id]/stream) + REST + Socket.IO fallback
  data/
    dictionary.json                     # 186 bundled CC0 trilingual entries
    speaking-sentences.json             # 48 curated sentences (16/lang: ID/EN/DE, CC0 1.0)
  lib/
    auth.ts                             # Single-account HS256 JWT (nola_auth_token), scrypt & pbkdf2_sha256
    security.ts                         # sanitizeText/BoardElements, crypto codes/IDs, SlidingWindowRateLimiter
    firebase-client.ts                  # Zero-dep EventSource subscriber to /api/sessions/[id]/stream
    export-board.ts                     # 2x high-DPI Canvas PNG & non-blocking print-to-PDF
    realtime/firebase-rtdb.ts           # Server-only private RTDB publisher (/nola_private_sessions/...)
    admin/
      provisioning.ts                   # Superadmin/Admin CRUD provisioning & ManagementError
      sandbox-agent.ts                  # Plan-only management script planner (execution disabled)
    db/
      schema.ts                         # 17 SQLite tables + triggers + idempotent migrations
      index.ts                          # Singleton getDb(), createDb(), closeDb(), seedDemoData(), DEMO_IDS
    ai/
      voice-parser.ts, language-elements.ts, translator.ts, quiz-generator.ts
      board/harness.ts, board/svg.ts    # @google/adk whiteboard agent & safe SVG validator
    logic/
      attendance.ts, scoring.ts, speaking.ts
    i18n/
      types.ts, index.ts, id.ts, en.ts, de.ts
  components/
    AppShell.tsx, I18nProvider.tsx, Navbar.tsx, NolaBackdrop.tsx, NolaLogo.tsx, MotionPrimitives.tsx
    whiteboard/                         # WhiteboardCanvas.tsx, ElementEditorModal.tsx
    class/                              # VoiceCommandBar, AttendanceWheelPanel, LiveQuizPanel,
                                        # StudentQuizModal, SaveMaterialModal, ClassQrModal, ChallengeSharePanel
    speaking/                           # SpeakingPracticeWidget.tsx
    manajemen/                          # ManajemenShell, EntityManagerPage, JsSandboxPanel
  app/
    layout.tsx, globals.css, page.tsx   # Public NoLa v2 landing page at /
    app/                                # Core app under /app/*
      page.tsx, login/, join/, mading/, speaking/, dictionary/, materials/[token]/, privacy/, credits/
      teacher/, teacher/class/[id]/, teacher/challenges/, teacher/dashboard/
      class/[code]/, student/challenges/, student/challenges/[id]/, student/profile/
      manajemen/, manajemen/login/, manajemen/admin/, manajemen/guru/,
      manajemen/siswa/, manajemen/kelas/, manajemen/scripting/
    api/...                             # 41 Route Handlers + api/_lib/helpers.ts & auth-service.ts
tests/                                  # 10 unit & API integration test suites
```

---

## 7. Database Schema (`src/lib/db/schema.ts`, 17 Tables)

SQLite with `PRAGMA foreign_keys = ON` and idempotent startup migrations (`initializeSchema`).

| Table | Key Columns & Constraints | Notes |
| :--- | :--- | :--- |
| `admin_users` | `id`, `name`, `email` (`UNIQUE NOCASE`), `password_hash`, `role` (`superadmin`\|`admin`), `created_by` | Trigger `enforce_max_two_superadmins` caps max 2 superadmins |
| `teachers` | `id`, `name`, `email` (`UNIQUE NOCASE`), `mapel` (`EN`\|`ID`\|`DE`), `password_hash`, `preferred_language` | `scrypt` / `pbkdf2_sha256` hash |
| `student_accounts` | `id`, `nama`, `kelas`, `email` (`UNIQUE NOCASE`), `nis` (`UNIQUE NOCASE`), `password_hash` | Unified student login accounts |
| `classes` | `id`, `teacher_id`, `class_code` (`UNIQUE NOCASE`), `leaderboard_enabled` (default `0`), `point_weights_json` | Default weights `{"easy":100,"medium":200,"hard":300}` |
| `students` | `id`, `class_id`, `account_id`, `nickname`, `pin_hash` (`NULL` ok), `UNIQUE(class_id, nickname NOCASE)` | Classroom participation; NO email column |
| `sessions` | `id`, `class_id`, `board_state_json`, `active_quiz_json`, `edit_lock_student_id`, `edit_requests_json`, `is_active` | Only 1 active session per class |
| `attendance` | `id`, `session_id`, `student_id`, `status` (`present`\|`absent`), `UNIQUE(session_id, student_id)` | Upserted to `present` on join |
| `materials` | `id`, `class_id`, `session_id`, `teacher_id`, `board_elements_json`, `share_token` (`UNIQUE`), `is_published` | Publicly readable by crypto `share_token` |
| `quizzes` | `id`, `class_id`, `session_id`, `teacher_id`, `questions_json`, `is_active` (`0=draft`, `1=live`, `2=closed`) | Mapped via `quizStatusFromDb/ToDb` |
| `quiz_responses` | `id`, `quiz_id`, `student_id`, `question_id`, `answer`, `is_correct`, `score`, `UNIQUE(quiz_id, student_id, question_id)` | 1 submission per student per question (`409` dup) |
| `challenges` | `id`, `class_id`, `teacher_id`, `difficulty`, `questions_json`, `due_at`, `max_attempts`, `share_code`, `is_active` | Supports `mcq`, `fill_blank`, `speaking` |
| `challenge_shares` | `id`, `challenge_id`, `source_teacher_id`, `target_class_id`, `status` (`pending`\|`accepted`\|`declined`) | P2 teacher-approved cross-class sharing |
| `submissions` | `id`, `challenge_id`, `class_id`, `student_id`, `attempt_number`, `answers_json`, `score`, `points_awarded` | Cumulative points = `SUM(MAX(points_awarded) per challenge)` |
| `speaking_attempts` | `id`, `class_id`, `session_id`, `student_id`, `target_sentence`, `spoken_text`, `language`, `accuracy`, `wrong_words_json` | **NO audio column** |
| `mading_entries` | `id`, `class_id`, `material_id`, `teacher_id`, `content_json`, `language`, `pinned` | Syncs `materials.is_published` |
| `custom_dictionary_entries` | `id`, `teacher_id`, `class_id`, `word`, `language`, `article`, `translations_json`, `definition_json`, `example_sentence` | Merged with bundled lexicon & `/api/ai/translate` |
| `password_reset_codes` | `email` (`PRIMARY KEY NOCASE`), `code_hash`, `expires_at`, `attempts`, `requested_at` | OTP reset rate/attempt tracking |

---

## 8. Unified Single-Account Auth & RBAC (`src/lib/auth.ts`, `src/app/api/_lib/auth-service.ts`)

- **Single Session Cookie (`nola_auth_token`):** Holds an RFC 7519 **HS256 JWT** (`sub`, `role`, `isGuru`, `user`, `iss: 'nola-auth'`, `aud: 'nola-web'`, `jti`, `iat`, `nbf`, `exp`). Only ONE account can be signed in per browser (legacy `nola_teacher_session` and `nola_student_session` cookies are cleared on login/logout).
- **Roles:** `superadmin`, `admin`, `teacher`, `student`.
- **Passwords:** `MIN_PASSWORD_LENGTH = 8`; supports `scrypt` (`hashPassword`) and fast `pbkdf2_sha256` (`hashPasswordBatch`), verified in constant time (`crypto.timingSafeEqual`).
- **TTL:** Default `24h` (`DEFAULT_JWT_TTL_SECONDS = 86400`), configurable via `NOLA_JWT_TTL_SECONDS` (`300`..`604800`).
- **Session Helpers:** `getTeacherSession(req)`, `getStudentSession(req)`, `getAdminSession(req)`, `getBothSessions(req)`. Client components call `notifyAuthChanged()` after auth state changes so `Navbar` refreshes `/api/auth/me`.

---

## 9. Real-Time Hybrid Sync Contract (Private Firebase RTDB Proxy + Socket.IO)

- **Locked Firebase Rules (`database.rules.json`):** `{ "rules": { ".read": false, ".write": false } }`. Clients NEVER connect directly to Firebase RTDB or receive Firebase credentials!
- **Server-Only RTDB Path (`src/lib/realtime/firebase-rtdb.ts`):**
  - Requires BOTH `FIREBASE_DATABASE_URL` (HTTPS) and `FIREBASE_DATABASE_SECRET` on the server.
  - Publishes `{ sessionId, updatedAt, payloadJson: JSON.stringify(payload) }` to `/nola_private_sessions/${sessionId}/${channel}.json?auth=${secret}` (`board`, `attendance`, `activeQuiz`, `wheelResult`, `editAccess`).
  - `payloadJson` avoids Firebase RTDB dropping empty arrays `[]` or rejecting punctuation (`.`, `$`, `#`, `[`, `]`) in quiz option keys.
  - `buildSafeBoardBroadcastPayload()` ALWAYS strips `isDraft: true` elements before publishing.
- **Authenticated Server SSE Proxy (`GET /api/sessions/[id]/stream`):**
  - Verifies the user's JWT + teacher ownership or class enrollment (`401`/`403`), proxies the upstream Firebase RTDB `text/event-stream` (`300s` max timeout), or returns `204` when Firebase is unconfigured.
- **Client Hook (`src/lib/firebase-client.ts` & `src/hooks/useLiveSession.ts`):**
  - Opens `EventSource('/api/sessions/${sessionId}/stream')`. On `204`/error/close, automatically falls back to **Socket.IO** (`/socket.io`, cookie-authenticated rooms `session:<id>:teacher` & `session:<id>:student`).
  - Merges incoming published board elements with teacher's local `isDraft: true` elements and persists offline teacher board snapshots in `localStorage` (`nola_offline_board:<sessionId>`).

---

## 10. ADK Whiteboard Agent Harness (`src/lib/ai/board/`, `docs/board-agent.md`)

- **Endpoint:** `POST /api/ai/board-agent` (requires teacher session cookie, `NOLA_AUTH_SECRET`, and `GEMINI_API_KEY`; optional `NOLA_BOARD_MODEL`, default `gemini-3.1-flash-lite`).
- **Response (`200`):** Returns `{ previewOnly: true, source, elements, components }`:
  - `elements`: draft NoLa board cards; `components`: positioned SVG objects (`x, y, width, height, title, alt, svg`, max `40` shapes/SVG, validated by `src/lib/ai/board/svg.ts`).
  - **Limits:** max `149` initial cards, `1000`-char prompt, max `12` non-draft titles/snippets per model call, `3` model calls, `4s` total inference timeout. Falls back to `source: 'local'` (`reason: no_key | no_proposal | agent_unavailable`, no SVG).
- **Security Rules:** Render returned SVGs ONLY via `Blob` (`image/svg+xml`) `<img>` URLs (and revoke ObjectURLs) — **NEVER inject raw SVG markup into the DOM**, and **do NOT send `components` to `PATCH /api/sessions/[id]`** (not a persisted `BoardElementType` yet).

---

## 11. API Route Inventory (`src/app/api/`, 41 Routes)

| Group | Endpoints & Methods | Auth & Key Behavior |
| :--- | :--- | :--- |
| **Unified Auth** | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/reset-password`, `GET /api/auth/me`, `POST /api/auth/logout` | Single HS256 JWT cookie (`nola_auth_token`), SMTP OTP password reset |
| **Role Auth** | `POST /api/auth/teacher/register`, `POST /api/auth/teacher/login`, `POST /api/auth/teacher/demo`, `POST /api/auth/student/join` | Demo login (`guru@nola.edu`), classroom code + nickname join (`409` PIN-claim guard) |
| **Admin RBAC** | `GET/POST/PATCH/DELETE /api/admin/manage`, `POST /api/admin/agent` | Admin/Superadmin CRUD provisioning; `/api/admin/agent` allows `mode: 'plan'` only (`503` on execute) |
| **Classes & Sessions** | `GET/POST /api/classes`, `GET/PATCH /api/classes/[id]`, `GET/POST /api/sessions`, `GET/PATCH /api/sessions/[id]` | Draft & live-quiz stripped for students; edit-lock students may only update non-draft `boardElements` |
| **Realtime Session Ops** | `GET /api/sessions/[id]/stream`, `GET/PATCH /api/sessions/[id]/attendance`, `POST /api/sessions/[id]/edit-access`, `POST /api/sessions/[id]/wheel` | Authenticated Firebase SSE proxy (`204` fallback), attendance toggle, P2 edit lock, present-only spin wheel |
| **AI & Whiteboard** | `POST /api/ai/voice-command`, `POST /api/ai/translate`, `POST /api/ai/generate-quiz`, `POST /api/ai/board-agent` | Rate-limited; fast-path + optional LLM; ADK preview-only agent |
| **Live Quizzes** | `GET/POST /api/quizzes`, `GET/PATCH/DELETE /api/quizzes/[id]`, `POST /api/quizzes/[id]/respond` | Drafts hidden (`403`), live answers/explanations stripped, `409` duplicate response, `gradeChallengeSubmission` grading |
| **Materials & Mading** | `GET/POST /api/materials`, `GET/PATCH/DELETE /api/materials/[id]`, `GET /api/materials/share/[token]`, `GET/POST /api/mading`, `PATCH/DELETE /api/mading/[id]` | Public read-only share token (zero PII), teacher Mading CRUD |
| **Challenges & P2 Share** | `GET/POST /api/challenges`, `GET/PATCH/DELETE /api/challenges/[id]`, `POST /api/challenges/[id]/submit`, `GET /api/challenges/[id]/results`, `GET/POST /api/challenges/shares`, `PATCH /api/challenges/shares/[id]` | `?role=student`, atomic `db.transaction` submission + retry decay, teacher-approved P2 cloning |
| **Analytics & Lexicon** | `GET /api/dashboard`, `GET /api/student/profile`, `GET/POST /api/dictionary`, `GET /api/speaking/sentences`, `GET/POST /api/speaking/attempts` | Missed-word analytics, opt-in leaderboard, custom+bundled dictionary, text-only speaking logs |

---

## 12. Whiteboard Element System & Lockstep Checklist

All 9 `BoardElementType` values (`src/types/index.ts`):
- **General:** `text`, `concept_map`, `list`, `table`, `translation`, `groups`
- **PRD 5.1a Language Elements (default `isDraft: true` until published):** `vocab_card`, `sentence_analysis`, `language_compare`

**Whenever you add or modify a `BoardElementType` or its `content` shape, update ALL 9 files in lockstep:**
1. `src/types/index.ts` (`BoardElementType` + payload interfaces)
2. `src/lib/security.ts` (`VALID_BOARD_TYPES` + `sanitizeBoardElements` — unknown types silently downgrade to `'text'`)
3. `src/lib/ai/language-elements.ts` & `src/lib/ai/voice-parser.ts` (intent detection, builder, blank template)
4. `src/lib/ai/quiz-generator.ts` (extract terms, articles, candidate sentences, quiz questions)
5. `src/app/api/speaking/sentences/route.ts` (`extractSentencesFromBoard`)
6. `src/components/whiteboard/WhiteboardCanvas.tsx` (`TYPE_META`, `TypeIcon`, `renderElementBody`, floating toolbar)
7. `src/components/whiteboard/ElementEditorModal.tsx` (manual editing form — preserve auxiliary fields on save!)
8. `src/app/app/teacher/class/[id]/page.tsx` (`extractReadableTextFromElement`, manual insert button, `findFreeBoardPosition`)
9. `src/lib/export-board.ts` (`TYPE_LABELS`, `TYPE_DEFAULTS`, `measureElementHeight`, `drawElementCard`, PDF renderer)

**Voice Parser Intent Precedence (`src/lib/ai/voice-parser.ts`):**
`create_quiz` → `sentence_analysis` → `language_compare` → `vocab_card` → `concept_map` → `table` → `vocabulary_list` → `text`.

---

## 13. Domain Logic, Scoring & i18n Invariants

- **Grading (`src/lib/logic/scoring.ts`):** `mcq` exact NFC match; `fill_blank` exact + `ß <-> ss` + omitted leading article tolerance (strictly rejects wrong German articles & umlaut errors); `speaking` always recomputed server-side via `compareSpokenSentence()` when `spokenText` is non-empty (passes `>= 0.75`).
- **Points & Levels:** `points = Math.round(basePoints * accuracy * multiplier)` with retry decay `1.0 / 0.75 / 0.5 / 0.25`. Thresholds: `L1=0, L2=200, L3=500, L4=900, L5=1400, L6=2000`, then `+700`/level (`computeLevelFromPoints` delegates to `calculateStudentLevel`).
- **Attendance & Wheel (`src/lib/logic/attendance.ts`):** Strictly `status === 'present'` only; Fisher-Yates shuffle + round-robin balanced groups (size diff `<= 1`).
- **i18n (`src/lib/i18n/`):** Default `id`; supported `id`, `en`, `de` via `LANGUAGE_REGISTRY`. Adding a key requires updating `types.ts`, `id.ts`, `en.ts`, and `de.ts` together.

---

## 14. Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` / `HOSTNAME` | `3000` / `0.0.0.0` | HTTP + Socket.IO server bind |
| `NODE_ENV` | `development` | Dev vs prod mode (`production` requires `NOLA_AUTH_SECRET`) |
| `NOLA_DB_PATH` | `data/nola.db` (`/tmp/nola.db` on `VERCEL`) | SQLite file path or `:memory:` |
| `NOLA_SKIP_SEED` | unset | Set `'1'` to skip demo seeding |
| `NOLA_AUTH_SECRET` | dev fallback (throws in prod!) | HS256 JWT signing secret (min 16 chars) |
| `NOLA_JWT_TTL_SECONDS` | `86400` (24h) | JWT TTL (`300`..`604800`) |
| `NOLA_COOKIE_SECURE` | auto (`https` / `x-forwarded-proto`) | Optional explicit `'true'` / `'false'` override |
| `OPENAI_API_KEY` / `OPENAI_MODEL` | unset / `gpt-4o-mini` | Optional OpenAI LLM enhancement |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | unset / `gemini-2.0-flash` | Optional Gemini LLM enhancement |
| `NOLA_BOARD_MODEL` | `gemini-3.1-flash-lite` | Model for ADK Whiteboard Agent (`POST /api/ai/board-agent`) |
| `NOLA_AI_RATE_LIMIT_MAX` / `_WINDOW_MS` | `30` / `60000` | Sliding-window AI rate limit |
| `FIREBASE_DATABASE_URL` | unset | Server-only HTTPS Firebase RTDB URL |
| `FIREBASE_DATABASE_SECRET` | unset | Server-only RTDB auth secret (`?auth=...`) |
| `NOLA_DISABLE_FIREBASE` | unset | Set `'1'` to disable server-side Firebase RTDB publishing |
| `NEXT_PUBLIC_NOLA_REALTIME_TRANSPORT` | unset | Set `'socketio'` to force Socket.IO on the client |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | unset / `587` | TLS SMTP credentials for password reset OTP (`nodemailer`) |

> **Known Quirk:** `.env.example` still lists `NOLA_AI_MODEL` for legacy clarity, while `src/lib/ai/*` reads `OPENAI_MODEL`, `GEMINI_MODEL`, and `NOLA_BOARD_MODEL`.

---

## 15. Testing & Pre-Commit Verification Checklist

Always run before committing or pushing:
1. **Typecheck:** `npm run typecheck` (`0` errors)
2. **All 10 Test Suites:** `bun test tests/` (`ai-engines`, `attendance`, `auth-unified`, `language-elements`, `p0-api-integration`, `p1-p2-integration`, `scoring`, `security`, `speaking`, `superadmin-sandbox`)
3. **Production Build:** `rm -rf .next && bun run build` (`0` errors)
4. **Live Smoke Check (for UI/auth/realtime edits):** Start with `NOLA_AUTH_SECRET="local-test-secret-16chars" NODE_ENV=production bun server.ts` and verify desktop (`1024px`–`1400px`, `A` 100% & `A++` 125%), mobile (`390×844` zero overflow), fullscreen board modal, and zero console/page errors.

---

## 16. Improvement Roadmap for Future AI Agents

High-impact, invariant-safe upgrades ready to build next:
1. **Cloud Database Adapter for Vercel:** Abstract `src/lib/db` behind an async/repository adapter supporting **Turso / LibSQL** or **PostgreSQL (Supabase/Neon)** when `DATABASE_URL` is configured, keeping local SQLite zero-config by default.
2. **Safe SVG Canvas Persistence (ADK Board Agent):** Promote validated ADK `components` (`src/lib/ai/board/svg.ts`) into a 10th `BoardElementType` rendered strictly via Blob `<img>` URLs across the 9-file lockstep checklist.
3. **Automated Playwright E2E CI Suite:** Add `e2e/` covering unified auth + password reset flow, `/app/manajemen` RBAC, teacher whiteboard + student live sync, challenge solving (`MCQ` + `fill_blank` + `speaking` text fallback), and mobile `390×844` overflow checks.
4. **Additional Language Packs (`ja` / `fr`):** Register a 4th locale in `LANGUAGE_REGISTRY` + bundled CC0 lexicon without changing core UI components.
5. **Repo Cleanup:** Remove accidental stray root artifacts if unused (check untracked `nola@1.0.0`, `tsx`, `1.png`–`3.png`, `docs/firebase-migration.md`) before final hackathon submission.
