import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { PageShell } from '../components/layout/PageShell.js';
import { ObfuscatedEmail, ObfuscatedAddress } from '../components/ObfuscatedContact.js';
import { siteIdentity } from '../site-identity.js';

const LINK_CLASS = 'text-link hover:underline';

export function ImprintPage() {
  const { name, operator, sourceUrl, licenseUrl } = siteIdentity;
  const title = `Legal Notice / Impressum — ${name}`;
  const description = `Legal notice and contact information for ${name}.`;
  return (
    <PageShell>
      <Helmet>
        <title>{title}</title>
        <meta name="description" content={description} />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={description} />
      </Helmet>

      <article className="space-y-8">
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Legal Notice / Impressum</h1>

        {/* Profile card */}
        <aside className="flex items-center gap-5 p-5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm">
          {/* Served from public/ so the CSP's img-src 'self' covers it. */}
          {operator.photo && (
            <img
              src={operator.photo}
              alt={operator.name}
              width={72}
              height={72}
              className="rounded-full shrink-0 ring-2 ring-gray-200 dark:ring-gray-700"
            />
          )}
          <div>
            <p className="font-semibold text-base">{operator.name}</p>
            <p className="text-sm text-muted">{operator.role}</p>
            <div className="flex gap-3 mt-1.5">
              {operator.links.map((link) => (
                <a
                  key={link.url}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={`text-sm ${LINK_CLASS}`}
                >
                  {link.label}
                </a>
              ))}
            </div>
          </div>
        </aside>

        {/* Legal sections */}
        <div className="grid gap-6 sm:grid-cols-2">
          <section className="p-5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm">
            <h2 className="text-sm font-semibold text-muted uppercase tracking-wide mb-3">
              Information (§ 5 DDG)
            </h2>
            <ObfuscatedAddress />
            <p className="text-sm mt-3">
              <ObfuscatedEmail className={LINK_CLASS} />
            </p>
          </section>

          <section className="p-5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm">
            <h2 className="text-sm font-semibold text-muted uppercase tracking-wide mb-3">
              Editorially Responsible (§ 18 Abs. 2 MStV)
            </h2>
            <ObfuscatedAddress />
          </section>
        </div>

        {/* Privacy link */}
        <div className="p-5 rounded-xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-sm">
          <Link
            to="/privacy"
            className={`inline-flex items-center gap-1.5 ${LINK_CLASS}`}
          >
            Privacy Policy &mdash; you will be pleasantly surprised
          </Link>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-600 dark:text-gray-400">
          <span>
            Open source under the{' '}
            <a
              href={licenseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={LINK_CLASS}
            >
              GNU AGPL v3
            </a>
          </span>
          <span aria-hidden="true">·</span>
          <a
            href={sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={LINK_CLASS}
          >
            View on GitHub
          </a>
        </div>
      </article>
    </PageShell>
  );
}
