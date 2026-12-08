import type {
  LanguageCode,
  SpeakingEvaluation,
  WordComparisonResult,
} from '@/types';

/**
 * Number-word equivalence maps for 0–10 across Indonesian, English, and German.
 * Allows fair matching when browser Speech-to-Text outputs digits ("3") instead of words ("tiga"/"three"/"drei") or vice versa.
 */
const NUMBER_WORD_MAP: Record<LanguageCode, Record<string, string>> = {
  id: {
    '0': '0',
    nol: '0',
    kosong: '0',
    '1': '1',
    satu: '1',
    '2': '2',
    dua: '2',
    '3': '3',
    tiga: '3',
    '4': '4',
    empat: '4',
    '5': '5',
    lima: '5',
    '6': '6',
    enam: '6',
    '7': '7',
    tujuh: '7',
    '8': '8',
    delapan: '8',
    '9': '9',
    sembilan: '9',
    '10': '10',
    sepuluh: '10',
  },
  en: {
    '0': '0',
    zero: '0',
    '1': '1',
    one: '1',
    '2': '2',
    two: '2',
    '3': '3',
    three: '3',
    '4': '4',
    four: '4',
    '5': '5',
    five: '5',
    '6': '6',
    six: '6',
    '7': '7',
    seven: '7',
    '8': '8',
    eight: '8',
    '9': '9',
    nine: '9',
    '10': '10',
    ten: '10',
  },
  de: {
    '0': '0',
    null: '0',
    '1': '1',
    eins: '1',
    '2': '2',
    zwei: '2',
    '3': '3',
    drei: '3',
    '4': '4',
    vier: '4',
    '5': '5',
    fünf: '5',
    '6': '6',
    sechs: '6',
    '7': '7',
    sieben: '7',
    '8': '8',
    acht: '8',
    '9': '9',
    neun: '9',
    '10': '10',
    zehn: '10',
  },
};

const GERMAN_UMLAUT_REGEX = /[äöü]/g;

/**
 * Extracts the ordered sequence of German umlaut characters (ä, ö, ü) from a normalized word.
 */
function extractGermanUmlauts(word: string): string {
  const matches = word.match(GERMAN_UMLAUT_REGEX);
  return matches ? matches.join('') : '';
}

/**
 * Computes standard Levenshtein edit distance between two strings.
 */
function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j++) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + cost
      );
    }
    for (let j = 0; j <= b.length; j++) {
      prev[j] = curr[j];
    }
  }

  return prev[b.length];
}

/**
 * Normalizes text for speech-to-text comparison:
 * - Unicode NFC + lowercase (preserving German ä, ö, ü, ß)
 * - Collapses apostrophe contractions inside words (e.g., "don't" -> "dont", "I'm" -> "im")
 * - Removes punctuation and collapses whitespace
 */
export function normalizeSpeakingText(
  text: string,
  language: LanguageCode
): string {
  if (!text) return '';

  // NFC normalization & lowercase (ẞ -> ß, Ä -> ä, Ö -> ö, Ü -> ü)
  let normalized = text.normalize('NFC').toLowerCase();

  // Remove apostrophes inside words so contractions normalize consistently
  // (e.g., EN "don't" -> "dont", "i'm" -> "im"; DE "geht's" -> "gehts"; ID "jum'at" -> "jumat")
  normalized = normalized.replace(/(?<=[\p{L}\p{N}])['’](?=[\p{L}\p{N}])/gu, '');

  // Replace hyphens/dashes and all remaining punctuation with spaces so hyphenated words
  // (e.g. Indonesian reduplication "anak-anak") match STT space-separated output ("anak anak").
  normalized = normalized.replace(
    /[.,!?;:"'()\[\]{}—–\-¿¡„“”«»‚‘’/\\|@#$%^&*_+=~`<>]/g,
    ' '
  );

  // Strip any leftover non-letter/non-number/non-space marks while strictly preserving
  // Latin letters (including ä, ö, ü, ß) and digits across all supported languages.
  if (language === 'de') {
    normalized = normalized.replace(/[^a-z0-9äöüß\s]/g, ' ');
  } else {
    normalized = normalized.replace(/[^\p{L}\p{N}\s]/gu, ' ');
  }

  return normalized.replace(/\s+/g, ' ').trim();
}

interface Token {
  display: string;
  norm: string;
}

/**
 * Tokenizes a sentence into display words paired with normalized comparison tokens.
 */
function tokenizeSentence(sentence: string, language: LanguageCode): Token[] {
  if (!sentence || !sentence.trim()) return [];

  // Split hyphens/dashes into separate tokens consistently with normalizeSpeakingText
  const spaced = sentence
    .normalize('NFC')
    .replace(/[—–\-/]+/g, ' ')
    .trim();

  const rawParts = spaced.split(/\s+/).filter(Boolean);
  const tokens: Token[] = [];

  for (const raw of rawParts) {
    // Strip outer punctuation for clean display while keeping internal characters intact
    const display = raw.replace(
      /^[.,!?;:"'()\[\]{}¿¡„“”«»‚‘’]+|[.,!?;:"'()\[\]{}¿¡„“”«»‚‘’]+$/g,
      ''
    );
    const norm = normalizeSpeakingText(raw, language);
    if (!norm) continue;

    // If internal punctuation split a single raw token into multiple normalized words, split evenly
    const normWords = norm.split(' ').filter(Boolean);
    if (normWords.length === 1) {
      tokens.push({ display: display || normWords[0], norm: normWords[0] });
    } else {
      for (const nw of normWords) {
        tokens.push({ display: nw, norm: nw });
      }
    }
  }

  return tokens;
}

/**
 * Determines whether a spoken word is equivalent to a target word for a given language.
 *
 * Linguistic rules:
 * 1. Exact normalized match -> true.
 * 2. Number-word equivalence (0–10 in ID/EN/DE, e.g. "3" <-> "tiga"/"three"/"drei") -> true.
 * 3. German (`de`):
 *    - Umlaut mistakes (ä/ö/ü vs a/o/u, e.g. "schön" vs "schon") are real pronunciation
 *      errors and are STRICTLY NOT tolerated (always false).
 *    - Orthographic `ß` <-> `ss` (e.g. "Straße" vs "Strasse", "groß" vs "gross") has identical
 *      standard German pronunciation and varies across STT engines, so `ß` <-> `ss` is tolerated.
 * 4. Minor STT transcription noise tolerance for long words (min length >= 6, same initial
 *    letter, Levenshtein edit distance === 1, and NEVER tolerating German umlaut differences).
 */
export function areWordsEquivalent(
  target: string,
  spoken: string,
  language: LanguageCode
): boolean {
  const t = normalizeSpeakingText(target, language);
  const s = normalizeSpeakingText(spoken, language);

  if (!t || !s) return false;
  if (t === s) return true;

  // Number-word equivalence (0-10)
  const numMap = NUMBER_WORD_MAP[language];
  const tNum = numMap[t];
  const sNum = numMap[s];
  if (tNum !== undefined && sNum !== undefined && tNum === sNum) {
    return true;
  }

  // German-specific orthographic and umlaut rules
  if (language === 'de') {
    // Strictly require umlauts (ä, ö, ü) to match — "schön" vs "schon" MUST be flagged as wrong!
    if (extractGermanUmlauts(t) !== extractGermanUmlauts(s)) {
      return false;
    }

    // Identical pronunciation in standard German: ß <-> ss (e.g. "Straße" <-> "Strasse")
    const tSs = t.replace(/ß/g, 'ss');
    const sSs = s.replace(/ß/g, 'ss');
    if (tSs === sSs) {
      return true;
    }

    // Minor STT noise tolerance on long words (>= 6 chars, same start letter, edit distance 1)
    if (
      Math.min(tSs.length, sSs.length) >= 6 &&
      tSs[0] === sSs[0] &&
      levenshteinDistance(tSs, sSs) === 1
    ) {
      return true;
    }

    return false;
  }

  // Minor STT noise tolerance on long words for Indonesian & English
  if (
    Math.min(t.length, s.length) >= 6 &&
    t[0] === s[0] &&
    levenshteinDistance(t, s) === 1
  ) {
    return true;
  }

  return false;
}

/**
 * Normalized similarity in [0, 1] used solely for tie-breaking substitution alignments
 * in Needleman-Wunsch DP so substituted words align with their closest counterpart.
 */
function wordSimilarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshteinDistance(a, b) / maxLen;
}

/**
 * Compares a spoken transcript against a target sentence using Needleman-Wunsch global
 * word alignment so skipped or extra filler words do not cascade errors down the sentence.
 *
 * Intentionally produces word-level feedback ONLY — never computes or returns an accent score.
 */
export function compareSpokenSentence(
  targetSentence: string,
  spokenText: string,
  language: LanguageCode
): SpeakingEvaluation {
  const targetTokens = tokenizeSentence(targetSentence, language);
  const spokenTokens = tokenizeSentence(spokenText, language);

  if (targetTokens.length === 0) {
    return {
      targetSentence,
      spokenText,
      language,
      words: [],
      accuracy: 0,
      feedbackKey: spokenTokens.length === 0 ? 'no_speech' : 'needs_practice',
      wrongWords: [],
    };
  }

  // Empty / whitespace-only speech -> no_speech
  if (spokenTokens.length === 0) {
    const missedWords: WordComparisonResult[] = targetTokens.map((tok) => ({
      targetWord: tok.display,
      status: 'missed',
    }));
    return {
      targetSentence,
      spokenText,
      language,
      words: missedWords,
      accuracy: 0,
      feedbackKey: 'no_speech',
      wrongWords: targetTokens.map((tok) => tok.display),
    };
  }

  const m = targetTokens.length;
  const n = spokenTokens.length;

  // Needleman-Wunsch scoring constants:
  // MATCH (+4) >> MISMATCH (-1.5 .. -1.0) > DELETE + INSERT (-2 + -2 = -4)
  // This ensures 1-to-1 substitutions align as 'wrong', single skipped words align as 'missed'
  // without shifting the rest of the sentence, and filler words are cleanly skipped.
  const MATCH_SCORE = 4;
  const GAP_DELETE = -2; // Target word missed
  const GAP_INSERT = -2; // Extra spoken filler word

  const dp: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );
  // Traceback direction: 0 = diagonal (match/mismatch), 1 = up (target missed), 2 = left (spoken extra)
  const trace: number[][] = Array.from({ length: m + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );

  for (let i = 1; i <= m; i++) {
    dp[i][0] = i * GAP_DELETE;
    trace[i][0] = 1;
  }
  for (let j = 1; j <= n; j++) {
    dp[0][j] = j * GAP_INSERT;
    trace[0][j] = 2;
  }

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const tNorm = targetTokens[i - 1].norm;
      const sNorm = spokenTokens[j - 1].norm;
      const isMatch = areWordsEquivalent(tNorm, sNorm, language);
      const diagDelta = isMatch
        ? MATCH_SCORE
        : -1.5 + 0.5 * wordSimilarity(tNorm, sNorm);

      const diagScore = dp[i - 1][j - 1] + diagDelta;
      const upScore = dp[i - 1][j] + GAP_DELETE;
      const leftScore = dp[i][j - 1] + GAP_INSERT;

      if (diagScore >= upScore && diagScore >= leftScore) {
        dp[i][j] = diagScore;
        trace[i][j] = 0;
      } else if (upScore >= leftScore) {
        dp[i][j] = upScore;
        trace[i][j] = 1;
      } else {
        dp[i][j] = leftScore;
        trace[i][j] = 2;
      }
    }
  }

  // Backtrack to construct aligned WordComparisonResult for every target word
  const alignedReversed: WordComparisonResult[] = [];
  let i = m;
  let j = n;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && trace[i][j] === 0) {
      const tTok = targetTokens[i - 1];
      const sTok = spokenTokens[j - 1];
      const isMatch = areWordsEquivalent(tTok.norm, sTok.norm, language);
      alignedReversed.push({
        targetWord: tTok.display,
        spokenWord: sTok.display,
        status: isMatch ? 'correct' : 'wrong',
      });
      i--;
      j--;
    } else if (i > 0 && (j === 0 || trace[i][j] === 1)) {
      const tTok = targetTokens[i - 1];
      alignedReversed.push({
        targetWord: tTok.display,
        status: 'missed',
      });
      i--;
    } else {
      // Extra spoken word (filler) — skip without penalizing target words
      j--;
    }
  }

  const words = alignedReversed.reverse();
  const correctCount = words.filter((w) => w.status === 'correct').length;
  const accuracy =
    targetTokens.length > 0
      ? Number((correctCount / targetTokens.length).toFixed(4))
      : 0;

  let feedbackKey: SpeakingEvaluation['feedbackKey'];
  if (accuracy === 1) {
    feedbackKey = 'perfect';
  } else if (accuracy >= 0.75) {
    feedbackKey = 'almost';
  } else {
    feedbackKey = 'needs_practice';
  }

  const wrongWords = words
    .filter((w) => w.status === 'wrong' || w.status === 'missed')
    .map((w) => w.targetWord);

  return {
    targetSentence,
    spokenText,
    language,
    words,
    accuracy,
    feedbackKey,
    wrongWords,
  };
}

/**
 * Aggregates the most frequently missed or mispronounced words across speaking practice
 * attempts for the Teacher Dashboard.
 */
export function aggregateFrequentMissedWords(
  attempts: { words: WordComparisonResult[]; language: LanguageCode }[],
  limit = 10
): { word: string; language: LanguageCode; count: number }[] {
  const counts = new Map<
    string,
    { word: string; language: LanguageCode; count: number }
  >();

  for (const attempt of attempts) {
    const lang = attempt.language;
    for (const w of attempt.words) {
      if (w.status !== 'wrong' && w.status !== 'missed') continue;
      const norm = normalizeSpeakingText(w.targetWord, lang);
      if (!norm) continue;
      const key = `${lang}::${norm}`;
      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(key, {
          word: w.targetWord.normalize('NFC'),
          language: lang,
          count: 1,
        });
      }
    }
  }

  const safeLimit = Math.max(0, Math.floor(limit));
  return Array.from(counts.values())
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.word.localeCompare(b.word);
    })
    .slice(0, safeLimit);
}
