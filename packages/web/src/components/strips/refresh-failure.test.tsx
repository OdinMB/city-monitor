import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SafetyReport } from '../../lib/api.js';
import { PoliceStrip } from './PoliceStrip.js';

// A tile with its real data hook and React Query: what it shows once a request fails.

vi.mock('../../hooks/useCityConfig.js', () => ({
  useCityConfig: () => ({ id: 'berlin', name: 'Berlin', timezone: 'Europe/Berlin' }),
}));

const report: SafetyReport = {
  id: 'r1',
  title: 'Meldung 1',
  description: '',
  publishedAt: new Date().toISOString(),
  url: 'https://example.org/1',
};

function okResponse() {
  return new Response(JSON.stringify({ data: [report], fetchedAt: new Date().toISOString() }), { status: 200 });
}

function renderStrip() {
  // The hooks set their own retry count; no delay between the retries keeps the test fast
  const client = new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } });
  render(
    <QueryClientProvider client={client}>
      <PoliceStrip />
    </QueryClientProvider>,
  );
  return client;
}

describe('a tile whose request fails', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('keeps its last data and notes the failed refresh in its footer', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(okResponse());
    const client = renderStrip();
    await screen.findByText('Meldung 1');

    fetchSpy.mockRejectedValue(new TypeError('Failed to fetch'));
    await act(() => client.refetchQueries());

    await waitFor(() => expect(screen.getByText(/couldn't refresh/)).toBeTruthy());
    expect(screen.getByText('Meldung 1')).toBeTruthy();
    expect(screen.queryByText('Failed to load Police Reports')).toBeNull();
  });

  it('shows the error card when it has no data at all', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    renderStrip();

    expect(await screen.findByText('Failed to load Police Reports')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByText(/couldn't refresh/)).toBeNull();
  });
});
