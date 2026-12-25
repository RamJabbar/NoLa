/**
 * Reference articulatory configurations grounded in IPA phonetics (sagittal plane).
 * Strictly represents TARGET reference positions — NEVER claimed as live camera tongue tracking.
 */

export interface ArticulationTarget {
  ipa: string;
  label: string;
  category: 'vowel' | 'consonant';
  /** Tongue tip horizontal position [0=front/teeth .. 1=back/pharynx] */
  tongueTipX: number;
  /** Tongue tip height [0=low .. 1=high/palate] */
  tongueTipY: number;
  /** Tongue body/dorsum horizontal position [0=front .. 1=back] */
  tongueBodyX: number;
  /** Tongue body height [0=low .. 1=high] */
  tongueBodyY: number;
  /** Jaw openness [0=closed .. 1=wide open] */
  jawOpen: number;
  /** Lip rounding / protrusion [0=spread .. 1=tightly rounded] */
  lipRounding: number;
  /** Lip vertical opening [0=closed .. 1=open] */
  lipOpen: number;
  /** Velum lowered for nasal airflow? */
  nasal: boolean;
  /** Vocal folds vibrating? */
  voiced: boolean;
  instructionId: string;
}

export const ARTICULATION_TARGETS: ArticulationTarget[] = [
  {
    ipa: 'iː',
    label: 'iː (sheep / Tier)',
    category: 'vowel',
    tongueTipX: 0.22,
    tongueTipY: 0.56,
    tongueBodyX: 0.28,
    tongueBodyY: 0.88,
    jawOpen: 0.16,
    lipRounding: 0.08,
    lipOpen: 0.28,
    nasal: false,
    voiced: true,
    instructionId: 'Angkat bagian depan lidah mendekati langit-langit keras, tarik sudut bibir melebar seperti tersenyum.',
  },
  {
    ipa: 'ɪ',
    label: 'ɪ (ship / Mitte)',
    category: 'vowel',
    tongueTipX: 0.28,
    tongueTipY: 0.48,
    tongueBodyX: 0.36,
    tongueBodyY: 0.72,
    jawOpen: 0.28,
    lipRounding: 0.16,
    lipOpen: 0.34,
    nasal: false,
    voiced: true,
    instructionId: 'Rilekskan lidah sedikit lebih rendah & ke tengah daripada /iː/.',
  },
  {
    ipa: 'yː',
    label: 'yː (Tür / ü)',
    category: 'vowel',
    tongueTipX: 0.22,
    tongueTipY: 0.55,
    tongueBodyX: 0.3,
    tongueBodyY: 0.86,
    jawOpen: 0.18,
    lipRounding: 0.92,
    lipOpen: 0.22,
    nasal: false,
    voiced: true,
    instructionId: 'Posisi lidah PERSIS seperti /iː/ di depan, tapi majukan dan bulatkan bibir rapat seperti /uː/.',
  },
  {
    ipa: 'øː',
    label: 'øː (schön / ö)',
    category: 'vowel',
    tongueTipX: 0.28,
    tongueTipY: 0.42,
    tongueBodyX: 0.36,
    tongueBodyY: 0.62,
    jawOpen: 0.38,
    lipRounding: 0.82,
    lipOpen: 0.34,
    nasal: false,
    voiced: true,
    instructionId: 'Lidah di posisi tengah-depan seperti "e", bibir bulat maju seperti "o".',
  },
  {
    ipa: 'uː',
    label: 'uː (fool / gut)',
    category: 'vowel',
    tongueTipX: 0.46,
    tongueTipY: 0.35,
    tongueBodyX: 0.78,
    tongueBodyY: 0.86,
    jawOpen: 0.18,
    lipRounding: 0.96,
    lipOpen: 0.18,
    nasal: false,
    voiced: true,
    instructionId: 'Tarik pangkal lidah tinggi ke belakang dan bulatkan bibir rapat maju.',
  },
  {
    ipa: 'ʊ',
    label: 'ʊ (full)',
    category: 'vowel',
    tongueTipX: 0.44,
    tongueTipY: 0.36,
    tongueBodyX: 0.68,
    tongueBodyY: 0.68,
    jawOpen: 0.3,
    lipRounding: 0.68,
    lipOpen: 0.3,
    nasal: false,
    voiced: true,
    instructionId: 'Bibir sedikit bulat tapi lebih rileks dan pendek daripada /uː/.',
  },
  {
    ipa: 'æ',
    label: 'æ (bat)',
    category: 'vowel',
    tongueTipX: 0.26,
    tongueTipY: 0.24,
    tongueBodyX: 0.36,
    tongueBodyY: 0.26,
    jawOpen: 0.76,
    lipRounding: 0.12,
    lipOpen: 0.72,
    nasal: false,
    voiced: true,
    instructionId: 'Turunkan rahang cukup lebar sambil mempertahankan badan lidah agak ke depan.',
  },
  {
    ipa: 'a',
    label: 'a (tapi / pagi)',
    category: 'vowel',
    tongueTipX: 0.36,
    tongueTipY: 0.18,
    tongueBodyX: 0.6,
    tongueBodyY: 0.2,
    jawOpen: 0.88,
    lipRounding: 0.18,
    lipOpen: 0.8,
    nasal: false,
    voiced: true,
    instructionId: 'Buka rahang lebar, letakkan lidah rendah dan rileks di dasar mulut.',
  },
  {
    ipa: 'ə',
    label: 'ə (tepi / pepet)',
    category: 'vowel',
    tongueTipX: 0.34,
    tongueTipY: 0.38,
    tongueBodyX: 0.52,
    tongueBodyY: 0.5,
    jawOpen: 0.4,
    lipRounding: 0.35,
    lipOpen: 0.38,
    nasal: false,
    voiced: true,
    instructionId: 'Seluruh otot lidah dan bibir rileks di posisi netral tengah.',
  },
  {
    ipa: 'ʃ',
    label: 'ʃ (ship / schön)',
    category: 'consonant',
    tongueTipX: 0.24,
    tongueTipY: 0.82,
    tongueBodyX: 0.4,
    tongueBodyY: 0.68,
    jawOpen: 0.2,
    lipRounding: 0.65,
    lipOpen: 0.25,
    nasal: false,
    voiced: false,
    instructionId: 'Angkat daun lidah ke belakang gusi atas, bulatkan bibir sedikit, hembuskan angin tanpa getaran suara.',
  },
  {
    ipa: 'θ',
    label: 'θ (think)',
    category: 'consonant',
    tongueTipX: 0.06,
    tongueTipY: 0.54,
    tongueBodyX: 0.36,
    tongueBodyY: 0.48,
    jawOpen: 0.24,
    lipRounding: 0.2,
    lipOpen: 0.34,
    nasal: false,
    voiced: false,
    instructionId: 'Selipkan ujung lidah lembut di antara gigi atas dan bawah, lalu hembuskan angin tanpa suara.',
  },
  {
    ipa: 'ç',
    label: 'ç (ich-Laut)',
    category: 'consonant',
    tongueTipX: 0.28,
    tongueTipY: 0.46,
    tongueBodyX: 0.38,
    tongueBodyY: 0.9,
    jawOpen: 0.2,
    lipRounding: 0.14,
    lipOpen: 0.26,
    nasal: false,
    voiced: false,
    instructionId: 'Posisikan lidah seperti "i", lalu sempitkan celah di langit-langit keras sambil menghembus udara lembut.',
  },
  {
    ipa: 'x',
    label: 'x (ach-Laut / kh)',
    category: 'consonant',
    tongueTipX: 0.42,
    tongueTipY: 0.32,
    tongueBodyX: 0.82,
    tongueBodyY: 0.88,
    jawOpen: 0.32,
    lipRounding: 0.32,
    lipOpen: 0.32,
    nasal: false,
    voiced: false,
    instructionId: 'Angkat pangkal lidah belakang mendekati langit-langit lunak lalu gesekkan aliran udara.',
  },
  {
    ipa: 'ŋ',
    label: 'ŋ (ng)',
    category: 'consonant',
    tongueTipX: 0.42,
    tongueTipY: 0.32,
    tongueBodyX: 0.78,
    tongueBodyY: 0.94,
    jawOpen: 0.28,
    lipRounding: 0.22,
    lipOpen: 0.32,
    nasal: true,
    voiced: true,
    instructionId: 'Tempelkan pangkal lidah ke langit-langit belakang, turunkan velum agar suara mengalir lewat hidung.',
  },
];

export function getArticulationTarget(ipa: string): ArticulationTarget {
  const exact = ARTICULATION_TARGETS.find((t) => t.ipa === ipa);
  if (exact) return exact;
  return ARTICULATION_TARGETS[0];
}
