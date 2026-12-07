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
    expect(s.maxTime).toBe(240);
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

