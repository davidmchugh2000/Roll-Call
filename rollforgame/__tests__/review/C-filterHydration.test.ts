import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFilterStore, FILTERS_STORAGE_KEY } from '@/stores/filterStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const tick = () => new Promise((r) => setTimeout(r, 20));

describe('C: remembered filters hydration (startup gate depends on it)', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('finishes hydration with valid saved data', async () => {
    await AsyncStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify({ state: { playerCount: 3 }, version: 1 }));
    await useFilterStore.persist.rehydrate();
    expect(useFilterStore.persist.hasHydrated()).toBe(true);
    expect(useFilterStore.getState().playerCount).toBe(3);
  });

  it('GATE HANG: corrupt JSON in @rfg/filters must still resolve the _layout filtersHydrated() promise', async () => {
    await AsyncStorage.setItem(FILTERS_STORAGE_KEY, '{not json');
    let finished = false;
    const unsub = useFilterStore.persist.onFinishHydration(() => {
      finished = true;
    });
    await Promise.resolve(useFilterStore.persist.rehydrate()).catch(() => {});
    await tick();
    unsub();
    // _layout.tsx init() awaits this event before setDataReady(true); if it never fires the app renders null forever.
    expect(finished).toBe(true);
  });

  it('GATE HANG: a throwing AsyncStorage.getItem must still finish hydration', async () => {
    const spy = jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk'));
    let finished = false;
    const unsub = useFilterStore.persist.onFinishHydration(() => {
      finished = true;
    });
    await Promise.resolve(useFilterStore.persist.rehydrate()).catch(() => {});
    await tick();
    unsub();
    spy.mockRestore();
    expect(finished).toBe(true);
  });

  it('malformed field values fall back to defaults', async () => {
    await AsyncStorage.setItem(
      FILTERS_STORAGE_KEY,
      JSON.stringify({
        state: {
          playerCount: 'x', complexityLabels: ['Nope'], minTime: 'a', maxTime: null,
          mechanismFilter: [1], playingFriends: 'bob', meIsPlaying: 'yes',
        },
        version: 1,
      })
    );
    await useFilterStore.persist.rehydrate();
    const s = useFilterStore.getState();
    expect(s.playerCount).toBeNull();
    expect(s.complexityLabels).toHaveLength(5);
    expect(s.minTime).toBe(0);
    expect(s.maxTime).toBe(240);
    expect(s.mechanismFilter).toEqual([]);
    expect(s.playingFriends).toEqual([]);
    expect(s.meIsPlaying).toBe(true);
  });

  // Adapted after review (stale, not a bug): includeFriendGames was removed from
  // the filter store after the reviewed tip, so it is no longer set or checked.
  it('resetFilters clears everything that hasActiveFilters looks at, including who is playing and manual flag', () => {
    useFilterStore.setState({
      playerCount: 4, playerCountManual: true, meIsPlaying: false, playingFriends: ['a'],
      mechanismFilter: ['x'], minTime: 30, maxTime: 60, includeExpansions: true,
      complexityLabels: ['Light'],
    });
    useFilterStore.getState().resetFilters();
    expect(useFilterStore.getState().hasActiveFilters()).toBe(false);
    expect(useFilterStore.getState().playerCountManual).toBe(false);
  });
});
