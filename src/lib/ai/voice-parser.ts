import crypto from 'node:crypto';
import type { BoardElement, BoardElementType, LanguageCode, VocabCardItem } from '@/types';
import { detectLanguage } from '@/lib/ai/translator';
import {
  analyzeSentenceStructure,
  buildLanguageCompareContent,
  buildLanguageCompareTemplate,
  buildSentenceAnalysisTemplate,
  buildVocabCardTemplate,
  extractSpeakingCandidatesFromElement,
  lookupVocabCardsFromDictionary,
} from '@/lib/ai/language-elements';

export type VoiceCommandIntent =
  | 'concept_map'
  | 'vocabulary_list'
  | 'vocab_card'
  | 'sentence_analysis'
  | 'language_compare'
  | 'table'
  | 'create_quiz'
  | 'text';

export interface VoiceCommandResult {
  ok: boolean;
  intent: VoiceCommandIntent;
  elements: BoardElement[];
  fallbackTemplate?: BoardElement;
  quizCount?: number;
  quizTopic?: string;
  language: LanguageCode;
  source: 'fast-path' | 'llm' | 'fallback';
  message?: string;
  error?: string;
  canUseManual?: boolean;
}

export interface InterpretVoiceOptions {
  language?: LanguageCode;
  existingElements?: BoardElement[];
  simulateFailure?: boolean;
  preferLlm?: boolean;
}

interface ConceptNode {
  id: string;
  label: string;
  description: string;
  color?: string;
}

interface VocabEntry {
  id: string;
  en: string;
  de: string;
  article?: 'der' | 'die' | 'das';
  exampleId: string;
  exampleEn: string;
  exampleDe: string;
}

const NUMBER_WORDS: Record<string, number> = {
  // Indonesian
  satu: 1,
  dua: 2,
  tiga: 3,
  empat: 4,
  lima: 5,
  enam: 6,
  tujuh: 7,
  delapan: 8,
  sembilan: 9,
  sepuluh: 10,
  // English
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  // German
  eins: 1,
  ein: 1,
  eine: 1,
  zwei: 2,
  drei: 3,
  vier: 4,
  fünf: 5,
  fuenf: 5,
  sechs: 6,
  sieben: 7,
  acht: 8,
  neun: 9,
  zehn: 10,
};

const NODE_COLORS = ['#e0ecff', '#fff0e5', '#fee2e2', '#e0f2fe', '#ffedd5'];

const VOCAB_BANKS: Record<string, VocabEntry[]> = {
  food: [
    {
      id: 'Apel',
      en: 'Apple',
      de: 'der Apfel',
      article: 'der',
      exampleId: 'Saya makan sebuah apel setiap pagi.',
      exampleEn: 'I eat an apple every morning.',
      exampleDe: 'Ich esse jeden Morgen einen Apfel.',
    },
    {
      id: 'Keju',
      en: 'Cheese',
      de: 'der Käse',
      article: 'der',
      exampleId: 'Roti dengan keju sangat lezat.',
      exampleEn: 'Bread with cheese is very delicious.',
      exampleDe: 'Brot mit Käse schmeckt sehr lecker.',
    },
    {
      id: 'Roti',
      en: 'Bread',
      de: 'das Brot',
      article: 'das',
      exampleId: 'Kami membeli roti segar untuk sarapan.',
      exampleEn: 'We buy fresh bread for breakfast.',
      exampleDe: 'Wir kaufen frisches Brot zum Frühstück.',
    },
    {
      id: 'Sayuran',
      en: 'Vegetables',
      de: 'das Gemüse',
      article: 'das',
      exampleId: 'Makan sayuran baik untuk kesehatan.',
      exampleEn: 'Eating vegetables is good for health.',
      exampleDe: 'Das Gemüse ist frisch und gesund.',
    },
    {
      id: 'Air',
      en: 'Water',
      de: 'das Wasser',
      article: 'das',
      exampleId: 'Tolong berikan saya segelas air.',
      exampleEn: 'Please give me a glass of water.',
      exampleDe: 'Ich möchte bitte ein Glas Wasser trinken.',
    },
    {
      id: 'Susu',
      en: 'Milk',
      de: 'die Milch',
      article: 'die',
      exampleId: 'Anak-anak minum susu di pagi hari.',
      exampleEn: 'Children drink milk in the morning.',
      exampleDe: 'Die Milch steht kalt im Kühlschrank.',
    },
    {
      id: 'Kopi',
      en: 'Coffee',
      de: 'der Kaffee',
      article: 'der',
      exampleId: 'Guru minum kopi sebelum kelas dimulai.',
      exampleEn: 'The teacher drinks coffee before class starts.',
      exampleDe: 'Der Kaffee ist noch sehr heiß.',
    },
    {
      id: 'Sup',
      en: 'Soup',
      de: 'die Suppe',
      article: 'die',
      exampleId: 'Sup hangat cocok dimakan saat hujan.',
      exampleEn: 'Warm soup is great to eat when it rains.',
      exampleDe: 'Die Suppe ist heute besonders süß und warm.',
    },
    {
      id: 'Buah-buahan',
      en: 'Fruit',
      de: 'das Obst',
      article: 'das',
      exampleId: 'Kami membawa buah-buahan ke sekolah.',
      exampleEn: 'We bring fruit to school.',
      exampleDe: 'Ich kaufe Äpfel und anderes Obst auf dem Markt.',
    },
    {
      id: 'Kue',
      en: 'Cake',
      de: 'der Kuchen',
      article: 'der',
      exampleId: 'Kue ini rasanya sangat manis.',
      exampleEn: 'This cake tastes very sweet.',
      exampleDe: 'Der Kuchen ist sehr süß und lecker.',
    },
  ],
  school: [
    {
      id: 'Sekolah',
      en: 'School',
      de: 'die Schule',
      article: 'die',
      exampleId: 'Sekolah kami mulai pukul tujuh pagi.',
      exampleEn: 'Our school starts at seven in the morning.',
      exampleDe: 'Die Schule beginnt jeden Tag um sieben Uhr.',
    },
    {
      id: 'Buku',
      en: 'Book',
      de: 'das Buch',
      article: 'das',
      exampleId: 'Tolong buka buku halaman sepuluh.',
      exampleEn: 'Please open the book to page ten.',
      exampleDe: 'Bitte öffne das Buch auf Seite zehn.',
    },
    {
      id: 'Papan tulis',
      en: 'Whiteboard',
      de: 'die Tafel',
      article: 'die',
      exampleId: 'Guru menulis contoh kalimat di papan tulis.',
      exampleEn: 'The teacher writes example sentences on the whiteboard.',
      exampleDe: 'Der Lehrer schreibt neue Wörter an die Tafel.',
    },
    {
      id: 'Siswa',
      en: 'Student',
      de: 'der Schüler',
      article: 'der',
      exampleId: 'Siswa berlatih membaca dengan suara lantang.',
      exampleEn: 'The student practices reading aloud.',
      exampleDe: 'Der Schüler übt jeden Tag die deutsche Sprache.',
    },
    {
      id: 'Kamus',
      en: 'Dictionary',
      de: 'das Wörterbuch',
      article: 'das',
      exampleId: 'Kita mencari arti kata di dalam kamus.',
      exampleEn: 'We look up word meanings in the dictionary.',
      exampleDe: 'Das Wörterbuch hilft beim Lernen neuer Begriffe.',
    },
    {
      id: 'Guru',
      en: 'Teacher',
      de: 'der Lehrer',
      article: 'der',
      exampleId: 'Guru menjelaskan materi siklus air.',
      exampleEn: 'The teacher explains the water cycle topic.',
      exampleDe: 'Der Lehrer erklärt die Grammatik sehr deutlich.',
    },
    {
      id: 'Pulpen',
      en: 'Pen',
      de: 'der Stift',
      article: 'der',
      exampleId: 'Saya menulis catatan dengan pulpen biru.',
      exampleEn: 'I write notes with a blue pen.',
      exampleDe: 'Ich schreibe meine Notizen mit einem blauen Stift.',
    },
    {
      id: 'Buku catatan',
      en: 'Notebook',
      de: 'das Heft',
      article: 'das',
      exampleId: 'Setiap siswa membawa buku catatan.',
      exampleEn: 'Every student brings a notebook.',
      exampleDe: 'Mein Heft liegt ordentlich auf dem Tisch.',
    },
    {
      id: 'Ujian',
      en: 'Exam',
      de: 'die Prüfung',
      article: 'die',
      exampleId: 'Kami belajar bersama sebelum ujian.',
      exampleEn: 'We study together before the exam.',
      exampleDe: 'Wir üben fleißig für die Prüfung nächste Woche.',
    },
    {
      id: 'Pekerjaan rumah',
      en: 'Homework',
      de: 'die Hausaufgabe',
      article: 'die',
      exampleId: 'Siswa mengumpulkan pekerjaan rumah tepat waktu.',
      exampleEn: 'Students submit their homework on time.',
      exampleDe: 'Die Hausaufgabe ist heute einfach und klar.',
    },
  ],
  nature: [
    {
      id: 'Matahari',
      en: 'Sun',
      de: 'die Sonne',
      article: 'die',
      exampleId: 'Matahari menghangatkan air di laut.',
      exampleEn: 'The sun warms the water in the ocean.',
      exampleDe: 'Die Sonne erwärmt das Wasser im Meer.',
    },
    {
      id: 'Awan',
      en: 'Cloud',
      de: 'die Wolke',
      article: 'die',
      exampleId: 'Awan terbentuk dari kondensasi uap air.',
      exampleEn: 'Clouds form from the condensation of water vapor.',
      exampleDe: 'Die Wolke schwebt hoch am blauen Himmel.',
    },
    {
      id: 'Hujan',
      en: 'Rain',
      de: 'der Regen',
      article: 'der',
      exampleId: 'Hujan turun membasahi tanah dan tanaman.',
      exampleEn: 'Rain falls and waters the soil and plants.',
      exampleDe: 'Der Regen bringt frisches Wasser für die Natur.',
    },
    {
      id: 'Sungai',
      en: 'River',
      de: 'der Fluss',
      article: 'der',
      exampleId: 'Air sungai mengalir menuju ke laut.',
      exampleEn: 'River water flows toward the sea.',
      exampleDe: 'Der Fluss fließt ruhig durch das grüne Tal.',
    },
    {
      id: 'Laut',
      en: 'Sea',
      de: 'das Meer',
      article: 'das',
      exampleId: 'Air laut menguap terkena sinar matahari.',
      exampleEn: 'Seawater evaporates under sunlight.',
      exampleDe: 'Das Meer ist groß, tief und blau.',
    },
    {
      id: 'Pohon',
      en: 'Tree',
      de: 'der Baum',
      article: 'der',
      exampleId: 'Pohon menyerap karbon dioksida dan menghasilkan oksigen.',
      exampleEn: 'Trees absorb carbon dioxide and produce oxygen.',
      exampleDe: 'Der Baum wächst groß und spendet Schatten.',
    },
    {
      id: 'Gunung',
      en: 'Mountain',
      de: 'der Berg',
      article: 'der',
      exampleId: 'Udara di puncak gunung terasa dingin.',
      exampleEn: 'The air on the mountain peak feels cold.',
      exampleDe: 'Der Berg ist im Winter mit weißem Schnee bedeckt.',
    },
    {
      id: 'Angin',
      en: 'Wind',
      de: 'der Wind',
      article: 'der',
      exampleId: 'Angin mendorong awan melintasi daratan.',
      exampleEn: 'Wind pushes clouds across the land.',
      exampleDe: 'Der Wind weht heute frisch über die Straße.',
    },
    {
      id: 'Bumi',
      en: 'Earth',
      de: 'die Erde',
      article: 'die',
      exampleId: 'Kita harus menjaga kebersihan bumi.',
      exampleEn: 'We must keep the Earth clean.',
      exampleDe: 'Die Erde dreht sich um die Sonne.',
    },
    {
      id: 'Bunga',
      en: 'Flower',
      de: 'die Blume',
      article: 'die',
      exampleId: 'Bunga mekar dengan indah di taman.',
      exampleEn: 'Flowers bloom beautifully in the garden.',
      exampleDe: 'Die Blume blüht sehr schön im Frühling.',
    },
  ],
  greetings: [
    {
      id: 'Selamat pagi',
      en: 'Good morning',
      de: 'Guten Morgen',
      exampleId: 'Selamat pagi, Ibu Guru!',
      exampleEn: 'Good morning, Teacher!',
      exampleDe: 'Guten Morgen, liebe Klasse!',
    },
    {
      id: 'Selamat siang',
      en: 'Good day',
      de: 'Guten Tag',
      exampleId: 'Selamat siang, apa kabar semuanya?',
      exampleEn: 'Good day, how is everyone?',
      exampleDe: 'Guten Tag, wie geht es Ihnen heute?',
    },
    {
      id: 'Terima kasih banyak',
      en: 'Thank you very much',
      de: 'Danke schön',
      exampleId: 'Terima kasih banyak atas bantuannya.',
      exampleEn: 'Thank you very much for your help.',
      exampleDe: 'Danke schön für deine freundliche Hilfe!',
    },
    {
      id: 'Sama-sama',
      en: "You're welcome",
      de: 'Bitte schön',
      exampleId: 'Sama-sama, senang bisa membantu.',
      exampleEn: "You're welcome, happy to help.",
      exampleDe: 'Bitte schön, das mache ich sehr gern.',
    },
    {
      id: 'Permisi',
      en: 'Excuse me',
      de: 'Entschuldigung',
      exampleId: 'Permisi, bolehkah saya bertanya?',
      exampleEn: 'Excuse me, may I ask a question?',
      exampleDe: 'Entschuldigung, können Sie das bitte wiederholen?',
    },
    {
      id: 'Sampai jumpa',
      en: 'Goodbye',
      de: 'Auf Wiedersehen',
      exampleId: 'Sampai jumpa di pertemuan berikutnya.',
      exampleEn: 'Goodbye, see you in the next class.',
      exampleDe: 'Auf Wiedersehen und einen schönen Tag noch!',
    },
    {
      id: 'Dadah',
      en: 'Bye',
      de: 'Tschüss',
      exampleId: 'Dadah, hati-hati di jalan!',
      exampleEn: 'Bye, have a safe trip home!',
      exampleDe: 'Tschüss, bis morgen in der Schule!',
    },
    {
      id: 'Apa kabar?',
      en: 'How are you?',
      de: 'Wie geht es dir?',
      exampleId: 'Halo teman, apa kabar hari ini?',
      exampleEn: 'Hello friend, how are you today?',
      exampleDe: 'Hallo! Wie geht es dir heute?',
    },
    {
      id: 'Salam hangat',
      en: 'Warm greetings',
      de: 'Herzliche Grüße',
      exampleId: 'Salam hangat untuk keluarga di rumah.',
      exampleEn: 'Warm greetings to your family at home.',
      exampleDe: 'Herzliche Grüße aus unserer Klasse!',
    },
    {
      id: 'Selamat malam',
      en: 'Good evening',
      de: 'Guten Abend',
      exampleId: 'Selamat malam dan selamat beristirahat.',
      exampleEn: 'Good evening and have a nice rest.',
      exampleDe: 'Guten Abend und gute Nacht!',
    },
  ],
  family: [
    {
      id: 'Ibu',
      en: 'Mother',
      de: 'die Mutter',
      article: 'die',
      exampleId: 'Ibu memasak sup hangat untuk keluarga.',
      exampleEn: 'Mother cooks warm soup for the family.',
      exampleDe: 'Meine Mutter kocht eine leckere Suppe.',
    },
    {
      id: 'Ayah',
      en: 'Father',
      de: 'der Vater',
      article: 'der',
      exampleId: 'Ayah membaca buku setiap malam.',
      exampleEn: 'Father reads a book every evening.',
      exampleDe: 'Mein Vater liest jeden Abend ein Buch.',
    },
    {
      id: 'Saudara perempuan',
      en: 'Sister',
      de: 'die Schwester',
      article: 'die',
      exampleId: 'Saudara perempuan saya belajar bahasa Inggris.',
      exampleEn: 'My sister studies English.',
      exampleDe: 'Meine Schwester lernt gern Englisch und Deutsch.',
    },
    {
      id: 'Saudara laki-laki',
      en: 'Brother',
      de: 'der Bruder',
      article: 'der',
      exampleId: 'Saudara laki-laki saya suka bermain sepak bola.',
      exampleEn: 'My brother likes playing football.',
      exampleDe: 'Mein Bruder spielt gern Fußball auf der Straße.',
    },
    {
      id: 'Nenek',
      en: 'Grandmother',
      de: 'die Großmutter',
      article: 'die',
      exampleId: 'Nenek membuat kue yang sangat manis.',
      exampleEn: 'Grandmother bakes a very sweet cake.',
      exampleDe: 'Die Großmutter backt einen süßen Kuchen.',
    },
    {
      id: 'Kakek',
      en: 'Grandfather',
      de: 'der Großvater',
      article: 'der',
      exampleId: 'Kakek bercerita tentang masa kecilnya.',
      exampleEn: 'Grandfather tells stories about his childhood.',
      exampleDe: 'Der Großvater erzählt eine schöne Geschichte.',
    },
    {
      id: 'Anak',
      en: 'Child',
      de: 'das Kind',
      article: 'das',
      exampleId: 'Anak itu sangat semangat belajar.',
      exampleEn: 'The child is very eager to learn.',
      exampleDe: 'Das Kind spielt und lernt fröhlich.',
    },
    {
      id: 'Orang tua',
      en: 'Parents',
      de: 'die Eltern',
      article: 'die',
      exampleId: 'Orang tua mendukung pendidikan anak-anaknya.',
      exampleEn: 'Parents support their children’s education.',
      exampleDe: 'Die Eltern sind sehr stolz auf ihre Kinder.',
    },
    {
      id: 'Bibi',
      en: 'Aunt',
      de: 'die Tante',
      article: 'die',
      exampleId: 'Bibi tinggal di kota yang besar.',
      exampleEn: 'Aunt lives in a big city.',
      exampleDe: 'Meine Tante wohnt in einer großen Stadt.',
    },
    {
      id: 'Paman',
      en: 'Uncle',
      de: 'der Onkel',
      article: 'der',
      exampleId: 'Paman bekerja sebagai guru bahasa.',
      exampleEn: 'Uncle works as a language teacher.',
      exampleDe: 'Mein Onkel arbeitet als Sprachlehrer.',
    },
  ],
  verbs: [
    {
      id: 'belajar',
      en: 'to learn',
      de: 'lernen',
      exampleId: 'Kita belajar bahasa baru bersama-sama.',
      exampleEn: 'We learn a new language together.',
      exampleDe: 'Wir lernen zusammen eine neue Sprache.',
    },
    {
      id: 'berlatih',
      en: 'to practice',
      de: 'üben',
      exampleId: 'Siswa berlatih pelafalan setiap hari.',
      exampleEn: 'Students practice pronunciation every day.',
      exampleDe: 'Wir üben jeden Tag die Aussprache.',
    },
    {
      id: 'mendengar',
      en: 'to listen',
      de: 'hören',
      exampleId: 'Tolong dengarkan contoh kalimat dengan cermat.',
      exampleEn: 'Please listen to the example sentence carefully.',
      exampleDe: 'Wir hören aufmerksam die Beispiele an.',
    },
    {
      id: 'membuka',
      en: 'to open',
      de: 'öffnen',
      exampleId: 'Tolong buka buku catatan kalian.',
      exampleEn: 'Please open your notebooks.',
      exampleDe: 'Bitte öffnen Sie das Fenster und das Buch.',
    },
    {
      id: 'berbicara',
      en: 'to speak',
      de: 'sprechen',
      exampleId: 'Dia berbicara bahasa Jerman dengan jelas.',
      exampleEn: 'She speaks German clearly.',
      exampleDe: 'Er spricht Deutsch und Englisch sehr deutlich.',
    },
    {
      id: 'membaca',
      en: 'to read',
      de: 'lesen',
      exampleId: 'Saya membaca cerita pendek setiap sore.',
      exampleEn: 'I read short stories every afternoon.',
      exampleDe: 'Ich lese gern spannende Bücher.',
    },
    {
      id: 'menulis',
      en: 'to write',
      de: 'schreiben',
      exampleId: 'Kami menulis tiga kosakata baru di papan.',
      exampleEn: 'We write three new vocabulary words on the board.',
      exampleDe: 'Wir schreiben neue Sätze ins Heft.',
    },
    {
      id: 'memahami',
      en: 'to understand',
      de: 'verstehen',
      exampleId: 'Sekarang saya memahami aturan artikel Jerman.',
      exampleEn: 'Now I understand German article rules.',
      exampleDe: 'Ich verstehe die Erklärung sehr gut.',
    },
    {
      id: 'makan',
      en: 'to eat',
      de: 'essen',
      exampleId: 'Kami makan buah segar saat istirahat.',
      exampleEn: 'We eat fresh fruit during the break.',
      exampleDe: 'Wir essen mittags warmes Gemüse und Reis.',
    },
    {
      id: 'minum',
      en: 'to drink',
      de: 'trinken',
      exampleId: 'Jangan lupa minum air yang cukup.',
      exampleEn: 'Do not forget to drink enough water.',
      exampleDe: 'Ich trinke gern kaltes Wasser oder Tee.',
    },
  ],
};

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Finds a clean non-overlapping (x, y) placement on the board canvas for a new element.
 */
export function findNonOverlappingPosition(
  width: number,
  height: number,
  existingElements: BoardElement[] = []
): { x: number; y: number } {
  const padding = 24;
  const startX = 48;
  const startY = 48;
  const maxCanvasWidth = 1280;

  if (existingElements.length === 0) {
    return { x: startX, y: startY };
  }

  const overlaps = (x: number, y: number): boolean => {
    return existingElements.some((el) => {
      return (
        x < el.x + el.width + padding &&
        x + width + padding > el.x &&
        y < el.y + el.height + padding &&
        y + height + padding > el.y
      );
    });
  };

  // Scan candidate positions in reading order (left-to-right, top-to-bottom)
  const xCandidates = [startX, 540, 1020].filter(
    (x) => x + width <= maxCanvasWidth + 240
  );
  if (xCandidates.length === 0) xCandidates.push(startX);

  let maxBottom = startY;
  for (const el of existingElements) {
    maxBottom = Math.max(maxBottom, el.y + el.height);
  }

  const scanMaxY = maxBottom + 120;
  for (let y = startY; y <= scanMaxY; y += 60) {
    for (const x of xCandidates) {
      if (!overlaps(x, y)) {
        return { x, y };
      }
    }
  }

  // Fallback: place neatly below the lowest element
  return { x: startX, y: maxBottom + padding + 8 };
}

function createPositionedElement(
  type: BoardElementType,
  title: string,
  content: Record<string, unknown>,
  language: LanguageCode,
  existingElements: BoardElement[],
  size: { width: number; height: number },
  color: string,
  isDraft?: boolean
): BoardElement {
  const now = new Date().toISOString();
  const pos = findNonOverlappingPosition(
    size.width,
    size.height,
    existingElements
  );
  return {
    id: makeId(`el-${type}`),
    type,
    x: pos.x,
    y: pos.y,
    width: size.width,
    height: size.height,
    title,
    content,
    color,
    language,
    ...(isDraft !== undefined ? { isDraft } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Extracts a requested count from digits or ID/EN/DE number words.
 */
function extractCount(transcript: string, fallback: number, max = 10): number {
  const lower = transcript.normalize('NFC').toLowerCase();

  const digitMatch = lower.match(/\b(\d+)\b/);
  if (digitMatch) {
    const val = Number.parseInt(digitMatch[1], 10);
    if (Number.isFinite(val) && val >= 1) {
      return Math.min(max, val);
    }
  }

  const tokens = lower.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  for (const token of tokens) {
    const mapped = NUMBER_WORDS[token];
    if (mapped !== undefined) {
      return Math.min(max, Math.max(1, mapped));
    }
  }

  return fallback;
}

/**
 * Detects an explicit target language request inside the voice command
 * (e.g. "dalam bahasa Jerman" -> 'de', "English words" -> 'en', "auf Deutsch" -> 'de').
 */
function detectExplicitTargetLanguage(transcript: string): LanguageCode | null {
  const lower = transcript.normalize('NFC').toLowerCase();

  if (
    /\b(dalam\s+bahasa\s+jerman|ke\s+bahasa\s+jerman|bahasa\s+jerman|in\s+german|auf\s+deutsch|german\s+(?:words?|vocab(?:ulary)?)|deutsche\s+(?:vokabeln|wörter|wortschatz))\b/i.test(
      lower
    )
  ) {
    return 'de';
  }
  if (
    /\b(dalam\s+bahasa\s+inggris|ke\s+bahasa\s+inggris|bahasa\s+inggris|in\s+english|auf\s+englisch|english\s+(?:words?|vocab(?:ulary)?))\b/i.test(
      lower
    )
  ) {
    return 'en';
  }
  if (
    /\b(dalam\s+bahasa\s+indonesia|ke\s+bahasa\s+indonesia|bahasa\s+indonesia|in\s+indonesian|auf\s+indonesisch|indonesian\s+(?:words?|vocab(?:ulary)?))\b/i.test(
      lower
    )
  ) {
    return 'id';
  }
  return null;
}

function resolveCommandLanguage(
  transcript: string,
  defaultLang?: LanguageCode
): LanguageCode {
  const explicit = detectExplicitTargetLanguage(transcript);
  if (explicit) return explicit;
  if (defaultLang) return defaultLang;
  return detectLanguage(transcript);
}

function buildConceptMapData(
  transcript: string,
  lang: LanguageCode
): { title: string; center: string; nodes: ConceptNode[] } {
  const lower = transcript.normalize('NFC').toLowerCase();

  // 1. Siklus Air / Water Cycle / Wasserkreislauf
  if (/(siklus\s+air|daur\s+air|water\s+cycle|wasserkreislauf)/i.test(lower)) {
    if (lang === 'en') {
      return {
        title: 'Concept Map: Water Cycle',
        center: 'Water Cycle',
        nodes: [
          {
            id: 'n1',
            label: 'Evaporation',
            description: 'Water turns into vapor from oceans, rivers, and lakes by solar heat',
            color: NODE_COLORS[0],
          },
          {
            id: 'n2',
            label: 'Condensation',
            description: 'Water vapor cools in the atmosphere to form clouds',
            color: NODE_COLORS[1],
          },
          {
            id: 'n3',
            label: 'Precipitation',
            description: 'Water falls back to Earth as rain, snow, or hail',
            color: NODE_COLORS[2],
          },
          {
            id: 'n4',
            label: 'Infiltration',
            description: 'Rainwater soaks into the soil to replenish groundwater',
            color: NODE_COLORS[3],
          },
          {
            id: 'n5',
            label: 'Collection',
            description: 'Water flows back into rivers, lakes, and oceans',
            color: NODE_COLORS[4],
          },
        ],
      };
    }

    if (lang === 'de') {
      return {
        title: 'Konzeptkarte: Der Wasserkreislauf',
        center: 'Der Wasserkreislauf',
        nodes: [
          {
            id: 'n1',
            label: 'die Verdunstung',
            description: 'Wasser verdunstet aus Meeren und Flüssen durch Sonnenwärme',
            color: NODE_COLORS[0],
          },
          {
            id: 'n2',
            label: 'die Kondensation',
            description: 'Wasserdampf kühlt in der Atmosphäre ab und bildet Wolken',
            color: NODE_COLORS[1],
          },
          {
            id: 'n3',
            label: 'der Niederschlag',
            description: 'Wasser fällt als Regen oder Schnee auf die Erde zurück',
            color: NODE_COLORS[2],
          },
          {
            id: 'n4',
            label: 'die Versickerung',
            description: 'Regenwasser sickert in den Boden und bildet Grundwasser',
            color: NODE_COLORS[3],
          },
          {
            id: 'n5',
            label: 'die Sammlung',
            description: 'Wasser fließt über Flüsse zurück in Seen und Meere',
            color: NODE_COLORS[4],
          },
        ],
      };
    }

    return {
      title: 'Peta Konsep: Siklus Air',
      center: 'Siklus Air',
      nodes: [
        {
          id: 'n1',
          label: 'Evaporasi (Penguapan)',
          description: 'Penguapan air dari laut, sungai, dan danau akibat panas matahari',
          color: NODE_COLORS[0],
        },
        {
          id: 'n2',
          label: 'Kondensasi (Pembentukan Awan)',
          description: 'Pendinginan uap air di atmosfer membentuk titik-titik awan',
          color: NODE_COLORS[1],
        },
        {
          id: 'n3',
          label: 'Presipitasi (Hujan)',
          description: 'Turunnya air dari awan ke permukaan bumi sebagai hujan atau salju',
          color: NODE_COLORS[2],
        },
        {
          id: 'n4',
          label: 'Infiltrasi (Penyerapan)',
          description: 'Penyerapan air hujan ke dalam tanah menjadi cadangan air tanah',
          color: NODE_COLORS[3],
        },
        {
          id: 'n5',
          label: 'Koleksi (Aliran ke Laut)',
          description: 'Aliran air permukaan kembali menuju sungai, danau, dan laut',
          color: NODE_COLORS[4],
        },
      ],
    };
  }

  // 2. Fotosintesis / Photosynthesis / Photosynthese
  if (/(fotosintesis|photosynthesis|photosynthese)/i.test(lower)) {
    if (lang === 'en') {
      return {
        title: 'Concept Map: Photosynthesis',
        center: 'Photosynthesis',
        nodes: [
          { id: 'n1', label: 'Sunlight', description: 'Light energy absorbed by plant leaves', color: NODE_COLORS[0] },
          { id: 'n2', label: 'Chlorophyll', description: 'Green pigment in leaves that captures light energy', color: NODE_COLORS[1] },
          { id: 'n3', label: 'Water & Minerals', description: 'Absorbed by roots from the soil', color: NODE_COLORS[2] },
          { id: 'n4', label: 'Carbon Dioxide', description: 'Gas taken in through leaf stomata', color: NODE_COLORS[3] },
          { id: 'n5', label: 'Glucose & Oxygen', description: 'Energy sugar for plants and oxygen released to the air', color: NODE_COLORS[4] },
        ],
      };
    }
    if (lang === 'de') {
      return {
        title: 'Konzeptkarte: Die Photosynthese',
        center: 'Die Photosynthese',
        nodes: [
          { id: 'n1', label: 'das Sonnenlicht', description: 'Lichtenergie wird von den Blättern aufgenommen', color: NODE_COLORS[0] },
          { id: 'n2', label: 'das Chlorophyll', description: 'Grüner Pflanzenfarbstoff zur Lichtaufnahme', color: NODE_COLORS[1] },
          { id: 'n3', label: 'das Wasser', description: 'Wird über die Wurzeln aus dem Boden aufgenommen', color: NODE_COLORS[2] },
          { id: 'n4', label: 'das Kohlendioxid', description: 'Gas aus der Luft für die Zuckerbildung', color: NODE_COLORS[3] },
          { id: 'n5', label: 'Glukose & Sauerstoff', description: 'Nährstoffe für die Pflanze und Sauerstoff für die Luft', color: NODE_COLORS[4] },
        ],
      };
    }
    return {
      title: 'Peta Konsep: Fotosintesis',
      center: 'Fotosintesis',
      nodes: [
        { id: 'n1', label: 'Cahaya Matahari', description: 'Sumber energi utama yang diserap oleh daun tumbuhan', color: NODE_COLORS[0] },
        { id: 'n2', label: 'Klorofil', description: 'Zat hijau daun yang menangkap energi cahaya', color: NODE_COLORS[1] },
        { id: 'n3', label: 'Air & Mineral', description: 'Diserap oleh akar dari dalam tanah menuju daun', color: NODE_COLORS[2] },
        { id: 'n4', label: 'Karbon Dioksida (CO2)', description: 'Gas dari udara yang masuk melalui stomata daun', color: NODE_COLORS[3] },
        { id: 'n5', label: 'Glukosa & Oksigen', description: 'Hasil akhir berupa makanan tumbuhan dan oksigen bagi makhluk hidup', color: NODE_COLORS[4] },
      ],
    };
  }

  // 3. Tata Surya / Solar System / Sonnensystem
  if (/(tata\s+surya|solar\s+system|sonnensystem)/i.test(lower)) {
    if (lang === 'en') {
      return {
        title: 'Concept Map: Solar System',
        center: 'Solar System',
        nodes: [
          { id: 'n1', label: 'The Sun', description: 'Central star providing heat, light, and gravitational pull', color: NODE_COLORS[0] },
          { id: 'n2', label: 'Inner Planets', description: 'Rocky planets: Mercury, Venus, Earth, and Mars', color: NODE_COLORS[1] },
          { id: 'n3', label: 'Outer Planets', description: 'Gas and ice giants: Jupiter, Saturn, Uranus, and Neptune', color: NODE_COLORS[2] },
          { id: 'n4', label: 'Moons & Asteroids', description: 'Natural satellites and rocky bodies orbiting the Sun', color: NODE_COLORS[3] },
          { id: 'n5', label: 'Gravity & Orbits', description: 'Elliptical paths kept stable by solar gravity', color: NODE_COLORS[4] },
        ],
      };
    }
    if (lang === 'de') {
      return {
        title: 'Konzeptkarte: Das Sonnensystem',
        center: 'Das Sonnensystem',
        nodes: [
          { id: 'n1', label: 'die Sonne', description: 'Zentraler Stern, der Licht und Wärme spendet', color: NODE_COLORS[0] },
          { id: 'n2', label: 'Innere Planeten', description: 'Gesteinsplaneten: Merkur, Venus, Erde und Mars', color: NODE_COLORS[1] },
          { id: 'n3', label: 'Äußere Planeten', description: 'Gas- und Eisriesen: Jupiter, Saturn, Uranus und Neptun', color: NODE_COLORS[2] },
          { id: 'n4', label: 'Monde & Asteroiden', description: 'Natürliche Satelliten und kleine Himmelskörper', color: NODE_COLORS[3] },
          { id: 'n5', label: 'Umlaufbahn & Schwerkraft', description: 'Planeten bewegen sich auf festen Bahnen um die Sonne', color: NODE_COLORS[4] },
        ],
      };
    }
    return {
      title: 'Peta Konsep: Tata Surya',
      center: 'Tata Surya',
      nodes: [
        { id: 'n1', label: 'Matahari', description: 'Bintang pusat yang memancarkan cahaya dan panas', color: NODE_COLORS[0] },
        { id: 'n2', label: 'Planet Dalam', description: 'Planet berbatu: Merkurius, Venus, Bumi, dan Mars', color: NODE_COLORS[1] },
        { id: 'n3', label: 'Planet Luar', description: 'Planet gas dan es raksasa: Jupiter, Saturnus, Uranus, Neptunus', color: NODE_COLORS[2] },
        { id: 'n4', label: 'Satelit & Asteroid', description: 'Bulan dan benda langit kecil yang mengorbit matahari', color: NODE_COLORS[3] },
        { id: 'n5', label: 'Orbit & Gravitasi', description: 'Lintasan elips planet yang dijaga oleh gaya gravitasi matahari', color: NODE_COLORS[4] },
      ],
    };
  }

  // 4. Artikel Jerman / Der Die Das / German Articles
  if (/(artikel\s+jerman|der\s+die\s+das|german\s+articles?|deutsche\s+artikel)/i.test(lower)) {
    if (lang === 'en') {
      return {
        title: 'Concept Map: German Articles (der, die, das)',
        center: 'German Articles',
        nodes: [
          { id: 'n1', label: 'der (Masculine)', description: 'Masculine nouns: der Apfel, der Tisch, der Lehrer, der Schüler', color: NODE_COLORS[0] },
          { id: 'n2', label: 'die (Feminine)', description: 'Feminine nouns: die Schule, die Straße, die Milch, die Prüfung', color: NODE_COLORS[1] },
          { id: 'n3', label: 'das (Neuter)', description: 'Neuter nouns: das Buch, das Wasser, das Brot, das Wörterbuch', color: NODE_COLORS[2] },
          { id: 'n4', label: 'die (Plural)', description: 'All plural nouns use die: die Äpfel, die Bücher, die Schüler', color: NODE_COLORS[3] },
        ],
      };
    }
    if (lang === 'de') {
      return {
        title: 'Konzeptkarte: Deutsche Artikel (der, die, das)',
        center: 'Deutsche Artikel',
        nodes: [
          { id: 'n1', label: 'der (Maskulin)', description: 'Männliche Nomen: der Apfel, der Käse, der Lehrer, der Schüler', color: NODE_COLORS[0] },
          { id: 'n2', label: 'die (Feminin)', description: 'Weibliche Nomen: die Schule, die Straße, die Milch, die Prüfung', color: NODE_COLORS[1] },
          { id: 'n3', label: 'das (Neutrum)', description: 'Sächliche Nomen: das Buch, das Wasser, das Brot, das Wörterbuch', color: NODE_COLORS[2] },
          { id: 'n4', label: 'die (Plural)', description: 'Alle Nomen im Plural nutzen die: die Äpfel, die Bücher', color: NODE_COLORS[3] },
        ],
      };
    }
    return {
      title: 'Peta Konsep: Artikel Jerman (der, die, das)',
      center: 'Artikel Jerman',
      nodes: [
        { id: 'n1', label: 'der (Maskulin)', description: 'Kata benda maskulin: der Apfel, der Käse, der Lehrer, der Schüler', color: NODE_COLORS[0] },
        { id: 'n2', label: 'die (Feminin)', description: 'Kata benda feminin: die Schule, die Straße, die Milch, die Prüfung', color: NODE_COLORS[1] },
        { id: 'n3', label: 'das (Neutrum)', description: 'Kata benda netral: das Buch, das Wasser, das Brot, das Wörterbuch', color: NODE_COLORS[2] },
        { id: 'n4', label: 'die (Plural)', description: 'Semua kata benda jamak memakai die: die Äpfel, die Bücher', color: NODE_COLORS[3] },
      ],
    };
  }

  // 5. Makanan / Food / Essen
  if (/(makanan|food|essen)/i.test(lower)) {
    if (lang === 'en') {
      return {
        title: 'Concept Map: Food & Drinks',
        center: 'Food & Drinks',
        nodes: [
          { id: 'n1', label: 'Fruits & Vegetables', description: 'Apple, banana, carrot, salad (das Obst, das Gemüse)', color: NODE_COLORS[0] },
          { id: 'n2', label: 'Staple Foods', description: 'Bread, rice, noodles, soup (das Brot, der Reis, die Suppe)', color: NODE_COLORS[1] },
          { id: 'n3', label: 'Drinks', description: 'Water, milk, tea, coffee (das Wasser, die Milch, der Kaffee)', color: NODE_COLORS[2] },
          { id: 'n4', label: 'Flavors', description: 'Sweet, savory, spicy, sour (süß, salzig, scharf, sauer)', color: NODE_COLORS[3] },
          { id: 'n5', label: 'Ordering Phrases', description: 'I would like..., please / Ich möchte bitte...', color: NODE_COLORS[4] },
        ],
      };
    }
    if (lang === 'de') {
      return {
        title: 'Konzeptkarte: Essen & Trinken',
        center: 'Essen & Trinken',
        nodes: [
          { id: 'n1', label: 'Obst & Gemüse', description: 'der Apfel, das Gemüse, das Obst — frisch und gesund', color: NODE_COLORS[0] },
          { id: 'n2', label: 'Grundnahrungsmittel', description: 'das Brot, der Käse, der Reis, die Suppe', color: NODE_COLORS[1] },
          { id: 'n3', label: 'Getränke', description: 'das Wasser, die Milch, der Kaffee, der Tee', color: NODE_COLORS[2] },
          { id: 'n4', label: 'Geschmack', description: 'süß (manis), lecker (enak), heiß (panas), kalt (dingin)', color: NODE_COLORS[3] },
          { id: 'n5', label: 'Bestellen', description: 'Ich möchte bitte ein Glas Wasser und Brot mit Käse.', color: NODE_COLORS[4] },
        ],
      };
    }
    return {
      title: 'Peta Konsep: Makanan & Minuman',
      center: 'Makanan & Minuman',
      nodes: [
        { id: 'n1', label: 'Buah & Sayur', description: 'Apel (der Apfel), sayuran (das Gemüse), buah (das Obst)', color: NODE_COLORS[0] },
        { id: 'n2', label: 'Makanan Pokok', description: 'Nasi (der Reis), roti (das Brot), keju (der Käse), sup (die Suppe)', color: NODE_COLORS[1] },
        { id: 'n3', label: 'Minuman', description: 'Air (das Wasser), susu (die Milch), kopi (der Kaffee), teh (der Tee)', color: NODE_COLORS[2] },
        { id: 'n4', label: 'Rasa & Tekstur', description: 'Manis (süß), enak (lecker), panas (heiß), dingin (kalt)', color: NODE_COLORS[3] },
        { id: 'n5', label: 'Ungkapan Memesan', description: 'Saya ingin memesan... / I would like... / Ich möchte bitte...', color: NODE_COLORS[4] },
      ],
    };
  }

  // 6. Dynamic concept map for ANY arbitrary topic
  const topic = extractTopicPhrase(
    transcript,
    /(?:^|[\s,.;:!?])(?:buatkan|buat|bikin|gambar|gambarkan|tampilkan|create|make|draw|generate|build|erstelle|zeichne|mach|peta\s+konsep|mind\s*map|diagram|konsep|bagan|konzeptkarte|begriffskarte|tentang|mengenai|soal|about|of|on|for|über|zum\s+thema|dalam\s+bahasa\s+\w+|in\s+english|in\s+german|in\s+indonesian|auf\s+deutsch|auf\s+englisch|a|an|the|eine|einen|ein)(?=$|[\s,.;:!?])/gi
  );

  const cleanTopic = topic || (lang === 'en' ? 'Main Topic' : lang === 'de' ? 'Hauptthema' : 'Topik Utama');
  const titledTopic = cleanTopic[0].toUpperCase() + cleanTopic.slice(1);

  if (lang === 'en') {
    return {
      title: `Concept Map: ${titledTopic}`,
      center: titledTopic,
      nodes: [
        { id: 'n1', label: 'Definition', description: `Core meaning and scope of ${titledTopic}`, color: NODE_COLORS[0] },
        { id: 'n2', label: 'Key Vocabulary', description: `Essential terms and phrases related to ${titledTopic}`, color: NODE_COLORS[1] },
        { id: 'n3', label: 'Examples', description: `Real-world classroom examples of ${titledTopic}`, color: NODE_COLORS[2] },
        { id: 'n4', label: 'Practical Usage', description: `How to apply ${titledTopic} in speaking and writing`, color: NODE_COLORS[3] },
      ],
    };
  }

  if (lang === 'de') {
    return {
      title: `Konzeptkarte: ${titledTopic}`,
      center: titledTopic,
      nodes: [
        { id: 'n1', label: 'Definition', description: `Grundbedeutung und Überblick zu ${titledTopic}`, color: NODE_COLORS[0] },
        { id: 'n2', label: 'Schlüsselwörter', description: `Wichtige Begriffe und Ausdrücke zu ${titledTopic}`, color: NODE_COLORS[1] },
        { id: 'n3', label: 'Beispiele', description: `Alltagsnahe Beispiele rund um ${titledTopic}`, color: NODE_COLORS[2] },
        { id: 'n4', label: 'Anwendung', description: `Verwendung von ${titledTopic} im Gespräch und Schreiben`, color: NODE_COLORS[3] },
      ],
    };
  }

  return {
    title: `Peta Konsep: ${titledTopic}`,
    center: titledTopic,
    nodes: [
      { id: 'n1', label: 'Definisi', description: `Pengertian dasar dan ruang lingkup ${titledTopic}`, color: NODE_COLORS[0] },
      { id: 'n2', label: 'Kosakata Kunci', description: `Istilah penting yang sering dipakai dalam ${titledTopic}`, color: NODE_COLORS[1] },
      { id: 'n3', label: 'Contoh', description: `Contoh penerapan ${titledTopic} dalam kehidupan sehari-hari`, color: NODE_COLORS[2] },
      { id: 'n4', label: 'Penggunaan', description: `Cara menggunakan ${titledTopic} dalam kalimat dan percakapan`, color: NODE_COLORS[3] },
    ],
  };
}

function extractTopicPhrase(transcript: string, stripPattern: RegExp): string {
  return transcript
    .normalize('NFC')
    .replace(stripPattern, ' ')
    .replace(/[.,!?;:"'()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectVocabTopic(transcript: string): { key: string; displayLabel: Record<LanguageCode, string> } {
  const lower = transcript.normalize('NFC').toLowerCase();

  if (/(makanan|minuman|buah|sayur|food|drink|eat|fruit|essen|trinken|obst|gemüse)/i.test(lower)) {
    return {
      key: 'food',
      displayLabel: { id: 'Makanan', en: 'Food', de: 'Essen & Trinken' },
    };
  }
  if (/(sekolah|kelas|belajar|school|classroom|study|schule|unterricht|klasse)/i.test(lower)) {
    return {
      key: 'school',
      displayLabel: { id: 'Sekolah', en: 'School', de: 'Schule' },
    };
  }
  if (/(alam|air|cuaca|hujan|nature|weather|water|natur|wetter|umwelt|siklus)/i.test(lower)) {
    return {
      key: 'nature',
      displayLabel: { id: 'Alam', en: 'Nature', de: 'Natur' },
    };
  }
  if (/(salam|sapaan|perkenalan|greeting|hello|begrüßung|grüße|alltag)/i.test(lower)) {
    return {
      key: 'greetings',
      displayLabel: { id: 'Salam & Sapaan', en: 'Greetings', de: 'Begrüßungen' },
    };
  }
  if (/(keluarga|family|familie|orang\s+tua)/i.test(lower)) {
    return {
      key: 'family',
      displayLabel: { id: 'Keluarga', en: 'Family', de: 'Familie' },
    };
  }
  if (/(kata\s+kerja|aktivitas|verb|verbs|action|verben|tätigkeit)/i.test(lower)) {
    return {
      key: 'verbs',
      displayLabel: { id: 'Kata Kerja', en: 'Verbs', de: 'Verben' },
    };
  }

  return {
    key: 'school',
    displayLabel: { id: 'Kosakata Umum', en: 'General Vocabulary', de: 'Allgemeiner Wortschatz' },
  };
}

function buildVocabularyListElement(
  transcript: string,
  targetLang: LanguageCode,
  uiLang: LanguageCode,
  existingElements: BoardElement[]
): BoardElement {
  const count = extractCount(transcript, 5, 10);
  const topicInfo = detectVocabTopic(transcript);
  const bank = VOCAB_BANKS[topicInfo.key] ?? VOCAB_BANKS.school;
  const selected = bank.slice(0, count);

  const items = selected.map((entry) => {
    const text = entry[targetLang];
    const translation =
      targetLang === 'de'
        ? `${entry.id} / ${entry.en}`
        : targetLang === 'en'
          ? `${entry.id} / ${entry.de}`
          : `${entry.en} / ${entry.de}`;
    const example =
      targetLang === 'de'
        ? entry.exampleDe
        : targetLang === 'en'
          ? entry.exampleEn
          : entry.exampleId;

    return {
      text,
      ...(targetLang === 'de' && entry.article ? { article: entry.article } : {}),
      translation,
      example,
    };
  });

  const langBadge: Record<LanguageCode, string> = {
    id: 'Bahasa Indonesia',
    en: 'English',
    de: 'Deutsch',
  };
  const titlePrefix: Record<LanguageCode, string> = {
    id: 'Kosakata',
    en: 'Vocabulary',
    de: 'Wortschatz',
  };

  const title = `${titlePrefix[uiLang]} ${topicInfo.displayLabel[uiLang]} (${langBadge[targetLang]})`;
  const height = Math.max(200, 96 + items.length * 46);

  return createPositionedElement(
    'list',
    title,
    {
      topic: topicInfo.displayLabel[uiLang],
      items,
    },
    targetLang,
    existingElements,
    { width: 460, height },
    '#f0f9ff'
  );
}

function buildTableElement(
  transcript: string,
  lang: LanguageCode,
  existingElements: BoardElement[]
): BoardElement {
  const lower = transcript.normalize('NFC').toLowerCase();

  // German articles comparison table
  if (/(artikel|der\s+die\s+das|german\s+article)/i.test(lower)) {
    const headers =
      lang === 'en'
        ? ['Article', 'Gender', 'Examples (DE)', 'Meaning']
        : lang === 'de'
          ? ['Artikel', 'Genus', 'Beispiele', 'Bedeutung (ID/EN)']
          : ['Artikel', 'Jenis', 'Contoh (DE)', 'Arti (ID)'];

    const rows = [
      ['der', lang === 'en' ? 'Masculine' : 'Maskulin', 'der Apfel, der Käse, der Schüler', 'apel, keju, siswa'],
      ['die', lang === 'en' ? 'Feminine' : 'Feminin', 'die Schule, die Straße, die Milch', 'sekolah, jalan, susu'],
      ['das', lang === 'en' ? 'Neuter' : 'Neutrum', 'das Buch, das Wasser, das Wörterbuch', 'buku, air, kamus'],
      ['die', 'Plural', 'die Äpfel, die Bücher, die Wolken', 'apel-apel, buku-buku, awan'],
    ];

    return createPositionedElement(
      'table',
      lang === 'en'
        ? 'Table: German Articles (der / die / das)'
        : lang === 'de'
          ? 'Tabelle: Deutsche Artikel (der / die / das)'
          : 'Tabel: Artikel Bahasa Jerman (der / die / das)',
      { headers, rows },
      'de',
      existingElements,
      { width: 520, height: 260 },
      '#fff0e5'
    );
  }

  // Topic-based trilingual vocabulary table
  const topicMatch = /(makanan|food|essen|sekolah|school|schule|alam|nature|natur|salam|greeting|keluarga|family|kata\s+kerja|verb)/i.test(
    lower
  );
  if (topicMatch) {
    const topicInfo = detectVocabTopic(transcript);
    const count = extractCount(transcript, 5, 8);
    const rows = (VOCAB_BANKS[topicInfo.key] ?? VOCAB_BANKS.school)
      .slice(0, count)
      .map((entry) => [entry.id, entry.en, entry.de]);

    return createPositionedElement(
      'table',
      lang === 'en'
        ? `Table: ${topicInfo.displayLabel.en} (ID / EN / DE)`
        : lang === 'de'
          ? `Tabelle: ${topicInfo.displayLabel.de} (ID / EN / DE)`
          : `Tabel: ${topicInfo.displayLabel.id} (ID / EN / DE)`,
      {
        headers: ['Indonesia', 'English', 'Deutsch (Artikel)'],
        rows,
      },
      lang,
      existingElements,
      { width: 520, height: Math.max(220, 100 + rows.length * 36) },
      '#fff0e5'
    );
  }

  // Comparison between two subjects: "perbandingan X dan Y" / "compare X and Y"
  const compareMatch = transcript.match(
    /(?:perbandingan|bandingkan|compare|comparison\s+of|vergleich(?:\s+von)?)\s+(.+?)\s+(?:dan|dengan|vs\.?|versus|and|und)\s+(.+)/i
  );
  if (compareMatch) {
    const left = compareMatch[1].trim();
    const right = compareMatch[2].replace(/[.,!?]+$/, '').trim();
    const headers =
      lang === 'en'
        ? ['Aspect', left, right]
        : lang === 'de'
          ? ['Aspekt', left, right]
          : ['Aspek', left, right];
    const rows =
      lang === 'en'
        ? [
            ['Definition', `Key concept of ${left}`, `Key concept of ${right}`],
            ['Main Feature', `Distinguishing trait of ${left}`, `Distinguishing trait of ${right}`],
            ['Example', `Classroom example for ${left}`, `Classroom example for ${right}`],
          ]
        : lang === 'de'
          ? [
              ['Definition', `Grundidee von ${left}`, `Grundidee von ${right}`],
              ['Merkmal', `Hauptmerkmal von ${left}`, `Hauptmerkmal von ${right}`],
              ['Beispiel', `Beispiel für ${left}`, `Beispiel für ${right}`],
            ]
          : [
              ['Definisi', `Pengertian utama ${left}`, `Pengertian utama ${right}`],
              ['Ciri Utama', `Karakteristik khas ${left}`, `Karakteristik khas ${right}`],
              ['Contoh', `Contoh penggunaan ${left}`, `Contoh penggunaan ${right}`],
            ];

    return createPositionedElement(
      'table',
      lang === 'en'
        ? `Comparison: ${left} vs ${right}`
        : lang === 'de'
          ? `Vergleich: ${left} vs ${right}`
          : `Tabel Perbandingan: ${left} vs ${right}`,
      { headers, rows },
      lang,
      existingElements,
      { width: 520, height: 250 },
      '#fff0e5'
    );
  }

  // General structured table
  const topic = extractTopicPhrase(
    transcript,
    /(?:^|[\s,.;:!?])(?:buatkan|buat|bikin|create|make|generate|erstelle|tabel|table|tabelle|perbandingan|tentang|about|über|a|an|the|eine)(?=$|[\s,.;:!?])/gi
  );
  const label = topic ? topic[0].toUpperCase() + topic.slice(1) : lang === 'en' ? 'Lesson Summary' : lang === 'de' ? 'Zusammenfassung' : 'Ringkasan Materi';

  const headers =
    lang === 'en'
      ? ['Concept', 'Explanation', 'Example']
      : lang === 'de'
        ? ['Begriff', 'Erklärung', 'Beispiel']
        : ['Konsep', 'Penjelasan', 'Contoh'];

  const rows =
    lang === 'en'
      ? [
          ['Key Term 1', `Main idea of ${label}`, 'Add classroom example'],
          ['Key Term 2', `Supporting detail of ${label}`, 'Add sentence example'],
          ['Key Term 3', `Practical use of ${label}`, 'Add dialogue example'],
        ]
      : lang === 'de'
        ? [
            ['Begriff 1', `Hauptidee zu ${label}`, 'Beispielsatz einfügen'],
            ['Begriff 2', `Wichtiges Detail zu ${label}`, 'Anwendung im Unterricht'],
            ['Begriff 3', `Praxisbezug zu ${label}`, 'Dialogbeispiel ergänzen'],
          ]
        : [
            ['Istilah 1', `Konsep inti dari ${label}`, 'Tambahkan contoh kalimat'],
            ['Istilah 2', `Penjelasan pendukung ${label}`, 'Tambahkan contoh dialog'],
            ['Istilah 3', `Penerapan ${label}`, 'Tambahkan latihan singkat'],
          ];

  return createPositionedElement(
    'table',
    lang === 'en'
      ? `Table: ${label}`
      : lang === 'de'
        ? `Tabelle: ${label}`
        : `Tabel: ${label}`,
    { headers, rows },
    lang,
    existingElements,
    { width: 520, height: 240 },
    '#fff0e5'
  );
}

function detectTwoLanguagesForCompare(
  transcript: string,
  fallbackLang: LanguageCode
): [LanguageCode, LanguageCode] {
  const lower = transcript.normalize('NFC').toLowerCase();
  const found: Array<{ code: LanguageCode; idx: number }> = [];

  const idMatch = lower.match(/\b(indonesia|indonesian|indonesisch)\b/i);
  if (idMatch && idMatch.index !== undefined) found.push({ code: 'id', idx: idMatch.index });
  const enMatch = lower.match(/\b(inggris|english|englisch)\b/i);
  if (enMatch && enMatch.index !== undefined) found.push({ code: 'en', idx: enMatch.index });
  const deMatch = lower.match(/\b(jerman|german|deutsch)\b/i);
  if (deMatch && deMatch.index !== undefined) found.push({ code: 'de', idx: deMatch.index });

  found.sort((a, b) => a.idx - b.idx);
  const unique = found.map((f) => f.code);
  if (unique.length >= 2) {
    return [unique[0], unique[1]];
  }
  if (unique.length === 1) {
    const first = unique[0];
    if (first === 'de') return ['id', 'de'];
    if (first === 'en') return ['id', 'en'];
    return ['id', fallbackLang === 'id' ? 'de' : fallbackLang];
  }
  return fallbackLang === 'de' ? ['id', 'de'] : [fallbackLang, 'de'];
}

function extractQuotedOrColonSentence(transcript: string): string {
  const colonIdx = transcript.indexOf(':');
  if (colonIdx !== -1) {
    const after = transcript.slice(colonIdx + 1).trim().replace(/^["'„“]+|["'„“]+$/g, '').trim();
    if (after.length >= 3) return after;
  }
  const quoteMatch = transcript.match(/["'„“]([^"'„“]{4,})["'„“]/);
  if (quoteMatch && quoteMatch[1]) {
    return quoteMatch[1].trim();
  }
  return '';
}

function findLatestSentenceOnBoard(existingElements: BoardElement[]): string {
  for (let i = existingElements.length - 1; i >= 0; i--) {
    const candidates = extractSpeakingCandidatesFromElement(existingElements[i]);
    if (candidates.length > 0 && candidates[0].text) {
      return candidates[0].text;
    }
  }
  return '';
}

function buildVocabCardElement(
  transcript: string,
  targetLang: LanguageCode,
  uiLang: LanguageCode,
  existingElements: BoardElement[]
): BoardElement {
  const count = extractCount(transcript, 4, 8);
  const topicInfo = detectVocabTopic(transcript);
  const specificQuery = extractTopicPhrase(
    transcript,
    /(?:^|[\s,.;:!?])(?:buatkan|buat|bikin|create|make|generate|erstelle|kartu|kosakata|kosa\s+kata|kata|vocab(?:ulary)?|cards?|flashcards?|vokabelkarten?|tema|tentang|mengenai|about|über|dalam|bahasa|in|auf|jerman|german|deutsch|inggris|english|indonesia|indonesian|\d+|satu|dua|tiga|empat|lima|enam|tujuh|delapan)(?=$|[\s,.;:!?])/gi
  );

  // PRD 5.1a rule: pull from bundled dictionary.json (5.12) first when available
  const dictItems = lookupVocabCardsFromDictionary(
    topicInfo.key,
    targetLang,
    count,
    specificQuery
  );

  const items: VocabCardItem[] = [...dictItems];
  const seen = new Set(items.map((it) => it.word.toLowerCase()));

  if (items.length < count) {
    const bank = VOCAB_BANKS[topicInfo.key] ?? VOCAB_BANKS.food;
    for (const entry of bank) {
      if (items.length >= count) break;
      const rawWord = entry[targetLang];
      const cleanWord =
        targetLang === 'de' && entry.article
          ? rawWord.replace(/^(der|die|das)\s+/i, '').trim()
          : rawWord;
      if (seen.has(cleanWord.toLowerCase())) continue;
      seen.add(cleanWord.toLowerCase());
      items.push({
        word: cleanWord,
        ...(targetLang === 'de' && entry.article ? { article: entry.article } : {}),
        meaningId: entry.id,
        meaningEn: entry.en,
        example:
          targetLang === 'de'
            ? entry.exampleDe
            : targetLang === 'en'
              ? entry.exampleEn
              : entry.exampleId,
        exampleTranslation: targetLang === 'id' ? entry.exampleEn : entry.exampleId,
        source: 'ai',
      });
    }
  }

  const langBadge: Record<LanguageCode, string> = {
    id: 'Bahasa Indonesia',
    en: 'English',
    de: 'Deutsch',
  };
  const title =
    uiLang === 'en'
      ? `Vocabulary Cards: ${topicInfo.displayLabel.en} (${langBadge[targetLang]})`
      : uiLang === 'de'
        ? `Vokabelkarten: ${topicInfo.displayLabel.de} (${langBadge[targetLang]})`
        : `Kartu Kosakata: ${topicInfo.displayLabel.id} (${langBadge[targetLang]})`;

  const height = Math.max(240, 110 + items.length * 76);

  return createPositionedElement(
    'vocab_card',
    title,
    {
      topic: topicInfo.displayLabel[uiLang],
      items,
    },
    targetLang,
    existingElements,
    { width: 480, height },
    '#fff7f0',
    true
  );
}

function buildSentenceAnalysisElement(
  transcript: string,
  defaultLang: LanguageCode | undefined,
  existingElements: BoardElement[]
): BoardElement {
  const explicitLang = detectExplicitTargetLanguage(transcript);
  let targetSentence = extractQuotedOrColonSentence(transcript);

  if (!targetSentence) {
    targetSentence = transcript
      .normalize('NFC')
      .replace(
        /^(?:tolong\s+)?(?:buat(?:kan)?\s+)?(?:bedah\s+kalimat|analisis\s+kalimat|uraikan\s+kalimat|analyze\s+sentence|sentence\s+analysis|parse\s+sentence|satzanalyse|analysiere\s+(?:den\s+)?satz|zerlege\s+(?:den\s+)?satz)\s*(?:berikut|ini)?\s*[:\-–]?\s*/i,
        ''
      )
      .replace(/\b(?:dalam\s+bahasa\s+(?:indonesia|inggris|jerman)|in\s+(?:indonesian|english|german)|auf\s+(?:deutsch|englisch|indonesisch))\b/gi, '')
      .trim();
  }

  if (!targetSentence || targetSentence.split(/\s+/).length < 2) {
    targetSentence =
      findLatestSentenceOnBoard(existingElements) ||
      (explicitLang === 'de'
        ? 'Ich lese ein Buch in der Schule.'
        : explicitLang === 'en'
          ? 'She reads a book in the library.'
          : 'Adik membaca buku di perpustakaan.');
  }

  const analysis = analyzeSentenceStructure(
    targetSentence,
    explicitLang ?? undefined
  );

  const titlePrefix: Record<LanguageCode, string> = {
    id: 'Bedah Kalimat (SPOK)',
    en: 'Sentence Analysis (SVO)',
    de: 'Satzanalyse (V2-Regel)',
  };

  return createPositionedElement(
    'sentence_analysis',
    titlePrefix[analysis.language],
    {
      sentence: analysis.sentence,
      parts: analysis.parts,
      grammarNote: analysis.grammarNote,
    },
    analysis.language,
    existingElements,
    { width: 500, height: 230 },
    '#eff6ff',
    true
  );
}

function buildLanguageCompareElement(
  transcript: string,
  fallbackLang: LanguageCode,
  existingElements: BoardElement[]
): BoardElement {
  const [leftLang, rightLang] = detectTwoLanguagesForCompare(transcript, fallbackLang);
  let sentence = extractQuotedOrColonSentence(transcript);

  if (!sentence) {
    const stripped = transcript
      .normalize('NFC')
      .replace(
        /^(?:tolong\s+)?(?:buat(?:kan)?\s+)?(?:bandingkan|perbandingan|compare|vergleiche)\s+(?:kalimat\s+(?:ini|berikut)?|sentence|this\s+sentence|diesen\s+satz)?\s*/i,
        ''
      )
      .replace(
        /\b(?:dalam|ke|in|auf)?\s*(?:bahasa\s+)?(?:indonesia|indonesian|indonesisch|inggris|english|englisch|jerman|german|deutsch)\s*(?:dan|dengan|vs\.?|versus|and|und)\s*(?:bahasa\s+)?(?:indonesia|indonesian|indonesisch|inggris|english|englisch|jerman|german|deutsch)\b/gi,
        ''
      )
      .replace(/^[:\-–\s]+|[:\-–\s]+$/g, '')
      .trim();

    if (stripped.split(/\s+/).length >= 2) {
      sentence = stripped;
    }
  }

  if (!sentence) {
    sentence =
      findLatestSentenceOnBoard(existingElements) ||
      'Saya membaca buku di perpustakaan.';
  }

  const compared = buildLanguageCompareContent(sentence, leftLang, rightLang);

  return createPositionedElement(
    'language_compare',
    `Perbandingan Bahasa (${leftLang.toUpperCase()} ↔ ${rightLang.toUpperCase()})`,
    {
      leftLanguage: compared.leftLanguage,
      rightLanguage: compared.rightLanguage,
      leftSentence: compared.leftSentence,
      rightSentence: compared.rightSentence,
      leftParts: compared.leftParts,
      rightParts: compared.rightParts,
      orderHighlights: compared.orderHighlights,
      summaryNote: compared.summaryNote,
    },
    rightLang,
    existingElements,
    { width: 560, height: 300 },
    '#fff5f5',
    true
  );
}

export function buildEmptyLanguageFallbackElement(
  transcript: string,
  lang: LanguageCode,
  existingElements: BoardElement[] = []
): BoardElement {
  const lower = (transcript ?? '').toLowerCase();
  if (/(bedah\s+kalimat|analisis\s+kalimat|sentence\s+analysis|analyze\s+sentence|satzanalyse)/i.test(lower)) {
    const tpl = buildSentenceAnalysisTemplate(lang);
    return createPositionedElement(
      'sentence_analysis',
      tpl.title,
      tpl.content,
      lang,
      existingElements,
      { width: 500, height: 230 },
      '#eff6ff',
      true
    );
  }
  if (/(bandingkan|perbandingan\s+kalimat|compare\s+sentence|vergleiche)/i.test(lower)) {
    const [leftLang, rightLang] = detectTwoLanguagesForCompare(transcript, lang);
    const tpl = buildLanguageCompareTemplate(leftLang, rightLang);
    return createPositionedElement(
      'language_compare',
      tpl.title,
      tpl.content,
      rightLang,
      existingElements,
      { width: 560, height: 280 },
      '#fff5f5',
      true
    );
  }
  const tpl = buildVocabCardTemplate(lang);
  return createPositionedElement(
    'vocab_card',
    tpl.title,
    tpl.content,
    lang,
    existingElements,
    { width: 480, height: 260 },
    '#fff7f0',
    true
  );
}

/**
 * Deterministic <10ms local fast-path voice command parser.
 * Requires ZERO API keys and converts Indonesian, English, or German voice commands
 * into structured whiteboard elements or a create_quiz intent.
 */
export function parseVoiceCommandFastPath(
  transcript: string,
  defaultLang?: LanguageCode,
  existingElements: BoardElement[] = []
): VoiceCommandResult {
  const cleanTranscript = (transcript ?? '').normalize('NFC').trim();
  const resolvedLang = resolveCommandLanguage(cleanTranscript, defaultLang);

  if (!cleanTranscript) {
    return {
      ok: false,
      intent: 'text',
      elements: [],
      language: resolvedLang,
      source: 'fast-path',
      error: 'Voice command transcript is empty.',
      canUseManual: true,
    };
  }

  const lower = cleanTranscript.toLowerCase();

  // 1. Quiz trigger (check before generic verbs so "buat kuis 5 soal" routes cleanly)
  if (
    /\b(buat(?:kan)?\s+kuis|bikin\s+kuis|kuis|buat(?:kan)?\s+\d*\s*soal|create\s+(?:a\s+)?quiz|make\s+(?:a\s+)?quiz|generate\s+(?:a\s+)?quiz|quiz\s+erstellen|erstelle\s+(?:ein\s+)?quiz|\bquiz\b)/i.test(
      lower
    ) &&
    !/(peta\s+konsep|mind\s*map|diagram|tabel|table|tabelle|kartu\s+kosakata|bedah\s+kalimat)/i.test(lower)
  ) {
    const quizCount = extractCount(cleanTranscript, 5, 15);
    const quizTopic = extractTopicPhrase(
      cleanTranscript,
      /(?:^|[\s,.;:!?])(?:buatkan|buat|bikin|create|make|generate|erstelle|mach|kuis|quiz|soal|pertanyaan|questions?|fragen|tentang|mengenai|about|über|mit|with|of|a|an|ein|\d+|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|one|two|three|four|five|six|seven|eight|nine|ten|eins|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn)(?=$|[\s,.;:!?])/gi
    );

    return {
      ok: true,
      intent: 'create_quiz',
      quizCount,
      ...(quizTopic ? { quizTopic } : {}),
      elements: [],
      language: resolvedLang,
      source: 'fast-path',
    };
  }

  // 1a. PRD 5.1a Elemen 2 — Bedah kalimat (ID: SPOK, EN: SVO, DE: V2)
  if (
    /(bedah\s+kalimat|analisis\s+kalimat|uraikan\s+kalimat|\bspok\b|analyze\s+sentence|sentence\s+analysis|parse\s+sentence|satzanalyse|analysiere\s+(?:den\s+)?satz|zerlege\s+(?:den\s+)?satz)/i.test(
      lower
    )
  ) {
    const element = buildSentenceAnalysisElement(
      cleanTranscript,
      defaultLang,
      existingElements
    );
    return {
      ok: true,
      intent: 'sentence_analysis',
      elements: [element],
      language: element.language ?? resolvedLang,
      source: 'fast-path',
    };
  }

  // 1b. PRD 5.1a Elemen 3 — Perbandingan dua bahasa berdampingan
  if (
    /(bandingkan\s+kalimat|perbandingan\s+(?:dua\s+)?bahasa|compare\s+(?:this\s+)?sentence|sentence\s+comparison|vergleiche\s+(?:diesen\s+)?satz)/i.test(
      lower
    ) ||
    (/(bandingkan|compare|vergleiche)/i.test(lower) &&
      /(indonesia|indonesian|indonesisch|inggris|english|englisch|jerman|german|deutsch)/i.test(lower) &&
      !/\b(tabel|table|tabelle)\b/i.test(lower))
  ) {
    const element = buildLanguageCompareElement(
      cleanTranscript,
      resolvedLang,
      existingElements
    );
    return {
      ok: true,
      intent: 'language_compare',
      elements: [element],
      language: element.language ?? resolvedLang,
      source: 'fast-path',
    };
  }

  // 1c. PRD 5.1a Elemen 1 — Kartu kosakata (pulls from bundled dictionary.json first)
  if (
    /(kartu\s+kosakata|kartu\s+kosa\s+kata|kartu\s+kata|vocab(?:ulary)?\s+cards?|flashcards?|vokabelkarten?)/i.test(
      lower
    )
  ) {
    const explicitLang = detectExplicitTargetLanguage(cleanTranscript);
    const targetLang = explicitLang ?? resolvedLang;
    const uiLang = defaultLang ?? detectLanguage(cleanTranscript);
    const element = buildVocabCardElement(
      cleanTranscript,
      targetLang,
      uiLang,
      existingElements
    );
    return {
      ok: true,
      intent: 'vocab_card',
      elements: [element],
      language: targetLang,
      source: 'fast-path',
    };
  }

  // 2. Concept map trigger
  if (
    /(peta\s+konsep|mind\s*map|mindmap|diagram|konsep|bagan|konzeptkarte|begriffskarte)/i.test(
      lower
    )
  ) {
    const mapData = buildConceptMapData(cleanTranscript, resolvedLang);
    const element = createPositionedElement(
      'concept_map',
      mapData.title,
      {
        center: mapData.center,
        nodes: mapData.nodes,
      },
      resolvedLang,
      existingElements,
      { width: 480, height: 300 },
      '#e0ecff'
    );

    return {
      ok: true,
      intent: 'concept_map',
      elements: [element],
      language: resolvedLang,
      source: 'fast-path',
    };
  }

  // 3. Table trigger
  if (/(buat(?:kan)?\s+tabel|bikin\s+tabel|\btabel\b|create\s+(?:a\s+)?table|make\s+(?:a\s+)?table|\btable\b|\btabelle\b|perbandingan|comparison|vergleich)/i.test(lower)) {
    const element = buildTableElement(
      cleanTranscript,
      resolvedLang,
      existingElements
    );
    return {
      ok: true,
      intent: 'table',
      elements: [element],
      language: element.language ?? resolvedLang,
      source: 'fast-path',
    };
  }

  // 4. Vocabulary list trigger
  if (
    /(kosakata|kosa\s+kata|daftar\s+kata|kata\s+benda|kata\s+kerja|vocabulary|vocab|\bwords\b|wortschatz|vokabeln|wörter)/i.test(
      lower
    ) ||
    /\b(tulis(?:kan)?|sebutkan|berikan|write|list|schreib(?:e)?|nenne)\b.*\b(\d+|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|one|two|three|four|five|six|seven|eight|nine|ten|eins|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn)\b.*\b(kata|words?|wörter|vokabeln)\b/i.test(
      lower
    )
  ) {
    const explicitLang = detectExplicitTargetLanguage(cleanTranscript);
    const targetLang = explicitLang ?? resolvedLang;
    const uiLang = defaultLang ?? detectLanguage(cleanTranscript);
    const element = buildVocabularyListElement(
      cleanTranscript,
      targetLang,
      uiLang,
      existingElements
    );

    return {
      ok: true,
      intent: 'vocabulary_list',
      elements: [element],
      language: targetLang,
      source: 'fast-path',
    };
  }

  // 5. Default fallback: clean formatted text note on the board
  const titlePrefix: Record<LanguageCode, string> = {
    id: 'Catatan Papan',
    en: 'Board Note',
    de: 'Tafelnotiz',
  };
  const formattedText =
    cleanTranscript[0].toUpperCase() + cleanTranscript.slice(1);

  const textElement = createPositionedElement(
    'text',
    titlePrefix[resolvedLang],
    { text: formattedText },
    resolvedLang,
    existingElements,
    { width: 440, height: 160 },
    '#fff0e5'
  );

  return {
    ok: true,
    intent: 'text',
    elements: [textElement],
    language: resolvedLang,
    source: 'fast-path',
  };
}

interface LlmVoicePayload {
  intent?: VoiceCommandIntent;
  title?: string;
  type?: BoardElementType;
  content?: Record<string, unknown>;
  quizCount?: number;
}

async function tryLlmVoiceInterpretation(
  transcript: string,
  language: LanguageCode,
  existingElements: BoardElement[]
): Promise<VoiceCommandResult | null> {
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  if (!openaiKey && !geminiKey) return null;

  const systemPrompt = [
    'You convert a language teacher voice command into a structured JSON whiteboard action.',
    'Return ONLY valid JSON with shape:',
    '{ "intent": "concept_map"|"vocabulary_list"|"table"|"create_quiz"|"text", "title": "...", "type": "concept_map"|"list"|"table"|"text", "content": {...}, "quizCount": 5 }',
    'Content shapes:',
    '- concept_map: { "center": "...", "nodes": [{ "id": "n1", "label": "...", "description": "..." }] }',
    '- list: { "topic": "...", "items": [{ "text": "...", "article": "der|die|das (optional)", "translation": "...", "example": "..." }] }',
    '- table: { "headers": ["..."], "rows": [["..."]] }',
    '- text: { "text": "..." }',
    `Respond in language "${language}" unless the command specifies another language. Preserve UTF-8 German umlauts (ä, ö, ü) and ß.`,
  ].join('\n');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);

  try {
    let rawJsonText: string | undefined;

    if (openaiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
          temperature: 0.2,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: transcript },
          ],
        }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      rawJsonText = data.choices?.[0]?.message?.content;
    } else if (geminiKey) {
      const model =
        process.env.GEMINI_MODEL?.trim() ||
        process.env.NOLA_AI_MODEL?.trim() ||
        'gemini-3.5-flash-lite';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: `${systemPrompt}\n\nCommand: ${transcript}` }],
            },
          ],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    }

    if (!rawJsonText) return null;

    const cleaned = rawJsonText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '');
    const parsed = JSON.parse(cleaned) as LlmVoicePayload;

    if (parsed.intent === 'create_quiz') {
      return {
        ok: true,
        intent: 'create_quiz',
        quizCount: Math.min(15, Math.max(1, Number(parsed.quizCount) || 5)),
        elements: [],
        language,
        source: 'llm',
      };
    }

    type AllowedLlmElementType = 'concept_map' | 'list' | 'table' | 'text';
    const allowedTypes: ReadonlyArray<AllowedLlmElementType> = [
      'concept_map',
      'list',
      'table',
      'text',
    ];
    const elType: AllowedLlmElementType =
      parsed.type && allowedTypes.includes(parsed.type as AllowedLlmElementType)
        ? (parsed.type as AllowedLlmElementType)
        : 'text';

    if (!parsed.content || typeof parsed.content !== 'object') {
      return null;
    }

    const element = createPositionedElement(
      elType,
      (parsed.title || 'AI Board Element').normalize('NFC'),
      parsed.content,
      language,
      existingElements,
      elType === 'table'
        ? { width: 520, height: 260 }
        : elType === 'concept_map'
          ? { width: 480, height: 300 }
          : { width: 460, height: 220 },
      elType === 'concept_map' ? '#e0ecff' : elType === 'list' ? '#f0f9ff' : '#fff0e5'
    );

    const mappedIntent: VoiceCommandIntent =
      parsed.intent ?? (elType === 'list' ? 'vocabulary_list' : elType);

    return {
      ok: true,
      intent: mappedIntent,
      elements: [element],
      language,
      source: 'llm',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Full voice command interpreter:
 * 1. Runs ultra-fast local fast-path first (<10ms, zero API keys).
 * 2. If command was not a structured fast-path command (or `preferLlm: true`) and
 *    OPENAI_API_KEY / GEMINI_API_KEY is configured, calls server-side LLM with 4s timeout.
 * 3. On failure or timeout, gracefully falls back without crashing and flags `canUseManual: true`.
 */
export async function interpretVoiceCommand(
  transcript: string,
  options?: InterpretVoiceOptions
): Promise<VoiceCommandResult> {
  const defaultLang = options?.language;
  const existingElements = options?.existingElements ?? [];
  const fallbackLang = resolveCommandLanguage(transcript ?? '', defaultLang);

  if (options?.simulateFailure) {
    const fallbackTemplate = buildEmptyLanguageFallbackElement(
      transcript ?? '',
      fallbackLang,
      existingElements
    );
    return {
      ok: false,
      intent: fallbackTemplate.type as VoiceCommandIntent,
      elements: [],
      fallbackTemplate,
      language: fallbackLang,
      source: 'fallback',
      error:
        'AI voice processing unavailable (simulated failure). You can use the blank template or edit the whiteboard manually.',
      canUseManual: true,
    };
  }

  if (!transcript || !transcript.trim()) {
    return {
      ok: false,
      intent: 'text',
      elements: [],
      language: fallbackLang,
      source: 'fallback',
      error: 'No voice transcript received. Please try speaking again or type manually.',
      canUseManual: true,
    };
  }

  const fastResult = parseVoiceCommandFastPath(
    transcript,
    defaultLang,
    existingElements
  );

  // Instant fast-path for all structured commands unless LLM is explicitly preferred
  const isStructuredMatch = fastResult.intent !== 'text';
  if (isStructuredMatch && !options?.preferLlm) {
    return fastResult;
  }

  // Optional LLM path when server API key is configured
  const hasLlmKey = Boolean(
    process.env.OPENAI_API_KEY?.trim() || process.env.GEMINI_API_KEY?.trim()
  );
  if (hasLlmKey) {
    const llmResult = await tryLlmVoiceInterpretation(
      transcript.normalize('NFC').trim(),
      fastResult.language,
      existingElements
    );
    if (llmResult && llmResult.ok) {
      return llmResult;
    }
    return {
      ...fastResult,
      canUseManual: true,
      message: 'LLM unavailable or timed out; used local fast-path parser.',
    };
  }

  return fastResult;
}
