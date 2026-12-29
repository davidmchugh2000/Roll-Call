import { useEffect, useMemo, useRef, useState } from 'react';
import { computeWorth, ownedBggIds, priceCollection, type WorthEntries, type Worth } from '@/services/collectionWorth';
import { deviceRegion } from '@/services/prices';
import { subscribeDataEpoch } from '@/services/dataEpoch';
import { useCollectionStore } from '@/stores/collectionStore';
import { useOwnPricesStore } from '@/stores/ownPricesStore';
import { useSettingsStore } from '@/stores/settingsStore';

export type CollectionWorthState =
  | { status: 'off' }
  | { status: 'loading'; done: number; total: number; worth: Worth }
  | { status: 'ready'; worth: Worth };

/**
 * The collection's estimated worth, for the Collection tab. Does nothing (no
 * requests, no storage reads) while the "Show collection worth" setting is
 * off. Prices the user's own games (see services/collectionWorth.ts); the
 * total follows the Deals settings (price mode, home stores only) at once,
 * without fetching again. Toggling a game on or off doesn't restart pricing:
 * only the set of owned BGG ids matters. The user's own prices are applied to
 * the total at once, without pricing again.
 */
export function useCollectionWorth(): CollectionWorthState {
  const enabled = useSettingsStore((s) => s.showCollectionWorth);
  const mode = useSettingsStore((s) => s.dealPriceMode);
  const localOnly = useSettingsStore((s) => s.dealsLocalOnly);
  const games = useCollectionStore((s) => s.games);
  const region = useMemo(() => deviceRegion(), []);
  const ownPrices = useOwnPricesStore((s) => s.prices);
  // Never priced by BoardGamePrices; they count when the user gave them a price.
  const customIds = useMemo(() => games.filter((g) => g.source === 'custom').map((g) => g.bggId), [games]);
  const idsKey = useMemo(() => (enabled ? ownedBggIds(games).sort().join(',') : ''), [enabled, games]);
  const ids = useMemo(() => (idsKey ? idsKey.split(',') : []), [idsKey]);
  // Read when a price comes in; a new name alone doesn't restart pricing.
  const titles = useRef<Map<string, string>>(new Map());
  titles.current = useMemo(() => new Map(games.filter((g) => g.source === 'own').map((g) => [g.bggId, g.title])), [games]);
  const [run, setRun] = useState<{ entries: WorthEntries; done: number; total: number; finished: boolean }>({
    entries: {},
    done: 0,
    total: 0,
    finished: false,
  });

  useEffect(() => {
    if (!enabled) {
      setRun({ entries: {}, done: 0, total: 0, finished: false });
      return;
    }
    let cancelled = false;
    setRun((r) => ({ ...r, done: 0, total: ids.length, finished: false }));
    if (ids.length === 0) {
      setRun({ entries: {}, done: 0, total: 0, finished: true });
      return;
    }
    priceCollection(
      ids,
      region,
      (p) => {
        if (!cancelled) setRun({ entries: p.entries, done: p.done, total: p.total, finished: false });
      },
      () => cancelled,
      undefined,
      (id) => titles.current.get(id)
    )
      .then((entries) => {
        if (!cancelled) setRun((r) => ({ ...r, entries, done: r.total, finished: true }));
      })
      .catch(() => {
        if (!cancelled) setRun((r) => ({ ...r, finished: true }));
      });
    // A "Delete all my data" ends the run (priceCollection also notices).
    const unsubscribe = subscribeDataEpoch(() => {
      cancelled = true;
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [enabled, ids, region]);

  const worth = useMemo(
    () => computeWorth(ids, run.entries, region, mode, localOnly, ownPrices, customIds),
    [ids, run.entries, region, mode, localOnly, ownPrices, customIds]
  );
  if (!enabled) return { status: 'off' };
  if (!run.finished && ids.length > 0) return { status: 'loading', done: run.done, total: run.total || ids.length, worth };
  return { status: 'ready', worth };
}
