import en from './en.json';
import hi from './hi.json';
import { DEFAULT_LOCALE, SupportedLocale } from '../constants/locales';

export type TranslationDictionary = typeof en;

const DICTIONARIES: Record<SupportedLocale, TranslationDictionary> = {
  en,
  hi,
};

export function getDictionary(locale: SupportedLocale = DEFAULT_LOCALE): TranslationDictionary {
  return DICTIONARIES[locale] ?? DICTIONARIES[DEFAULT_LOCALE];
}
