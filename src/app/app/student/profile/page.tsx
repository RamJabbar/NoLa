'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Flame,
  GraduationCap,
  LayoutDashboard,
  LogIn,
  LogOut,
  Mic,
  QrCode,
  Sparkles,
  Star,
  Target,
  Trophy,
  User,
} from 'lucide-react';
import { notifyAuthChanged, useI18n } from '@/components/I18nProvider';
import { ScrollReveal, useSlidingIndicator } from '@/components/MotionPrimitives';
import type { Difficulty, LanguageCode } from '@/types';

type ProfileTab = 'all' | 'challenges' | 'speaking' | 'leaderboard';

interface StudentProfileData {
  student: {
    id: string;
    nickname: string;
    classId: string;
    className: string;
    classCode: string;
    hasEnrolledClass?: boolean;
    nis?: string;
    email?: string | null;
    totalPoints: number;
    level: number;
    currentLevelMin: number;
    nextLevelMin: number;
    progressPercent: number;
  };
  submissions: Array<{
    id: string;
    challengeId: string;
    challengeTitle?: string;
    difficulty?: Difficulty;
    language?: LanguageCode;
    attemptNumber: number;
    score: number;
    maxScore?: number;
    pointsAwarded: number;
    submittedAt: string;
  }>;
  speakingSummary: {
    totalAttempts: number;
    avgAccuracy: number;
    recentAttempts: Array<{
      id: string;
      language: LanguageCode;
      targetSentence: string;
      spokenText?: string;
      accuracy: number;
      wrongWords?: string[];
      feedbackKey?: string;
      createdAt: string;
    }>;
  };
  summary?: {
    completedChallenges: number;
    totalSubmissions: number;
    avgChallengeScore: number;
    bestChallengeScore: number;
    speakingAttempts: number;
    avgSpeakingAccuracy: number;
    topMissedWords: Array<{ word: string; count: number }>;
  };
  leaderboardEnabled: boolean;
  leaderboard: Array<{
    rank: number;
    nickname: string;
    level: number;
    totalPoints: number;
    isMe: boolean;
  }> | null;
}

export default function StudentProfilePage() {
  const router = useRouter();
  const { lang, messages, t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<StudentProfileData | null>(null);
  const [unauthenticated, setUnauthenticated] = useState(false);
  const [isTeacherSession, setIsTeacherSession] = useState(false);
  const [teacherName, setTeacherName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [activeTab, setActiveTab] = useState<ProfileTab>('all');

  const tabTrackRef = useRef<HTMLDivElement>(null);

  const locale = lang === 'de' ? 'de-DE' : lang === 'en' ? 'en-US' : 'id-ID';

  const copy = {
    id: {
      backToWorkspace: 'Ruang Belajar',
      switchClass: 'Ganti Kelas',
      joinClassCta: 'Gabung Kelas (Kode / QR)',
      studentLoginCta: 'Masuk Akun Siswa (NIS / Email)',
      guestTitle: 'Masuk untuk Melihat Profil & Progresmu',
      guestSubtitle:
        'Gabung kelas dengan kode/QR atau masuk memakai akun siswa untuk menyimpan poin, level, dan riwayat latihan.',
      teacherNoticeTitle: 'Kamu sedang masuk sebagai Guru',
      teacherNoticeSubtitle:
        'Halaman profil siswa khusus untuk akun siswa. Buka Dasbor Guru untuk melihat progres seluruh kelas.',
      openTeacherDashboard: 'Buka Dasbor Progres',
      openMyClasses: 'Buka Kelas Saya',
      notEnrolledTitle: 'Belum Terdaftar di Kelas',
      notEnrolledSubtitle:
        'Akun siswamu aktif, tetapi kamu belum bergabung ke kelas mana pun. Masukkan kode kelas atau pindai QR dari gurumu.',
      openSpeakingPractice: 'Latihan Bicara',
      openDictionary: 'Kamus Offline',
      kpiCompleted: 'Tantangan Selesai',
      kpiAvgChallenge: 'Rata-rata Skor',
      kpiBestCaption: 'Terbaik: {best}%',
      kpiSpeakingCount: 'Latihan Bicara',
      kpiSpeakingAcc: 'Rata-rata Akurasi',
      focusTitle: 'Fokus Pelafalan Pribadi',
      focusSubtitle: 'Kata yang paling sering perlu dilatih ulang dari riwayat bicaramu:',
      practiceNow: 'Latih Sekarang',
      tabAll: 'Semua',
      tabChallenges: 'Tantangan',
      tabSpeaking: 'Bicara',
      tabLeaderboard: 'Peringkat',
      startChallengeCta: 'Mulai Tantangan',
      startSpeakingCta: 'Mulai Latihan Bicara',
      youBadge: 'Kamu',
      badgeFirstChallenge: 'Tantangan Pertama',
      badgeActiveChallenger: 'Penantang Aktif',
      badgeClearSpeaker: 'Pembicara Jelas',
      badgeLevelStar: 'Bintang Level {level}',
      xpProgressAria: 'Progres pengalaman menuju level berikutnya',
      diffEasy: 'Mudah',
      diffMedium: 'Sedang',
      diffHard: 'Sulit',
      noChallengeEmpty: 'Belum ada tantangan yang dikerjakan di kelas ini.',
      noSpeakingEmpty: 'Belum ada rekaman riwayat latihan bicara.',
      attemptPrefix: 'Percobaan',
    },
    en: {
      backToWorkspace: 'Workspace',
      switchClass: 'Switch Class',
      joinClassCta: 'Join Class (Code / QR)',
      studentLoginCta: 'Student Sign In (NIS / Email)',
      guestTitle: 'Sign In to View Your Profile & Progress',
      guestSubtitle:
        'Join a classroom via code/QR or sign in with your student account to track points, levels, and practice history.',
      teacherNoticeTitle: 'Signed in as Teacher',
      teacherNoticeSubtitle:
        'The student profile page is for student accounts. Open the Teacher Dashboard to review class analytics.',
      openTeacherDashboard: 'Open Progress Dashboard',
      openMyClasses: 'Open My Classes',
      notEnrolledTitle: 'Not Enrolled in a Class Yet',
      notEnrolledSubtitle:
        'Your student account is active, but you have not joined a class yet. Enter a class code or scan your teacher’s QR code.',
      openSpeakingPractice: 'Speaking Practice',
      openDictionary: 'Offline Dictionary',
      kpiCompleted: 'Challenges Done',
      kpiAvgChallenge: 'Avg Challenge Score',
      kpiBestCaption: 'Best: {best}%',
      kpiSpeakingCount: 'Speaking Attempts',
      kpiSpeakingAcc: 'Avg Accuracy',
      focusTitle: 'Personal Pronunciation Focus',
      focusSubtitle: 'Words that showed up most often for extra practice:',
      practiceNow: 'Practice Now',
      tabAll: 'All',
      tabChallenges: 'Challenges',
      tabSpeaking: 'Speaking',
      tabLeaderboard: 'Leaderboard',
      startChallengeCta: 'Browse Challenges',
      startSpeakingCta: 'Start Speaking Practice',
      youBadge: 'You',
      badgeFirstChallenge: 'First Challenge',
      badgeActiveChallenger: 'Active Challenger',
      badgeClearSpeaker: 'Clear Speaker',
      badgeLevelStar: 'Level {level} Star',
      xpProgressAria: 'Experience progress toward next level',
      diffEasy: 'Easy',
      diffMedium: 'Medium',
      diffHard: 'Hard',
      noChallengeEmpty: 'No challenge submissions yet in this class.',
      noSpeakingEmpty: 'No speaking practice history recorded yet.',
      attemptPrefix: 'Attempt',
    },
    de: {
      backToWorkspace: 'Lernbereich',
      switchClass: 'Klasse wechseln',
      joinClassCta: 'Klasse beitreten (Code / QR)',
      studentLoginCta: 'Schüler-Login (NIS / E-Mail)',
      guestTitle: 'Anmelden für Profil & Lernfortschritt',
      guestSubtitle:
        'Tritt per Code/QR einer Klasse bei oder melde dich mit deinem Schülerkonto an, um Punkte und Verlauf zu sehen.',
      teacherNoticeTitle: 'Als Lehrkraft angemeldet',
      teacherNoticeSubtitle:
        'Das Schülerprofil ist für Schülerkonten gedacht. Öffne das Lehrer-Dashboard für die Klassenübersicht.',
      openTeacherDashboard: 'Fortschritts-Dashboard',
      openMyClasses: 'Meine Klassen öffnen',
      notEnrolledTitle: 'Noch keiner Klasse beigetreten',
      notEnrolledSubtitle:
        'Dein Schülerkonto ist aktiv, aber du bist noch in keiner Klasse. Gib einen Klassencode ein oder scanne den QR-Code.',
      openSpeakingPractice: 'Sprechübung',
      openDictionary: 'Wörterbuch',
      kpiCompleted: 'Aufgaben gelöst',
      kpiAvgChallenge: 'Ø Aufgabenwert',
      kpiBestCaption: 'Bestwert: {best}%',
      kpiSpeakingCount: 'Sprechversuche',
      kpiSpeakingAcc: 'Ø Genauigkeit',
      focusTitle: 'Persönlicher Aussprache-Fokus',
      focusSubtitle: 'Wörter aus deinen Übungen, die noch etwas Training brauchen:',
      practiceNow: 'Jetzt üben',
      tabAll: 'Alle',
      tabChallenges: 'Aufgaben',
      tabSpeaking: 'Sprechen',
      tabLeaderboard: 'Bestenliste',
      startChallengeCta: 'Zu den Aufgaben',
      startSpeakingCta: 'Sprechübung starten',
      youBadge: 'Du',
      badgeFirstChallenge: 'Erste Aufgabe',
      badgeActiveChallenger: 'Aktiv dabei',
      badgeClearSpeaker: 'Klare Aussprache',
      badgeLevelStar: 'Level-{level}-Stern',
      xpProgressAria: 'Fortschritt bis zum nächsten Level',
      diffEasy: 'Leicht',
      diffMedium: 'Mittel',
      diffHard: 'Schwer',
      noChallengeEmpty: 'Noch keine Aufgaben in dieser Klasse abgegeben.',
      noSpeakingEmpty: 'Noch keine Sprechübungen aufgezeichnet.',
      attemptPrefix: 'Versuch',
    },
  }[lang];

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    setUnauthenticated(false);
    setIsTeacherSession(false);
    setTeacherName(null);
    try {
      const res = await fetch('/api/student/profile', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        setUnauthenticated(true);
        setProfile(null);
        try {
          const meRes = await fetch('/api/auth/me', {
            credentials: 'same-origin',
            cache: 'no-store',
          });
          if (meRes.ok) {
            const me = (await meRes.json()) as {
              teacher?: { name?: string } | null;
            };
            if (me.teacher) {
              setIsTeacherSession(true);
              setTeacherName(me.teacher.name ?? null);
            }
          }
        } catch {
          // Keep default guest state if auth/me fails
        }
        return;
      }
      if (!res.ok) {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setError(errData.error ?? messages.common.error);
        return;
      }
      const data = (await res.json()) as StudentProfileData;
      setProfile(data);
    } catch {
      setError(messages.common.error);
    } finally {
      setLoading(false);
    }
  }, [messages.common.error]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    const onAuthChanged = () => {
      void loadProfile();
    };
    window.addEventListener('nola-auth-changed', onAuthChanged);
    return () => window.removeEventListener('nola-auth-changed', onAuthChanged);
  }, [loadProfile]);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ role: 'all' }),
      });
      try {
        window.sessionStorage.removeItem('nola_jwt');
      } catch {
        // Ignore storage errors
      }
      notifyAuthChanged();
      router.push('/app');
    } catch {
      // Ignore offline logout error
    } finally {
      setLoggingOut(false);
    }
  };

  const hasEnrolledClass = Boolean(
    profile &&
      (profile.student.hasEnrolledClass ?? Boolean(profile.student.classCode)) &&
      profile.student.classCode
  );
  const showLeaderboard = Boolean(
    profile?.leaderboardEnabled &&
      Array.isArray(profile.leaderboard) &&
      profile.leaderboard.length > 0
  );

  useEffect(() => {
    if (activeTab === 'leaderboard' && !showLeaderboard) {
      setActiveTab('all');
    }
  }, [activeTab, showLeaderboard]);

  const tabItems: Array<{ key: ProfileTab; label: string }> = [
    { key: 'all', label: copy.tabAll },
    { key: 'challenges', label: copy.tabChallenges },
    { key: 'speaking', label: copy.tabSpeaking },
    ...(showLeaderboard ? [{ key: 'leaderboard' as const, label: copy.tabLeaderboard }] : []),
  ];

  const tabPill = useSlidingIndicator(tabTrackRef, activeTab, [
    lang,
    showLeaderboard,
    activeTab,
    hasEnrolledClass,
    profile?.student.id,
  ]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 pb-24 sm:px-6 sm:py-8 lg:pb-10">
        <div className="flex items-center justify-between gap-2">
          <div className="h-9 w-40 animate-pulse rounded-full bg-[#EFE7DA]" />
          <div className="h-9 w-28 animate-pulse rounded-full bg-[#EFE7DA]" />
        </div>
        <div className="nola-card space-y-5 p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 animate-pulse rounded-2xl bg-[#EFE7DA]" />
              <div className="space-y-2">
                <div className="h-7 w-44 animate-pulse rounded-lg bg-[#EFE7DA]" />
                <div className="h-4 w-32 animate-pulse rounded-lg bg-[#F4EDE2]" />
              </div>
            </div>
            <div className="h-16 w-36 animate-pulse rounded-2xl bg-[#FFF3EB]" />
          </div>
          <div className="h-3 w-full animate-pulse rounded-full bg-[#EFE7DA]" />
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="nola-card h-24 animate-pulse p-4" />
          ))}
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <div className="nola-card h-56 animate-pulse p-5" />
          <div className="nola-card h-56 animate-pulse p-5" />
        </div>
      </div>
    );
  }

  if (unauthenticated) {
    return (
      <div className="mx-auto max-w-lg px-4 py-12 pb-24 sm:px-6 lg:pb-12">
        <ScrollReveal>
          <div className="nola-card p-6 text-center sm:p-8">
            <div
              className={`mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border-2 border-[#0B1A33] shadow-[0_4px_0_#0B1A33] ${
                isTeacherSession
                  ? 'bg-[#FF6B1A] text-white'
                  : 'bg-[#165DFC] text-white'
              }`}
            >
              {isTeacherSession ? (
                <GraduationCap className="h-7 w-7" aria-hidden="true" />
              ) : (
                <QrCode className="h-7 w-7" aria-hidden="true" />
              )}
            </div>

            {isTeacherSession ? (
              <>
                <h1 className="font-editorial mt-5 text-2xl font-normal text-[#0B1A33] sm:text-3xl">
                  {copy.teacherNoticeTitle}
                  {teacherName ? ` (${teacherName})` : ''}
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-[#4A5568]">
                  {copy.teacherNoticeSubtitle}
                </p>
                <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
                  <Link
                    href="/app/teacher/dashboard"
                    className="nola-btn-primary min-h-[44px]"
                  >
                    <LayoutDashboard className="h-4 w-4" aria-hidden="true" />
                    <span>{copy.openTeacherDashboard}</span>
                  </Link>
                  <Link
                    href="/app/teacher"
                    className="nola-btn-secondary min-h-[44px]"
                  >
                    <GraduationCap className="h-4 w-4" aria-hidden="true" />
                    <span>{copy.openMyClasses}</span>
                  </Link>
                </div>
              </>
            ) : (
              <>
                <h1 className="font-editorial mt-5 text-2xl font-normal text-[#0B1A33] sm:text-3xl">
                  {copy.guestTitle}
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-[#4A5568]">
                  {copy.guestSubtitle}
                </p>
                <div className="mt-6 flex flex-col gap-3">
                  <Link
                    href="/app/join"
                    className="nola-btn-primary min-h-[44px] w-full"
                  >
                    <QrCode className="h-4 w-4" aria-hidden="true" />
                    <span>{copy.joinClassCta}</span>
                  </Link>
                  <Link
                    href="/app/login?role=student"
                    className="nola-btn-secondary min-h-[44px] w-full"
                  >
                    <LogIn className="h-4 w-4 text-[#165DFC]" aria-hidden="true" />
                    <span>{copy.studentLoginCta}</span>
                  </Link>
                </div>
              </>
            )}
          </div>
        </ScrollReveal>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="mx-auto max-w-lg px-4 py-12 pb-24 sm:px-6 lg:pb-12">
        <div className="nola-card p-6 text-center">
          <AlertCircle
            className="mx-auto h-10 w-10 text-[var(--nola-danger)]"
            aria-hidden="true"
          />
          <p className="mt-3 text-base font-bold text-[#0B1A33]">
            {error ?? messages.common.error}
          </p>
          <button
            type="button"
            onClick={() => void loadProfile()}
            className="nola-btn-primary mt-5 min-h-[44px]"
          >
            {messages.common.retry}
          </button>
        </div>
      </div>
    );
  }

  const { student, submissions, speakingSummary, leaderboard } = profile;
  const remainingToNext = Math.max(0, student.nextLevelMin - student.totalPoints);
  const progressValue = Math.min(100, Math.max(0, Math.round(student.progressPercent)));

  const summary = profile.summary ?? {
    completedChallenges: new Set(submissions.map((s) => s.challengeId)).size,
    totalSubmissions: submissions.length,
    avgChallengeScore:
      submissions.length > 0
        ? Math.round(
            submissions.reduce((acc, s) => acc + Math.round(s.score), 0) /
              submissions.length
          )
        : 0,
    bestChallengeScore:
      submissions.length > 0
        ? Math.max(...submissions.map((s) => Math.round(s.score)))
        : 0,
    speakingAttempts: speakingSummary.totalAttempts,
    avgSpeakingAccuracy: Math.min(
      100,
      Math.max(0, Math.round(speakingSummary.avgAccuracy))
    ),
    topMissedWords: [],
  };

  // Honest earned badges derived strictly from real backend statistics
  const earnedBadges: Array<{ id: string; label: string; tone: string }> = [];
  if (summary.completedChallenges >= 1) {
    earnedBadges.push({
      id: 'first-challenge',
      label: copy.badgeFirstChallenge,
      tone: 'border-[#FF6B1A]/30 bg-[#FFF3EB] text-[#B94100]',
    });
  }
  if (summary.completedChallenges >= 3) {
    earnedBadges.push({
      id: 'active-challenger',
      label: copy.badgeActiveChallenger,
      tone: 'border-[#165DFC]/30 bg-[#EEF4FF] text-[#165DFC]',
    });
  }
  if (summary.speakingAttempts >= 1 && summary.avgSpeakingAccuracy >= 80) {
    earnedBadges.push({
      id: 'clear-speaker',
      label: copy.badgeClearSpeaker,
      tone: 'border-emerald-300 bg-emerald-50 text-emerald-800',
    });
  }
  if (student.level >= 3) {
    earnedBadges.push({
      id: 'level-star',
      label: copy.badgeLevelStar.replace('{level}', String(student.level)),
      tone: 'border-[#0B1A33]/20 bg-[#F7F1E6] text-[#0B1A33]',
    });
  }

  const getScoreBadgeClass = (score: number) => {
    if (score >= 80) return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    if (score >= 60) return 'bg-[#EEF4FF] text-[#165DFC] border-[#BFDBFE]';
    return 'bg-[#FFF3EB] text-[#B94100] border-[#FF6B1A]/30';
  };

  const getDifficultyLabel = (diff?: Difficulty) => {
    if (diff === 'easy') return copy.diffEasy;
    if (diff === 'medium') return copy.diffMedium;
    if (diff === 'hard') return copy.diffHard;
    return null;
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-6 pb-24 sm:px-6 sm:py-8 lg:pb-10">
      {/* Top Action Row */}
      <ScrollReveal>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {hasEnrolledClass ? (
            <Link
              href={
                student.classId
                  ? `/app/class/${encodeURIComponent(student.classId)}`
                  : '/app/student/classes'
              }
              className="inline-flex min-h-[44px] min-w-0 max-w-full items-center gap-2 rounded-full border border-[#E7DFD3] bg-white px-3.5 py-2 text-xs font-bold text-[#0B1A33] shadow-2xs transition-colors hover:border-[#165DFC] hover:text-[#165DFC] sm:text-sm"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{student.className}</span>
              <span className="shrink-0 rounded-full bg-[#EEF4FF] px-2 py-0.5 font-mono text-[11px] font-extrabold text-[#165DFC]">
                {student.classCode}
              </span>
            </Link>
          ) : (
            <Link
              href="/app"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E7DFD3] bg-white px-3.5 py-2 text-xs font-bold text-[#0B1A33] shadow-2xs transition-colors hover:border-[#0B1A33] sm:text-sm"
            >
              <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{copy.backToWorkspace}</span>
            </Link>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {hasEnrolledClass && (
              <Link
                href="/app/student/challenges"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-white px-3.5 py-2 text-xs font-bold text-[#0B1A33] transition-colors hover:border-[#FF6B1A] hover:bg-[#FFF3EB] hover:text-[#B94100]"
              >
                <Trophy className="h-4 w-4 shrink-0 text-[#FF6B1A]" aria-hidden="true" />
                <span>{messages.nav.challenges}</span>
              </Link>
            )}
            <Link
              href="/app/join"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-white px-3.5 py-2 text-xs font-bold text-[#0B1A33] transition-colors hover:border-[#165DFC] hover:bg-[#EEF4FF] hover:text-[#165DFC]"
            >
              <QrCode className="h-4 w-4 shrink-0 text-[#165DFC]" aria-hidden="true" />
              <span>{hasEnrolledClass ? copy.switchClass : copy.joinClassCta}</span>
            </Link>
            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={loggingOut}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-white px-3.5 py-2 text-xs font-bold text-[#4A5568] transition-colors hover:border-[var(--nola-danger)] hover:bg-[var(--nola-danger-soft)] hover:text-[var(--nola-danger)]"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{messages.nav.logout}</span>
            </button>
          </div>
        </div>
      </ScrollReveal>

      {/* Editorial Hero Card */}
      <ScrollReveal delay={40}>
        <section className="nola-card overflow-hidden p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-center gap-4">
              <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl border-2 border-[#0B1A33] bg-[#FF6B1A] text-white shadow-[0_4px_0_#0B1A33]">
                <span className="text-[10px] font-extrabold uppercase tracking-wider opacity-90">
                  Lv.
                </span>
                <span className="text-2xl leading-none font-black tabular-nums">
                  {student.level}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-editorial break-words text-2xl font-normal leading-tight text-[#0B1A33] sm:text-3xl">
                    {student.nickname}
                  </h1>
                  <span className="shrink-0 rounded-full border border-[#FF6B1A]/30 bg-[#FFF3EB] px-2.5 py-0.5 text-xs font-extrabold text-[#B94100]">
                    {t('profile.levelLabel', { level: student.level })}
                  </span>
                </div>
                <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5 text-xs font-semibold text-[#4A5568]">
                  {student.className && (
                    <span className="inline-flex max-w-full min-w-0 items-center gap-1 rounded-full bg-[#FBF6EE] px-2.5 py-0.5 text-[#0B1A33]">
                      <GraduationCap
                        className="h-3.5 w-3.5 shrink-0 text-[#165DFC]"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 truncate">{student.className}</span>
                    </span>
                  )}
                  {student.classCode && (
                    <span className="rounded-full bg-[#EEF4FF] px-2.5 py-0.5 font-mono text-[11px] font-extrabold text-[#165DFC]">
                      {student.classCode}
                    </span>
                  )}
                  {student.nis && (
                    <span className="rounded-full bg-[#F7F1E6] px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#4A5568]">
                      NIS {student.nis}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="shrink-0 rounded-2xl border-2 border-[#0B1A33]/15 bg-[#FBF6EE] px-5 py-3 text-left sm:text-right">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#B94100]">
                {messages.profile.totalPoints}
              </p>
              <p className="mt-0.5 text-3xl font-black text-[#0B1A33] tabular-nums">
                {student.totalPoints}{' '}
                <span className="text-sm font-bold text-[#64748B]">
                  {messages.profile.pointsUnit}
                </span>
              </p>
            </div>
          </div>

          {/* Accessible XP Progress Bar */}
          <div className="mt-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
              <span className="text-[#0B1A33]">
                {t('profile.progressToNextLevel', { nextLevel: student.level + 1 })}
              </span>
              <span className="text-[#165DFC] tabular-nums">
                {remainingToNext > 0
                  ? t('profile.nextLevelAt', { remaining: remainingToNext })
                  : messages.profile.maxLevelReached}
              </span>
            </div>
            <div
              role="progressbar"
              aria-valuenow={progressValue}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={copy.xpProgressAria}
              className="mt-2 h-3.5 w-full overflow-hidden rounded-full border border-[#E7DFD3] bg-[#FBF6EE]"
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#FF6B1A] to-[#FF8A47] transition-all duration-500"
                style={{
                  width: `${Math.max(4, progressValue)}%`,
                }}
              />
            </div>
            <div className="mt-1.5 flex justify-between text-[11px] font-bold text-[#64748B] tabular-nums">
              <span>{student.currentLevelMin} XP</span>
              <span>{student.nextLevelMin} XP</span>
            </div>
          </div>

          {/* Honest Earned Achievement Badges */}
          {earnedBadges.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#E7DFD3] pt-4">
              {earnedBadges.map((badge) => (
                <span
                  key={badge.id}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold ${badge.tone}`}
                >
                  {badge.id === 'level-star' ? (
                    <Star className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : badge.id === 'clear-speaker' ? (
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : badge.id === 'active-challenger' ? (
                    <Flame className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{badge.label}</span>
                </span>
              ))}
            </div>
          )}
        </section>
      </ScrollReveal>

      {/* Unenrolled Account Banner OR Full Enrolled Workspace */}
      {!hasEnrolledClass ? (
        <ScrollReveal delay={80}>
          <div className="space-y-4">
            <div className="nola-card border-2 border-[#0B1A33] bg-[#FBF6EE] p-6 shadow-[0_6px_0_#0B1A33]">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div className="flex items-start gap-3.5">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#165DFC] text-white">
                    <QrCode className="h-6 w-6" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h2 className="text-lg font-extrabold text-[#0B1A33]">
                      {copy.notEnrolledTitle}
                    </h2>
                    <p className="mt-1 text-sm leading-relaxed text-[#4A5568]">
                      {copy.notEnrolledSubtitle}
                    </p>
                  </div>
                </div>
                <Link
                  href="/app/join"
                  className="nola-btn-primary min-h-[44px] shrink-0"
                >
                  <QrCode className="h-4 w-4" aria-hidden="true" />
                  <span>{copy.joinClassCta}</span>
                </Link>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Link
                href="/app/speaking"
                className="nola-card-interactive group flex min-h-[64px] items-center justify-between gap-3 p-4"
              >
                <span className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFF3EB] text-[#FF6B1A]">
                    <Mic className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="font-extrabold text-[#0B1A33] group-hover:text-[#165DFC]">
                    {copy.openSpeakingPractice}
                  </span>
                </span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-[#64748B] transition-transform group-hover:translate-x-1 group-hover:text-[#165DFC]"
                  aria-hidden="true"
                />
              </Link>
              <Link
                href="/app/dictionary"
                className="nola-card-interactive group flex min-h-[64px] items-center justify-between gap-3 p-4"
              >
                <span className="flex items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EEF4FF] text-[#165DFC]">
                    <BookOpen className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="font-extrabold text-[#0B1A33] group-hover:text-[#165DFC]">
                    {copy.openDictionary}
                  </span>
                </span>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-[#64748B] transition-transform group-hover:translate-x-1 group-hover:text-[#165DFC]"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </div>
        </ScrollReveal>
      ) : (
        <>
          {/* 4-Tile KPI Strip */}
          <ScrollReveal delay={70}>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="nola-card p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                  {copy.kpiCompleted}
                </p>
                <p className="mt-1 text-2xl font-black text-[#0B1A33] tabular-nums">
                  {summary.completedChallenges}
                </p>
              </div>
              <div className="nola-card p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                  {copy.kpiAvgChallenge}
                </p>
                <p className="mt-1 text-2xl font-black text-[#165DFC] tabular-nums">
                  {summary.avgChallengeScore}%
                </p>
                <p className="mt-0.5 text-[11px] font-semibold text-[#64748B] tabular-nums">
                  {copy.kpiBestCaption.replace('{best}', String(summary.bestChallengeScore))}
                </p>
              </div>
              <div className="nola-card p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                  {copy.kpiSpeakingCount}
                </p>
                <p className="mt-1 text-2xl font-black text-[#0B1A33] tabular-nums">
                  {summary.speakingAttempts}
                </p>
              </div>
              <div className="nola-card p-4">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#64748B]">
                  {copy.kpiSpeakingAcc}
                </p>
                <p className="mt-1 text-2xl font-black text-[#FF6B1A] tabular-nums">
                  {summary.avgSpeakingAccuracy}%
                </p>
              </div>
            </div>
          </ScrollReveal>

          {/* Personal Pronunciation Focus Strip (conditional) */}
          {summary.topMissedWords.length > 0 && (
            <ScrollReveal delay={100}>
              <section className="nola-card border-[#FF6B1A]/30 bg-[#FFFDF9] p-5">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div className="min-w-0">
                    <h2 className="flex items-center gap-2 text-base font-extrabold text-[#0B1A33]">
                      <Target className="h-4 w-4 shrink-0 text-[#FF6B1A]" aria-hidden="true" />
                      <span>{copy.focusTitle}</span>
                    </h2>
                    <p className="mt-0.5 text-xs text-[#64748B]">{copy.focusSubtitle}</p>
                  </div>
                  <Link
                    href="/app/speaking"
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border-2 border-[#0B1A33] bg-[#FF6B1A] px-4 py-2 text-xs font-extrabold text-white shadow-[0_3px_0_#0B1A33] transition-transform hover:-translate-y-0.5 active:translate-y-0.5"
                  >
                    <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{copy.practiceNow}</span>
                  </Link>
                </div>

                <div className="mt-3.5 flex flex-wrap gap-2">
                  {summary.topMissedWords.slice(0, 8).map((item) => (
                    <span
                      key={item.word}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#E7DFD3] bg-[#FBF6EE] px-3 py-1 text-xs font-bold text-[#0B1A33]"
                    >
                      <span>{item.word}</span>
                      <span className="rounded-full bg-[#FFF3EB] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#B94100] tabular-nums">
                        {item.count}×
                      </span>
                    </span>
                  ))}
                </div>
              </section>
            </ScrollReveal>
          )}

          {/* Interactive Segmented Tabs (strict single-row grid on mobile -> zero wrap / zero sliding pill break) */}
          <div className="flex justify-start">
            <div
              ref={tabTrackRef}
              role="tablist"
              aria-label={messages.profile.title}
              className={`relative grid w-full items-center gap-1 rounded-2xl border border-[#E7DFD3] bg-[#F7F1E6] p-1 sm:inline-flex sm:w-auto sm:flex-nowrap sm:rounded-full ${
                tabItems.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
              }`}
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-xl bg-[#0B1A33] shadow-xs sm:rounded-full"
                style={{
                  width: tabPill.width,
                  transform: `translate3d(${tabPill.left}px, 0, 0)`,
                  opacity: tabPill.ready ? 1 : 0,
                  transition: tabPill.transition,
                }}
              />
              {tabItems.map((tab) => {
                const selected = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    data-slide-key={tab.key}
                    aria-selected={selected}
                    onClick={() => setActiveTab(tab.key)}
                    className={`relative z-10 inline-flex min-h-[44px] min-w-0 items-center justify-center whitespace-nowrap rounded-xl px-1.5 py-1.5 text-[11px] font-bold transition-colors sm:min-h-9 sm:rounded-full sm:px-4 sm:text-sm ${
                      selected
                        ? tabPill.ready
                          ? 'text-white'
                          : 'bg-[#0B1A33] text-white'
                        : 'text-[#4A5568] hover:text-[#0B1A33]'
                    }`}
                  >
                    <span className="truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Challenge & Speaking History */}
          {(activeTab === 'all' ||
            activeTab === 'challenges' ||
            activeTab === 'speaking') && (
            <div
              className={`grid gap-6 ${
                activeTab === 'all' ? 'md:grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {/* Challenge History */}
              {(activeTab === 'all' || activeTab === 'challenges') && (
                <section className="nola-card min-w-0 overflow-hidden p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="flex min-w-0 items-center gap-2 text-base font-extrabold text-[#0B1A33]">
                      <Trophy className="h-5 w-5 shrink-0 text-[#FF6B1A]" aria-hidden="true" />
                      <span className="truncate">{messages.profile.recentSubmissions}</span>
                    </h2>
                    <Link
                      href="/app/student/challenges"
                      className="inline-flex min-h-9 shrink-0 items-center whitespace-nowrap text-xs font-bold text-[#165DFC] hover:underline"
                    >
                      {messages.nav.challenges} →
                    </Link>
                  </div>

                  {submissions.length === 0 ? (
                    <div className="mt-4 rounded-2xl border border-dashed border-[#D5CBBF] bg-[#FBF6EE] p-5 text-center">
                      <p className="text-sm font-medium text-[#4A5568]">
                        {copy.noChallengeEmpty}
                      </p>
                      <Link
                        href="/app/student/challenges"
                        className="nola-btn-primary mt-3 min-h-[44px] text-xs"
                      >
                        <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{copy.startChallengeCta}</span>
                      </Link>
                    </div>
                  ) : (
                    <ul className="mt-3 divide-y divide-[#E7DFD3]">
                      {(activeTab === 'all' ? submissions.slice(0, 8) : submissions).map(
                        (sub) => {
                          const scoreRounded = Math.round(sub.score);
                          const diffLabel = getDifficultyLabel(sub.difficulty);
                          return (
                            <li
                              key={sub.id}
                              className="flex items-center justify-between gap-3 py-3 text-xs"
                            >
                              <div className="min-w-0 flex-1">
                                <Link
                                  href={`/app/student/challenges/${encodeURIComponent(sub.challengeId)}`}
                                  className="block truncate text-sm font-bold text-[#0B1A33] hover:text-[#165DFC] hover:underline"
                                >
                                  {sub.challengeTitle || sub.challengeId}
                                </Link>
                                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#64748B]">
                                  {sub.language && (
                                    <span className="rounded-md bg-[#EEF4FF] px-1.5 py-0.5 font-mono text-[10px] font-extrabold uppercase text-[#165DFC]">
                                      {sub.language}
                                    </span>
                                  )}
                                  {diffLabel && (
                                    <span className="rounded-md bg-[#F7F1E6] px-1.5 py-0.5 text-[10px] font-bold text-[#4A5568]">
                                      {diffLabel}
                                    </span>
                                  )}
                                  <span>
                                    {copy.attemptPrefix} #{sub.attemptNumber} •{' '}
                                    {new Date(sub.submittedAt).toLocaleDateString(locale)}
                                  </span>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-2 font-extrabold tabular-nums">
                                <span
                                  className={`rounded-full border px-2.5 py-0.5 ${getScoreBadgeClass(
                                    scoreRounded
                                  )}`}
                                >
                                  {scoreRounded}%
                                </span>
                                <span className="text-[#FF6B1A]">
                                  +{sub.pointsAwarded}
                                </span>
                              </div>
                            </li>
                          );
                        }
                      )}
                    </ul>
                  )}
                </section>
              )}

              {/* Speaking Practice History */}
              {(activeTab === 'all' || activeTab === 'speaking') && (
                <section className="nola-card min-w-0 overflow-hidden p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="flex min-w-0 items-center gap-2 text-base font-extrabold text-[#0B1A33]">
                      <Mic className="h-5 w-5 shrink-0 text-[#165DFC]" aria-hidden="true" />
                      <span className="truncate">{messages.profile.speakingHistory}</span>
                    </h2>
                    <Link
                      href="/app/speaking"
                      className="inline-flex min-h-9 shrink-0 items-center whitespace-nowrap text-xs font-bold text-[#165DFC] hover:underline"
                    >
                      {messages.nav.speaking} →
                    </Link>
                  </div>

                  {speakingSummary.recentAttempts.length === 0 ? (
                    <div className="mt-4 rounded-2xl border border-dashed border-[#D5CBBF] bg-[#FBF6EE] p-5 text-center">
                      <p className="text-sm font-medium text-[#4A5568]">
                        {copy.noSpeakingEmpty}
                      </p>
                      <Link
                        href="/app/speaking"
                        className="nola-btn-secondary mt-3 min-h-[44px] text-xs"
                      >
                        <Mic className="h-3.5 w-3.5 text-[#FF6B1A]" aria-hidden="true" />
                        <span>{copy.startSpeakingCta}</span>
                      </Link>
                    </div>
                  ) : (
                    <ul className="mt-3 divide-y divide-[#E7DFD3]">
                      {(activeTab === 'all'
                        ? speakingSummary.recentAttempts.slice(0, 8)
                        : speakingSummary.recentAttempts
                      ).map((att) => {
                        const accPct = Math.min(100, Math.max(0, Math.round(att.accuracy)));
                        return (
                          <li
                            key={att.id}
                            className="flex items-start justify-between gap-3 py-3 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-bold text-[#0B1A33]">
                                {att.targetSentence}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#64748B]">
                                <span className="rounded-md bg-[#FFF3EB] px-1.5 py-0.5 font-mono text-[10px] font-extrabold uppercase text-[#B94100]">
                                  {att.language}
                                </span>
                                <span>
                                  {new Date(att.createdAt).toLocaleDateString(locale)}
                                </span>
                              </div>
                              {att.wrongWords && att.wrongWords.length > 0 && (
                                <div className="mt-1.5 flex flex-wrap gap-1">
                                  {att.wrongWords.slice(0, 3).map((w, idx) => (
                                    <span
                                      key={`${att.id}-${w}-${idx}`}
                                      className="rounded-full border border-[#FF6B1A]/25 bg-[#FFF3EB] px-2 py-0.5 text-[10px] font-bold text-[#B94100]"
                                    >
                                      {w}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                            <span
                              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 font-extrabold tabular-nums ${getScoreBadgeClass(
                                accPct
                              )}`}
                            >
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              {accPct}%
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              )}
            </div>
          )}

          {/* OPTIONAL CLASS LEADERBOARD — ONLY shown when Teacher explicitly enables it! */}
          {showLeaderboard &&
            (activeTab === 'all' || activeTab === 'leaderboard') && (
              <section className="nola-card min-w-0 overflow-hidden p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-base font-extrabold text-[#0B1A33]">
                    <Award className="h-5 w-5 text-[#FF6B1A]" aria-hidden="true" />
                    <span>{messages.dashboard.leaderboardSectionTitle}</span>
                  </h2>
                  <span className="rounded-full bg-[#FBF6EE] px-3 py-1 text-xs font-bold text-[#4A5568]">
                    {student.className}
                  </span>
                </div>

                <ul className="mt-3 divide-y divide-[#E7DFD3]">
                  {leaderboard!.map((row) => {
                    const rankClass =
                      row.rank === 1
                        ? 'bg-[#FF6B1A] text-white'
                        : row.rank === 2
                          ? 'bg-[#0B1A33] text-white'
                          : row.rank === 3
                            ? 'bg-[#165DFC] text-white'
                            : 'bg-[#F7F1E6] text-[#0B1A33]';
                    return (
                      <li
                        key={`${row.rank}-${row.nickname}`}
                        className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm ${
                          row.isMe
                            ? 'bg-[#EEF4FF] font-extrabold'
                            : ''
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full font-mono text-xs font-extrabold tabular-nums ${rankClass}`}
                          >
                            #{row.rank}
                          </span>
                          <span className="inline-flex min-w-0 items-center gap-1.5 font-bold text-[#0B1A33]">
                            <User
                              className="h-3.5 w-3.5 shrink-0 text-[#165DFC]"
                              aria-hidden="true"
                            />
                            <span className="truncate">{row.nickname}</span>
                          </span>
                          {row.isMe && (
                            <span className="shrink-0 rounded-full bg-[#165DFC] px-2 py-0.5 text-[10px] font-extrabold text-white">
                              {copy.youBadge}
                            </span>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2 text-xs font-extrabold tabular-nums">
                          <span className="rounded-full border border-[#E7DFD3] bg-white px-2 py-0.5 text-[#0B1A33]">
                            Lv.{row.level}
                          </span>
                          <span className="text-[#FF6B1A]">
                            {row.totalPoints} {messages.profile.pointsUnit}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
        </>
      )}
    </div>
  );
}
