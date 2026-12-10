import { describe, expect, it } from 'vitest';
import type { BoardElement } from '@/types';
import {
  interpretVoiceCommand,
  parseVoiceCommandFastPath,
} from '@/lib/ai/voice-parser';
import { translateText } from '@/lib/ai/translator';
import { generateQuestionsFromBoard } from '@/lib/ai/quiz-generator';

describe('AI engines (local fast-path, translator, board-to-quiz)', () => {
  describe('voice-parser fast-path & interpreter', () => {
    it('parses "buat peta konsep siklus air" into a 5-node concept_map in <50ms', () => {
      const start = performance.now();
      const result = parseVoiceCommandFastPath('buat peta konsep siklus air', 'id');
      const elapsed = performance.now() - start;

      expect(result.ok).toBe(true);
      expect(result.intent).toBe('concept_map');
      expect(result.source).toBe('fast-path');
      expect(elapsed).toBeLessThan(50);
      expect(result.elements).toHaveLength(1);

      const el = result.elements[0];
      expect(el.type).toBe('concept_map');
      expect(el.content.center).toBe('Siklus Air');

      const nodes = el.content.nodes as Array<{ label: string; description: string }>;
      expect(nodes).toHaveLength(5);
      const labelsJoined = nodes.map((n) => n.label).join(' ');
      expect(labelsJoined).toContain('Evaporasi');
      expect(labelsJoined).toContain('Kondensasi');
      expect(labelsJoined).toContain('Presipitasi');
      expect(labelsJoined).toContain('Infiltrasi');
      expect(labelsJoined).toContain('Koleksi');
    });

    it('parses "tulis tiga kosakata tentang makanan dalam bahasa Jerman" with exact count, articles, and umlauts', () => {
      const result = parseVoiceCommandFastPath(
        'tulis tiga kosakata tentang makanan dalam bahasa Jerman',
        'id'
      );

      expect(result.ok).toBe(true);
      expect(result.intent).toBe('vocabulary_list');
      expect(result.language).toBe('de');
      expect(result.elements).toHaveLength(1);

      const el = result.elements[0];
      expect(el.type).toBe('list');
      expect(el.language).toBe('de');

      const items = el.content.items as Array<{
        text: string;
        article?: string;
        translation?: string;
      }>;
      expect(items).toHaveLength(3);
      expect(items.every((item) => /^(der|die|das)\s+/.test(item.text))).toBe(true);
      expect(items.some((item) => /[äöüß]/.test(item.text))).toBe(true);
    });

    it('parses "buat kuis 5 soal" into create_quiz intent with quizCount=5', () => {
      const result = parseVoiceCommandFastPath('buat kuis 5 soal', 'id');
      expect(result.ok).toBe(true);
      expect(result.intent).toBe('create_quiz');
      expect(result.quizCount).toBe(5);
      expect(result.elements).toEqual([]);
      expect(result.source).toBe('fast-path');
    });

    it('supports English and German voice commands', () => {
      const enVocab = parseVoiceCommandFastPath(
        'write 5 English words about school',
        'en'
      );
      expect(enVocab.ok).toBe(true);
      expect(enVocab.intent).toBe('vocabulary_list');
      expect(enVocab.language).toBe('en');
      expect((enVocab.elements[0].content.items as unknown[]).length).toBe(5);

      const enQuiz = parseVoiceCommandFastPath('create a quiz with 4 questions');
      expect(enQuiz.intent).toBe('create_quiz');
      expect(enQuiz.quizCount).toBe(4);

      const deMap = parseVoiceCommandFastPath(
        'erstelle eine Konzeptkarte über den Wasserkreislauf',
        'de'
      );
      expect(deMap.ok).toBe(true);
      expect(deMap.intent).toBe('concept_map');
      expect(deMap.elements[0].content.center).toBe('Der Wasserkreislauf');

      const deTable = parseVoiceCommandFastPath(
        'erstelle eine Tabelle über deutsche Artikel',
        'de'
      );
      expect(deTable.ok).toBe(true);
      expect(deTable.intent).toBe('table');
      expect(deTable.elements[0].type).toBe('table');
      expect((deTable.elements[0].content.headers as string[]).length).toBe(4);
    });

    it('builds a dynamic concept map for arbitrary topics and avoids overlapping existing elements', () => {
      const first = parseVoiceCommandFastPath(
        'buat peta konsep budaya Nusantara',
        'id'
      );
      expect(first.ok).toBe(true);
      expect(first.intent).toBe('concept_map');
      const nodes = first.elements[0].content.nodes as Array<{ label: string }>;
      expect(nodes.length).toBeGreaterThanOrEqual(4);

      const second = parseVoiceCommandFastPath(
        'buat tabel perbandingan kata kerja dan kata benda',
        'id',
        first.elements
      );
      const a = first.elements[0];
      const b = second.elements[0];

      const overlaps =
        a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y;
      expect(overlaps).toBe(false);
    });

    it('falls back to a clean text note for ordinary spoken dictation and handles simulated failure safely', async () => {
      const note = await interpretVoiceCommand(
        'Hari ini kita berlatih percakapan sehari-hari di kelas.',
        { language: 'id' }
      );
      expect(note.ok).toBe(true);
      expect(note.intent).toBe('text');
      expect(note.elements[0].type).toBe('text');

      const failed = await interpretVoiceCommand('buat peta konsep siklus air', {
        language: 'id',
        simulateFailure: true,
      });
      expect(failed.ok).toBe(false);
      expect(failed.canUseManual).toBe(true);
      expect(failed.elements).toEqual([]);
    });
  });

  describe('translator', () => {
    it('translates classroom terms across ID, EN, and DE while strictly preserving German umlauts & ß', async () => {
      const toEn = await translateText('Siklus Air', 'en');
      expect(toEn.ok).toBe(true);
      expect(toEn.translatedText).toBe('Water Cycle');

      const toDe = await translateText('Jalan itu sangat besar dan indah.', 'de');
      expect(toDe.ok).toBe(true);
      expect(toDe.translatedText).toBe('Die Straße ist sehr groß und schön.');
      expect(toDe.translatedText).toContain('ß');
      expect(toDe.translatedText).toContain('ö');

      const cheese = await translateText('Keju', 'de');
      expect(cheese.ok).toBe(true);
      expect(cheese.translatedText).toBe('der Käse');
      expect(cheese.translatedText).toContain('ä');

      const dict = await translateText('Kamus', 'de');
      expect(dict.ok).toBe(true);
      expect(dict.translatedText).toBe('das Wörterbuch');

      const backToId = await translateText(
        'Die Straße ist sehr groß und schön.',
        'id'
      );
      expect(backToId.ok).toBe(true);
      expect(backToId.detectedSourceLang).toBe('de');
      expect(backToId.translatedText).toBe('Jalan itu sangat besar dan indah.');
    });

    it('returns ok:false on simulateFailure or empty text so original content stays unchanged', async () => {
      const failed = await translateText('Selamat pagi', 'de', {
        simulateFailure: true,
      });
      expect(failed.ok).toBe(false);
      expect(failed.error).toBeTruthy();
      expect(failed.translatedText).toBeUndefined();

      const empty = await translateText('   ', 'en');
      expect(empty.ok).toBe(false);
      expect(empty.error).toBeTruthy();
    });

    it('preserves multi-line structure, uppercase umlauts, and supports extraGlossary entries', async () => {
      const multiline = await translateText(
        '• Evaporasi\n• Kondensasi\n• Presipitasi',
        'en'
      );
      expect(multiline.ok).toBe(true);
      expect(multiline.translatedText).toBe(
        '• Evaporation\n• Condensation\n• Precipitation'
      );

      const withCustom = await translateText('Perpustakaan', 'de', {
        extraGlossary: [
          {
            article: 'die',
            translations: {
              id: 'Perpustakaan',
              en: 'Library',
              de: 'Bibliothek',
            },
          },
        ],
      });
      expect(withCustom.ok).toBe(true);
      expect(withCustom.translatedText).toBe('die Bibliothek');

      const upperUmlaut = await translateText('Äpfel und Übung', 'de', {
        sourceLang: 'de',
      });
      expect(upperUmlaut.ok).toBe(true);
      expect(upperUmlaut.translatedText).toBe('Äpfel und Übung');
    });
  });

  describe('board-to-quiz generator', () => {
    it('generates grounded questions from board elements including German der/die/das article questions', async () => {
      const mapRes = parseVoiceCommandFastPath('buat peta konsep siklus air', 'id');
      const germanVocabRes = parseVoiceCommandFastPath(
        'tulis tiga kosakata tentang makanan dalam bahasa Jerman',
        'id',
        mapRes.elements
      );
      const boardElements: BoardElement[] = [
        ...mapRes.elements,
        ...germanVocabRes.elements,
      ];

      const quiz = await generateQuestionsFromBoard(boardElements, {
        count: 6,
        language: 'id',
        includeSpeaking: true,
      });

      expect(quiz.source).toBe('board-analyzer');
      expect(quiz.questions).toHaveLength(6);

      // Must include German der/die/das article question(s)
      const hasGermanArticleQ = quiz.questions.some(
        (q) =>
          q.language === 'de' &&
          /(der|die|das)/i.test(q.prompt) &&
          ['der', 'die', 'das'].includes(q.correctAnswer)
      );
      expect(hasGermanArticleQ).toBe(true);

      // Must include 1 speaking question derived from the board
      const speakingQuestions = quiz.questions.filter((q) => q.type === 'speaking');
      expect(speakingQuestions).toHaveLength(1);
      expect(speakingQuestions[0].targetSentence).toBeTruthy();

      // Every MCQ must have exactly 4 distinct options including correctAnswer
      for (const q of quiz.questions) {
        if (q.type === 'mcq') {
          expect(q.options).toHaveLength(4);
          expect(new Set(q.options).size).toBe(4);
          expect(q.options).toContain(q.correctAnswer);
        }
      }
    });

    it('analyzes table, translation, and text elements from the board cleanly', async () => {
      const now = '2026-04-01T08:00:00.000Z';
      const elements: BoardElement[] = [
        {
          id: 'el-table',
          type: 'table',
          x: 40,
          y: 40,
          width: 460,
          height: 220,
          title: 'Kosakata Alam',
          language: 'de',
          content: {
            headers: ['Indonesia', 'English', 'Deutsch (Artikel)'],
            rows: [
              ['Air', 'Water', 'das Wasser'],
              ['Matahari', 'Sun', 'die Sonne'],
              ['Hujan', 'Rain', 'der Regen'],
            ],
          },
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'el-trans',
          type: 'translation',
          x: 520,
          y: 40,
          width: 420,
          height: 150,
          title: 'Terjemahan',
          language: 'de',
          content: {
            sourceLanguage: 'id',
            targetLanguage: 'de',
            sourceText: 'Matahari menghangatkan air di laut.',
            translatedText: 'Die Sonne erwärmt das Wasser im Meer.',
          },
          createdAt: now,
          updatedAt: now,
        },
        {
          id: 'el-text',
          type: 'text',
          x: 40,
          y: 280,
          width: 460,
          height: 150,
          title: 'Catatan',
          language: 'id',
          content: {
            text: 'Klorofil: Zat hijau daun yang menangkap energi cahaya matahari.',
          },
          createdAt: now,
          updatedAt: now,
        },
      ];

      const quiz = await generateQuestionsFromBoard(elements, {
        count: 5,
        language: 'id',
        includeSpeaking: true,
      });

      expect(quiz.questions).toHaveLength(5);
      expect(quiz.questions.some((q) => q.type === 'speaking')).toBe(true);
      expect(
        quiz.questions.some(
          (q) =>
            /(der|die|das)/i.test(q.prompt) &&
            ['der', 'die', 'das'].includes(q.correctAnswer)
        )
      ).toBe(true);
    });

    it('generates clean fallback questions when the board is empty', async () => {
      const quiz = await generateQuestionsFromBoard([], {
        count: 4,
        language: 'de',
      });

      expect(quiz.questions).toHaveLength(4);
      for (const q of quiz.questions) {
        expect(q.prompt.length).toBeGreaterThan(5);
        expect(q.correctAnswer.length).toBeGreaterThan(0);
        if (q.type === 'mcq') {
          expect(q.options).toHaveLength(4);
          expect(q.options).toContain(q.correctAnswer);
        }
      }
    });
  });

  describe('built-in concept map templates', () => {
    it('supports fotosintesis, tata surya, artikel jerman, and makanan templates', () => {
      const photo = parseVoiceCommandFastPath('buat peta konsep fotosintesis', 'id');
      expect(photo.elements[0].content.center).toBe('Fotosintesis');

      const solar = parseVoiceCommandFastPath('create a mind map about solar system', 'en');
      expect(solar.elements[0].content.center).toBe('Solar System');

      const articles = parseVoiceCommandFastPath('buat bagan artikel jerman der die das', 'id');
      expect(articles.elements[0].content.center).toBe('Artikel Jerman');

      const food = parseVoiceCommandFastPath('buat peta konsep makanan', 'id');
      expect(food.elements[0].content.center).toBe('Makanan & Minuman');
    });
  });
});
