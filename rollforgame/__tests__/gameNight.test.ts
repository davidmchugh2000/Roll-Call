import {
  buildRollPool,
  gamesOfPlayers,
  playerCountFit,
  playerCountFitLabel,
  playerCountForPeople,
  type RollPoolOptions,
} from '@/services/rollFilter';
import { afterTogglePlaying, restoreFilters, useFilterStore } from '@/stores/filterStore';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const anyOpts: RollPoolOptions = {
  playerCount: null,
  complexityLabels: ['Light', 'Medium Light', 'Medium', 'Medium Heavy', 'Heavy'],
  minTime: 0,
  maxTime: 240,
  notRecommendedThreshold: null,
  includeExpansions: false,
  mechanismFilter: [],
};

const mine = [game('1'), game('2')];
const friends = [
  { username: 'ann', games: [game('2', { source: 'friend', friendUsername: 'ann' }), game('3', { source: 'friend', friendUsername: 'ann' })] },
  { username: 'bob', games: [game('3', { source: 'friend', friendUsername: 'bob' }), game('4', { source: 'friend', friendUsername: 'bob' })] },
];
const poolIds = (who: { meIsPlaying: boolean; playingFriends: string[] }) => {
  const p = gamesOfPlayers(mine, friends, who);
  return buildRollPool(p.ownGames, p.friendGames, {}, anyOpts).map((g) => g.bggId).sort();
};

describe('Game Night pool (B1)', () => {
  it('is just your games by default', () => {
    expect(poolIds({ meIsPlaying: true, playingFriends: [] })).toEqual(['1', '2']);
  });

  it('adds picked friends, each game once', () => {
    expect(poolIds({ meIsPlaying: true, playingFriends: ['ann', 'bob'] })).toEqual(['1', '2', '3', '4']);
  });

  it('leaves your games out when you are not playing', () => {
    expect(poolIds({ meIsPlaying: false, playingFriends: ['bob'] })).toEqual(['3', '4']);
    expect(poolIds({ meIsPlaying: false, playingFriends: ['ann', 'bob'] })).toEqual(['2', '3', '4']);
  });

  it('ignores removed friends and falls back to you when nobody valid is picked', () => {
    expect(poolIds({ meIsPlaying: true, playingFriends: ['gone'] })).toEqual(['1', '2']);
    expect(poolIds({ meIsPlaying: false, playingFriends: ['gone'] })).toEqual(['1', '2']);
  });
});

describe('Who\'s playing sets Players (B1)', () => {
  it('counts the people picked, you included; just you means Any', () => {
    expect(playerCountForPeople({ meIsPlaying: true, playingFriends: [] })).toBeNull();
    expect(playerCountForPeople({ meIsPlaying: true, playingFriends: ['a'] })).toBe(2);
    expect(playerCountForPeople({ meIsPlaying: false, playingFriends: ['a'] })).toBe(1);
    expect(playerCountForPeople({ meIsPlaying: true, playingFriends: ['a', 'b', 'c'] })).toBe(4);
  });

  const base = { meIsPlaying: true, playingFriends: [] as string[], playerCount: null, playerCountManual: false };
  const names = ['ann', 'bob'];

  it('toggling people never changes Players (it stays Any)', () => {
    let s = { ...base, ...afterTogglePlaying(base, 'ann', names) };
    expect(s).toMatchObject({ playingFriends: ['ann'], playerCount: null });
    s = { ...s, ...afterTogglePlaying(s, 'bob', names) };
    s = { ...s, ...afterTogglePlaying(s, null, names) };
    expect(s).toMatchObject({ meIsPlaying: false, playingFriends: ['ann', 'bob'], playerCount: null });
    expect(afterTogglePlaying(s, 'ann', names)).not.toHaveProperty('playerCount');
  });

  it('keeps at least one person, and drops removed friends', () => {
    expect(afterTogglePlaying(base, null, names)).toMatchObject({ meIsPlaying: true, playingFriends: [] });
    const stale = { ...base, playingFriends: ['gone'] };
    expect(afterTogglePlaying(stale, 'ann', names)).toMatchObject({ playingFriends: ['ann'] });
    expect(afterTogglePlaying(base, 'stranger', names).playingFriends).toEqual([]);
  });

  it('on update, a count Who\'s playing set earlier goes back to Any; a hand-picked one stays', () => {
    expect(restoreFilters({ playerCount: 2, playerCountManual: false }).playerCount).toBeNull();
    expect(restoreFilters({ playerCount: 4, playerCountManual: true }).playerCount).toBe(4);
    expect(restoreFilters({ playerCount: 3 }).playerCount).toBe(3);
  });

  it('in the store: Players stays as set whoever is playing', () => {
    const s = useFilterStore.getState();
    s.resetFilters();
    s.togglePlaying('ann', names);
    expect(useFilterStore.getState().playerCount).toBeNull();
    s.setPlayerCount(5);
    s.togglePlaying('bob', names);
    expect(useFilterStore.getState().playerCount).toBe(5);
    s.keepOnlyFriends(['ann']);
    expect(useFilterStore.getState()).toMatchObject({ playingFriends: ['ann'], playerCount: 5 });
    s.setPlayerCount(null);
    s.togglePlaying('bob', names);
    expect(useFilterStore.getState().playerCount).toBeNull();
    expect(useFilterStore.getState().hasActiveFilters()).toBe(true);
    s.resetFilters();
    expect(useFilterStore.getState()).toMatchObject({ meIsPlaying: true, playingFriends: [], playerCount: null });
  });
});

describe('player-count fit hint (B1)', () => {
  const polled = game('1', {
    playerPollData: [
      { numPlayers: '2', best: 2, recommended: 10, notRecommended: 3 },
      { numPlayers: '4', best: 20, recommended: 8, notRecommended: 1 },
      { numPlayers: '5', best: 0, recommended: 2, notRecommended: 12 },
      { numPlayers: '5+', best: 0, recommended: 0, notRecommended: 30 },
      { numPlayers: '3', best: 1, recommended: 1, notRecommended: 1 },
    ],
  });

  it('reads best / ok / poor from the poll', () => {
    expect(playerCountFit(polled, 4)).toBe('best');
    expect(playerCountFit(polled, 2)).toBe('ok');
    expect(playerCountFit(polled, 5)).toBe('poor');
    expect(playerCountFitLabel('best', 4)).toBe('Best with 4');
    expect(playerCountFitLabel('ok', 2)).toBe('OK with 2');
  });

  it('says nothing without a count, a poll entry, or enough votes', () => {
    expect(playerCountFit(polled, null)).toBeNull();
    expect(playerCountFit(polled, 3)).toBeNull();
    expect(playerCountFit(polled, 1)).toBeNull();
    expect(playerCountFit(game('9', { source: 'friend' }), 4)).toBeNull();
  });

  it('uses the N+ entry when there is no exact one', () => {
    expect(playerCountFit(polled, 6)).toBeNull();
    const plus = game('2', { playerPollData: [{ numPlayers: '6+', best: 0, recommended: 1, notRecommended: 20 }] });
    expect(playerCountFit(plus, 6)).toBe('poor');
  });
});

describe('Who\'s playing is saved with the filters (B1)', () => {
  it('restores the picked people and the manual flag', async () => {
    const AsyncStorage = require('@react-native-async-storage/async-storage');
    const { FILTERS_STORAGE_KEY } = require('@/stores/filterStore');
    await AsyncStorage.setItem(
      FILTERS_STORAGE_KEY,
      JSON.stringify({ state: { meIsPlaying: false, playingFriends: ['ann'], playerCount: 1, playerCountManual: true }, version: 1 })
    );
    await useFilterStore.persist.rehydrate();
    expect(useFilterStore.getState()).toMatchObject({ meIsPlaying: false, playingFriends: ['ann'], playerCount: 1, playerCountManual: true });
    await AsyncStorage.setItem(FILTERS_STORAGE_KEY, JSON.stringify({ state: { playingFriends: 'ann' }, version: 1 }));
    await useFilterStore.persist.rehydrate();
    expect(useFilterStore.getState()).toMatchObject({ meIsPlaying: true, playingFriends: [], playerCountManual: false });
  });
});
