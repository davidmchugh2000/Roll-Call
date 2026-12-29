import {
  checkBGGResponse,
  backoffMs,
  BGGError,
  collectionErrorText,
  fetchCollection,
  fetchThingDetails,
  searchGames,
  hasAllDetails,
  mergeCollectionWithDetails,
} from '@/services/bggApi';
import { colItem, thingItem, game } from './helpers/fixtures';

jest.mock('@/secrets', () => ({ BGG_API_TOKEN: 'test-token' }), { virtual: true });

const OK_XML = `<?xml version="1.0"?><items totalitems="1"><item objecttype="thing" objectid="13" subtype="boardgame"><name sortindex="1">Catan</name><status own="1"/></item></items>`;

describe('checkBGGResponse', () => {
  it('returns the body for a normal 200', () => {
    expect(checkBGGResponse({ status: 200, body: OK_XML })).toBe(OK_XML);
  });

  it('returns null (queued) for 202 and the "accepted" message', () => {
    expect(checkBGGResponse({ status: 202, body: '' })).toBeNull();
    expect(
      checkBGGResponse({ status: 200, body: '<message>Your request for this collection has been accepted and will be processed.</message>' })
    ).toBeNull();
  });

  it.each([429, 500, 502, 503])('throws a retryable error for %i', (status) => {
    expect.assertions(2);
    try {
      checkBGGResponse({ status, body: '' });
    } catch (e) {
      expect(e).toBeInstanceOf(BGGError);
      expect((e as BGGError).retryable).toBe(true);
    }
  });

  it('throws a non-retryable error for 401 and 404', () => {
    for (const status of [401, 404]) {
      try {
        checkBGGResponse({ status, body: '' });
        throw new Error('should have thrown');
      } catch (e) {
        expect((e as BGGError).retryable).toBe(false);
      }
    }
  });

  it('throws on BGG <errors> bodies instead of parsing them as empty data', () => {
    const body = '<?xml version="1.0"?><errors><error><message>Invalid username specified</message></error></errors>';
    expect(() => checkBGGResponse({ status: 200, body })).toThrow('Invalid username specified');
  });

  it('throws on Cloudflare HTML pages', () => {
    expect(() => checkBGGResponse({ status: 200, body: '<!DOCTYPE html><html></html>' })).toThrow(/HTML/);
  });
});

describe('backoffMs', () => {
  it('grows exponentially and is capped', () => {
    const max = () => 0.9999;
    expect(backoffMs(0, max)).toBeLessThanOrEqual(2000);
    expect(backoffMs(1, max)).toBeLessThanOrEqual(4000);
    expect(backoffMs(1, () => 0)).toBe(2000);
    expect(backoffMs(10, max)).toBeLessThanOrEqual(30000);
  });
});

describe('fetchWithRetry via fetchCollection', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    jest.useRealTimers();
  });

  function respond(status: number, body: string) {
    return Promise.resolve({ status, text: () => Promise.resolve(body) } as Response);
  }

  it('retries 429 and 503, then returns data', async () => {
    jest.useFakeTimers();
    const fetchMock = jest
      .fn()
      .mockImplementationOnce(() => respond(429, ''))
      .mockImplementationOnce(() => respond(503, ''))
      .mockImplementationOnce(() => respond(202, ''))
      .mockImplementationOnce(() => respond(200, OK_XML));
    global.fetch = fetchMock as unknown as typeof fetch;

    const p = fetchCollection('alice');
    await jest.runAllTimersAsync();
    const items = await p;
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(items.map((i) => i.objectid)).toEqual(['13']);
  });

  it('gives up with an error (not an empty list) when BGG keeps failing', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(() => respond(500, '')) as unknown as typeof fetch;
    const p = fetchCollection('alice');
    const assertion = expect(p).rejects.toThrow(/server error/);
    await jest.runAllTimersAsync();
    await assertion;
  });

  /** How long (fake) until fetchCollection rejects, and with what. */
  async function timeToFail(options: Parameters<typeof fetchCollection>[1]) {
    jest.useFakeTimers();
    const start = Date.now();
    const failed = fetchCollection('alice', options).then(
      () => null,
      (err: Error) => ({ ms: Date.now() - start, err })
    );
    await jest.runAllTimersAsync();
    return (await failed)!;
  }

  it('gives up on network errors after giveUpAfterMs, and only then', async () => {
    global.fetch = jest.fn(() => Promise.reject(new TypeError('Network request failed'))) as unknown as typeof fetch;
    const quick = await timeToFail({ giveUpAfterMs: 12000 });
    expect(quick.ms).toBeGreaterThanOrEqual(12000);
    expect(quick.ms).toBeLessThan(15000);
    expect((await timeToFail({})).ms).toBeGreaterThan(45000);
  });

  it('giveUpAfterMs leaves the wait for a collection BGG is preparing alone', async () => {
    global.fetch = jest.fn(() => respond(202, '')) as unknown as typeof fetch;
    const { ms, err } = await timeToFail({ giveUpAfterMs: 12000 });
    expect(ms).toBeGreaterThan(45000);
    expect(err.message).toMatch(/still queued/);
  });

  it('stops asking once the request is cancelled', async () => {
    let cancelled = false;
    const fetchMock = jest.fn(() => {
      cancelled = true;
      return respond(202, '');
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    await timeToFail({ isCancelled: () => cancelled });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry a bad username', async () => {
    const fetchMock = jest.fn(() =>
      respond(200, '<errors><error><message>Invalid username specified</message></error></errors>')
    );
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(fetchCollection('nobody')).rejects.toThrow(/Invalid username/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('collectionErrorText', () => {
  it('tells a wrong username from no connection, a busy BGG and a slow one', () => {
    const text = (err: unknown) => collectionErrorText(err, 'colector');
    expect(text(new BGGError('BGG error: Invalid username specified', 200))).toBe('BGG has no user called colector. Check the spelling.');
    expect(text(new BGGError('Network request failed', undefined, true))).toMatch(/^Can't reach BoardGameGeek\./);
    expect(text(new BGGError('BGG server error (503)', 503, true))).toMatch(/having trouble/);
    expect(text(new BGGError('still queued', 202))).toMatch(/still preparing/);
    expect(text(new Error('BGG returned no base games. Keeping your saved games.'))).toMatch(/Keeping your saved games/);
  });
});

describe('mergeCollectionWithDetails', () => {
  it('keeps previous details when the /thing batch for a game failed', () => {
    const existing = new Map([['1', game('1', { averageWeight: 3.5, complexityLabel: 'Medium Heavy', enabled: false })]]);
    const [merged] = mergeCollectionWithDetails([colItem('1')], [], 'own', undefined, existing);
    expect(merged.averageWeight).toBe(3.5);
    expect(merged.complexityLabel).toBe('Medium Heavy');
    expect(merged.enabled).toBe(false);
  });

  it('gives an expansion a parent that is in the collection, else the first link', () => {
    const links = [
      { type: 'boardgameexpansion', id: '99', value: 'Not owned', inbound: true },
      { type: 'boardgameexpansion', id: '13', value: 'Catan', inbound: true },
    ];
    const items = [colItem('13'), colItem('5', { subtype: 'boardgameexpansion' })];
    const merge = (cols: typeof items) => mergeCollectionWithDetails(cols, [thingItem('5', { links })], 'own').find((g) => g.bggId === '5');
    expect(merge(items)).toMatchObject({ parentGameId: '13', parentGameTitle: 'Catan' });
    expect(merge([items[1]])).toMatchObject({ parentGameId: '99', parentGameTitle: 'Not owned' });
  });

  it('uses fresh /thing details when present', () => {
    const existing = new Map([['1', game('1', { averageWeight: 1 })]]);
    const [merged] = mergeCollectionWithDetails([colItem('1')], [thingItem('1')], 'own', undefined, existing);
    expect(merged.averageWeight).toBe(2.7);
  });

  it.each([
    [['', ''], ['2', '4'], [2, 4]],
    [['', ''], ['0', '0'], [1, 1]],
    [['2', ''], ['0', '0'], [2, 2]],
    [['3', '5'], ['1', '9'], [3, 5]],
  ])('players %j in the collection and %j in /thing give %j', ([min, max], [tMin, tMax], expected) => {
    const [merged] = mergeCollectionWithDetails(
      [colItem('1', { minplayers: min, maxplayers: max })],
      [thingItem('1', { minplayers: tMin, maxplayers: tMax })],
      'own'
    );
    expect([merged.minPlayers, merged.maxPlayers]).toEqual(expected);
  });
});

describe('hasAllDetails', () => {
  it('is false only when a game has neither fresh nor saved details', () => {
    const existing = new Map([['2', game('2')]]);
    expect(hasAllDetails(['1', '2'], [thingItem('1')], existing)).toBe(true);
    expect(hasAllDetails(['1', '3'], [thingItem('1')], existing)).toBe(false);
  });
});

describe('searchGames options', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    jest.useRealTimers();
  });

  it('fails fast with retries: 0 when offline', async () => {
    const fetchMock = jest.fn(() => Promise.reject(new Error('Network request failed')));
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(searchGames('catan', { retries: 0, timeoutMs: 8000 })).rejects.toThrow('Network request failed');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('aborts a stalled request after timeoutMs', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(
      (_url: string, init?: RequestInit) =>
        new Promise((_res, rej) => {
          init?.signal?.addEventListener('abort', () => rej(new Error('Aborted')));
        })
    ) as unknown as typeof fetch;
    const p = searchGames('catan', { retries: 0, timeoutMs: 8000 });
    const assertion = expect(p).rejects.toThrow('Aborted');
    await jest.advanceTimersByTimeAsync(8000);
    await assertion;
  });

  it('keeps the default retry behavior without options', async () => {
    jest.useFakeTimers();
    const fetchMock = jest.fn(() => Promise.reject(new Error('down')));
    global.fetch = fetchMock as unknown as typeof fetch;
    const p = searchGames('catan');
    const assertion = expect(p).rejects.toThrow('down');
    await jest.runAllTimersAsync();
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });
});

describe('progress callbacks (first-run sync)', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    jest.useRealTimers();
  });
  const respond = (status: number, body: string) =>
    Promise.resolve({ status, text: () => Promise.resolve(body) } as Response);

  it('fetchCollection reports each 202 "preparing your collection" answer', async () => {
    jest.useFakeTimers();
    global.fetch = jest
      .fn()
      .mockImplementationOnce(() => respond(202, ''))
      .mockImplementationOnce(() => respond(202, ''))
      .mockImplementationOnce(() => respond(200, OK_XML)) as unknown as typeof fetch;
    const onQueued = jest.fn();
    const p = fetchCollection('alice', { onQueued });
    await jest.runAllTimersAsync();
    expect((await p).map((i) => i.objectid)).toEqual(['13']);
    expect(onQueued).toHaveBeenCalledTimes(2);
  });

  it('fetchCollection does not report queued for a plain answer', async () => {
    global.fetch = jest.fn(() => respond(200, OK_XML)) as unknown as typeof fetch;
    const onQueued = jest.fn();
    await fetchCollection('alice', { onQueued });
    expect(onQueued).not.toHaveBeenCalled();
  });

  it('fetchThingDetails reports progress per batch of 20', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(() => respond(200, '<items></items>')) as unknown as typeof fetch;
    const onProgress = jest.fn();
    const ids = Array.from({ length: 45 }, (_, i) => String(i + 1));
    const p = fetchThingDetails(ids, onProgress);
    await jest.runAllTimersAsync();
    await p;
    expect(onProgress.mock.calls).toEqual([[20, 45], [40, 45], [45, 45]]);
  });
});
