import bundledDictionaryRaw from '@/data/dictionary.json';
import { detectLanguage, translateWithGlossary } from '@/lib/ai/translator';
import type {
  BoardElement,
  DictionaryEntry,
  LanguageCode,
  LanguageOrderHighlight,
  SentencePart,
  SentencePartRole,
  VocabCardItem,
} from '@/types';

const BUNDLED_DICTIONARY = bundledDictionaryRaw as DictionaryEntry[];

// ============================================================================
// Role Labels per Language (PRD 5.1a Elemen 2)
// ============================================================================

export const SENTENCE_ROLE_LABELS: Record<LanguageCode, Record<SentencePartRole, string>> = {
  id: {
    subject: 'Subjek',
    verb: 'Predikat',
    object: 'Objek',
    adverbial: 'Keterangan',
  },
  en: {
    subject: 'Subject',
    verb: 'Verb',
    object: 'Object',
    adverbial: 'Adverbial',
  },
  de: {
    subject: 'Subjekt',
    verb: 'Verb (Pos. 2)',
    object: 'Objekt',
    adverbial: 'Angabe',
  },
};

// ============================================================================
// Elemen 1: Kartu Kosakata (pulls from bundled dictionary.json first per 5.1a)
// ============================================================================

const TOPIC_KEYWORDS: Record<string, string[]> = {
  food: [
    'apfel', 'apple', 'apel', 'brot', 'bread', 'roti', 'käse', 'cheese', 'keju',
    'wasser', 'water', 'air', 'milch', 'milk', 'susu', 'gemüse', 'vegetable', 'sayur',
    'kaffee', 'coffee', 'kopi', 'tee', 'tea', 'teh', 'reis', 'rice', 'nasi',
    'kuchen', 'cake', 'kue', 'suppe', 'soup', 'sup', 'obst', 'fruit', 'buah',
    'frühstück', 'breakfast', 'sarapan', 'essen', 'eat', 'makan', 'trinken', 'drink', 'minum',
    'zucker', 'sugar', 'gula', 'salz', 'salt', 'garam', 'ei', 'egg', 'telur',
  ],
  school: [
    'schule', 'school', 'sekolah', 'buch', 'book', 'buku', 'lehrer', 'teacher', 'guru',
    'schüler', 'student', 'siswa', 'klasse', 'class', 'kelas', 'tafel', 'board', 'papan',
    'wörterbuch', 'dictionary', 'kamus', 'stift', 'pen', 'pulpen', 'heft', 'notebook',
    'prüfung', 'exam', 'ujian', 'bibliothek', 'library', 'perpustakaan', 'lernen', 'learn', 'belajar',
    'lesen', 'read', 'membaca', 'schreiben', 'write', 'menulis', 'frage', 'question', 'pertanyaan',
  ],
  family: [
    'familie', 'family', 'keluarga', 'mutter', 'mother', 'ibu', 'vater', 'father', 'ayah',
    'bruder', 'brother', 'kakak', 'schwester', 'sister', 'adik', 'kind', 'child', 'anak',
    'eltern', 'parents', 'orang tua', 'freund', 'friend', 'teman', 'haus', 'house', 'rumah',
  ],
  nature: [
    'wasser', 'water', 'air', 'sonne', 'sun', 'matahari', 'regen', 'rain', 'hujan',
    'wolke', 'cloud', 'awan', 'baum', 'tree', 'pohon', 'blume', 'flower', 'bunga',
    'fluss', 'river', 'sungai', 'berg', 'mountain', 'gunung', 'meer', 'sea', 'laut',
    'wetter', 'weather', 'cuaca', 'wind', 'angin',
  ],
  greetings: [
    'hallo', 'hello', 'halo', 'morgen', 'morning', 'pagi', 'abend', 'evening', 'malam',
    'danke', 'thank', 'terima kasih', 'bitte', 'please', 'tolong', 'tschüss', 'goodbye',
    'entschuldigung', 'sorry', 'maaf', 'willkommen', 'welcome', 'selamat',
  ],
  verbs: [
    'lesen', 'read', 'membaca', 'schreiben', 'write', 'menulis', 'lernen', 'learn', 'belajar',
    'sprechen', 'speak', 'berbicara', 'hören', 'listen', 'mendengar', 'essen', 'eat', 'makan',
    'trinken', 'drink', 'minum', 'gehen', 'go', 'pergi', 'verstehen', 'understand', 'memahami',
  ],
};

function dictionaryEntryToVocabCardItem(entry: DictionaryEntry): VocabCardItem {
  const bareWord = entry.word.trim();
  const displayWord =
    entry.language === 'de' && entry.article && !/^(der|die|das)\s+/i.test(bareWord)
      ? bareWord
      : bareWord;

  return {
    word: displayWord,
    ...(entry.language === 'de' && entry.article ? { article: entry.article } : {}),
    meaningId: entry.translations.id || entry.definition.id || bareWord,
    meaningEn: entry.translations.en || undefined,
    example: entry.example.sentence || '',
    exampleTranslation: entry.example.translations.id || entry.example.translations.en || undefined,
    source: 'dictionary',
  };
}

export function lookupVocabCardsFromDictionary(
  topicKey: string,
  targetLang: LanguageCode,
  count: number,
  specificQuery?: string
): VocabCardItem[] {
  const langEntries = BUNDLED_DICTIONARY.filter((e) => e.language === targetLang);
  const picked: DictionaryEntry[] = [];
  const seenWords = new Set<string>();

  const addEntry = (entry: DictionaryEntry) => {
    const k = entry.word.toLowerCase();
    if (seenWords.has(k)) return;
    seenWords.add(k);
    picked.push(entry);
  };

  // 1. Direct word / query match if user named specific word(s)
  if (specificQuery) {
    const qTokens = specificQuery
      .normalize('NFC')
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((t) => t.length >= 3);

    for (const entry of langEntries) {
      const hay = [
        entry.word,
        entry.translations.id,
        entry.translations.en,
        entry.translations.de,
      ]
        .join(' ')
        .toLowerCase();
      if (qTokens.some((tok) => hay.includes(tok))) {
        addEntry(entry);
        if (picked.length >= count) break;
      }
    }
  }

  // 2. Topic-based lookup in bundled dictionary
  if (picked.length < count) {
    const keywords = TOPIC_KEYWORDS[topicKey] ?? TOPIC_KEYWORDS.food;
    for (const entry of langEntries) {
      const hay = [
        entry.word,
        entry.translations.id,
        entry.translations.en,
        entry.translations.de,
        entry.definition.id,
        entry.definition.en,
      ]
        .join(' ')
        .toLowerCase();
      if (keywords.some((kw) => hay.includes(kw))) {
        addEntry(entry);
        if (picked.length >= count) break;
      }
    }
  }

  // 3. For German food/school, prioritize nouns with der/die/das articles
  if (targetLang === 'de') {
    picked.sort((a, b) => Number(Boolean(b.article)) - Number(Boolean(a.article)));
  }

  return picked.slice(0, count).map(dictionaryEntryToVocabCardItem);
}

export function buildVocabCardTemplate(lang: LanguageCode): {
  title: string;
  content: Record<string, unknown>;
} {
  return {
    title:
      lang === 'de'
        ? 'Kartu Kosakata (Deutsch)'
        : lang === 'en'
          ? 'Vocabulary Cards (English)'
          : 'Kartu Kosakata (Indonesia)',
    content: {
      topic: '',
      items: [
        {
          word: '',
          ...(lang === 'de' ? { article: 'der' } : {}),
          meaningId: '',
          example: '',
          source: 'manual',
        },
      ] satisfies VocabCardItem[],
    },
  };
}

// ============================================================================
// Elemen 2: Bedah Kalimat (ID: SPOK, EN: SVO+Adv, DE: Subjekt/Verb Pos.2/Objekt/Angabe)
// ============================================================================

const ID_PREPOSITIONS = new Set([
  'di', 'ke', 'dari', 'pada', 'dengan', 'untuk', 'dalam', 'karena', 'ketika',
  'saat', 'sejak', 'hingga', 'sampai', 'setiap', 'tiap', 'besok', 'kemarin',
  'tadi', 'sekarang', 'nanti', 'hari', 'pagi', 'siang', 'sore', 'malam',
]);

const ID_COMMON_VERBS = new Set([
  'membaca', 'menulis', 'belajar', 'makan', 'minum', 'membeli', 'memasak',
  'pergi', 'datang', 'tidur', 'bermain', 'bekerja', 'berbicara', 'mendengar',
  'mendengarkan', 'melihat', 'menonton', 'mengajar', 'mengerjakan', 'membawa',
  'membuat', 'mengambil', 'mengirim', 'membantu', 'menjelaskan', 'memahami',
  'menyukai', 'suka', 'ingin', 'bisa', 'dapat', 'harus', 'sedang', 'telah',
  'sudah', 'akan', 'meminjam', 'menyimpan', 'menjawab', 'bertanya', 'berjalan',
  'berlari', 'duduk', 'berdiri', 'tinggal', 'menggunakan', 'memakai', 'mencari',
]);

const EN_PREPOSITIONS = new Set([
  'in', 'at', 'on', 'to', 'from', 'with', 'for', 'by', 'under', 'over',
  'near', 'after', 'before', 'during', 'every', 'today', 'yesterday',
  'tomorrow', 'always', 'often', 'sometimes', 'usually', 'here', 'there', 'now',
]);

const EN_AUX_OR_VERBS = new Set([
  'am', 'is', 'are', 'was', 'were', 'be', 'have', 'has', 'had', 'do', 'does', 'did',
  'can', 'will', 'would', 'should', 'must', 'may', 'might',
  'read', 'reads', 'reading', 'write', 'writes', 'wrote', 'learn', 'learns', 'learned',
  'study', 'studies', 'studied', 'eat', 'eats', 'ate', 'drink', 'drinks', 'drank',
  'buy', 'buys', 'bought', 'cook', 'cooks', 'cooked', 'play', 'plays', 'played',
  'go', 'goes', 'went', 'speak', 'speaks', 'spoke', 'listen', 'listens', 'watch', 'watches',
  'teach', 'teaches', 'taught', 'like', 'likes', 'love', 'loves', 'make', 'makes', 'made',
  'take', 'takes', 'took', 'see', 'sees', 'saw', 'help', 'helps', 'explain', 'explains',
  'use', 'uses', 'need', 'needs', 'want', 'wants', 'live', 'lives', 'work', 'works',
  'visit', 'visits', 'visited', 'bring', 'brings', 'open', 'opens', 'borrow', 'borrows',
]);

const DE_PREPOSITIONS_OR_ADVERBS = new Set([
  'in', 'im', 'an', 'am', 'auf', 'aus', 'bei', 'beim', 'mit', 'nach', 'seit',
  'von', 'vom', 'zu', 'zum', 'zur', 'für', 'über', 'unter', 'vor', 'hinter',
  'neben', 'zwischen', 'durch', 'heute', 'gestern', 'morgen', 'jetzt', 'immer',
  'oft', 'gern', 'gerne', 'hier', 'dort', 'jeden', 'jedes', 'jede', 'täglich',
  'abends', 'morgens', 'mittags', 'montags',
]);

const DE_PRONOUNS_NOM = new Set([
  'ich', 'du', 'er', 'sie', 'es', 'wir', 'ihr', 'man',
]);

const DE_COMMON_VERBS = new Set([
  'bin', 'bist', 'ist', 'sind', 'seid', 'war', 'waren',
  'habe', 'hast', 'hat', 'haben', 'habt', 'hatte',
  'lese', 'liest', 'lesen', 'lest', 'schreibe', 'schreibst', 'schreibt', 'schreiben',
  'lerne', 'lernst', 'lernt', 'lernen', 'esse', 'isst', 'essen', 'esst',
  'trinke', 'trinkst', 'trinkt', 'trinken', 'kaufe', 'kaufst', 'kauft', 'kaufen',
  'koche', 'kochst', 'kocht', 'kochen', 'spiele', 'spielst', 'spielt', 'spielen',
  'gehe', 'gehst', 'geht', 'gehen', 'fahre', 'fährst', 'fährt', 'fahren',
  'spreche', 'sprichst', 'spricht', 'sprechen', 'höre', 'hörst', 'hört', 'hören',
  'sehe', 'siehst', 'sieht', 'sehen', 'mache', 'machst', 'macht', 'machen',
  'verstehe', 'verstehst', 'versteht', 'verstehen', 'erkläre', 'erklärt', 'erklären',
  'mag', 'möchte', 'kann', 'kannst', 'können', 'muss', 'müssen', 'will', 'wollen',
  'wohne', 'wohnst', 'wohnt', 'wohnen', 'arbeite', 'arbeitet', 'arbeiten',
  'suche', 'sucht', 'suchen', 'brauche', 'braucht', 'brauchen', 'besuche', 'besucht',
]);

const DE_ARTICLES = new Set([
  'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer',
  'mein', 'meine', 'meinen', 'dein', 'deine', 'sein', 'seine', 'ihr', 'ihre', 'unser', 'unsere',
]);

function stripPunct(word: string): string {
  return word.replace(/^[.,!?;:"'()„“]+|[.,!?;:"'()„“]+$/g, '');
}

function isIndonesianVerbToken(token: string): boolean {
  const clean = stripPunct(token).toLowerCase();
  if (!clean) return false;
  if (ID_COMMON_VERBS.has(clean)) return true;
  if (/^(me|mem|men|meng|meny|ber|di|ter)[a-z]{3,}$/.test(clean) && clean !== 'dengan' && clean !== 'dalam') {
    return true;
  }
  return false;
}

function isEnglishVerbToken(token: string): boolean {
  const clean = stripPunct(token).toLowerCase();
  if (!clean) return false;
  if (EN_AUX_OR_VERBS.has(clean)) return true;
  if (/^[a-z]{3,}(ing|ed)$/.test(clean)) return true;
  return false;
}

function isGermanVerbToken(token: string): boolean {
  const clean = stripPunct(token).toLowerCase();
  if (!clean) return false;
  if (DE_COMMON_VERBS.has(clean)) return true;
  return false;
}

export interface SentenceAnalysisResult {
  sentence: string;
  language: LanguageCode;
  parts: SentencePart[];
  grammarNote: string;
}

export function analyzeSentenceStructure(
  rawSentence: string,
  explicitLang?: LanguageCode
): SentenceAnalysisResult {
  const sentence = rawSentence.normalize('NFC').replace(/\s+/g, ' ').trim();
  const language: LanguageCode = explicitLang ?? detectLanguage(sentence);
  const labels = SENTENCE_ROLE_LABELS[language];

  const cleanNoTrail = sentence.replace(/[.!?]+$/, '').trim();
  const tokens = cleanNoTrail.split(/\s+/).filter(Boolean);

  if (tokens.length === 0) {
    return {
      sentence,
      language,
      parts: [],
      grammarNote: '',
    };
  }

  if (tokens.length === 1) {
    return {
      sentence,
      language,
      parts: [{ text: tokens[0], role: 'subject', label: labels.subject }],
      grammarNote:
        language === 'de'
          ? 'Füge ein Verb an Position 2 hinzu (V2-Regel).'
          : language === 'en'
            ? 'Add a verb and object to form an English SVO sentence.'
            : 'Tambahkan predikat dan objek untuk membentuk pola SPOK.',
    };
  }

  // ---- GERMAN (DE): V2 rule (Verb always at position 2!) ----
  if (language === 'de') {
    const firstClean = stripPunct(tokens[0]).toLowerCase();
    const firstIsFrontedAdverbial =
      DE_PREPOSITIONS_OR_ADVERBS.has(firstClean) && !DE_PRONOUNS_NOM.has(firstClean);

    // Find verb index (in German main clauses, verb is position 2 = slot index 1,
    // or right after a 2-word NP subject like "Der Lehrer" or "Mein Bruder" or 2-3 word fronted PP "In der Schule")
    let verbIdx = -1;
    for (let i = 1; i < tokens.length; i++) {
      if (isGermanVerbToken(tokens[i])) {
        verbIdx = i;
        break;
      }
    }
    if (verbIdx === -1) {
      // Fallback V2 placement: after article+noun (idx 2) or after single word (idx 1)
      verbIdx = DE_ARTICLES.has(firstClean) && tokens.length >= 3 ? 2 : 1;
    }

    const parts: SentencePart[] = [];

    if (firstIsFrontedAdverbial) {
      // Inverted V2 order: Angabe (Pos 1) + Verb (Pos 2) + Subjekt + Objekt
      parts.push({
        text: tokens.slice(0, verbIdx).join(' '),
        role: 'adverbial',
        label: labels.adverbial,
      });
      parts.push({
        text: tokens[verbIdx],
        role: 'verb',
        label: labels.verb,
      });

      const rest = tokens.slice(verbIdx + 1);
      if (rest.length > 0) {
        const subjEnd =
          DE_ARTICLES.has(stripPunct(rest[0]).toLowerCase()) && rest.length >= 2 ? 2 : 1;
        parts.push({
          text: rest.slice(0, subjEnd).join(' '),
          role: 'subject',
          label: labels.subject,
        });
        const afterSubj = rest.slice(subjEnd);
        if (afterSubj.length > 0) {
          const advIdx = afterSubj.findIndex((t) =>
            DE_PREPOSITIONS_OR_ADVERBS.has(stripPunct(t).toLowerCase())
          );
          if (advIdx > 0) {
            parts.push({
              text: afterSubj.slice(0, advIdx).join(' '),
              role: 'object',
              label: labels.object,
            });
            parts.push({
              text: afterSubj.slice(advIdx).join(' '),
              role: 'adverbial',
              label: labels.adverbial,
            });
          } else if (advIdx === 0) {
            parts.push({
              text: afterSubj.join(' '),
              role: 'adverbial',
              label: labels.adverbial,
            });
          } else {
            parts.push({
              text: afterSubj.join(' '),
              role: 'object',
              label: labels.object,
            });
          }
        }
      }

      return {
        sentence,
        language,
        parts,
        grammarNote:
          'Aturan V2 Jerman (Inversi): karena keterangan di posisi 1, kata kerja tetap di posisi ke-2 dan subjek berpindah tepat setelah kata kerja.',
      };
    }

    // Standard German V2: Subjekt (Pos 1) + Verb (Pos 2) + Objekt + Angabe
    parts.push({
      text: tokens.slice(0, verbIdx).join(' '),
      role: 'subject',
      label: labels.subject,
    });
    parts.push({
      text: tokens[verbIdx],
      role: 'verb',
      label: labels.verb,
    });

    const rest = tokens.slice(verbIdx + 1);
    if (rest.length > 0) {
      const advIdx = rest.findIndex((t) =>
        DE_PREPOSITIONS_OR_ADVERBS.has(stripPunct(t).toLowerCase())
      );
      if (advIdx > 0) {
        parts.push({
          text: rest.slice(0, advIdx).join(' '),
          role: 'object',
          label: labels.object,
        });
        parts.push({
          text: rest.slice(advIdx).join(' '),
          role: 'adverbial',
          label: labels.adverbial,
        });
      } else if (advIdx === 0) {
        parts.push({
          text: rest.join(' '),
          role: 'adverbial',
          label: labels.adverbial,
        });
      } else {
        parts.push({
          text: rest.join(' '),
          role: 'object',
          label: labels.object,
        });
      }
    }

    return {
      sentence,
      language,
      parts,
      grammarNote:
        'Aturan V2 Bahasa Jerman: kata kerja konjugasi selalu berada di posisi kedua kalimat berita.',
    };
  }

  // ---- ENGLISH (EN): Subject + Verb + Object (+ Adverbial) ----
  if (language === 'en') {
    let verbStart = -1;
    let verbEnd = -1;

    for (let i = 1; i < tokens.length; i++) {
      if (isEnglishVerbToken(tokens[i])) {
        verbStart = i;
        verbEnd = i + 1;
        // Include compound auxiliary + main verb (e.g., "is reading", "can speak", "will learn")
        while (verbEnd < tokens.length && isEnglishVerbToken(tokens[verbEnd])) {
          verbEnd += 1;
        }
        break;
      }
    }

    if (verbStart === -1) {
      const firstLow = stripPunct(tokens[0]).toLowerCase();
      verbStart =
        ['the', 'a', 'an', 'my', 'your', 'our', 'his', 'her', 'this', 'that'].includes(firstLow) &&
        tokens.length >= 3
          ? 2
          : 1;
      verbEnd = Math.min(tokens.length, verbStart + 1);
    }

    const parts: SentencePart[] = [
      {
        text: tokens.slice(0, verbStart).join(' '),
        role: 'subject',
        label: labels.subject,
      },
      {
        text: tokens.slice(verbStart, verbEnd).join(' '),
        role: 'verb',
        label: labels.verb,
      },
    ];

    const rest = tokens.slice(verbEnd);
    if (rest.length > 0) {
      const advIdx = rest.findIndex((t) =>
        EN_PREPOSITIONS.has(stripPunct(t).toLowerCase())
      );
      if (advIdx > 0) {
        parts.push({
          text: rest.slice(0, advIdx).join(' '),
          role: 'object',
          label: labels.object,
        });
        parts.push({
          text: rest.slice(advIdx).join(' '),
          role: 'adverbial',
          label: labels.adverbial,
        });
      } else if (advIdx === 0) {
        parts.push({
          text: rest.join(' '),
          role: 'adverbial',
          label: labels.adverbial,
        });
      } else {
        parts.push({
          text: rest.join(' '),
          role: 'object',
          label: labels.object,
        });
      }
    }

    return {
      sentence,
      language,
      parts,
      grammarNote:
        'English SVO structure: Subject precedes the main Verb, followed by Object and optional Adverbial.',
    };
  }

  // ---- INDONESIAN (ID): Subjek + Predikat + Objek + Keterangan (SPOK) ----
  let verbStart = -1;
  let verbEnd = -1;

  for (let i = 1; i < tokens.length; i++) {
    if (isIndonesianVerbToken(tokens[i])) {
      verbStart = i;
      verbEnd = i + 1;
      // Handle aspect/modal markers before verb: "sedang membaca", "akan belajar", "ingin makan"
      const curLow = stripPunct(tokens[i]).toLowerCase();
      if (
        ['sedang', 'sudah', 'telah', 'akan', 'ingin', 'bisa', 'dapat', 'harus', 'suka'].includes(
          curLow
        ) &&
        verbEnd < tokens.length &&
        isIndonesianVerbToken(tokens[verbEnd])
      ) {
        verbEnd += 1;
      }
      break;
    }
  }

  if (verbStart === -1) {
    verbStart = 1;
    verbEnd = Math.min(tokens.length, 2);
  }

  const parts: SentencePart[] = [
    {
      text: tokens.slice(0, verbStart).join(' '),
      role: 'subject',
      label: labels.subject,
    },
    {
      text: tokens.slice(verbStart, verbEnd).join(' '),
      role: 'verb',
      label: labels.verb,
    },
  ];

  const rest = tokens.slice(verbEnd);
  if (rest.length > 0) {
    const advIdx = rest.findIndex((t) =>
      ID_PREPOSITIONS.has(stripPunct(t).toLowerCase())
    );
    if (advIdx > 0) {
      parts.push({
        text: rest.slice(0, advIdx).join(' '),
        role: 'object',
        label: labels.object,
      });
      parts.push({
        text: rest.slice(advIdx).join(' '),
        role: 'adverbial',
        label: labels.adverbial,
      });
    } else if (advIdx === 0) {
      parts.push({
        text: rest.join(' '),
        role: 'adverbial',
        label: labels.adverbial,
      });
    } else {
      parts.push({
        text: rest.join(' '),
        role: 'object',
        label: labels.object,
      });
    }
  }

  return {
    sentence,
    language,
    parts,
    grammarNote:
      'Pola kalimat Bahasa Indonesia (SPOK): Subjek – Predikat – Objek – Keterangan.',
  };
}

export function buildSentenceAnalysisTemplate(lang: LanguageCode): {
  title: string;
  content: Record<string, unknown>;
} {
  const labels = SENTENCE_ROLE_LABELS[lang];
  return {
    title:
      lang === 'de'
        ? 'Bedah Kalimat (Deutsch)'
        : lang === 'en'
          ? 'Sentence Analysis (English)'
          : 'Bedah Kalimat (Indonesia)',
    content: {
      sentence: '',
      parts: [
        { text: '', role: 'subject', label: labels.subject },
        { text: '', role: 'verb', label: labels.verb },
        { text: '', role: 'object', label: labels.object },
      ] satisfies SentencePart[],
      grammarNote: '',
    },
  };
}

// ============================================================================
// Elemen 3: Perbandingan Dua Bahasa (side-by-side + word-order highlights)
// ============================================================================

const LANG_DISPLAY_NAME: Record<LanguageCode, string> = {
  id: 'Bahasa Indonesia',
  en: 'English',
  de: 'Deutsch',
};

export interface LanguageCompareContent {
  leftLanguage: LanguageCode;
  rightLanguage: LanguageCode;
  leftSentence: string;
  rightSentence: string;
  leftParts: SentencePart[];
  rightParts: SentencePart[];
  orderHighlights: LanguageOrderHighlight[];
  summaryNote: string;
}

export function buildLanguageCompareContent(
  inputSentence: string,
  leftLang: LanguageCode,
  rightLang: LanguageCode
): LanguageCompareContent {
  const cleaned = inputSentence.normalize('NFC').replace(/\s+/g, ' ').trim();
  const detected = detectLanguage(cleaned);

  let leftSentence = cleaned;
  let rightSentence = cleaned;

  if (detected === leftLang) {
    leftSentence = cleaned;
    rightSentence =
      translateWithGlossary(cleaned, rightLang, { sourceLang: leftLang }).translatedText || cleaned;
  } else if (detected === rightLang) {
    rightSentence = cleaned;
    leftSentence =
      translateWithGlossary(cleaned, leftLang, { sourceLang: rightLang }).translatedText || cleaned;
  } else {
    leftSentence =
      translateWithGlossary(cleaned, leftLang, { sourceLang: detected }).translatedText || cleaned;
    rightSentence =
      translateWithGlossary(cleaned, rightLang, { sourceLang: detected }).translatedText || cleaned;
  }

  const leftAnalysis = analyzeSentenceStructure(leftSentence, leftLang);
  const rightAnalysis = analyzeSentenceStructure(rightSentence, rightLang);

  const orderHighlights: LanguageOrderHighlight[] = [];

  const leftVerb = leftAnalysis.parts.find((p) => p.role === 'verb');
  const rightVerb = rightAnalysis.parts.find((p) => p.role === 'verb');
  if (leftVerb && rightVerb) {
    const involvesDe = leftLang === 'de' || rightLang === 'de';
    orderHighlights.push({
      aspect: involvesDe ? 'Posisi Kata Kerja (V2)' : 'Posisi Kata Kerja / Predikat',
      leftText: `${leftVerb.label}: "${leftVerb.text}"`,
      rightText: `${rightVerb.label}: "${rightVerb.text}"`,
      note: involvesDe
        ? 'Dalam Bahasa Jerman, kata kerja konjugasi wajib di posisi ke-2 (aturan V2), meski keterangan berpindah ke depan.'
        : 'Bandingkan bentuk kata kerja dan kesesuaian subjek antara kedua bahasa.',
    });
  }

  const leftObj = leftAnalysis.parts.find((p) => p.role === 'object');
  const rightObj = rightAnalysis.parts.find((p) => p.role === 'object');
  if (leftObj && rightObj) {
    const hasDeArticle = /\b(der|die|das|ein|eine|einen|einem)\b/i.test(
      `${leftObj.text} ${rightObj.text}`
    );
    orderHighlights.push({
      aspect: hasDeArticle ? 'Objek & Artikel Gender' : 'Urutan Frasa Objek',
      leftText: `${leftObj.label}: "${leftObj.text}"`,
      rightText: `${rightObj.label}: "${rightObj.text}"`,
      note: hasDeArticle
        ? 'Bahasa Jerman menandai gender & kasus pada artikel sebelum kata benda (der/die/das/ein/einen), sedangkan Bahasa Indonesia tidak memakai artikel gender.'
        : 'Perhatikan urutan kata sifat & kata benda (ID: Benda + Sifat, EN/DE: Sifat + Benda).',
    });
  }

  const leftAdv = leftAnalysis.parts.find((p) => p.role === 'adverbial');
  const rightAdv = rightAnalysis.parts.find((p) => p.role === 'adverbial');
  if (leftAdv || rightAdv) {
    orderHighlights.push({
      aspect: 'Posisi Keterangan (Tempat / Waktu)',
      leftText: leftAdv ? `${leftAdv.label}: "${leftAdv.text}"` : '—',
      rightText: rightAdv ? `${rightAdv.label}: "${rightAdv.text}"` : '—',
      note: 'Perhatikan preposisi dan posisi keterangan di akhir atau awal kalimat pada kedua bahasa.',
    });
  }

  const leftPattern = leftAnalysis.parts.map((p) => p.label).join(' → ');
  const rightPattern = rightAnalysis.parts.map((p) => p.label).join(' → ');

  return {
    leftLanguage: leftLang,
    rightLanguage: rightLang,
    leftSentence,
    rightSentence,
    leftParts: leftAnalysis.parts,
    rightParts: rightAnalysis.parts,
    orderHighlights,
    summaryNote: `Pola ${LANG_DISPLAY_NAME[leftLang]} (${leftPattern}) vs ${LANG_DISPLAY_NAME[rightLang]} (${rightPattern}).`,
  };
}

export function buildLanguageCompareTemplate(
  leftLang: LanguageCode = 'id',
  rightLang: LanguageCode = 'de'
): { title: string; content: Record<string, unknown> } {
  return {
    title: `Perbandingan ${leftLang.toUpperCase()} ↔ ${rightLang.toUpperCase()}`,
    content: {
      leftLanguage: leftLang,
      rightLanguage: rightLang,
      leftSentence: '',
      rightSentence: '',
      leftParts: [],
      rightParts: [],
      orderHighlights: [
        {
          aspect: 'Urutan Kata',
          leftText: '',
          rightText: '',
          note: '',
        },
      ],
      summaryNote: '',
    },
  };
}

// ============================================================================
// Shared Extraction Helper for Speaking Practice (PRD 5.1a -> 5.8)
// ============================================================================

export function extractSpeakingCandidatesFromElement(
  el: BoardElement,
  fallbackLang: LanguageCode = 'id'
): Array<{ text: string; language: LanguageCode; translationHint?: string }> {
  const c = el.content ?? {};
  const elLang: LanguageCode = el.language ?? fallbackLang;
  const out: Array<{ text: string; language: LanguageCode; translationHint?: string }> = [];

  if (el.type === 'vocab_card' && Array.isArray(c.items)) {
    for (const raw of c.items) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const example = typeof item.example === 'string' ? item.example.trim() : '';
      const meaning = typeof item.meaningId === 'string' ? item.meaningId.trim() : '';
      const exTr = typeof item.exampleTranslation === 'string' ? item.exampleTranslation.trim() : '';
      if (example) {
        out.push({
          text: example,
          language: elLang,
          translationHint: exTr || meaning || undefined,
        });
      }
    }
  } else if (el.type === 'sentence_analysis') {
    const sentence = typeof c.sentence === 'string' ? c.sentence.trim() : '';
    const note = typeof c.grammarNote === 'string' ? c.grammarNote.trim() : '';
    if (sentence) {
      out.push({ text: sentence, language: elLang, translationHint: note || undefined });
    }
  } else if (el.type === 'language_compare') {
    const leftLang: LanguageCode =
      c.leftLanguage === 'id' || c.leftLanguage === 'en' || c.leftLanguage === 'de'
        ? c.leftLanguage
        : elLang;
    const rightLang: LanguageCode =
      c.rightLanguage === 'id' || c.rightLanguage === 'en' || c.rightLanguage === 'de'
        ? c.rightLanguage
        : 'de';
    const leftSentence = typeof c.leftSentence === 'string' ? c.leftSentence.trim() : '';
    const rightSentence = typeof c.rightSentence === 'string' ? c.rightSentence.trim() : '';
    // Prefer the right (target) sentence first, then left
    if (rightSentence) {
      out.push({
        text: rightSentence,
        language: rightLang,
        translationHint: leftSentence || undefined,
      });
    }
    if (leftSentence) {
      out.push({
        text: leftSentence,
        language: leftLang,
        translationHint: rightSentence || undefined,
      });
    }
  } else if (el.type === 'translation') {
    const dst = typeof c.translatedText === 'string' ? c.translatedText.trim() : '';
    const src = typeof c.sourceText === 'string' ? c.sourceText.trim() : '';
    const targetLang: LanguageCode =
      c.targetLanguage === 'id' || c.targetLanguage === 'en' || c.targetLanguage === 'de'
        ? c.targetLanguage
        : elLang;
    if (dst) out.push({ text: dst, language: targetLang, translationHint: src || undefined });
  } else if (el.type === 'list' && Array.isArray(c.items)) {
    for (const raw of c.items) {
      if (raw && typeof raw === 'object') {
        const obj = raw as Record<string, unknown>;
        const ex = typeof obj.example === 'string' ? obj.example.trim() : '';
        const tr = typeof obj.translation === 'string' ? obj.translation.trim() : '';
        if (ex) out.push({ text: ex, language: elLang, translationHint: tr || undefined });
      }
    }
  } else if (el.type === 'text') {
    const txt = String(c.text ?? c.body ?? '').trim();
    if (txt) {
      const first = txt.split(/(?<=[.!?])\s+/)[0]?.trim();
      if (first) out.push({ text: first, language: elLang });
    }
  }

  return out;
}
