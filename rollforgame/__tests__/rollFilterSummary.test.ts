import { rollFilterSummary, type RollFilterValues } from '@/components/RollFilterSummary';
import { ALL_COMPLEXITY, MAX_TIME_ANY } from '@/services/rollFilter';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@miblanchard/react-native-slider', () => ({ Slider: () => null }));

const summary = (over: Partial<RollFilterValues> = {}) =>
  rollFilterSummary({
    who: { meIsPlaying: true, playingFriends: [] },
    playerCount: null,
    playerCountAtLeast: false,
    minTime: 0,
    maxTime: MAX_TIME_ANY,
    complexityLabels: [...ALL_COMPLEXITY],
    includeExpansions: false,
    mechanismFilter: [],
    ...over,
  });

describe('the folded Roll filters in words', () => {
  it('names players, time and weight', () => {
    expect(summary()).toBe('Any players · any length · any weight');
    expect(summary({ playerCount: 3, maxTime: 90 })).toBe('3 players · up to 90 min · any weight');
    expect(summary({ playerCount: 1, minTime: 30, maxTime: 120 })).toBe('1 player · 30 min to 2 hours · any weight');
    expect(summary({ playerCount: 8, playerCountAtLeast: true })).toMatch(/^8 or more players · /);
    expect(summary({ playerCount: 9 })).toMatch(/^9 players · /);
  });

  it('names the picked weights, lightest first', () => {
    expect(summary({ complexityLabels: ['Medium'] })).toMatch(/ · medium weight$/);
    expect(summary({ complexityLabels: ['Heavy', 'Light'] })).toMatch(/ · light or heavy weight$/);
    expect(summary({ complexityLabels: ['Medium', 'Light', 'Medium Light'] })).toMatch(/ · light to medium weight$/);
    expect(summary({ complexityLabels: ['Heavy', 'Light', 'Medium'] })).toMatch(/ · 3 weights$/);
  });

  it("adds who's playing, expansions and mechanisms only when they are set", () => {
    expect(summary({ who: { meIsPlaying: true, playingFriends: ['sam'] } })).toMatch(/^You and sam · any players · /);
    expect(summary({ who: { meIsPlaying: false, playingFriends: ['sam', 'priya'] } })).toMatch(/^Only 2 friends · /);
    expect(summary({ includeExpansions: true, mechanismFilter: ['Trading'] })).toMatch(/ · with expansions · 1 mechanism$/);
  });
});
