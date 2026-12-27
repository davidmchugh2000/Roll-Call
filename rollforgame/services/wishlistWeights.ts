/**
 * Complexity (BGG weight) of wishlist games. BGG's wishlist answer doesn't
 * include it, so it comes from /thing, 20 games a request, and only once the
 * user opens the wishlist's sort and filter sheet. Kept on the device for a
 * week per game (@rfg/cache/wishlistWeights/...).
 */
import { fetchThingDetails } from '@/services/bggApi';
import { normalizeUsername } from '@/services/cache';
import { dataEpoch, isCurrentEpoch } from '@/services/dataEpoch';
import { createDeviceCache } from '@/services/deviceCache';
import type { BGGThingItem } from '@/types/bgg';

export const WEIGHTS_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const BATCH = 20;

/** Game id to [weight (0 when BGG has none), when it was fetched]. */
type SavedWeights = Record<string, [number, number]>;

const isFiniteNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

function isSavedWeights(v: unknown): v is SavedWeights {
  return (
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.values(v).every((e) => Array.isArray(e) && isFiniteNumber(e[0]) && isFiniteNumber(e[1]))
  );
}

const weightsCache = createDeviceCache<SavedWeights>('wishlistWeights', {
  ttlMs: WEIGHTS_TTL_MS,
  maxEntries: 3,
  validate: isSavedWeights,
});

export type WeightsDeps = {
  fetchThings: (ids: string[]) => Promise<BGGThingItem[]>;
  now: () => number;
};

/**
 * Weights for `ids`, handed to `onWeights` as they come in: saved ones first,
 * then each batch from BGG. Resolves true when all are known, false when BGG
 * stopped answering before that (older saved weights stay in use, and count). Stops early, saving
 * nothing more, once `isCancelled` or after "Delete all my data".
 */
export async function loadWeights(
  username: string,
  ids: readonly string[],
  onWeights: (weights: Map<string, number>) => void,
  isCancelled: () => boolean,
  deps: WeightsDeps = { fetchThings: fetchThingDetails, now: Date.now }
): Promise<boolean> {
  const epoch = dataEpoch();
  const stopped = () => isCancelled() || !isCurrentEpoch(epoch);
  const key = encodeURIComponent(normalizeUsername(username));
  const saved = (await weightsCache.get(key))?.value ?? {};
  if (stopped()) return false;

  // Only the games still on the wishlist, so the saved list can't keep growing.
  const known: SavedWeights = {};
  for (const id of ids) if (saved[id]) known[id] = saved[id];
  const publish = () => onWeights(new Map(Object.entries(known).map(([id, [weight]]) => [id, weight])));
  publish();

  const isFresh = (id: string) => {
    const age = known[id] ? deps.now() - known[id][1] : -1;
    return age >= 0 && age < WEIGHTS_TTL_MS;
  };
  const wanted = ids.filter((id) => !isFresh(id));
  for (let i = 0; i < wanted.length; i += BATCH) {
    const batch = wanted.slice(i, i + BATCH);
    const things = await deps.fetchThings(batch);
    if (stopped()) return false;
    // fetchThingDetails answers a failed request with nothing.
    if (things.length === 0) return ids.every((id) => known[id]);
    const byId = new Map(things.map((t) => [t.id, t]));
    for (const id of batch) known[id] = [Math.max(0, parseFloat(byId.get(id)?.averageweight ?? '') || 0), deps.now()];
    publish();
    await weightsCache.set(key, known).catch(() => undefined);
    if (stopped()) return false;
  }
  return true;
}
