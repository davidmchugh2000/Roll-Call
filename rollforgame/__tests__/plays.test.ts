import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  MAX_PLAYED_GAMES,
  MAX_RECENT_PLAYS,
  PLAYS_KEY,
  addPlay,
  byNotPlayedLately,
  capPlays,
  daysAgoText,
  daysBetween,
  daysSincePlayed,
  loadPlays,
  parsePlays,
  playSummary,
  playTimeOn,
  removePlay,
  savePlays,
  type PlayLog,
} from '@/services/plays';
import { rollWeight } from '@/services/rollStyle';
import { usePlaysStore } from '@/stores/playsStore';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const DAY = 86400000;
const NOW = new Date(2026, 11, 7, 20, 0).getTime();

describe('play log (B3)', () => {
  it('counts plays and keeps the last date and a capped list of recent ones', () => {
    let log: PlayLog = {};
    for (let i = 0; i < MAX_RECENT_PLAYS + 3; i++) log = addPlay(log, '13', NOW - (20 - i) * DAY);
    const e = log['13'];
    expect(e.count).toBe(MAX_RECENT_PLAYS + 3);
    expect(e.recent).toHaveLength(MAX_RECENT_PLAYS);
    expect(e.last).toBe(NOW - (20 - (MAX_RECENT_PLAYS + 2)) * DAY);
    expect(e.recent[0]).toBe(e.last);
  });

  it('an older date logged later does not move "last" back', () => {
    const log = addPlay(addPlay({}, '1', NOW), '1', NOW - 5 * DAY);
    expect(log['1']).toEqual({ count: 2, last: NOW, recent: [NOW, NOW - 5 * DAY] });
  });

  it('an older date logged later leaves the sort and the roll style as they were', () => {
    const log = addPlay(addPlay({}, 'a', NOW - 2 * DAY), 'b', NOW - 5 * DAY);
    const later = addPlay(log, 'a', NOW - 30 * DAY);
    expect(byNotPlayedLately(['a', 'b'], (x) => x, later)).toEqual(['b', 'a']);
    expect(daysSincePlayed(later, 'a', NOW)).toBe(2);
    const weight = (plays: PlayLog) => rollWeight('unplayed', { plays, myRatings: new Map(), history: [], now: NOW })!(game('a'));
    expect(weight(later)).toBe(weight(log));
    // A game only played long ago gets that date.
    expect(daysSincePlayed(addPlay({}, 'c', NOW - 30 * DAY), 'c', NOW)).toBe(30);
  });

  it('picks a time on the day asked for, never in the future', () => {
    const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m, d, h, min).getTime();
    const early = at(2026, 11, 7, 0, 20);
    expect(playTimeOn(new Date(2026, 11, 7), early)).toBe(early);
    expect(playTimeOn(new Date(2026, 11, 8), early)).toBe(early);
    const yesterday = playTimeOn(new Date(2026, 11, 6), early);
    expect(new Date(yesterday).toDateString()).toBe(new Date(2026, 11, 6).toDateString());
    expect(daysBetween(yesterday, early)).toBe(1);
    // The days the clocks change, in either half of the world.
    for (const [m, d] of [[2, 8], [2, 29], [9, 4], [9, 25], [10, 1]]) {
      const day = new Date(2026, m, d);
      expect(new Date(playTimeOn(day, NOW)).toDateString()).toBe(day.toDateString());
    }
    // Two plays logged for one day are two plays.
    expect(playTimeOn(new Date(2026, 11, 6), early + 5000)).not.toBe(yesterday);
  });

  it('undo takes back exactly that play', () => {
    const one = addPlay({}, '1', NOW - 3 * DAY);
    const two = addPlay(one, '1', NOW);
    expect(removePlay(two, '1', NOW)).toEqual(one);
    expect(removePlay(one, '1', NOW - 3 * DAY)).toEqual({});
    expect(removePlay(two, '1', 12345)).toBe(two);
    expect(removePlay(two, 'nope', NOW)).toBe(two);
  });

  it('keeps the most recently played games past the cap', () => {
    let log: PlayLog = {};
    for (let i = 0; i < 5; i++) log = addPlay(log, String(i), NOW - (10 - i) * DAY);
    expect(Object.keys(capPlays(log, 3)).sort()).toEqual(['2', '3', '4']);
    expect(MAX_PLAYED_GAMES).toBeLessThanOrEqual(1000);
  });

  it('reads saved data safely: v1, a bare map, junk and bad entries', () => {
    const entry = { count: 2, last: NOW, recent: [NOW - DAY, NOW] };
    expect(parsePlays(JSON.stringify({ v: 1, games: { '1': entry } }))).toEqual({
      '1': { count: 2, last: NOW, recent: [NOW, NOW - DAY] },
    });
    expect(parsePlays(JSON.stringify({ '1': entry }))['1'].count).toBe(2);
    expect(parsePlays('not json')).toEqual({});
    expect(parsePlays(null)).toEqual({});
    expect(parsePlays('[1,2]')).toEqual({});
    expect(
      parsePlays(JSON.stringify({ v: 1, games: { a: { count: 'x' }, b: null, c: { count: 0, recent: [] }, d: { count: 3 } } }))
    ).toEqual({ d: { count: 3, last: null, recent: [] } });
    // A count lower than the dates it has is raised to match.
    expect(parsePlays(JSON.stringify({ games: { e: { count: 1, recent: [NOW, NOW - DAY] } } }))['e'].count).toBe(2);
  });

  it('says how long ago in calendar days', () => {
    expect(daysBetween(NOW - 60000, NOW)).toBe(0);
    expect(daysBetween(new Date(2026, 11, 6, 23, 59).getTime(), new Date(2026, 11, 7, 0, 1).getTime())).toBe(1);
    expect(daysAgoText(0)).toBe('today');
    expect(daysAgoText(1)).toBe('yesterday');
    expect(daysAgoText(12)).toBe('12 days ago');
    expect(daysAgoText(90)).toBe('3 months ago');
    expect(daysAgoText(400)).toBe('a year ago');
    expect(daysAgoText(800)).toBe('2 years ago');
  });

  it('sums up the plays for the game page', () => {
    expect(playSummary(undefined, NOW)).toBe('Not played yet');
    expect(playSummary({ count: 1, last: NOW - DAY, recent: [] }, NOW)).toBe('Played once · yesterday');
    expect(playSummary({ count: 2, last: NOW, recent: [] }, NOW)).toBe('Played twice · last today');
    expect(playSummary({ count: 3, last: NOW - 12 * DAY, recent: [] }, NOW)).toBe('Played 3 times · last 12 days ago');
    expect(playSummary({ count: 3, last: null, recent: [] }, NOW)).toBe('Played 3 times');
  });

  it('sorts never played first, then longest since played, keeping order among equals', () => {
    const log = addPlay(addPlay({}, 'b', NOW - 2 * DAY), 'd', NOW - 30 * DAY);
    expect(byNotPlayedLately(['a', 'b', 'c', 'd'], (x) => x, log)).toEqual(['a', 'c', 'd', 'b']);
    expect(daysSincePlayed(log, 'd', NOW)).toBe(30);
    expect(daysSincePlayed(log, 'a', NOW)).toBeNull();
  });

  it('saves under @rfg/plays and loads it back', async () => {
    const log = addPlay({}, '13', NOW);
    await savePlays(log);
    expect(JSON.parse((await AsyncStorage.getItem(PLAYS_KEY))!)).toEqual({ v: 1, games: log });
    expect(await loadPlays()).toEqual(log);
  });
});

describe('plays store (B3)', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    usePlaysStore.setState({ plays: {}, loaded: false, loadFailed: false, lastLogged: null });
  });

  it('logs a play, offers Undo, and Undo takes it back (also on disk)', async () => {
    const at = usePlaysStore.getState().logPlay('13', 'Catan', NOW);
    expect(usePlaysStore.getState().plays['13'].count).toBe(1);
    expect(usePlaysStore.getState().lastLogged).toEqual({ id: '13', title: 'Catan', at });
    usePlaysStore.getState().undoLastPlay();
    expect(usePlaysStore.getState().plays['13']).toBeUndefined();
    expect(usePlaysStore.getState().lastLogged).toBeNull();
    await Promise.resolve();
    expect(await loadPlays()).toEqual({});
  });

  it('undoing an earlier day puts back a full list of dates exactly', async () => {
    await usePlaysStore.getState().loadPlays();
    for (let i = 0; i < 12; i++) usePlaysStore.getState().logPlay('1', 'A', NOW - i * DAY);
    const before = usePlaysStore.getState().plays;
    for (const day of [NOW - 40 * DAY, NOW - 2.5 * DAY]) {
      usePlaysStore.getState().logPlay('1', 'A', day);
      expect(usePlaysStore.getState().plays['1']).toMatchObject({ count: 13, last: NOW });
      usePlaysStore.getState().undoLastPlay();
      expect(usePlaysStore.getState().plays).toEqual(before);
    }
    await Promise.resolve();
    expect(await loadPlays()).toEqual(before);
  });

  it('moving a play to another day counts it once and offers Undo for the new day', () => {
    const s = usePlaysStore.getState();
    s.logPlay('1', 'A', NOW - 9 * DAY);
    s.logPlay('1', 'A', NOW);
    // The offer can time out while the day is being picked.
    const play = usePlaysStore.getState().lastLogged!;
    s.dismissUndo();
    s.movePlay(play, NOW - 3 * DAY);
    expect(usePlaysStore.getState().plays['1']).toEqual({ count: 2, last: NOW - 3 * DAY, recent: [NOW - 3 * DAY, NOW - 9 * DAY] });
    expect(usePlaysStore.getState().lastLogged).toEqual({ ...play, at: NOW - 3 * DAY });
    s.undoLastPlay();
    expect(usePlaysStore.getState().plays['1']).toEqual({ count: 1, last: NOW - 9 * DAY, recent: [NOW - 9 * DAY] });
  });

  it('two taps in the same millisecond are two plays, and Undo takes back only the second', () => {
    const s = usePlaysStore.getState();
    s.logPlay('1', 'A', NOW);
    s.logPlay('1', 'A', NOW);
    expect(usePlaysStore.getState().plays['1'].count).toBe(2);
    usePlaysStore.getState().undoLastPlay();
    expect(usePlaysStore.getState().plays['1'].count).toBe(1);
  });

  it('loading keeps a play logged before the saved log was read', async () => {
    await savePlays(addPlay({}, '1', NOW - DAY));
    usePlaysStore.getState().logPlay('2', 'B', NOW);
    await usePlaysStore.getState().loadPlays();
    const { plays, loaded } = usePlaysStore.getState();
    expect(loaded).toBe(true);
    expect(Object.keys(plays).sort()).toEqual(['1', '2']);
  });

  it('a log that keeps failing to read is never written over; plays wait in memory (M22)', async () => {
    const original = JSON.stringify({ v: 1, games: addPlay({}, '7', NOW - DAY) });
    await AsyncStorage.setItem(PLAYS_KEY, original);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const realGet = (AsyncStorage.getItem as jest.Mock).getMockImplementation()!;
    let failing = true;
    const read = jest
      .spyOn(AsyncStorage, 'getItem')
      .mockImplementation((...args: Parameters<typeof realGet>) => (failing ? Promise.reject(new Error('disk')) : realGet(...args)));
    const setItem = jest.spyOn(AsyncStorage, 'setItem');
    setItem.mockClear();
    await usePlaysStore.getState().loadPlays();
    expect(usePlaysStore.getState().loadFailed).toBe(true);
    usePlaysStore.getState().logPlay('1', 'A', NOW);
    usePlaysStore.getState().logPlay('2', 'B', NOW);
    await new Promise((r) => setTimeout(r, 10));
    expect(setItem).not.toHaveBeenCalled();
    expect(usePlaysStore.getState().plays['1'].count).toBe(1);

    failing = false;
    usePlaysStore.getState().logPlay('3', 'C', NOW);
    await new Promise((r) => setTimeout(r, 10));
    const saved = JSON.parse((await AsyncStorage.getItem(PLAYS_KEY))!).games;
    expect(Object.keys(saved).sort()).toEqual(['1', '2', '3', '7']);
    expect(usePlaysStore.getState().loadFailed).toBe(false);
    read.mockImplementation(realGet);
    warn.mockRestore();
  });

  it('a reset (Delete all my data) during the startup read is not undone by it', async () => {
    await savePlays(addPlay({}, '7', NOW - DAY));
    usePlaysStore.getState().logPlay('1', 'A', NOW); // starts a read that would merge and save
    usePlaysStore.getState().resetPlays();
    await AsyncStorage.removeItem(PLAYS_KEY);
    await new Promise((r) => setTimeout(r, 10));
    expect(await AsyncStorage.getItem(PLAYS_KEY)).toBeNull();
    expect(usePlaysStore.getState().plays).toEqual({});
    usePlaysStore.getState().logPlay('2', 'B', NOW);
    await new Promise((r) => setTimeout(r, 10));
    expect(Object.keys(await loadPlays())).toEqual(['2']);
  });
});
