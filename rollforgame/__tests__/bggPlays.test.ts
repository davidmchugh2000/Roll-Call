/** Plays read from BGG: the answer, the pages, adding them to the phone's plays, and when they are read. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as bggApi from '@/services/bggApi';
import { BGG_PLAYS_KEY, combinePlays, dayOfTime, MAX_PLAY_PAGES, noonOf, parseBggPlays, parseDay, playRows, type PlayDays } from '@/services/bggPlays';
import { startNewDataEpoch } from '@/services/dataEpoch';
import { addPlay, byNotPlayedLately, daysSincePlayed, PLAYS_KEY, type PlayEntry, type PlayLog } from '@/services/plays';
import { parsePlaysPage, type PlaysPage } from '@/services/xmlParser';
import { makeCopy, readCopy, restoreCopy } from '@/stores/backup';
import { resetBggPlays, useBggPlaysStore } from '@/stores/bggPlaysStore';
import { deleteAllMyData } from '@/stores/deleteAllData';
import { usePlaysStore } from '@/stores/playsStore';
import { useSettingsStore } from '@/stores/settingsStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const DAY = 86400000;
const NOW = new Date(2026, 11, 29, 9, 0).getTime();
const TODAY = dayOfTime(NOW);
const text = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);

/** One <play> as BGG documents it. */
const play = (id: number, date: string, gameId: string) =>
  `<play id="${id}" date="${date}" quantity="1" length="0" incomplete="0" nowinstats="0" location="">
     <item name="Some game" objecttype="thing" objectid="${gameId}"><subtypes><subtype value="boardgame"/></subtypes></item>
     <players><player username="" userid="0" name="Ann" score="" new="0" rating="0" win="1"/></players>
   </play>`;
const answer = (plays: string[], total = plays.length) =>
  `<?xml version="1.0" encoding="utf-8"?><plays username="me" userid="1" total="${total}" page="1" termsofuse="x">${plays.join('')}</plays>`;

describe('a page of plays', () => {
  it('is read with its date, quantity, flags and game', () => {
    const page = parsePlaysPage(
      `<plays username="me" userid="1" total="3" page="1">
         <play id="9" date="2026-12-05" quantity="2" length="0" incomplete="0" nowinstats="1" location="Home"><item name="Catan" objecttype="thing" objectid="13"/></play>
         <play id="8" date="0000-00-00" quantity="x" incomplete="1"><item name="B" objecttype="thing" objectid="14"/></play>
         <play id="7" date="2026-12-01" quantity="1"><item name="C" objecttype="family" objectid="15"/></play>
       </plays>`
    );
    expect(page).toEqual({
      total: 3,
      plays: [
        { id: '9', date: '2026-12-05', quantity: 2, incomplete: false, gameId: '13' },
        { id: '8', date: '0000-00-00', quantity: 1, incomplete: true, gameId: '14' },
        { id: '7', date: '2026-12-01', quantity: 1, incomplete: false, gameId: '' },
      ],
    });
  });

  it('with one play or none is still a page; anything else is not', () => {
    expect(parsePlaysPage(answer([play(1, '2026-12-05', '13')]))!.plays).toHaveLength(1);
    expect(parsePlaysPage(answer([]))).toEqual({ total: 0, plays: [] });
    expect(parsePlaysPage("<div class='messagebox error'>Invalid object or user</div>")).toBeNull();
    expect(parsePlaysPage('<items/>')).toBeNull();
  });

  it('asks BGG with GET only, for that username, page and first day', async () => {
    const spy = jest.spyOn(global, 'fetch').mockResolvedValue({ status: 200, text: async () => answer([]) } as Response);
    await bggApi.fetchPlaysPage('a b', 2, { mindate: '2026-11-01' });
    expect(spy.mock.calls[0][0]).toBe('https://boardgamegeek.com/xmlapi2/plays?username=a%20b&mindate=2026-11-01&page=2');
    expect(spy.mock.calls[0][1]?.method ?? 'GET').toBe('GET');
    spy.mockResolvedValue({ status: 200, text: async () => "<div class='messagebox error'>Invalid object or user</div>" } as Response);
    await expect(bggApi.fetchPlaysPage('a b', 1)).rejects.toThrow(/no list of plays/);
    spy.mockRestore();
  });

  it('dates are calendar days, whatever the time zone', () => {
    expect(noonOf(parseDay('2026-12-05'))).toBe(new Date(2026, 11, 5, 12).getTime());
    expect(dayOfTime(new Date(2026, 11, 5, 0, 1).getTime())).toBe(parseDay('2026-12-05'));
    expect(dayOfTime(new Date(2026, 11, 5, 23, 59).getTime())).toBe(parseDay('2026-12-05'));
    expect([parseDay('0000-00-00'), parseDay(''), parseDay('1900-01-01')]).toEqual([0, 0, 0]);
  });
});

describe('plays in both places', () => {
  /** A phone log with one play per day given (days ago). */
  const phone = (...daysAgo: number[]): PlayEntry | undefined =>
    daysAgo.reduce<PlayLog>((log, d, i) => addPlay(log, 'x', NOW - d * DAY + i), {}).x;
  const bgg = (...days: [ago: number, n: number][]): PlayDays => days.map(([ago, n]) => [TODAY - ago, n]);
  const count = (p: PlayEntry | undefined, b: PlayDays) => combinePlays(p ? { x: p } : {}, { x: b }, TODAY).x.count;
  const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

  it.each<[string, PlayEntry | undefined, PlayDays, number]>([
    ['only on BGG', undefined, bgg([3, 2], [9, 1]), 3],
    ['the same day in both', phone(3), bgg([3, 1]), 1],
    ['more on BGG that day', phone(3), bgg([3, 3]), 3],
    ['more on the phone that day', phone(3, 3), bgg([3, 1]), 2],
    ['different days', phone(3, 5), bgg([4, 1]), 3],
    ['a BGG play without a date', phone(3), [[0, 1]], 2],
    ['the phone counts more than it has dates for, all on BGG', phone(...range(1, 15)), bgg(...range(1, 15).map((d): [number, number] => [d, 1])), 15],
    ['and BGG knows older ones too', phone(...range(1, 15)), bgg(...range(1, 40).map((d): [number, number] => [d, 1])), 40],
    ['many plays on one day', phone(...Array(14).fill(2)), bgg([2, 14]), 14],
    ['undated phone plays and different old BGG plays', phone(...range(1, 12)), bgg([50, 1]), 12],
  ])('count once: %s', (_what, p, b, total) => {
    expect(count(p, b)).toBe(total);
  });

  it('are never fewer than either place has, or more than both together, and the list never exceeds the count', () => {
    let seed = 11;
    const random = (n: number) => (seed = (seed * 16807) % 2147483647) % n;
    for (let run = 0; run < 400; run++) {
      const p = phone(...Array.from({ length: random(25) }, () => random(30)));
      const b = bgg(...[...new Set(Array.from({ length: 1 + random(15) }, () => random(30)))].map((d): [number, number] => [d, 1 + random(3)]));
      const onBgg = b.reduce((n, [, q]) => n + q, 0);
      const total = count(p, b);
      expect(total).toBeGreaterThanOrEqual(Math.max(p?.count ?? 0, onBgg));
      expect(total).toBeLessThanOrEqual((p?.count ?? 0) + onBgg);
      expect(playRows(p, b, TODAY).reduce((n, r) => n + r.times, 0)).toBeLessThanOrEqual(total);
    }
  });

  it('give the latest date of both, and a date to come on BGG gives none', () => {
    const times = combinePlays({ a: phone(20)!, b: phone(2)! }, { a: bgg([4, 1]), b: bgg([9, 1]), c: bgg([-400, 1]), d: bgg([30, 1]) }, TODAY);
    expect(['a', 'b', 'c', 'd'].map((id) => daysSincePlayed(times, id, NOW))).toEqual([4, 2, null, 30]);
    expect(times.c).toEqual({ count: 1, last: null });
    expect(byNotPlayedLately(['b', 'a', 'd', 'new'], (x) => x, times)).toEqual(['new', 'd', 'a', 'b']);
  });

  it('list the phone plays, and what BGG has beyond them', () => {
    const rows = playRows(phone(3, 8), bgg([3, 3], [5, 1], [8, 1]), TODAY);
    // Noon stands for a BGG play, the phone's were at nine.
    expect(rows.map((r) => [TODAY - dayOfTime(r.at), r.times, r.bgg])).toEqual([
      [3, 2, true],
      [3, 1, false],
      [5, 1, true],
      [8, 1, false],
    ]);
  });
});

describe('reading plays from BGG', () => {
  type Row = PlaysPage['plays'][number];
  let onBgg: Row[] = [];
  let calls: { user: string; page: number; mindate?: string }[] = [];
  let fail = false;
  let clock = NOW;
  const row = (id: number, daysAgo: number, gameId: string, more: Partial<Row> = {}): Row => ({
    id: String(id), date: text(TODAY - daysAgo), quantity: 1, incomplete: false, gameId, ...more,
  });
  const store = () => useBggPlaysStore.getState();
  const settings = (bggUsername: string, useBggPlays = true) => useSettingsStore.setState({ bggUsername, useBggPlays, loaded: true });
  const total = (id: string) => (store().saved?.games[id] ?? []).reduce((n, [, q]) => n + q, 0);

  beforeEach(async () => {
    await AsyncStorage.clear();
    resetBggPlays();
    useBggPlaysStore.setState({ loaded: false });
    usePlaysStore.getState().resetPlays();
    settings('Me');
    onBgg = [];
    calls = [];
    fail = false;
    clock = NOW;
    jest.spyOn(Date, 'now').mockImplementation(() => clock);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    jest.spyOn(bggApi, 'fetchPlaysPage').mockImplementation(async (user, page, { mindate } = {}) => {
      calls.push({ user, page, mindate });
      if (fail) throw new Error('down');
      const all = onBgg.filter((p) => !mindate || p.date >= mindate).sort((a, b) => (a.date < b.date ? 1 : -1));
      return { total: all.length, plays: all.slice((page - 1) * 100, page * 100) };
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it('reads every page the first time, then only recent days, once a day', async () => {
    onBgg = Array.from({ length: 250 }, (_, i) => row(i, i, i % 2 ? '13' : '14'));
    await store().refresh();
    expect(calls.map((c) => c.page)).toEqual([1, 2, 3]);
    expect(calls[0]).toEqual({ user: 'me', page: 1, mindate: undefined });
    expect(total('13') + total('14')).toBe(250);

    clock += 3600000;
    await store().refresh();
    expect(calls).toHaveLength(3);

    clock += DAY;
    onBgg.push(row(900, -1, '13'));
    await store().refresh();
    expect(calls.slice(3)).toEqual([{ user: 'me', page: 1, mindate: text(TODAY - 30) }]);
    expect(total('13')).toBe(126);
    // Saved, and small: about ten characters for each day.
    const raw = (await AsyncStorage.getItem(BGG_PLAYS_KEY))!;
    expect(parseBggPlays(raw)).toEqual(store().saved);
    expect(raw.length).toBeLessThan(250 * 12);
  });

  it('carries edits and deletions over, without touching plays logged on the phone', async () => {
    usePlaysStore.getState().logPlay('13', 'Catan', NOW - 2 * DAY);
    const mine = usePlaysStore.getState().plays;
    onBgg = [row(1, 2, '13', { quantity: 3 }), row(2, 5, '14'), row(3, 200, '15')];
    await store().refresh();
    expect([total('13'), total('14'), total('15')]).toEqual([3, 1, 1]);
    // One edited, one deleted, and an old one deleted.
    onBgg = [row(1, 4, '13')];
    clock += DAY;
    await store().refresh();
    expect(store().saved!.games).toEqual({ '13': [[TODAY - 4, 1]], '15': [[TODAY - 200, 1]] });
    // Force sync reads everything again, but not more than once a day.
    await store().refresh(true);
    expect(store().saved!.games).toEqual({ '13': [[TODAY - 4, 1]] });
    await store().refresh(true);
    expect(calls.map((c) => !!c.mindate)).toEqual([false, true, false, true]);
    expect(usePlaysStore.getState().plays).toEqual(mine);
  });

  it('leaves out unfinished games, keeps undated ones once, and counts an expansion for itself', async () => {
    onBgg = [row(1, 1, '13', { incomplete: true }), row(2, 1, '99'), row(3, 0, '14', { date: '0000-00-00' }), row(4, 1, ''), row(5, 1, '16', { quantity: 0 })];
    await store().refresh();
    clock += DAY;
    await store().refresh();
    expect(store().saved!.games).toEqual({ '99': [[TODAY - 1, 1]], '14': [[0, 1]] });
  });

  it('counts a play that moved to the next page meanwhile once, and stops at the cap', async () => {
    jest.mocked(bggApi.fetchPlaysPage).mockImplementation(async (_u, page) => {
      calls.push({ user: '', page });
      return { total: 0, plays: Array.from({ length: 100 }, (_, i) => row((page - 1) * 99 + i, 1, '13')) };
    });
    await store().refresh();
    expect(calls).toHaveLength(MAX_PLAY_PAGES);
    expect(total('13')).toBe(MAX_PLAY_PAGES * 99 + 1);
    // An answer that ignores the page number doesn't go on.
    calls = [];
    resetBggPlays();
    jest.mocked(bggApi.fetchPlaysPage).mockImplementation(async (_u, page) => {
      calls.push({ user: '', page });
      return { total: 0, plays: Array.from({ length: 100 }, (_, i) => row(i, 1, '13')) };
    });
    await store().refresh();
    expect(calls).toHaveLength(2);
    expect(total('13')).toBe(100);
  });

  it('a failure is silent, keeps what was saved, and is not repeated at once', async () => {
    onBgg = [row(1, 2, '13')];
    await store().refresh();
    fail = true;
    clock += DAY;
    await expect(store().refresh()).resolves.toBeUndefined();
    await store().refresh();
    expect(calls).toHaveLength(2);
    expect(total('13')).toBe(1);
    fail = false;
    clock += 2 * 3600000;
    await store().refresh();
    expect(calls).toHaveLength(3);
  });

  it("an empty answer to a monthly full read doesn't wipe the plays, unless asked for", async () => {
    onBgg = [row(1, 2, '13')];
    await store().refresh();
    onBgg = [];
    clock += 31 * DAY;
    await store().refresh();
    expect(total('13')).toBe(1);
    await store().refresh(true);
    expect(store().saved!.games).toEqual({});
  });

  it("never mixes two people's plays", async () => {
    onBgg = [row(1, 2, '13')];
    await store().refresh();
    settings('You');
    onBgg = [row(5, 2, '14')];
    await store().refresh();
    expect(store().saved).toMatchObject({ user: 'you', games: { '14': [[TODAY - 2, 1]] } });
    expect(store().saved!.games['13']).toBeUndefined();

    // The username changes while pages are coming in.
    settings('Third');
    jest.mocked(bggApi.fetchPlaysPage).mockImplementationOnce(async () => {
      settings('Fourth');
      return { total: 1, plays: [row(7, 2, '15')] };
    });
    await store().refresh();
    expect(store().saved!.user).toBe('you');
    await store().refresh();
    expect(store().saved!.user).toBe('fourth');
  });

  it('does nothing with the setting off or no username', async () => {
    settings('me', false);
    await store().refresh(true);
    settings('');
    await store().refresh(true);
    expect(calls).toEqual([]);
  });

  it('"Delete all my data" clears them, also while they are being read', async () => {
    onBgg = [row(1, 2, '13')];
    await store().refresh();
    await deleteAllMyData();
    expect(store().saved).toBeNull();
    expect(await AsyncStorage.getItem(BGG_PLAYS_KEY)).toBeNull();

    settings('me');
    jest.mocked(bggApi.fetchPlaysPage).mockImplementationOnce(async () => {
      startNewDataEpoch();
      return { total: 1, plays: [row(1, 2, '13')] };
    });
    await store().refresh();
    expect(store().saved).toBeNull();
    expect(await AsyncStorage.getItem(BGG_PLAYS_KEY)).toBeNull();
  });

  it('damaged saved plays are read again', async () => {
    for (const bad of ['{', '[]', '{"v":2,"games":{}}', '{"v":1,"user":"me","readAt":1,"fullAt":1,"games":{"13":[["x",1]]}}']) {
      expect(parseBggPlays(bad)).toBeNull();
    }
    await AsyncStorage.setItem(BGG_PLAYS_KEY, '{');
    onBgg = [row(1, 2, '13')];
    await store().refresh();
    expect(total('13')).toBe(1);
  });

  it('a copy holds the phone plays and the setting, not the BGG plays; restoring keeps both right', async () => {
    onBgg = [row(1, 2, '13'), row(2, 6, '13')];
    await store().refresh();
    await usePlaysStore.getState().loadPlays();
    usePlaysStore.getState().logPlay('13', 'Catan', NOW - 2 * DAY);
    await useSettingsStore.getState().setUseBggPlays(true);
    const file = (await makeCopy()).text;
    expect(file).not.toContain('bggPlays"');
    const copy = readCopy(file);
    expect(copy.data.plays['13'].count).toBe(1);
    expect(copy.data.settings).toMatchObject({ bggUsername: 'Me', useBggPlays: true });

    for (const f of ['fetchCollection', 'fetchExpansions'] as const) jest.spyOn(bggApi, f).mockRejectedValue(new Error('offline'));
    await restoreCopy(copy);
    await restoreCopy(copy);
    expect(JSON.parse((await AsyncStorage.getItem(PLAYS_KEY))!).games['13'].count).toBe(1);
    expect(combinePlays(usePlaysStore.getState().plays, store().saved!.games, TODAY)['13'].count).toBe(2);
  });
});
