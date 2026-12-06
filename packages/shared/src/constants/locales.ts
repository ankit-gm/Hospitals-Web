import { z } from 'zod';

/**
 * Supported website locales.
 * To add Marathi ('mr') or another language in a future release:
 * 1. Add its translation JSON under src/i18n/<locale>.json
 * 2. Register the locale code in SUPPORTED_LOCALES and LOCALE_METADATA
 */
export const SUPPORTED_LOCALES = ['en', 'hi'] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: SupportedLocale = 'en';

export const LocaleSchema = z.enum(SUPPORTED_LOCALES);

export interface LocaleMeta {
  code: SupportedLocale;
  label: string;
  nativeLabel: string;
  dir: 'ltr' | 'rtl';
}

export const LOCALE_METADATA: Record<SupportedLocale, LocaleMeta> = {
  en: {
    code: 'en',
    label: 'English',
    nativeLabel: 'English',
    dir: 'ltr',
  },
  hi: {
    code: 'hi',
    label: 'Hindi',
    nativeLabel: 'हिन्दी',
    dir: 'ltr',
  },
};

export function isSupportedLocale(value: string): value is SupportedLocale {
  return (SUPPORTED_LOCALES as readonly string[]).includes(value);
}
