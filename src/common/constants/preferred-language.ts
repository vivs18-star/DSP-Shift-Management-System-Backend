export const PREFERRED_LANGUAGES = ['en', 'es', 'ru'] as const;

export type PreferredLanguage = (typeof PREFERRED_LANGUAGES)[number];

export const DEFAULT_PREFERRED_LANGUAGE: PreferredLanguage = 'en';

export const normalizePreferredLanguage = (
  value?: string | null,
): PreferredLanguage =>
  PREFERRED_LANGUAGES.includes(value as PreferredLanguage)
    ? (value as PreferredLanguage)
    : DEFAULT_PREFERRED_LANGUAGE;
