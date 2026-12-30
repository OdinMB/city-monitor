import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getCityConfig } from '../../config/index.js';
import { siteIdentity } from '../../site-identity.js';
import { simpleAnalyticsBadgeUrl } from '../../lib/simple-analytics.js';
import wordmarkSvg from '../../assets/simple-analytics-wordmark.svg?raw';

// Simple Analytics' badge (lib/simple-analytics.ts says why it must be there).
// This is their self-hosted text link (https://www.simpleanalytics.com/badges),
// styled like the other footer links: no third-party request, no CSP change,
// and the footer's font, size, line height and colour, so it follows dark mode.
// Keep the wordmark unedited; its sizing is `.sa-wordmark` in globals.css.
// English and untranslated, so lang="en". The inner span is isolated as LTR:
// otherwise an Arabic page moves the "by" and the wordmark to the far side.
function SimpleAnalyticsCredit() {
  return (
    <a href={simpleAnalyticsBadgeUrl(siteIdentity.url)} referrerPolicy="origin" target="_blank" lang="en" className="hover:underline">
      <span dir="ltr">
        Privacy-first analytics by{' '}
        <span className="sa-wordmark" dangerouslySetInnerHTML={{ __html: wordmarkSvg }} />
      </span>
    </a>
  );
}

export function Footer() {
  const { t } = useTranslation();
  const { cityId } = useParams<{ cityId: string }>();
  const city = cityId ? getCityConfig(cityId) : null;

  // Sits on bg-surface-0. gray-500 is the lightest gray with 4.5:1 there in
  // light mode (gray-400 is about 2.5:1); dark mode keeps gray-400 (about 7:1).
  return (
    <footer className="px-4 py-3 text-xs text-muted border-t border-border flex justify-between gap-4">
      <nav aria-label={t('footer.navLabel')} className="flex flex-col sm:flex-row gap-1 sm:gap-4">
        <a href={siteIdentity.sourceUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
          {t('footer.sourceCode')}
        </a>
        <a href="https://worldmonitor.io" target="_blank" rel="noopener noreferrer" className="hover:underline">
          {t('footer.inspiredBy')}
        </a>
        <span>{t('footer.license')}</span>
        {siteIdentity.supportUrl && (
          <a href={siteIdentity.supportUrl} target="_blank" rel="noopener noreferrer" className="hover:underline">
            {t('support.title')}
          </a>
        )}
      </nav>
      <nav aria-label={t('footer.legalLabel')} className="flex flex-col sm:flex-row gap-1 sm:gap-4 text-end sm:text-start">
        {city && (
          <Link to={`/${city.id}/sources`} className="hover:underline">
            {t('footer.sources')}
          </Link>
        )}
        <Link to="/imprint" className="hover:underline">
          {t('footer.imprint')}
        </Link>
        <Link to="/privacy" className="hover:underline">
          {t('footer.privacy')}
        </Link>
        <Link to="/no-ads-no-tracking" className="hover:underline">
          {t('footer.noTracking')}
        </Link>
        {siteIdentity.analytics === 'simple-analytics' && <SimpleAnalyticsCredit />}
      </nav>
    </footer>
  );
}
