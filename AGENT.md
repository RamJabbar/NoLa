# AGENT.md — NoLa AI Engineering & Design Handbook

> **NoLa** (*kNOwledge LAnguage* — *Papan Tulis Pintar untuk Pembelajaran Bahasa*) is a privacy-first interactive language classroom web application for **Indonesian (`id`)**, **English (`en`)**, and **German (`de`)**.

Read this handbook first before planning, designing, refactoring, or extending NoLa. It reflects the current codebase (`HEAD` at `7be432a`, live on **https://nola-study.vercel.app**) and serves as the authoritative reference for **product scope**, **Graphify codebase navigation**, **NoLa v2 design & typography**, **Firebase RTDB default persistence + SQLite fallback**, **Full Offline PWA (`nola-offline-v20`, 7-day sliding auth, IndexedDB sync queue, WebRTC QR hub & voice relay, optional on-device AI)**, **Live Pronunciation (default Prana E2EE `nola-e2ee-v1` + hardened Rust/WASM DSP `12 KB` + anatomical sagittal viewer + classroom diagnostics & ADK remediation)**, **role-based navigation, multi-class students & teacher read-only student profiles**, **class/session safe cascading deletion**, **full-screen whiteboard studio**, **ADK board agent + Computer-Use cursor**, **security invariants**, and **pre-commit verification**.

---

## 1. Project Overview & Core Workflows

NoLa separates its public showcase landing page at **`/`** (`src/app/page.tsx`) from the interactive core application under **`/app/*`** (`src/app/app/*`):

1. **Mode Kelas (Live Classroom Studio):**
   - **Full-Screen Teacher Studio (`/app/teacher/class/[id]`):** True `100dvh` edge-to-edge dot-grid whiteboard with **10 structured element types** (`vocab_card`, `sentence_analysis` SPOK/SVO/V2, `language_compare`, `concept_map` with curved bezier branches, `table`, `list`, `text`, `translation`, `groups`, and **`sketch`** for freehand pen, vector shapes, & ADK SVG diagrams). Floating top-left mini pill + three-dot `⋯` menu (Code, QR, Language, New Session, Export PNG/PDF, Save Material, **Delete Board/Session**), floating top-right Undo/Redo/Save pill, **Left Vertical Dock** (`.nola-tip-right` tooltips) with slide-over panels for **Presensi**, **Kuis**, **Akses Edit**, **Tantangan**, and **Lafal** (live pronunciation diagnostics + ADK remediation), plus Pen (5 colors + S/M/L size), Shapes (`rect`, `circle`, `line`, `arrow`), `+ Kartu`, and Delete/Clear tools. Bottom-center collapsible **`✨ AI Asisten`** pill expands into the **ADK Whiteboard Agent** (`Auto` direct-draw vs `Izin` preview approval) with a **Computer-Use style AI cursor** that draws SVG shapes progressively and auto-fits the camera.
   - **Teacher Student Directory & Full Read-Only Profiles (`/app/teacher/students` & `/app/teacher/students/[id]`):** Teachers browse/search/filter **all** students across all classes they own (never capped at 1) and open a full read-only profile mirroring `/app/student/profile` (identity, `student_accounts` metadata without `password_hash`, class rank, level/XP, `otherEnrollments` switcher inside same teacher's classes, badges, top missed words, challenge submissions, and speaking history). Strict `401`/`403` cross-teacher isolation.
   - **Teacher Class & Session Deletion:** `DELETE /api/classes/[id]` (type-`classCode` confirmation modal, optional `confirmCode` query check, cascades class children while preserving global `student_accounts`) and `DELETE /api/sessions/[id]` (owner-only, blocks edit-lock students, cascades attendance, unlinks materials/quizzes/speaking, returns `nextActiveSessionId`). Both delete live `/nola_private_sessions/<id>` nodes in Firebase RTDB.
   - **Student Multi-Class Hub (`/app/student/classes`) & Live View (`/app/class/[code]`):** Students can join multiple classes and switch active classes via `GET/POST /api/student/classes` (`findLatestStudentEnrollment*` honors `preferredClassId` from the JWT cookie). Live class URLs use **opaque `classId`** (e.g., `/app/class/class-demo-1`, never predictable join codes like `NOLA26`). Smooth thumb-pan over cards/diagrams/sketches (`touch-none`, `!editable -> pointer-events-none`), `< 1s` live board updates (excluding unpublished teacher drafts), live quiz modals (answers stripped while open), spin wheel announcements, mobile auto-fit canvas, fullscreen view, and P2 edit-access requests.
2. **Mode Mandiri & Guest Access Boundary:**
   - **Guest Access Rule:** Unauthenticated guests can ONLY access **Beranda (`/app`)**, **Kamus Offline (`/app/dictionary`)**, and **Mading Digital (`/app/mading`)** (+ `/app/login`). `/app/speaking` is auth-gated (guests see a sign-in gate), and Guest Navbar / `/app` omit Latihan Bicara & Manajemen.
   - **Mading Digital (`/app/mading`):** Read-only class bulletin published by teachers from saved whiteboard snapshots.
   - **Live Pronunciation / Latihan Bicara (`/app/speaking`, auth-required):** Continuous adaptive pronunciation studio (**ID / EN / DE**) using **Prana E2EE (`Daffaadityp/prana` HF Space, `nola-e2ee-v1`) as the seamless default** (`warmupPrana()` on mount, explicit abort reasons + 1× auto-retry, friendly Indonesian error copy — zero confusing model picker!), **Rust/WASM DSP (`crates/nola-dsp/`, `public/wasm/nola_dsp.wasm`, `12,037` bytes)** for YIN F0 + LPC F1–F3 (`pre-emphasis 0.50`, `2048`-sample live ring buffer), redesigned anatomical sagittal mouth/tongue SVG (`ArticulationViewer.tsx`), verified minimal pairs, optional local MediaPipe lip tracking (`@mediapipe/tasks-vision@0.10.18`), classroom diagnostics (`Lafal` tab), and ADK remediation (`mode: 'remediation'`). Offline browser model download (`~188–303 MB`) is tucked inside *Detail Teknis & Privasi* and recommended strictly for **Laptop/PC** (not phones). Mobile mic capture uses synchronous `AudioContext` `resume()`, `autoGainControl: true`, `zeroGain(0) -> destination` sink, `ScriptProcessorNode` fallback, VAD `-54 dB / 7.5 dB`, and live `dB` meter. Reference TTS uses static Supertonic 3 INT8 clips (`public/audio/speaking/`) + `Daffaadityp/AxonAI-MX4` (separate from Prana).
   - **Kamus Offline (`/app/dictionary`):** Bundled CC0 trilingual dictionary (`src/data/dictionary.json` + expanded `public/data/langle.json` with related word suggestions & machine translations) merged with custom teacher class vocabulary.
   - **Tantangan & Progres (`/app/student/challenges`, `/app/student/profile`, `/app/teacher/challenges`, `/app/teacher/dashboard`):** Practice challenges (`mcq`, `fill_blank`, `speaking`), transparent retry point decay (`100% -> 75% -> 50% -> 25%`), progressive levels, personal `topMissedWords` pronunciation focus, frequent missed-word teacher analytics, and opt-in class leaderboard (**OFF by default**). Unified `student_accounts` without a class enrollment return `200 OK` (`hasEnrolledClass: false`) on `/api/student/profile`.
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
- **AI / Agents:** Deterministic local fast-path (`< 50ms`) + Gemini (`gemini-3.5-flash-lite` default via `NOLA_AI_MODEL` / `NOLA_BOARD_MODEL`) + **`@google/adk` (`^2.6.0`)** whiteboard agent harness (`src/lib/ai/board/harness.ts`, `skill.ts`, `svg.ts`).
- **Real-Time Sync:** Private server-only **Firebase RTDB** (`/nola_private_sessions/<id>/<channel>.json`) proxied via authenticated SSE (`GET /api/sessions/[id]/stream`), with automatic fallback to **Socket.IO** (`4.8.1` on `/socket.io` via `server.ts`).
- **Database (Firebase RTDB Default + SQLite Fallback):**
  - **Default (`NOLA_DATA_STORE=firebase`):** Full 17-table persistence at private RTDB path `/nola_private_data/v1` (`src/lib/db/firebase-store.ts`, `firebase-utils.ts`) using `FIREBASE_DATABASE_URL` + `FIREBASE_DATABASE_SECRET` (or OAuth `FIREBASE_DATABASE_ACCESS_TOKEN`), with locked rules (`".read": false, ".write": false`) and optimistic ETag transactions (`transactFirebase`).
  - **Fallback (`NOLA_DATA_STORE=sqlite`):** SQLite via `better-sqlite3` (`13.2.0`), WAL mode (file DBs), `PRAGMA foreign_keys = ON`, `busy_timeout = 5000`.
- **Email / OTP:** `nodemailer` (`^10.6.7`, TLS required) for password reset OTP codes (`/api/auth/reset-password`).
- **Validation:** `zod` (`3.24.2`) via `parseJsonBody()`.
- **Speech, Live Pronunciation & E2EE:**
  - **Prana E2EE (`services/prana-phoneme/`, `Daffaadityp/prana` HF Space):** Docker FastAPI + CPU `onnxruntime` running `onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX` (`onnx/model_uint8.onnx`, build-verified via `select_model.py` because x86_64 CPU `onnxruntime` rejects signed `ConvInteger` in `model_int8.onnx`). Protocol **`nola-e2ee-v1`** (`src/lib/pronunciation/prana-e2ee-client.ts`): ephemeral **ECDH P-256** per utterance (forward secrecy), **HKDF-SHA256** separate `req`/`res` keys, **AES-256-GCM** + strict AAD, 16 KB bucket padding, independent SHA-256 fingerprint verification, ±120s skew + replay cache (`409`), buffer zeroization, `--no-access-log`. Original GLiNER backup in `backups/hf-prana-original/`.
  - **Rust/WASM DSP (`crates/nola-dsp/`, `public/wasm/nola_dsp.wasm`, `12,037` bytes):** Zero-dep `#![no_std]` crate (`cargo test` `7/7`, `2000/2000` fuzz clean, `pre-emphasis 0.50` + lowest-prominent-peak formant picker fixing back-vowel `/uː/`). Build via `cargo build --release --target wasm32-unknown-unknown`.
  - **Legacy/Fallback Speech:** W3C Web Speech API + Needleman-Wunsch alignment + mandatory text fallback; static Supertonic 3 INT8 TTS clips + `Daffaadityp/AxonAI-MX4`.

### Commands & Critical Bun vs Node Rules
```bash
./node_modules/.bin/tsc --noEmit                    # TypeScript check (0 errors)
NOLA_DATA_STORE=sqlite bun test tests/p1-p2-integration.test.ts
SMTP_HOST="" SMTP_USER="" SMTP_PASSWORD="" bun test tests/firebase-store-integration.test.ts
bun run build                                       # Production Next.js build
NODE_ENV=production ./node_modules/.bin/tsx server.ts # Canonical production server (Node.js!)
```

> **CRITICAL RUNTIME PITFALLS:**
> 1. **Always run production `server.ts` with Node.js `tsx` (`NODE_ENV=production ./node_modules/.bin/tsx server.ts`), NOT `bun server.ts`:** Running `NODE_ENV=production bun server.ts` crashes on dynamic App Router requests with `Invariant: AsyncLocalStorage accessed in runtime where it is not available`! Because Firebase RTDB is the default store, Node.js `tsx` runs cleanly with zero `better-sqlite3` ABI conflicts.
> 2. **Never run `bun --watch server.ts`:** Next.js 15 dev webpack hangs/crashes under Bun AND deletes `.next/BUILD_ID`.
> 3. **`NOLA_AUTH_SECRET` required in production:** `src/lib/auth.ts` throws an error if `NODE_ENV=production` and `NOLA_AUTH_SECRET` is unset or `< 16` chars.
> 4. **Navbar Auth Cache (`src/components/Navbar.tsx`):** `cachedNavbarAuth` preserves hydrated auth across fullscreen workspace unmounts (`/app/class/*`, `/app/teacher/class/*`) so returning to `/app` renders the signed-in navbar in `0ms` without Guest flicker. Always clear `cachedNavbarAuth` on logout.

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
9. **Honest Offline Scope (`public/sw.js` = `nola-offline-v21`):** Caches static assets, `/_next/static/*`, `/api/dictionary`, offline-capable shells, plus `/wasm/*`, `/workers/*`, and `/worklets/*` (network-first + cache fallback); bypasses live auth, sessions, attendance, mading, challenges, dashboard, and AI routes. On `activate`, deletes ONLY old `nola-offline-*` caches so user-downloaded `transformers-cache` / `litertlm-models` survive deploys.
10. **Prana E2EE Honesty:** `nola-e2ee-v1` protects audio and responses across proxies, CDNs, edge logs, and intermediate hops; Prana's container RAM decrypts audio briefly to execute `wav2vec2` (zero disk/log persistence). Never store raw audio or send PII (`name`, `email`, `NIS`, `sessionId`) inside the encrypted envelope. Do **NOT** touch `Daffaadityp/AxonAI-MX4` when modifying Prana.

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
- **Password Reset OTP (`/app/login?tab=reset`, `POST /api/auth/reset-password`):** 6-box individual OTP input (auto-advance, backspace, arrows, paste), step indicator, resend countdown (`60s`), `Email Akun (Guru / Siswa)` label, password visibility toggle, autofill CSS override, and styled HTML OTP email template (`buildOtpEmailContent`).
- **Role-Locked Login:** `/app/login?role=teacher` and `/app/login?role=student` hide the `Siswa | Guru` switcher; switcher only shows when `/app/login` is opened without `?role=`.
- **Student Auth Hardening:**
  - `POST /api/auth/login` (with `.max(128)` password cap) and `POST /api/auth/register` ALWAYS return `redirectTo: '/app/student/classes'` (dashboard — never auto-enter `/app/class/<id>`).
  - `POST /api/auth/student/join` rejects any nickname tied to a password-protected `student_accounts` record (`401 ACCOUNT_PROTECTED`) and rate-limits 4-digit PIN guesses (`checkStudentPinRateLimit`, 12 attempts / 5 min per `IP + classCode + nickname`).
  - `enrollStudentAccountInClass` & `enrollStudentAccountInSnapshot` match existing enrollments ONLY by `account_id === account.id` (never hijack by nickname!) and disambiguate duplicate class nicknames (`makeUniqueClassNickname`).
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

## 10. ADK Whiteboard Agent Harness (`src/lib/ai/board/`)

- **Endpoint:** `POST /api/ai/board-agent` (requires teacher session cookie, `NOLA_AUTH_SECRET`, and `GEMINI_API_KEY`; model priority: `NOLA_BOARD_MODEL` → `NOLA_AI_MODEL` → **`gemini-3.5-flash-lite`**).
- **Files:**
  - `src/lib/ai/board/harness.ts` — ADK `LlmAgent` + `InMemoryRunner` (`18s` deadline, `maxDuration = 25`, `maxLlmCalls = 4`). Uses explicit **`Type.OBJECT` (`@google/genai`)** schemas for `inspect_board` & `propose` (fixing Gemini `400 missing field` on nested Zod schemas) while preserving strict Zod validation inside `execute()`. Logs fallback errors via `console.warn`.
  - `src/lib/ai/board/skill.ts` — Distilled *Interactive Whiteboard UI — Studio Edition* instructions with strict `640×360` anti-collision geometry (`width >= label.length * 9 + 32`, `>= 32px` gaps, connectors terminate at box edges).
  - `src/lib/ai/board/svg.ts` — Safe `640×360` SVG renderer with automatic paint-order layering (`shapes -> lines -> labels`), `14px` semibold labels with white halo (`paint-order: stroke`), and `rx="10"`.
- **Response (`200`):** Returns `{ ok, previewOnly: true, source, model, toolCalls, elements, components }` where each component carries `{ x, y, width, height, title, alt, svg, shapes }`.
- **Teacher UI Integration (`VoiceCommandBar.tsx` + `WhiteboardCanvas.tsx` + `teacher/class/[id]/page.tsx`):**
  - Collapsed by default into a compact **`✨ AI Asisten`** pill at bottom-center (`AI ADK` active by default).
  - Supports **2 permission modes**: **`Auto`** (draws directly onto the board with `isDraft: false`) and **`Izin`** (preview card first, apply on approval).
  - Animated **Computer-Use AI Cursor** (`520ms cubic-bezier`, OS dark pointer, click ripple rings, `AI · ...` HUD pill) glides to the left dock, draws `adk_svg` shapes progressively shape-by-shape, places cards at safe coordinates (`x >= 96, y >= 84`), and auto-fits the canvas camera (`focusTrigger`).
  - Persisted as `BoardElement` with `type: 'sketch'` (`content: { kind: 'adk_svg', alt, shapes }`) — rendered safely via React JSX `<svg>` (zero raw HTML injection, passes `sanitizeBoardElements`, syncs live to students).

---

## 11. API Route Inventory (`src/app/api/`, 42 Routes)

| Group | Endpoints & Methods | Auth & Key Behavior |
| :--- | :--- | :--- |
| **Unified Auth** | `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/reset-password`, `GET /api/auth/me`, `POST /api/auth/logout` | Single HS256 JWT cookie (`nola_auth_token`), SMTP OTP password reset; `/api/auth/me` honors active `classId` from cookie |
| **Role Auth** | `POST /api/auth/teacher/demo`, `POST /api/auth/student/join` | Demo login (`guru@nola.edu`), classroom code + nickname join (`409` PIN-claim guard); legacy `/teacher/login` & `/teacher/register` removed in favor of unified auth |
| **Student Multi-Class** | `GET /api/student/classes`, `POST /api/student/classes` | Lists all enrolled classes for a student account and switches active class cookie (`updated_at` persisted) |
| **Admin RBAC** | `GET/POST/PATCH/DELETE /api/admin/manage`, `POST /api/admin/agent` | Admin/Superadmin CRUD provisioning; `/api/admin/agent` allows `mode: 'plan'` only (`503` on execute) |
| **Classes & Sessions** | `GET/POST /api/classes`, `GET/PATCH /api/classes/[id]`, `GET/POST /api/sessions`, `GET/PATCH /api/sessions/[id]` | Draft & live-quiz stripped for students; edit-lock students may only update non-draft `boardElements` |
| **Realtime Session Ops** | `GET /api/sessions/[id]/stream`, `GET/PATCH /api/sessions/[id]/attendance`, `POST /api/sessions/[id]/edit-access`, `POST /api/sessions/[id]/wheel` | Authenticated Firebase SSE proxy (`204` fallback), attendance toggle, P2 edit lock, present-only spin wheel |
| **AI & Whiteboard** | `POST /api/ai/voice-command`, `POST /api/ai/translate`, `POST /api/ai/generate-quiz`, `POST /api/ai/board-agent` | Rate-limited; fast-path + optional LLM; ADK preview-only agent |
| **Live Quizzes** | `GET/POST /api/quizzes`, `GET/PATCH/DELETE /api/quizzes/[id]`, `POST /api/quizzes/[id]/respond` | Drafts hidden (`403`), live answers/explanations stripped, `409` duplicate response, `gradeChallengeSubmission` grading |
| **Materials & Mading** | `GET/POST /api/materials`, `GET/PATCH/DELETE /api/materials/[id]`, `GET /api/materials/share/[token]`, `GET/POST /api/mading`, `PATCH/DELETE /api/mading/[id]` | Public read-only share token (zero PII), teacher Mading CRUD |
| **Challenges & P2 Share** | `GET/POST /api/challenges`, `GET/PATCH/DELETE /api/challenges/[id]`, `POST /api/challenges/[id]/submit`, `GET /api/challenges/[id]/results`, `GET/POST /api/challenges/shares`, `PATCH /api/challenges/shares/[id]` | `?role=student`, atomic `db.transaction` submission + retry decay, teacher-approved P2 cloning |
| **Teacher Students & Delete** | `GET /api/teacher/students`, `GET /api/teacher/students/[id]`, `DELETE /api/classes/[id]`, `DELETE /api/sessions/[id]` | All-class student directory & full read-only profile (`401`/`403`, zero `password_hash`, `otherEnrollments`), owner-only cascading delete + RTDB cleanup |
| **Live Pronunciation & Remediation** | `GET/POST /api/sessions/[id]/pronunciation`, `POST /api/ai/board-agent` (`mode: 'remediation'`) | Privacy-minimized classroom phoneme diagnostics (`pronunciation` RTDB channel) & human-in-the-loop ADK remediation |
| **Analytics & Lexicon** | `GET /api/dashboard`, `GET /api/student/profile`, `GET/POST /api/dictionary`, `GET /api/speaking/sentences`, `GET/POST /api/speaking/attempts` | Missed-word analytics, opt-in leaderboard, custom+bundled dictionary, text-only speaking logs |

---

## 12. Whiteboard Element System & Lockstep Checklist

All 10 `BoardElementType` values (`src/types/index.ts`):
- **General:** `text`, `concept_map`, `list`, `table`, `translation`, `groups`, **`sketch`** (`pen`, `rect`, `circle`, `line`, `arrow`, `adk_svg`)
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
| `GEMINI_API_KEY` / `GEMINI_MODEL` | unset / `NOLA_AI_MODEL` / `gemini-3.5-flash-lite` | Gemini LLM enhancement (`voice-parser`, `quiz-generator`, `translator`) |
| `NOLA_AI_MODEL` / `NOLA_BOARD_MODEL` | `gemini-3.5-flash-lite` | Unified default Gemini model across ADK Board Agent and AI helpers |
| `NOLA_DATA_STORE` | `firebase` (when RTDB env set) / `sqlite` | Primary persistence store (`firebase` = `/nola_private_data/v1`, `sqlite` = local file) |
| `NOLA_AI_RATE_LIMIT_MAX` / `_WINDOW_MS` | `30` / `60000` | Sliding-window AI rate limit |
| `FIREBASE_DATABASE_URL` | unset | Server-only HTTPS Firebase RTDB URL |
| `FIREBASE_DATABASE_SECRET` / `_ACCESS_TOKEN` | unset | Server-only RTDB auth secret (`?auth=...`) or OAuth access token |
| `NOLA_DISABLE_FIREBASE` | unset | Set `'1'` to disable server-side Firebase RTDB publishing |
| `NEXT_PUBLIC_NOLA_REALTIME_TRANSPORT` | unset | Set `'socketio'` to force Socket.IO on the client |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | unset / `587` | TLS SMTP credentials for password reset OTP (`nodemailer`) |

---

## 15. Testing & Pre-Commit Verification Checklist

Always run before committing or pushing:
1. **Typecheck:** `./node_modules/.bin/tsc --noEmit` (`0` errors)
2. **Integration Tests:**
   - `NOLA_DATA_STORE=sqlite bun test tests/p1-p2-integration.test.ts`
   - `SMTP_HOST="" SMTP_USER="" SMTP_PASSWORD="" bun test tests/firebase-store-integration.test.ts`
3. **Production Build:** `bun run build` (`0` errors, `55/55` static pages)
4. **Live Smoke Check:** Start with `NODE_ENV=production ./node_modules/.bin/tsx server.ts` and verify desktop (`1024px`–`1400px`, `A` 100% & `A++` 125%), mobile (`390×844`), full-screen studio + left dock tooltips (`.nola-tip-right`), collapsible `✨ AI Asisten` pill + Computer-Use cursor, guest access boundary (`/app/speaking` blocked for guests), and multi-class student switching (`/app/student/classes`).

---

## 16. Recent Changelog Summary (For Peer Agents / GPT Sol)

- **`7be432a` — Speaking Default Prana E2EE, Abort Fix, Anatomical Tongue Redesign & WASM `/uː/` Fix:**
  - Set `Prana E2EE` as automatic default (`warmupPrana()` on mount, removed confusing 3-mode picker); tucked offline `~188 MB` model download strictly inside *Detail Teknis & Privasi* recommended for **Laptop/PC**.
  - Fixed `AbortError: signal is aborted without reason` in `src/lib/pronunciation/prana-e2ee-client.ts` (explicit `ctrl.abort(new Error('timeout'))`, 45s/35s timeouts, 1× auto-retry, friendly Indonesian error copy).
  - Redesigned `src/components/pronunciation/ArticulationViewer.tsx` from scratch into a continuous sagittal human head/vocal-tract cross-section (integrated nose/lips, palate bone + alveolar ridge, animated velum/uvula, sculpted incisors, organic multi-segment tongue muscle, interdental `/θ/`, continuous airflow streamlines) and visually verified 6 phonemes in headless Firefox ESR (`tongue-audit-v3.png`).
  - Found & fixed real **Rust/WASM + TS LPC bug**: `pre-emphasis 0.97` attenuated `/uː/` F1 (`320 Hz`), causing `/uː/` to be misclassified as `/æ/` (`F1=825, F2=2225`). Lowered pre-emphasis to `0.50` + lowest-prominent-peak band picking in `crates/nola-dsp/src/lib.rs` & `dsp-engine.ts`, rebuilt `public/wasm/nola_dsp.wasm` (`12,037` bytes, `7/7` native tests pass, all 6 synthetic vowels exact), added `2048`-sample ring buffer for live tracking, and bumped `public/sw.js` to **`nola-offline-v20`**.
- **`efc7e70` — Safe Class & Session Deletion (Teacher Owner Only):**
  - Added `DELETE /api/classes/[id]` (optional `confirmCode` check, atomic cascade keeping global `student_accounts` intact) and `DELETE /api/sessions/[id]` (owner-only even blocking edit-lock students, cascades attendance, returns `nextActiveSessionId`), plus `deleteSessionFromFirebase()` RTDB cleanup in `src/lib/realtime/firebase-rtdb.ts`.
  - Added type-`classCode` **Hapus Kelas** confirmation modal in `/app/teacher` and 2-step **Hapus Papan / Sesi Ini** in `/app/teacher/class/[id]` (`⋮` menu desktop & mobile).
- **`d5a6615` — Teacher Student Directory & Full Read-Only Student Profiles:**
  - Added `GET /api/teacher/students` (all students across all teacher-owned classes) and `GET /api/teacher/students/[id]` (`401`/`403` isolation, zero `password_hash`, `otherEnrollments`, class rank, submissions, speaking history).
  - Added `/app/teacher/students` and `/app/teacher/students/[id]` mirroring `/app/student/profile`, linked from `/app/teacher` and every row of `/app/teacher/dashboard`.
- **`37f8ce3` — Prana E2EE HF Space (`nola-e2ee-v1`), Mobile Mic Fixes & Dashboard 360px Fix:**
  - Backed up original GLiNER Space to `backups/hf-prana-original/`. Built & deployed `services/prana-phoneme/` to `Daffaadityp/prana` (`select_model.py` picks build-verified `onnx/model_uint8.onnx`; forced `float32` cast for NumPy 2.x; verified live ID/EN/DE speech + replay `409` + tamper `400` + silence `0` spans).
  - Built WebCrypto client `src/lib/pronunciation/prana-e2ee-client.ts`; verified cross-language Bun WebCrypto ↔ Python `cryptography` interop.
  - Fixed mobile mic capture (`LivePronunciationStudio.tsx` + `vad.ts`): synchronous `AudioContext` `resume()`, `autoGainControl: true`, `zeroGain(0) -> destination` sink, `ScriptProcessorNode` fallback, VAD `-54 dB / 7.5 dB`, live `dB` meter, `micStartIdRef` guard.
  - Fixed `/app/teacher/dashboard` `<select>` `360px` overflow and student whiteboard thumb-pan over `sketch` elements (`touch-none`, `!editable -> pointer-events-none`).
- **`2745dc2` → `5f54164` — Live Pronunciation Suite, Markdown Extraction Fix & Feedback Polish:**
  - Shipped all 8 Live Pronunciation capabilities, `QA_REPORT.md`, `docs/LIVE_PRONUNCIATION_ARCHITECTURE.md`, `docs/MODEL_LICENSES.md`, `cleanSpokenCandidate()` markdown filter (`91de276`), `@mediapipe/tasks-vision@0.10.18` CDN fix, responsive `/app/student/classes` footer, and `Akun Terdaftar` column on `/app/teacher/dashboard`.

- **`4c5b3af` — `/app` Auth Race Guard & Single Mobile Bottom Navbar:**
  - Added monotonic `reqIdRef`/`authReqIdRef` guards and strict `data.role` switching in `src/app/app/page.tsx` and `src/components/Navbar.tsx` (plus loading skeleton during `nola-auth-changed`) so stale `/api/auth/me` responses never flash teacher cards (`Ibu Sari Wulandari`) for logged-in students.
  - Mobile (`< 768px`) now displays **ONE** navbar: hid top `<header>` (`hidden md:block`, kept for admin since admin has no bottom dock) and added a `≡ Menu` button inside the floating bottom pill dock that opens the existing slide-up bottom sheet (account/logout, `ID/EN/DE`, font scale, login).
- **`7143f15` & `467760f` — Stable Device Binding, Full-Screen Offline Board, QR Codec Deadlock Fix & Hub Panels:**
  - Fixed `CompressionStream`/`DecompressionStream` deadlock in `src/lib/offline/qr-codec.ts` by reading `cs.readable` concurrently (`Promise.all`) so animated QR Offer renders in `~1s` (added loading state on `Tambah Siswa (QR)`).
  - Stabilized `src/lib/offline/fingerprint.ts` (uses only `installId`, browser/OS family, and `hardwareConcurrency` — excludes screen rotation, zoom, UA version) and changed `POST /api/auth/offline-session` mismatch from cookie-clearing `401` to non-destructive `409` so users are never randomly logged out online.
  - Added `src/lib/offline/session-sync.ts` and `src/components/offline/OfflineModePanel.tsx` (4-step QR Hotspot instructions + expiry badge + per-class launcher + offline fallback view) wired into `/app/teacher` and `/app/student/classes`.
  - Hid `<Navbar />` on `/app/offline/board`, changed wrapper to `fixed inset-0 h-dvh w-screen overflow-hidden overscroll-none`, and bumped `public/sw.js` to **`nola-offline-v17`** (includes `/app/teacher`).
- **`624211b` — Offline Crash Fix & Full Next.js Chunk Precaching (`nola-offline-v16`):**
  - Fixed `TypeError: can't access property "nickname" of undefined` on `/app/offline/board` when `session` was `null` before IndexedDB resolved (`OfflineBoardWorkspace.tsx`).
  - Upgraded `public/sw.js` to extract & precache **all `/_next/static/*` JS, CSS, and font chunks** from precached HTML pages during `install`, switch static assets to **cache-first**, and match navigations with `ignoreSearch: true`.
- **`8967eec` — Full Offline PWA, 7-Day Sliding Auth, WebRTC QR Hub & Voice Relay, Optional On-Device AI, Pen/Markdown/Quiz Fixes:**
  - **7-day sliding auth (`src/lib/auth.ts`, `src/app/api/auth/offline-session/route.ts`):** `OFFLINE_ROLE_TTL_SECONDS = 7d` for `teacher`/`student` only; `admin`/`superadmin` remain strictly `24h` online-only (`403 ADMIN_ONLINE_ONLY`). Logout clears IndexedDB via `clearOfflineSession()` in `Navbar.tsx`.
  - **IndexedDB & Auto-Sync Queue (`src/lib/offline/db.ts`, `sync-queue.ts`, `OfflineAuthSync.tsx`):** Queues offline board saves, attendance, and quizzes; auto-flushes to server APIs on reconnect and **immediately deletes synced rows from IndexedDB** upon `2xx`.
  - **WebRTC Star Hub + Animated QR + Voice Relay (`src/lib/offline/webrtc-hub.ts`, `qr-codec.ts`, `AnimatedQrPanel.tsx`, `QrVideoScanner.tsx`, `jsqr`):** `iceServers: []`, pre-allocated `sendrecv` audio transceiver (zero renegotiation), 2-way Teacher↔Student default + **"Siarkan suara ke semua siswa"** broadcast toggle, 1-student edit lock, offline attendance, spin wheel, and offline live quiz over DataChannel.
  - **Optional On-Device AI (`src/lib/offline/on-device-ai.ts`, `OnDeviceAiModal.tsx`):** Dynamically loads runtimes from CDN & weights directly from Hugging Face — **Qwen 3 0.6B ONNX q4f16 (~555 MB total, 8 files)** via `@huggingface/transformers@4` stored in Cache API `transformers-cache` (NO `GatherBlockQuantized` op, `enable_thinking: false`, keeps `allowRemoteModels = true` so Transformers.js v4 reads cache cleanly with 0 HF calls, auto-picks `webgpu` only when `shader-f16` exists else `wasm`), and **Gemma 4 E2B Web (`gemma-4-E2B-it-gpu.litertlm`, ~2.28 GiB)** via `@litert-lm/core@0.21` (`model: file`, top-level `maxNumTokens`, `systemMessage`, `sendMessageStream()` reading `chunk.content[].text`, WebGPU-only) in OPFS — zero Vercel bundle weight, optional fallback to instant local parser. *(Gemma 3 270M IT q4/q4f16/quantized were removed after Chromium 156 failed with `GatherBlockQuantized(1)`; FunctionGemma 270M q4f16 produced corrupted outputs.)*
  - **PWA Assets:** Real `192×192` & `512×512` PNG icons (`public/icons/`) wired into `public/manifest.json`; dedicated `/app/offline/board` route + `OfflineBoardWorkspace.tsx` + Online/Offline toggles on teacher & student boards.
  - **3 Board Bug Fixes:** Transparent borderless freehand pen/shape strokes with `Escape` & floating **`Mode Pena aktif · Selesai / Batal`** pill (`WhiteboardCanvas.tsx`); pure JSX **`RichMarkdownText.tsx`** (`**bold**`, `### headings`, `*italic*`, `` `code` ``, lists, no raw asterisks); upgraded `LiveQuizPanel.tsx` (`A/B/C/D` option badges, highlighted correct answer, missing-key hint, markdown stripping).
- **`d5fc681` — Join Glitch, AI Diagram Accuracy, Whiteboard Overlaps, OTP UX & Docs:**
  - Fixed `/app/join` flashing guest nickname/PIN fields before `/api/auth/me` finishes (`authChecking` loading card).
  - Fixed **4 `extractTopicPhrase` regexes** in `src/lib/ai/voice-parser.ts` missing word boundaries (previously stripped every `'a'`, `'an'`, `'on'`, `'of'`, `'the'` inside words, e.g. `"Jaringan Saraf Tiruan"` → `"J ring n S r f Tiru n"`).
  - Strengthened `src/lib/ai/board/skill.ts` (explicitly emit ONLY `svg` for drawing/diagram prompts, separate `label` items) and added `rect`/`circle` `label` auto-render fallback in BOTH `src/lib/ai/board/svg.ts` and `src/components/whiteboard/WhiteboardCanvas.tsx`.
  - Fixed desktop Teacher Whiteboard overlaps (`teacher/class/[id]/page.tsx`): Panel Drawer starts at `md:top-16` (clears top-left class pill), AI bar fits cleanly between open Drawer & Zoom bar (`md:left-[28rem] md:right-[20.5rem]`), `toast` moved to `top-[116px] md:top-3` (clears mobile zoom bar & drawer tabs), fixed `Sync...` descender clip (`leading-snug`).
  - Upgraded Reset Password OTP UI (6-box OTP, step indicator, countdown resend, `Email Akun (Guru / Siswa)`, autofill CSS override, styled HTML OTP email), role-locked `/app/login?role=teacher|student`, hardened `firebase-store.ts` (`12s` GET / `15s` write timeout, `3x` read retries with backoff + diagnostic log), and bumped `public/sw.js` to `nola-offline-v14`.
  - Expanded `README.md` with deeper product explanation + Vercel/Firebase `401` setup & troubleshooting guide.
- **`3b9fb17` — Security Hardening, Diagram Drag, Student Dashboard Redirect & 375px Polish:** Blocked `student/join` takeover of `account_id`-backed students (`401 ACCOUNT_PROTECTED`), isolated duplicate-name enrollments, added `checkStudentPinRateLimit`, capped login password length (`.max(128)`), redirected student login/register to `/app/student/classes`, fixed `nextLevelMin: 200` + `classId` fallback in `/api/student/profile`, enabled direct header & diagram (`sketch`/`concept_map`) dragging + `lastX/lastY` commit + removed dead `drawGestureRef` copy-paste block in `WhiteboardCanvas.tsx`, fixed `CanvasTool` `'shape' -> 'rect'`, wired `mobileMoreSheetOpen` on mobile `⋯`, compact 1-row mobile AI composer, and labelled `Minta Edit` on student live class.
- **`d3fee40` — Whiteboard Studio Polish:** Slower Computer-Use AI cursor (`520ms`), `.nola-tip-right` left-rail tooltips (zero clipping), collapsible bottom-center `✨ AI Asisten` pill, and anti-collision SVG layering + `14px` halo labels (`skill.ts`, `svg.ts`, `WhiteboardCanvas.tsx`).
- **`ad68b01` — Guest Access Boundary:** `/app/speaking` auth-gated for guests; Guest navbar & `/app` restricted to Beranda, Kamus, and Mading; `/app` "Gabung sebagai Siswa" routed to `/app/login?role=student`; redundant guest join links removed from `/app/login` and signed-in `/app/join`.
- **`b98352d` — ADK Studio Templates & Live Cursor:** Redesigned `concept_map` (bezier branches), `list`, `table`, and `text` cards; added `Auto` vs `Izin` AI permission modes, live Computer-Use cursor, `focusTrigger` auto-fit, and `isDraft: false` on applied ADK outputs; added inline `Tantangan` tab inside the Teacher Studio left drawer so teachers never leave their live session.
- **`46697be` — Full-Screen Studio, ADK Fix & Multi-Class Students:** 100% `100dvh` full-screen teacher whiteboard with floating `⋯` menu & left drawing dock (`sketch` type for pen/shapes/ADK SVG); fixed Gemini `400` tool schema (`Type.OBJECT`) + standardized `gemini-3.5-flash-lite`; eliminated Navbar 1s Guest flicker via `cachedNavbarAuth`; added `/app/student/classes` + `GET/POST /api/student/classes` + `preferredClassId` in `/api/auth/me` + opaque `classId` class URLs (`/app/class/[id]`).
