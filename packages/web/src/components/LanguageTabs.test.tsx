import { describe, it, expect, afterEach } from 'vitest';
import { act, render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import i18n from 'i18next';
import { PrivacyPage } from '../pages/PrivacyPage.js';

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
});

function renderPrivacy() {
  render(
    <HelmetProvider>
      <MemoryRouter>
        <PrivacyPage />
      </MemoryRouter>
    </HelmetProvider>,
  );
}

const heading = () => screen.getByRole('heading', { level: 1 }).textContent;

describe('LanguageTabs, on the privacy page', () => {
  it.each([
    ['de', 'Datenschutzerklärung'],
    ['en', 'Privacy Policy'],
    ['tr', 'Privacy Policy'],
    ['ar', 'Privacy Policy'],
  ])('opens in the language of a %s interface, English where there is no such text', async (ui, title) => {
    await i18n.changeLanguage(ui);
    renderPrivacy();
    expect(heading()).toBe(title);
    expect(screen.getByRole('tabpanel').getAttribute('dir')).toBe('ltr');
  });

  it('shows the German text behind its tab, marked as German, and names the page in German', async () => {
    renderPrivacy();
    expect(screen.queryByText('Besucherstatistik')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Deutsch' }));
    expect(heading()).toBe('Datenschutzerklärung');
    expect(screen.getByText('Besucherstatistik')).toBeTruthy();
    expect(screen.getByRole('tabpanel').lang).toBe('de');
    await waitFor(() => expect(document.title).toMatch(/^Datenschutzerklärung — /));
  });

  it('follows a later switch of the interface language, and leaves that language alone itself', async () => {
    renderPrivacy();
    fireEvent.click(screen.getByRole('tab', { name: 'Deutsch' }));
    expect(i18n.language).toBe('en');
    await act(() => i18n.changeLanguage('tr'));
    expect(heading()).toBe('Privacy Policy');
  });
});
