import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AdminPage } from './AdminPage.js';
import type { AdminOverview } from '../lib/admin-api.js';

const KEY = 'k'.repeat(40);

const overview: AdminOverview = {
  alerts: [{ id: 3, kind: 'source_stale', severity: 'warning', title: 'Stale: pollen (berlin)', message: 'Newest data is 4 days old', count: 2, firstOccurredAt: '2026-12-06T10:00:00Z', lastOccurredAt: '2026-12-08T10:00:00Z', seenAt: null, pushedAt: '2026-12-07T10:00:00Z', source: 'ingest-pollen' }],
  kinds: [{ kind: 'source_stale', label: 'Data source gone stale', description: 'd', severity: 'warning', enabled: true, priority: 4, isDefault: true }],
  push: { configured: true, cap: { sent: 3, limit: 50 }, lastFailure: null },
  snoozes: [],
};

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <HelmetProvider>
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AdminPage />
        </MemoryRouter>
      </QueryClientProvider>
    </HelmetProvider>,
  );
}

describe('AdminPage', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    localStorage.clear();
    fetchMock = vi.fn(async (url: string, init: RequestInit) => {
      const auth = (init.headers as Record<string, string>).Authorization;
      if (auth !== `Bearer ${KEY}`) return new Response('{}', { status: 401 });
      if (String(url).endsWith('/admin/alerts')) return new Response(JSON.stringify(overview), { status: 200 });
      return new Response('{"ok":true}', { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('asks for the key, then shows the alerts, and the push status and kinds on the Settings tab', async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText('Admin key'), { target: { value: KEY } });
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByText('Stale: pollen (berlin)')).toBeTruthy();
    expect(screen.queryByText('3 of 50 pushes')).toBeNull();
    expect(localStorage.getItem('cm_admin_key')).toBe(KEY);

    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    expect(screen.getByText('3 of 50 pushes')).toBeTruthy();
    expect(screen.getByText('Data source gone stale')).toBeTruthy();
    expect(screen.queryByText('Stale: pollen (berlin)')).toBeNull();
  });

  it('shows the form again with an error when the key is refused', async () => {
    localStorage.setItem('cm_admin_key', 'wrong');
    renderPage();
    expect((await screen.findByRole('alert')).textContent).toContain('not accepted');
    expect(screen.getByLabelText('Admin key')).toBeTruthy();
  });

  it('saves a switch change and marks an alert seen with the key', async () => {
    localStorage.setItem('cm_admin_key', KEY);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Mark seen' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => {
      const calls = fetchMock.mock.calls.map(([url, init]) => `${init.method} ${String(url).replace(/^.*\/admin/, '')} ${init.body ?? ''}`);
      expect(calls).toContain('PUT /push-settings/source_stale {"enabled":false,"priority":4}');
      expect(calls).toContain('POST /alerts/3/seen ');
    });
  });

  it('marks all alerts seen with one call', async () => {
    localStorage.setItem('cm_admin_key', KEY);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Mark all as seen' }));
    await waitFor(() => {
      const calls = fetchMock.mock.calls.map(([url, init]) => `${init.method} ${String(url).replace(/^.*\/admin/, '')}`);
      expect(calls).toContain('POST /alerts/seen');
    });
  });

  it('quiets a stale source until it is back, and lists and lifts quiet sources', async () => {
    const withSnooze: AdminOverview = {
      ...overview,
      alerts: [
        ...overview.alerts,
        { ...overview.alerts[0]!, id: 4, title: 'Stale: traffic (berlin)', source: 'ingest-traffic' },
      ],
      snoozes: [{ jobName: 'ingest-traffic', until: null, createdAt: '2026-12-10T00:00:00Z' }],
    };
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      if (String(url).endsWith('/admin/alerts') && (init.method ?? 'GET') === 'GET') return new Response(JSON.stringify(withSnooze), { status: 200 });
      return new Response('{"ok":true}', { status: 200 });
    });
    localStorage.setItem('cm_admin_key', KEY);
    renderPage();
    expect(await screen.findByText('Quiet sources')).toBeTruthy();
    expect(screen.getByText('quiet until it is back')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Quiet this source…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Quiet until it is back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Alert again' }));
    await waitFor(() => {
      const calls = fetchMock.mock.calls.map(([url, init]) => `${init.method} ${String(url).replace(/^.*\/admin/, '')} ${init.body ?? ''}`);
      expect(calls).toContain('PUT /snoozes/ingest-pollen {"until":null}');
      expect(calls).toContain('DELETE /snoozes/ingest-traffic ');
    });
  });
});
