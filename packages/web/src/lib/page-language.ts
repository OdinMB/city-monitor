/** The languages the privacy and no-tracking pages are written in (components/LanguageTabs.tsx). */
export const PAGE_LANGUAGES = ['en', 'de'] as const;

export type PageLanguage = (typeof PAGE_LANGUAGES)[number];

/** A text in every page language: one left out does not compile. */
export type Localized<T = string> = Record<PageLanguage, T>;

/** The page language for an interface language: its own, else English. */
export function pageLanguageFor(uiLanguage: string): PageLanguage {
  return PAGE_LANGUAGES.find((language) => language === uiLanguage) ?? 'en';
}
