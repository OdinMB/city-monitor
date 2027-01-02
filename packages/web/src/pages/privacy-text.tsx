import type { ReactNode } from 'react';
import { ObfuscatedEmail } from '../components/ObfuscatedContact.js';
import { PIRSCH } from '../lib/pirsch.js';
import type { Localized } from '../lib/page-language.js';
import { siteIdentity } from '../site-identity.js';

/**
 * The privacy page's running text. Change both languages together, and the
 * date. The services and stored values are in PrivacyPage.tsx, beside the
 * hosts and keys its test checks.
 */
interface PrivacyText {
  title: string;
  description: string;
  intro: string;
  /** In the intro, while visits are counted. */
  introStatistics: string;
  collect: string;
  statistics: { title: string; body: readonly ReactNode[] };
  logs: { title: string; body: string };
  stored: { title: string; intro: ReactNode; sharing: string };
  /** Who else sees the stored values: with and without visitor statistics. */
  storedRecipients: (statistics: boolean) => string;
  services: { title: string; service: string; purpose: string; data: string; sourcesIntro: string; rest: string };
  rights: { title: string; intro: ReactNode; list: readonly string[]; unknown: string; optOut: string; contact: ReactNode };
  changed: string;
}

const LINK = 'text-link hover:underline';
const pirschLink = (
  <a href={PIRSCH.url} target="_blank" rel="noopener noreferrer" className={LINK}>
    {PIRSCH.name}
  </a>
);
const localStorageCode = <code className="px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-800 text-xs font-mono">localStorage</code>;

export const PRIVACY_TEXT: Localized<PrivacyText> = {
  en: {
    title: 'Privacy Policy',
    description: `Privacy policy for ${siteIdentity.name}: what is counted, what your browser stores and which services receive data.`,
    intro:
      "We do not use tracking or advertising cookies, tracking pixels or advertising scripts. When you visit this site, nothing is stored on your device except your theme, language and keyboard shortcut settings, three small flags that remember which warnings you dismissed and which tips you have already seen, once you change the dashboard's tile layout or map, one first-party cookie that remembers those display preferences, and, only if you open a partner's review link, a preview token for that tab.",
    introStatistics:
      'We do count visits and a few actions, with a service that can tell for one day that several page views came from the same browser.',
    collect: 'What We Collect',
    statistics: {
      title: 'Visitor Statistics',
      body: [
        <>
          We use {pirschLink}, a German service, to count visits. Pirsch processes this data on our behalf under a data
          processing agreement. When you open a page, your browser tells Pirsch the page&apos;s address and the website you
          came from. As with any web request, Pirsch also receives your IP address and your browser&apos;s details. From
          these it calculates a visitor number, so that several pages opened on the same day count as one visitor. This is
          a form of fingerprinting. Pirsch states that the calculation changes every day, so that it cannot recognize you
          after 24 hours or on another website, that it does not store your IP address, and that its servers are in
          Germany. It keeps your browser&apos;s full identification for up to 30 days, apart from the visits, to tell bots
          from people.
        </>,
        'We see totals: pages, referring websites, countries, regions and cities (worked out from the IP address), languages, browsers, operating systems and device types. We also count five actions: clicking a donate link, choosing a setup, creating your own setup, sharing a view, and opening a view someone shared. For a ready-made setup we count which one it was, except Health, which is counted without its name. The statistics never contain what you type, the names you give your setups, or the layout and map settings in a shared link.',
        'We keep these statistics for as long as we use Pirsch. They set no cookie and store nothing on your device. If your browser sends “Do Not Track”, you are not counted. The legal basis is our legitimate interest in knowing whether and how the site is used (Art. 6(1)(f) GDPR).',
      ],
    },
    logs: {
      title: 'Server Logs',
      body: 'Our server records basic request metadata (URL path, HTTP status, response time) for operational monitoring. Retained for 14 days, then deleted. IP addresses are not logged.',
    },
    stored: {
      title: 'What We Store on Your Device',
      intro: <>We store these values in {localStorageCode}, and the last one in a cookie, all under your control:</>,
      sharing:
        "The dashboard's “Share this view” puts the tile layout on screen and your map settings, the layout's name and section names included, into the address of the link it copies, so whoever opens that link sees them. Opening a shared link changes nothing stored on your device unless you choose to keep its layout.",
    },
    storedRecipients: (statistics) =>
      `None of these values identifies you, and none is sent to any third party${statistics ? ', except that choosing a setup is counted (see Visitor Statistics)' : ''}. Our server sees only two: your language, which the dashboard includes when it asks for the daily briefing, so the briefing comes back in your language; and a preview token, if you have one, which the dashboard sends with its requests for events. (The admin key goes only to the admin page's own requests, on the operator's devices.) You can clear them at any time in your browser settings.`,
    services: {
      title: 'Third-Party Services',
      service: 'Service',
      purpose: 'Purpose',
      data: 'Data Shared',
      sourcesIntro: "Each city's data sources page lists the APIs we use for it:",
      rest: "Everything else on the dashboard, including the rain radar, comes through our own server, so those data providers never receive requests from your browser when the dashboard loads its data. The interface uses your device's built-in fonts. Apart from the services listed above, we do not load fonts, scripts, or other resources from external servers.",
    },
    rights: {
      title: 'Your Rights',
      intro: <>Under GDPR and similar regulations, you have the right to:</>,
      list: [
        'Request access to any personal data we hold',
        'Request correction or deletion of your data',
        'Object to data processing',
        'Lodge a complaint with a supervisory authority',
      ],
      unknown: 'We do not know who you are, and that is by design. So we usually cannot tell which data, if any, belongs to you.',
      optOut:
        'If you do not want to be counted in the visitor statistics, switch on “Do Not Track” if your browser offers it, or write to us.',
      contact: <>For any privacy-related questions, contact us at <ObfuscatedEmail className={LINK} />.</>,
    },
    changed: 'Last changed: January 2, 2027',
  },
  de: {
    title: 'Datenschutzerklärung',
    description: `Datenschutzerklärung von ${siteIdentity.name}: was gezählt wird, was Ihr Browser speichert und welche Dienste Daten erhalten.`,
    intro:
      'Wir verwenden keine Tracking- oder Werbe-Cookies, keine Zählpixel und keine Werbeskripte. Wenn Sie diese Website besuchen, wird auf Ihrem Gerät nichts gespeichert außer Ihren Einstellungen für Farbschema, Sprache und Tastenkürzel, drei kleinen Merkern dafür, welche Warnungen Sie geschlossen und welche Tipps Sie schon gesehen haben, einem eigenen Cookie für Ihre Anzeigeeinstellungen, sobald Sie die Anordnung der Kacheln oder die Karte ändern, und, nur wenn Sie den Vorschau-Link eines Partners öffnen, einem Vorschau-Schlüssel für diesen Tab.',
    introStatistics:
      'Wir zählen Besuche und einige Aktionen mit einem Dienst, der einen Tag lang erkennen kann, dass mehrere Seitenaufrufe vom selben Browser kamen.',
    collect: 'Was wir erfassen',
    statistics: {
      title: 'Besucherstatistik',
      body: [
        <>
          Wir zählen Besuche mit {pirschLink}, einem deutschen Dienst. Pirsch verarbeitet diese Daten in unserem Auftrag auf
          Grundlage eines Vertrags zur Auftragsverarbeitung. Wenn Sie eine Seite öffnen, teilt Ihr Browser Pirsch die
          Adresse der Seite mit und die Website, von der Sie kommen. Wie bei jeder Anfrage im Internet erhält Pirsch dabei
          auch Ihre IP-Adresse und die Kennung Ihres Browsers. Daraus berechnet Pirsch eine Besuchernummer, damit mehrere
          Seitenaufrufe am selben Tag als ein Besuch zählen. Das ist eine Form von Fingerprinting. Nach Angaben von Pirsch
          ändert sich die Berechnung täglich, sodass Sie nach 24 Stunden oder auf einer anderen Website nicht
          wiedererkannt werden; die IP-Adresse wird nicht gespeichert, und die Server stehen in Deutschland. Die
          vollständige Kennung Ihres Browsers speichert Pirsch getrennt von den Besuchen bis zu 30 Tage, um Bots von
          Menschen zu unterscheiden.
        </>,
        'Wir sehen Gesamtzahlen: Seiten, verweisende Websites, Länder, Regionen und Städte (aus der IP-Adresse ermittelt), Sprachen, Browser, Betriebssysteme und Gerätetypen. Außerdem zählen wir fünf Aktionen: den Klick auf einen Spendenlink, die Auswahl einer Ansicht, das Anlegen einer eigenen Ansicht, das Teilen einer Ansicht und das Öffnen einer geteilten Ansicht. Bei fertigen Ansichten zählen wir mit, welche es war; nur „Gesundheit“ zählen wir ohne den Namen. Die Statistik enthält nie, was Sie eingeben, wie Sie Ihre Ansichten nennen oder welche Anordnung und Karteneinstellungen in einem geteilten Link stecken.',
        'Wir behalten diese Statistik, solange wir Pirsch nutzen. Es wird kein Cookie gesetzt und nichts auf Ihrem Gerät gespeichert. Sendet Ihr Browser „Do Not Track“, werden Sie nicht gezählt. Rechtsgrundlage ist unser berechtigtes Interesse zu wissen, ob und wie die Website genutzt wird (Art. 6 Abs. 1 lit. f DSGVO).',
      ],
    },
    logs: {
      title: 'Server-Protokolle',
      body: 'Unser Server protokolliert zur Betriebsüberwachung einfache Angaben zu jeder Anfrage (Pfad der URL, HTTP-Status, Antwortzeit). Sie werden 14 Tage aufbewahrt und dann gelöscht. IP-Adressen werden nicht protokolliert.',
    },
    stored: {
      title: 'Was wir auf Ihrem Gerät speichern',
      intro: <>Diese Werte speichern wir im {localStorageCode} Ihres Browsers, den letzten in einem Cookie. Sie haben die Kontrolle über alle:</>,
      sharing:
        '„Diese Ansicht teilen“ im Dashboard schreibt die angezeigte Anordnung der Kacheln und Ihre Karteneinstellungen, samt dem Namen der Ansicht und ihrer Abschnitte, in die Adresse des kopierten Links. Wer den Link öffnet, sieht sie also. Einen geteilten Link zu öffnen ändert nichts an dem, was auf Ihrem Gerät gespeichert ist, es sei denn, Sie übernehmen die Ansicht.',
    },
    storedRecipients: (statistics) =>
      `Keiner dieser Werte identifiziert Sie, und keiner geht an Dritte${statistics ? ', außer dass die Auswahl einer Ansicht gezählt wird (siehe Besucherstatistik)' : ''}. Unser Server sieht nur zwei davon: Ihre Sprache, die das Dashboard beim Abruf des Tagesbriefings mitschickt, damit es in Ihrer Sprache kommt, und einen Vorschau-Schlüssel, falls Sie einen haben, den das Dashboard beim Abruf der Veranstaltungen mitschickt. (Der Admin-Schlüssel geht nur mit den Anfragen der Admin-Seite mit, auf den Geräten des Betreibers.) Sie können alle Werte jederzeit in den Einstellungen Ihres Browsers löschen.`,
    services: {
      title: 'Dienste von Dritten',
      service: 'Dienst',
      purpose: 'Zweck',
      data: 'Übermittelte Daten',
      sourcesIntro: 'Welche Schnittstellen wir für eine Stadt nutzen, steht auf ihrer Seite mit den Datenquellen:',
      rest: 'Alles andere im Dashboard, auch das Regenradar, kommt über unseren eigenen Server. Die Anbieter dieser Daten erhalten also keine Anfragen von Ihrem Browser, wenn das Dashboard seine Daten lädt. Die Oberfläche nutzt die Schriften Ihres Geräts. Außer von den oben genannten Diensten laden wir keine Schriften, Skripte oder anderen Inhalte von fremden Servern.',
    },
    rights: {
      title: 'Ihre Rechte',
      intro: 'Nach der DSGVO und ähnlichen Regelungen haben Sie das Recht,',
      list: [
        'Auskunft über Ihre bei uns gespeicherten personenbezogenen Daten zu verlangen',
        'die Berichtigung oder Löschung Ihrer Daten zu verlangen',
        'der Verarbeitung Ihrer Daten zu widersprechen',
        'sich bei einer Aufsichtsbehörde zu beschweren',
      ],
      unknown:
        'Wir wissen nicht, wer Sie sind, und das ist Absicht. Deshalb können wir meist nicht feststellen, welche Daten zu Ihnen gehören, falls es welche gibt.',
      optOut:
        'Wenn Sie in der Besucherstatistik nicht gezählt werden möchten, schalten Sie „Do Not Track“ ein, sofern Ihr Browser das anbietet, oder schreiben Sie uns.',
      contact: <>Bei Fragen zum Datenschutz erreichen Sie uns unter <ObfuscatedEmail className={LINK} />.</>,
    },
    changed: 'Letzte Änderung: 2. Januar 2027',
  },
};
