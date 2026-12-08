import { describe, expect, it } from 'vitest';
import {
  aggregateFrequentMissedWords,
  areWordsEquivalent,
  compareSpokenSentence,
  normalizeSpeakingText,
} from '@/lib/logic/speaking';

const INDONESIAN_SENTENCES = [
  'Selamat pagi, teman-teman, mari kita mulai pelajaran hari ini.',
  'Matahari menghangatkan air di laut dan membentuk awan di langit.',
  'Saya membaca buku cerita di perpustakaan sekolah setiap sore.',
  'Guru menuliskan peta konsep siklus air di papan tulis.',
  'Anak-anak berdiskusi tentang makanan sehat bersama kelompoknya.',
  'Tolong buka buku catatan dan dengarkan penjelasan dengan baik.',
  'Air hujan meresap ke dalam tanah menjadi cadangan air tanah.',
  'Kami berlatih mengucapkan tiga kalimat baru dalam bahasa Jerman.',
  'Terima kasih banyak atas bantuan kamu selama belajar di kelas.',
  'Siswa mengerjakan kuis singkat dengan penuh semangat hari ini.',
  'Pohon hijau menyerap karbon dioksida dan menghasilkan oksigen segar.',
];

const ENGLISH_SENTENCES = [
  'Good morning everyone, let us begin our language lesson today.',
  "I'm practicing English vocabulary with my classmates in the room.",
  "Don't forget to open your notebook and review the water cycle.",
  'The sun warms water in the ocean and creates white clouds.',
  'We bought three fresh apples and warm bread for breakfast.',
  'Please listen carefully to the teacher and repeat the sentence.',
  'Students work together in small groups to solve the quiz.',
  'Rain falls from heavy clouds and flows back into rivers.',
  "It's important to practice speaking aloud for five minutes daily.",
  'Thank you very much for helping me understand this grammar rule.',
  'Our school dictionary includes clear definitions and helpful examples.',
];

const GERMAN_SENTENCES = [
  'Die Straße ist heute sehr groß und schön.',
  'Ich möchte bitte ein Glas kaltes Wasser trinken.',
  'Der Schüler übt jeden Tag die deutsche Sprache.',
  'Das Wörterbuch hilft beim Lernen neuer Vokabeln im Unterricht.',
  'Guten Morgen, bitte öffne das Buch auf Seite zehn.',
  'Der Apfel und der Käse liegen frisch auf dem Tisch.',
  'Die Sonne erwärmt das Wasser im Meer und bildet Wolken.',
  'Wir hören aufmerksam zu und schreiben drei Sätze ins Heft.',
  'Die Prüfung in der Schule war einfach und sehr fair.',
  'Vielen Dank für deine Hilfe, und herzliche Grüße nach Hause!',
  'Das Gemüse und das Obst schmecken zusammen wirklich süß und lecker.',
];

describe('speaking evaluation logic', () => {
  describe('accurate sentences across ID, EN, DE (>= 10 each, ZERO false wrong tags)', () => {
    it('evaluates >= 10 Indonesian sentences spoken accurately as 100% perfect with zero wrong tags', () => {
      expect(INDONESIAN_SENTENCES.length).toBeGreaterThanOrEqual(10);

      for (const sentence of INDONESIAN_SENTENCES) {
        // Simulate realistic STT output (lowercase, no punctuation, hyphens as spaces)
        const sttTranscript = sentence
          .toLowerCase()
          .replace(/[.,!?]/g, '')
          .replace(/-/g, ' ');
        const result = compareSpokenSentence(sentence, sttTranscript, 'id');

        expect(result.accuracy, `ID sentence failed: "${sentence}"`).toBe(1);
        expect(result.feedbackKey).toBe('perfect');
        expect(result.wrongWords).toEqual([]);
        expect(result.words.every((w) => w.status === 'correct')).toBe(true);
        // Must NEVER include an accent score
        expect('accentScore' in result).toBe(false);
      }
    });

    it('evaluates >= 10 English sentences spoken accurately as 100% perfect with zero wrong tags', () => {
      expect(ENGLISH_SENTENCES.length).toBeGreaterThanOrEqual(10);

      for (const sentence of ENGLISH_SENTENCES) {
        const sttTranscript = sentence
          .toLowerCase()
          .replace(/[.,!?]/g, '')
          .replace(/\bthree\b/g, '3')
          .replace(/\bfive\b/g, '5');
        const result = compareSpokenSentence(sentence, sttTranscript, 'en');

        expect(result.accuracy, `EN sentence failed: "${sentence}"`).toBe(1);
        expect(result.feedbackKey).toBe('perfect');
        expect(result.wrongWords).toEqual([]);
        expect(result.words.every((w) => w.status === 'correct')).toBe(true);
      }
    });

    it('evaluates >= 10 German sentences (with ä, ö, ü, ß, der/die/das) spoken accurately as 100% perfect', () => {
      expect(GERMAN_SENTENCES.length).toBeGreaterThanOrEqual(10);

      for (const sentence of GERMAN_SENTENCES) {
        const sttTranscript = sentence
          .toLowerCase()
          .replace(/[.,!?]/g, '')
          .replace(/\bdrei\b/g, '3')
          .replace(/\bzehn\b/g, '10');
        const result = compareSpokenSentence(sentence, sttTranscript, 'de');

        expect(result.accuracy, `DE sentence failed: "${sentence}"`).toBe(1);
        expect(result.feedbackKey).toBe('perfect');
        expect(result.wrongWords).toEqual([]);
        expect(result.words.every((w) => w.status === 'correct')).toBe(true);
      }
    });
  });

  describe('German umlaut & ß precision', () => {
    it('flags German umlaut pronunciation errors ("schon" vs "schön", "Schuler" vs "Schüler") as wrong', () => {
      expect(areWordsEquivalent('schön', 'schon', 'de')).toBe(false);
      expect(areWordsEquivalent('Schüler', 'Schuler', 'de')).toBe(false);
      expect(areWordsEquivalent('Wörterbuch', 'Worterbuch', 'de')).toBe(false);
      expect(areWordsEquivalent('üben', 'uben', 'de')).toBe(false);

      const evalResult = compareSpokenSentence(
        'Die Straße ist heute sehr groß und schön.',
        'Die Straße ist heute sehr groß und schon',
        'de'
      );

      expect(evalResult.feedbackKey).toBe('almost');
      expect(evalResult.wrongWords).toEqual(['schön']);
      const lastWord = evalResult.words[evalResult.words.length - 1];
      expect(lastWord.status).toBe('wrong');
      expect(lastWord.spokenWord).toBe('schon');
    });

    it('tolerates identical-pronunciation German STT orthography ß <-> ss ("Straße" vs "Strasse")', () => {
      expect(areWordsEquivalent('Straße', 'Strasse', 'de')).toBe(true);
      expect(areWordsEquivalent('groß', 'gross', 'de')).toBe(true);

      const evalResult = compareSpokenSentence(
        'Die Straße ist groß.',
        'die strasse ist gross',
        'de'
      );
      expect(evalResult.accuracy).toBe(1);
      expect(evalResult.feedbackKey).toBe('perfect');
    });
  });

  describe('alignment, mispronunciations, skipped words, filler words, and empty speech', () => {
    it('flags a mispronounced word cleanly without affecting surrounding words', () => {
      const result = compareSpokenSentence(
        'Saya makan roti setiap pagi.',
        'saya minum roti setiap pagi',
        'id'
      );

      expect(result.words.map((w) => w.status)).toEqual([
        'correct',
        'wrong',
        'correct',
        'correct',
        'correct',
      ]);
      expect(result.wrongWords).toEqual(['makan']);
      expect(result.accuracy).toBe(0.8);
      expect(result.feedbackKey).toBe('almost');
    });

    it('aligns a mid-sentence skipped word as missed WITHOUT cascading errors to following words', () => {
      const result = compareSpokenSentence(
        'The sun warms water in the ocean.',
        'the sun water in the ocean',
        'en'
      );

      expect(result.words.map((w) => [w.targetWord, w.status])).toEqual([
        ['The', 'correct'],
        ['sun', 'correct'],
        ['warms', 'missed'],
        ['water', 'correct'],
        ['in', 'correct'],
        ['the', 'correct'],
        ['ocean', 'correct'],
      ]);
      expect(result.wrongWords).toEqual(['warms']);
      expect(result.accuracy).toBeCloseTo(6 / 7, 3);
    });

    it('ignores extra filler words spoken by the student', () => {
      const result = compareSpokenSentence(
        'Saya belajar bahasa Jerman.',
        'ehm saya eee belajar bahasa Jerman ya',
        'id'
      );

      expect(result.accuracy).toBe(1);
      expect(result.feedbackKey).toBe('perfect');
      expect(result.wrongWords).toEqual([]);
    });

    it('normalizes punctuation, case, and English contractions cleanly', () => {
      expect(normalizeSpeakingText("I'm sure you don't mind!", 'en')).toBe(
        'im sure you dont mind'
      );
      const result = compareSpokenSentence(
        "Don't forget! I'm ready.",
        'dont forget im ready',
        'en'
      );
      expect(result.accuracy).toBe(1);
      expect(result.feedbackKey).toBe('perfect');
    });

    it('returns no_speech with 0 accuracy and all target words missed on empty input', () => {
      const result = compareSpokenSentence(
        'Guten Morgen, liebe Klasse!',
        '   ',
        'de'
      );

      expect(result.feedbackKey).toBe('no_speech');
      expect(result.accuracy).toBe(0);
      expect(result.words).toHaveLength(4);
      expect(result.words.every((w) => w.status === 'missed')).toBe(true);
      expect(result.wrongWords).toEqual(['Guten', 'Morgen', 'liebe', 'Klasse']);
    });
  });

  describe('aggregateFrequentMissedWords', () => {
    it('aggregates and sorts frequently missed/wrong words across multiple attempts', () => {
      const a1 = compareSpokenSentence(
        'Die Straße ist schön.',
        'Die Straße ist schon',
        'de'
      );
      const a2 = compareSpokenSentence(
        'Der Schüler übt schön.',
        'Der Schuler ubt schon',
        'de'
      );
      const a3 = compareSpokenSentence(
        'Evaporasi adalah penguapan air.',
        'Kondensasi adalah penguapan air',
        'id'
      );

      const summary = aggregateFrequentMissedWords(
        [
          { words: a1.words, language: 'de' },
          { words: a2.words, language: 'de' },
          { words: a3.words, language: 'id' },
        ],
        5
      );

      expect(summary[0]).toEqual({ word: 'schön', language: 'de', count: 2 });
      expect(summary.some((item) => item.word === 'Schüler' && item.count === 1)).toBe(
        true
      );
      expect(
        summary.some((item) => item.word === 'Evaporasi' && item.language === 'id')
      ).toBe(true);
    });
  });
});
