import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getWishlist, lacksStats, type WishlistItem } from '@/services/wishlist';
import { effectiveLocalOnly, priceCollection, variantKey, type WorthEntries } from '@/services/collectionWorth';
import { deviceRegion } from '@/services/prices';
import { ownPriceIn, ownPriceOf } from '@/services/ownPrices';
import { useOwnPricesStore } from '@/stores/ownPricesStore';
import { dataEpoch, isCurrentEpoch, subscribeDataEpoch } from '@/services/dataEpoch';
import { useSettingsStore } from '@/stores/settingsStore';

export type WishlistLoad =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; items: WishlistItem[]; savedAt: number; stale: boolean };

/**
 * The signed-in user's BGG wishlist (services/wishlist.ts). `refresh()` asks
 * BGG again (pull to refresh) and resolves when done. A "Delete all my data"
 * while loading drops the answer and starts over.
 */
export function useWishlist(username: string): { load: WishlistLoad; refresh: () => Promise<void> } {
  const [load, setLoad] = useState<WishlistLoad>({ status: 'loading' });
  const run = useRef(0);

  const fetchIt = useCallback(
    async (force: boolean) => {
      const mine = ++run.current;
      const epoch = dataEpoch();
      if (!username) {
        setLoad({ status: 'ready', items: [], savedAt: Date.now(), stale: false });
        return;
      }
      try {
        let got = await getWishlist(username, { force });
        if (mine !== run.current || !isCurrentEpoch(epoch)) return;
        setLoad({ status: 'ready', items: got.value, savedAt: got.savedAt, stale: got.stale });
        if (force || got.stale || !lacksStats(got.value)) return;
        // Saved by an older version: shown as it is while BGG sends the rest.
        got = await getWishlist(username, { force: true });
        if (mine !== run.current || !isCurrentEpoch(epoch)) return;
        setLoad({ status: 'ready', items: got.value, savedAt: got.savedAt, stale: got.stale });
      } catch {
        if (mine !== run.current || !isCurrentEpoch(epoch)) return;
        // A failed pull keeps what is on screen; only a first load shows the error.
        setLoad((prev) => (prev.status === 'ready' ? { ...prev, stale: true } : { status: 'error' }));
      }
    },
    [username]
  );

  useEffect(() => {
    setLoad({ status: 'loading' });
    fetchIt(false);
    const unsubscribe = subscribeDataEpoch(() => {
      setLoad({ status: 'loading' });
      fetchIt(false);
    });
    return () => {
      run.current++; // drop any answer still on its way
      unsubscribe();
    };
  }, [fetchIt]);

  const refresh = useCallback(() => fetchIt(true), [fetchIt]);
  return { load, refresh };
}

/**
 * Today's top-deal price for each id, as Collection worth counts it (same
 * cache, same Deals settings). The user's own price replaces it. Missing ids
 * are not priced (yet, sold out, or at all). A new `reloadKey` looks up again any
 * without a saved answer. `titleOf` names a game, so that one which is itself
 * an edition is priced as that edition.
 */
export function useTopPrices(
  ids: readonly string[],
  reloadKey = 0,
  titleOf?: (id: string) => string | undefined
): {
  prices: Map<string, number>;
  /** Ids whose price in `prices` is the user's own. */
  own: Set<string>;
  /** Ids with offers but none in stock, and no price of the user's own. */
  soldOut: Set<string>;
  /** Ids BoardGamePrices was asked about (priced or not). */
  checked: Set<string>;
  currency: string;
  pricing: boolean;
} {
  const mode = useSettingsStore((s) => s.dealPriceMode);
  const localOnly = useSettingsStore((s) => s.dealsLocalOnly);
  const region = useMemo(() => deviceRegion(), []);
  const idsKey = useMemo(() => [...ids].sort().join(','), [ids]);
  const [entries, setEntries] = useState<WorthEntries>({});
  const titles = useRef(titleOf);
  titles.current = titleOf;
  // The ids whose pricing run has ended; pricing is "on" until it matches,
  // so the first render after new ids doesn't count them all as unpriced.
  const [doneKey, setDoneKey] = useState('');

  useEffect(() => {
    const list = idsKey ? idsKey.split(',') : [];
    if (list.length === 0) return;
    let cancelled = false;
    priceCollection(
      list,
      region,
      (p) => {
        if (!cancelled) setEntries(p.entries);
      },
      () => cancelled,
      undefined,
      (id) => titles.current?.(id)
    )
      .then((e) => {
        if (!cancelled) setEntries(e);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setDoneKey(idsKey);
      });
    const unsubscribe = subscribeDataEpoch(() => {
      cancelled = true;
      setEntries({});
      setDoneKey(idsKey);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [idsKey, region, reloadKey]);

  const ownPrices = useOwnPricesStore((s) => s.prices);
  const { prices, own, soldOut } = useMemo(() => {
    const key = variantKey(mode, effectiveLocalOnly(localOnly, region));
    const out = new Map<string, number>();
    const gone = new Set<string>();
    for (const [id, entry] of Object.entries(entries)) {
      if (entry.currency !== region.currency) continue;
      const price = entry.p[key];
      if (typeof price === 'number' && price > 0) out.set(id, price);
      else if (price === 'sold_out') gone.add(id);
    }
    const mine = new Set<string>();
    for (const id of idsKey ? idsKey.split(',') : []) {
      const price = ownPriceIn(ownPriceOf(ownPrices, id), region.currency);
      if (price === null) continue;
      out.set(id, price);
      mine.add(id);
      gone.delete(id);
    }
    return { prices: out, own: mine, soldOut: gone };
  }, [entries, mode, localOnly, region, ownPrices, idsKey]);

  const checked = useMemo(() => new Set(Object.keys(entries)), [entries]);
  return { prices, own, soldOut, checked, currency: region.currency, pricing: idsKey !== '' && doneKey !== idsKey };
}
