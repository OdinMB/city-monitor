import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, screen, cleanup, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import type { ReactElement } from 'react';
import type { SiteIdentity } from './site-identity.js';

const backwards = (s: string) => [...s].reverse().join('');

/** Another operator's copy: its own name, links and address, no donate link and no analytics. */
const FORK: SiteIdentity = {
  name: 'Example Dashboard',
  shortName: 'ExDash',
  url: 'https://dash.example.org',
  sourceUrl: 'https://git.example.org/dash',
  licenseUrl: 'https://git.example.org/dash/LICENSE',
  supportUrl: null,
  analytics: null,
  operator: {
    name: 'Example Operator',
    role: 'Maintainer',
    photo: null,
    links: [{ label: 'Website', url: 'https://example.org/' }],
    addressReversed: ['Example Operator', 'Example Street 1', '12345 Example Town'].map(backwards),
    email: { userReversed: backwards('hello'), domainReversed: backwards('example.org') },
  },
};

vi.mock('./site-identity.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./site-identity.js')>()),
  siteIdentity: FORK,
}));

const { Footer } = await import('./components/layout/Footer.js');
const { SupportStrip } = await import('./components/layout/SupportStrip.js');
const { ImprintPage } = await import('./pages/ImprintPage.js');
const { PrivacyPage } = await import('./pages/PrivacyPage.js');
const { NoTrackingPage } = await import('./pages/NoTrackingPage.js');
const { seoPages } = await import('./lib/seo-pages.js');
const { getAllCities } = await import('./config/index.js');

afterEach(() => cleanup());

function renderAt(el: ReactElement, path = '/berlin') {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/:cityId" element={el} />
          <Route path="*" element={el} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>,
  ).container;
}

const hrefs = (container: HTMLElement) => [...container.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '');

describe('a copy with its own site identity', () => {
  it('links the footer to its own source code, with no donate link or analytics badge', () => {
    const footer = renderAt(<Footer />);
    expect(screen.getByRole('link', { name: 'Source Code' }).getAttribute('href')).toBe(FORK.sourceUrl);
    expect(screen.queryByRole('link', { name: 'Support Us' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Privacy-first analytics/ })).toBeNull();
    expect(hrefs(footer).filter((href) => /ko-fi|simpleanalytics|OdinMB/.test(href))).toEqual([]);
  });

  it('keeps the support strip figures but drops its donate link', () => {
    const strip = renderAt(<SupportStrip />);
    expect(strip.textContent).toContain('0');
    expect(strip.querySelector('a')).toBeNull();
  });

  it("shows its own operator in the imprint, with no photo", async () => {
    const page = renderAt(<ImprintPage />, '/imprint');
    expect(screen.getByText('Example Operator', { selector: 'p' })).toBeTruthy();
    expect(screen.getByText('Maintainer')).toBeTruthy();
    expect(page.querySelector('img')).toBeNull();
    expect(page.textContent).toContain('Example Street 1');
    expect(page.textContent).toContain('12345 Example Town');
    expect(hrefs(page)).toEqual(expect.arrayContaining(['https://example.org/', 'mailto:hello@example.org', FORK.sourceUrl, FORK.licenseUrl]));
    expect(page.textContent).not.toMatch(/Mühlenbein|citymonitor/);
    await waitFor(() => expect(document.title).toBe('Legal Notice / Impressum — Example Dashboard'));
  });

  it('gives its own contact on the privacy page and no analytics service', async () => {
    const page = renderAt(<PrivacyPage />, '/privacy');
    expect(hrefs(page)).toContain('mailto:hello@example.org');
    expect(page.textContent).not.toContain('Simple Analytics');
    expect(page.textContent).not.toContain('simpleanalyticscdn.com');
    await waitFor(() => expect(document.title).toBe('Privacy Policy — Example Dashboard'));
  });

  it('names itself on the no-tracking page, with no donate button or analytics', () => {
    const page = renderAt(<NoTrackingPage />, '/no-ads-no-tracking');
    expect(page.textContent).toContain('Example Dashboard is different.');
    expect(page.textContent).not.toContain('Simple Analytics');
    expect(screen.queryByRole('link', { name: 'Support Us' })).toBeNull();
  });

  it('titles its pre-rendered pages with its own name', () => {
    const pages = seoPages(getAllCities(), () => true);
    for (const page of pages) expect(page.title, page.path).toContain('Example Dashboard');
    expect(pages.map((page) => `${page.title} ${page.description}`).join(' ')).not.toContain('City Monitor');
  });
});
