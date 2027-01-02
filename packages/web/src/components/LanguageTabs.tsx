import { useCallback, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useTabKeys } from '../hooks/useTabKeys.js';
import { PAGE_LANGUAGES, pageLanguageFor, type PageLanguage } from '../lib/page-language.js';

const LABELS: Record<PageLanguage, string> = { en: 'English', de: 'Deutsch' };

/**
 * A page written in English and German, one language at a time behind tabs.
 * It opens in the interface's language (English for the others) and follows
 * a switch of it; a tab changes this page alone and stores nothing. The text
 * runs left to right in an Arabic interface too.
 */
export function LanguageTabs({ children }: { children: (language: PageLanguage) => ReactNode }) {
  const { i18n } = useTranslation();
  const ui = i18n.language;
  const [picked, setPicked] = useState<{ ui: string; language: PageLanguage } | null>(null);
  const language = picked?.ui === ui ? picked.language : pageLanguageFor(ui);
  const select = useCallback((i: number) => setPicked({ ui, language: PAGE_LANGUAGES[i]! }), [ui]);
  const { setTabRef, onKeyDown } = useTabKeys(PAGE_LANGUAGES.length, PAGE_LANGUAGES.indexOf(language), select);
  const id = useId();

  return (
    <>
      <div role="tablist" aria-label="Language / Sprache" className="inline-flex gap-0.5 mb-6 bg-gray-100 dark:bg-gray-800 rounded-lg p-0.5">
        {PAGE_LANGUAGES.map((l, i) => (
          <button
            key={l}
            ref={setTabRef(i)}
            id={`${id}-${l}`}
            type="button"
            role="tab"
            lang={l}
            aria-selected={l === language}
            aria-controls={`${id}-panel`}
            tabIndex={l === language ? 0 : -1}
            onClick={() => select(i)}
            onKeyDown={onKeyDown}
            className={`px-3 py-1 rounded-md text-sm font-medium transition-colors cursor-pointer ${
              l === language
                ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-gray-100 shadow-sm'
                : 'text-gray-600 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
            }`}
          >
            {LABELS[l]}
          </button>
        ))}
      </div>
      <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${language}`} lang={language} dir="ltr">
        {children(language)}
      </div>
    </>
  );
}
