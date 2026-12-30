import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import i18n from 'i18next';
import { TileFooter } from './TileFooter';

afterEach(async () => {
  cleanup(); // unmount first, so the language reset doesn't re-render outside act()
  await i18n.changeLanguage('en');
});

describe('TileFooter', () => {
  it('marks stale data with a word, not only a colour', () => {
    render(<TileFooter stale>Updated 3h ago</TileFooter>);
    expect(screen.getByText('Updated 3h ago')).toBeTruthy();
    expect(screen.getByText('· outdated')).toBeTruthy();
  });

  it('adds no stale word for fresh data', () => {
    render(<TileFooter>Updated 3h ago</TileFooter>);
    expect(screen.queryByText(/outdated/)).toBeNull();
  });

  it('shows the stale word in the reader\'s language', async () => {
    await i18n.changeLanguage('de');
    render(<TileFooter stale>Aktualisiert vor 3 Std.</TileFooter>);
    expect(screen.getByText('· veraltet')).toBeTruthy();
  });

  it('notes a failed refresh beside the time of the data still shown', () => {
    render(<TileFooter refreshFailed>Updated 3 min ago</TileFooter>);
    expect(screen.getByText('Updated 3 min ago')).toBeTruthy();
    expect(screen.getByText("· couldn't refresh")).toBeTruthy();
  });

  it('adds no refresh note while refreshing works', () => {
    render(<TileFooter>Updated 3 min ago</TileFooter>);
    expect(screen.queryByText(/refresh/)).toBeNull();
  });

  it.each([
    ['de', '· Aktualisierung fehlgeschlagen'],
    ['tr', '· yenilenemedi'],
    ['ar', '· تعذّر التحديث'],
  ])('notes the failed refresh in the reader\'s language (%s)', async (lang, text) => {
    await i18n.changeLanguage(lang);
    render(<TileFooter refreshFailed>…</TileFooter>);
    expect(screen.getByText(text)).toBeTruthy();
  });
});
