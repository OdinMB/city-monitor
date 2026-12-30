import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { CouncilMeeting } from '../../lib/api.js';
import { CouncilMeetingsStrip } from './CouncilMeetingsStrip.js';

vi.mock('../../hooks/useCityConfig.js', () => ({
  useCityConfig: () => ({ id: 'berlin', name: 'Berlin', timezone: 'Europe/Berlin' }),
}));

const shown = vi.hoisted(() => ({ meetings: [] as CouncilMeeting[] }));

vi.mock('../../hooks/useCouncilMeetings.js', () => ({
  useCouncilMeetings: () => ({ data: shown.meetings, fetchedAt: null, isLoading: false, isError: false, refetch: vi.fn() }),
}));

const meeting = (id: string, start: string): CouncilMeeting => ({ id, source: 'parliament', committee: `Ausschuss ${id}`, start });

// The browser's own zone must not matter: run in one that is neither UTC nor the city.
let savedTz: string | undefined;
beforeAll(() => {
  savedTz = process.env.TZ;
  process.env.TZ = 'America/New_York';
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});
afterEach(() => {
  vi.useRealTimers();
});

describe('CouncilMeetingsStrip times', () => {
  it("shows a meeting's start on the city's clock, whatever the browser's zone", () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2027-01-10T12:00:00Z'));
    shown.meetings = [meeting('a', '2027-01-14T10:00:00+01:00'), meeting('b', '2027-07-15T19:30:00+02:00')];
    render(<CouncilMeetingsStrip />);
    expect(screen.getByText('10:00')).toBeTruthy();
    expect(screen.getByText('19:30')).toBeTruthy();
    expect(screen.getByText('Thursday, January 14')).toBeTruthy();
  });

  it("groups meetings under the city's day", () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2027-01-10T12:00:00Z'));
    // 00:30 on the 15th in Berlin is still the 14th in New York
    shown.meetings = [meeting('a', '2027-01-14T18:00:00+01:00'), meeting('b', '2027-01-15T00:30:00+01:00')];
    render(<CouncilMeetingsStrip />);
    expect(screen.getByText('Thursday, January 14')).toBeTruthy();
    expect(screen.getByText('Friday, January 15')).toBeTruthy();
  });

  it('leaves out a meeting whose start cannot be read and shows the rest', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.parse('2027-01-10T12:00:00Z'));
    shown.meetings = [meeting('bad', 'not-a-date'), meeting('a', '2027-01-14T10:00:00+01:00')];
    render(<CouncilMeetingsStrip />);
    expect(screen.getByText('Ausschuss a')).toBeTruthy();
    expect(screen.getByText('10:00')).toBeTruthy();
    expect(screen.queryByText('Ausschuss bad')).toBeNull();
  });

  it("says today and tomorrow by the city's calendar", () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 00:30 on the 15th in Berlin, 18:30 on the 14th in New York
    vi.setSystemTime(Date.parse('2027-01-14T23:30:00Z'));
    shown.meetings = [meeting('a', '2027-01-15T17:00:00+01:00'), meeting('b', '2027-01-16T09:00:00+01:00')];
    render(<CouncilMeetingsStrip />);
    expect(screen.getByText('Today')).toBeTruthy();
    expect(screen.getByText('Tomorrow')).toBeTruthy();
  });
});
