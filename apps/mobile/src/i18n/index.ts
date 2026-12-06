import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import pl from './pl.json';

export const SUPPORTED_LANGUAGES = ['pl'] as const;

function detectLanguage(): string {
  try {
    // Lazy: keeps the native module out of pure-logic (Node) tests.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getLocales } = require('expo-localization') as typeof import('expo-localization');
    return getLocales()[0]?.languageCode ?? 'pl';
  } catch {
    return 'pl';
  }
}

export async function initI18n(lng?: string): Promise<void> {
  const language = lng ?? detectLanguage();
  if (i18n.isInitialized) {
    await i18n.changeLanguage(language);
    return;
  }
  await i18n.use(initReactI18next).init({
    resources: { pl: { translation: pl } },
    lng: language,
    fallbackLng: 'pl',
    supportedLngs: [...SUPPORTED_LANGUAGES],
    interpolation: { escapeValue: false },
    returnNull: false,
  });
}

export async function setLanguage(lng: string): Promise<void> {
  await i18n.changeLanguage(lng);
}

export default i18n;
