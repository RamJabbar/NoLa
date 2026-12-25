/**
 * Linguistically grounded Grapheme-to-Phoneme (G2P) converters for:
 * - Indonesian (id)
 * - English (en) — curated high-frequency lexicon + rule-based fallback
 * - German (de) — orthography-driven rules (ä, ö, ü, ß, ch, sch, ei, ie, eu, äu, sp/st, final devoicing)
 *
 * Output IPA symbols are normalized to match `onnx-community/wav2vec2-lv-60-espeak-cv-ft-ONNX`
 * vocabulary tokens where possible, with explicit valid-accent equivalence groups so legitimate
 * speaker accents are NOT falsely penalized.
 */

import type { LanguageCode } from '@/types';

/**
 * Valid accent/allophone equivalence groups.
 * Two symbols in the same group are treated as acceptable phonetic realizations during scoring
 * (e.g. German uvular vs alveolar /r/, Indonesian /r/ tap vs trill, eSpeak length notation variants).
 */
export const PHONEME_EQUIVALENCE_GROUPS: string[][] = [
  ['r', 'ɾ', 'ʀ', 'ʁ', 'ɹ'],
  ['a', 'ɐ', 'ɑ', 'aː', 'ɑː'],
  ['e', 'eː', 'ɛ'],
  ['o', 'oː', 'ɔ'],
  ['y', 'yː', 'ʏ'],
  ['ø', 'øː', 'œ'],
  ['ə', 'ɚ', 'ɜ', 'ɜː', 'ʌ'],
  ['ʔ', ''],
  ['g', 'ɡ'],
  ['tʃ', 'ʧ', 't͡ʃ'],
  ['dʒ', 'ʤ', 'd͡ʒ'],
];

const EQUIV_INDEX = new Map<string, number>();
PHONEME_EQUIVALENCE_GROUPS.forEach((group, idx) => {
  for (const sym of group) {
    if (sym) EQUIV_INDEX.set(sym, idx);
  }
});

/**
 * Strict phonemic contrasts that MUST NEVER be collapsed into an equivalence group
 * (e.g. German rounded vs unrounded front vowels, English tense/lax high vowels, voicing pairs).
 */
export const STRICT_CONTRAST_PAIRS = new Set<string>([
  'iː|ɪ', 'ɪ|iː',
  'uː|ʊ', 'ʊ|uː',
  'yː|iː', 'iː|yː',
  'ʏ|ɪ', 'ɪ|ʏ',
  'y|i', 'i|y',
  'øː|oː', 'oː|øː',
  'ø|o', 'o|ø',
  'p|b', 'b|p',
  't|d', 'd|t',
  'k|ɡ', 'ɡ|k',
  's|z', 'z|s',
  's|ʃ', 'ʃ|s',
  'æ|ɛ', 'ɛ|æ',
  'θ|s', 's|θ',
  'θ|t', 't|θ',
  'ð|d', 'd|ð',
  'v|f', 'f|v',
  'ç|x', 'x|ç',
  'ç|ʃ', 'ʃ|ç',
  'r|l', 'l|r',
]);

/** Checks if an observed phoneme counts as matching the target under valid accent tolerance. */
export function arePhonemesEquivalent(target: string, observed: string): boolean {
  const t = normalizeIpaToken(target);
  const o = normalizeIpaToken(observed);
  if (!t || !o) return false;
  if (t === o) return true;
  if (STRICT_CONTRAST_PAIRS.has(`${t}|${o}`)) return false;

  // Allow length-mark drop only for non-contrastive pairs (keep iː/ɪ, uː/ʊ strict via above check)
  const tBase = t.replace(/ː/g, '');
  const oBase = o.replace(/ː/g, '');
  if (tBase === oBase && !STRICT_CONTRAST_PAIRS.has(`${t}|${o}`)) return true;

  const tGroup = EQUIV_INDEX.get(t);
  const oGroup = EQUIV_INDEX.get(o);
  return tGroup !== undefined && tGroup === oGroup;
}

/** Normalizes IPA tokens to canonical forms aligned with eSpeak wav2vec2 vocabulary. */
export function normalizeIpaToken(raw: string): string {
  return raw
    .trim()
    .replace(/[ˈˌ./[\]]/g, '')
    .replace(/g/g, 'ɡ')
    .replace(/:/g, 'ː')
    .replace(/t͡ʃ/g, 'tʃ')
    .replace(/d͡ʒ/g, 'dʒ');
}

/**
 * Curated English pronunciation lexicon (General American / RP neutral core) covering
 * NoLa built-in sentences, minimal pairs, and common classroom vocabulary.
 */
const ENGLISH_LEXICON: Record<string, string[]> = {
  // Minimal pairs & target contrasts
  ship: ['ʃ', 'ɪ', 'p'],
  sheep: ['ʃ', 'iː', 'p'],
  live: ['l', 'ɪ', 'v'],
  leave: ['l', 'iː', 'v'],
  full: ['f', 'ʊ', 'l'],
  fool: ['f', 'uː', 'l'],
  pull: ['p', 'ʊ', 'l'],
  pool: ['p', 'uː', 'l'],
  bat: ['b', 'æ', 't'],
  bet: ['b', 'ɛ', 't'],
  bad: ['b', 'æ', 'd'],
  bed: ['b', 'ɛ', 'd'],
  sit: ['s', 'ɪ', 't'],
  seat: ['s', 'iː', 't'],
  bit: ['b', 'ɪ', 't'],
  beat: ['b', 'iː', 't'],
  think: ['θ', 'ɪ', 'ŋ', 'k'],
  sink: ['s', 'ɪ', 'ŋ', 'k'],
  this: ['ð', 'ɪ', 's'],
  that: ['ð', 'æ', 't'],
  three: ['θ', 'ɹ', 'iː'],
  tree: ['t', 'ɹ', 'iː'],
  // Common classroom & NoLa sentence words
  the: ['ð', 'ə'],
  a: ['ə'],
  an: ['æ', 'n'],
  i: ['aɪ'],
  we: ['w', 'iː'],
  you: ['j', 'uː'],
  they: ['ð', 'eɪ'],
  he: ['h', 'iː'],
  she: ['ʃ', 'iː'],
  it: ['ɪ', 't'],
  is: ['ɪ', 'z'],
  are: ['ɑː', 'ɹ'],
  am: ['æ', 'm'],
  was: ['w', 'ɑː', 'z'],
  were: ['w', 'ɜː', 'ɹ'],
  be: ['b', 'iː'],
  have: ['h', 'æ', 'v'],
  has: ['h', 'æ', 'z'],
  do: ['d', 'uː'],
  to: ['t', 'uː'],
  of: ['ə', 'v'],
  in: ['ɪ', 'n'],
  on: ['ɑː', 'n'],
  at: ['æ', 't'],
  for: ['f', 'ɔː', 'ɹ'],
  with: ['w', 'ɪ', 'θ'],
  and: ['æ', 'n', 'd'],
  or: ['ɔː', 'ɹ'],
  from: ['f', 'ɹ', 'ʌ', 'm'],
  my: ['m', 'aɪ'],
  your: ['j', 'ɔː', 'ɹ'],
  our: ['aʊ', 'ɹ'],
  good: ['ɡ', 'ʊ', 'd'],
  morning: ['m', 'ɔː', 'ɹ', 'n', 'ɪ', 'ŋ'],
  hello: ['h', 'ə', 'l', 'oʊ'],
  today: ['t', 'ə', 'd', 'eɪ'],
  learn: ['l', 'ɜː', 'n'],
  learning: ['l', 'ɜː', 'n', 'ɪ', 'ŋ'],
  new: ['n', 'uː'],
  language: ['l', 'æ', 'ŋ', 'ɡ', 'w', 'ɪ', 'dʒ'],
  english: ['ɪ', 'ŋ', 'ɡ', 'l', 'ɪ', 'ʃ'],
  german: ['dʒ', 'ɜː', 'm', 'ə', 'n'],
  teacher: ['t', 'iː', 'tʃ', 'ə', 'ɹ'],
  student: ['s', 't', 'uː', 'd', 'ə', 'n', 't'],
  students: ['s', 't', 'uː', 'd', 'ə', 'n', 't', 's'],
  class: ['k', 'l', 'æ', 's'],
  school: ['s', 'k', 'uː', 'l'],
  board: ['b', 'ɔː', 'ɹ', 'd'],
  whiteboard: ['w', 'aɪ', 't', 'b', 'ɔː', 'ɹ', 'd'],
  book: ['b', 'ʊ', 'k'],
  read: ['ɹ', 'iː', 'd'],
  write: ['ɹ', 'aɪ', 't'],
  writes: ['ɹ', 'aɪ', 't', 's'],
  speak: ['s', 'p', 'iː', 'k'],
  speaking: ['s', 'p', 'iː', 'k', 'ɪ', 'ŋ'],
  listen: ['l', 'ɪ', 's', 'ə', 'n'],
  practice: ['p', 'ɹ', 'æ', 'k', 't', 'ɪ', 's'],
  clear: ['k', 'l', 'ɪ', 'ɹ'],
  clearly: ['k', 'l', 'ɪ', 'ɹ', 'l', 'iː'],
  word: ['w', 'ɜː', 'd'],
  words: ['w', 'ɜː', 'd', 'z'],
  sentence: ['s', 'ɛ', 'n', 't', 'ə', 'n', 's'],
  water: ['w', 'ɔː', 't', 'ə', 'ɹ'],
  cycle: ['s', 'aɪ', 'k', 'ə', 'l'],
  rain: ['ɹ', 'eɪ', 'n'],
  sun: ['s', 'ʌ', 'n'],
  clouds: ['k', 'l', 'aʊ', 'd', 'z'],
  cloud: ['k', 'l', 'aʊ', 'd'],
  sky: ['s', 'k', 'aɪ'],
  please: ['p', 'l', 'iː', 'z'],
  thank: ['θ', 'æ', 'ŋ', 'k'],
  help: ['h', 'ɛ', 'l', 'p'],
  question: ['k', 'w', 'ɛ', 's', 'tʃ', 'ə', 'n'],
  answer: ['æ', 'n', 's', 'ə', 'ɹ'],
  time: ['t', 'aɪ', 'm'],
  every: ['ɛ', 'v', 'ɹ', 'iː'],
  day: ['d', 'eɪ'],
  slowly: ['s', 'l', 'oʊ', 'l', 'iː'],
  sound: ['s', 'aʊ', 'n', 'd'],
  sounds: ['s', 'aʊ', 'n', 'd', 'z'],
  voice: ['v', 'ɔɪ', 's'],
  short: ['ʃ', 'ɔː', 'ɹ', 't'],
  long: ['l', 'ɔː', 'ŋ'],
  green: ['ɡ', 'ɹ', 'iː', 'n'],
  blue: ['b', 'l', 'uː'],
  very: ['v', 'ɛ', 'ɹ', 'iː'],
  bread: ['b', 'ɹ', 'ɛ', 'd'],
  milk: ['m', 'ɪ', 'l', 'k'],
  fresh: ['f', 'ɹ', 'ɛ', 'ʃ'],
  warm: ['w', 'ɔː', 'ɹ', 'm'],
  food: ['f', 'uː', 'd'],
  eat: ['iː', 't'],
  drink: ['d', 'ɹ', 'ɪ', 'ŋ', 'k'],
  quiet: ['k', 'w', 'aɪ', 'ə', 't'],
  library: ['l', 'aɪ', 'b', 'ɹ', 'ɛ', 'ɹ', 'iː'],
  together: ['t', 'ə', 'ɡ', 'ɛ', 'ð', 'ə', 'ɹ'],
  dictionary: ['d', 'ɪ', 'k', 'ʃ', 'ə', 'n', 'ɛ', 'ɹ', 'iː'],
  pronunciation: ['p', 'ɹ', 'ə', 'n', 'ʌ', 'n', 's', 'iː', 'eɪ', 'ʃ', 'ə', 'n'],
  // High-frequency everyday & classroom words
  open: ['oʊ', 'p', 'ə', 'n'],
  notebook: ['n', 'oʊ', 't', 'b', 'ʊ', 'k'],
  page: ['p', 'eɪ', 'dʒ'],
  five: ['f', 'aɪ', 'v'],
  would: ['w', 'ʊ', 'd'],
  could: ['k', 'ʊ', 'd'],
  should: ['ʃ', 'ʊ', 'd'],
  like: ['l', 'aɪ', 'k'],
  glass: ['ɡ', 'l', 'æ', 's'],
  cold: ['k', 'oʊ', 'l', 'd'],
  excuse: ['ɛ', 'k', 's', 'k', 'j', 'uː', 'z'],
  me: ['m', 'iː'],
  where: ['w', 'ɛ', 'ɹ'],
  near: ['n', 'ɪ', 'ɹ'],
  nearest: ['n', 'ɪ', 'ɹ', 'ɪ', 's', 't'],
  train: ['t', 'ɹ', 'eɪ', 'n'],
  station: ['s', 't', 'eɪ', 'ʃ', 'ə', 'n'],
  wrote: ['ɹ', 'oʊ', 't'],
  soup: ['s', 'uː', 'p'],
  hot: ['h', 'ɑː', 't'],
  taste: ['t', 'eɪ', 's', 't'],
  great: ['ɡ', 'ɹ', 'eɪ', 't'],
  rainy: ['ɹ', 'eɪ', 'n', 'iː'],
  days: ['d', 'eɪ', 'z'],
  table: ['t', 'eɪ', 'b', 'ə', 'l'],
  chair: ['tʃ', 'ɛ', 'ɹ'],
  window: ['w', 'ɪ', 'n', 'd', 'oʊ'],
  door: ['d', 'ɔː', 'ɹ'],
  house: ['h', 'aʊ', 's'],
  home: ['h', 'oʊ', 'm'],
  name: ['n', 'eɪ', 'm'],
  make: ['m', 'eɪ', 'k'],
  take: ['t', 'eɪ', 'k'],
  give: ['ɡ', 'ɪ', 'v'],
  come: ['k', 'ʌ', 'm'],
  some: ['s', 'ʌ', 'm'],
  know: ['n', 'oʊ'],
  right: ['ɹ', 'aɪ', 't'],
  light: ['l', 'aɪ', 't'],
  night: ['n', 'aɪ', 't'],
  world: ['w', 'ɜː', 'l', 'd'],
  first: ['f', 'ɜː', 's', 't'],
  friend: ['f', 'ɹ', 'ɛ', 'n', 'd'],
  family: ['f', 'æ', 'm', 'ə', 'l', 'iː'],
  music: ['m', 'j', 'uː', 'z', 'ɪ', 'k'],
  story: ['s', 't', 'ɔː', 'ɹ', 'iː'],
  number: ['n', 'ʌ', 'm', 'b', 'ə', 'ɹ'],
  apple: ['æ', 'p', 'ə', 'l'],
  coffee: ['k', 'ɔː', 'f', 'iː'],
  tomorrow: ['t', 'ə', 'm', 'ɑː', 'ɹ', 'oʊ'],
  yesterday: ['j', 'ɛ', 's', 't', 'ə', 'ɹ', 'd', 'eɪ'],
};

/** Indonesian G2P — highly phonemic orthography with digraph handling. */
function indonesianWordToPhonemes(word: string): string[] {
  const out: string[] = [];
  const w = word.toLowerCase().normalize('NFC');
  let i = 0;

  // Common schwa words where <e> is /ə/ rather than /e/
  const schwaOverrides = new Set([
    'selamat', 'belajar', 'sebuah', 'dengan', 'menulis', 'membaca', 'bersama',
    'perpustakaan', 'segelas', 'terima', 'menjawab', 'pertanyaan', 'sekolah',
    'berlatih', 'berbicara', 'tenang', 'percaya', 'menyebabkan', 'penguapan',
    'menjadi', 'pelajaran', 'mendengarkan', 'sebelum', 'mengucapkannya',
    'kembali', 'memudahkan', 'mencari', 'terjemahan', 'presipitasi', 'merupakan',
    'kecepatan', 'keadaan', 'petang', 'besar', 'kecil', 'empat', 'enam', 'sembilan',
    'sepuluh', 'delapan', 'depan', 'belakang', 'telur', 'segar', 'pekan', 'peta',
    'cerita', 'membantu', 'sedikit', 'kemarin', 'sepeda', 'teman', 'senang',
    'cepat', 'keras', 'gelas', 'pedas', 'dekat', 'keluar', 'mengapa', 'bekerja',
    'bermain', 'berjalan', 'sehat', 'berhasil', 'memiliki',
  ]);
  const eIsSchwa = schwaOverrides.has(w);

  while (i < w.length) {
    const two = w.slice(i, i + 2);
    if (two === 'ng') { out.push('ŋ'); i += 2; continue; }
    if (two === 'ny') { out.push('ɲ'); i += 2; continue; }
    if (two === 'sy') { out.push('ʃ'); i += 2; continue; }
    if (two === 'kh') { out.push('x'); i += 2; continue; }
    if (two === 'ai' && i + 2 === w.length) { out.push('aɪ'); i += 2; continue; }
    if (two === 'au' && i + 2 === w.length) { out.push('aʊ'); i += 2; continue; }
    if (two === 'oi' && i + 2 === w.length) { out.push('ɔɪ'); i += 2; continue; }

    const ch = w[i];
    switch (ch) {
      case 'a': out.push('a'); break;
      case 'i': out.push('i'); break;
      case 'u': out.push('u'); break;
      case 'o': out.push('o'); break;
      case 'e':
        if (ch === 'e' && (w[i] === 'e' && eIsSchwa && i === w.indexOf('e'))) {
          out.push('ə');
        } else {
          out.push(eIsSchwa && i < w.length - 1 && (w[i + 1] === 'r' || w[i + 1] === 'l' || w[i + 1] === 'n' || w[i + 1] === 'm' || w[i + 1] === 'p' || w[i + 1] === 't' || w[i + 1] === 's') ? 'ə' : 'e');
        }
        break;
      case 'c': out.push('tʃ'); break;
      case 'j': out.push('dʒ'); break;
      case 'y': out.push('j'); break;
      case 'g': out.push('ɡ'); break;
      case 'q': out.push('k'); break;
      case 'x': out.push('k', 's'); break;
      case 'k':
        // Syllable-final k in standard Indonesian often realized as glottal stop or unreleased /k/
        out.push(i === w.length - 1 ? 'k' : 'k');
        break;
      case 'r': out.push('ɾ'); break;
      default:
        if (/[bdefhklmnpstvwz]/.test(ch)) out.push(ch);
        break;
    }
    i += 1;
  }
  return out;
}

/** German G2P — handles umlauts, diphthongs, ich/ach-Laut, sch, sp/st, ß, final devoicing. */
function germanWordToPhonemes(word: string): string[] {
  const out: string[] = [];
  const w = word.toLowerCase().normalize('NFC');
  let i = 0;

  while (i < w.length) {
    const three = w.slice(i, i + 3);
    const two = w.slice(i, i + 2);
    const ch = w[i];

    if (three === 'sch') { out.push('ʃ'); i += 3; continue; }
    if (three === 'chs') { out.push('k', 's'); i += 3; continue; }
    if (two === 'ch') {
      const prev = i > 0 ? w[i - 1] : '';
      // ach-Laut [x] after back vowels a, o, u; ich-Laut [ç] otherwise
      out.push(/[aou]/.test(prev) ? 'x' : 'ç');
      i += 2;
      continue;
    }
    if (two === 'ng') { out.push('ŋ'); i += 2; continue; }
    if (two === 'nk') { out.push('ŋ', 'k'); i += 2; continue; }
    if (two === 'ei' || two === 'ai') { out.push('aɪ'); i += 2; continue; }
    if (two === 'ie') { out.push('iː'); i += 2; continue; }
    if (two === 'eu' || two === 'äu') { out.push('ɔɪ'); i += 2; continue; }
    if (two === 'au') { out.push('aʊ'); i += 2; continue; }
    if (two === 'qu') { out.push('k', 'v'); i += 2; continue; }
    if (two === 'tz') { out.push('t', 's'); i += 2; continue; }
    if (two === 'pf') { out.push('p', 'f'); i += 2; continue; }
    if (two === 'ck') { out.push('k'); i += 2; continue; }
    if (two === 'ss' || ch === 'ß') { out.push('s'); i += two === 'ss' ? 2 : 1; continue; }
    if ((two === 'st' || two === 'sp') && i === 0) {
      out.push('ʃ', two[1]);
      i += 2;
      continue;
    }
    if (two === 'er' && w.length > 3 && (i + 2 === w.length || !/[aeiouäöü]/.test(w[i + 2] ?? ''))) {
      out.push('ɐ');
      i += 2;
      continue;
    }
    // Silent lengthening h after a vowel
    if (ch === 'h' && i > 0 && /[aeiouäöü]/.test(w[i - 1]) && (i + 1 === w.length || !/[aeiouäöü]/.test(w[i + 1]))) {
      const last = out.pop();
      if (last) out.push(last.endsWith('ː') ? last : `${last}ː`);
      i += 1;
      continue;
    }
    // Double vowels indicate length
    if (/[aeiou]/.test(ch) && two[1] === ch) {
      out.push(ch === 'i' ? 'iː' : `${ch}ː`);
      i += 2;
      continue;
    }
    // Double consonants skip repeat
    if (/[bdfklmnpt]/.test(ch) && two[1] === ch) {
      out.push(ch);
      i += 2;
      continue;
    }

    const atEnd = i === w.length - 1;
    const isOpenOrSingleCoda = (next: string, next2: string) =>
      !next || (/[bdfɡklmnprstvz]/.test(next) && (!next2 || /[aeiouäöü]/.test(next2)));

    switch (ch) {
      case 'ä': out.push(isOpenOrSingleCoda(w[i + 1] ?? '', w[i + 2] ?? '') ? 'ɛː' : 'ɛ'); break;
      case 'ö': out.push(isOpenOrSingleCoda(w[i + 1] ?? '', w[i + 2] ?? '') ? 'øː' : 'œ'); break;
      case 'ü': out.push(isOpenOrSingleCoda(w[i + 1] ?? '', w[i + 2] ?? '') ? 'yː' : 'y'); break;
      case 'a': out.push('a'); break;
      case 'e': {
        const nextCh = w[i + 1] ?? '';
        const isUnstressedSuffix =
          (atEnd && w.length > 2) ||
          (i >= w.length - 2 && /[nslm]/.test(nextCh) && w.length >= 4 && !/[aeiouäöü]/.test(w[i + 2] ?? ''));
        out.push(isUnstressedSuffix ? 'ə' : 'e');
        break;
      }
      case 'i': out.push(isOpenOrSingleCoda(w[i + 1] ?? '', w[i + 2] ?? '') && w.length <= 4 ? 'iː' : 'ɪ'); break;
      case 'o': out.push('o'); break;
      case 'u': out.push(isOpenOrSingleCoda(w[i + 1] ?? '', w[i + 2] ?? '') && w.length <= 4 ? 'uː' : 'ʊ'); break;
      case 'b': out.push(atEnd || (i === w.length - 2 && w[i + 1] === 't') ? 'p' : 'b'); break;
      case 'd': out.push(atEnd || (i === w.length - 2 && w[i + 1] === 't') ? 't' : 'd'); break;
      case 'g': out.push(atEnd || (i === w.length - 2 && w[i + 1] === 't') ? 'k' : 'ɡ'); break;
      case 'j': out.push('j'); break;
      case 'v': out.push('f'); break;
      case 'w': out.push('v'); break;
      case 'z': out.push('t', 's'); break;
      case 's': out.push(/[aeiouäöü]/.test(w[i + 1] ?? '') && i === 0 ? 'z' : 's'); break;
      case 'r': out.push('ʁ'); break;
      case 'x': out.push('k', 's'); break;
      case 'c': out.push(/[eiäöü]/.test(w[i + 1] ?? '') ? 't' : 'k'); break;
      case 'y': out.push('y'); break;
      default:
        if (/[fhklmnpt]/.test(ch)) out.push(ch);
        break;
    }
    i += 1;
  }
  return out;
}

/** English fallback rule-based G2P when a word is not in the curated lexicon. */
function englishFallbackToPhonemes(word: string): string[] {
  const out: string[] = [];
  const w = word.toLowerCase().normalize('NFC');
  let i = 0;

  while (i < w.length) {
    const four = w.slice(i, i + 4);
    const three = w.slice(i, i + 3);
    const two = w.slice(i, i + 2);
    const ch = w[i];

    if (four === 'tion' || four === 'sion') { out.push('ʃ', 'ə', 'n'); i += 4; continue; }
    if (three === 'igh') { out.push('aɪ'); i += 3; continue; }
    if (two === 'wr' && i === 0) { out.push('ɹ'); i += 2; continue; }
    if (two === 'kn' && i === 0) { out.push('n'); i += 2; continue; }
    if (two === 'wh' && i === 0) { out.push('w'); i += 2; continue; }
    if (two === 'sh') { out.push('ʃ'); i += 2; continue; }
    if (two === 'ch') { out.push('tʃ'); i += 2; continue; }
    if (two === 'th') { out.push('θ'); i += 2; continue; }
    if (two === 'ng') { out.push('ŋ'); i += 2; continue; }
    if (two === 'ph') { out.push('f'); i += 2; continue; }
    if (two === 'ee' || two === 'ea') { out.push('iː'); i += 2; continue; }
    if (two === 'oo') { out.push('uː'); i += 2; continue; }
    if (two === 'oa') { out.push('oʊ'); i += 2; continue; }
    if (two === 'ou' || two === 'ow') { out.push('aʊ'); i += 2; continue; }
    if (two === 'oi' || two === 'oy') { out.push('ɔɪ'); i += 2; continue; }
    if (two === 'ai' || two === 'ay') { out.push('eɪ'); i += 2; continue; }
    if (two === 'er' || two === 'ir' || two === 'ur') { out.push('ɜː', 'ɹ'); i += 2; continue; }
    if (two === 'ar') { out.push('ɑː', 'ɹ'); i += 2; continue; }
    if (two === 'or') { out.push('ɔː', 'ɹ'); i += 2; continue; }
    if (two === 'ck') { out.push('k'); i += 2; continue; }
    if (two === 'ge' && i + 2 === w.length) { out.push('dʒ'); i += 2; continue; }
    if (two[1] === ch && /[bdfgklmnprstz]/.test(ch)) {
      out.push(ch === 'g' ? 'ɡ' : ch === 'r' ? 'ɹ' : ch);
      i += 2;
      continue;
    }

    // Silent trailing e
    if (ch === 'e' && i === w.length - 1 && w.length > 2) { i += 1; continue; }

    // Magic-e long vowel pattern (e.g. name, time, note, cute)
    const hasMagicE =
      i + 2 === w.length - 1 &&
      /[bcdfgklmnprstvz]/.test(w[i + 1] ?? '') &&
      w[i + 2] === 'e';

    switch (ch) {
      case 'a': out.push(hasMagicE ? 'eɪ' : 'æ'); break;
      case 'e': out.push(hasMagicE ? 'iː' : 'ɛ'); break;
      case 'i': out.push(hasMagicE ? 'aɪ' : 'ɪ'); break;
      case 'o': out.push(hasMagicE ? 'oʊ' : 'ɑː'); break;
      case 'u': out.push(hasMagicE ? 'uː' : 'ʌ'); break;
      case 'c': out.push(/[eiy]/.test(w[i + 1] ?? '') ? 's' : 'k'); break;
      case 'g': out.push(/[eiy]/.test(w[i + 1] ?? '') ? 'dʒ' : 'ɡ'); break;
      case 'j': out.push('dʒ'); break;
      case 'r': out.push('ɹ'); break;
      case 'x': out.push('k', 's'); break;
      case 'y': out.push(i === 0 ? 'j' : 'iː'); break;
      default:
        if (/[bdfhklmnpstvwz]/.test(ch)) out.push(ch);
        break;
    }
    i += 1;
  }
  return out;
}

export interface WordPhonemes {
  word: string;
  phonemes: string[];
}

/** Converts a word to its canonical IPA phoneme sequence. */
export function wordToPhonemes(word: string, language: LanguageCode): string[] {
  const clean = word
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^a-zäöüß]/g, '');
  if (!clean) return [];

  if (language === 'id') return indonesianWordToPhonemes(clean);
  if (language === 'de') return germanWordToPhonemes(clean);

  // English: lexicon first, then rule fallback
  const lex = ENGLISH_LEXICON[clean];
  if (lex) return [...lex];
  return englishFallbackToPhonemes(clean);
}

/** Converts a full sentence into aligned per-word IPA phoneme arrays. */
export function sentenceToPhonemes(sentence: string, language: LanguageCode): WordPhonemes[] {
  const words = sentence
    .normalize('NFC')
    .replace(/[—–\-/]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[.,!?;:"'()\[\]{}¿¡„“”«»‚‘’]+|[.,!?;:"'()\[\]{}¿¡„“”«»‚‘’]+$/g, ''))
    .filter(Boolean);

  return words
    .map((word) => ({
      word,
      phonemes: wordToPhonemes(word, language),
    }))
    .filter((entry) => entry.phonemes.length > 0);
}

/** Plain-language Indonesian coaching tip for common phoneme difficulties. */
export function getPhonemeCoachHint(phoneme: string, language: LanguageCode): string {
  const p = normalizeIpaToken(phoneme);
  if (p === 'iː') return language === 'en' ? 'Tahan bunyi "ee" lebih panjang sambil tersenyum lebar.' : 'Ucapkan "i" lebih panjang dan tegang.';
  if (p === 'ɪ') return 'Bunyi "i" pendek dan rileks, jangan terlalu ditarik lebar.';
  if (p === 'uː') return 'Majukan dan bulatkan bibir lebih rapat untuk "oo" panjang.';
  if (p === 'ʊ') return 'Bunyi "u" pendek dan lebih terbuka daripada "oo" panjang.';
  if (p === 'yː' || p === 'y' || p === 'ʏ') return 'Ucapkan "i" dengan posisi lidah depan, tapi bulatkan bibir seperti "u".';
  if (p === 'øː' || p === 'ø' || p === 'œ') return 'Posisi lidah seperti "e", tapi bulatkan bibir seperti "o".';
  if (p === 'ʃ') return 'Bulatkan bibir sedikit dan hembuskan angin seperti menyuruh diam ("sy").';
  if (p === 'θ') return 'Letakkan ujung lidah di antara gigi atas dan bawah lalu hembuskan tanpa suara.';
  if (p === 'ð') return 'Letakkan ujung lidah di antara gigi atas dan bawah lalu bunyikan pita suara.';
  if (p === 'ç') return 'Ich-Laut: hembuskan udara lembut di langit-langit depan (seperti "ich").';
  if (p === 'x') return 'Ach-Laut: hembuskan udara dari belakang langit-langit (seperti "ach"/"kh").';
  if (p === 'ŋ') return 'Tempelkan pangkal lidah ke langit-langit belakang untuk bunyi "ng".';
  if (p === 'æ') return 'Buka mulut agak lebar dan dorong lidah sedikit ke depan ("a-e").';
  if (p === 'ɛ' || p === 'ɛː') return 'Buka mulut sedang untuk "e" terbuka.';
  if (p === 'ə') return 'Rilekskan lidah dan bibir untuk bunyi pepet "e" singkat.';
  if (p === 'v') return 'Sentuhkan gigi atas ke bibir bawah dengan suara bergetar.';
  if (p === 'z') return 'Pertahankan gesekan "s" sambil menggetarkan pita suara.';
  return `Fokuskan kejelasan bunyi /${phoneme}/ saat mengucapkan kata ini.`;
}
