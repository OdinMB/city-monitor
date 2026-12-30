import { describe, it, expect } from 'vitest';
import { fetchFailure } from './fetch-failure.js';

describe('fetchFailure', () => {
  it('reports nothing while the query has not failed', () => {
    expect(fetchFailure({ isError: false, isRefetchError: false })).toEqual({ loadFailed: false, refreshFailed: false });
  });

  it('is a failed load when the query failed with nothing to show', () => {
    expect(fetchFailure({ isError: true, isRefetchError: false })).toEqual({ loadFailed: true, refreshFailed: false });
  });

  it('is a failed refresh when the query failed while it still holds earlier data', () => {
    expect(fetchFailure({ isError: true, isRefetchError: true })).toEqual({ loadFailed: false, refreshFailed: true });
  });
});
