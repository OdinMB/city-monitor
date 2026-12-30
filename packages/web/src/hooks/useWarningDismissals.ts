import { useState, useCallback, useEffect, useMemo } from 'react';
import { dismissalKeySource, type OfficialWarning } from '../lib/official-warnings.js';

/** Dismissal keys by city id, as stored. */
type Dismissals = Record<string, string[]>;

function readDismissals(): Dismissals {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem('nina-dismissed') ?? '{}');
    // An array is the earlier list of bare ids, with no versions: it is
    // dropped, so a warning dismissed under it shows once more.
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string[]] =>
          Array.isArray(entry[1]) && entry[1].every((key) => typeof key === 'string'),
      ),
    );
  } catch {
    return {};
  }
}

function writeDismissals(dismissals: Dismissals) {
  try {
    if (Object.keys(dismissals).length === 0) localStorage.removeItem('nina-dismissed');
    else localStorage.setItem('nina-dismissed', JSON.stringify(dismissals));
  } catch {
    // Storage blocked: the dismissals still hold for this page view.
  }
}

/** The keys each source's current list holds, or null for a source whose list is not current. */
type Listed = Record<OfficialWarning['source'], ReadonlySet<string> | null>;

/** The keys whose warnings are still listed; a key of a source with no current list stays. */
function keepListed(keys: string[], listed: Listed): string[] {
  return keys.filter((key) => listed[dismissalKeySource(key)]?.has(key) ?? true);
}

/** The dismissals with this city's keys set to `keys`, or without the city when there are none. */
function withCityKeys(dismissals: Dismissals, cityId: string, keys: string[]): Dismissals {
  const others = Object.fromEntries(Object.entries(dismissals).filter(([city]) => city !== cityId));
  return keys.length > 0 ? { ...others, [cityId]: keys } : others;
}

/**
 * This city's dismissed official warnings, stored per city under
 * `nina-dismissed` (the key predates the weather warnings, which share it).
 *
 * `warnings` are the ones on screen; `current` says which source's list is the
 * city's own, loaded list (not missing, and not a placeholder from another
 * city shown while this one loads). For such a source, dismissals of warnings
 * it no longer lists (ended, updated or, for the weather, below the banner's
 * levels) are dropped from storage, so it keeps only what can still hide
 * something; the other source's dismissals are left alone until its list is in.
 */
export function useWarningDismissals(
  cityId: string,
  warnings: readonly OfficialWarning[],
  current: Record<OfficialWarning['source'], boolean>,
) {
  const [dismissals, setDismissals] = useState(readDismissals);
  const { nina: ninaCurrent, dwd: dwdCurrent } = current;
  const listed = useMemo<Listed>(() => {
    const keysOf = (source: OfficialWarning['source']) =>
      new Set(warnings.filter((w) => w.source === source).map((w) => w.dismissalKey));
    return { nina: ninaCurrent ? keysOf('nina') : null, dwd: dwdCurrent ? keysOf('dwd') : null };
  }, [warnings, ninaCurrent, dwdCurrent]);
  const dismissed = useMemo(() => keepListed(dismissals[cityId] ?? [], listed), [dismissals, cityId, listed]);

  useEffect(() => {
    // Another tab may have dismissed a warning since this one read storage:
    // keep what storage holds as well, so this tab does not write over it.
    const stored = readDismissals();
    const keys = keepListed([...new Set([...(stored[cityId] ?? []), ...dismissed])], listed);
    writeDismissals(withCityKeys(stored, cityId, keys));
  }, [dismissed, cityId, listed]);

  const dismiss = useCallback(
    (warning: OfficialWarning) => {
      setDismissals((prev) => ({ ...prev, [cityId]: [...(prev[cityId] ?? []), warning.dismissalKey] }));
    },
    [cityId],
  );

  return { dismissed, dismiss };
}
