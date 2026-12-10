import type { LanguageCode } from '@/types';
import { de } from './de';
import { en } from './en';
import { id } from './id';
import type {
  LocaleCode,
  MessageKey,
  Messages,
  SupportedLanguage,
  TranslationParams,
} from './types';

export type {
  LocaleCode,
  MessageKey,
  Messages,
  SupportedLanguage,
  TranslationParams,
} from './types';
export { id, en, de };

export const DEFAULT_LANGUAGE: LanguageCode = 'id';

interface LanguageRegistryEntry extends SupportedLanguage {
  messages: Messages;
}

/**
 * Single extensibility registry for NoLa UI & speech locales.
 *
 * To add a new language later (e.g. Japanese / 'ja'):
 *   1. Create `src/lib/i18n/ja.ts` exporting `ja: Messages`.
 *   2. Import `ja` here and append one entry to `LANGUAGE_REGISTRY`
 *      (`{ code: 'ja', label: 'Japanese', nativeLabel: '日本語', speechLocale: 'ja-JP', messages: ja }`).
 * No core lookup, interpolation, or UI switching logic needs to change.
 */
const LANGUAGE_REGISTRY: readonly LanguageRegistryEntry[] = [
  {
    code: 'id',
    label: 'Indonesian',
    nativeLabel: 'Bahasa Indonesia',
    speechLocale: 'id-ID',
    flagCode: 'ID',
    messages: id,
  },
  {
    code: 'en',
    label: 'English',
    nativeLabel: 'English',
    speechLocale: 'en-US',
    flagCode: 'EN',
    messages: en,
  },
  {
    code: 'de',
    label: 'German',
    nativeLabel: 'Deutsch',
    speechLocale: 'de-DE',
    flagCode: 'DE',
    messages: de,
  },
];

export const SUPPORTED_LANGUAGES: readonly SupportedLanguage[] = LANGUAGE_REGISTRY.map(
  ({ code, label, nativeLabel, speechLocale, flagCode }) => ({
    code,
    label,
    nativeLabel,
    speechLocale,
    flagCode,
  })
);

const REGISTRY_MAP: ReadonlyMap<string, LanguageRegistryEntry> = new Map(
  LANGUAGE_REGISTRY.map((entry) => [entry.code.toLowerCase(), entry])
);

const DEFAULT_ENTRY: LanguageRegistryEntry = LANGUAGE_REGISTRY[0];

function normalizeLocale(lang?: LocaleCode | null): string {
  if (!lang || typeof lang !== 'string') return DEFAULT_LANGUAGE;
  return lang.trim().toLowerCase().split(/[-_]/)[0] || DEFAULT_LANGUAGE;
}

export function isSupportedLanguage(code: string | null | undefined): code is LanguageCode {
  if (!code) return false;
  return REGISTRY_MAP.has(normalizeLocale(code));
}

export function normalizeLanguageCode(lang?: LocaleCode | null): LanguageCode {
  const normalized = normalizeLocale(lang);
  if (REGISTRY_MAP.has(normalized)) {
    return normalized as LanguageCode;
  }
  return DEFAULT_LANGUAGE;
}

export function getLanguageMeta(lang?: LocaleCode | null): SupportedLanguage {
  const entry = REGISTRY_MAP.get(normalizeLocale(lang)) ?? DEFAULT_ENTRY;
  return {
    code: entry.code,
    label: entry.label,
    nativeLabel: entry.nativeLabel,
    speechLocale: entry.speechLocale,
    flagCode: entry.flagCode,
  };
}

export function getSpeechLocale(lang?: LocaleCode | null): string {
  return getLanguageMeta(lang).speechLocale;
}

export function getMessages(lang?: LocaleCode | null): Messages {
  const entry = REGISTRY_MAP.get(normalizeLocale(lang));
  return entry ? entry.messages : DEFAULT_ENTRY.messages;
}

function lookupMessage(messages: Messages, key: string): string | undefined {
  const dotIndex = key.indexOf('.');
  if (dotIndex === -1) return undefined;
  const section = key.slice(0, dotIndex) as keyof Messages;
  const field = key.slice(dotIndex + 1);
  const group = messages[section] as Record<string, string> | undefined;
  return group ? group[field] : undefined;
}

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{\{?\s*([a-zA-Z0-9_]+)\s*\}?\}/g, (match, token: string) => {
    if (Object.prototype.hasOwnProperty.call(params, token)) {
      return String(params[token]);
    }
    return match;
  });
}

/**
 * Translate a dot-separated key (e.g. `'speaking.feedbackWrongWord'`) for the given locale,
 * with fallback to Indonesian (`id`) and optional `{param}` interpolation.
 */
export function t(
  lang: LocaleCode | null | undefined,
  key: MessageKey | (string & {}),
  params?: TranslationParams
): string {
  const localized = lookupMessage(getMessages(lang), key);
  const fallback = localized ?? lookupMessage(DEFAULT_ENTRY.messages, key);
  if (fallback === undefined) {
    return key;
  }
  return interpolate(fallback, params);
}
