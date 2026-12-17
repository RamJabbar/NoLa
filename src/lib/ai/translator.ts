import type { LanguageCode } from '@/types';

export interface GlossaryItem {
  id: string;
  en: string;
  de: string;
  /** Optional alternate German form without article for bare-word matching */
  deBare?: string;
}

export interface TranslateOptions {
  sourceLang?: LanguageCode | 'auto';
  simulateFailure?: boolean;
  extraGlossary?: Array<{
    translations: Record<LanguageCode, string>;
    article?: 'der' | 'die' | 'das';
  }>;
}

export interface TranslationResult {
  ok: boolean;
  translatedText?: string;
  detectedSourceLang?: LanguageCode;
  source?: 'glossary' | 'llm';
  error?: string;
}

/**
 * Rich built-in trilingual classroom phrasebook and lexicon (ID <-> EN <-> DE).
 * Strictly preserves UTF-8 German umlauts (ä, ö, ü, Ä, Ö, Ü), ß, and der/die/das articles.
 */
const BUILTIN_GLOSSARY: GlossaryItem[] = [
  // Classroom & Water Cycle full sentences
  {
    id: 'Matahari menghangatkan air di laut dan membentuk awan.',
    en: 'The sun warms the water in the sea and forms clouds.',
    de: 'Die Sonne erwärmt das Wasser im Meer und bildet Wolken.',
  },
  {
    id: 'Jalan itu sangat besar dan indah.',
    en: 'The street is very big and beautiful.',
    de: 'Die Straße ist sehr groß und schön.',
  },
  {
    id: 'Jalan itu hari ini sangat besar dan indah.',
    en: 'The street is very big and beautiful today.',
    de: 'Die Straße ist heute sehr groß und schön.',
  },
  {
    id: 'Siswa berlatih bahasa Jerman setiap hari.',
    en: 'The student practices the German language every day.',
    de: 'Der Schüler übt jeden Tag die deutsche Sprache.',
  },
  {
    id: 'Saya ingin minum segelas air dingin, tolong.',
    en: 'I would like to drink a glass of cold water, please.',
    de: 'Ich möchte bitte ein Glas kaltes Wasser trinken.',
  },
  {
    id: 'Saya makan sebuah apel setiap pagi.',
    en: 'I eat an apple every morning.',
    de: 'Ich esse jeden Morgen einen Apfel.',
  },
  {
    id: 'Hari ini kita belajar kosakata baru di kelas.',
    en: 'Today we are learning new vocabulary in class.',
    de: 'Heute lernen wir neue Vokabeln im Unterricht.',
  },
  {
    id: 'Guru menulis peta konsep di papan tulis.',
    en: 'The teacher writes a concept map on the whiteboard.',
    de: 'Der Lehrer schreibt eine Konzeptkarte an die Tafel.',
  },
  {
    id: 'Tolong buka buku dan dengarkan dengan baik.',
    en: 'Please open the book and listen carefully.',
    de: 'Bitte öffne das Buch und höre gut zu.',
  },
  {
    id: 'Matahari bersinar dan airnya hangat.',
    en: 'The sun is shining and the water is warm.',
    de: 'Die Sonne scheint und das Wasser ist warm.',
  },
  {
    id: 'Hari ini kita belajar kosakata alam dalam tiga bahasa: Indonesia, Inggris, dan Jerman (lengkap dengan artikel der/die/das). Klik kata atau gunakan kamus untuk melihat definisi!',
    en: 'Today we learn nature vocabulary in three languages: Indonesian, English, and German (complete with der/die/das articles). Click a word or use the dictionary to see the definition!',
    de: 'Heute lernen wir Naturvokabeln in drei Sprachen: Indonesisch, Englisch und Deutsch (komplett mit den Artikeln der/die/das). Klicke auf ein Wort oder nutze das Wörterbuch, um die Definition zu sehen!',
  },
  {
    id: 'dalam tiga bahasa',
    en: 'in three languages',
    de: 'in drei Sprachen',
  },
  {
    id: 'lengkap dengan',
    en: 'complete with',
    de: 'komplett mit',
  },
  {
    id: 'untuk melihat definisi',
    en: 'to see the definition',
    de: 'um die Definition zu sehen',
  },
  {
    id: 'gunakan',
    en: 'use',
    de: 'benutze',
  },
  {
    id: 'klik kata',
    en: 'click a word',
    de: 'klicke auf ein Wort',
  },
  {
    id: 'Perpustakaan',
    en: 'Library',
    de: 'die Bibliothek',
    deBare: 'Bibliothek',
  },
  {
    id: 'Adik',
    en: 'Younger sibling',
    de: 'das jüngere Geschwister',
    deBare: 'jüngere Geschwister',
  },
  {
    id: 'membaca buku',
    en: 'read a book',
    de: 'ein Buch lesen',
  },

  // Greetings & Everyday Phrases
  { id: 'Selamat pagi', en: 'Good morning', de: 'Guten Morgen' },
  { id: 'Selamat siang', en: 'Good day', de: 'Guten Tag' },
  { id: 'Selamat sore', en: 'Good afternoon', de: 'Guten Nachmittag' },
  { id: 'Selamat malam', en: 'Good evening', de: 'Guten Abend' },
  { id: 'Selamat tidur', en: 'Good night', de: 'Gute Nacht' },
  { id: 'Terima kasih banyak', en: 'Thank you very much', de: 'Vielen Dank' },
  { id: 'Terima kasih', en: 'Thank you', de: 'Danke schön' },
  { id: 'Sama-sama', en: "You're welcome", de: 'Bitte schön' },
  { id: 'Sampai jumpa', en: 'Goodbye', de: 'Auf Wiedersehen' },
  { id: 'Sampai nanti', en: 'See you soon', de: 'Bis bald' },
  { id: 'Apa kabar?', en: 'How are you?', de: 'Wie geht es dir?' },
  { id: 'Kabar baik', en: 'I am fine', de: 'Mir geht es gut' },
  { id: 'Permisi', en: 'Excuse me', de: 'Entschuldigung' },
  { id: 'Maaf', en: 'Sorry', de: 'Es tut mir leid' },
  { id: 'Tolong', en: 'Please', de: 'Bitte' },
  { id: 'Halo', en: 'Hello', de: 'Hallo' },
  { id: 'Dadah', en: 'Bye', de: 'Tschüss' },
  { id: 'Salam hangat', en: 'Warm greetings', de: 'Herzliche Grüße' },

  // Water Cycle & Nature (Siklus Air)
  { id: 'Siklus Air', en: 'Water Cycle', de: 'Der Wasserkreislauf', deBare: 'Wasserkreislauf' },
  { id: 'Daur Air', en: 'Water Cycle', de: 'Der Wasserkreislauf', deBare: 'Wasserkreislauf' },
  { id: 'Evaporasi', en: 'Evaporation', de: 'die Verdunstung', deBare: 'Verdunstung' },
  { id: 'Penguapan', en: 'Evaporation', de: 'die Verdunstung', deBare: 'Verdunstung' },
  { id: 'Kondensasi', en: 'Condensation', de: 'die Kondensation', deBare: 'Kondensation' },
  { id: 'Pembentukan Awan', en: 'Cloud Formation', de: 'die Wolkenbildung', deBare: 'Wolkenbildung' },
  { id: 'Presipitasi', en: 'Precipitation', de: 'der Niederschlag', deBare: 'Niederschlag' },
  { id: 'Infiltrasi', en: 'Infiltration', de: 'die Versickerung', deBare: 'Versickerung' },
  { id: 'Penyerapan', en: 'Absorption', de: 'die Versickerung', deBare: 'Versickerung' },
  { id: 'Koleksi', en: 'Collection', de: 'die Sammlung', deBare: 'Sammlung' },
  { id: 'Aliran ke Laut', en: 'Runoff to Ocean', de: 'der Abfluss ins Meer', deBare: 'Abfluss ins Meer' },
  { id: 'Uap air', en: 'Water vapor', de: 'der Wasserdampf', deBare: 'Wasserdampf' },
  { id: 'Air tanah', en: 'Groundwater', de: 'das Grundwasser', deBare: 'Grundwasser' },
  { id: 'Panas matahari', en: 'Solar heat', de: 'die Sonnenwärme', deBare: 'Sonnenwärme' },
  { id: 'Cahaya matahari', en: 'Sunlight', de: 'das Sonnenlicht', deBare: 'Sonnenlicht' },
  { id: 'Fotosintesis', en: 'Photosynthesis', de: 'die Photosynthese', deBare: 'Photosynthese' },
  { id: 'Tata Surya', en: 'Solar System', de: 'das Sonnensystem', deBare: 'Sonnensystem' },
  { id: 'Klorofil', en: 'Chlorophyll', de: 'das Chlorophyll', deBare: 'Chlorophyll' },
  { id: 'Oksigen', en: 'Oxygen', de: 'der Sauerstoff', deBare: 'Sauerstoff' },
  { id: 'Karbon dioksida', en: 'Carbon dioxide', de: 'das Kohlendioxid', deBare: 'Kohlendioxid' },
  { id: 'Glukosa', en: 'Glucose', de: 'die Glukose', deBare: 'Glukose' },
  { id: 'Air', en: 'Water', de: 'das Wasser', deBare: 'Wasser' },
  { id: 'Matahari', en: 'Sun', de: 'die Sonne', deBare: 'Sonne' },
  { id: 'Awan', en: 'Cloud', de: 'die Wolke', deBare: 'Wolke' },
  { id: 'Hujan', en: 'Rain', de: 'der Regen', deBare: 'Regen' },
  { id: 'Salju', en: 'Snow', de: 'der Schnee', deBare: 'Schnee' },
  { id: 'Sungai', en: 'River', de: 'der Fluss', deBare: 'Fluss' },
  { id: 'Laut', en: 'Sea', de: 'das Meer', deBare: 'Meer' },
  { id: 'Danau', en: 'Lake', de: 'der See', deBare: 'See' },
  { id: 'Gunung', en: 'Mountain', de: 'der Berg', deBare: 'Berg' },
  { id: 'Pohon', en: 'Tree', de: 'der Baum', deBare: 'Baum' },
  { id: 'Bunga', en: 'Flower', de: 'die Blume', deBare: 'Blume' },
  { id: 'Angin', en: 'Wind', de: 'der Wind', deBare: 'Wind' },
  { id: 'Bumi', en: 'Earth', de: 'die Erde', deBare: 'Erde' },
  { id: 'Langit', en: 'Sky', de: 'der Himmel', deBare: 'Himmel' },
  { id: 'Tanah', en: 'Soil', de: 'der Boden', deBare: 'Boden' },
  { id: 'Alam', en: 'Nature', de: 'die Natur', deBare: 'Natur' },
  { id: 'Cuaca', en: 'Weather', de: 'das Wetter', deBare: 'Wetter' },

  // Food & Drinks (Makanan & Minuman)
  { id: 'Makanan', en: 'Food', de: 'das Essen', deBare: 'Essen' },
  { id: 'Minuman', en: 'Drink', de: 'das Getränk', deBare: 'Getränk' },
  { id: 'Apel', en: 'Apple', de: 'der Apfel', deBare: 'Apfel' },
  { id: 'Roti', en: 'Bread', de: 'das Brot', deBare: 'Brot' },
  { id: 'Keju', en: 'Cheese', de: 'der Käse', deBare: 'Käse' },
  { id: 'Susu', en: 'Milk', de: 'die Milch', deBare: 'Milch' },
  { id: 'Kopi', en: 'Coffee', de: 'der Kaffee', deBare: 'Kaffee' },
  { id: 'Teh', en: 'Tea', de: 'der Tee', deBare: 'Tee' },
  { id: 'Sup', en: 'Soup', de: 'die Suppe', deBare: 'Suppe' },
  { id: 'Sayuran', en: 'Vegetables', de: 'das Gemüse', deBare: 'Gemüse' },
  { id: 'Buah', en: 'Fruit', de: 'das Obst', deBare: 'Obst' },
  { id: 'Kue', en: 'Cake', de: 'der Kuchen', deBare: 'Kuchen' },
  { id: 'Telur', en: 'Egg', de: 'das Ei', deBare: 'Ei' },
  { id: 'Nasi', en: 'Rice', de: 'der Reis', deBare: 'Reis' },
  { id: 'Ikan', en: 'Fish', de: 'der Fisch', deBare: 'Fisch' },
  { id: 'Daging', en: 'Meat', de: 'das Fleisch', deBare: 'Fleisch' },
  { id: 'Gula', en: 'Sugar', de: 'der Zucker', deBare: 'Zucker' },
  { id: 'Garam', en: 'Salt', de: 'das Salz', deBare: 'Salz' },
  { id: 'Sarapan', en: 'Breakfast', de: 'das Frühstück', deBare: 'Frühstück' },
  { id: 'Makan siang', en: 'Lunch', de: 'das Mittagessen', deBare: 'Mittagessen' },
  { id: 'Makan malam', en: 'Dinner', de: 'das Abendessen', deBare: 'Abendessen' },

  // School & Classroom (Sekolah & Kelas)
  { id: 'Papan tulis', en: 'Whiteboard', de: 'die Tafel', deBare: 'Tafel' },
  { id: 'Peta konsep', en: 'Concept map', de: 'die Konzeptkarte', deBare: 'Konzeptkarte' },
  { id: 'Buku catatan', en: 'Notebook', de: 'das Heft', deBare: 'Heft' },
  { id: 'Pekerjaan rumah', en: 'Homework', de: 'die Hausaufgabe', deBare: 'Hausaufgabe' },
  { id: 'Ruang kelas', en: 'Classroom', de: 'das Klassenzimmer', deBare: 'Klassenzimmer' },
  { id: 'Sekolah', en: 'School', de: 'die Schule', deBare: 'Schule' },
  { id: 'Kelas', en: 'Class', de: 'die Klasse', deBare: 'Klasse' },
  { id: 'Guru', en: 'Teacher', de: 'der Lehrer', deBare: 'Lehrer' },
  { id: 'Siswa', en: 'Student', de: 'der Schüler', deBare: 'Schüler' },
  { id: 'Buku', en: 'Book', de: 'das Buch', deBare: 'Buch' },
  { id: 'Kamus', en: 'Dictionary', de: 'das Wörterbuch', deBare: 'Wörterbuch' },
  { id: 'Pulpen', en: 'Pen', de: 'der Stift', deBare: 'Stift' },
  { id: 'Meja', en: 'Table', de: 'der Tisch', deBare: 'Tisch' },
  { id: 'Kursi', en: 'Chair', de: 'der Stuhl', deBare: 'Stuhl' },
  { id: 'Ujian', en: 'Exam', de: 'die Prüfung', deBare: 'Prüfung' },
  { id: 'Kuis', en: 'Quiz', de: 'das Quiz', deBare: 'Quiz' },
  { id: 'Pelajaran', en: 'Lesson', de: 'der Unterricht', deBare: 'Unterricht' },
  { id: 'Latihan', en: 'Practice', de: 'die Übung', deBare: 'Übung' },
  { id: 'Kosakata', en: 'Vocabulary', de: 'der Wortschatz', deBare: 'Wortschatz' },
  { id: 'Bahasa', en: 'Language', de: 'die Sprache', deBare: 'Sprache' },
  { id: 'Bahasa Indonesia', en: 'Indonesian', de: 'Indonesisch' },
  { id: 'Bahasa Inggris', en: 'English', de: 'Englisch' },
  { id: 'Bahasa Jerman', en: 'German', de: 'Deutsch' },

  // Grammar & Study Terms
  { id: 'Kata benda', en: 'Noun', de: 'das Substantiv', deBare: 'Substantiv' },
  { id: 'Kata kerja', en: 'Verb', de: 'das Verb', deBare: 'Verb' },
  { id: 'Kata sifat', en: 'Adjective', de: 'das Adjektiv', deBare: 'Adjektiv' },
  { id: 'Kalimat', en: 'Sentence', de: 'der Satz', deBare: 'Satz' },
  { id: 'Kata', en: 'Word', de: 'das Wort', deBare: 'Wort' },
  { id: 'Artikel Jerman', en: 'German Articles', de: 'Deutsche Artikel' },
  { id: 'Definisi', en: 'Definition', de: 'die Definition', deBare: 'Definition' },
  { id: 'Contoh', en: 'Example', de: 'das Beispiel', deBare: 'Beispiel' },
  { id: 'Penggunaan', en: 'Usage', de: 'die Anwendung', deBare: 'Anwendung' },
  { id: 'Terjemahan', en: 'Translation', de: 'die Übersetzung', deBare: 'Übersetzung' },

  // Family & People
  { id: 'Keluarga', en: 'Family', de: 'die Familie', deBare: 'Familie' },
  { id: 'Ibu', en: 'Mother', de: 'die Mutter', deBare: 'Mutter' },
  { id: 'Ayah', en: 'Father', de: 'der Vater', deBare: 'Vater' },
  { id: 'Orang tua', en: 'Parents', de: 'die Eltern', deBare: 'Eltern' },
  { id: 'Anak', en: 'Child', de: 'das Kind', deBare: 'Kind' },
  { id: 'Saudara laki-laki', en: 'Brother', de: 'der Bruder', deBare: 'Bruder' },
  { id: 'Saudara perempuan', en: 'Sister', de: 'die Schwester', deBare: 'Schwester' },
  { id: 'Nenek', en: 'Grandmother', de: 'die Großmutter', deBare: 'Großmutter' },
  { id: 'Kakek', en: 'Grandfather', de: 'der Großvater', deBare: 'Großvater' },
  { id: 'Teman', en: 'Friend', de: 'der Freund', deBare: 'Freund' },

  // Places & Everyday Nouns (including ß & umlauts)
  { id: 'Jalan', en: 'Street', de: 'die Straße', deBare: 'Straße' },
  { id: 'Rumah', en: 'House', de: 'das Haus', deBare: 'Haus' },
  { id: 'Kota', en: 'City', de: 'die Stadt', deBare: 'Stadt' },
  { id: 'Pintu', en: 'Door', de: 'die Tür', deBare: 'Tür' },
  { id: 'Kaki', en: 'Foot', de: 'der Fuß', deBare: 'Fuß' },
  { id: 'Sepak bola', en: 'Football', de: 'der Fußball', deBare: 'Fußball' },
  { id: 'Waktu', en: 'Time', de: 'die Zeit', deBare: 'Zeit' },
  { id: 'Hari', en: 'Day', de: 'der Tag', deBare: 'Tag' },
  { id: 'Hari ini', en: 'Today', de: 'heute' },
  { id: 'Besok', en: 'Tomorrow', de: 'morgen' },
  { id: 'Kemarin', en: 'Yesterday', de: 'gestern' },
  { id: 'Pagi', en: 'Morning', de: 'der Morgen', deBare: 'Morgen' },
  { id: 'Malam', en: 'Night', de: 'die Nacht', deBare: 'Nacht' },

  // Common Verbs
  { id: 'belajar', en: 'learn', de: 'lernen' },
  { id: 'berbicara', en: 'speak', de: 'sprechen' },
  { id: 'mendengar', en: 'listen', de: 'hören' },
  { id: 'membaca', en: 'read', de: 'lesen' },
  { id: 'menulis', en: 'write', de: 'schreiben' },
  { id: 'berlatih', en: 'practice', de: 'üben' },
  { id: 'membuka', en: 'open', de: 'öffnen' },
  { id: 'memahami', en: 'understand', de: 'verstehen' },
  { id: 'makan', en: 'eat', de: 'essen' },
  { id: 'minum', en: 'drink', de: 'trinken' },
  { id: 'pergi', en: 'go', de: 'gehen' },
  { id: 'datang', en: 'come', de: 'kommen' },
  { id: 'melihat', en: 'see', de: 'sehen' },
  { id: 'ingin', en: 'want', de: 'möchte' },
  { id: 'suka', en: 'like', de: 'mögen' },

  // Common Adjectives & Function Words
  { id: 'besar', en: 'big', de: 'groß' },
  { id: 'kecil', en: 'small', de: 'klein' },
  { id: 'indah', en: 'beautiful', de: 'schön' },
  { id: 'bagus', en: 'good', de: 'gut' },
  { id: 'baik', en: 'good', de: 'gut' },
  { id: 'baru', en: 'new', de: 'neu' },
  { id: 'lama', en: 'old', de: 'alt' },
  { id: 'panas', en: 'hot', de: 'heiß' },
  { id: 'dingin', en: 'cold', de: 'kalt' },
  { id: 'hangat', en: 'warm', de: 'warm' },
  { id: 'manis', en: 'sweet', de: 'süß' },
  { id: 'enak', en: 'delicious', de: 'lecker' },
  { id: 'mudah', en: 'easy', de: 'einfach' },
  { id: 'sulit', en: 'difficult', de: 'schwierig' },
  { id: 'cepat', en: 'fast', de: 'schnell' },
  { id: 'sangat', en: 'very', de: 'sehr' },
  { id: 'dan', en: 'and', de: 'und' },
  { id: 'atau', en: 'or', de: 'oder' },
  { id: 'di', en: 'in', de: 'in' },
  { id: 'dari', en: 'from', de: 'von' },
  { id: 'dengan', en: 'with', de: 'mit' },
  { id: 'untuk', en: 'for', de: 'für' },
  { id: 'adalah', en: 'is', de: 'ist' },
  { id: 'saya', en: 'I', de: 'ich' },
  { id: 'kita', en: 'we', de: 'wir' },
  { id: 'kamu', en: 'you', de: 'du' },
  { id: 'tidak', en: 'not', de: 'nicht' },
  { id: 'ya', en: 'yes', de: 'ja' },
];

const GERMAN_INDICATORS = new Set([
  'der', 'die', 'das', 'ein', 'eine', 'einen', 'ist', 'sind', 'und', 'ich',
  'wir', 'nicht', 'mit', 'für', 'von', 'heute', 'sehr', 'guten', 'morgen',
  'danke', 'bitte', 'schule', 'wasser', 'sonne', 'regen', 'wolke', 'apfel',
  'brot', 'käse', 'milch', 'straße', 'groß', 'schön', 'schüler', 'lehrer',
  'wörterbuch', 'lernen', 'üben', 'öffnen', 'hören', 'möchte', 'wasserkreislauf',
  'verdunstung', 'niederschlag', 'kondensation', 'versickerung', 'tschüss',
  'grüße', 'prüfung', 'gemüse', 'obst', 'essen', 'trinken', 'buch', 'tafel',
]);

const INDONESIAN_INDICATORS = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'adalah', 'untuk', 'dengan', 'tidak',
  'saya', 'kita', 'kamu', 'ini', 'itu', 'siklus', 'air', 'penguapan',
  'evaporasi', 'kondensasi', 'presipitasi', 'infiltrasi', 'hujan', 'awan',
  'matahari', 'makanan', 'minuman', 'sekolah', 'belajar', 'guru', 'siswa',
  'selamat', 'pagi', 'siang', 'malam', 'terima', 'kasih', 'buku', 'papan',
  'tulis', 'kosakata', 'peta', 'konsep', 'hari', 'sangat', 'besar', 'indah',
  'jalan', 'apel', 'roti', 'keju', 'susu', 'kamus', 'berlatih', 'membuka',
  'bahasa', 'jerman', 'inggris', 'indonesia',
]);

const ENGLISH_INDICATORS = new Set([
  'the', 'is', 'are', 'was', 'were', 'and', 'of', 'to', 'in', 'for', 'with',
  'this', 'that', 'from', 'very', 'today', 'water', 'cycle', 'evaporation',
  'condensation', 'precipitation', 'infiltration', 'food', 'drink', 'school',
  'teacher', 'student', 'hello', 'good', 'morning', 'thank', 'you', 'please',
  'apple', 'bread', 'cheese', 'milk', 'street', 'big', 'beautiful', 'learn',
  'practice', 'open', 'book', 'dictionary', 'whiteboard', 'vocabulary', 'sun',
  'cloud', 'rain', 'river', 'sea', 'language', 'german', 'english', 'indonesian',
]);

/**
 * Heuristically detects whether a piece of text is Indonesian ('id'), English ('en'), or German ('de').
 */
export function detectLanguage(text: string): LanguageCode {
  const clean = text.normalize('NFC').toLowerCase();
  const scores: Record<LanguageCode, number> = { id: 0, en: 0, de: 0 };

  // Strong German orthographic signal: ä, ö, ü, ß
  const germanSpecialChars = clean.match(/[äöüß]/g);
  if (germanSpecialChars) {
    scores.de += germanSpecialChars.length * 3;
  }

  const words = clean.split(/[^\p{L}]+/u).filter(Boolean);
  for (const word of words) {
    if (GERMAN_INDICATORS.has(word)) scores.de += 2;
    if (INDONESIAN_INDICATORS.has(word)) scores.id += 2;
    if (ENGLISH_INDICATORS.has(word)) scores.en += 2;
  }

  if (scores.de >= scores.en && scores.de >= scores.id && scores.de > 0) {
    return 'de';
  }
  if (scores.en >= scores.id && scores.en > scores.de && scores.en > 0) {
    return 'en';
  }
  return 'id';
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeLookupKey(s: string): string {
  return s
    .normalize('NFC')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

function stripTrailingPunct(s: string): { core: string; trailing: string } {
  const match = s.match(/^([\s\S]*?)([.,!?;:]+)?$/);
  return {
    core: (match?.[1] ?? s).trim(),
    trailing: match?.[2] ?? '',
  };
}

function buildLookupEntries(
  extraGlossary?: TranslateOptions['extraGlossary']
): GlossaryItem[] {
  if (!extraGlossary || extraGlossary.length === 0) {
    return BUILTIN_GLOSSARY;
  }

  const extras: GlossaryItem[] = extraGlossary.map((entry) => {
    const rawDe = entry.translations.de.normalize('NFC').trim();
    const hasArticle = /^(der|die|das)\s+/i.test(rawDe);
    const deWithArticle =
      entry.article && !hasArticle ? `${entry.article} ${rawDe}` : rawDe;
    return {
      id: entry.translations.id.normalize('NFC').trim(),
      en: entry.translations.en.normalize('NFC').trim(),
      de: deWithArticle,
      deBare: hasArticle ? rawDe.replace(/^(der|die|das)\s+/i, '') : rawDe,
    };
  });

  return [...extras, ...BUILTIN_GLOSSARY];
}

function translateLineWithGlossary(
  line: string,
  sourceLang: LanguageCode,
  targetLang: LanguageCode,
  entries: GlossaryItem[]
): string {
  // Preserve leading list bullets or numbering (e.g. "- ", "• ", "1. ")
  const prefixMatch = line.match(/^(\s*(?:[•\-*]|\d+[.)])\s+)?([\s\S]*)$/);
  const leadingPrefix = prefixMatch?.[1] ?? '';
  const body = (prefixMatch?.[2] ?? line).normalize('NFC').trim();

  if (!body) return line;

  const { core, trailing } = stripTrailingPunct(body);
  const coreNorm = normalizeLookupKey(core);

  // Build exact lookup map from source language (and fallback from any non-target language)
  const exactMap = new Map<string, string>();
  const phrasePairs: Array<{ from: string; to: string }> = [];

  const addPair = (fromRaw: string, toRaw: string) => {
    const fromKey = normalizeLookupKey(fromRaw);
    const toVal = toRaw.normalize('NFC').trim();
    if (!fromKey || !toVal) return;
    if (!exactMap.has(fromKey)) {
      exactMap.set(fromKey, toVal);
      phrasePairs.push({ from: fromKey, to: toVal });
    }
  };

  // Prioritize detected source language first
  for (const item of entries) {
    const targetVal = item[targetLang];
    if (!targetVal) continue;

    const srcVal = item[sourceLang];
    if (srcVal) {
      addPair(srcVal, targetVal);
      const { core: srcCore } = stripTrailingPunct(srcVal);
      if (srcCore !== srcVal) {
        addPair(srcCore, stripTrailingPunct(targetVal).core);
      }
    }
    if (sourceLang === 'de' && item.deBare) {
      addPair(item.deBare, targetVal);
    }
  }

  // Also index the remaining non-target language in case of mixed-language classroom notes
  const otherLangs: LanguageCode[] = (['id', 'en', 'de'] as LanguageCode[]).filter(
    (l) => l !== sourceLang && l !== targetLang
  );
  for (const other of otherLangs) {
    for (const item of entries) {
      const targetVal = item[targetLang];
      const otherVal = item[other];
      if (!targetVal || !otherVal) continue;
      addPair(otherVal, targetVal);
      if (other === 'de' && item.deBare) {
        addPair(item.deBare, targetVal);
      }
    }
  }

  // 1. Exact full-line match (with or without trailing punctuation)
  const exactFull = exactMap.get(normalizeLookupKey(body));
  if (exactFull) {
    return `${leadingPrefix}${exactFull}`;
  }

  const exactCore = exactMap.get(coreNorm);
  if (exactCore) {
    const cleanTarget = stripTrailingPunct(exactCore).core;
    return `${leadingPrefix}${cleanTarget}${trailing}`;
  }

  // 2. Longest-phrase-first greedy replacement using placeholder tokens so replaced
  //    output words are never re-translated by subsequent shorter rules.
  phrasePairs.sort((a, b) => b.from.length - a.from.length);

  let working = core;
  const placeholders: string[] = [];

  for (const { from, to } of phrasePairs) {
    if (from.length < 2) continue;
    const regex = new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(from)}(?![\\p{L}\\p{N}])`,
      'giu'
    );
    working = working.replace(regex, (matched) => {
      const idx = placeholders.length;
      const cleanTo = stripTrailingPunct(to).core;
      // Preserve sentence/word capitalization when original started with uppercase
      // (while respecting German lowercase articles like "der Apfel" inside sentences)
      const startsUpper =
        matched.length > 0 &&
        matched[0] === matched[0].toUpperCase() &&
        matched[0] !== matched[0].toLowerCase();
      let formatted = cleanTo;
      if (
        startsUpper &&
        targetLang !== 'de' &&
        formatted.length > 0
      ) {
        formatted = formatted[0].toUpperCase() + formatted.slice(1);
      }
      placeholders.push(formatted);
      return `\uE000${idx}\uE001`;
    });
  }

  let restored = working.replace(/\uE000(\d+)\uE001/g, (_, idxStr: string) => {
    const idx = Number(idxStr);
    return placeholders[idx] ?? '';
  });

  // Ensure sentence-initial capitalization if the original line started with an uppercase letter
  const bodyStartsUpper =
    core.length > 0 &&
    core[0] === core[0].toUpperCase() &&
    core[0] !== core[0].toLowerCase();
  if (bodyStartsUpper && restored.length > 0) {
    restored = restored[0].toUpperCase() + restored.slice(1);
  }

  return `${leadingPrefix}${restored.normalize('NFC')}${trailing}`;
}

/**
 * Local synchronous glossary translator with zero external dependencies or API keys.
 */
export function translateWithGlossary(
  text: string,
  targetLang: LanguageCode,
  options?: TranslateOptions
): TranslationResult {
  if (options?.simulateFailure) {
    return {
      ok: false,
      error:
        'Translation failed (simulated service outage). Original content preserved.',
    };
  }

  if (!text || !text.trim()) {
    return {
      ok: false,
      error: 'Text to translate cannot be empty.',
    };
  }

  const normalizedInput = text.normalize('NFC');
  const detectedSourceLang =
    options?.sourceLang && options.sourceLang !== 'auto'
      ? options.sourceLang
      : detectLanguage(normalizedInput);

  if (detectedSourceLang === targetLang) {
    return {
      ok: true,
      translatedText: normalizedInput,
      detectedSourceLang,
      source: 'glossary',
    };
  }

  const entries = buildLookupEntries(options?.extraGlossary);
  const translatedLines = normalizedInput
    .split('\n')
    .map((line) =>
      translateLineWithGlossary(line, detectedSourceLang, targetLang, entries)
    );

  return {
    ok: true,
    translatedText: translatedLines.join('\n').normalize('NFC'),
    detectedSourceLang,
    source: 'glossary',
  };
}

const LANG_NAMES: Record<LanguageCode, string> = {
  id: 'Indonesian',
  en: 'English',
  de: 'German (with accurate UTF-8 umlauts ä, ö, ü and ß, and der/die/das articles for standalone nouns)',
};

async function tryLlmTranslation(
  text: string,
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): Promise<string | null> {
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  if (!openaiKey && !geminiKey) return null;

  const systemPrompt = `Translate the user's classroom text from ${LANG_NAMES[sourceLang]} into ${LANG_NAMES[targetLang]}. Return ONLY the translated text without quotes, notes, or markdown fences. Preserve line breaks and UTF-8 characters (ä, ö, ü, ß).`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4000);

  try {
    if (openaiKey) {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
          temperature: 0.1,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: text },
          ],
        }),
        signal: controller.signal,
      });

      if (!response.ok) return null;
      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const out = data.choices?.[0]?.message?.content?.trim();
      return out ? out.normalize('NFC') : null;
    }

    if (geminiKey) {
      const model =
        process.env.GEMINI_MODEL?.trim() ||
        process.env.NOLA_AI_MODEL?.trim() ||
        'gemini-3.5-flash-lite';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: `${systemPrompt}\n\nText:\n${text}` }],
            },
          ],
          generationConfig: { temperature: 0.1 },
        }),
        signal: controller.signal,
      });

      if (!response.ok) return null;
      const data = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const out = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      return out ? out.normalize('NFC') : null;
    }

    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Translates classroom text into Indonesian ('id'), English ('en'), or German ('de').
 * - Strictly preserves UTF-8 German umlauts (ä, ö, ü, Ä, Ö, Ü) and ß.
 * - Uses optional server-side LLM when OPENAI_API_KEY or GEMINI_API_KEY is configured (4s timeout),
 *   with automatic fallback to the rich built-in trilingual classroom glossary.
 * - On empty input or `simulateFailure: true`, returns `{ ok: false, error }` so callers
 *   keep original board elements completely intact.
 */
export async function translateText(
  text: string,
  targetLang: LanguageCode,
  options?: TranslateOptions
): Promise<TranslationResult> {
  if (options?.simulateFailure) {
    return {
      ok: false,
      error:
        'Translation service temporarily unavailable. Original board content has not been modified.',
    };
  }

  if (!text || !text.trim()) {
    return {
      ok: false,
      error: 'Cannot translate empty text.',
    };
  }

  const normalizedInput = text.normalize('NFC');
  const detectedSourceLang =
    options?.sourceLang && options.sourceLang !== 'auto'
      ? options.sourceLang
      : detectLanguage(normalizedInput);

  if (detectedSourceLang === targetLang) {
    return {
      ok: true,
      translatedText: normalizedInput,
      detectedSourceLang,
      source: 'glossary',
    };
  }

  // Optional server-side LLM translation with 4-second timeout & automatic glossary fallback
  const llmOutput = await tryLlmTranslation(
    normalizedInput,
    detectedSourceLang,
    targetLang
  );
  if (llmOutput) {
    return {
      ok: true,
      translatedText: llmOutput,
      detectedSourceLang,
      source: 'llm',
    };
  }

  return translateWithGlossary(normalizedInput, targetLang, {
    ...options,
    sourceLang: detectedSourceLang,
  });
}
