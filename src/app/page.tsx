'use client';

import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Globe2,
  Layers,
  Lock,
  Menu,
  Mic,
  QrCode,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { useI18n } from '@/components/I18nProvider';
import { useSlidingIndicator } from '@/components/MotionPrimitives';
import { useLandingGsap } from '@/components/LandingGsap';
import { NolaLogo } from '@/components/NolaLogo';
import { isSupportedLanguage, SUPPORTED_LANGUAGES } from '@/lib/i18n';

export default function HomePage() {
  const { lang, setLang, messages: m } = useI18n();
  const [scrolled, setScrolled] = useState(false);
  const [activeSection, setActiveSection] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeNode, setActiveNode] = useState<'water' | 'evap' | 'cond' | 'precip'>('water');
  const [boardTab, setBoardTab] = useState<'vocab' | 'sentence' | 'compare'>('vocab');
  const [quizChoice, setQuizChoice] = useState<number>(0);
  const [flippedLang, setFlippedLang] = useState<Record<string, boolean>>({});
  const pageRef = useRef<HTMLDivElement>(null);
  const sectionNavRef = useRef<HTMLDivElement>(null);
  const langNavRef = useRef<HTMLDivElement>(null);
  const scrollLockUntilRef = useRef(0);
  const lockedSectionRef = useRef<string | null>(null);

  useLandingGsap(pageRef, lang);

  const HERO_NODES = {
    water: { en: 'Water Cycle', de: 'Wasserkreislauf' },
    evap: { en: 'Evaporation', de: 'Verdunstung' },
    cond: { en: 'Condensation', de: 'Kondensation' },
    precip: { en: 'Precipitation', de: 'Niederschlag' },
  } as const;

  const sectionPill = useSlidingIndicator(sectionNavRef, activeSection, [lang]);
  const langPill = useSlidingIndicator(langNavRef, lang);

  const handleSectionNavClick = (
    e: ReactMouseEvent<HTMLAnchorElement>,
    href: string,
    closeMobile = false
  ) => {
    if (!href.startsWith('#')) return;
    e.preventDefault();
    if (closeMobile) setMobileMenuOpen(false);

    if (href === '#top') {
      lockedSectionRef.current = null;
      scrollLockUntilRef.current = Date.now() + 900;
      setActiveSection(null);
      window.history.replaceState(null, '', '#top');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const targetEl = document.getElementById(href.slice(1));
    if (!targetEl) return;

    lockedSectionRef.current = href;
    scrollLockUntilRef.current = Date.now() + 1100;
    setActiveSection(href);

    const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const top = Math.min(
      maxScroll,
      Math.max(0, targetEl.getBoundingClientRect().top + window.scrollY - 96)
    );
    window.history.replaceState(null, '', href);
    window.scrollTo({ top, behavior: 'smooth' });
  };

  const handleCardPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') return;
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const nx = Math.max(-1, Math.min(1, (x / rect.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, (y / rect.height) * 2 - 1));
    const power = Number(el.dataset.tiltPower || '6');
    el.style.setProperty('--rx', `${(-ny * power).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${(nx * power * 1.15).toFixed(2)}deg`);
    el.style.setProperty('--px', `${(nx * 10).toFixed(2)}px`);
    el.style.setProperty('--py', `${(ny * 10).toFixed(2)}px`);
    el.style.setProperty('--mx', `${((x / rect.width) * 100).toFixed(1)}%`);
    el.style.setProperty('--my', `${((y / rect.height) * 100).toFixed(1)}%`);
    el.dataset.tilting = 'true';
  };

  const handleCardPointerLeave = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--px', '0px');
    el.style.setProperty('--py', '0px');
    el.dataset.tilting = 'false';
  };

  useEffect(() => {
    const ids = ['cara-kerja', 'papan', 'fitur', 'bahasa', 'progres'];
    let rafId: number | null = null;

    const evaluateScroll = () => {
      rafId = null;
      setScrolled(window.scrollY > 12);

      if (Date.now() < scrollLockUntilRef.current) {
        const locked = lockedSectionRef.current;
        setActiveSection((prev) => (prev === locked ? prev : locked));
        return;
      }

      lockedSectionRef.current = null;
      if (window.scrollY < 200) {
        setActiveSection((prev) => (prev === null ? prev : null));
        return;
      }

      const atBottom =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 48;
      if (atBottom) {
        setActiveSection((prev) => (prev === '#progres' ? prev : '#progres'));
        return;
      }

      const triggerY = Math.min(240, window.innerHeight * 0.36);
      let current: string | null = null;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (!el) continue;
        if (el.getBoundingClientRect().top <= triggerY) {
          current = `#${id}`;
        }
      }
      setActiveSection((prev) => (prev === current ? prev : current));
    };

    const scheduleEvaluate = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(evaluateScroll);
    };

    const releaseClickLock = () => {
      if (scrollLockUntilRef.current !== 0) {
        scrollLockUntilRef.current = 0;
        lockedSectionRef.current = null;
      }
    };

    const onKeyScroll = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key)) {
        releaseClickLock();
      }
    };

    const onScrollEnd = () => {
      releaseClickLock();
      evaluateScroll();
    };

    evaluateScroll();
    window.addEventListener('scroll', scheduleEvaluate, { passive: true });
    window.addEventListener('wheel', releaseClickLock, { passive: true });
    window.addEventListener('touchstart', releaseClickLock, { passive: true });
    window.addEventListener('keydown', onKeyScroll);
    window.addEventListener('scrollend', onScrollEnd);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleEvaluate);
      window.removeEventListener('wheel', releaseClickLock);
      window.removeEventListener('touchstart', releaseClickLock);
      window.removeEventListener('keydown', onKeyScroll);
      window.removeEventListener('scrollend', onScrollEnd);
    };
  }, []);

  const copy = {
    id: {
      navHow: 'Cara kerja',
      navBoard: 'Papan',
      navFeatures: 'Fitur',
      navLang: 'Bahasa',
      navProgress: 'Progres',
      badge: 'Papan tulis pintar untuk kelas bahasa',
      heroAccent: 'Satu suara, papan langsung jadi.',
      seeHow: 'Lihat cara kerja',
      microNote: 'Tanpa instal · Masuk lewat QR · Suara tidak direkam',
      openAppCta: 'Buka Aplikasi',
      heroHint: 'Klik node atau kuis untuk simulasi',
      heroMockClass: 'Kelas 8B · Bahasa Inggris',
      heroLiveTrans: 'Terjemahan Langsung',
      heroSyncNote: 'Tersinkronisasi otomatis ke perangkat siswa < 1 detik.',
      quizHeader: 'KUIS · 2/5',
      quizQuestion: 'Proses air berubah menjadi uap disebut…',
      quizOptions: ['Evaporasi', 'Kondensasi', 'Presipitasi'],
      quizRight: 'Tepat! +100 poin ✓',
      quizTry: 'Coba pilih Evaporasi',
      ticker: [
        'Buat kartu kosakata tema makanan',
        'Bedah kalimat: Adik membaca buku',
        'Terjemahkan ke Bahasa Jerman',
        'Buat kuis dari papan sekarang',
      ],
      stats: [
        { val: '3', title: 'Bahasa aktif', sub: 'Indonesia, Inggris, Jerman', color: 'text-[#165DFC]' },
        { val: '<1', title: 'detik sinkronisasi', sub: 'Real-time ke layar siswa', color: 'text-[#FF6B1A]' },
        { val: '0', title: 'instalasi', sub: 'Langsung di browser & HP', color: 'text-[#165DFC]' },
        { val: '0', title: 'rekaman disimpan', sub: 'Audio diproses di perangkat', color: 'text-[#FF6B1A]' },
      ],
      s01Tag: '01 · CARA KERJA',
      s01TitleLead: 'Dari satu kalimat',
      s01TitleItalic: 'jadi satu kelas penuh.',
      s01Steps: [
        { title: '1. Ucapkan', desc: 'Guru menekan mikrofon atau mengetik perintah singkat di papan tulis.' },
        { title: '2. Susun', desc: 'AI membentuk kartu kosakata, bedah kalimat berwarna, atau perbandingan bahasa.' },
        { title: '3. Bagikan', desc: 'Siswa scan QR atau masukkan kode kelas tanpa perlu membuat akun email.' },
        { title: '4. Evaluasi', desc: 'Jalankan kuis live, latihan bicara, dan pantau progres siswa secara langsung.' },
      ],
      s02Tag: '02 · PAPAN LIVE',
      s02TitleLead: 'Satu papan.',
      s02TitleItalic: 'Semua terhubung.',
      s02Desc: 'Papan guru tersinkronisasi real-time ke seluruh perangkat siswa. Edit, terjemahkan, atau jadikan kuis hanya dengan satu klik.',
      s02Class: 'Kelas 10A · Bahasa Jerman & Inggris',
      s02Tabs: { vocab: 'Kartu Kosakata', sentence: 'Bedah Kalimat', compare: 'Perbandingan' },
      s02Tts: 'TTS Aktif',
      s02SentenceNote: 'Pola SPOK otomatis ditandai warna sesuai peran tata bahasa.',
      s02CompareId: 'Saya belajar bahasa setiap hari.',
      s02PanelTitle: 'Panel Kelas Live',
      s02PanelRows: [
        { label: 'Presensi Hadir', value: '24 / 25', color: 'text-[#165DFC]' },
        { label: 'Kuis Berjalan', value: '86% benar', color: 'text-[#FF6B1A]' },
        { label: 'Izin Edit Siswa', value: 'Terkendali', color: 'text-emerald-700' },
      ],
      s03Tag: '03 · FITUR',
      s03TitleLead: 'Semua yang dibutuhkan',
      s03TitleItalic: 'kelas bahasa.',
      s03VoiceHead: 'Perintah suara & edit instan',
      s03SyncHead: 'Pilih siswa & bagi kelompok adil',
      s03QuizTag: 'Kuis Papan Live',
      s03QuizHead: 'Kuis instan dari isi papan',
      s03QuizDesc: 'Pilihan ganda & isian rumpang, anti-duplikat jawaban, dan ringkasan persentase benar.',
      s03MadingHead: 'Arsip materi baca-saja',
      s03MadingDesc: 'Guru mempublikasikan materi terbaik ke mading digital agar siswa dapat mengulang kapan saja.',
      s03SpeakingHead: 'Koreksi per kata tanpa skor aksen',
      s03SpeakingDesc: 'Umpan balik jujur (benar, salah, terlewat) untuk ID, EN, dan DE tanpa menyimpan rekaman audio.',
      s04Tag: '04 · DUA MODE',
      s04TitleLead: 'Di dalam kelas.',
      s04TitleItalic: 'Di luar kelas.',
      s04LiveBadge: 'MODE KELAS (LIVE)',
      s04LiveHead: 'Sinkronisasi papan & interaksi langsung',
      s04LiveItems: [
        'Papan suara real-time & izin edit terkendali (1 siswa)',
        'Presensi QR tanpa email & roda putar',
        'Kuis live & terjemahan langsung di papan',
      ],
      s04SelfBadge: 'MODE MANDIRI',
      s04SelfHead: 'Belajar mandiri dengan challenge & kamus',
      s04SelfItems: [
        'Challenge pilihan ganda, isian rumpang, dan soal berbicara',
        m.landing.featureDictionaryDesc,
        'Poin & level pribadi siswa yang aman',
      ],
      s05Tag: '05 · TIGA BAHASA',
      s05TitleLead: 'Tiga bahasa.',
      s05TitleItalic: 'Satu papan.',
      s05Flip: 'Balik',
      s05Back: 'Kembali',
      s05FooterPill: 'Tersedia langsung di aplikasi NoLa',
      s05Cards: {
        id: {
          title: 'Struktur SPOK',
          desc: 'Bedah kalimat otomatis menandai Subjek, Predikat, Objek, dan Keterangan.',
          backTitle: 'Pola Kalimat Aktif (S-P-O-K)',
          backTags: ['S · Subjek', 'P · Predikat', 'O · Objek', 'K · Keterangan'],
          backTip: 'Cocok untuk latihan membaca nyaring & bedah teks di kelas.',
        },
        en: {
          title: 'SVO & Tenses',
          desc: 'Penandaan Subject, Verb, Object beserta contoh kalimat dan pelafalan TTS.',
          backTitle: 'Subject–Verb–Object & Tenses',
          backTags: ['S · Subject', 'V · Verb', 'O · Object', 'TTS · en-US'],
          backTip: 'Langsung terhubung ke latihan berbicara tanpa skor aksen.',
        },
        de: {
          title: 'V2 & Artikel der/die/das',
          desc: 'Akurat menjaga umlaut (ä, ö, ü) dan ß serta artikel kata benda Jerman.',
          backTitle: 'Aturan Verb-Zweit (V2) & Artikel',
          backTags: ['der (mask.)', 'die (fem.)', 'das (neut.)', 'ä · ö · ü · ß'],
          backTip: 'Kata kerja terkonjugasi selalu berada di posisi kedua kalimat.',
        },
      },
      s06Tag: '06 · PROGRES',
      s06TitleLead: 'Progres yang',
      s06TitleItalic: 'terlihat.',
      s06Desc: 'Dasbor guru merangkum rata-rata skor kelas, keaktifan siswa, serta kata-kata yang paling sering salah saat latihan berbicara.',
      s06Bullets: [
        'Grafik skor rata-rata per kelas',
        'Daftar kata yang perlu dilatih ulang',
        'Poin & level pribadi siswa (leaderboard opsional)',
      ],
      s06CardTitle: 'Ringkasan Kelas 10A',
      s06ActiveStudents: '24 Siswa Aktif',
      s06Stats: [
        { label: 'Rata-rata', value: '84%', color: 'text-[#0B1A33]', delay: 90 },
        { label: 'Challenge', value: '12', color: 'text-[#165DFC]', delay: 170 },
        { label: 'Latihan', value: '148', color: 'text-[#FF6B1A]', delay: 250 },
      ],
      s06WeekPrefix: 'Minggu',
      s07Tag: '07 · INKLUSIF & PRIVAT',
      s07TitleLead: 'Dibuat untuk',
      s07TitleItalic: 'kelas nyata.',
      s07Cards: [
        { title: 'Tanpa Email Siswa', desc: 'Siswa cukup memasukkan nama panggilan dan kode kelas.' },
        { title: 'Audio Tidak Disimpan', desc: 'Pengenalan suara berjalan di browser tanpa unggah rekaman.' },
        { title: m.nav.dictionary, desc: m.landing.featureDictionaryDesc },
        { title: 'Fallback Teks', desc: 'Tetap bisa digunakan lewat ketik manual jika mikrofon tidak tersedia.' },
      ],
      s08TitleLead: 'Mulai kelas pertamamu',
      s08TitleItalic: 'hari ini.',
      s08Desc: 'Masuk ke ruang belajar NoLa untuk mencoba papan tulis suara, kelas live, atau belajar mandiri.',
      footerTagline: 'Papan tulis pintar berbasis AI untuk pembelajaran Bahasa Indonesia, Inggris, dan Jerman.',
      footerSections: 'Bagian',
      footerAppInfo: 'Aplikasi & Info',
    },
    en: {
      navHow: 'How it works',
      navBoard: 'Board',
      navFeatures: 'Features',
      navLang: 'Languages',
      navProgress: 'Progress',
      badge: 'Smart whiteboard for language classes',
      heroAccent: 'One voice, instant whiteboard.',
      seeHow: 'See how it works',
      microNote: 'No install · Join via QR · Voice is never recorded',
      openAppCta: 'Open App',
      heroHint: 'Click any node or quiz to simulate',
      heroMockClass: 'Class 8B · English',
      heroLiveTrans: 'Live Translation',
      heroSyncNote: 'Auto-synced to student devices in < 1 second.',
      quizHeader: 'QUIZ · 2/5',
      quizQuestion: 'The process where water turns into vapor is called…',
      quizOptions: ['Evaporation', 'Condensation', 'Precipitation'],
      quizRight: 'Correct! +100 pts ✓',
      quizTry: 'Try selecting Evaporation',
      ticker: [
        'Create a food vocabulary card set',
        'Break down sentence: Adik membaca buku',
        'Translate into German',
        'Generate a quiz from the board now',
      ],
      stats: [
        { val: '3', title: 'Active languages', sub: 'Indonesian, English, German', color: 'text-[#165DFC]' },
        { val: '<1', title: 'sec sync', sub: 'Real-time to student screens', color: 'text-[#FF6B1A]' },
        { val: '0', title: 'installations', sub: 'Directly in browser & mobile', color: 'text-[#165DFC]' },
        { val: '0', title: 'recordings saved', sub: 'Audio processed on-device', color: 'text-[#FF6B1A]' },
      ],
      s01Tag: '01 · HOW IT WORKS',
      s01TitleLead: 'From one spoken line',
      s01TitleItalic: 'to a full classroom.',
      s01Steps: [
        { title: '1. Speak', desc: 'Teachers press the mic or type a short command on the whiteboard.' },
        { title: '2. Structure', desc: 'AI builds vocabulary cards, color-coded grammar breakdowns, or comparisons.' },
        { title: '3. Share', desc: 'Students scan a QR code or enter a class code—no email signup needed.' },
        { title: '4. Evaluate', desc: 'Run live quizzes, speaking drills, and track class progress in real time.' },
      ],
      s02Tag: '02 · LIVE BOARD',
      s02TitleLead: 'One board.',
      s02TitleItalic: 'Everyone connected.',
      s02Desc: 'The teacher board syncs live to every student device. Edit, translate, or turn into a quiz in one click.',
      s02Class: 'Class 10A · German & English',
      s02Tabs: { vocab: 'Vocabulary Card', sentence: 'Sentence Breakdown', compare: 'Comparison' },
      s02Tts: 'TTS Active',
      s02SentenceNote: 'Sentence roles are automatically color-coded by grammatical function.',
      s02CompareId: 'I study languages every day.',
      s02PanelTitle: 'Live Class Panel',
      s02PanelRows: [
        { label: 'Attendance', value: '24 / 25', color: 'text-[#165DFC]' },
        { label: 'Active Quiz', value: '86% correct', color: 'text-[#FF6B1A]' },
        { label: 'Student Edit Access', value: 'Controlled', color: 'text-emerald-700' },
      ],
      s03Tag: '03 · FEATURES',
      s03TitleLead: 'Everything a language',
      s03TitleItalic: 'class needs.',
      s03VoiceHead: 'Voice commands & instant edits',
      s03SyncHead: 'Pick students & split fair groups',
      s03QuizTag: 'Live Board Quiz',
      s03QuizHead: 'Instant quizzes from the board',
      s03QuizDesc: 'Multiple choice & fill-in-the-blank, anti-duplicate answers, and accuracy summaries.',
      s03MadingHead: 'Read-only material archive',
      s03MadingDesc: 'Teachers publish top lessons to the digital wall so students can review anytime.',
      s03SpeakingHead: 'Word-level feedback without accent scores',
      s03SpeakingDesc: 'Honest feedback (correct, wrong, missed) for ID, EN, and DE without storing audio.',
      s04Tag: '04 · TWO MODES',
      s04TitleLead: 'In the classroom.',
      s04TitleItalic: 'Outside the classroom.',
      s04LiveBadge: 'CLASSROOM MODE (LIVE)',
      s04LiveHead: 'Live board sync & real-time interaction',
      s04LiveItems: [
        'Real-time voice board & controlled edit permission (1 student)',
        'Email-free QR attendance & spinner wheel',
        'Live quizzes & instant on-board translation',
      ],
      s04SelfBadge: 'SELF-STUDY MODE',
      s04SelfHead: 'Self-paced learning with challenges & dictionary',
      s04SelfItems: [
        'Multiple choice, cloze, and speaking practice challenges',
        m.landing.featureDictionaryDesc,
        'Private student points & level progression',
      ],
      s05Tag: '05 · THREE LANGUAGES',
      s05TitleLead: 'Three languages.',
      s05TitleItalic: 'One board.',
      s05Flip: 'Flip',
      s05Back: 'Back',
      s05FooterPill: 'Available directly in the NoLa app',
      s05Cards: {
        id: {
          title: 'SPOK Structure',
          desc: 'Automatic breakdown highlighting Subject, Predicate, Object, and Adverbial.',
          backTitle: 'Active Sentence Pattern (S-P-O-K)',
          backTags: ['S · Subject', 'P · Predicate', 'O · Object', 'K · Adverbial'],
          backTip: 'Ideal for read-aloud practice & classroom text analysis.',
        },
        en: {
          title: 'SVO & Tenses',
          desc: 'Clear Subject, Verb, Object tagging with example sentences and TTS audio.',
          backTitle: 'Subject–Verb–Object & Tenses',
          backTags: ['S · Subject', 'V · Verb', 'O · Object', 'TTS · en-US'],
          backTip: 'Connects straight to speaking drills with zero accent bias.',
        },
        de: {
          title: 'V2 & der/die/das Articles',
          desc: 'Preserves umlauts (ä, ö, ü) and ß along with accurate German noun articles.',
          backTitle: 'Verb-Zweit (V2) Rule & Articles',
          backTags: ['der (masc.)', 'die (fem.)', 'das (neut.)', 'ä · ö · ü · ß'],
          backTip: 'Conjugated verbs stay anchored in the second sentence position.',
        },
      },
      s06Tag: '06 · PROGRESS',
      s06TitleLead: 'Progress you can',
      s06TitleItalic: 'actually see.',
      s06Desc: 'The teacher dashboard summarizes class averages, student engagement, and words missed most often during speaking practice.',
      s06Bullets: [
        'Average score trend charts per class',
        'List of words that need extra speaking practice',
        'Personal student points & levels (optional leaderboard)',
      ],
      s06CardTitle: 'Class 10A Summary',
      s06ActiveStudents: '24 Active Students',
      s06Stats: [
        { label: 'Average', value: '84%', color: 'text-[#0B1A33]', delay: 90 },
        { label: 'Challenges', value: '12', color: 'text-[#165DFC]', delay: 170 },
        { label: 'Drills', value: '148', color: 'text-[#FF6B1A]', delay: 250 },
      ],
      s06WeekPrefix: 'Week',
      s07Tag: '07 · INCLUSIVE & PRIVATE',
      s07TitleLead: 'Built for',
      s07TitleItalic: 'real classrooms.',
      s07Cards: [
        { title: 'No Student Emails', desc: 'Students only enter a nickname and class code to join.' },
        { title: 'Audio Never Stored', desc: 'Speech recognition runs in the browser without uploading recordings.' },
        { title: m.nav.dictionary, desc: m.landing.featureDictionaryDesc },
        { title: 'Text Fallback', desc: 'Works seamlessly via manual typing whenever a mic is unavailable.' },
      ],
      s08TitleLead: 'Launch your first class',
      s08TitleItalic: 'today.',
      s08Desc: 'Enter the NoLa workspace to try the voice whiteboard, live classroom mode, or self-study challenges.',
      footerTagline: 'AI-powered smart whiteboard for learning Indonesian, English, and German.',
      footerSections: 'Sections',
      footerAppInfo: 'App & Info',
    },
    de: {
      navHow: 'So geht’s',
      navBoard: 'Tafel',
      navFeatures: 'Funktionen',
      navLang: 'Sprachen',
      navProgress: 'Fortschritt',
      badge: 'Intelligente Tafel für den Sprachunterricht',
      heroAccent: 'Eine Stimme, sofortige Tafel.',
      seeHow: 'So funktioniert’s',
      microNote: 'Keine Installation · Per QR beitreten · Keine Audioaufnahme',
      openAppCta: 'App öffnen',
      heroHint: 'Knoten oder Quiz zum Testen anklicken',
      heroMockClass: 'Klasse 8B · Englisch',
      heroLiveTrans: 'Live-Übersetzung',
      heroSyncNote: 'Automatisch in < 1 Sekunde auf Schülergeräten.',
      quizHeader: 'QUIZ · 2/5',
      quizQuestion: 'Der Vorgang, bei dem Wasser zu Dampf wird, heißt…',
      quizOptions: ['Verdunstung', 'Kondensation', 'Niederschlag'],
      quizRight: 'Richtig! +100 Punkte ✓',
      quizTry: 'Wähle Verdunstung',
      ticker: [
        'Erstelle Vokabelkarten zum Thema Essen',
        'Satzanalyse: Adik membaca buku',
        'Ins Deutsche übersetzen',
        'Jetzt ein Quiz aus der Tafel erstellen',
      ],
      stats: [
        { val: '3', title: 'Aktive Sprachen', sub: 'Indonesisch, Englisch, Deutsch', color: 'text-[#165DFC]' },
        { val: '<1', title: 'Sek. Synchronisation', sub: 'Echtzeit auf Schülergeräten', color: 'text-[#FF6B1A]' },
        { val: '0', title: 'Installation', sub: 'Direkt im Browser & Mobilgerät', color: 'text-[#165DFC]' },
        { val: '0', title: 'Aufnahmen gespeichert', sub: 'Audio lokal im Browser verarbeitet', color: 'text-[#FF6B1A]' },
      ],
      s01Tag: '01 · SO GEHT’S',
      s01TitleLead: 'Von einem Satz',
      s01TitleItalic: 'zur ganzen Klasse.',
      s01Steps: [
        { title: '1. Sprechen', desc: 'Lehrkräfte drücken aufs Mikrofon oder tippen einen kurzen Befehl an die Tafel.' },
        { title: '2. Strukturieren', desc: 'KI erstellt Vokabelkarten, farbige Satzanalysen oder Sprachvergleiche.' },
        { title: '3. Teilen', desc: 'Schüler scannen den QR-Code oder geben den Klassencode ohne E-Mail ein.' },
        { title: '4. Auswerten', desc: 'Live-Quizze und Sprechübungen starten und den Lernstand direkt verfolgen.' },
      ],
      s02Tag: '02 · LIVE-TAFEL',
      s02TitleLead: 'Eine Tafel.',
      s02TitleItalic: 'Alle verbunden.',
      s02Desc: 'Die Lehrertafel synchronisiert sich live mit allen Schülergeräten. Bearbeiten, übersetzen oder mit einem Klick ein Quiz erstellen.',
      s02Class: 'Klasse 10A · Deutsch & Englisch',
      s02Tabs: { vocab: 'Vokabelkarte', sentence: 'Satzanalyse', compare: 'Vergleich' },
      s02Tts: 'TTS Aktiv',
      s02SentenceNote: 'Satzglieder werden automatisch nach ihrer grammatischen Rolle farblich markiert.',
      s02CompareId: 'Ich lerne jeden Tag Sprachen.',
      s02PanelTitle: 'Live-Klassenpanel',
      s02PanelRows: [
        { label: 'Anwesenheit', value: '24 / 25', color: 'text-[#165DFC]' },
        { label: 'Laufendes Quiz', value: '86% richtig', color: 'text-[#FF6B1A]' },
        { label: 'Bearbeitungsrecht', value: 'Kontrolliert', color: 'text-emerald-700' },
      ],
      s03Tag: '03 · FUNKTIONEN',
      s03TitleLead: 'Alles, was der',
      s03TitleItalic: 'Sprachunterricht braucht.',
      s03VoiceHead: 'Sprachbefehle & Sofortbearbeitung',
      s03SyncHead: 'Schüler wählen & faire Gruppen bilden',
      s03QuizTag: 'Live-Tafel-Quiz',
      s03QuizHead: 'Sofort-Quiz direkt aus der Tafel',
      s03QuizDesc: 'Multiple-Choice & Lückentexte ohne doppelte Antworten sowie direkte Trefferquoten.',
      s03MadingHead: 'Schreibgeschütztes Materialarchiv',
      s03MadingDesc: 'Lehrkräfte veröffentlichen Lernmaterialien an der digitalen Pinnwand zum jederzeitigen Wiederholen.',
      s03SpeakingHead: 'Wortgenaues Feedback ohne Akzent-Score',
      s03SpeakingDesc: 'Ehrliche Rückmeldung (richtig, falsch, ausgelassen) für ID, EN und DE ohne Audio-Upload.',
      s04Tag: '04 · ZWEI MODI',
      s04TitleLead: 'Im Klassenzimmer.',
      s04TitleItalic: 'Zu Hause.',
      s04LiveBadge: 'KLASSENMODUS (LIVE)',
      s04LiveHead: 'Live-Tafelsync & direkte Interaktion',
      s04LiveItems: [
        'Echtzeit-Sprachtafel & kontrolliertes Schreibrecht (1 Schüler)',
        'QR-Anwesenheit ohne E-Mail & Glücksrad',
        'Live-Quizze & direkte Übersetzung auf der Tafel',
      ],
      s04SelfBadge: 'SELBSTLERNMODUS',
      s04SelfHead: 'Selbstständig lernen mit Challenges & Wörterbuch',
      s04SelfItems: [
        'Multiple-Choice-, Lückentext- und Sprech-Challenges',
        m.landing.featureDictionaryDesc,
        'Geschützte Punkte & persönliche Level für Lernende',
      ],
      s05Tag: '05 · DREI SPRACHEN',
      s05TitleLead: 'Drei Sprachen.',
      s05TitleItalic: 'Eine Tafel.',
      s05Flip: 'Drehen',
      s05Back: 'Zurück',
      s05FooterPill: 'Direkt in der NoLa-App verfügbar',
      s05Cards: {
        id: {
          title: 'SPOK-Struktur',
          desc: 'Automatische Analyse markiert Subjekt, Prädikat, Objekt und Adverbiale.',
          backTitle: 'Aktives Satzmuster (S-P-O-K)',
          backTags: ['S · Subjekt', 'P · Prädikat', 'O · Objekt', 'K · Adverbiale'],
          backTip: 'Ideal für lautes Lesen und Textanalyse im Unterricht.',
        },
        en: {
          title: 'SVO & Zeitformen',
          desc: 'Markierung von Subject, Verb und Object mit Beispielsätzen und TTS-Ausgabe.',
          backTitle: 'Subject–Verb–Object & Tenses',
          backTags: ['S · Subject', 'V · Verb', 'O · Object', 'TTS · en-US'],
          backTip: 'Direkt mit der Sprechübung ohne Akzentbewertung verknüpft.',
        },
        de: {
          title: 'V2 & Artikel der/die/das',
          desc: 'Bewahrt präzise Umlaute (ä, ö, ü) und ß sowie deutsche Artikel.',
          backTitle: 'Verb-Zweit-Regel (V2) & Artikel',
          backTags: ['der (mask.)', 'die (fem.)', 'das (neut.)', 'ä · ö · ü · ß'],
          backTip: 'Das konjugierte Verb steht immer an zweiter Satzposition.',
        },
      },
      s06Tag: '06 · FORTSCHRITT',
      s06TitleLead: 'Fortschritt, der',
      s06TitleItalic: 'sichtbar wird.',
      s06Desc: 'Das Lehrer-Dashboard fasst Klassendurchschnitte, Aktivität sowie Wörter zusammen, die beim Sprechen am häufigsten geübt werden müssen.',
      s06Bullets: [
        'Durchschnittliche Punktekurven pro Klasse',
        'Wortliste für gezieltes Wiederholungstraining',
        'Persönliche Punkte & Level (Bestenliste optional)',
      ],
      s06CardTitle: 'Übersicht Klasse 10A',
      s06ActiveStudents: '24 Aktive Schüler',
      s06Stats: [
        { label: 'Schnitt', value: '84%', color: 'text-[#0B1A33]', delay: 90 },
        { label: 'Challenges', value: '12', color: 'text-[#165DFC]', delay: 170 },
        { label: 'Übungen', value: '148', color: 'text-[#FF6B1A]', delay: 250 },
      ],
      s06WeekPrefix: 'Woche',
      s07Tag: '07 · INKLUSIV & PRIVAT',
      s07TitleLead: 'Gemacht für',
      s07TitleItalic: 'echte Klassen.',
      s07Cards: [
        { title: 'Ohne Schüler-E-Mail', desc: 'Lernende geben einfach Spitznamen und Klassencode ein.' },
        { title: 'Kein Audio gespeichert', desc: 'Spracherkennung läuft lokal im Browser ohne Audio-Upload.' },
        { title: m.nav.dictionary, desc: m.landing.featureDictionaryDesc },
        { title: 'Text-Fallback', desc: 'Funktioniert nahtlos per Tastatureingabe, falls kein Mikrofon verfügbar ist.' },
      ],
      s08TitleLead: 'Starte deine erste Klasse',
      s08TitleItalic: 'noch heute.',
      s08Desc: 'Öffne den NoLa-Lernbereich für Sprachtafel, Live-Unterricht oder eigenständiges Üben.',
      footerTagline: 'KI-gestützte intelligente Tafel zum Lernen von Indonesisch, Englisch und Deutsch.',
      footerSections: 'Bereiche',
      footerAppInfo: 'App & Info',
    },
  }[lang];

  const sectionLinks = [
    { href: '#cara-kerja', label: copy.navHow },
    { href: '#papan', label: copy.navBoard },
    { href: '#fitur', label: copy.navFeatures },
    { href: '#bahasa', label: copy.navLang },
    { href: '#progres', label: copy.navProgress },
  ];

  return (
    <div id="top" ref={pageRef} className="min-h-dvh overflow-x-clip text-[#0B1A33]">
      {/* GSAP Scroll Progress Bar */}
      <div
        aria-hidden="true"
        data-gsap-progress
        className="no-print pointer-events-none fixed left-0 top-0 z-50 h-[3px] w-full origin-left scale-x-0 bg-gradient-to-r from-[#FF6B1A] via-[#165DFC] to-[#FF6B1A]"
      />
      {/* 1. DEDICATED LANDING NAVBAR (Intro links + Language + 1 Single Core App CTA) */}
      <header
        className={`no-print pointer-events-none sticky z-40 px-4 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-8 ${
          scrolled ? 'top-2.5' : 'top-4'
        }`}
      >
        <div
          className={`pointer-events-auto mx-auto flex max-w-6xl items-center justify-between gap-3 rounded-full border px-4 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] sm:px-6 ${
            scrolled
              ? 'min-h-[60px] border-[#D5CBBF] bg-white/98 py-2 shadow-[0_14px_38px_rgba(11,26,51,0.12)] backdrop-blur-lg'
              : 'min-h-[66px] border-[#E7DFD3] bg-white/95 py-2.5 shadow-[0_8px_30px_rgba(11,26,51,0.06)] backdrop-blur-md'
          }`}
        >
          <a
            href="#top"
            onClick={(e) => handleSectionNavClick(e, '#top')}
            className="shrink-0"
          >
            <NolaLogo />
          </a>

          <nav
            aria-label="Navigasi Landing Page"
            className="hidden items-center lg:flex"
          >
            <div ref={sectionNavRef} className="relative flex items-center gap-1">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-0 bottom-0 left-0 rounded-full bg-[#0B1A33] shadow-xs"
                style={{
                  width: sectionPill.width,
                  transform: `translate3d(${sectionPill.left}px, 0, 0)`,
                  opacity: sectionPill.ready ? 1 : 0,
                  transition: sectionPill.transition,
                }}
              />
              {sectionLinks.map((item) => {
                const active = activeSection === item.href;
                return (
                  <a
                    key={item.href}
                    href={item.href}
                    data-slide-key={item.href}
                    onClick={(e) => handleSectionNavClick(e, item.href)}
                    className={`relative z-10 whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors duration-200 ${
                      active
                        ? sectionPill.ready
                          ? 'text-white'
                          : 'bg-[#0B1A33] text-white'
                        : 'text-[#4A5568] hover:text-[#0B1A33]'
                    }`}
                  >
                    {item.label}
                  </a>
                );
              })}
            </div>
          </nav>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {/* Language Switcher — sliding pill */}
            <div
              ref={langNavRef}
              role="group"
              aria-label={m.nav.languageSwitcher}
              className="relative hidden items-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] p-0.5 sm:inline-flex"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-0.5 bottom-0.5 left-0 rounded-full bg-[#0B1A33] shadow-xs"
                style={{
                  width: langPill.width,
                  transform: `translate3d(${langPill.left}px, 0, 0)`,
                  opacity: langPill.ready ? 1 : 0,
                  transition: langPill.transition,
                }}
              />
              {SUPPORTED_LANGUAGES.map(({ code, nativeLabel }) => {
                const active = lang === code;
                return (
                  <button
                    key={code}
                    type="button"
                    data-slide-key={code}
                    aria-pressed={active}
                    aria-label={`${m.nav.languageSwitcher}: ${nativeLabel}`}
                    onClick={() => {
                      if (isSupportedLanguage(code)) setLang(code);
                    }}
                    className={`relative z-10 rounded-full px-2.5 py-1 text-xs font-bold uppercase transition-colors duration-200 ${
                      active
                        ? langPill.ready
                          ? 'text-white'
                          : 'bg-[#0B1A33] text-white'
                        : 'text-[#5A6577] hover:text-[#0B1A33]'
                    }`}
                  >
                    {code}
                  </button>
                );
              })}
            </div>

            {/* Single Entry CTA to Core App */}
            <Link
              href="/app"
              className="inline-flex h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-[#F25C05] px-3 text-[11px] font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_4px_12px_rgba(242,92,5,0.25)] transition-all duration-150 hover:bg-[#E05200] active:scale-[0.98] sm:gap-1.5 sm:px-5 sm:text-sm"
            >
              <span>{copy.openAppCta}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((open) => !open)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? m.common.close : 'Menu'}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] text-[#0B1A33] lg:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Drawer */}
        {mobileMenuOpen && (
          <div className="nola-dropdown-in pointer-events-auto mx-auto mt-2 max-w-6xl rounded-3xl border border-[#E7DFD3] bg-white p-4 shadow-xl lg:hidden">
            <nav className="grid grid-cols-2 gap-2 text-sm font-semibold">
              {sectionLinks.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={(e) => handleSectionNavClick(e, item.href, true)}
                  className="rounded-xl border border-[#E7DFD3] bg-[#FBF6EE] px-3 py-2.5 text-[#0B1A33]"
                >
                  {item.label}
                </a>
              ))}
            </nav>

            <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#E7DFD3] pt-3">
              <div className="inline-flex items-center rounded-full border border-[#E7DFD3] bg-[#F7F1E6] p-0.5">
                {SUPPORTED_LANGUAGES.map(({ code }) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => {
                      if (isSupportedLanguage(code)) setLang(code);
                    }}
                    className={`rounded-full px-2.5 py-1 text-xs font-bold uppercase ${
                      lang === code ? 'bg-[#0B1A33] text-white' : 'text-[#5A6577]'
                    }`}
                  >
                    {code}
                  </button>
                ))}
              </div>

              <Link
                href="/app"
                onClick={() => setMobileMenuOpen(false)}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#F25C05] px-4 py-2 text-xs font-bold text-white"
              >
                <span>{copy.openAppCta}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}
      </header>

      <main>
        {/* 2. HERO */}
        <section data-gsap-hero className="mx-auto max-w-6xl px-4 pb-14 pt-10 sm:px-8 sm:pt-14 lg:pb-20 lg:pt-16">
          <div className="grid items-center gap-12 lg:grid-cols-[1.02fr_1fr]">
            <div data-gsap-hero-text>
              <div
                data-gsap-hero-badge
                className="inline-flex items-center gap-2 rounded-full border border-[#E7DFD3] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#4A5568] shadow-xs"
              >
                <span className="h-2 w-2 rounded-full bg-[#FF6B1A]" />
                {copy.badge}
              </div>

              <h1 className="mt-6 font-sans text-5xl font-black leading-[1.02] tracking-tight sm:text-6xl lg:text-[4.5rem]">
                <span className="block overflow-hidden pb-1">
                  <span data-gsap-hero-word className="block text-[#0B1A33] will-change-transform">
                    Bicara.
                  </span>
                </span>
                <span className="block overflow-hidden pb-1">
                  <span data-gsap-hero-word className="block text-[#FF6B1A] will-change-transform">
                    Speak.
                  </span>
                </span>
                <span className="block overflow-hidden pb-1">
                  <span data-gsap-hero-word className="block text-[#165DFC] will-change-transform">
                    Sprich.
                  </span>
                </span>
              </h1>

              <p
                data-gsap-hero-copy
                className="mt-4 font-serif text-2xl italic text-[#0B1A33]/90 sm:text-3xl"
              >
                {copy.heroAccent}
              </p>

              <p
                data-gsap-hero-copy
                className="mt-4 max-w-lg text-base leading-relaxed text-[#4A5568] sm:text-lg"
              >
                {m.landing.heroSubtitle}
              </p>

              {/* Single Primary Action to Core App + Quiet Section Anchor */}
              <div
                data-gsap-hero-copy
                className="mt-8 flex flex-wrap items-center gap-5"
              >
                <Link
                  href="/app"
                  className="nola-btn-primary group !px-8 !py-4 !text-base"
                >
                  <span>{m.landing.openApp}</span>
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1" />
                </Link>
                <a
                  href="#cara-kerja"
                  onClick={(e) => handleSectionNavClick(e, '#cara-kerja')}
                  className="text-sm font-semibold text-[#4A5568] underline decoration-[#D5CBBF] underline-offset-4 transition-colors hover:text-[#0B1A33] hover:decoration-[#0B1A33]"
                >
                  {copy.seeHow}
                </a>
              </div>

              <p
                data-gsap-hero-copy
                className="mt-5 text-xs font-medium text-[#64748B]"
              >
                {copy.microNote}
              </p>
            </div>

            {/* Hero Visual Showcase — Zero Overlap, Fully Interactive */}
            <div data-gsap-hero-stage className="relative mx-auto w-full max-w-[540px] will-change-transform">
              <div className="relative overflow-hidden rounded-[2rem] bg-[#165DFC] p-5 text-white shadow-[0_24px_60px_rgba(22,93,252,0.28)] sm:p-6">
                {/* Ambient floating glow orb inside stage */}
                <div
                  aria-hidden="true"
                  data-gsap-orb
                  className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-[#FF6B1A]/25 blur-2xl"
                />

                {/* Stage Top Header + Floating Sparkles Icon safely inside bounds */}
                <div className="relative z-10 mb-3 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-blue-50 backdrop-blur-xs">
                    <Sparkles className="h-3.5 w-3.5 text-[#FFD1B3]" />
                    {copy.heroHint}
                  </span>
                  <span
                    data-gsap-spark
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FF6B1A] text-white shadow-md"
                  >
                    <Sparkles className="h-5 w-5" />
                  </span>
                </div>

                {/* Interactive Board Mock */}
                <div className="relative z-10 rounded-2xl bg-white p-4 text-[#0B1A33] shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-[#FF6B1A]" />
                      <span className="h-2.5 w-2.5 rounded-full bg-[#FACC15]" />
                      <span className="h-2.5 w-2.5 rounded-full bg-[#22C55E]" />
                    </div>
                    <span className="text-xs font-semibold text-slate-500">
                      {copy.heroMockClass}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                      <span className="relative flex h-2 w-2">
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                      </span>
                      LIVE
                    </span>
                  </div>

                  <div className="mt-3.5 grid grid-cols-1 gap-2 rounded-xl bg-[#F8FAFC] p-3 min-[420px]:grid-cols-2 sm:gap-2.5 sm:p-3.5">
                    {(
                      [
                        { id: 'evap', label: 'Evaporation', dot: 'bg-[#165DFC]' },
                        { id: 'cond', label: 'Condensation', dot: 'bg-[#FF6B1A]' },
                      ] as const
                    ).map((node) => {
                      const active = activeNode === node.id;
                      return (
                        <button
                          key={node.id}
                          type="button"
                          data-gsap-hero-node
                          onClick={() => setActiveNode(node.id)}
                          className={`flex min-w-0 items-center rounded-xl border px-2.5 py-2 text-left text-[11px] font-semibold leading-tight transition-all duration-200 sm:px-3 sm:text-xs ${
                            active
                              ? 'border-[#165DFC] bg-blue-50 text-[#165DFC] shadow-xs -translate-y-0.5'
                              : 'border-slate-200 bg-white text-[#0B1A33] hover:-translate-y-0.5 hover:border-slate-300'
                          }`}
                        >
                          <span className={`mr-1.5 inline-block h-2 w-2 shrink-0 rounded-full ${node.dot}`} />
                          <span className="break-words">{node.label}</span>
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      data-gsap-hero-node
                      onClick={() => setActiveNode('water')}
                      className={`mx-auto rounded-xl px-5 py-2.5 text-sm font-bold text-white shadow-sm transition-all duration-200 min-[420px]:col-span-2 ${
                        activeNode === 'water'
                          ? 'bg-[#0B1A33] ring-4 ring-[#165DFC]/20'
                          : 'bg-[#0B1A33]/90 hover:bg-[#0B1A33]'
                      }`}
                    >
                      Water Cycle
                    </button>

                    <div data-gsap-hero-node className="inline-flex min-w-0 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-bold leading-tight text-[#165DFC] transition-all duration-200">
                      <span className="shrink-0 rounded bg-[#165DFC] px-1 py-0.5 text-[9px] text-white">
                        DE
                      </span>
                      <span className="min-w-0 break-words">{HERO_NODES[activeNode].de}</span>
                    </div>

                    <button
                      type="button"
                      data-gsap-hero-node
                      onClick={() => setActiveNode('precip')}
                      className={`flex items-center rounded-xl border px-2.5 py-2 text-left text-[11px] font-semibold leading-tight transition-all duration-200 sm:px-3 sm:text-xs ${
                        activeNode === 'precip'
                          ? 'border-emerald-500 bg-emerald-50 text-emerald-800 shadow-xs -translate-y-0.5'
                          : 'border-slate-200 bg-white text-[#0B1A33] hover:-translate-y-0.5 hover:border-slate-300'
                      }`}
                    >
                      <span className="mr-1.5 inline-block h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                      <span className="break-words">Precipitation</span>
                    </button>
                  </div>
                </div>

                {/* Bottom Row inside Stage: Live Translation Summary + Interactive Phone Quiz (Zero Overlap!) */}
                <div className="relative z-10 mt-4 grid gap-3 sm:grid-cols-[1fr_220px] sm:items-stretch">
                  <div className="flex flex-col justify-between rounded-2xl bg-white/12 p-4 text-white ring-1 ring-white/20 backdrop-blur-xs">
                    <div>
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-100">
                        <Mic className="h-3.5 w-3.5 text-[#FFD1B3]" />
                        {copy.heroLiveTrans}
                      </span>
                      <p className="mt-2 text-base font-extrabold leading-snug text-white">
                        {HERO_NODES[activeNode].en}
                      </p>
                      <p className="mt-0.5 font-serif text-lg italic text-[#FFD1B3]">
                        → {HERO_NODES[activeNode].de}
                      </p>
                    </div>
                    <p className="mt-3 text-[11px] leading-relaxed text-blue-100/90">
                      {copy.heroSyncNote}
                    </p>
                  </div>

                  <div data-gsap-hero-quiz className="rounded-2xl border-4 border-[#0B1A33] bg-white p-3.5 text-[#0B1A33] shadow-2xl">
                    <div className="flex items-center justify-between text-[10px] font-bold text-slate-500">
                      <span>{copy.quizHeader}</span>
                      <span className="rounded bg-orange-100 px-1.5 py-0.5 text-[#FF6B1A]">
                        0:18
                      </span>
                    </div>
                    <p className="mt-2 text-xs font-bold leading-snug">
                      {copy.quizQuestion}
                    </p>
                    <div className="mt-2.5 space-y-1.5 text-[11px] font-semibold">
                      {copy.quizOptions.map((option, optionIdx) => {
                        const selected = quizChoice === optionIdx;
                        return (
                          <button
                            key={option}
                            type="button"
                            onClick={() => setQuizChoice(optionIdx)}
                            className={`w-full rounded-lg border px-2.5 py-1.5 text-left transition-all duration-150 ${
                              selected
                                ? 'border-[#165DFC] bg-blue-50 text-[#165DFC] shadow-2xs'
                                : 'border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                            }`}
                          >
                            {option}
                          </button>
                        );
                      })}
                    </div>
                    <div
                      className={`mt-3 rounded-full py-1.5 text-center text-[11px] font-bold text-white transition-colors ${
                        quizChoice === 0 ? 'bg-emerald-600' : 'bg-[#FF6B1A]'
                      }`}
                    >
                      {quizChoice === 0 ? copy.quizRight : copy.quizTry}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. COMMAND TICKER */}
        <section className="overflow-hidden border-y border-[#1E293B] bg-[#0B1A33] py-4 text-white">
          <div className="nola-ticker-track items-center gap-10 text-xs font-semibold sm:text-sm">
            {[0, 1].map((dup) => (
              <div key={dup} className="flex shrink-0 items-center gap-10 pr-10">
                {copy.ticker.map((item, idx) => (
                  <span key={`${dup}-${idx}`} className="inline-flex items-center gap-2 text-slate-200">
                    <Mic className={`h-4 w-4 ${idx % 2 === 0 ? 'text-[#FF6B1A]' : 'text-[#165DFC]'}`} />
                    &ldquo;{item}&rdquo;
                  </span>
                ))}
              </div>
            ))}
          </div>
        </section>

        {/* 4. STATS */}
        <section className="mx-auto max-w-6xl px-4 py-10 sm:px-8">
          <div
            data-gsap-stats
            className="nola-card grid grid-cols-2 divide-y divide-[#E7DFD3]/70 bg-white/95 p-6 backdrop-blur-xs sm:grid-cols-4 sm:divide-x sm:divide-y-0 sm:p-8"
          >
            {copy.stats.map((st, idx) => {
              const numericTarget = st.val.startsWith('<') ? 1 : Number(st.val);
              const prefix = st.val.startsWith('<') ? '<' : '';
              return (
                <div key={st.title} data-gsap-stat-item className="px-2 py-2 sm:px-5 sm:py-0">
                  <p
                    className={`font-sans text-4xl font-black sm:text-5xl ${st.color}`}
                    {...(idx === 0 || idx === 1
                      ? {
                          'data-gsap-count': String(numericTarget),
                          'data-prefix': prefix,
                        }
                      : {})}
                  >
                    {st.val}
                  </p>
                  <p className="mt-1.5 text-sm font-bold text-[#0B1A33]">{st.title}</p>
                  <p className="text-xs text-[#64748B]">{st.sub}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* 5. 01 CARA KERJA */}
        <section id="cara-kerja" className="mx-auto max-w-6xl px-4 py-12 sm:px-8 lg:py-16">
          <div data-gsap-heading>
            <p className="text-xs font-bold uppercase tracking-widest text-[#165DFC]">
              {copy.s01Tag}
            </p>
            <h2 className="mt-2 font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
              {copy.s01TitleLead}{' '}
              <span className="font-serif font-normal italic text-[#0B1A33]">
                {copy.s01TitleItalic}
              </span>
            </h2>
          </div>

          <div data-gsap-steps className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: Mic,
                title: copy.s01Steps[0].title,
                desc: copy.s01Steps[0].desc,
                iconColor: 'text-[#FF6B1A]',
                bgHover: 'group-hover:bg-[#FFF3EB]',
              },
              {
                icon: Sparkles,
                title: copy.s01Steps[1].title,
                desc: copy.s01Steps[1].desc,
                iconColor: 'text-[#165DFC]',
                bgHover: 'group-hover:bg-[#EEF4FF]',
              },
              {
                icon: QrCode,
                title: copy.s01Steps[2].title,
                desc: copy.s01Steps[2].desc,
                iconColor: 'text-[#0B1A33]',
                bgHover: 'group-hover:bg-[#EEF4FF]',
              },
              {
                icon: Award,
                title: copy.s01Steps[3].title,
                desc: copy.s01Steps[3].desc,
                iconColor: 'text-[#FF6B1A]',
                bgHover: 'group-hover:bg-[#FFF3EB]',
              },
            ].map(({ icon: Icon, title, desc, iconColor, bgHover }) => (
              <div key={title} data-gsap-step className="h-full">
                <div
                  className="nola-tilt-scene h-full"
                  onPointerMove={handleCardPointerMove}
                  onPointerLeave={handleCardPointerLeave}
                >
                  <div className="nola-tilt-layer">
                    <div className="nola-tilt-surface nola-card group flex h-full flex-col p-6 hover:border-[#165DFC]/45">
                      <div
                        aria-hidden="true"
                        className="nola-tilt-glare pointer-events-none absolute inset-0 rounded-[var(--nola-radius-lg)]"
                      />
                      <div
                        className={`nola-depth-sm flex h-24 items-center justify-center rounded-xl bg-[#FBF6EE] transition-colors ${bgHover}`}
                      >
                        <Icon
                          className={`h-9 w-9 ${iconColor} transition-transform duration-200 group-hover:scale-110`}
                        />
                      </div>
                      <h3 className="mt-5 text-lg font-bold text-[#0B1A33]">
                        {title}
                      </h3>
                      <p className="mt-1.5 text-sm leading-relaxed text-[#4A5568]">
                        {desc}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 6. 02 PAPAN */}
        <section id="papan" className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
          <div
            data-gsap-board-showcase
            className="rounded-[2.25rem] bg-[#165DFC] px-6 py-12 text-white shadow-[0_24px_60px_rgba(22,93,252,0.22)] sm:px-12 sm:py-16"
          >
            <p className="text-xs font-bold uppercase tracking-widest text-blue-200">
              {copy.s02Tag}
            </p>
            <h2 className="mt-2 font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
              {copy.s02TitleLead}{' '}
              <span className="font-serif font-normal italic">{copy.s02TitleItalic}</span>
            </h2>
            <p className="mt-3 max-w-2xl text-sm text-blue-100 sm:text-base">
              {copy.s02Desc}
            </p>

            <div
              data-gsap-board-inner
              className="mt-8 min-w-0 overflow-hidden rounded-2xl bg-white p-4 text-[#0B1A33] shadow-2xl sm:p-6"
            >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <NolaLogo />
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">
                    <span>{copy.s02Class}</span>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      LIVE
                    </span>
                  </div>
                </div>

                <div className="mt-5 grid min-w-0 gap-5 lg:grid-cols-[1.5fr_1fr]">
                  <div className="min-w-0 rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 sm:p-5">
                    {/* Interactive Board Mode Tabs */}
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex max-w-full flex-wrap gap-1 rounded-2xl border border-slate-200 bg-white p-1 sm:inline-flex sm:flex-nowrap sm:rounded-full sm:p-0.5">
                        {(
                          [
                            { id: 'vocab', label: copy.s02Tabs.vocab },
                            { id: 'sentence', label: copy.s02Tabs.sentence },
                            { id: 'compare', label: copy.s02Tabs.compare },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setBoardTab(tab.id)}
                            className={`rounded-full px-3 py-1 text-[11px] font-bold transition-colors ${
                              boardTab === tab.id
                                ? 'bg-[#0B1A33] text-white'
                                : 'text-slate-500 hover:text-[#0B1A33]'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                        <Volume2 className="h-3.5 w-3.5" /> {copy.s02Tts}
                      </span>
                    </div>

                    {boardTab === 'vocab' && (
                      <div key="vocab" className="nola-page-enter">
                        <p lang="de" className="font-sans text-2xl font-extrabold text-[#0B1A33]">
                          Heute lerne ich <span className="text-[#FF6B1A]">Deutsch.</span>
                        </p>
                        <p className="mt-1 text-sm text-slate-600">{m.landing.boardTranslation}</p>
                        <div className="mt-4 flex flex-wrap gap-3 border-t border-slate-200 pt-3 text-xs">
                          <div>
                            <span className="text-slate-400">{m.landing.boardArticle}: </span>
                            <strong lang="de" className="font-sans text-sm font-extrabold text-[#0B1A33]">
                              die
                            </strong>
                          </div>
                          <div>
                            <span className="text-slate-400">{m.landing.boardWord}: </span>
                            <strong lang="de" className="font-sans text-sm font-extrabold text-[#0B1A33]">
                              Sprache
                            </strong>
                          </div>
                        </div>
                      </div>
                    )}

                    {boardTab === 'sentence' && (
                      <div key="sentence" className="nola-page-enter space-y-3">
                        <div className="flex flex-wrap gap-2 text-sm font-bold">
                          <span className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-blue-900">
                            <span className="mr-1 text-[10px] text-blue-600">S</span> Adik
                          </span>
                          <span className="rounded-lg border border-orange-200 bg-orange-50 px-2.5 py-1 text-orange-900">
                            <span className="mr-1 text-[10px] text-orange-600">P</span> membaca
                          </span>
                          <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-900">
                            <span className="mr-1 text-[10px] text-emerald-600">O</span> buku
                          </span>
                          <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-slate-700">
                            <span className="mr-1 text-[10px] text-slate-400">K</span> di perpustakaan
                          </span>
                        </div>
                        <p className="text-xs text-slate-500">
                          {copy.s02SentenceNote}
                        </p>
                      </div>
                    )}

                    {boardTab === 'compare' && (
                      <div key="compare" className="nola-page-enter grid gap-2.5 sm:grid-cols-2">
                        <div className="rounded-xl border border-slate-200 bg-white p-3">
                          <span className="text-[10px] font-bold uppercase text-[#FF6B1A]">{lang.toUpperCase()}</span>
                          <p className="mt-1 text-sm font-bold text-[#0B1A33]">
                            {copy.s02CompareId}
                          </p>
                        </div>
                        <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3">
                          <span className="text-[10px] font-bold uppercase text-[#165DFC]">DE (V2)</span>
                          <p lang="de" className="mt-1 text-sm font-bold text-[#0B1A33]">
                            Jeden Tag <span className="text-[#165DFC]">lerne</span> ich Sprachen.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      {copy.s02PanelTitle}
                    </p>
                    <div className="mt-3 space-y-2.5 text-sm">
                      {copy.s02PanelRows.map((row) => (
                        <div key={row.label} className="flex items-center justify-between rounded-lg bg-[#FBF6EE] px-3 py-2">
                          <span className="font-semibold">{row.label}</span>
                          <span className={`font-bold ${row.color}`}>{row.value}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
        </section>

        {/* 7. 03 FITUR */}
        <section id="fitur" className="mx-auto max-w-6xl px-4 py-14 sm:px-8 lg:py-20">
          <div data-gsap-heading>
            <p className="text-xs font-bold uppercase tracking-widest text-[#165DFC]">
              {copy.s03Tag}
            </p>
            <h2 className="mt-2 font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
              {copy.s03TitleLead}{' '}
              <span className="font-serif font-normal italic">{copy.s03TitleItalic}</span>
            </h2>
          </div>

          <div data-gsap-bento className="mt-10 grid gap-5 lg:grid-cols-6">
            <div
              data-gsap-bento-card
              className="nola-tilt-scene h-full lg:col-span-3"
              data-tilt-power="8"
              onPointerMove={handleCardPointerMove}
              onPointerLeave={handleCardPointerLeave}
            >
              <div className="nola-tilt-layer">
                <div className="nola-tilt-surface nola-card flex h-full flex-col p-6 hover:border-[#165DFC]/45">
                  <div
                    aria-hidden="true"
                    className="nola-tilt-glare pointer-events-none absolute inset-0 rounded-[var(--nola-radius-lg)]"
                  />
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-[#165DFC]">
                    <Mic className="h-4 w-4" /> {m.landing.featureWhiteboardTitle}
                  </span>
                  <h3 className="mt-2 text-xl font-bold">
                    {copy.s03VoiceHead}
                  </h3>
                  <p className="mt-1.5 text-sm text-[#4A5568]">
                    {m.landing.featureWhiteboardDesc}
                  </p>
                </div>
              </div>
            </div>

            <div
              data-gsap-bento-card
              className="nola-tilt-scene h-full lg:col-span-3"
              data-tilt-power="5"
              onPointerMove={handleCardPointerMove}
              onPointerLeave={handleCardPointerLeave}
            >
              <div className="nola-tilt-layer">
                <div className="nola-tilt-surface flex h-full flex-col rounded-3xl border border-white/15 bg-[#165DFC] p-6 text-white shadow-md sm:p-7">
                  <div
                    aria-hidden="true"
                    className="nola-tilt-glare-dark pointer-events-none absolute inset-0 rounded-3xl"
                  />
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-blue-200">
                    <Users className="h-4 w-4" /> {m.landing.featureSyncTitle}
                  </span>
                  <h3 className="mt-2 text-xl font-bold">
                    {copy.s03SyncHead}
                  </h3>
                  <p className="mt-1.5 text-sm text-blue-100">
                    {m.landing.featureSyncDesc}
                  </p>
                </div>
              </div>
            </div>

            <div
              data-gsap-bento-card
              className="nola-tilt-scene h-full lg:col-span-2"
              data-tilt-power="6"
              onPointerMove={handleCardPointerMove}
              onPointerLeave={handleCardPointerLeave}
            >
              <div className="nola-tilt-layer">
                <div className="nola-tilt-surface flex h-full flex-col rounded-3xl border border-white/15 bg-[#FF6B1A] p-6 text-white shadow-md sm:p-7">
                  <div
                    aria-hidden="true"
                    className="nola-tilt-glare-dark pointer-events-none absolute inset-0 rounded-3xl"
                  />
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-orange-100">
                    <Layers className="h-4 w-4" /> {copy.s03QuizTag}
                  </span>
                  <h3 className="mt-2 text-xl font-bold">
                    {copy.s03QuizHead}
                  </h3>
                  <p className="mt-1.5 text-sm text-orange-50">
                    {copy.s03QuizDesc}
                  </p>
                </div>
              </div>
            </div>

            <div
              data-gsap-bento-card
              className="nola-tilt-scene h-full lg:col-span-2"
              data-tilt-power="6"
              onPointerMove={handleCardPointerMove}
              onPointerLeave={handleCardPointerLeave}
            >
              <div className="nola-tilt-layer">
                <div className="nola-tilt-surface flex h-full flex-col rounded-3xl border border-white/10 bg-[#0B1A33] p-6 text-white shadow-md sm:p-7">
                  <div
                    aria-hidden="true"
                    className="nola-tilt-glare-dark pointer-events-none absolute inset-0 rounded-3xl"
                  />
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-slate-300">
                    <BookOpen className="h-4 w-4" /> {m.nav.mading}
                  </span>
                  <h3 className="mt-2 text-xl font-bold">{copy.s03MadingHead}</h3>
                  <p className="mt-1.5 text-sm text-slate-300">
                    {copy.s03MadingDesc}
                  </p>
                </div>
              </div>
            </div>

            <div
              data-gsap-bento-card
              className="nola-tilt-scene h-full lg:col-span-2"
              data-tilt-power="6"
              onPointerMove={handleCardPointerMove}
              onPointerLeave={handleCardPointerLeave}
            >
              <div className="nola-tilt-layer">
                <div className="nola-tilt-surface nola-card flex h-full flex-col p-6 hover:border-[#165DFC]/45 sm:p-7">
                  <div
                    aria-hidden="true"
                    className="nola-tilt-glare pointer-events-none absolute inset-0 rounded-[var(--nola-radius-lg)]"
                  />
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase text-[#FF6B1A]">
                    <Volume2 className="h-4 w-4" /> {m.nav.speaking}
                  </span>
                  <h3 className="mt-2 text-xl font-bold">
                    {copy.s03SpeakingHead}
                  </h3>
                  <p className="mt-1.5 text-sm text-[#4A5568]">
                    {copy.s03SpeakingDesc}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 8. 04 DUA MODE */}
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-8">
          <div data-gsap-heading>
            <p className="text-xs font-bold uppercase tracking-widest text-[#165DFC]">
              {copy.s04Tag}
            </p>
            <h2 className="mt-2 font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
              {copy.s04TitleLead}{' '}
              <span className="font-serif font-normal italic">{copy.s04TitleItalic}</span>
            </h2>
          </div>

          <div data-gsap-modes className="mt-10 grid gap-6 lg:grid-cols-2">
            <div data-gsap-mode="left" className="h-full">
              <div
                className="nola-tilt-scene h-full"
                data-tilt-power="4.5"
                onPointerMove={handleCardPointerMove}
                onPointerLeave={handleCardPointerLeave}
              >
                <div className="nola-tilt-layer">
                  <div className="nola-tilt-surface flex h-full flex-col justify-between rounded-3xl border border-white/15 bg-[#165DFC] p-8 text-white shadow-lg">
                    <div
                      aria-hidden="true"
                      className="nola-tilt-glare-dark pointer-events-none absolute inset-0 rounded-3xl"
                    />
                    <div>
                      <span className="inline-block rounded-full bg-white/20 px-3 py-1 text-xs font-bold">
                        {copy.s04LiveBadge}
                      </span>
                      <h3 className="mt-4 text-2xl font-extrabold">
                        {copy.s04LiveHead}
                      </h3>
                      <ul className="mt-4 space-y-2.5 text-sm text-blue-100">
                        {copy.s04LiveItems.map((item) => (
                          <li key={item} className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-white" />
                            {item}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div data-gsap-mode="right" className="h-full">
              <div
                className="nola-tilt-scene h-full"
                data-tilt-power="4.5"
                onPointerMove={handleCardPointerMove}
                onPointerLeave={handleCardPointerLeave}
              >
                <div className="nola-tilt-layer">
                  <div className="nola-tilt-surface flex h-full flex-col justify-between rounded-3xl border border-white/15 bg-[#FF6B1A] p-8 text-white shadow-lg">
                    <div
                      aria-hidden="true"
                      className="nola-tilt-glare-dark pointer-events-none absolute inset-0 rounded-3xl"
                    />
                    <div>
                      <span className="inline-block rounded-full bg-white/20 px-3 py-1 text-xs font-bold">
                        {copy.s04SelfBadge}
                      </span>
                      <h3 className="mt-4 text-2xl font-extrabold">
                        {copy.s04SelfHead}
                      </h3>
                      <ul className="mt-4 space-y-2.5 text-sm text-orange-50">
                        {copy.s04SelfItems.map((item) => (
                          <li key={item} className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-white" />
                            {item}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 9. 05 TIGA BAHASA (3D Flip Cards) */}
        <section id="bahasa" className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
          <div
            data-gsap-lang-stage
            className="rounded-[2.25rem] bg-[#0B1A33] px-6 py-12 text-white shadow-xl sm:px-12 sm:py-16"
          >
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-[#FF6B1A]">
                    {copy.s05Tag}
                  </p>
                  <h2 className="mt-2 font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
                    {copy.s05TitleLead}{' '}
                    <span className="font-serif font-normal italic">{copy.s05TitleItalic}</span>
                  </h2>
                </div>
                <span className="inline-flex items-center gap-2 rounded-full border border-white/20 px-4 py-2 text-xs font-semibold text-slate-200">
                  <Globe2 className="h-4 w-4 text-[#FF6B1A]" />
                  ID · EN · DE
                </span>
              </div>

              <div className="mt-10 grid gap-5 lg:grid-cols-3">
                {[
                  {
                    key: 'id',
                    badge: 'Bahasa Indonesia',
                    badgeClass: 'bg-[#FFF3EB] text-[#FF6B1A]',
                    title: copy.s05Cards.id.title,
                    desc: copy.s05Cards.id.desc,
                    frontSentence: (
                      <>
                        <span className="text-blue-300">Adik</span>{' '}
                        <span className="text-orange-300">membaca</span>{' '}
                        <span className="text-emerald-300">buku</span> di perpustakaan.
                      </>
                    ),
                    backTitle: copy.s05Cards.id.backTitle,
                    backTags: copy.s05Cards.id.backTags,
                    backTip: copy.s05Cards.id.backTip,
                  },
                  {
                    key: 'en',
                    badge: 'English',
                    badgeClass: 'bg-[#EEF4FF] text-[#165DFC]',
                    title: copy.s05Cards.en.title,
                    desc: copy.s05Cards.en.desc,
                    frontSentence: (
                      <>
                        <span className="text-blue-300">She</span>{' '}
                        <span className="text-orange-300">reads</span>{' '}
                        <span className="text-emerald-300">a book</span> every morning.
                      </>
                    ),
                    backTitle: copy.s05Cards.en.backTitle,
                    backTags: copy.s05Cards.en.backTags,
                    backTip: copy.s05Cards.en.backTip,
                  },
                  {
                    key: 'de',
                    badge: 'Deutsch',
                    badgeClass: 'bg-slate-100 text-[#0B1A33]',
                    title: copy.s05Cards.de.title,
                    desc: copy.s05Cards.de.desc,
                    frontSentence: (
                      <>
                        <span className="text-blue-300">Heute</span>{' '}
                        <span className="text-orange-300">lerne</span> ich{' '}
                        <span className="text-emerald-300">Deutsch</span>.
                      </>
                    ),
                    backTitle: copy.s05Cards.de.backTitle,
                    backTags: copy.s05Cards.de.backTags,
                    backTip: copy.s05Cards.de.backTip,
                  },
                ].map((card) => {
                  const isFlipped = Boolean(flippedLang[card.key]);
                  return (
                    <div
                      key={card.key}
                      data-gsap-flip-slot
                      className="nola-flip-scene h-full cursor-pointer select-none"
                      onPointerMove={handleCardPointerMove}
                      onPointerLeave={handleCardPointerLeave}
                      onClick={() =>
                        setFlippedLang((prev) => ({ ...prev, [card.key]: !prev[card.key] }))
                      }
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setFlippedLang((prev) => ({ ...prev, [card.key]: !prev[card.key] }));
                        }
                      }}
                      aria-label={`${card.badge} — ${card.title}`}
                    >
                      <div className="nola-tilt-layer">
                        <div
                          className="nola-flip-card"
                          data-flipped={isFlipped ? 'true' : 'false'}
                        >
                          <div className="nola-flip-face flex flex-col rounded-2xl border border-[#0B1A33]/10 bg-white p-6 text-[#0B1A33]">
                            <div
                              aria-hidden="true"
                              className="nola-tilt-glare pointer-events-none absolute inset-0 rounded-2xl"
                            />
                            <div className="nola-depth-sm flex items-center justify-between gap-2">
                              <span
                                className={`rounded-full px-3 py-1 text-xs font-bold ${card.badgeClass}`}
                              >
                                {card.badge}
                              </span>
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B]">
                                <RotateCw className="h-3 w-3" />
                                {copy.s05Flip}
                              </span>
                            </div>
                            <h3 className="mt-3 text-lg font-extrabold">{card.title}</h3>
                            <p className="mt-1.5 mb-5 text-sm leading-relaxed text-[#4A5568]">
                              {card.desc}
                            </p>
                            <div className="nola-depth-md mt-auto rounded-xl bg-[#0B1A33] p-3.5 text-xs font-medium text-white shadow-[0_10px_20px_rgba(11,26,51,0.2)]">
                              {card.frontSentence}
                            </div>
                          </div>

                          <div className="nola-flip-face nola-flip-back flex flex-col justify-between gap-4 rounded-2xl border border-white/15 bg-[#12294D] p-6 text-white">
                            <div
                              aria-hidden="true"
                              className="nola-tilt-glare-dark pointer-events-none absolute inset-0 rounded-2xl"
                            />
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold text-white">
                                  {card.badge}
                                </span>
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-200">
                                  <RotateCw className="h-3 w-3" />
                                  {copy.s05Back}
                                </span>
                              </div>
                              <h3 className="mt-3 text-lg font-extrabold text-white">
                                {card.backTitle}
                              </h3>
                              <div className="mt-3 flex flex-wrap gap-1.5">
                                {card.backTags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-blue-100"
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                              <p className="mt-3 text-xs leading-relaxed text-slate-300">
                                {card.backTip}
                              </p>
                            </div>

                            <div className="nola-depth-md rounded-xl bg-white/10 px-4 py-2.5 text-center text-xs font-semibold text-blue-100">
                              {copy.s05FooterPill}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
        </section>

        {/* 10. 06 PROGRES */}
        <section id="progres" className="mx-auto max-w-6xl px-4 py-14 sm:px-8 lg:py-20">
          <div className="grid items-center gap-10 lg:grid-cols-2">
            <div data-gsap-heading>
              <p className="text-xs font-bold uppercase tracking-widest text-[#165DFC]">
                {copy.s06Tag}
              </p>
              <h2 className="mt-2 font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
                {copy.s06TitleLead}{' '}
                <span className="font-serif font-normal italic">{copy.s06TitleItalic}</span>
              </h2>
              <p className="mt-4 text-base leading-relaxed text-[#4A5568]">
                {copy.s06Desc}
              </p>
              <div className="mt-6 space-y-2.5 text-sm font-semibold text-[#0B1A33]">
                {copy.s06Bullets.map((bullet) => (
                  <p key={bullet} className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#165DFC]" />
                    {bullet}
                  </p>
                ))}
              </div>
            </div>

            <div data-gsap-progress-card className="nola-card p-6">
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <span className="text-sm font-bold text-[#0B1A33]">{copy.s06CardTitle}</span>
                <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-bold text-[#165DFC]">
                  {copy.s06ActiveStudents}
                </span>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-3">
                {copy.s06Stats.map((stat) => {
                  const hasPercent = stat.value.endsWith('%');
                  const num = Number(stat.value.replace(/[^0-9]/g, ''));
                  return (
                    <div
                      key={stat.label}
                      className="rounded-xl bg-[#FBF6EE] p-3.5"
                    >
                      <p className="text-[11px] font-medium text-slate-500">{stat.label}</p>
                      <p
                        className={`text-xl font-black ${stat.color}`}
                        data-gsap-count={String(num)}
                        data-suffix={hasPercent ? '%' : ''}
                      >
                        {stat.value}
                      </p>
                    </div>
                  );
                })}
              </div>
              <div className="mt-5 flex h-32 items-end gap-2 rounded-xl bg-[#F8FAFC] px-4 pb-3 pt-6">
                {[48, 62, 58, 76, 72, 84, 88].map((h, idx) => (
                  <div
                    key={idx}
                    className="group relative flex h-full flex-1 items-end"
                  >
                    <span className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 rounded bg-[#0B1A33] px-1.5 py-0.5 text-[10px] font-bold text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100">
                      {h}%
                    </span>
                    <div
                      data-gsap-bar
                      style={{ height: `${h}%` }}
                      title={`${copy.s06WeekPrefix} ${idx + 1}: ${h}%`}
                      className={`w-full origin-bottom rounded-t-md transition-opacity group-hover:opacity-85 ${
                        idx === 6 ? 'bg-[#FF6B1A]' : 'bg-[#165DFC]'
                      }`}
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 11. 07 INKLUSIF DAN PRIVAT */}
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-8">
          <div data-gsap-heading>
            <p className="text-xs font-bold uppercase tracking-widest text-[#165DFC]">
              {copy.s07Tag}
            </p>
            <h2 className="mt-2 font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
              {copy.s07TitleLead}{' '}
              <span className="font-serif font-normal italic">{copy.s07TitleItalic}</span>
            </h2>
          </div>

          <div data-gsap-trust className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: ShieldCheck, color: 'text-[#165DFC]', ...copy.s07Cards[0] },
              { icon: Lock, color: 'text-[#FF6B1A]', ...copy.s07Cards[1] },
              { icon: BookOpen, color: 'text-[#165DFC]', ...copy.s07Cards[2] },
              { icon: Mic, color: 'text-[#FF6B1A]', ...copy.s07Cards[3] },
            ].map(({ icon: Icon, color, title, desc }) => (
              <div key={title} data-gsap-trust-card className="nola-card-interactive h-full p-5 sm:p-6">
                <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FBF6EE]">
                  <Icon className={`h-5 w-5 ${color}`} />
                </div>
                <h3 className="mt-3.5 text-base font-bold text-[#0B1A33]">{title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#4A5568]">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 12. 08 CTA (Single Clear Entry to Core App) */}
        <section className="mx-auto max-w-6xl px-4 py-12 sm:px-8">
          <div
            data-gsap-cta
            className="flex flex-col items-center justify-between gap-8 rounded-[2.25rem] bg-[#165DFC] px-8 py-12 text-white shadow-[0_24px_60px_rgba(22,93,252,0.25)] lg:flex-row lg:px-14"
          >
            <div className="max-w-xl">
              <h2 className="font-sans text-3xl font-black tracking-tight sm:text-4xl lg:text-5xl">
                {copy.s08TitleLead}{' '}
                <span className="font-serif font-normal italic">{copy.s08TitleItalic}</span>
              </h2>
              <p className="mt-3 text-sm text-blue-100 sm:text-base">
                {copy.s08Desc}
              </p>
              <div className="mt-7">
                <Link
                  href="/app"
                  className="inline-flex items-center gap-2 rounded-full bg-white px-7 py-3.5 text-sm font-bold text-[#165DFC] shadow-md transition-all duration-200 hover:-translate-y-0.5 hover:bg-blue-50 hover:shadow-lg"
                >
                  <span>{m.landing.openApp}</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>

            <div
              data-gsap-qr
              className="flex flex-col items-center rounded-2xl bg-white p-5 text-[#0B1A33] shadow-2xl"
            >
              <QrCode className="h-28 w-28 text-[#0B1A33]" strokeWidth={1.5} />
              <span className="mt-2 rounded-full bg-[#FBF6EE] px-3 py-1 text-xs font-black tracking-widest text-[#0B1A33]">
                NOLA26
              </span>
            </div>
          </div>
        </section>
      </main>

      {/* 13. FOOTER */}
      <footer className="no-print mt-10 bg-[#0B1A33] text-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-8">
          <div className="flex flex-col justify-between gap-8 sm:flex-row sm:items-start">
            <div className="max-w-sm">
              <NolaLogo light />
              <p className="mt-4 text-xs leading-relaxed text-slate-400">
                {copy.footerTagline}
              </p>
            </div>

            <div className="flex flex-wrap gap-8 text-sm text-slate-200">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  {copy.footerSections}
                </p>
                <ul className="mt-3 space-y-2">
                  {sectionLinks.map((item) => (
                    <li key={item.href}>
                      <a
                        href={item.href}
                        onClick={(e) => handleSectionNavClick(e, item.href)}
                        className="hover:text-white"
                      >
                        {item.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  {copy.footerAppInfo}
                </p>
                <ul className="mt-3 space-y-2">
                  <li>
                    <Link href="/app" className="font-semibold text-[#FF6B1A] hover:underline">
                      {copy.openAppCta}
                    </Link>
                  </li>
                  <li>
                    <Link href="/app/privacy" className="hover:text-white">
                      {m.nav.privacy}
                    </Link>
                  </li>
                  <li>
                    <Link href="/app/credits" className="hover:text-white">
                      {m.nav.credits}
                    </Link>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <p
            data-gsap-watermark
            className="mt-12 select-none text-center font-sans text-3xl font-black tracking-tight text-white/10 will-change-transform sm:text-6xl"
          >
            Bicara. Speak. Sprich.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6 text-xs text-slate-400">
            <p>© {new Date().getFullYear()} NoLa — Interactive Language Whiteboard</p>
            <p>ID · EN · DE</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
