import { useCallback, useMemo, useState } from 'react';
import { loadCollection } from '@/services/cache';
import { getCachedCatalogDetails, getCatalogDetails } from '@/services/catalogDetails';
import { collectionEntryFor } from '@/services/ownership';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';

/** 'add': not in the collection. 'added': added here, a second tap takes it back. 'owned': leave it be. */
export type QuickAddState = 'add' | 'added' | 'owned';

/**
 * Adding games one after another from a list, without opening each one.
 * Only a game added here can be taken back, and only while BGG's collection
 * doesn't have it: what was there before is never removed.
 */
export function useQuickAdd() {
  const games = useCollectionStore((s) => s.games);
  const activeUser = useCollectionStore((s) => s.activeUser);
  const owned = useMemo(() => new Set(games.map((g) => g.bggId)), [games]);
  // "user:id" of the games added here that can be taken back.
  const [added, setAdded] = useState<ReadonlySet<string>>(new Set());

  const stateFor = (id: string): QuickAddState =>
    !owned.has(id) ? 'add' : added.has(`${activeUser}:${id}`) ? 'added' : 'owned';

  const mark = useCallback((key: string, on: boolean) => {
    setAdded((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  const add = async (id: string, name: string, year: number) => {
    const user = useCollectionStore.getState().activeUser;
    const key = `${user}:${id}`;
    const friendGame = useFriendsStore.getState().friends.flatMap((f) => f.games).find((g) => g.bggId === id);
    const details = await getCachedCatalogDetails(id);
    const store = useCollectionStore.getState();
    if (store.activeUser !== user || store.games.some((g) => g.bggId === id)) return;
    // A hidden or removed game was in the collection before, so there is no
    // taking it back here; nor before the saved hand-added games were read.
    const hidden = store.blacklistedIds.includes(id);
    mark(key, !hidden && !store.removedIds.includes(id) && store.overlaysFor !== null);
    // A game hidden with "Hide from collection" would be hidden again by every sync.
    if (hidden) await store.unblacklistGame(id);
    const entry = collectionEntryFor(id, { details, friendGame, name, year });
    await useCollectionStore.getState().addGame(entry);
    if (entry.maxPlayers && entry.playerPollData.length) return;
    // Without BGG's player counts and times the game can't be rolled properly.
    try {
      const { value } = await getCatalogDetails(id);
      await useCollectionStore.getState().updateAddedGame(id, collectionEntryFor(id, { details: value, name, year }));
    } catch {
      // Offline or BGG is down: the game page fills them in later.
    }
  };

  const undo = async (id: string) => {
    const user = useCollectionStore.getState().activeUser;
    const fromBgg = user ? (await loadCollection(user))?.some((g) => g.bggId === id) : false;
    const store = useCollectionStore.getState();
    if (store.activeUser !== user) return;
    mark(`${user}:${id}`, false);
    // Synced from BGG since it was added: it stays.
    if (!fromBgg) await store.removeCustomGame(id);
  };

  return { stateFor, add, undo };
}
