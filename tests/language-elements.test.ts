import { describe, expect, it } from 'vitest';
import {
  analyzeSentenceStructure,
  extractSpeakingCandidatesFromElement,
} from '@/lib/ai/language-elements';
import {
  interpretVoiceCommand,
  parseVoiceCommandFastPath,
} from '@/lib/ai/voice-parser';
import { generateQuestionsFromBoard } from '@/lib/ai/quiz-generator';
import { sanitizeBoardElements } from '@/lib/security';
import type { VocabCardItem } from '@/types';

describe('PRD 5.1a — Elemen Bahasa di Papan (Elemen 1, 2, dan 3)', () => {
  describe('Elemen 1: Kartu Kosakata (vocab_card)', () => {
    it('creates German food vocabulary cards from bundled dictionary with der/die/das articles and umlauts', () => {
      const res = parseVoiceCommandFastPath(
        'buat kartu kosakata tema makanan dalam bahasa Jerman',
        'id'
      );

      expect(res.ok).toBe(true);
      expect(res.intent).toBe('vocab_card');
      expect(res.language).toBe('de');
      expect(res.elements).toHaveLength(1);

      const el = res.elements[0];
      expect(el.type).toBe('vocab_card');
      expect(el.isDraft).toBe(true);

      const items = (el.content.items ?? []) as VocabCardItem[];
      expect(items.length).toBeGreaterThanOrEqual(3);
      expect(items.some((it) => it.source === 'dictionary')).toBe(true);
      expect(items.every((it) => Boolean(it.word && it.meaningId && it.example))).toBe(true);
      expect(items.some((it) => it.article === 'der' || it.article === 'die' || it.article === 'das')).toBe(true);
      // Preserves German UTF-8 umlauts or ß in vocabulary or examples
      const joined = items.map((it) => `${it.word} ${it.example}`).join(' ');
      expect(/[äöüßÄÖÜ]/.test(joined)).toBe(true);
    });

    it('supports Indonesian and English vocabulary cards via voice/text commands', () => {
      const enRes = parseVoiceCommandFastPath(
        'create vocabulary cards about school in English',
        'en'
      );
      expect(enRes.ok).toBe(true);
      expect(enRes.intent).toBe('vocab_card');
      expect(enRes.language).toBe('en');
      expect(enRes.elements[0].type).toBe('vocab_card');

      const idRes = parseVoiceCommandFastPath(
        'buat kartu kosakata tema keluarga dalam bahasa Indonesia',
        'id'
      );
      expect(idRes.ok).toBe(true);
      expect(idRes.intent).toBe('vocab_card');
      expect(idRes.language).toBe('id');
      expect(idRes.elements[0].type).toBe('vocab_card');
    });
  });

  describe('Elemen 2: Bedah Kalimat (sentence_analysis) — minimal 5 kalimat per bahasa', () => {
    const indonesianSentences = [
      'Adik membaca buku di perpustakaan',
      'Guru menjelaskan materi di kelas',
      'Kami belajar bahasa Jerman setiap pagi',
      'Ibu memasak sup di dapur',
      'Siswa menulis catatan pada buku tulis',
    ];

    it.each(indonesianSentences)(
      'analyzes Indonesian sentence "%s" with SPOK labels',
      (sentence) => {
        const analysis = analyzeSentenceStructure(sentence, 'id');
        expect(analysis.language).toBe('id');
        const labels = analysis.parts.map((p) => p.label);
        expect(labels).toContain('Subjek');
        expect(labels).toContain('Predikat');
        expect(labels).toContain('Objek');
        expect(labels).toContain('Keterangan');
      }
    );

    const englishSentences = [
      'She reads a book in the library',
      'The teacher explains the lesson in class',
      'We study German every morning',
      'My mother cooks soup in the kitchen',
      'Students write notes in the notebook',
    ];

    it.each(englishSentences)(
      'analyzes English sentence "%s" with SVO + Adverbial labels',
      (sentence) => {
        const analysis = analyzeSentenceStructure(sentence, 'en');
        expect(analysis.language).toBe('en');
        const labels = analysis.parts.map((p) => p.label);
        expect(labels).toContain('Subject');
        expect(labels).toContain('Verb');
        expect(labels).toContain('Object');
        expect(labels).toContain('Adverbial');
      }
    );

    const germanSentences = [
      'Ich lese ein Buch in der Bibliothek',
      'Der Lehrer erklärt die Grammatik im Unterricht',
      'Wir lernen Deutsch in der Schule',
      'Heute lese ich ein Buch',
      'Meine Mutter kocht Suppe in der Küche',
    ];

    it.each(germanSentences)(
      'analyzes German sentence "%s" with V2 verb-second rule labels',
      (sentence) => {
        const analysis = analyzeSentenceStructure(sentence, 'de');
        expect(analysis.language).toBe('de');
        const labels = analysis.parts.map((p) => p.label);
        expect(labels).toContain('Subjekt');
        expect(labels).toContain('Verb (Pos. 2)');
        expect(labels).toContain('Objekt');
        // Verb must always be the 2nd constituent (index 1) in German V2 main clauses!
        expect(analysis.parts[1].role).toBe('verb');
      }
    );

    it('parses "bedah kalimat: Ich lese ein Buch" via voice command fast-path as draft', () => {
      const res = parseVoiceCommandFastPath('bedah kalimat: Ich lese ein Buch', 'id');
      expect(res.ok).toBe(true);
      expect(res.intent).toBe('sentence_analysis');
      expect(res.elements).toHaveLength(1);
      expect(res.elements[0].type).toBe('sentence_analysis');
      expect(res.elements[0].isDraft).toBe(true);
      expect(res.elements[0].language).toBe('de');
    });
  });

  describe('Elemen 3: Perbandingan Dua Bahasa (language_compare)', () => {
    it('creates side-by-side comparison with word-order highlights for ID and DE', () => {
      const res = parseVoiceCommandFastPath(
        'bandingkan kalimat ini dalam bahasa Indonesia dan Jerman: Saya membaca buku di perpustakaan',
        'id'
      );

      expect(res.ok).toBe(true);
      expect(res.intent).toBe('language_compare');
      expect(res.elements).toHaveLength(1);

      const el = res.elements[0];
      expect(el.type).toBe('language_compare');
      expect(el.isDraft).toBe(true);
      expect(el.content.leftLanguage).toBe('id');
      expect(el.content.rightLanguage).toBe('de');
      expect(String(el.content.leftSentence)).toContain('Saya membaca buku');
      expect(String(el.content.rightSentence).length).toBeGreaterThan(5);
      expect(Array.isArray(el.content.orderHighlights)).toBe(true);
      expect((el.content.orderHighlights as unknown[]).length).toBeGreaterThan(0);
    });

    it('reuses latest sentence on board when teacher says "bandingkan kalimat ini dalam bahasa Indonesia dan Jerman"', () => {
      const prev = parseVoiceCommandFastPath('bedah kalimat: Adik membaca buku di perpustakaan', 'id');
      const res = parseVoiceCommandFastPath(
        'bandingkan kalimat ini dalam bahasa Indonesia dan Jerman',
        'id',
        prev.elements
      );

      expect(res.ok).toBe(true);
      expect(res.intent).toBe('language_compare');
      expect(String(res.elements[0].content.leftSentence)).toContain('Adik membaca buku');
    });
  });

  describe('Fallback, Sanitasi, dan Rantai ke Kuis & Latihan Berbicara', () => {
    it('returns an editable blank fallback template when AI fails', async () => {
      const res = await interpretVoiceCommand(
        'buat kartu kosakata tema makanan dalam bahasa Jerman',
        { language: 'de', simulateFailure: true }
      );
      expect(res.ok).toBe(false);
      expect(res.canUseManual).toBe(true);
      expect(res.fallbackTemplate).toBeDefined();
      expect(res.fallbackTemplate?.type).toBe('vocab_card');
      expect(res.fallbackTemplate?.isDraft).toBe(true);
    });

    it('sanitizes all 3 new language element types and preserves isDraft', () => {
      const vc = parseVoiceCommandFastPath('buat kartu kosakata tema makanan dalam bahasa Jerman', 'id').elements[0];
      const sa = parseVoiceCommandFastPath('bedah kalimat: Ich lese ein Buch', 'id').elements[0];
      const lc = parseVoiceCommandFastPath('bandingkan kalimat ini dalam bahasa Indonesia dan Inggris: Saya membaca buku', 'id').elements[0];

      const safe = sanitizeBoardElements([vc, sa, lc]);
      expect(safe.map((e) => e.type)).toEqual([
        'vocab_card',
        'sentence_analysis',
        'language_compare',
      ]);
      expect(safe.every((e) => e.isDraft === true)).toBe(true);
    });

    it('generates quiz questions and speaking sentences directly from the element content itself', async () => {
      const vc = parseVoiceCommandFastPath(
        'buat kartu kosakata tema makanan dalam bahasa Jerman',
        'id'
      ).elements[0];
      const sa = parseVoiceCommandFastPath(
        'bedah kalimat: Adik membaca buku di perpustakaan',
        'id'
      ).elements[0];
      const lc = parseVoiceCommandFastPath(
        'bandingkan kalimat ini dalam bahasa Indonesia dan Jerman: Saya membaca buku',
        'id'
      ).elements[0];

      // Quiz from vocab_card uses its own words/articles
      const vcQuiz = await generateQuestionsFromBoard([vc], { count: 4, language: 'de' });
      expect(vcQuiz.questions.length).toBeGreaterThanOrEqual(3);
      const vcItems = vc.content.items as VocabCardItem[];
      const allPromptsAndAnswers = vcQuiz.questions
        .map((q) => `${q.prompt} ${q.correctAnswer}`)
        .join(' ');
      expect(
        vcItems.some((it) => allPromptsAndAnswers.includes(it.word) || allPromptsAndAnswers.includes(it.meaningId))
      ).toBe(true);

      // Quiz from sentence_analysis tests parts of that exact sentence
      const saQuiz = await generateQuestionsFromBoard([sa], { count: 4, language: 'id' });
      expect(saQuiz.questions.length).toBeGreaterThanOrEqual(3);
      expect(saQuiz.questions.some((q) => q.prompt.includes('Adik membaca buku di perpustakaan'))).toBe(true);

      // Quiz from language_compare tests that exact pair
      const lcQuiz = await generateQuestionsFromBoard([lc], { count: 2, language: 'id' });
      expect(lcQuiz.questions.some((q) => q.prompt.includes('Saya membaca buku'))).toBe(true);

      // Speaking extraction pulls sentences directly from each element
      const vcSpeaking = extractSpeakingCandidatesFromElement(vc, 'de');
      expect(vcSpeaking.length).toBeGreaterThan(0);
      expect(vcSpeaking[0].text).toBe(vcItems[0].example);

      const saSpeaking = extractSpeakingCandidatesFromElement(sa, 'id');
      expect(saSpeaking[0].text).toBe('Adik membaca buku di perpustakaan');

      const lcSpeaking = extractSpeakingCandidatesFromElement(lc, 'de');
      expect(lcSpeaking.length).toBe(2);
    });
  });
});
