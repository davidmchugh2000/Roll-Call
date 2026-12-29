import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { getWishlist, savedWishlist, type WishlistItem } from '@/services/wishlist';
import { dataEpoch, isCurrentEpoch, subscribeDataEpoch } from '@/services/dataEpoch';
import { useSettingsStore } from '@/stores/settingsStore';

const NONE: ReadonlySet<string> = new Set();

/** After BGG fails, how long before a focus asks it again. */
export const RETRY_AFTER_MS = 5 * 60 * 1000;

/**
 * The ids on the user's BGG wishlist, for the tags in Search; empty (and BGG
 * not asked) while Settings > Show wishlist is off or there is no username.
 * Each time the screen gains focus: the saved copy at once, then getWishlist's
 * (cached for 12 h, else from BGG). Failures keep the tags already shown.
 *
 * Search gains focus on every return from a game page, and BGG requests share
 * one slow queue with the rest of the app, so a focus joins a request still
 * running, and BGG is left alone for a while after a failure.
 */
export function useWishlistIds(): ReadonlySet<string> {
  const username = useSettingsStore((s) => s.bggUsername);
  const enabled = useSettingsStore((s) => s.showWishlist) && !!username;
  // Kept with the username, so another user's tags are never shown, not even once.
  const [loaded, setLoaded] = useState<{ username: string; ids: ReadonlySet<string> } | null>(null);
  const run = useRef(0);
  const asked = useRef<{ username: string; epoch: number; answer: ReturnType<typeof getWishlist>; failedAt?: number } | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!enabled) return;
      const mine = ++run.current;
      const epoch = dataEpoch();
      const show = (items: readonly WishlistItem[]) => {
        // A newer load, or a delete, makes this answer too old.
        if (mine !== run.current || !isCurrentEpoch(epoch)) return;
        setLoaded({ username, ids: new Set(items.map((it) => it.bggId)) });
      };
      void (async () => {
        try {
          const saved = await savedWishlist(username);
          if (saved) show(saved);
          if (mine !== run.current || !isCurrentEpoch(epoch)) return;
          let ask = asked.current;
          const reusable =
            ask?.username === username &&
            ask.epoch === epoch &&
            (ask.failedAt === undefined || Date.now() - ask.failedAt < RETRY_AFTER_MS);
          if (!ask || !reusable) {
            const started = { username, epoch, answer: getWishlist(username) } as NonNullable<typeof ask>;
            asked.current = ask = started;
            const failed = () => {
              started.failedAt = Date.now();
            };
            started.answer.then((got) => {
              if (got.stale) failed();
              else if (asked.current === started) asked.current = null; // the cache has it from here
            }, failed);
          } else if (ask.failedAt !== undefined) {
            return; // the saved copy, shown above, is the best there is
          }
          show((await ask.answer).value);
        } catch {
          // No tags is fine; Search works without them.
        }
      })();
    }, [enabled, username])
  );

  // "Delete all my data" clears the tags at once.
  useEffect(() => subscribeDataEpoch(() => setLoaded(null)), []);

  return enabled && loaded?.username === username ? loaded.ids : NONE;
}
