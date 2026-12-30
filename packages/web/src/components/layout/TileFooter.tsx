import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Consistent footer area at the bottom of a tile's content.
 * Full-width divider (matches header style but slimmer) with muted text.
 *
 * Rendered inside the Tile's `p-4 flex-col` content area, so `-mx-4 px-4`
 * makes the border span edge-to-edge while keeping text inset.
 *
 * Stale data is marked by a word as well as the warning colour, so the cue
 * doesn't rely on colour alone. So is a failed refresh (`refreshFailed`, from
 * `fetchFailure` in lib/fetch-failure.ts): the tile keeps its last data, and
 * the footer's time says how old it is.
 *
 * The text is the muted role, or the warning role when stale or not
 * refreshed; both meet WCAG AA (4.5:1) on the tile surface (surface-1).
 * Muted: gray-500 on white is 4.84:1, gray-400 on the dark surfaces 6.8-7.0:1.
 */
export function TileFooter({ children, stale, refreshFailed }: { children: ReactNode; stale?: boolean; refreshFailed?: boolean }) {
  const { t } = useTranslation();
  return (
    <div className="mt-auto pt-2 -mx-4 -mb-4">
      <div className={`px-4 py-1 border-t border-border-subtle flex flex-wrap items-center justify-center text-[11px] ${stale || refreshFailed ? 'text-warning' : 'text-muted'}`}>
        {children}
        {stale && <span className="ms-1">· {t('stale.outdated')}</span>}
        {refreshFailed && <span className="ms-1">· {t('stale.refreshFailed')}</span>}
      </div>
    </div>
  );
}
