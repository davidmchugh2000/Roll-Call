import {
  BGG_REQUEST_GAP_MS,
  createRequestQueue,
  delay,
  fetchCollection,
  fetchExpansions,
  fetchThingDetails,
  searchGames,
} from '@/services/bggApi';
import { parseCollection, parseThings } from '@/services/xmlParser';

jest.mock('@/secrets', () => ({ BGG_API_TOKEN: 'test-token' }), { virtual: true });

const respond = (status: number, body: string) =>
  Promise.resolve({ status, text: () => Promise.resolve(body) } as Response);

describe('createRequestQueue (I7)', () => {
  beforeEach(() => jest.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => jest.useRealTimers());

  it('runs tasks one at a time, in order, each start at least the gap after the last', async () => {
    const enqueue = createRequestQueue(1000);
    const log: string[] = [];
    const starts: number[] = [];
    const task = (name: string, ms: number) => () => {
      log.push(`start ${name}`);
      starts.push(Date.now());
      return delay(ms).then(() => {
        log.push(`end ${name}`);
        return name;
      });
    };
    const results = Promise.all([enqueue(task('a', 100)), enqueue(task('b', 2500)), enqueue(task('c', 10))]);
    await jest.runAllTimersAsync();
    expect(await results).toEqual(['a', 'b', 'c']);
    expect(log).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
    // a at 0; b waits for the gap (1000); c starts as soon as the slow b ends.
    expect(starts.map((t) => t - 1_000_000)).toEqual([0, 1000, 3500]);
  });

  it('the first task starts at once, and one after a quiet spell waits for nothing', async () => {
    const enqueue = createRequestQueue(1000);
    const starts: number[] = [];
    const mark = () => {
      starts.push(Date.now());
      return Promise.resolve();
    };
    await enqueue(mark);
    await jest.advanceTimersByTimeAsync(5000);
    const p = enqueue(mark);
    await jest.advanceTimersByTimeAsync(0);
    await p;
    expect(starts.map((t) => t - 1_000_000)).toEqual([0, 5000]);
  });

  it('keeps going after a failed task', async () => {
    const enqueue = createRequestQueue(1000);
    const failed = enqueue(() => Promise.reject(new Error('boom')));
    const next = enqueue(() => Promise.resolve('ok'));
    const assertion = expect(failed).rejects.toThrow('boom');
    await jest.runAllTimersAsync();
    await assertion;
    expect(await next).toBe('ok');
  });

  it('never waits longer than the gap, even if the clock jumps back', async () => {
    let clock = 10_000;
    const sleeps: number[] = [];
    const enqueue = createRequestQueue(1000, () => clock, async (ms) => {
      sleeps.push(ms);
    });
    await enqueue(() => Promise.resolve());
    clock = 0; // clock set back by an hour, say
    await enqueue(() => Promise.resolve());
    expect(sleeps).toEqual([1000]);
  });
});

describe('BGG requests share the queue (I7)', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    jest.useRealTimers();
  });

  it('collection, expansions and /thing batches are spaced about a second apart', async () => {
    jest.useFakeTimers({ now: 5_000_000 });
    const calls: { url: string; at: number }[] = [];
    global.fetch = jest.fn((url: string) => {
      calls.push({ url, at: Date.now() });
      return respond(200, '<items></items>');
    }) as unknown as typeof fetch;

    const ids = Array.from({ length: 30 }, (_, i) => String(i + 1));
    const all = Promise.all([fetchCollection('alice'), fetchExpansions('alice'), fetchThingDetails(ids)]);
    await jest.runAllTimersAsync();
    await all;

    expect(calls.map((c) => new URL(c.url).pathname.split('/').pop())).toEqual(['collection', 'collection', 'thing', 'thing']);
    for (let i = 1; i < calls.length; i++) {
      expect(calls[i].at - calls[i - 1].at).toBeGreaterThanOrEqual(BGG_REQUEST_GAP_MS);
    }
  });

  it('asks BGG for owned games only', async () => {
    const urls: string[] = [];
    global.fetch = jest.fn((url: string) => {
      urls.push(url);
      return respond(200, '<items></items>');
    }) as unknown as typeof fetch;
    jest.useFakeTimers();
    const both = Promise.all([fetchCollection('alice'), fetchExpansions('alice')]);
    await jest.runAllTimersAsync();
    await both;
    for (const url of urls) expect(new URL(url).searchParams.get('own')).toBe('1');
  });

  it('the online search does not wait behind queued requests', async () => {
    jest.useFakeTimers();
    const order: string[] = [];
    global.fetch = jest.fn((url: string) => {
      order.push(new URL(url).pathname.split('/').pop()!);
      return respond(200, '<items></items>');
    }) as unknown as typeof fetch;
    const ids = Array.from({ length: 60 }, (_, i) => String(i + 1));
    const sync = fetchThingDetails(ids);
    // Let the first batch start (an earlier test's request may hold the gap).
    await jest.advanceTimersByTimeAsync(BGG_REQUEST_GAP_MS);
    expect(order).toEqual(['thing']);
    // The second batch is now waiting its turn; a search goes straight out.
    await searchGames('catan');
    expect(order).toEqual(['thing', 'search']);
    await jest.runAllTimersAsync();
    await sync;
  });
});

describe('fetchThingDetails can be cancelled (Delete all my data)', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    jest.useRealTimers();
  });

  it('asks for no more batches once isCancelled says so', async () => {
    let cancelled = false;
    const urls: string[] = [];
    global.fetch = jest.fn((url: string) => {
      urls.push(url);
      cancelled = true;
      return respond(200, '<items></items>');
    }) as unknown as typeof fetch;
    jest.useFakeTimers();
    const ids = Array.from({ length: 60 }, (_, i) => String(i + 1));
    const details = fetchThingDetails(ids, undefined, { isCancelled: () => cancelled });
    await jest.runAllTimersAsync();
    expect(await details).toEqual([]);
    expect(urls).toHaveLength(1);
  });
});

describe('XML text stays text (G11)', () => {
  it('keeps titles that look like numbers as written', () => {
    const xml = `<items><item objectid="1" subtype="boardgame"><name sortindex="1">007</name><yearpublished>1984</yearpublished><status own="1"/></item>
      <item objectid="2" subtype="boardgame"><name sortindex="1">1e5</name><status own="1"/></item></items>`;
    const items = parseCollection(xml);
    expect(items.map((i) => i.name)).toEqual(['007', '1e5']);
    expect(items[0].yearpublished).toBe('1984');
  });

  it('still reads numbers from attributes and text', () => {
    const xml = `<items><item type="boardgame" id="13"><name type="primary" value="1830"/><description>2 to 4</description>
      <minplayers value="3"/><maxplayers value="4"/><yearpublished value="1995"/>
      <statistics><ratings><averageweight value="2.3"/></ratings></statistics></item></items>`;
    const [thing] = parseThings(xml);
    expect(thing).toMatchObject({ name: '1830', minplayers: '3', maxplayers: '4', yearpublished: '1995', averageweight: '2.3', description: '2 to 4' });
  });
});
