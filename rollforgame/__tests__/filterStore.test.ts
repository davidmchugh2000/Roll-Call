import { useFilterStore } from '@/stores/filterStore';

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
