'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_LANGUAGE,
  getMessages,
  normalizeLanguageCode,
  t as translate,
  type MessageKey,
  type Messages,
  type TranslationParams,
} from '@/lib/i18n';
import type { LanguageCode } from '@/types';

export type FontScale = 'normal' | 'large' | 'xlarge';

const LANG_STORAGE_KEY = 'nola_lang';
const FONT_SCALE_STORAGE_KEY = 'nola_font_scale';

const FONT_SCALE_PERCENT: Record<FontScale, string> = {
  normal: '100%',
  large: '112.5%',
  xlarge: '125%',
};

export interface I18nContextValue {
  lang: LanguageCode;
  setLang: (nextLang: LanguageCode) => void;
  t: (key: MessageKey | (string & {}), params?: TranslationParams) => string;
  messages: Messages;
  fontScale: FontScale;
  setFontScale: (scale: FontScale) => void;
  isOnline: boolean;
}

const defaultMessages = getMessages(DEFAULT_LANGUAGE);

const I18nContext = createContext<I18nContextValue>({
  lang: DEFAULT_LANGUAGE,
  setLang: () => {},
  t: (key, params) => translate(DEFAULT_LANGUAGE, key, params),
  messages: defaultMessages,
  fontScale: 'normal',
  setFontScale: () => {},
  isOnline: true,
});

function isValidFontScale(value: string | null): value is FontScale {
  return value === 'normal' || value === 'large' || value === 'xlarge';
}

export function notifyAuthChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('nola-auth-changed'));
  }
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<LanguageCode>(DEFAULT_LANGUAGE);
  const [fontScale, setFontScaleState] = useState<FontScale>('normal');
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [hydrated, setHydrated] = useState<boolean>(false);

  // Restore saved preferences and initialize online status + Service Worker
  useEffect(() => {
    try {
      const savedLang = window.localStorage.getItem(LANG_STORAGE_KEY);
      if (savedLang) {
        setLangState(normalizeLanguageCode(savedLang));
      }
      const savedScale = window.localStorage.getItem(FONT_SCALE_STORAGE_KEY);
      if (isValidFontScale(savedScale)) {
        setFontScaleState(savedScale);
      }
    } catch {
      // Ignore storage access errors in restricted/private browser contexts
    }

    setHydrated(true);

    if (typeof navigator !== 'undefined') {
      setIsOnline(navigator.onLine);
    }

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    if (
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      window.location.protocol !== 'file:'
    ) {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .catch(() => {
          // Service worker registration is best-effort for PWA offline support
        });
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Apply root <html lang="..."> and persist language preference
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
    if (hydrated) {
      try {
        window.localStorage.setItem(LANG_STORAGE_KEY, lang);
      } catch {
        // Ignore storage write errors
      }
    }
  }, [lang, hydrated]);

  // Apply root font size scaling for PRD 8 accessibility ("ukuran huruf bisa diperbesar")
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.style.fontSize = FONT_SCALE_PERCENT[fontScale];
      document.documentElement.dataset.fontScale = fontScale;
    }
    if (hydrated) {
      try {
        window.localStorage.setItem(FONT_SCALE_STORAGE_KEY, fontScale);
      } catch {
        // Ignore storage write errors
      }
    }
  }, [fontScale, hydrated]);

  const setLang = useCallback((nextLang: LanguageCode) => {
    setLangState(normalizeLanguageCode(nextLang));
  }, []);

  const setFontScale = useCallback((scale: FontScale) => {
    setFontScaleState(scale);
  }, []);

  const messages = useMemo(() => getMessages(lang), [lang]);

  const t = useCallback(
    (key: MessageKey | (string & {}), params?: TranslationParams) =>
      translate(lang, key, params),
    [lang]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      setLang,
      t,
      messages,
      fontScale,
      setFontScale,
      isOnline,
    }),
    [lang, setLang, t, messages, fontScale, setFontScale, isOnline]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
