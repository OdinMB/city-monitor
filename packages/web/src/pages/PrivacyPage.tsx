import { Fragment } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { getAllCities } from '../config/index.js';
import { LanguageTabs } from '../components/LanguageTabs.js';
import { PageShell } from '../components/layout/PageShell.js';
import { siteIdentity } from '../site-identity.js';
import type { Localized, PageLanguage } from '../lib/page-language.js';
import { PIRSCH } from '../lib/pirsch.js';
import { PRIVACY_TEXT } from './privacy-text.js';

interface Service {
  name: Localized;
  url?: string;
  /** Third-party hosts the visitor's browser contacts for this service. */
  hosts: string[];
  purpose: Localized;
  data: Localized;
}

/** A name that is the same in every language. */
const named = (name: string): Localized => ({ en: name, de: name });

// Every third-party host the browser contacts must be named here. The deployed
// Content-Security-Policy (render.yaml) and index.html are checked against
// this list in PrivacyPage.test.tsx. Pirsch is listed only while the site
// counts visits with it (`siteIdentity.analytics`).
const ANALYTICS_SERVICES: Service[] = siteIdentity.analytics ? [
  {
    name: named(PIRSCH.name),
    url: PIRSCH.url,
    hosts: [PIRSCH.host],
    purpose: { en: 'Counting visits', de: 'Zählen von Besuchen' },
    data: {
      en: "Pirsch belongs to Emvi Software GmbH, Germany. Your browser sends it the address of the page you open, the website you came from and the actions named under Visitor Statistics. It also receives your IP address and your browser's details, as with any web request. No script is loaded from it.",
      de: 'Pirsch gehört zur Emvi Software GmbH, Deutschland. Ihr Browser sendet die Adresse der Seite, die Sie öffnen, die Website, von der Sie kommen, und die unter „Besucherstatistik“ genannten Aktionen. Wie bei jeder Anfrage im Internet erhält Pirsch auch Ihre IP-Adresse und die Kennung Ihres Browsers. Von Pirsch wird kein Skript geladen.',
    },
  },
] : [];

const SERVICES: Service[] = [
  ...ANALYTICS_SERVICES,
  {
    name: named('Render'),
    url: 'https://render.com/',
    hosts: [],
    purpose: { en: 'Website hosting', de: 'Hosting der Website' },
    data: {
      en: 'Standard HTTP data (IP address, user agent) as part of hosting infrastructure.',
      de: 'Übliche HTTP-Daten (IP-Adresse, Kennung des Browsers), wie sie beim Hosting anfallen.',
    },
  },
  {
    name: named('CARTO'),
    url: 'https://carto.com/',
    hosts: ['basemaps.cartocdn.com', '*.basemaps.cartocdn.com'],
    purpose: { en: 'Base map', de: 'Grundkarte' },
    data: {
      en: 'Your browser loads the map style, map tiles, and the fonts for map labels directly from CARTO servers, exposing your IP address to them.',
      de: 'Ihr Browser lädt den Kartenstil, die Kartenkacheln und die Schriften der Kartenbeschriftung direkt von den Servern von CARTO. Diese erhalten dadurch Ihre IP-Adresse.',
    },
  },
  {
    name: { en: 'City geodata services', de: 'Geodatendienste der Städte' },
    hosts: ['gdi.berlin.de', 'geodienste.hamburg.de', 'www.wms.nrw.de', 'geoportal.stadt-koeln.de'],
    purpose: {
      en: 'Noise, rent, traffic-flow map and street tree layers',
      de: 'Karten zu Lärm, Mieten, Verkehrslage und Straßenbäumen',
    },
    data: {
      en: "Only while the noise map, the rent map, the live traffic-flow map or the street tree layer is switched on, your browser loads those map images directly from the official geodata service of the city or its state, exposing your IP address to it. When you click a tree, your browser asks the city's service for that tree's details, which tells it the map position you clicked.",
      de: 'Nur solange die Lärmkarte, die Mietkarte, die Karte der aktuellen Verkehrslage oder die Straßenbäume eingeschaltet sind, lädt Ihr Browser diese Kartenbilder direkt vom amtlichen Geodatendienst der Stadt oder ihres Landes. Dieser erhält dadurch Ihre IP-Adresse. Klicken Sie auf einen Baum, fragt Ihr Browser die Angaben zu diesem Baum beim Dienst der Stadt ab, der dabei die angeklickte Stelle auf der Karte erfährt.',
    },
  },
];

interface StoredValue {
  key: string;
  title: Localized;
  description: Localized;
}

// Exactly the localStorage keys the app reads or writes; PrivacyPage.test.tsx
// scans the web source for keys and fails when the two lists differ.
const STORED_VALUES: StoredValue[] = [
  {
    key: 'theme',
    title: { en: 'Theme preference', de: 'Farbschema' },
    description: {
      en: '"light" or "dark" — persists your color scheme.',
      de: '„light“ oder „dark“: behält Ihr helles oder dunkles Farbschema bei.',
    },
  },
  {
    key: 'language',
    title: { en: 'Language preference', de: 'Sprache' },
    description: {
      en: 'e.g. "en", "de" — keeps the interface in your language.',
      de: 'Zum Beispiel „de“ oder „en“: zeigt die Oberfläche weiter in Ihrer Sprache.',
    },
  },
  {
    key: 'nina-dismissed',
    title: { en: 'Dismissed warnings', de: 'Geschlossene Warnungen' },
    description: {
      en: 'The IDs and versions of official warnings you closed, so they stay hidden until they are updated. Each is removed the next time the page loads the warnings after its warning has ended or been updated.',
      de: 'Die Kennungen und Versionen amtlicher Warnungen, die Sie geschlossen haben, damit sie bis zu einer Aktualisierung ausgeblendet bleiben. Ist eine Warnung beendet oder aktualisiert, wird ihr Eintrag entfernt, sobald die Seite die Warnungen das nächste Mal lädt.',
    },
  },
  {
    key: 'cm-drawer-seen',
    title: { en: 'Map layer tip', de: 'Hinweis auf die Kartenebenen' },
    description: {
      en: 'Set once you open the map layer panel on a small screen, so its button stops pulsing.',
      de: 'Wird gesetzt, sobald Sie auf einem kleinen Bildschirm die Kartenebenen öffnen, damit der Knopf dafür nicht mehr pulsiert.',
    },
  },
  {
    key: 'hasSeenKeyboardHints',
    title: { en: 'Keyboard shortcuts tip', de: 'Hinweis auf die Tastenkürzel' },
    description: {
      en: 'Set once the keyboard shortcuts tip has been shown, so it appears only once.',
      de: 'Wird gesetzt, sobald der Hinweis auf die Tastenkürzel gezeigt wurde, damit er nur einmal erscheint.',
    },
  },
  {
    key: 'keyboard-shortcuts',
    title: { en: 'Single-key shortcuts setting', de: 'Einstellung für Tastenkürzel' },
    description: {
      en: '"off" or "on" — set only when you switch the single-key shortcuts off (or back on), so the choice stays.',
      de: '„off“ oder „on“: wird nur gesetzt, wenn Sie die Kürzel mit einer einzelnen Taste aus- oder wieder einschalten, damit Ihre Wahl bestehen bleibt.',
    },
  },
  {
    key: 'hht-preview',
    title: { en: 'Preview token', de: 'Vorschau-Schlüssel' },
    description: {
      en: 'Set only when you open a review link we gave a partner (with "?preview=" in it): the token that shows events not yet public. Kept in sessionStorage, so it is gone when you close the tab.',
      de: 'Wird nur gesetzt, wenn Sie einen Vorschau-Link öffnen, den wir einem Partner gegeben haben (mit „?preview=“ darin): der Schlüssel, der noch nicht öffentliche Veranstaltungen zeigt. Er liegt im sessionStorage und ist weg, sobald Sie den Tab schließen.',
    },
  },
  {
    key: 'cm_admin_key',
    title: { en: 'Admin key', de: 'Admin-Schlüssel' },
    description: {
      en: "Set only on the site operator's own devices, by signing in to the admin page. Visitors never have it.",
      de: 'Wird nur auf den Geräten des Betreibers gesetzt, bei der Anmeldung auf der Admin-Seite. Besucherinnen und Besucher haben ihn nie.',
    },
  },
];

// The one cookie the app sets (lib/setup-cookie.ts); the same scan finds its name.
const STORED_COOKIES: StoredValue[] = [
  {
    key: 'cm_setup',
    title: { en: 'Dashboard layout and map settings (cookie)', de: 'Anordnung des Dashboards und Karteneinstellungen (Cookie)' },
    description: {
      en: 'Set only once you change something: per city, the setup you chose (one of the ready-made setups such as Everyday or Commute, or one of up to three of your own, with the names you gave them and their sections), the sections you collapsed, and the map layers and options of each setup: for each of your own setups the map you gave it, and for a ready-made setup only what you changed in its map, with when you changed it, so that the oldest such changes can be dropped first when the cookie runs out of room. A first-party cookie, kept for one year. Your browser sends it along when it loads this site’s pages, as with any cookie, but nothing on our side reads it: the dashboard reads it in your browser. It never goes to our data API or to any third party.',
      de: 'Wird erst gesetzt, wenn Sie etwas ändern. Er enthält je Stadt die gewählte Ansicht (eine der fertigen wie „Alltag“ oder „Pendeln“ oder eine von bis zu drei eigenen, mit den Namen, die Sie ihnen und ihren Abschnitten gegeben haben), die eingeklappten Abschnitte und die Kartenebenen und -optionen jeder Ansicht: bei eigenen Ansichten deren Karte, bei fertigen nur, was Sie an der Karte geändert haben und wann, damit die ältesten Änderungen zuerst entfallen können, wenn der Platz im Cookie nicht reicht. Ein Cookie dieser Website, ein Jahr lang gespeichert. Ihr Browser schickt ihn wie jeden Cookie mit, wenn er Seiten dieser Website lädt, aber auf unserer Seite liest ihn nichts aus: Das Dashboard liest ihn in Ihrem Browser. Er geht nie an unsere Datenschnittstelle oder an Dritte.',
    },
  },
];

const CARD = 'p-5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm';
const BODY = 'text-sm text-gray-600 dark:text-gray-400';

function PrivacyArticle({ language }: { language: PageLanguage }) {
  const text = PRIVACY_TEXT[language];
  const statistics = siteIdentity.analytics !== null;
  const title = `${text.title} — ${siteIdentity.name}`;
  return (
    <article className="space-y-10">
      <Helmet>
        <title>{title}</title>
        <meta name="description" content={text.description} />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={text.description} />
      </Helmet>

      <header className="text-gray-600 dark:text-gray-400 text-base">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-gray-900 dark:text-gray-100">{text.title}</h1>
        <p className="mt-2">{text.intro}</p>
        {statistics && <p className="mt-2">{text.introStatistics}</p>}
      </header>

      {/* What We Collect */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold">{text.collect}</h2>
        {statistics && (
          <div className={CARD}>
            <h3 className="font-semibold mb-1">{text.statistics.title}</h3>
            <div className={`space-y-3 leading-relaxed ${BODY}`}>
              {text.statistics.body.map((paragraph, i) => <p key={i}>{paragraph}</p>)}
            </div>
          </div>
        )}
        <div className={CARD}>
          <h3 className="font-semibold mb-1">{text.logs.title}</h3>
          <p className={`leading-relaxed ${BODY}`}>{text.logs.body}</p>
        </div>
      </section>

      {/* Local Storage */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold">{text.stored.title}</h2>
        <p className={BODY}>{text.stored.intro}</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {[...STORED_VALUES, ...STORED_COOKIES].map((v) => (
            <div key={v.key} className="p-4 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-sm">
              <p className="text-xs font-mono text-muted mb-1">{v.key}</p>
              <p className="text-sm font-medium">{v.title[language]}</p>
              <p className="text-xs text-muted mt-0.5">{v.description[language]}</p>
            </div>
          ))}
        </div>
        <p className={BODY}>{text.storedRecipients(statistics)}</p>
        <p className={BODY}>{text.stored.sharing}</p>
      </section>

      {/* Third-Party Services */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold">{text.services.title}</h2>
        <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-800">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-100 dark:bg-gray-800/60 text-start">
                <th className="px-4 py-3 font-semibold">{text.services.service}</th>
                <th className="px-4 py-3 font-semibold">{text.services.purpose}</th>
                <th className="px-4 py-3 font-semibold">{text.services.data}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {SERVICES.map((s) => (
                <tr key={s.name.en} className="hover:bg-gray-50 dark:hover:bg-gray-800/30 transition-colors align-top">
                  <td className="px-4 py-3 font-medium whitespace-nowrap">
                    {s.url ? (
                      <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-link hover:underline">
                        {s.name[language]}
                      </a>
                    ) : s.name[language]}
                    {s.hosts.map((host) => (
                      <span key={host} className="block mt-1 text-xs font-mono font-normal text-muted">
                        {host}
                      </span>
                    ))}
                  </td>
                  <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{s.purpose[language]}</td>
                  <td className="px-4 py-3 text-gray-600 dark:text-gray-400 min-w-64">{s.data[language]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={BODY}>
          {text.services.sourcesIntro}{' '}
          {getAllCities().map((city, i) => (
            <Fragment key={city.id}>
              {i > 0 && ', '}
              <Link to={`/${city.id}/sources`} className="text-link hover:underline">{city.name}</Link>
            </Fragment>
          ))}. {text.services.rest}
        </p>
      </section>

      {/* GDPR Rights */}
      <section className="space-y-4">
        <h2 className="text-xl font-bold">{text.rights.title}</h2>
        <div className={`space-y-4 ${CARD}`}>
          <p className={BODY}>{text.rights.intro}</p>
          <ul className="grid gap-2 sm:grid-cols-2 text-sm">
            {text.rights.list.map((right) => (
              <li key={right} className="flex items-start gap-2">
                <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-emerald-500 shrink-0 mt-0.5" aria-hidden="true">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                <span className="text-gray-700 dark:text-gray-300">{right}</span>
              </li>
            ))}
          </ul>
          <p className={BODY}>{text.rights.unknown}{statistics && ` ${text.rights.optOut}`}</p>
          <p className={BODY}>{text.rights.contact}</p>
        </div>
      </section>

      <p className="text-xs text-muted">{text.changed}</p>
    </article>
  );
}

export function PrivacyPage() {
  return (
    <PageShell>
      <LanguageTabs>{(language) => <PrivacyArticle language={language} />}</LanguageTabs>
    </PageShell>
  );
}
