# Graph Report - NoLa  (2026-12-16)

## Corpus Check
- Large corpus: 154 files · ~505,448 words. Semantic extraction will be expensive (many Claude tokens). Consider running on a subfolder.

## Summary
- 1087 nodes · 3475 edges · 55 communities (49 shown, 6 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 6 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Community 0
- Community 1
- Community 2
- Community 3
- Community 4
- Community 5
- Community 6
- Community 7
- Community 8
- Community 9
- Community 10
- Community 11
- Community 12
- Community 13
- Community 14
- Community 15
- Community 16
- Community 17
- Community 18
- Community 19
- Community 20
- Community 21
- Community 22
- Community 23
- Community 24
- Community 25
- Community 26
- Community 27
- Community 28
- Community 29
- Community 30
- Community 31
- Community 32
- Community 33
- Community 34
- Community 35
- Community 36
- Community 37
- Community 38
- Community 39
- Community 40
- Community 41
- Community 42
- Community 43
- Community 44
- Community 45
- Community 46
- Community 47
- Community 48
- Community 49
- Community 50
- Community 51
- Community 52
- Community 53
- Community 54

## God Nodes (most connected - your core abstractions)
1. `getDb()` - 117 edges
2. `jsonError()` - 94 edges
3. `LanguageCode` - 89 edges
4. `next` - 75 edges
5. `useI18n()` - 63 edges
6. `parseJsonBody()` - 61 edges
7. `sanitizeText()` - 57 edges
8. `getTeacherSession()` - 50 edges
9. `generateId()` - 47 edges
10. `react` - 40 edges

## Surprising Connections (you probably didn't know these)
- `SocketData` --references--> `StudentSessionUser`  [EXTRACTED]
  server.ts → src/types/index.ts
- `SocketData` --references--> `TeacherSessionUser`  [EXTRACTED]
  server.ts → src/types/index.ts
- `getSessionWithClass()` --calls--> `getDb()`  [EXTRACTED]
  server.ts → src/lib/db/index.ts
- `getSessionWithClass()` --calls--> `normalizeClassCode()`  [EXTRACTED]
  server.ts → src/lib/security.ts
- `listSessionAttendance()` --calls--> `getDb()`  [EXTRACTED]
  server.ts → src/lib/db/index.ts

## Import Cycles
- None detected.

## Communities (55 total, 6 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.11
Nodes (28): nextConfig, lucide-react, next, react, CreditsPage(), OPEN_SOURCE_STACK, OpenSourceLib, WorkspaceLayout() (+20 more)

### Community 1 - "Community 1"
Cohesion: 0.07
Nodes (36): ChallengeWithClassRow, ChallengeDbRow, SourceChallengeRow, ShareQueryRow, CustomDictRow, MadingJoinedRow, AuthTeacher, LANG_BADGE_CLASS (+28 more)

### Community 2 - "Community 2"
Cohesion: 0.06
Nodes (35): handleSpeakWord(), DATE_LOCALE, LANG_LABEL, SharedMaterialData, SharedMaterialPage(), handleExportPdf(), handleExportPng(), getSpeechRecognitionCtor() (+27 more)

### Community 3 - "Community 3"
Cohesion: 0.09
Nodes (33): instrumentSerif, jetbrainsMono, metadata, plusJakartaSans, RootLayout(), viewport, I18nContextValue, I18nProvider() (+25 more)

### Community 4 - "Community 4"
Cohesion: 0.12
Nodes (28): challengeQuestionSchema, createChallengeSchema, GET(), isDuePassed(), POST(), decideShareSchema, PATCH(), ShareRow (+20 more)

### Community 5 - "Community 5"
Cohesion: 0.13
Nodes (29): computeQuizStats(), emitBoardState(), emitToSession(), getIo(), mapQuizRow(), QuizDbRow, quizStatusToDb(), stripQuizAnswers() (+21 more)

### Community 6 - "Community 6"
Cohesion: 0.12
Nodes (24): GET(), answerEntrySchema, POST(), submitChallengeSchema, GET(), computeLevelFromPoints(), getStudentPointsAndLevel(), NoLaIO (+16 more)

### Community 7 - "Community 7"
Cohesion: 0.10
Nodes (27): RFC-7519, logoutSchema, POST(), clearSessionCookie(), extractBearerToken(), getAuthSecret(), getProductionJwtTtlSeconds(), getSession() (+19 more)

### Community 8 - "Community 8"
Cohesion: 0.11
Nodes (22): ManajemenAdminPage(), ManajemenGuruPage(), ManajemenKelasPage(), ManajemenOverviewPage(), ManajemenScriptingPage(), ManajemenSiswaPage(), EntityInnerView(), EntityInnerViewProps (+14 more)

### Community 9 - "Community 9"
Cohesion: 0.11
Nodes (27): attachSocketHandlers(), classRoom(), emitBoardStateToSession(), getSessionWithClass(), globalForIo, isTeacherOwner(), listSessionAttendance(), NoLaIO (+19 more)

### Community 10 - "Community 10"
Cohesion: 0.15
Nodes (29): extractSpeakingCandidatesFromElement(), buildConceptMapData(), buildLanguageCompareElement(), buildSentenceAnalysisElement(), buildTableElement(), buildVocabCardElement(), buildVocabularyListElement(), ConceptNode (+21 more)

### Community 11 - "Community 11"
Cohesion: 0.13
Nodes (22): agentRequestSchema, POST(), DELETE(), GET(), manageDeleteSchema, managePostSchema, POST(), createManagedAccount() (+14 more)

### Community 12 - "Community 12"
Cohesion: 0.10
Nodes (28): buildManualElement(), handleManualAdd(), analyzeSentenceStructure(), buildLanguageCompareTemplate(), buildSentenceAnalysisTemplate(), buildVocabCardTemplate(), BUNDLED_DICTIONARY, DE_ARTICLES (+20 more)

### Community 13 - "Community 13"
Cohesion: 0.10
Nodes (24): JoinClassForm(), handleSubmit(), StudentJoinPage(), AuthTab, MAPEL_OPTIONS, RoleMode, TeacherLoginPage(), UnifiedAuthContent() (+16 more)

### Community 14 - "Community 14"
Cohesion: 0.13
Nodes (22): zod, GenerateQuizRequestSchema, POST(), ExtraGlossaryEntry, getBundledDictionaryGlossary(), getCustomDictionaryGlossary(), hasActiveEditLock(), POST() (+14 more)

### Community 15 - "Community 15"
Cohesion: 0.14
Nodes (20): checksum(), readSnapshot(), sqlIdentifier(), upload(), analyzeBoardAndBuildQuestions(), pushUnique(), buildFourOptions(), buildSpeakingQuestion() (+12 more)

### Community 16 - "Community 16"
Cohesion: 0.08
Nodes (24): AttendanceUpdatePayload, BoardUpdatePayload, Challenge, ChallengeShare, ChallengeShareStatus, CustomDictionaryEntry, EditAccessGrantPayload, EditAccessRequestPayload (+16 more)

### Community 17 - "Community 17"
Cohesion: 0.17
Nodes (16): AttendanceWheelPanel(), handleReshuffleGroups(), handleSpinPickOne(), AttendanceWheelPanelProps, describeSlice(), polarToCartesian(), SessionHistoryItem, WHEEL_COLORS (+8 more)

### Community 18 - "Community 18"
Cohesion: 0.15
Nodes (20): SavedQuizListItem, ConnectionStatus, getOfflineStorageKey(), loadOfflineBoardSnapshot(), NoLaClientSocket, parseChannelEnvelope(), saveOfflineBoardSnapshot(), SessionMeta (+12 more)

### Community 19 - "Community 19"
Cohesion: 0.21
Nodes (19): GET(), PATCH(), updateClassSchema, createClassSchema, GET(), POST(), ClassDbRow, generateJoinQr() (+11 more)

### Community 20 - "Community 20"
Cohesion: 0.10
Nodes (11): ARTICLE_STYLES, AuthTeacher, BUNDLED_ENTRIES, DictionaryPage(), DisplayDictionaryEntry, LANG_BADGE_STYLES, mapCustomEntry(), RawCustomApiEntry (+3 more)

### Community 21 - "Community 21"
Cohesion: 0.16
Nodes (15): input, maxDuration, POST(), runtime, compile(), Component, localPreview(), proposal (+7 more)

### Community 22 - "Community 22"
Cohesion: 0.17
Nodes (14): vitest, loginSchema, POST(), GET(), loginSchema, POST(), AdminUserDbRow, findLatestStudentEnrollment() (+6 more)

### Community 23 - "Community 23"
Cohesion: 0.16
Nodes (19): buildLanguageCompareContent(), buildLookupEntries(), BUILTIN_GLOSSARY, detectLanguage(), ENGLISH_INDICATORS, escapeRegExp(), GERMAN_INDICATORS, GlossaryItem (+11 more)

### Community 24 - "Community 24"
Cohesion: 0.21
Nodes (16): DELETE(), GET(), isPastDue(), loadChallengeWithClass(), PATCH(), patchChallengeSchema, patchQuestionSchema, listSessionAttendance() (+8 more)

### Community 25 - "Community 25"
Cohesion: 0.11
Nodes (18): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+10 more)

### Community 26 - "Community 26"
Cohesion: 0.23
Nodes (15): POST(), studentJoinSchema, EnrolledClassInfo, enrollStudentAccountInClass(), StudentAccountDbRow, toStudentSessionUser(), HydratedStudent, HydratedStudent (+7 more)

### Community 27 - "Community 27"
Cohesion: 0.24
Nodes (17): drawElementCard(), drawRoundedRect(), escapeHtml(), exportBoardToPng(), extractConceptMap(), extractGroups(), extractListItems(), extractTable() (+9 more)

### Community 28 - "Community 28"
Cohesion: 0.13
Nodes (7): isoToDatetimeLocal(), makeQuestion(), TeacherChallengesContent(), handleDemoTeacherLogin(), openCreateModal(), openEditModal(), TeacherChallengesPage()

### Community 29 - "Community 29"
Cohesion: 0.16
Nodes (11): ClassDetailResponse, DrawerTab, extractReadableTextFromElement(), findFreeBoardPosition(), isFree(), rectsOverlap(), TeacherClassStudioPage(), ToastMessage (+3 more)

### Community 30 - "Community 30"
Cohesion: 0.15
Nodes (15): COLOR_SWATCHES, EditableConceptNode, EditableGroup, EditableListItem, EditableOrderHighlight, EditableSentencePart, EditableVocabCard, ElementEditorModal() (+7 more)

### Community 31 - "Community 31"
Cohesion: 0.28
Nodes (13): POST(), rawRegisterSchema, VALID_MAPEL, POST(), POST(), registerSchema, mapelToLanguage(), toTeacherSessionUser() (+5 more)

### Community 32 - "Community 32"
Cohesion: 0.23
Nodes (14): aggregateFrequentMissedWords(), areWordsEquivalent(), compareSpokenSentence(), extractGermanUmlauts(), levenshteinDistance(), normalizeSpeakingText(), NUMBER_WORD_MAP, Token (+6 more)

### Community 33 - "Community 33"
Cohesion: 0.13
Nodes (15): dependencies, lucide-react@^0.475.0, next@^15.3.0, nodemailer@^10.6.7, qrcode@^1.5.4, react@^19.0.0, react-dom@^19.0.0, socket.io@^4.8.1 (+7 more)

### Community 34 - "Community 34"
Cohesion: 0.32
Nodes (13): getRequestOrigin(), jsonError(), mapMaterialRow(), MaterialDbRow, DELETE(), GET(), PATCH(), patchMaterialSchema (+5 more)

### Community 35 - "Community 35"
Cohesion: 0.16
Nodes (12): BUILTIN_SENTENCES, extractSentencesFromBoard(), pushSentence(), inferDifficultyFromLength(), SourcedSpeakingSentence, BUILTIN_SENTENCES, DIFFICULTY_STYLES, DifficultyFilter (+4 more)

### Community 36 - "Community 36"
Cohesion: 0.16
Nodes (7): LiveQuizPanel(), handleLaunchLive(), handleStartManualDraft(), saveDraft(), validateAndSanitizeDraft(), makeBlankFill(), makeBlankMcq()

### Community 37 - "Community 37"
Cohesion: 0.23
Nodes (13): calculateChallengePoints(), CalculateChallengePointsResult, ChallengeAnswerValue, ChallengeGradeResult, DEFAULT_POINT_WEIGHTS, getRetryMultiplier(), gradeChallengeSubmission(), isFillBlankMatch() (+5 more)

### Community 38 - "Community 38"
Cohesion: 0.14
Nodes (14): devDependencies, tailwindcss@^4.0.0, @tailwindcss/postcss@^4.0.0, @types/qrcode@^1.5.5, @types/react@^19.0.0, @types/react-dom@^19.0.0, typescript@^5.8.0, vitest@^3.0.0 (+6 more)

### Community 39 - "Community 39"
Cohesion: 0.15
Nodes (12): background_color, categories, description, display, icons, lang, name, orientation (+4 more)

### Community 40 - "Community 40"
Cohesion: 0.22
Nodes (8): ClassDetailResponse, StudentLiveClassPage(), LiveQuizPanelProps, StudentQuizHydrateResponse, StudentQuizModal(), StudentQuizModalProps, LiveQuizPayload, ClassRoom

### Community 41 - "Community 41"
Cohesion: 0.18
Nodes (6): SavedMaterialItem, TeacherClassSummary, TeacherHubPage(), handleDemoTeacherLogin(), ClassQrModal(), Material

### Community 42 - "Community 42"
Cohesion: 0.18
Nodes (11): LANG_BADGE_STYLES, LANG_LABEL, SpeakingPracticeWidgetProps, SpeechRecognitionAlternativeLike, SpeechRecognitionConstructor, SpeechRecognitionErrorEventLike, SpeechRecognitionEventLike, SpeechRecognitionLike (+3 more)

### Community 43 - "Community 43"
Cohesion: 0.22
Nodes (8): @google/adk@^2.6.0, description, tsx@^4.19.3, name, private, version, @google/adk, tsx

### Community 44 - "Community 44"
Cohesion: 0.22
Nodes (3): SpeakingPracticePage(), getSpeechRecognitionCtor(), SpeakingPracticeWidget()

### Community 45 - "Community 45"
Cohesion: 0.33
Nodes (3): createRateLimiter(), getAiRateLimiter(), SlidingWindowRateLimiter

### Community 46 - "Community 46"
Cohesion: 0.33
Nodes (6): scripts, build, dev, start, test, typecheck

### Community 48 - "Community 48"
Cohesion: 0.50
Nodes (3): better-sqlite3@^13.2.0, better-sqlite3, SCHEMA_SQL

### Community 49 - "Community 49"
Cohesion: 0.67
Nodes (3): allowScripts, better-sqlite3@11.10.0, esbuild@0.28.2

## Knowledge Gaps
- **1 isolated node(s):** `RFC-7519`
  These have ≤1 connection - possible missing edges. (Counts symbols only; 363 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **6 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `next` connect `Community 0` to `Community 1`, `Community 2`, `Community 3`, `Community 4`, `Community 5`, `Community 6`, `Community 7`, `Community 8`, `Community 9`, `Community 11`, `Community 13`, `Community 14`, `Community 19`, `Community 20`, `Community 22`, `Community 24`, `Community 26`, `Community 29`, `Community 31`, `Community 33`, `Community 34`, `Community 35`, `Community 40`, `Community 41`, `Community 43`?**
  _High betweenness centrality (0.125) - this node is a cross-community bridge._
- **What connects `RFC-7519` to the rest of the system?**
  _1 weakly-connected nodes found - possible missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.10823311748381129 - nodes in this community are weakly interconnected._
- **Why does `LanguageCode` connect `Community 1` to `Community 0`, `Community 2`, `Community 3`, `Community 4`, `Community 5`, `Community 6`, `Community 10`, `Community 12`, `Community 13`, `Community 14`, `Community 15`, `Community 16`, `Community 18`, `Community 19`, `Community 20`, `Community 21`, `Community 22`, `Community 23`, `Community 24`, `Community 26`, `Community 29`, `Community 30`, `Community 32`, `Community 34`, `Community 35`, `Community 40`, `Community 41`, `Community 42`?**
  _High betweenness centrality (0.097) - this node is a cross-community bridge._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.07474747474747474 - nodes in this community are weakly interconnected._
- **Why does `useI18n()` connect `Community 0` to `Community 1`, `Community 2`, `Community 35`, `Community 36`, `Community 40`, `Community 41`, `Community 8`, `Community 42`, `Community 44`, `Community 13`, `Community 17`, `Community 20`, `Community 28`, `Community 29`?**
  _High betweenness centrality (0.065) - this node is a cross-community bridge._
- **Should `Community 2` be split into smaller, more focused modules?**
  _Cohesion score 0.06060606060606061 - nodes in this community are weakly interconnected._