import AsyncStorage from '@react-native-async-storage/async-storage';
import { FILTERS_STORAGE_KEY, useFilterStore } from '@/stores/filterStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const ALL = ['Light', 'Medium Light', 'Medium', 'Medium Heavy', 'Heavy'];

beforeEach(() => {
  useFilterStore.getState().resetFilters();
});

describe('filterStore', () => {
  it('starts with no active filters', () => {
    const s = useFilterStore.getState();
    expect(s.playerCount).toBeNull();
    expect(s.complexityLabels).toEqual(ALL);
    expect(s.minTime).toBe(0);
    expect(s.maxTime).toBe(480);
    expect(s.hasActiveFilters()).toBe(false);
  });

  it('tapping one label while "Any" is selected selects only that label', () => {
    useFilterStore.getState().toggleComplexityLabel('Medium');
    expect(useFilterStore.getState().complexityLabels).toEqual(['Medium']);
  });

  it('tapping more labels adds them, tapping again removes them', () => {
    const { toggleComplexityLabel } = useFilterStore.getState();
    toggleComplexityLabel('Medium');
    toggleComplexityLabel('Heavy');
    expect(useFilterStore.getState().complexityLabels).toEqual(['Medium', 'Heavy']);
    toggleComplexityLabel('Medium');
    expect(useFilterStore.getState().complexityLabels).toEqual(['Heavy']);
  });

  it('deselecting the last label goes back to "Any"', () => {
    const { toggleComplexityLabel } = useFilterStore.getState();
    toggleComplexityLabel('Light');
    toggleComplexityLabel('Light');
    expect(useFilterStore.getState().complexityLabels).toEqual(ALL);
  });

  it('reports active filters for each kind of filter', () => {
    const s = useFilterStore.getState();
    s.setPlayerCount(3);
    expect(useFilterStore.getState().hasActiveFilters()).toBe(true);
    s.resetFilters();

    s.toggleComplexityLabel('Light');
    expect(useFilterStore.getState().hasActiveFilters()).toBe(true);
    s.resetFilters();

    s.setMinTime(30);
    expect(useFilterStore.getState().hasActiveFilters()).toBe(true);
    s.resetFilters();

    s.setMaxTime(120);
    expect(useFilterStore.getState().hasActiveFilters()).toBe(true);
  });

  it('resetFilters restores the defaults', () => {
    const s = useFilterStore.getState();
    s.setPlayerCount(4);
    s.toggleComplexityLabel('Heavy');
    s.setMinTime(60);
    s.setMaxTime(90);
    s.resetFilters();
    expect(useFilterStore.getState().hasActiveFilters()).toBe(false);
    expect(useFilterStore.getState().complexityLabels).toEqual(ALL);
  });
});

describe('filterStore keepOnlyFriends (review M9)', () => {
  it('drops removed friends and leaves Players at Any', () => {
    const s = useFilterStore.getState();
    s.togglePlaying('a', ['a', 'b']);
    s.togglePlaying('b', ['a', 'b']);
    expect(useFilterStore.getState().playerCount).toBeNull();
    useFilterStore.getState().keepOnlyFriends(['b']);
    expect(useFilterStore.getState().playingFriends).toEqual(['b']);
    expect(useFilterStore.getState().playerCount).toBeNull();
  });

  it('keeps a Players count set by hand', () => {
    const s = useFilterStore.getState();
    s.togglePlaying('a', ['a']);
    s.setPlayerCount(5);
    useFilterStore.getState().keepOnlyFriends([]);
    expect(useFilterStore.getState().playingFriends).toEqual([]);
    expect(useFilterStore.getState().playerCount).toBe(5);
  });

  it('puts you back in when the only picked friend is removed', () => {
    const s = useFilterStore.getState();
    s.togglePlaying('sam', ['sam']);
    s.togglePlaying(null, ['sam']); // unpick yourself, sam alone is playing
    expect(useFilterStore.getState().meIsPlaying).toBe(false);
    useFilterStore.getState().keepOnlyFriends([]);
    expect(useFilterStore.getState().meIsPlaying).toBe(true);
    expect(useFilterStore.getState().playingFriends).toEqual([]);
  });
});

describe('filterStore persistence (Q5)', () => {
  const saved = async () => JSON.parse((await AsyncStorage.getItem(FILTERS_STORAGE_KEY)) ?? 'null');
  const flush = () => new Promise((r) => setTimeout(r, 0));

  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('saves the filters and restores them on the next launch', async () => {
    const s = useFilterStore.getState();
    s.setPlayerCount(4);
    s.toggleComplexityLabel('Heavy');
    s.setMaxTime(90);
    s.setIncludeExpansions(true);
    s.toggleMechanism('Deck Building');
    await flush();
    expect((await saved())?.state).toMatchObject({ playerCount: 4, maxTime: 90, mechanismFilter: ['Deck Building'] });

    // Next launch: the store starts at defaults, then reads what was saved.
    const raw = await AsyncStorage.getItem(FILTERS_STORAGE_KEY);
    useFilterStore.getState().resetFilters();
    await flush();
    await AsyncStorage.setItem(FILTERS_STORAGE_KEY, raw!);
    await useFilterStore.persist.rehydrate();
    const r = useFilterStore.getState();
    expect(r.playerCount).toBe(4);
    expect(r.complexityLabels).toEqual(['Heavy']);
    expect(r.maxTime).toBe(90);
    expect(r.includeExpansions).toBe(true);
    expect(r.mechanismFilter).toEqual(['Deck Building']);
  });

  it('an older build\'s "Any" play time (240) stays Any, not "up to 4h"; other limits stay', async () => {
    const load = async (maxTime: number, version: number) => {
      await AsyncStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify({ state: { maxTime, minTime: 0 }, version }));
      await useFilterStore.persist.rehydrate();
      return useFilterStore.getState().maxTime;
    };
    expect(await load(240, 1)).toBe(480);
    expect(useFilterStore.getState().hasActiveFilters()).toBe(false);
    expect(await load(180, 1)).toBe(180);
    expect(await load(240, 2)).toBe(240); // saved by this build: a real 4h limit
  });

  it('a saved play time that is not a slider stop falls back, so the slider never says Any while filtering', async () => {
    await AsyncStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify({ state: { minTime: 50, maxTime: 200 }, version: 2 }));
    await useFilterStore.persist.rehydrate();
    expect(useFilterStore.getState().minTime).toBe(0);
    expect(useFilterStore.getState().maxTime).toBe(480);
    await AsyncStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify({ state: { minTime: 360, maxTime: 240 }, version: 2 }));
    await useFilterStore.persist.rehydrate();
    expect(useFilterStore.getState().minTime).toBe(360);
    expect(useFilterStore.getState().maxTime).toBe(240);
  });

  it('falls back to defaults for junk in storage', async () => {
    await AsyncStorage.setItem(
      FILTERS_STORAGE_KEY,
      JSON.stringify({ state: { playerCount: 'four', complexityLabels: ['Spicy'], minTime: 30, mechanismFilter: 7 }, version: 1 })
    );
    await useFilterStore.persist.rehydrate();
    const r = useFilterStore.getState();
    expect(r.playerCount).toBeNull();
    expect(r.complexityLabels).toEqual(ALL);
    expect(r.minTime).toBe(30);
    expect(r.mechanismFilter).toEqual([]);
  });

  it('counts expansions and mechanisms as active filters, and Reset clears them', () => {
    const s = useFilterStore.getState();
    s.setIncludeExpansions(true);
    expect(useFilterStore.getState().hasActiveFilters()).toBe(true);
    s.resetFilters();
    s.toggleMechanism('Dice Rolling');
    expect(useFilterStore.getState().hasActiveFilters()).toBe(true);
    s.resetFilters();
    expect(useFilterStore.getState().hasActiveFilters()).toBe(false);
  });
});

describe('games the poll left out, brought back', () => {
  it('lasts until Players changes or the filters are cleared, and is never saved', () => {
    const s = () => useFilterStore.getState();
    const saved = () => useFilterStore.persist.getOptions().partialize!(s()) as object;
    for (const undo of [() => s().setPlayerCount(5), () => s().resetFilters(), () => s().clearFilters()]) {
      s().setPlayerCount(4);
      s().bringBackPollLeftOut();
      s().setMaxTime(90);
      expect(s().includePollLeftOut).toBe(true);
      expect(saved()).not.toHaveProperty('includePollLeftOut');
      undo();
      expect(s().includePollLeftOut).toBe(false);
    }
  });
});
