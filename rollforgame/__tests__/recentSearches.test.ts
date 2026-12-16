import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  MAX_RECENT,
  RECENT_SEARCHES_KEY,
  addRecent,
  loadRecentSearches,
  ownersIndex,
  ownershipBadge,
  saveRecentSearches,
} from '@/services/recentSearches';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

describe('addRecent', () => {
  it('puts the newest first and drops an earlier copy, ignoring case and spaces', () => {
    expect(addRecent([], ' catan ')).toEqual(['catan']);
    expect(addRecent(['azul', 'Catan'], 'catan')).toEqual(['catan', 'azul']);
    expect(addRecent(['ticket  to ride'], 'Ticket to Ride')).toEqual(['Ticket to Ride']);
  });

  it('keeps five and ignores an empty query', () => {
    const list = ['a', 'b', 'c', 'd', 'e'];
    expect(addRecent(list, 'f')).toEqual(['f', 'a', 'b', 'c', 'd']);
    expect(addRecent(list, '   ')).toBe(list);
    expect(MAX_RECENT).toBe(5);
  });
});

describe('saved recent searches', () => {
  beforeEach(() => AsyncStorage.clear());

  it('round-trips, and clearing removes the key', async () => {
    await saveRecentSearches(['catan', 'azul']);
    expect(await loadRecentSearches()).toEqual(['catan', 'azul']);
    await saveRecentSearches([]);
    expect(await AsyncStorage.getItem(RECENT_SEARCHES_KEY)).toBeNull();
    expect(await loadRecentSearches()).toEqual([]);
  });

  it('survives junk', async () => {
    await AsyncStorage.setItem(RECENT_SEARCHES_KEY, '{not json');
    expect(await loadRecentSearches()).toEqual([]);
    await AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(['ok', 3, '', null, 'b', 'c', 'd', 'e', 'f']));
    expect(await loadRecentSearches()).toEqual(['ok', 'b', 'c', 'd', 'e']);
  });
});

describe('ownershipBadge', () => {
  const owners = ownersIndex([
    { username: 'sam', games: [{ bggId: '1' }, { bggId: '2' }, { bggId: '2' }] },
    { username: 'alex', games: [{ bggId: '2' }] },
    { username: 'priya', games: [{ bggId: '2' }] },
  ]);

  it('says Owned before any friend', () => {
    expect(ownershipBadge('1', new Set(['1']), owners)).toBe('Owned');
  });

  it('names one friend, or the first plus a count', () => {
    expect(ownershipBadge('1', new Set(), owners)).toBe('sam has it');
    expect(ownershipBadge('2', new Set(), owners)).toBe('sam +2 have it');
    expect(ownershipBadge('3', new Set(), owners)).toBeNull();
  });
});
