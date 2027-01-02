import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { LanguageTabs } from '../components/LanguageTabs.js';
import { PageShell } from '../components/layout/PageShell.js';
import type { Localized, PageLanguage } from '../lib/page-language.js';
import { PIRSCH } from '../lib/pirsch.js';
import { countAction } from '../lib/visitor-stats.js';
import { siteIdentity } from '../site-identity.js';

const CHECK = (
  <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-emerald-500 inline-block shrink-0" aria-hidden="true">
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

const CROSS = (
  <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-red-400 inline-block shrink-0" aria-hidden="true">
    <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

interface NoTrackingText {
  title: string;
  description: string;
  heading: string;
  intro: string;
  typical: string;
  rows: readonly { label: string; ours: string; theirs: string }[];
  cardsTitle: string;
  /** Shown in pairs on wide screens, so cards of similar length go next to each other. */
  cards: readonly { title: string; icon: string; body: string }[];
  /** The pointer to the privacy page: the text before the link, the link, the text after it. */
  details: readonly [string, string, string];
  support: { title: string; body: string; button: string };
}

const { name, supportUrl, analytics } = siteIdentity;

/** Change both languages together. */
const TEXT: Localized<NoTrackingText> = {
  en: {
    title: 'No Ads, No Ad Tracking',
    description: `${name} is free, open source, and respects your privacy. No ads, no ad tracking, no tracking cookies.`,
    heading: 'No Ads. No Ad Tracking. No Tracking Cookies.',
    intro: `Most free web services make money from your data. ${name} is different.`,
    typical: 'Typical dashboard',
    rows: [
      { label: 'Ads', ours: 'None', theirs: 'Display, native, and sponsored' },
      { label: 'Tracking', ours: analytics ? 'None for ads; visits are counted without cookies' : 'None', theirs: 'Analytics, cookies, third-party trackers' },
      { label: 'Cookies', ours: 'One, for your display settings only', theirs: 'Session, analytics, and ad cookies' },
      { label: 'Funding', ours: 'Donations', theirs: 'Advertising / government budgets' },
      { label: 'Source code', ours: 'Open (AGPL-3.0)', theirs: 'Proprietary' },
    ],
    cardsTitle: "What We Don't Do",
    cards: [
      { title: 'No Ads', icon: '🚫', body: 'Not now, not ever. No display ads, sponsored content, or "recommended" links.' },
      { title: 'No Paywalls', icon: '🔓', body: 'Everything is free. The dashboard, the API, the source code. No premium tiers.' },
      {
        title: 'No Ad Tracking',
        icon: '👤',
        body: analytics
          ? `No ad trackers and no pixels. We do count visits, with ${PIRSCH.name}, a German service: from your IP address and your browser's details it calculates a visitor number, so that several pages opened on one day count as one visitor. That is a form of fingerprinting, and we use it only for counting. ${PIRSCH.name} states that the number changes every day and cannot recognize you on other websites. If your browser sends "Do Not Track", you are not counted.`
          : 'No ad trackers, no pixels, no fingerprinting.',
      },
      { title: 'No Tracking Cookies', icon: '🍪', body: "No tracking or advertising cookies. Your theme and language, plus three flags for warnings you dismissed and tips you've seen, live in localStorage. Once you rearrange the tiles or change the map, one first-party cookie remembers that layout for you, and nothing else." },
    ],
    details: ['For details on what is counted and what your browser stores, see our ', 'privacy policy', '.'],
    support: { title: 'How We Stay Free', body: 'Free. Open source. Without ads. Help us keep it that way.', button: 'Support Us' },
  },
  de: {
    title: 'Keine Werbung, kein Werbetracking',
    description: `${name} ist kostenlos, quelloffen und achtet Ihre Privatsphäre. Keine Werbung, kein Werbetracking, keine Tracking-Cookies.`,
    heading: 'Keine Werbung. Kein Werbetracking. Keine Tracking-Cookies.',
    intro: `Die meisten kostenlosen Webdienste verdienen Geld mit Ihren Daten. ${name} nicht.`,
    typical: 'Übliches Dashboard',
    rows: [
      { label: 'Werbung', ours: 'Keine', theirs: 'Banner, als Inhalt getarnte und gesponserte Werbung' },
      { label: 'Tracking', ours: analytics ? 'Keines für Werbung; Besuche werden ohne Cookies gezählt' : 'Keines', theirs: 'Analysedienste, Cookies, Tracker von Dritten' },
      { label: 'Cookies', ours: 'Einer, nur für Ihre Anzeigeeinstellungen', theirs: 'Sitzungs-, Analyse- und Werbe-Cookies' },
      { label: 'Finanzierung', ours: 'Spenden', theirs: 'Werbung / öffentliche Mittel' },
      { label: 'Quellcode', ours: 'Offen (AGPL-3.0)', theirs: 'Proprietär' },
    ],
    cardsTitle: 'Was wir nicht tun',
    cards: [
      { title: 'Keine Werbung', icon: '🚫', body: 'Nicht jetzt und auch nicht später. Keine Banner, keine gesponserten Inhalte, keine „empfohlenen“ Links.' },
      { title: 'Keine Bezahlschranken', icon: '🔓', body: 'Alles ist kostenlos: das Dashboard, die API, der Quellcode. Keine Premium-Stufen.' },
      {
        title: 'Kein Werbetracking',
        icon: '👤',
        body: analytics
          ? `Keine Werbetracker und keine Zählpixel. Besuche zählen wir, und zwar mit ${PIRSCH.name}, einem deutschen Dienst: Aus Ihrer IP-Adresse und der Kennung Ihres Browsers berechnet er eine Besuchernummer, damit mehrere Seitenaufrufe an einem Tag als ein Besuch zählen. Das ist eine Form von Fingerprinting, die wir nur zum Zählen nutzen. Nach Angaben von ${PIRSCH.name} ändert sich die Nummer täglich und erkennt Sie auf anderen Websites nicht wieder. Sendet Ihr Browser „Do Not Track“, werden Sie nicht gezählt.`
          : 'Keine Werbetracker, keine Zählpixel, kein Fingerprinting.',
      },
      { title: 'Keine Tracking-Cookies', icon: '🍪', body: 'Keine Tracking- oder Werbe-Cookies. Farbschema und Sprache sowie drei Merker für geschlossene Warnungen und gesehene Tipps liegen im localStorage Ihres Browsers. Sobald Sie die Kacheln umordnen oder die Karte ändern, merkt sich ein Cookie dieser Website diese Anordnung für Sie, und sonst nichts.' },
    ],
    details: ['Was gezählt wird und was Ihr Browser speichert, steht in unserer ', 'Datenschutzerklärung', '.'],
    support: { title: 'Wie das kostenlos bleibt', body: 'Kostenlos. Quelloffen. Ohne Werbung. Helfen Sie mit, dass es so bleibt.', button: 'Unterstützen Sie uns' },
  },
};

function NoTrackingArticle({ language }: { language: PageLanguage }) {
  const text = TEXT[language];
  const title = `${text.title} — ${name}`;
  const [beforeLink, link, afterLink] = text.details;
  return (
    <article className="space-y-10">
      <Helmet>
        <title>{title}</title>
        <meta name="description" content={text.description} />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={text.description} />
      </Helmet>

      <header>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{text.heading}</h1>
        <p className="mt-2 text-gray-600 dark:text-gray-400 text-base">{text.intro}</p>
      </header>

      {/* Comparison table */}
      <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-gray-100 dark:bg-gray-800/60 text-start">
              <th className="px-4 py-3 font-semibold" />
              <th className="px-4 py-3 font-semibold text-emerald-600 dark:text-emerald-400">{name}</th>
              <th className="px-4 py-3 font-semibold text-muted">{text.typical}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
            {text.rows.map((r) => (
              <tr key={r.label} className="hover:bg-gray-50 dark:hover:bg-gray-800/30 transition-colors">
                <td className="px-4 py-3 font-medium">{r.label}</td>
                <td className="px-4 py-3">
                  <span className="inline-flex items-center gap-1.5">
                    {CHECK} {r.ours}
                  </span>
                </td>
                <td className="px-4 py-3 text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    {CROSS} {r.theirs}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Feature cards */}
      <section>
        <h2 className="text-xl font-bold mb-4">{text.cardsTitle}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {text.cards.map((c) => (
            <div
              key={c.title}
              className="p-5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-sm hover:shadow-md transition-shadow"
            >
              <div className="text-2xl mb-2" aria-hidden="true">{c.icon}</div>
              <p className="font-semibold mb-1">{c.title}</p>
              <p className="text-sm text-gray-600 dark:text-gray-400 leading-relaxed">{c.body}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="p-5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm">
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {beforeLink}
          <Link to="/privacy" className="text-link hover:underline">{link}</Link>
          {afterLink}
        </p>
      </div>

      {/* CTA, when the site has a donation page */}
      {supportUrl && (
        <div className="rounded-xl bg-gradient-to-br from-gray-100 to-gray-50 dark:from-gray-800/50 dark:to-gray-900 border border-gray-200 dark:border-gray-800 text-center px-6 py-10">
          <h2 className="text-xl font-bold mb-2">{text.support.title}</h2>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-5 max-w-sm mx-auto">{text.support.body}</p>
          <a
            href={supportUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block px-6 py-2.5 text-sm font-semibold rounded-lg bg-gray-900 dark:bg-white text-white dark:text-gray-900 hover:opacity-90 transition-opacity shadow-sm"
            onClick={() => countAction('Donate click', { place: 'no-tracking page' })}
          >
            {text.support.button}
          </a>
        </div>
      )}
    </article>
  );
}

export function NoTrackingPage() {
  return (
    <PageShell>
      <LanguageTabs>{(language) => <NoTrackingArticle language={language} />}</LanguageTabs>
    </PageShell>
  );
}
