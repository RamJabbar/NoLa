// Shared TypeScript contract for NoLa (Papan Tulis Pintar untuk Pembelajaran Bahasa)

export type LanguageCode = 'id' | 'en' | 'de';

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface PointWeights {
  easy: number;
  medium: number;
  hard: number;
}

export type BoardElementType =
  | 'text'
  | 'concept_map'
  | 'list'
  | 'table'
  | 'translation'
  | 'groups'
  | 'vocab_card'
  | 'sentence_analysis'
  | 'language_compare'
  | 'sketch';

export interface VocabCardItem {
  word: string;
  article?: 'der' | 'die' | 'das';
  meaningId: string;
  meaningEn?: string;
  example: string;
  exampleTranslation?: string;
  source?: 'dictionary' | 'ai' | 'manual';
}

export type SentencePartRole = 'subject' | 'verb' | 'object' | 'adverbial';

export interface SentencePart {
  text: string;
  role: SentencePartRole;
  label: string;
}

export interface LanguageOrderHighlight {
  aspect: string;
  leftText: string;
  rightText: string;
  note: string;
}

export interface BoardElement {
  id: string;
  type: BoardElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  title?: string;
  content: Record<string, unknown>;
  color?: string;
  language?: LanguageCode;
  sourceElementId?: string;
  isDraft?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type QuizQuestionType = 'mcq' | 'fill_blank' | 'speaking';

export interface QuizQuestion {
  id: string;
  type: QuizQuestionType;
  prompt: string;
  options?: string[];
  correctAnswer: string;
  explanation?: string;
  language?: LanguageCode;
  targetSentence?: string;
}

export type AttendanceStatus = 'present' | 'absent';

export interface AttendanceRecord {
  id: string;
  sessionId: string;
  studentId: string;
  nickname: string;
  status: AttendanceStatus;
  joinedAt: string;
  updatedAt: string;
}

export type WordComparisonStatus = 'correct' | 'wrong' | 'missed';

export interface WordComparisonResult {
  targetWord: string;
  spokenWord?: string;
  status: WordComparisonStatus;
}

export interface SpeakingEvaluation {
  targetSentence: string;
  spokenText: string;
  language: LanguageCode;
  words: WordComparisonResult[];
  accuracy: number;
  feedbackKey: 'perfect' | 'almost' | 'needs_practice' | 'no_speech';
  wrongWords: string[];
}

export interface DictionaryEntry {
  id: string;
  word: string;
  language: LanguageCode;
  article?: 'der' | 'die' | 'das';
  partOfSpeech: string;
  translations: Record<LanguageCode, string>;
  definition: Record<LanguageCode, string>;
  example: {
    sentence: string;
    translations: Record<LanguageCode, string>;
  };
  source: string;
}

export interface SpeakingSentence {
  id: string;
  language: LanguageCode;
  text: string;
  difficulty: Difficulty;
  topic: string;
  translationId: string;
  translationEn: string;
  translationDe: string;
}

// ============================================================================
// Database Entity Types
// ============================================================================

export type MapelCode = 'EN' | 'ID' | 'DE';

export interface Teacher {
  id: string;
  name: string;
  email: string;
  mapel: MapelCode;
  preferredLanguage: LanguageCode;
  createdAt: string;
  updatedAt: string;
}

export interface StudentAccount {
  id: string;
  nama: string;
  kelas: string;
  email: string | null;
  nis: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClassRoom {
  id: string;
  teacherId: string;
  name: string;
  description: string;
  language: LanguageCode;
  classCode: string;
  leaderboardEnabled: boolean;
  pointWeights: PointWeights;
  createdAt: string;
  updatedAt: string;
}

/**
 * Privacy-first student entity: nickname + optional PIN only, never email.
 */
export interface Student {
  id: string;
  classId: string;
  nickname: string;
  hasPin: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EditAccessRequest {
  studentId: string;
  nickname: string;
  requestedAt: string;
}

export interface ActiveQuizState {
  quizId: string;
  title: string;
  questions: QuizQuestion[];
  currentQuestionIndex: number;
  isOpen: boolean;
  showResults: boolean;
  startedAt: string;
}

export interface ClassSession {
  id: string;
  classId: string;
  title: string;
  boardState: BoardElement[];
  activeQuiz: ActiveQuizState | null;
  editLockStudentId: string | null;
  editRequests: EditAccessRequest[];
  isActive: boolean;
  startedAt: string;
  endedAt: string | null;
  updatedAt: string;
}

export interface Material {
  id: string;
  classId: string;
  sessionId: string | null;
  teacherId: string;
  title: string;
  summary: string;
  language: LanguageCode;
  boardElements: BoardElement[];
  shareToken: string;
  isPublished: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Quiz {
  id: string;
  classId: string;
  sessionId: string | null;
  teacherId: string;
  title: string;
  language: LanguageCode;
  questions: QuizQuestion[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface QuizResponse {
  id: string;
  quizId: string;
  sessionId: string | null;
  studentId: string;
  questionId: string;
  answer: string;
  isCorrect: boolean;
  score: number;
  answeredAt: string;
}

export interface QuizQuestionStats {
  questionId: string;
  totalResponses: number;
  correctCount: number;
  optionCounts: Record<string, number>;
}

export interface QuizStats {
  quizId: string;
  totalParticipants: number;
  totalResponses: number;
  averageScore: number;
  questions: QuizQuestionStats[];
}

export interface Challenge {
  id: string;
  classId: string;
  teacherId: string;
  title: string;
  description: string;
  language: LanguageCode;
  difficulty: Difficulty;
  questions: QuizQuestion[];
  dueAt: string | null;
  maxAttempts: number;
  shareCode: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ChallengeShareStatus = 'pending' | 'accepted' | 'declined';

export interface ChallengeShare {
  id: string;
  challengeId: string;
  sourceTeacherId: string;
  targetClassId: string;
  status: ChallengeShareStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Submission {
  id: string;
  challengeId: string;
  classId: string;
  studentId: string;
  attemptNumber: number;
  answers: Record<string, string>;
  score: number;
  maxScore: number;
  pointsAwarded: number;
  submittedAt: string;
}

/**
 * Privacy-first speaking practice attempt: stores text evaluation metrics only, NEVER audio.
 */
export interface SpeakingAttempt {
  id: string;
  classId: string | null;
  sessionId: string | null;
  studentId: string | null;
  sentenceId: string | null;
  targetSentence: string;
  spokenText: string;
  language: LanguageCode;
  accuracy: number;
  wrongWords: string[];
  feedbackKey: SpeakingEvaluation['feedbackKey'];
  createdAt: string;
}

export interface MadingEntry {
  id: string;
  classId: string;
  materialId: string | null;
  teacherId: string;
  title: string;
  summary: string;
  content: BoardElement[];
  language: LanguageCode;
  pinned: boolean;
  publishedAt: string;
  updatedAt: string;
}

export interface CustomDictionaryEntry {
  id: string;
  teacherId: string;
  classId: string | null;
  word: string;
  language: LanguageCode;
  article?: 'der' | 'die' | 'das';
  partOfSpeech: string;
  translations: Record<LanguageCode, string>;
  definition: Record<LanguageCode, string>;
  exampleSentence: string;
  exampleTranslations: Record<LanguageCode, string>;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// Authentication & Session Types
// ============================================================================

export type UserRole = 'teacher' | 'student' | 'admin' | 'superadmin';

export interface TeacherSessionUser {
  role: 'teacher';
  id: string;
  name: string;
  email: string;
  mapel?: MapelCode;
  preferredLanguage: LanguageCode;
  isGuru?: true;
}

export interface StudentSessionUser {
  role: 'student';
  id: string;
  accountId?: string;
  classId: string;
  classCode: string;
  nickname: string;
  nama?: string;
  kelas?: string;
  nis?: string;
  email?: string | null;
  isGuru?: false;
}

export interface AdminSessionUser {
  role: 'admin' | 'superadmin';
  id: string;
  name: string;
  email: string;
  isSuperAdmin: boolean;
}

export type SessionUser = TeacherSessionUser | StudentSessionUser | AdminSessionUser;

// ============================================================================
// Live Classroom & Socket.IO Event Contract
// ============================================================================

export type WheelResultType = 'winner' | 'groups';

export interface WheelGroup {
  groupNumber: number;
  name: string;
  members: Array<{ studentId: string; nickname: string }>;
}

export interface WheelResult {
  type: WheelResultType;
  winner?: { studentId: string; nickname: string };
  groups?: WheelGroup[];
  spunAt: string;
}

export interface JoinSessionPayload {
  sessionId: string;
  classCode?: string;
  role: UserRole;
  studentId?: string;
  nickname?: string;
}

export interface BoardUpdatePayload {
  sessionId: string;
  elements: BoardElement[];
  actorRole: UserRole;
  actorId: string;
}

export interface AttendanceUpdatePayload {
  sessionId: string;
  studentId: string;
  status: AttendanceStatus;
}

export interface QuizUpdatePayload {
  sessionId: string;
  quiz: ActiveQuizState | null;
  stats?: QuizStats | null;
}

export interface WheelResultPayload {
  sessionId: string;
  result: WheelResult;
}

export interface EditAccessRequestPayload {
  sessionId: string;
  studentId: string;
  nickname: string;
}

export interface EditAccessGrantPayload {
  sessionId: string;
  studentId: string;
}

export interface EditAccessRevokePayload {
  sessionId: string;
  studentId?: string;
}

export interface EditAccessState {
  sessionId: string;
  editLockStudentId: string | null;
  editRequests: EditAccessRequest[];
}

export interface SocketErrorPayload {
  code: string;
  message: string;
}

export interface ClientToServerEvents {
  join_session: (payload: JoinSessionPayload) => void;
  leave_session: (payload: { sessionId: string }) => void;
  board_update: (payload: BoardUpdatePayload) => void;
  attendance_update: (payload: AttendanceUpdatePayload) => void;
  quiz_update: (payload: QuizUpdatePayload) => void;
  wheel_result: (payload: WheelResultPayload) => void;
  edit_access_request: (payload: EditAccessRequestPayload) => void;
  edit_access_grant: (payload: EditAccessGrantPayload) => void;
  edit_access_revoke: (payload: EditAccessRevokePayload) => void;
}

export interface ServerToClientEvents {
  session_state: (payload: {
    sessionId: string;
    elements: BoardElement[];
    attendance: AttendanceRecord[];
    activeQuiz: ActiveQuizState | null;
    editLockStudentId: string | null;
    editRequests: EditAccessRequest[];
  }) => void;
  board_state: (payload: {
    sessionId: string;
    elements: BoardElement[];
    updatedAt: string;
    actorRole?: UserRole;
    actorId?: string;
  }) => void;
  attendance_state: (payload: {
    sessionId: string;
    attendance: AttendanceRecord[];
  }) => void;
  quiz_state: (payload: QuizUpdatePayload) => void;
  wheel_result: (payload: WheelResultPayload) => void;
  edit_access_state: (payload: EditAccessState) => void;
  error_message: (payload: SocketErrorPayload) => void;
}

export interface SocketEvents {
  clientToServer: ClientToServerEvents;
  serverToClient: ServerToClientEvents;
}
