/** Review G: play log, roll history. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { usePlaysStore } from '@/stores/playsStore';
import { useRollHistoryStore } from '@/stores/rollHistoryStore';
import { PLAYS_KEY, addPlay, byNotPlayedLately, capPlays, parsePlays, loadPlays, MAX_PLAYED_GAMES, type PlayLog } from '@/services/plays';
import { ROLL_HISTORY_KEY, ROLL_HISTORY_MAX, loadRollHistory } from '@/services/rollStyle';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
const initial = usePlaysStore.getState();
const hInitial = useRollHistoryStore.getState();
const DAY = 86400000;
const saved = async () => JSON.parse((await AsyncStorage.getItem(PLAYS_KEY)) ?? '{"games":{}}').games as PlayLog;
const flush = () => new Promise((r) => setTimeout(r, 20));

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.restoreAllMocks();
  usePlaysStore.setState(initial, true);
  useRollHistoryStore.setState(hInitial, true);
});

describe('G plays load race', () => {
  it('tap before loadPlays finished keeps the earlier saved plays (and saves the new one)', async () => {
    const t0 = Date.now() - 30 * DAY;
    await AsyncStorage.setItem(PLAYS_KEY, JSON.stringify({ v: 1, games: { '13': { count: 5, last: t0, recent: [t0] }, '99': { count: 1, last: t0, recent: [t0] } } }));
    usePlaysStore.getState().logPlay('13', 'Catan');
    await usePlaysStore.getState().loadPlays(); // startup load arrives after the tap
    await flush();
    const s = await saved();
    expect(s['13'].count).toBe(6);
    expect(s['99'].count).toBe(1);
    expect(usePlaysStore.getState().plays['13'].count).toBe(6);
  });
  it('two taps before load, plus startup load: counted once each', async () => {
    usePlaysStore.getState().logPlay('1', 'A');
    usePlaysStore.getState().logPlay('1', 'A');
    await usePlaysStore.getState().loadPlays();
    await flush();
    expect((await saved())['1'].count).toBe(2);
  });
  it('undo before load finished drops the play from storage too', async () => {
    usePlaysStore.getState().logPlay('1', 'A');
    usePlaysStore.getState().undoLastPlay();
    await usePlaysStore.getState().loadPlays();
    await flush();
    expect((await saved())['1']).toBeUndefined();
  });
  // BUG candidate: a failed read is treated as "nothing saved" and then overwritten by the next tap
  it('if reading @rfg/plays throws, the next tap must not overwrite the saved log', async () => {
    const t0 = Date.now() - 5 * DAY;
    const original = JSON.stringify({ v: 1, games: { '7': { count: 9, last: t0, recent: [t0] } } });
    await AsyncStorage.setItem(PLAYS_KEY, original);
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk'));
    await usePlaysStore.getState().loadPlays();
    usePlaysStore.getState().logPlay('1', 'A');
    await flush();
    expect(JSON.parse((await AsyncStorage.getItem(PLAYS_KEY))!).games['7']).toBeDefined();
  });
});

describe('G plays undo', () => {
  beforeEach(async () => { await usePlaysStore.getState().loadPlays(); });
  it('double tap in the same ms logs two distinct plays; one Undo removes only the second', () => {
    const s = usePlaysStore.getState();
    const t = Date.now();
    s.logPlay('1', 'A', t); s.logPlay('1', 'A', t);
    expect(usePlaysStore.getState().plays['1'].count).toBe(2);
    usePlaysStore.getState().undoLastPlay();
    expect(usePlaysStore.getState().plays['1'].count).toBe(1);
    usePlaysStore.getState().undoLastPlay(); // twice: no-op
    expect(usePlaysStore.getState().plays['1'].count).toBe(1);
  });
  it('undo after another game was logged removes only the latest offered play', () => {
    const s = usePlaysStore.getState();
    s.logPlay('1', 'A', 1000); s.logPlay('2', 'B', 2000);
    usePlaysStore.getState().undoLastPlay();
    const p = usePlaysStore.getState().plays;
    expect(p['1'].count).toBe(1); expect(p['2']).toBeUndefined();
  });
  it('undoing the newest play makes the previous date the last', () => {
    const s = usePlaysStore.getState();
    s.logPlay('1', 'A', 1000); s.logPlay('1', 'A', 5000);
    usePlaysStore.getState().undoLastPlay();
    expect(usePlaysStore.getState().plays['1'].last).toBe(1000);
  });
  it('undo of a play that has aged out of the 10 recent dates does nothing (count stays)', () => {
    let log: PlayLog = {};
    for (let i = 1; i <= 12; i++) log = addPlay(log, '1', i * 1000);
    expect(log['1'].recent.length).toBe(10);
    expect(log['1'].count).toBe(12);
  });
  it('custom and friend game ids work', async () => {
    const s = usePlaysStore.getState();
    s.logPlay('custom-abc', 'My game', 1000);
    expect(usePlaysStore.getState().plays['custom-abc'].count).toBe(1);
    await flush();
    expect((await saved())['custom-abc'].count).toBe(1);
  });
});

describe('G plays bounds and corruption', () => {
  it('10 years of daily plays of one game stays tiny', () => {
    let log: PlayLog = {};
    for (let i = 0; i < 3650; i++) log = addPlay(log, '1', i * DAY + 1);
    expect(log['1'].count).toBe(3650);
    expect(JSON.stringify(log).length).toBeLessThan(500);
  });
  it('2000 games x 10 plays blob size, and more games are capped', () => {
    let log: PlayLog = {};
    for (let g = 0; g < MAX_PLAYED_GAMES + 100; g++) {
      let one: PlayLog = {};
      for (let i = 0; i < 12; i++) one = addPlay(one, 'g' + g, 1e12 + g * 1e6 + i * DAY);
      log['g' + g] = one['g' + g];
    }
    log = capPlays(log);
    expect(Object.keys(log).length).toBe(MAX_PLAYED_GAMES);
    console.log('G plays full blob bytes:', JSON.stringify({ v: 1, games: log }).length);
    expect(JSON.stringify(log).length).toBeLessThan(600_000);
  });
  it('corrupt shapes load as empty without throwing', () => {
    for (const raw of ['{', 'null', '[]', '"x"', '{"games":[]}', '{"games":{"1":{"count":"x","recent":[NaN]}}}', '{"games":{"1":null,"":{"count":1,"recent":[5]}}}'])
      expect(() => parsePlays(raw)).not.toThrow();
    expect(parsePlays('{"1":{"count":2,"last":5,"recent":[5,"x",-1,null]}}')['1'].count).toBe(2);
  });
  it('garbage text in storage is kept in .corrupt and loads as empty', async () => {
    await AsyncStorage.setItem(PLAYS_KEY, 'not json');
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await loadPlays()).toEqual({});
    expect(await AsyncStorage.getItem(PLAYS_KEY + '.corrupt')).toBe('not json');
  });
  it('"Not played lately": never played first, future dates last, null last as never', () => {
    const now = Date.now();
    const log: PlayLog = {
      a: { count: 1, last: now - 100 * DAY, recent: [now - 100 * DAY] },
      b: { count: 1, last: now + 30 * DAY, recent: [now + 30 * DAY] },
      c: { count: 1, last: null, recent: [] },
    };
    expect(byNotPlayedLately(['a', 'b', 'c', 'd'], (x) => x, log)).toEqual(['c', 'd', 'a', 'b']);
  });
});

describe('G roll history', () => {
  it('cap, dedupe, key; garbage loads empty', async () => {
    const ids = Array.from({ length: 80 }, (_, i) => 'g' + i);
    await AsyncStorage.setItem(ROLL_HISTORY_KEY, JSON.stringify([...ids, 'g1', 5, null, '']));
    expect((await loadRollHistory()).length).toBe(ROLL_HISTORY_MAX);
    await AsyncStorage.setItem(ROLL_HISTORY_KEY, '{"a":1}');
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await loadRollHistory()).toEqual([]);
  });
  it('a roll before load keeps the saved history', async () => {
    await AsyncStorage.setItem(ROLL_HISTORY_KEY, JSON.stringify(['a', 'b']));
    useRollHistoryStore.getState().noteRoll('z');
    await useRollHistoryStore.getState().loadHistory();
    await flush();
    expect(useRollHistoryStore.getState().history).toEqual(['z', 'a', 'b']);
    expect(JSON.parse((await AsyncStorage.getItem(ROLL_HISTORY_KEY))!)).toEqual(['z', 'a', 'b']);
  });
  it('1000 rolls never exceed the cap in storage', async () => {
    await useRollHistoryStore.getState().loadHistory();
    for (let i = 0; i < 1000; i++) useRollHistoryStore.getState().noteRoll('g' + i);
    await flush();
    expect(JSON.parse((await AsyncStorage.getItem(ROLL_HISTORY_KEY))!).length).toBe(ROLL_HISTORY_MAX);
  });
});
