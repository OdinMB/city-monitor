/** The two fields of a React Query result that say how a fetch failed. */
export interface FetchFailureSource {
  isError: boolean;
  isRefetchError: boolean;
}

/**
 * What a tile shows after its query failed.
 *
 * React Query v5 keeps `isError` true after a failed background refetch while
 * the last good data is still held (`isRefetchError`). Only a failure with
 * nothing to show replaces the tile with its error card (`loadFailed`); a
 * failed refresh keeps the data on screen and marks it in the footer
 * (`refreshFailed`, for `TileFooter`).
 */
export function fetchFailure(query: FetchFailureSource): { loadFailed: boolean; refreshFailed: boolean } {
  const refreshFailed = query.isRefetchError === true;
  return { loadFailed: query.isError && !refreshFailed, refreshFailed };
}
