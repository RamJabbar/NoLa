import crypto from 'node:crypto';
import type { BoardElement, LanguageCode, QuizQuestion } from '@/types';

export interface GenerateQuizOptions {
  count?: number;
  language?: LanguageCode;
  includeSpeaking?: boolean;
}

export interface GenerateQuizResult {
  questions: QuizQuestion[];
  source: 'board-analyzer' | 'llm';
}

interface GermanNounFound {
  article: 'der' | 'die' | 'das';
  noun: string;
  full: string;
  meaning?: string;
}

const GERMAN_ARTICLE_NOUN_REGEX =
  /\b(der|die|das)\s+([A-ZÄÖÜ][a-zäöüß]{2,}(?:-[A-ZÄÖÜa-zäöüß]+)?)\b/g;

const FALLBACK_DISTRACTORS: Record<LanguageCode, string[]> = {
  id: [
    'Penguapan air',
    'Pembentukan awan',
    'Proses penyerapan',
    'Aliran sungai',
    'Kata benda',
    'Kata kerja',
    'Kalimat tanya',
    'Kosakata alam',
    'Makanan pokok',
    'Ruang kelas',
  ],
  en: [
    'Evaporation',
    'Condensation',
    'Precipitation',
    'Groundwater',
    'Classroom note',
    'Vocabulary list',
    'Sentence structure',
    'Daily greeting',
    'Healthy food',
    'Reading practice',
  ],
  de: [
    'die Verdunstung',
    'die Kondensation',
    'der Niederschlag',
    'das Wörterbuch',
    'die Schule',
    'der Apfel',
    'das Brot',
    'die Straße',
    'das Wasser',
    'die Wolke',
  ],
};

const STOPWORDS = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'ini', 'itu', 'untuk', 'dengan', 'pada',
  'adalah', 'atau', 'dalam', 'kita', 'saya', 'akan', 'bisa', 'juga', 'oleh',
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'are', 'was',
  'were', 'have', 'has', 'been', 'will', 'your', 'our', 'about',
  'und', 'der', 'die', 'das', 'ein', 'eine', 'einen', 'ist', 'sind', 'für',
  'mit', 'von', 'auf', 'aus', 'den', 'dem', 'des', 'wir', 'ich', 'sie', 'nicht',
]);

function makeQuestionId(index: number): string {
  return `q-${index + 1}-${crypto.randomBytes(3).toString('hex')}`;
}

function normalizeKey(s: string): string {
  return s.normalize('NFC').toLowerCase().trim().replace(/\s+/g, ' ');
}

function buildFourOptions(
  correct: string,
  candidateDistractors: string[],
  language: LanguageCode
): string[] {
  const cleanCorrect = correct.normalize('NFC').trim();
  const seen = new Set<string>([normalizeKey(cleanCorrect)]);
  const distractors: string[] = [];

  for (const cand of [...candidateDistractors, ...FALLBACK_DISTRACTORS[language]]) {
    const clean = cand.normalize('NFC').trim();
    if (!clean) continue;
    const key = normalizeKey(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    distractors.push(clean);
    if (distractors.length === 3) break;
  }

  // Deterministic rotation based on text hash so correct answer isn't always option A
  const all = [cleanCorrect, ...distractors.slice(0, 3)];
  let hash = 0;
  for (let i = 0; i < cleanCorrect.length; i++) {
    hash = (hash * 31 + cleanCorrect.charCodeAt(i)) >>> 0;
  }
  const shift = hash % all.length;
  return [...all.slice(shift), ...all.slice(0, shift)];
}

function extractGermanNounsFromText(
  text: string,
  targetMap: Map<string, GermanNounFound>,
  meaning?: string
): void {
  if (!text) return;
  const normalized = text.normalize('NFC');
  GERMAN_ARTICLE_NOUN_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = GERMAN_ARTICLE_NOUN_REGEX.exec(normalized)) !== null) {
    const article = match[1].toLowerCase() as 'der' | 'die' | 'das';
    const noun = match[2];
    // Skip plural markers or overly generic capitalized sentence starters that aren't nouns
    const key = noun.toLowerCase();
    if (!targetMap.has(key)) {
      targetMap.set(key, {
        article,
        noun,
        full: `${article} ${noun}`,
        meaning,
      });
    }
  }
}

function createGermanArticleMcq(
  entry: GermanNounFound,
  uiLang: LanguageCode
): QuizQuestion {
  const meaningHint = entry.meaning ? ` (${entry.meaning})` : '';
  const prompt =
    uiLang === 'en'
      ? `Which German article (der / die / das) is correct for "${entry.noun}"${meaningHint}?`
      : uiLang === 'de'
        ? `Welcher Artikel (der / die / das) passt zu "${entry.noun}"${meaningHint}?`
        : `Artikel bahasa Jerman (der / die / das) manakah yang tepat untuk kata "${entry.noun}"${meaningHint}?`;

  const explanation =
    uiLang === 'en'
      ? `The correct German noun form with article is "${entry.full}".`
      : uiLang === 'de'
        ? `Die richtige Form mit Artikel lautet "${entry.full}".`
        : `Bentuk kata benda bahasa Jerman yang benar adalah "${entry.full}".`;

  return {
    id: makeQuestionId(0),
    type: 'mcq',
    prompt,
    options: ['der', 'die', 'das', 'den'],
    correctAnswer: entry.article,
    explanation,
    language: 'de',
  };
}

function createGermanArticleFillBlank(
  entry: GermanNounFound,
  uiLang: LanguageCode
): QuizQuestion {
  const meaningHint = entry.meaning ? ` (${entry.meaning})` : '';
  const prompt =
    uiLang === 'en'
      ? `Fill in the correct German article (der, die, or das): "___ ${entry.noun}"${meaningHint}`
      : uiLang === 'de'
        ? `Ergänze den richtigen Artikel (der, die oder das): "___ ${entry.noun}"${meaningHint}`
        : `Lengkapi artikel bahasa Jerman (der, die, atau das): "___ ${entry.noun}"${meaningHint}`;

  return {
    id: makeQuestionId(0),
    type: 'fill_blank',
    prompt,
    correctAnswer: entry.article,
    explanation: `${entry.full}${meaningHint}`,
    language: 'de',
  };
}

function buildSpeakingQuestion(
  candidateSentences: string[],
  germanNouns: GermanNounFound[],
  language: LanguageCode
): QuizQuestion {
  let targetSentence = candidateSentences.find(
    (s) => s.trim().split(/\s+/).length >= 3 && s.trim().length <= 110
  );

  if (!targetSentence && germanNouns.length > 0) {
    const noun = germanNouns[0];
    targetSentence = `Ich lerne heute das Wort ${noun.full}.`;
  }

  if (!targetSentence) {
    targetSentence =
      language === 'de'
        ? 'Die Straße ist heute sehr groß und schön.'
        : language === 'en'
          ? 'The sun warms the water in the ocean and forms clouds.'
          : 'Matahari menghangatkan air di laut dan membentuk awan.';
  }

  const prompt =
    language === 'en'
      ? 'Read the following sentence aloud clearly:'
      : language === 'de'
        ? 'Sprich den folgenden Satz laut und deutlich aus:'
        : 'Ucapkan kalimat berikut dengan lantang dan jelas:';

  return {
    id: makeQuestionId(0),
    type: 'speaking',
    prompt,
    targetSentence: targetSentence.normalize('NFC').trim(),
    correctAnswer: targetSentence.normalize('NFC').trim(),
    language,
  };
}

function getFallbackQuestions(language: LanguageCode): QuizQuestion[] {
  if (language === 'de') {
    return [
      {
        id: 'fb-de-1',
        type: 'mcq',
        prompt: 'Welcher Artikel (der / die / das) passt zu "Wasser"?',
        options: ['der', 'die', 'das', 'den'],
        correctAnswer: 'das',
        explanation: 'Das Nomen "Wasser" ist Neutrum: das Wasser.',
        language: 'de',
      },
      {
        id: 'fb-de-2',
        type: 'mcq',
        prompt: 'Welcher Artikel (der / die / das) passt zu "Schule"?',
        options: ['der', 'die', 'das', 'den'],
        correctAnswer: 'die',
        explanation: 'Das Nomen "Schule" ist Feminin: die Schule.',
        language: 'de',
      },
      {
        id: 'fb-de-3',
        type: 'fill_blank',
        prompt: 'Ergänze den Artikel (der, die oder das): "___ Apfel"',
        correctAnswer: 'der',
        explanation: 'Apfel ist Maskulin: der Apfel.',
        language: 'de',
      },
      {
        id: 'fb-de-4',
        type: 'mcq',
        prompt: 'Was bedeutet "das Wörterbuch" auf Englisch?',
        options: ['Dictionary', 'Whiteboard', 'Notebook', 'Homework'],
        correctAnswer: 'Dictionary',
        explanation: 'das Wörterbuch = dictionary / kamus.',
        language: 'de',
      },
      {
        id: 'fb-de-5',
        type: 'fill_blank',
        prompt: 'Wie sagt man "Selamat pagi" auf Deutsch? "___ Morgen"',
        correctAnswer: 'Guten',
        explanation: 'Guten Morgen = Selamat pagi / Good morning.',
        language: 'de',
      },
    ];
  }

  if (language === 'en') {
    return [
      {
        id: 'fb-en-1',
        type: 'mcq',
        prompt: 'Which process in the water cycle turns liquid water into vapor?',
        options: ['Evaporation', 'Condensation', 'Precipitation', 'Infiltration'],
        correctAnswer: 'Evaporation',
        explanation: 'Solar heat causes liquid water to evaporate into water vapor.',
        language: 'en',
      },
      {
        id: 'fb-en-2',
        type: 'fill_blank',
        prompt: 'Complete the sentence: "Water vapor cools in the sky to form ___."',
        correctAnswer: 'clouds',
        explanation: 'Condensation forms clouds in the atmosphere.',
        language: 'en',
      },
      {
        id: 'fb-en-3',
        type: 'mcq',
        prompt: 'What is the Indonesian meaning of "Whiteboard"?',
        options: ['Papan tulis', 'Buku catatan', 'Kamus', 'Ruang kelas'],
        correctAnswer: 'Papan tulis',
        explanation: 'Whiteboard means "papan tulis" in Indonesian.',
        language: 'en',
      },
      {
        id: 'fb-en-4',
        type: 'mcq',
        prompt: 'Which phrase is used to greet someone politely in the morning?',
        options: ['Good morning', 'Good night', 'See you later', 'Excuse me'],
        correctAnswer: 'Good morning',
        explanation: '"Good morning" is the standard morning greeting.',
        language: 'en',
      },
      {
        id: 'fb-en-5',
        type: 'fill_blank',
        prompt: 'Write the English word for "kamus": ___',
        correctAnswer: 'dictionary',
        explanation: 'Kamus = dictionary.',
        language: 'en',
      },
    ];
  }

  return [
    {
      id: 'fb-id-1',
      type: 'mcq',
      prompt: 'Dalam siklus air, proses penguapan air oleh panas matahari disebut...',
      options: ['Evaporasi', 'Kondensasi', 'Presipitasi', 'Infiltrasi'],
      correctAnswer: 'Evaporasi',
      explanation: 'Evaporasi adalah proses penguapan air dari permukaan bumi ke atmosfer.',
      language: 'id',
    },
    {
      id: 'fb-id-2',
      type: 'fill_blank',
      prompt: 'Proses turunnya air hujan dari awan ke permukaan bumi disebut ___.',
      correctAnswer: 'Presipitasi',
      explanation: 'Presipitasi adalah jatuhnya air dari atmosfer ke bumi sebagai hujan atau salju.',
      language: 'id',
    },
    {
      id: 'fb-id-3',
      type: 'mcq',
      prompt: 'Artikel bahasa Jerman (der / die / das) yang tepat untuk kata "Buch" (buku) adalah...',
      options: ['der', 'die', 'das', 'den'],
      correctAnswer: 'das',
      explanation: '"Buch" berjenis netral dalam bahasa Jerman sehingga memakai "das Buch".',
      language: 'de',
    },
    {
      id: 'fb-id-4',
      type: 'mcq',
      prompt: 'Apa arti kata bahasa Inggris "Vocabulary"?',
      options: ['Kosakata', 'Tata bahasa', 'Kalimat', 'Percakapan'],
      correctAnswer: 'Kosakata',
      explanation: 'Vocabulary dalam bahasa Indonesia berarti kosakata.',
      language: 'id',
    },
    {
      id: 'fb-id-5',
      type: 'fill_blank',
      prompt: 'Lengkapi sapaan bahasa Inggris untuk "Selamat pagi": "Good ___"',
      correctAnswer: 'morning',
      explanation: 'Selamat pagi = Good morning.',
      language: 'en',
    },
  ];
}

/**
 * Deterministic board-analyzer that crafts meaningful MCQ, fill-in-the-blank,
 * German der/die/das article questions, and optional speaking questions directly
 * from the active whiteboard elements.
 */
function analyzeBoardAndBuildQuestions(
  elements: BoardElement[],
  options?: GenerateQuizOptions
): QuizQuestion[] {
  const requestedCount = Math.min(20, Math.max(1, Math.floor(options?.count ?? 5)));
  const includeSpeaking = Boolean(options?.includeSpeaking);

  // Determine default UI/prompt language from options or elements
  const inferredElementLang = elements.find((e) => e.language)?.language;
  const language: LanguageCode = options?.language ?? inferredElementLang ?? 'id';

  const articleQuestions: QuizQuestion[] = [];
  const primaryBoardQuestions: QuizQuestion[] = [];
  const secondaryBoardQuestions: QuizQuestion[] = [];
  const candidateSentences: string[] = [];
  const germanNouns = new Map<string, GermanNounFound>();

  // Global distractor pool gathered across all elements on the board
  const boardTermsPool: string[] = [];
  const boardMeaningsPool: string[] = [];

  // First pass: collect board terms, meanings, sentences, and German nouns
  for (const el of elements) {
    const content = el.content ?? {};

    if (el.type === 'concept_map') {
      const nodes = Array.isArray(content.nodes) ? content.nodes : [];
      for (const rawNode of nodes) {
        if (!rawNode || typeof rawNode !== 'object') continue;
        const node = rawNode as { label?: string; description?: string };
        const label = typeof node.label === 'string' ? node.label.trim() : '';
        const desc = typeof node.description === 'string' ? node.description.trim() : '';
        if (label) {
          boardTermsPool.push(label);
          extractGermanNounsFromText(label, germanNouns, desc || undefined);
        }
        if (desc) {
          boardMeaningsPool.push(desc);
          extractGermanNounsFromText(desc, germanNouns);
        }
      }
      if (typeof content.center === 'string') {
        extractGermanNounsFromText(content.center, germanNouns);
      }
    } else if (el.type === 'list') {
      const items = Array.isArray(content.items) ? content.items : [];
      for (const rawItem of items) {
        if (typeof rawItem === 'string') {
          const parts = rawItem.split(/\s*[—–\-:=]\s*/);
          const term = parts[0]?.trim();
          const meaning = parts[1]?.trim();
          if (term) {
            boardTermsPool.push(term);
            extractGermanNounsFromText(term, germanNouns, meaning);
          }
          if (meaning) boardMeaningsPool.push(meaning);
        } else if (rawItem && typeof rawItem === 'object') {
          const item = rawItem as {
            text?: string;
            article?: 'der' | 'die' | 'das';
            translation?: string;
            example?: string;
          };
          const text = typeof item.text === 'string' ? item.text.trim() : '';
          const translation =
            typeof item.translation === 'string' ? item.translation.trim() : '';
          const example = typeof item.example === 'string' ? item.example.trim() : '';

          if (text) {
            boardTermsPool.push(text);
            if (item.article && !/^(der|die|das)\s+/i.test(text)) {
              const noun = text;
              germanNouns.set(noun.toLowerCase(), {
                article: item.article,
                noun,
                full: `${item.article} ${noun}`,
                meaning: translation || undefined,
              });
            } else {
              extractGermanNounsFromText(text, germanNouns, translation || undefined);
            }
          }
          if (translation) boardMeaningsPool.push(translation);
          if (example) candidateSentences.push(example);
        }
      }
    } else if (el.type === 'table') {
      const rows = Array.isArray(content.rows) ? content.rows : [];
      for (const row of rows) {
        if (!Array.isArray(row)) continue;
        const cells = row.map((c) => String(c ?? '').trim()).filter(Boolean);
        if (cells[0]) boardTermsPool.push(cells[0]);
        if (cells[1]) boardMeaningsPool.push(cells[1]);
        for (let ci = 0; ci < cells.length; ci++) {
          const siblingMeaning = ci > 0 ? cells[0] : cells[1];
          extractGermanNounsFromText(cells[ci], germanNouns, siblingMeaning);
        }
      }
    } else if (el.type === 'translation') {
      const src =
        typeof content.sourceText === 'string'
          ? content.sourceText.trim()
          : typeof content.originalText === 'string'
            ? content.originalText.trim()
            : '';
      const dst =
        typeof content.translatedText === 'string'
          ? content.translatedText.trim()
          : '';
      if (src) {
        boardTermsPool.push(src);
        extractGermanNounsFromText(src, germanNouns);
      }
      if (dst) {
        boardMeaningsPool.push(dst);
        candidateSentences.push(dst);
        extractGermanNounsFromText(dst, germanNouns);
      }
    } else if (el.type === 'text') {
      const text = typeof content.text === 'string' ? content.text.trim() : '';
      if (text) {
        extractGermanNounsFromText(text, germanNouns);
        const sentences = text
          .split(/(?<=[.!?])\s+|\n+/)
          .map((s) => s.trim())
          .filter((s) => s.split(/\s+/).length >= 4 && s.length <= 110);
        candidateSentences.push(...sentences);
      }
    } else if (el.type === 'vocab_card') {
      const items = Array.isArray(content.items) ? content.items : [];
      for (const rawItem of items) {
        if (!rawItem || typeof rawItem !== 'object') continue;
        const item = rawItem as {
          word?: string;
          article?: 'der' | 'die' | 'das';
          meaningId?: string;
          example?: string;
        };
        const word = typeof item.word === 'string' ? item.word.trim() : '';
        const meaningId = typeof item.meaningId === 'string' ? item.meaningId.trim() : '';
        const example = typeof item.example === 'string' ? item.example.trim() : '';
        if (word) {
          const fullWord = item.article && !/^(der|die|das)\s+/i.test(word) ? `${item.article} ${word}` : word;
          boardTermsPool.push(fullWord);
          if (item.article) {
            const bareNoun = word.replace(/^(der|die|das)\s+/i, '').trim();
            germanNouns.set(bareNoun.toLowerCase(), {
              article: item.article,
              noun: bareNoun,
              full: `${item.article} ${bareNoun}`,
              meaning: meaningId || undefined,
            });
          } else {
            extractGermanNounsFromText(word, germanNouns, meaningId || undefined);
          }
        }
        if (meaningId) boardMeaningsPool.push(meaningId);
        if (example) candidateSentences.push(example);
      }
    } else if (el.type === 'sentence_analysis') {
      const sentence = typeof content.sentence === 'string' ? content.sentence.trim() : '';
      if (sentence) {
        candidateSentences.push(sentence);
        extractGermanNounsFromText(sentence, germanNouns);
      }
      const parts = Array.isArray(content.parts) ? content.parts : [];
      for (const rawPart of parts) {
        if (!rawPart || typeof rawPart !== 'object') continue;
        const p = rawPart as { text?: string; label?: string };
        if (typeof p.text === 'string' && p.text.trim()) {
          boardTermsPool.push(p.text.trim());
        }
      }
    } else if (el.type === 'language_compare') {
      const leftSentence = typeof content.leftSentence === 'string' ? content.leftSentence.trim() : '';
      const rightSentence = typeof content.rightSentence === 'string' ? content.rightSentence.trim() : '';
      if (leftSentence) {
        boardTermsPool.push(leftSentence);
        candidateSentences.push(leftSentence);
        extractGermanNounsFromText(leftSentence, germanNouns);
      }
      if (rightSentence) {
        boardMeaningsPool.push(rightSentence);
        candidateSentences.push(rightSentence);
        extractGermanNounsFromText(rightSentence, germanNouns);
      }
    }
  }

  // Generate German der/die/das article questions first (PRD Section 6 priority)
  let germanIdx = 0;
  for (const nounEntry of germanNouns.values()) {
    if (germanIdx % 2 === 0) {
      articleQuestions.push(createGermanArticleMcq(nounEntry, language));
    } else {
      articleQuestions.push(createGermanArticleFillBlank(nounEntry, language));
    }
    germanIdx += 1;
  }

  // Second pass: craft element-specific MCQ & fill-in-the-blank questions
  for (const el of elements) {
    const content = el.content ?? {};
    const elLang = el.language ?? language;

    // A. Concept Map questions
    if (el.type === 'concept_map') {
      const center =
        typeof content.center === 'string' && content.center.trim()
          ? content.center.trim()
          : el.title || 'Materi';
      const nodes = Array.isArray(content.nodes) ? content.nodes : [];

      const parsedNodes: Array<{ label: string; description: string }> = [];
      for (const rawNode of nodes) {
        if (!rawNode || typeof rawNode !== 'object') continue;
        const n = rawNode as { label?: string; description?: string };
        const rawLabel = typeof n.label === 'string' ? n.label.trim() : '';
        const rawDesc = typeof n.description === 'string' ? n.description.trim() : '';

        if (rawLabel && rawDesc) {
          parsedNodes.push({ label: rawLabel, description: rawDesc });
        } else if (rawLabel && /[—–\-:]/.test(rawLabel)) {
          const [left, ...rest] = rawLabel.split(/\s*[—–\-:]\s*/);
          const right = rest.join(' — ').trim();
          if (left && right) {
            parsedNodes.push({ label: left.trim(), description: right });
          }
        }
      }

      const siblingLabels = parsedNodes.map((n) => n.label);
      parsedNodes.forEach((node, idx) => {
        // Generate concept-to-description MCQ
        const mcqPrompt =
          language === 'en'
            ? `In "${center}", which concept is described as: "${node.description}"?`
            : language === 'de'
              ? `Welcher Begriff in "${center}" wird so beschrieben: "${node.description}"?`
              : `Dalam materi "${center}", konsep manakah yang dijelaskan sebagai: "${node.description}"?`;

        primaryBoardQuestions.push({
          id: makeQuestionId(primaryBoardQuestions.length),
          type: 'mcq',
          prompt: mcqPrompt,
          options: buildFourOptions(
            node.label,
            [...siblingLabels, ...boardTermsPool],
            elLang
          ),
          correctAnswer: node.label,
          explanation: `${node.label}: ${node.description}`,
          language: elLang,
        });

        // Also craft a fill-in-the-blank for alternate nodes
        if (idx % 2 === 1) {
          const shortAnswer = node.label.replace(/\s*\([^)]*\)\s*/g, '').trim();
          const fillPrompt =
            language === 'en'
              ? `In "${center}", the process/concept for "${node.description}" is called ___.`
              : language === 'de'
                ? `In "${center}" heißt der Begriff für "${node.description}": ___.`
                : `Pada "${center}", proses atau istilah untuk "${node.description}" disebut ___.`;

          secondaryBoardQuestions.push({
            id: makeQuestionId(secondaryBoardQuestions.length),
            type: 'fill_blank',
            prompt: fillPrompt,
            correctAnswer: shortAnswer || node.label,
            explanation: `${node.label} — ${node.description}`,
            language: elLang,
          });
        }

        // Synthesize a speaking sentence candidate from concept map if needed
        if (idx === 0) {
          const cleanLabel = node.label.replace(/\s*\([^)]*\)\s*/g, '').trim();
          const synth =
            elLang === 'en'
              ? `${cleanLabel} is a key part of ${center}.`
              : elLang === 'de'
                ? `${cleanLabel} ist ein wichtiger Teil von ${center}.`
                : `${cleanLabel} adalah bagian penting dari ${center}.`;
          candidateSentences.push(synth);
        }
      });
    }

    // B. Vocabulary List questions
    if (el.type === 'list') {
      const items = Array.isArray(content.items) ? content.items : [];
      const parsedItems: Array<{ text: string; translation: string }> = [];

      for (const rawItem of items) {
        if (typeof rawItem === 'string') {
          const parts = rawItem.split(/\s*[—–\-:=]\s*/);
          if (parts[0] && parts[1]) {
            parsedItems.push({ text: parts[0].trim(), translation: parts[1].trim() });
          }
        } else if (rawItem && typeof rawItem === 'object') {
          const obj = rawItem as { text?: string; translation?: string };
          if (obj.text && obj.translation) {
            parsedItems.push({
              text: obj.text.trim(),
              translation: obj.translation.trim(),
            });
          }
        }
      }

      const listMeanings = parsedItems.map((it) => it.translation);
      parsedItems.forEach((item, idx) => {
        const prompt =
          language === 'en'
            ? `What is the meaning of "${item.text}"?`
            : language === 'de'
              ? `Was bedeutet "${item.text}"?`
              : `Apa arti dari kosakata "${item.text}"?`;

        primaryBoardQuestions.push({
          id: makeQuestionId(primaryBoardQuestions.length),
          type: 'mcq',
          prompt,
          options: buildFourOptions(
            item.translation,
            [...listMeanings, ...boardMeaningsPool],
            language
          ),
          correctAnswer: item.translation,
          explanation: `"${item.text}" = ${item.translation}`,
          language: elLang,
        });

        if (idx % 2 === 1) {
          const fillPrompt =
            language === 'en'
              ? `Write the vocabulary word that means "${item.translation}": ___`
              : language === 'de'
                ? `Schreibe das Wort für "${item.translation}": ___`
                : `Tuliskan kosakata yang berarti "${item.translation}": ___`;

          secondaryBoardQuestions.push({
            id: makeQuestionId(secondaryBoardQuestions.length),
            type: 'fill_blank',
            prompt: fillPrompt,
            correctAnswer: item.text,
            explanation: `${item.translation} = ${item.text}`,
            language: elLang,
          });
        }
      });
    }

    // C. Table questions
    if (el.type === 'table') {
      const headers = Array.isArray(content.headers)
        ? content.headers.map((h) => String(h ?? '').trim())
        : [];
      const rows = Array.isArray(content.rows) ? content.rows : [];

      const validRows = rows
        .filter((r): r is unknown[] => Array.isArray(r) && r.length >= 2)
        .map((r) => r.map((c) => String(c ?? '').trim()));

      // Choose the best target column (prefer Deutsch/English/last column if 3+ columns)
      const targetCol = validRows[0] && validRows[0].length >= 3 ? 2 : 1;
      const colLabelFrom = headers[0] || (language === 'en' ? 'Term' : 'Istilah');
      const colLabelTo =
        headers[targetCol] || (language === 'en' ? 'Match' : 'Padanan');

      const colValues = validRows.map((r) => r[targetCol]).filter(Boolean);

      validRows.forEach((row, idx) => {
        const keyCell = row[0];
        const valCell = row[targetCol];
        if (!keyCell || !valCell) return;

        // Avoid redundant pure-article rows if already covered by German article generator
        if (/^(der|die|das)$/i.test(keyCell)) return;

        const prompt =
          language === 'en'
            ? `According to the table, what is the "${colLabelTo}" for "${keyCell}" (${colLabelFrom})?`
            : language === 'de'
              ? `Was ist laut Tabelle "${colLabelTo}" für "${keyCell}"?`
              : `Berdasarkan tabel, apa padanan "${colLabelTo}" untuk "${keyCell}"?`;

        primaryBoardQuestions.push({
          id: makeQuestionId(primaryBoardQuestions.length),
          type: 'mcq',
          prompt,
          options: buildFourOptions(
            valCell,
            [...colValues, ...boardTermsPool],
            elLang
          ),
          correctAnswer: valCell,
          explanation: `${keyCell} -> ${valCell}`,
          language: elLang,
        });

        if (idx % 2 === 1) {
          const fillPrompt =
            language === 'en'
              ? `Fill in the "${colLabelTo}" equivalent for "${keyCell}": ___`
              : language === 'de'
                ? `Ergänze "${colLabelTo}" für "${keyCell}": ___`
                : `Lengkapi "${colLabelTo}" untuk kata "${keyCell}": ___`;

          secondaryBoardQuestions.push({
            id: makeQuestionId(secondaryBoardQuestions.length),
            type: 'fill_blank',
            prompt: fillPrompt,
            correctAnswer: valCell,
            explanation: `${keyCell} = ${valCell}`,
            language: elLang,
          });
        }
      });
    }

    // D. Translation Card questions
    if (el.type === 'translation') {
      const sourceText =
        typeof content.sourceText === 'string'
          ? content.sourceText.trim()
          : typeof content.originalText === 'string'
            ? content.originalText.trim()
            : '';
      const translatedText =
        typeof content.translatedText === 'string'
          ? content.translatedText.trim()
          : '';
      const targetLang =
        (content.targetLanguage as LanguageCode | undefined) ??
        (content.targetLang as LanguageCode | undefined) ??
        elLang;

      if (sourceText && translatedText) {
        const targetName: Record<LanguageCode, string> = {
          id: 'Bahasa Indonesia',
          en: 'English',
          de: 'Deutsch',
        };
        const prompt =
          language === 'en'
            ? `Choose the accurate ${targetName[targetLang]} translation for: "${sourceText}"`
            : language === 'de'
              ? `Wähle die richtige Übersetzung (${targetName[targetLang]}) für: "${sourceText}"`
              : `Pilih terjemahan ${targetName[targetLang]} yang tepat untuk: "${sourceText}"`;

        primaryBoardQuestions.push({
          id: makeQuestionId(primaryBoardQuestions.length),
          type: 'mcq',
          prompt,
          options: buildFourOptions(
            translatedText,
            [...boardMeaningsPool, ...boardTermsPool],
            targetLang
          ),
          correctAnswer: translatedText,
          explanation: `"${sourceText}" -> "${translatedText}"`,
          language: targetLang,
        });

        if (translatedText.split(/\s+/).length <= 5) {
          const fillPrompt =
            language === 'en'
              ? `Translate "${sourceText}" into ${targetName[targetLang]}: ___`
              : language === 'de'
                ? `Übersetze "${sourceText}" auf ${targetName[targetLang]}: ___`
                : `Terjemahkan "${sourceText}" ke dalam ${targetName[targetLang]}: ___`;

          secondaryBoardQuestions.push({
            id: makeQuestionId(secondaryBoardQuestions.length),
            type: 'fill_blank',
            prompt: fillPrompt,
            correctAnswer: translatedText,
            explanation: `${sourceText} = ${translatedText}`,
            language: targetLang,
          });
        }
      }
    }

    // D2. PRD 5.1a Elemen 1 — Vocab Card questions
    if (el.type === 'vocab_card') {
      const items = Array.isArray(content.items) ? content.items : [];
      items.forEach((rawItem) => {
        if (!rawItem || typeof rawItem !== 'object') return;
        const item = rawItem as {
          word?: string;
          article?: 'der' | 'die' | 'das';
          meaningId?: string;
          example?: string;
        };
        const word = typeof item.word === 'string' ? item.word.trim() : '';
        const meaningId = typeof item.meaningId === 'string' ? item.meaningId.trim() : '';
        const example = typeof item.example === 'string' ? item.example.trim() : '';
        if (!word) return;

        const displayWord =
          item.article && !/^(der|die|das)\s+/i.test(word) ? `${item.article} ${word}` : word;

        if (meaningId) {
          const prompt =
            language === 'en'
              ? `What is the Indonesian meaning of "${displayWord}" from the vocabulary card?`
              : language === 'de'
                ? `Was bedeutet "${displayWord}" auf Indonesisch?`
                : `Apa arti kata "${displayWord}" dari kartu kosakata?`;

          primaryBoardQuestions.push({
            id: makeQuestionId(primaryBoardQuestions.length),
            type: 'mcq',
            prompt,
            options: buildFourOptions(meaningId, boardMeaningsPool, 'id'),
            correctAnswer: meaningId,
            explanation: `${displayWord} = ${meaningId}`,
            language: elLang,
          });
        }

        if (example && word.length >= 2) {
          const bareWord = word.replace(/^(der|die|das)\s+/i, '').trim();
          const blankRegex = new RegExp(
            `\\b${bareWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`,
            'i'
          );
          if (blankRegex.test(example)) {
            const blanked = example.replace(blankRegex, '___');
            secondaryBoardQuestions.push({
              id: makeQuestionId(secondaryBoardQuestions.length),
              type: 'fill_blank',
              prompt:
                language === 'en'
                  ? `Complete the sentence from the vocabulary card: "${blanked}"`
                  : language === 'de'
                    ? `Ergänze den Satz aus der Vokabelkarte: "${blanked}"`
                    : `Lengkapi contoh kalimat dari kartu kosakata: "${blanked}"`,
              correctAnswer: bareWord,
              explanation: `Kalimat lengkap: "${example}"`,
              language: elLang,
            });
          }
        }
      });
    }

    // D3. PRD 5.1a Elemen 2 — Sentence Analysis questions (SPOK / SVO / V2)
    if (el.type === 'sentence_analysis') {
      const sentence = typeof content.sentence === 'string' ? content.sentence.trim() : '';
      const rawParts = Array.isArray(content.parts) ? content.parts : [];
      const parts = rawParts
        .filter((p) => p && typeof p === 'object')
        .map((p) => {
          const o = p as Record<string, unknown>;
          return {
            text: String(o.text ?? '').trim(),
            role: String(o.role ?? 'subject'),
            label: String(o.label ?? '').trim(),
          };
        })
        .filter((p) => p.text.length > 0 && p.label.length > 0);

      const partTexts = parts.map((p) => p.text);
      for (const part of parts) {
        const prompt =
          language === 'en'
            ? `In the sentence "${sentence}", which part is the ${part.label}?`
            : language === 'de'
              ? `Welcher Satzteil ist "${part.label}" im Satz: "${sentence}"?`
              : `Pada kalimat "${sentence}", manakah bagian ${part.label}?`;

        primaryBoardQuestions.push({
          id: makeQuestionId(primaryBoardQuestions.length),
          type: 'mcq',
          prompt,
          options: buildFourOptions(part.text, [...partTexts, ...boardTermsPool], elLang),
          correctAnswer: part.text,
          explanation: `${part.label}: "${part.text}"`,
          language: elLang,
        });
      }

      const verbPart = parts.find((p) => p.role === 'verb');
      if (sentence && verbPart) {
        const blanked = sentence.replace(verbPart.text, '___');
        secondaryBoardQuestions.push({
          id: makeQuestionId(secondaryBoardQuestions.length),
          type: 'fill_blank',
          prompt:
            language === 'en'
              ? `Fill in the ${verbPart.label} in: "${blanked}"`
              : language === 'de'
                ? `Ergänze das ${verbPart.label} im Satz: "${blanked}"`
                : `Isi bagian ${verbPart.label} pada kalimat: "${blanked}"`,
          correctAnswer: verbPart.text,
          explanation: `Kalimat utuh: "${sentence}"`,
          language: elLang,
        });
      }
    }

    // D4. PRD 5.1a Elemen 3 — Language Comparison questions
    if (el.type === 'language_compare') {
      const leftLang: LanguageCode =
        content.leftLanguage === 'id' || content.leftLanguage === 'en' || content.leftLanguage === 'de'
          ? content.leftLanguage
          : 'id';
      const rightLang: LanguageCode =
        content.rightLanguage === 'id' || content.rightLanguage === 'en' || content.rightLanguage === 'de'
          ? content.rightLanguage
          : 'de';
      const leftSentence = typeof content.leftSentence === 'string' ? content.leftSentence.trim() : '';
      const rightSentence = typeof content.rightSentence === 'string' ? content.rightSentence.trim() : '';

      const langName: Record<LanguageCode, string> = {
        id: 'Bahasa Indonesia',
        en: 'English',
        de: 'Deutsch',
      };

      if (leftSentence && rightSentence) {
        primaryBoardQuestions.push({
          id: makeQuestionId(primaryBoardQuestions.length),
          type: 'mcq',
          prompt:
            language === 'en'
              ? `Which ${langName[rightLang]} sentence matches "${leftSentence}"?`
              : language === 'de'
                ? `Welcher Satz auf ${langName[rightLang]} entspricht "${leftSentence}"?`
                : `Manakah padanan ${langName[rightLang]} yang tepat untuk "${leftSentence}"?`,
          options: buildFourOptions(rightSentence, [...boardMeaningsPool, ...boardTermsPool], rightLang),
          correctAnswer: rightSentence,
          explanation: `${leftLang.toUpperCase()}: "${leftSentence}" ↔ ${rightLang.toUpperCase()}: "${rightSentence}"`,
          language: rightLang,
        });

        secondaryBoardQuestions.push({
          id: makeQuestionId(secondaryBoardQuestions.length),
          type: 'fill_blank',
          prompt:
            language === 'en'
              ? `Write the ${langName[rightLang]} equivalent of: "${leftSentence}"`
              : language === 'de'
                ? `Schreibe die Entsprechung auf ${langName[rightLang]} für: "${leftSentence}"`
                : `Tuliskan padanan ${langName[rightLang]} dari kalimat: "${leftSentence}"`,
          correctAnswer: rightSentence,
          explanation: `${leftSentence} ↔ ${rightSentence}`,
          language: rightLang,
        });
      }
    }

    // E. Text Card questions
    if (el.type === 'text') {
      const rawText = typeof content.text === 'string' ? content.text.trim() : '';
      if (!rawText) continue;

      const lines = rawText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);

      for (const line of lines) {
        // Pattern 1: "Term: Definition" or "Term = Meaning"
        const kvMatch = line.match(/^([^:=—–]{2,40})\s*[:=—–]\s*(.{4,120})$/);
        if (kvMatch) {
          const term = kvMatch[1].trim();
          const def = kvMatch[2].trim();
          primaryBoardQuestions.push({
            id: makeQuestionId(primaryBoardQuestions.length),
            type: 'mcq',
            prompt:
              language === 'en'
                ? `What does "${term}" refer to in the board notes?`
                : language === 'de'
                  ? `Was beschreibt "${term}" in den Tafelnotizen?`
                  : `Apa penjelasan untuk "${term}" pada catatan papan tulis?`,
            options: buildFourOptions(
              def,
              [...boardMeaningsPool, ...boardTermsPool],
              elLang
            ),
            correctAnswer: def,
            explanation: `${term}: ${def}`,
            language: elLang,
          });
          continue;
        }

        // Pattern 2: Cloze (fill-in-the-blank) from a meaningful sentence
        const sentences = line
          .split(/(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter((s) => s.split(/\s+/).length >= 5);

        for (const sentence of sentences.slice(0, 2)) {
          const words = sentence.split(/\s+/);
          let bestWord = '';
          let bestIndex = -1;
          for (let i = 0; i < words.length; i++) {
            const clean = words[i].replace(/[^\p{L}]/gu, '');
            if (
              clean.length >= 5 &&
              !STOPWORDS.has(clean.toLowerCase()) &&
              clean.length > bestWord.length
            ) {
              bestWord = clean;
              bestIndex = i;
            }
          }

          if (bestIndex >= 0 && bestWord) {
            const blankedWords = [...words];
            blankedWords[bestIndex] = words[bestIndex].replace(bestWord, '___');
            const clozeSentence = blankedWords.join(' ');
            const prompt =
              language === 'en'
                ? `Fill in the missing word from the lesson notes: "${clozeSentence}"`
                : language === 'de'
                  ? `Ergänze das fehlende Wort aus den Notizen: "${clozeSentence}"`
                  : `Lengkapi kata yang rumpang dari catatan papan: "${clozeSentence}"`;

            secondaryBoardQuestions.push({
              id: makeQuestionId(secondaryBoardQuestions.length),
              type: 'fill_blank',
              prompt,
              correctAnswer: bestWord,
              explanation: sentence,
              language: elLang,
            });
          }
        }
      }
    }
  }

  // Assemble balanced final list:
  // Prioritize German der/die/das article questions (if German nouns exist on board),
  // interleaved with primary MCQ & fill_blank board questions, reserving 1 slot for speaking if requested.
  const targetNonSpeakingCount = includeSpeaking
    ? Math.max(0, requestedCount - 1)
    : requestedCount;

  const selected: QuizQuestion[] = [];
  const usedPrompts = new Set<string>();

  const pushUnique = (q: QuizQuestion): boolean => {
    const key = normalizeKey(q.prompt);
    if (usedPrompts.has(key)) return false;
    usedPrompts.add(key);
    selected.push(q);
    return true;
  };

  // Interleave: take up to 2 German article questions first, then alternate primary & secondary
  let aIdx = 0;
  let pIdx = 0;
  let sIdx = 0;

  while (selected.length < targetNonSpeakingCount) {
    let added = false;

    if (aIdx < articleQuestions.length && selected.length < targetNonSpeakingCount) {
      if (pushUnique(articleQuestions[aIdx++])) added = true;
    }
    if (pIdx < primaryBoardQuestions.length && selected.length < targetNonSpeakingCount) {
      if (pushUnique(primaryBoardQuestions[pIdx++])) added = true;
    }
    if (sIdx < secondaryBoardQuestions.length && selected.length < targetNonSpeakingCount) {
      if (pushUnique(secondaryBoardQuestions[sIdx++])) added = true;
    }

    if (!added) break;
  }

  // Fill any remaining slots with curated language-appropriate fallbacks so output is never empty
  if (selected.length < targetNonSpeakingCount) {
    const fallbacks = getFallbackQuestions(language);
    for (const fb of fallbacks) {
      if (selected.length >= targetNonSpeakingCount) break;
      pushUnique(fb);
    }
  }

  // Append 1 speaking question derived from the board if includeSpeaking === true
  if (includeSpeaking) {
    selected.push(
      buildSpeakingQuestion(
        candidateSentences,
        Array.from(germanNouns.values()),
        language
      )
    );
  }

  // Normalize IDs and validate MCQ 4-option invariants
  return selected.slice(0, requestedCount).map((q, idx) => {
    const base: QuizQuestion = {
      ...q,
      id: makeQuestionId(idx),
    };
    if (base.type === 'mcq') {
      const opts = Array.isArray(base.options) ? base.options : [];
      if (opts.length !== 4 || !opts.includes(base.correctAnswer)) {
        base.options = buildFourOptions(
          base.correctAnswer,
          opts,
          base.language ?? language
        );
      }
    }
    return base;
  });
}

async function tryLlmQuizGeneration(
  elements: BoardElement[],
  options?: GenerateQuizOptions
): Promise<QuizQuestion[] | null> {
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if ((!openaiKey && !geminiKey) || elements.length === 0) return null;

  const count = Math.min(15, Math.max(1, Math.floor(options?.count ?? 5)));
  const language: LanguageCode = options?.language ?? 'id';
  const includeSpeaking = Boolean(options?.includeSpeaking);

  const boardDigest = JSON.stringify(
    elements.map((el) => ({
      type: el.type,
      title: el.title,
      language: el.language,
      content: el.content,
    }))
  ).slice(0, 6000);

  const systemPrompt = [
    `Generate exactly ${count} language quiz questions grounded strictly in the provided whiteboard JSON.`,
    `Prompt language: "${language}". Preserve UTF-8 German umlauts (ä, ö, ü) and ß.`,
    'If German nouns with der/die/das appear, include article questions.',
    includeSpeaking
      ? 'Include exactly 1 question with type "speaking" and a "targetSentence" derived from the board.'
      : 'Use a mix of "mcq" (exactly 4 distinct options containing correctAnswer) and "fill_blank".',
    'Return ONLY JSON: { "questions": [{ "id": "q1", "type": "mcq"|"fill_blank"|"speaking", "prompt": "...", "options": ["..."], "correctAnswer": "...", "explanation": "...", "language": "id"|"en"|"de", "targetSentence": "..." }] }',
  ].join('\n');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);

  try {
    let rawText: string | undefined;

    if (openaiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
          temperature: 0.3,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: boardDigest },
          ],
        }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      rawText = data.choices?.[0]?.message?.content;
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
              parts: [{ text: `${systemPrompt}\n\nBoard:\n${boardDigest}` }],
            },
          ],
          generationConfig: {
            temperature: 0.3,
            responseMimeType: 'application/json',
          },
        }),
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
    }

    if (!rawText) return null;
    const cleaned = rawText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '');
    const parsed = JSON.parse(cleaned) as { questions?: QuizQuestion[] };

    if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
      return null;
    }

    const validated: QuizQuestion[] = [];
    for (let i = 0; i < parsed.questions.length; i++) {
      const q = parsed.questions[i];
      if (!q || !q.prompt || !q.correctAnswer) continue;
      if (q.type !== 'mcq' && q.type !== 'fill_blank' && q.type !== 'speaking') {
        continue;
      }
      if (q.type === 'mcq') {
        const opts = Array.isArray(q.options)
          ? q.options.map((o) => String(o).trim()).filter(Boolean)
          : [];
        if (opts.length !== 4 || !opts.includes(q.correctAnswer)) continue;
      }
      validated.push({
        id: makeQuestionId(i),
        type: q.type,
        prompt: q.prompt.normalize('NFC').trim(),
        ...(q.type === 'mcq' ? { options: q.options } : {}),
        correctAnswer: q.correctAnswer.normalize('NFC').trim(),
        explanation: q.explanation?.normalize('NFC').trim(),
        language: q.language ?? language,
        ...(q.type === 'speaking'
          ? { targetSentence: (q.targetSentence || q.correctAnswer).normalize('NFC').trim() }
          : {}),
      });
    }

    return validated.length >= Math.min(count, 2)
      ? validated.slice(0, count)
      : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Generates classroom-ready quiz/challenge questions grounded in active whiteboard elements.
 * - Analyzes concept_map, list, table, translation, and text elements locally with zero API keys.
 * - Automatically crafts German der/die/das article questions whenever German nouns appear.
 * - Optionally enhances via server-side LLM when OPENAI_API_KEY or GEMINI_API_KEY is set,
 *   with automatic 4s-timeout fallback to the local board analyzer.
 */
export async function generateQuestionsFromBoard(
  elements: BoardElement[],
  options?: GenerateQuizOptions
): Promise<GenerateQuizResult> {
  const safeElements = Array.isArray(elements) ? elements : [];

  if (
    safeElements.length > 0 &&
    (process.env.OPENAI_API_KEY?.trim() || process.env.GEMINI_API_KEY?.trim())
  ) {
    const llmQuestions = await tryLlmQuizGeneration(safeElements, options);
    if (llmQuestions && llmQuestions.length > 0) {
      return {
        questions: llmQuestions,
        source: 'llm',
      };
    }
  }

  const questions = analyzeBoardAndBuildQuestions(safeElements, options);
  return {
    questions,
    source: 'board-analyzer',
  };
}
