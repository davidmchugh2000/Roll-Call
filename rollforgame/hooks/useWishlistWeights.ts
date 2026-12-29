import { useEffect, useMemo, useState } from 'react';
import { loadWeights } from '@/services/wishlistWeights';

export type WeightsStatus = 'idle' | 'loading' | 'done' | 'failed';

/**
 * BGG weights of the wishlist's games, loaded from the first time `wanted` is
 * true (see services/wishlistWeights.ts). A new `savedAt` (the wishlist was
 * reloaded) tries again for any still missing.
 */
export function useWishlistWeights(
  username: string,
  ids: readonly string[],
  savedAt: number,
  wanted: boolean
): { weights: Map<string, number>; status: WeightsStatus } {
  const [weights, setWeights] = useState<Map<string, number>>(() => new Map());
  const [status, setStatus] = useState<WeightsStatus>('idle');
  // Stays on after the sheet closes, so closing it doesn't stop the loading.
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (wanted) setOn(true);
  }, [wanted]);

  const idsKey = useMemo(() => [...ids].sort().join(','), [ids]);
  useEffect(() => {
    if (!on || !idsKey) {
      setStatus('idle');
      return;
    }
    let cancelled = false;
    setStatus('loading');
    loadWeights(
      username,
      idsKey.split(','),
      (w) => {
        if (!cancelled) setWeights(w);
      },
      () => cancelled
    )
      .catch(() => false)
      .then((complete) => {
        if (!cancelled) setStatus(complete ? 'done' : 'failed');
      });
    return () => {
      cancelled = true;
    };
  }, [on, username, idsKey, savedAt]);

  return { weights, status };
}
