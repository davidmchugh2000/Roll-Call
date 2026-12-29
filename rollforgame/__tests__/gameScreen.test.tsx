import React from 'react';
import { Alert } from 'react-native';
import GameScreen from '@/app/game/[id]';
import CatalogRedirect from '@/app/catalog/[id]';
import { getCachedCatalogDetails, getCatalogDetails, toCatalogDetails, CatalogDetailsError } from '@/services/catalogDetails';
import { getPrices, parsePriceResponse } from '@/services/prices';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { dayOfTime } from '@/services/bggPlays';
import { useBggPlaysStore } from '@/stores/bggPlaysStore';
import { usePlaysStore } from '@/stores/playsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { playDateText } from '@/components/PlayDaySheet';
import { game, thingItem } from './helpers/fixtures';
import { rawPrices } from './helpers/pricesFixture';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
const mockRouter = { push: jest.fn(), back: jest.fn() };
let mockParams: Record<string, string> = {};
const mockRedirect = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  Redirect: (props: { href: unknown }) => {
    mockRedirect(props.href);
    return null;
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/services/catalogDetails', () => {
  const actual = jest.requireActual('@/services/catalogDetails');
  return { ...actual, getCatalogDetails: jest.fn(), getCachedCatalogDetails: jest.fn() };
});
jest.mock('@/services/prices', () => {
  const actual = jest.requireActual('@/services/prices');
  return { ...actual, getPrices: jest.fn() };
});
const detailsMock = getCatalogDetails as jest.MockedFunction<typeof getCatalogDetails>;
const cachedMock = getCachedCatalogDetails as jest.MockedFunction<typeof getCachedCatalogDetails>;
const pricesMock = getPrices as jest.MockedFunction<typeof getPrices>;

// react-test-renderer comes with jest-expo and has no bundled types.
type ReactTestInstance = { props: Record<string, any>; children: (ReactTestInstance | string)[] };
type ReactTestRenderer = {
  root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] };
  toJSON(): unknown;
  unmount(): void;
};
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => ReactTestRenderer;
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function textOf(tree: ReactTestRenderer): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (typeof n === 'string') out.push(n);
    else if (Array.isArray(n)) n.forEach(walk);
    else if (n && typeof n === 'object' && 'children' in n) ((n as { children: unknown[] | null }).children ?? []).forEach(walk);
  };
  walk(tree.toJSON());
  return out.join('').replace(/\s+/g, ' ');
}

function pressByText(tree: ReactTestRenderer, label: string) {
  const text = (n: ReactTestInstance | string): string => (typeof n === 'string' ? n : n.children.map(text).join(''));
  const hits = tree.root.findAll((n) => typeof n.props.onPress === 'function' && text(n) === label);
  if (!hits.length) throw new Error(`Nothing to press with "${label}"`);
  hits[hits.length - 1].props.onPress();
}

function pressByLabel(tree: ReactTestRenderer, label: string) {
  const hits = tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label);
  if (!hits.length) throw new Error(`Nothing labelled "${label}"`);
  hits[0].props.onPress();
}

const trees: ReactTestRenderer[] = [];
async function render(el: React.ReactElement = <GameScreen />): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(el);
  });
  trees.push(tree);
  return tree;
}

// Catan-like: 3–4 players, best with 4, recommended with 3–4.
const catan = toCatalogDetails(
  thingItem('13', {
    name: 'Catan',
    minplayers: '3',
    maxplayers: '4',
    minplaytime: '60',
    maxplaytime: '120',
    averageweight: '2.3',
    playerPollData: [
      { numPlayers: '2', best: 0, recommended: 2, notRecommended: 50 },
      { numPlayers: '3', best: 20, recommended: 40, notRecommended: 5 },
      { numPlayers: '4', best: 60, recommended: 20, notRecommended: 2 },
    ],
  })
);
const prices = parsePriceResponse(rawPrices, '13');

beforeEach(async () => {
  mockParams = { id: '13' };
  mockRouter.push.mockReset();
  mockRouter.back.mockReset();
  mockRedirect.mockReset();
  detailsMock.mockReset();
  cachedMock.mockReset();
  pricesMock.mockReset();
  cachedMock.mockResolvedValue(null);
  detailsMock.mockResolvedValue({ value: catan, savedAt: Date.now(), stale: false });
  pricesMock.mockResolvedValue({ value: prices, savedAt: Date.now(), stale: false });
  await act(async () => {
    useCollectionStore.setState({ games: [], gamePrefs: {} });
    useFriendsStore.setState({ friends: [] });
    usePlaysStore.setState({ plays: {}, loaded: true, lastLogged: null });
  });
});
afterEach(async () => {
  await act(async () => trees.splice(0).forEach((t) => t.unmount()));
});

describe('play log on the game page (B3)', () => {
  it('shows a quiet line and "Log a play" logs one with Undo', async () => {
    const tree = await render();
    expect(textOf(tree)).toContain('Not played yet');
    await act(async () => pressByText(tree, 'Log a play'));
    expect(textOf(tree)).toContain('Played once · today');
    expect(textOf(tree)).toContain('Logged a play of Catan');
    const later = Date.now() + 1500; // past the double-tap guard
    jest.spyOn(Date, 'now').mockReturnValue(later);
    await act(async () => pressByText(tree, 'Log a play'));
    jest.restoreAllMocks();
    expect(textOf(tree)).toContain('Played twice · last today');
    await act(async () => pressByText(tree, 'Undo'));
    expect(textOf(tree)).toContain('Played once · today');
    expect(textOf(tree)).not.toContain('Logged a play');
  });

  it('a play just logged can be moved to an earlier day, and undone from there', async () => {
    const tree = await render();
    await act(async () => pressByText(tree, 'Log a play'));
    await act(async () => pressByText(tree, 'Change day'));
    expect(textOf(tree)).toContain('When did you play Catan?');
    await act(async () => pressByText(tree, 'Yesterday'));
    expect(textOf(tree)).not.toContain('When did you play');
    expect(textOf(tree)).toContain('Played once · yesterday');
    expect(textOf(tree)).toMatch(/Logged a play of Catan on /);
    await act(async () => pressByText(tree, 'Undo'));
    expect(textOf(tree)).toContain('Not played yet');
  });

  it('"Add an earlier play" logs one on a day picked in the calendar, never a day to come', async () => {
    const now = Date.now();
    await act(async () => {
      usePlaysStore.setState({ plays: { '13': { count: 1, last: now, recent: [now] } } });
    });
    const tree = await render();
    await act(async () => pressByLabel(tree, 'Played once · today. Play history'));
    await act(async () => pressByText(tree, 'Add an earlier play'));
    const d = new Date(now);
    const tomorrow = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    const byDay = (day: Date) =>
      tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === playDateText(day.getTime()));
    // Tomorrow is shown but can't be picked, unless it is next month.
    for (const n of byDay(tomorrow)) expect(n.props.disabled).toBe(true);
    expect(tree.root.findAll((n) => n.props.accessibilityLabel === 'Next month' && n.props.disabled === true).length).toBeGreaterThan(0);
    await act(async () => pressByLabel(tree, 'Previous month'));
    const past = new Date(d.getFullYear(), d.getMonth() - 1, 15);
    await act(async () => byDay(past)[0].props.onPress());
    const e = usePlaysStore.getState().plays['13'];
    expect(e).toMatchObject({ count: 2, last: now });
    expect(new Date(e.recent[1]).toDateString()).toBe(past.toDateString());
    expect(textOf(tree)).toContain('Played twice · last today');
  });

  it('a double tap on "Log a play" logs one play', async () => {
    const tree = await render();
    await act(async () => {
      pressByText(tree, 'Log a play');
      pressByText(tree, 'Log a play');
    });
    await act(async () => pressByText(tree, 'Log a play'));
    expect(usePlaysStore.getState().plays['13'].count).toBe(1);
    expect(textOf(tree)).toContain('Played once · today');
  });
});

describe('game page for a searched game', () => {
  it('shares the game from the header', async () => {
    const { Share } = jest.requireActual('react-native');
    const spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    const tree = await render();
    await act(async () => {
      tree.root.findAll((n) => n.props.accessibilityLabel === 'Share Catan' && typeof n.props.onPress === 'function')[0].props.onPress();
    });
    expect(spy).toHaveBeenCalledWith({ message: expect.stringContaining('Tonight: Catan\nhttps://boardgamegeek.com/boardgame/13') });
    spy.mockRestore();
  });

  it('shows player counts, BGG best count, time, complexity and deals', async () => {
    const text = textOf(await render());
    expect(text).toContain('Catan');
    expect(text).toContain('Players · 3–4Best 434');
    expect(text).toContain('Time60–120 min');
    expect(text).toContain('Medium Light · 2.3');
    expect(text).toContain('Deals');
    expect(text).toContain('Store in the US');
  });

  it('leaves out preferences and collection actions', async () => {
    const text = textOf(await render());
    expect(text).not.toContain('Your preferences');
    expect(text).not.toContain('Include in rolls');
    expect(text).not.toContain('Remove from collection');
  });

  it('shows one player count card of vote bars from the raw poll', async () => {
    const tree = await render();
    const card = tree.root.findAll((n) => n.props.testID === 'player-count-summary')[0];
    expect(card.props.accessibilityLabel).toBe('3 to 4 players. Best with 4. Recommended with 3 to 4.');
    const cols = [
      ...new Set(
        tree.root.findAll((n) => typeof n.props.testID === 'string' && n.props.testID.startsWith('count-col-')).map((n) => n.props.testID)
      ),
    ];
    expect(cols).toEqual(['count-col-3-good', 'count-col-4-best']);
    expect(textOf(tree)).toContain('Not recommended (below the line)');
    expect(textOf(tree)).not.toContain('Best with');
  });

  it('falls back to the best/recommended lists for details cached without the poll', async () => {
    const { playerPollData: _poll, ...old } = { ...catan, minPlayers: 2, maxPlayers: 6, bestWith: ['4'], recommendedWith: ['3', '4', '5'] };
    detailsMock.mockResolvedValue({ value: old, savedAt: Date.now(), stale: false });
    const tree = await render();
    expect(textOf(tree)).toContain('Players · 2–6Best 4');
    expect(textOf(tree)).not.toContain('Not recommended');
    const card = tree.root.findAll((n) => n.props.testID === 'player-count-summary')[0];
    expect(card.props.accessibilityLabel).toBe('2 to 6 players. Best with 4. Recommended with 3 to 5.');
  });

  it('shows placeholder blocks, not a spinner, while details load (P6)', async () => {
    detailsMock.mockReturnValue(new Promise(() => undefined));
    const tree = await render();
    expect(tree.root.findAll((n) => n.props.testID === 'game-details-skeleton' && n.props.accessibilityLabel === 'Loading game details').length).toBeGreaterThan(0);
    expect(tree.root.findAll((n) => (n as { type?: unknown }).type === 'ActivityIndicator')).toHaveLength(0);
  });

  it('offers Retry when BGG fails and nothing is saved', async () => {
    detailsMock.mockRejectedValue(new CatalogDetailsError('x', 'failed'));
    const tree = await render();
    expect(textOf(tree)).toContain("Couldn't load this game from BGG");
    const retry = tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === 'Retry loading this game');
    expect(retry[0].props.accessibilityRole).toBe('button');
  });

  it('has a labelled Back button at least 44 pt tall', async () => {
    const tree = await render();
    const back = tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === 'Back')[0];
    expect(back.props.accessibilityRole).toBe('button');
    expect(back.props.style.minHeight).toBeGreaterThanOrEqual(44);
    await act(async () => back.props.onPress());
    expect(mockRouter.back).toHaveBeenCalled();
  });
});

describe('game page for a game in the collection', () => {
  const owned = game('13', { title: 'Catan (mine)', minPlayers: 3, maxPlayers: 4 });

  it('shows the same facts and deals as a searched game, plus preferences', async () => {
    await act(async () =>
      useCollectionStore.setState({ games: [owned], gamePrefs: { '13': { preferredPlayerCounts: [4, 3], preferredPlaytime: 60 } } })
    );
    const text = textOf(await render());
    expect(text).toContain('Players · 3–4Best 434');
    expect(text).toContain('Store in the US');
    expect(text).toContain('Your preferences');
    expect(text).toContain('3, 4 players · 60 min');
    expect(text).toContain('Include in rolls');
    expect(text).toContain('Hide from collection…');
  });

  it('puts preferences below deals and the description, above the hide link', async () => {
    await act(async () => useCollectionStore.setState({ games: [owned] }));
    const text = textOf(await render());
    const at = (s: string) => text.indexOf(s);
    expect(at('Store in the US')).toBeGreaterThan(-1);
    expect(at('Store in the US')).toBeLessThan(at('Your preferences'));
    expect(at('About game 13')).toBeLessThan(at('Your preferences'));
    expect(at('Your preferences')).toBeLessThan(at('Include in rolls'));
    expect(at('Include in rolls')).toBeLessThan(at('Hide from collection…'));
  });

  it('shows a collapsed Expansions row above Deals from the collection and BGG links', async () => {
    const seafarers = game('14', { title: 'Catan (mine): Seafarers', isExpansion: true, parentGameId: '13' });
    await act(async () => useCollectionStore.setState({ games: [owned, seafarers] }));
    detailsMock.mockResolvedValue({
      value: toCatalogDetails(
        thingItem('13', { name: 'Catan (mine)', links: [{ type: 'boardgameexpansion', id: '15', value: 'Catan (mine): Cities' }] })
      ),
      savedAt: Date.now(),
      stale: false,
    });
    const text = textOf(await render());
    expect(text).toContain('Expansions (2)');
    expect(text).toContain('Expansions (2)▸');
    expect(text).not.toContain('Cities');
    expect(text.indexOf('Expansions (2)')).toBeLessThan(text.indexOf('Store in the US'));
  });

  it('shows your own BGG rating beside the average, only when you rated it', async () => {
    await act(async () => useCollectionStore.setState({ games: [{ ...owned, userRating: 8 }] }));
    expect(textOf(await render())).toContain('You: 8');
    await act(async () => useCollectionStore.setState({ games: [{ ...owned, userRating: undefined }] }));
    expect(textOf(await render())).not.toContain('You:');
  });

  it('says when no preferences are set', async () => {
    await act(async () => useCollectionStore.setState({ games: [owned] }));
    expect(textOf(await render())).toContain("None set, BGG's numbers are used");
  });

  it('uses the saved collection data when BGG cannot be reached', async () => {
    detailsMock.mockRejectedValue(new CatalogDetailsError('x', 'failed'));
    const offline = game('13', {
      title: 'Catan (saved)',
      minPlayers: 3,
      maxPlayers: 4,
      playerPollData: [{ numPlayers: '4', best: 30, recommended: 5, notRecommended: 1 }],
    });
    await act(async () => useCollectionStore.setState({ games: [offline] }));
    const text = textOf(await render());
    expect(text).toContain('Catan (saved)');
    expect(text).toContain('Players · 3–4Best 434');
    expect(text).not.toContain("Couldn't load this game");
  });

  it('edits preferences in a sheet and saves them', async () => {
    await act(async () => useCollectionStore.setState({ games: [owned] }));
    const tree = await render();
    expect(textOf(tree)).not.toContain('Player counts');
    await act(async () => pressByLabel(tree, 'Edit your preferences for this game'));
    expect(textOf(tree)).toContain('Player counts');
    await act(async () => pressByText(tree, '2'));
    await act(async () => pressByText(tree, '5'));
    await act(async () => pressByText(tree, '90m'));
    await act(async () => pressByText(tree, 'Save'));
    expect(useCollectionStore.getState().gamePrefs['13']).toEqual({
      preferredPlayerCounts: [2, 5],
      preferredPlaytime: 90,
      manualWeight: null,
    });
    expect(textOf(tree)).toContain('2, 5 players · 90 min');
    expect(textOf(tree)).not.toContain('Player counts');
  });

  it('toggles whether the game is rolled', async () => {
    await act(async () => useCollectionStore.setState({ games: [owned] }));
    const tree = await render();
    const sw = tree.root.findAll((n) => n.props.accessibilityLabel === 'Include in rolls' && typeof n.props.onValueChange === 'function');
    await act(async () => sw[0].props.onValueChange(false));
    expect(useCollectionStore.getState().games[0].enabled).toBe(false);
  });

  it("uses the app's Toggle (role switch) for Include in rolls", async () => {
    await act(async () => useCollectionStore.setState({ games: [owned] }));
    const tree = await render();
    const sw = tree.root.findAll((n) => n.props.accessibilityLabel === 'Include in rolls' && n.props.accessibilityRole === 'switch');
    expect(sw.length).toBeGreaterThan(0);
    expect(sw[0].props.accessibilityState).toMatchObject({ checked: true });
  });

  it('gives the links and the preference chips roles and spoken labels', async () => {
    await act(async () =>
      useCollectionStore.setState({ games: [owned], gamePrefs: { '13': { preferredPlayerCounts: [3], preferredPlaytime: 120 } } })
    );
    const tree = await render();
    const bgg = tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityRole === 'link');
    expect(bgg.length).toBeGreaterThan(0);
    await act(async () => pressByLabel(tree, 'Edit your preferences for this game'));
    const chip = (label: string) =>
      tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label)[0];
    expect(chip('3 players').props).toMatchObject({ accessibilityRole: 'button', accessibilityState: { selected: true } });
    expect(chip('1 player').props.accessibilityState).toEqual({ selected: false });
    expect(chip('Play time 2 hours').props.accessibilityState).toEqual({ selected: true });
    expect(chip('Play time 90 minutes').props.accessibilityState).toEqual({ selected: false });
    expect(chip('Play time any').props.accessibilityState).toEqual({ selected: false });
    expect(chip('Complexity Medium Heavy').props.accessibilityRole).toBe('button');
  });

  it('hides after asking, and says where to bring it back', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await act(async () => useCollectionStore.setState({ games: [owned] }));
    const tree = await render();
    await act(async () => pressByText(tree, 'Hide from collection…'));
    const buttons = alert.mock.calls[0][2]!.map((b) => b.text);
    expect(buttons).toEqual(['Cancel', 'Hide']);
    expect(alert.mock.calls[0][1]).toContain('bring it back in Settings');
    await act(async () => alert.mock.calls[0][2]![1].onPress!());
    expect(useCollectionStore.getState().games).toEqual([]);
    expect(useCollectionStore.getState().blacklistedGames['13'].title).toBe(owned.title);
    expect(mockRouter.back).toHaveBeenCalled();
    alert.mockRestore();
  });
});

describe('game page for a custom game', () => {
  const custom = game('custom-1', { title: 'Garage Game', source: 'custom', minPlayers: 2, maxPlayers: 5, averageWeight: 0 });

  it('works without BGG or deals', async () => {
    mockParams = { id: 'custom-1' };
    await act(async () => useCollectionStore.setState({ games: [custom] }));
    const text = textOf(await render());
    expect(text).toContain('Garage Game');
    expect(text).toContain('Players · 2–5');
    expect(text).not.toContain('Best');
    expect(text).not.toContain('Good');
    expect(text).toContain('Custom game');
    expect(text).toContain('Your preferences');
    expect(text).toContain('Delete this game…');
    expect(text).not.toContain('Deals');
    expect(text).not.toContain('BoardGameGeek');
    expect(detailsMock).not.toHaveBeenCalled();
    expect(pricesMock).not.toHaveBeenCalled();
  });

  it('deletes it after asking', async () => {
    mockParams = { id: 'custom-1' };
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await act(async () => useCollectionStore.setState({ games: [custom] }));
    const tree = await render();
    await act(async () => pressByText(tree, 'Delete this game…'));
    const del = alert.mock.calls[0][2]!.find((b) => b.text === 'Delete')!;
    await act(async () => del.onPress!());
    expect(useCollectionStore.getState().games).toEqual([]);
    expect(mockRouter.back).toHaveBeenCalled();
    alert.mockRestore();
  });

  it('leaves out unknown time and does not mention BGG numbers', async () => {
    mockParams = { id: 'custom-1' };
    const noTime = { ...custom, minPlaytime: 0, maxPlaytime: 0 };
    await act(async () => useCollectionStore.setState({ games: [noTime], gamePrefs: {} }));
    const text = textOf(await render());
    expect(text).not.toContain('Unknown');
    expect(text).not.toContain('Time');
    expect(text).toContain('None set');
    expect(text).not.toContain("BGG's numbers");
  });

  it('shows the preferred play time when the game has none', async () => {
    mockParams = { id: 'custom-1' };
    const noTime = { ...custom, minPlaytime: 0, maxPlaytime: 0 };
    await act(async () =>
      useCollectionStore.setState({ games: [noTime], gamePrefs: { 'custom-1': { preferredPlaytime: 45 } } })
    );
    expect(textOf(await render())).toContain('Time45 min');
  });

  it('says so when the custom game is gone', async () => {
    mockParams = { id: 'custom-9' };
    expect(textOf(await render())).toContain("isn't in your collection anymore");
  });
});

describe("game page for a friend's game", () => {
  it('shows the game and deals but no preferences', async () => {
    const theirs = game('13', { source: 'friend', friendUsername: 'sam' });
    await act(async () => useFriendsStore.setState({ friends: [{ username: 'sam', games: [theirs] } as never] }));
    const text = textOf(await render());
    expect(text).toContain('Owned by sam');
    expect(text).toContain('Deals');
    expect(text).not.toContain('Your preferences');
    expect(text).not.toContain('Remove from collection');
  });
});

describe('/catalog/<id>', () => {
  it('redirects to /game/<id>, keeping the name and year', async () => {
    mockParams = { id: '13', name: 'Catan', year: '1995' };
    await render(<CatalogRedirect />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: '/game/[id]', params: { id: '13', name: 'Catan', year: '1995' } });
  });
});

describe('description "Show more" (review L11)', () => {
  const withDescription = (description: string) =>
    detailsMock.mockResolvedValue({ value: { ...catan, description }, savedAt: Date.now(), stale: false });
  const descriptionText = (tree: ReactTestRenderer, start: string) =>
    tree.root.findAll((n) => typeof n.props.onTextLayout === 'function' && String(n.children.join('')).startsWith(start))[0];

  it('offers it for a short text with many lines', async () => {
    withDescription(Array.from({ length: 12 }, (_, i) => `Line ${i + 1}`).join('\n'));
    const tree = await render();
    expect(textOf(tree)).toContain('Show more');
  });

  it('goes by the laid-out line count once known', async () => {
    withDescription('word '.repeat(100).trim()); // 499 chars
    const tree = await render();
    expect(textOf(tree)).toContain('Show more');
    // Laid out in 5 lines on a wide screen: nothing is cut, so no "Show more".
    await act(async () => descriptionText(tree, 'word').props.onTextLayout({ nativeEvent: { lines: new Array(5).fill({}) } }));
    expect(textOf(tree)).not.toContain('Show more');
    await act(async () => descriptionText(tree, 'word').props.onTextLayout({ nativeEvent: { lines: new Array(8).fill({}) } }));
    expect(textOf(tree)).toContain('Show more');
  });

  it('a short one-paragraph text gets none', async () => {
    withDescription('A short game about trading sheep.');
    const tree = await render();
    expect(textOf(tree)).not.toContain('Show more');
  });
});

describe('rating and rank pills', () => {
  it('puts the ★ rating before the BGG rank', async () => {
    await act(async () => {
      useCollectionStore.setState({ games: [game('13', { title: 'Catan', bggRating: 7.1 })], gamePrefs: {} });
    });
    const t = textOf(await render());
    expect(t).toContain('★ 7.1');
    expect(t).toContain('BGG rank #');
    expect(t.indexOf('★ 7.1')).toBeLessThan(t.indexOf('BGG rank #'));
  });
});

describe('rating count on the pill', () => {
  const press = (tree: ReactTestRenderer) =>
    act(() => {
      tree.root.findAll((n) => n.props.testID === 'rating-pill' && typeof n.props.onPress === 'function')[0].props.onPress();
    });

  it('shows the count up front when it is small', async () => {
    await act(async () => {
      useCollectionStore.setState({ games: [game('13', { title: 'Catan', bggRating: 9.5, bggRatingCount: 2 })], gamePrefs: {} });
    });
    const tree = await render();
    expect(textOf(tree)).toContain('★ 9.5 · 2 ratings');
  });

  it('reveals a big count on tap and hides it on a second tap', async () => {
    await act(async () => {
      useCollectionStore.setState({ games: [game('13', { title: 'Catan', bggRating: 7.1, bggRatingCount: 120000 })], gamePrefs: {} });
    });
    const tree = await render();
    expect(textOf(tree)).not.toContain('ratings');
    press(tree);
    expect(textOf(tree)).toContain(`★ 7.1 · ${(120000).toLocaleString()} ratings`);
    press(tree);
    expect(textOf(tree)).not.toContain('ratings');
  });
});

describe('per-game play time presets', () => {
  it('offers marathon lengths and shows them in hours', () => {
    const { prefSummary, formatPrefTime } = require('@/components/GamePrefsSheet');
    expect(formatPrefTime(90)).toBe('90 min');
    expect(formatPrefTime(360)).toBe('6 h');
    expect(prefSummary({ preferredPlaytime: 480 })).toBe('8 h');
  });
});

describe('removing a play logged by mistake', () => {
  it('lists the play dates and removes one after a confirm', async () => {
    const day = 86400000;
    const now = Date.now();
    await act(async () => {
      usePlaysStore.setState({ plays: { '13': { count: 3, last: now, recent: [now, now - 3 * day, now - 9 * day] } }, loaded: true, lastLogged: null });
    });
    const tree = await render();
    expect(textOf(tree)).toContain('Played 3 times · last today');
    expect(textOf(tree)).not.toContain('Remove');
    await act(async () => pressByLabel(tree, 'Played 3 times · last today. Play history'));
    const removes = tree.root.findAll((n) => typeof n.props.onPress === 'function' && /^Remove the play on /.test(n.props.accessibilityLabel ?? ''));
    expect(removes.length).toBeGreaterThanOrEqual(3);

    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await act(async () => removes[0].props.onPress());
    const buttons = alert.mock.calls[0][2] as { text: string; onPress?: () => void }[];
    expect(alert.mock.calls[0][0]).toBe('Remove this play?');
    expect(usePlaysStore.getState().plays['13'].count).toBe(3); // nothing until confirmed
    await act(async () => buttons.find((b) => b.text === 'Remove')!.onPress!());
    alert.mockRestore();

    const e = usePlaysStore.getState().plays['13'];
    expect(e.count).toBe(2);
    expect(e.last).toBe(now - 3 * day); // the next most recent play takes over
    expect(textOf(tree)).toContain('Played twice · last 3 days ago');
  });

  it('lists plays that are only on BGG as such, without Remove, and counts a play in both once', async () => {
    const now = Date.now();
    const today = dayOfTime(now);
    await act(async () => {
      usePlaysStore.setState({ plays: { '13': { count: 1, last: now, recent: [now] } }, loaded: true, lastLogged: null });
      useSettingsStore.setState({ bggUsername: 'Me', useBggPlays: true });
      useBggPlaysStore.setState({ saved: { user: 'me', readAt: now, fullAt: now, games: { '13': [[today, 1], [today - 4, 2]] } }, loaded: true });
    });
    const tree = await render();
    await act(async () => pressByLabel(tree, 'Played 3 times · last today. Play history'));
    expect(textOf(tree)).toContain('2 on BGG');
    expect(textOf(tree).match(/Remove/g)).toHaveLength(1);
    // Off, or for another username, only the phone's count.
    await act(async () => useSettingsStore.setState({ useBggPlays: false }));
    expect(textOf(tree)).toContain('Played once · today');
    await act(async () => useSettingsStore.setState({ bggUsername: 'you', useBggPlays: true }));
    expect(textOf(tree)).toContain('Played once · today');
    await act(async () => {
      useSettingsStore.setState({ bggUsername: '' });
      useBggPlaysStore.setState({ saved: null });
    });
  });

  it('says how many older plays are only counted', async () => {
    const now = Date.now();
    await act(async () => {
      usePlaysStore.setState({ plays: { '13': { count: 12, last: now, recent: [now] } }, loaded: true, lastLogged: null });
    });
    const tree = await render();
    await act(async () => pressByLabel(tree, 'Played 12 times · last today. Play history'));
    expect(textOf(tree)).toContain('And 11 older plays.');
  });
});
