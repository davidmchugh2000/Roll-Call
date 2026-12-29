import type { ComplexityLabel, GameEntry, GamePref } from '@/types/bgg';
import {
  PLAYER_CHIPS,
  playerChipActive,
  playerChipLabel,
  playerChipSpoken,
  playerCountMeansAtLeast,
  suggestExpansion,
  buildRollPool,
  countLeftOutByPoll,
  gamesOfPlayers,
  filterGames,
  gameMatchesFilters,
  preferredPlayerCounts,
  MAX_TIME_ANY,
  type CollectionFilterOptions,
} from '@/services/rollFilter';
import { complexityLabel } from '@/services/xmlParser';

const ALL: ComplexityLabel[] = ['Light', 'Medium Light', 'Medium', 'Medium Heavy', 'Heavy'];

function game(overrides: Partial<GameEntry> = {}): GameEntry {
  return {
    bggId: '1',
    title: 'Test Game',
    thumbnail: '',
    image: '',
    minPlayers: 2,
    maxPlayers: 4,
    minPlaytime: 30,
    maxPlaytime: 60,
    averageWeight: 2.2,
    complexityLabel: 'Medium Light',
    playerPollData: [],
    yearPublished: 2020,
    description: '',
    isExpansion: false,
    expansionIds: [],
    enabled: true,
    source: 'own',
    ...overrides,
  };
}

const anyFilters: CollectionFilterOptions = {
  playerCount: null,
  complexityLabels: [...ALL],
  minTime: 0,
  maxTime: 240,
  notRecommendedThreshold: 40,
  includeExpansions: false,
  includeFriendGames: false,
};

function matches(g: GameEntry, opts: Partial<CollectionFilterOptions> = {}, pref?: GamePref) {
  return gameMatchesFilters(g, pref, { ...anyFilters, ...opts });
}

describe('complexityLabel', () => {
  it.each([
    [1.0, 'Light'],
    [1.99, 'Light'],
    [2.0, 'Medium Light'],
    [2.49, 'Medium Light'],
    [2.5, 'Medium'],
    [3.09, 'Medium'],
    [3.1, 'Medium Heavy'],
    [3.79, 'Medium Heavy'],
    [3.8, 'Heavy'],
    [5.0, 'Heavy'],
  ])('weight %p is %p', (weight, label) => {
    expect(complexityLabel(weight)).toBe(label);
  });
});

describe('gameMatchesFilters', () => {
  it('passes every game when all filters are "Any"', () => {
    expect(matches(game())).toBe(true);
    expect(matches(game({ averageWeight: 0, minPlaytime: 0, maxPlaytime: 0 }))).toBe(true);
  });

  describe('complexity', () => {
    it('keeps games whose label is selected', () => {
      expect(matches(game({ averageWeight: 2.2 }), { complexityLabels: ['Medium Light'] })).toBe(true);
      expect(matches(game({ averageWeight: 4.1 }), { complexityLabels: ['Light', 'Heavy'] })).toBe(true);
    });

    it('drops games whose label is not selected', () => {
      expect(matches(game({ averageWeight: 2.2 }), { complexityLabels: ['Heavy'] })).toBe(false);
    });

    it('includes unknown-weight games only when "Any" is selected', () => {
      const unknown = game({ averageWeight: 0 });
      expect(matches(unknown)).toBe(true);
      expect(matches(unknown, { complexityLabels: ['Light'] })).toBe(false);
    });

    it('uses the manual weight override instead of the BGG weight', () => {
      const g = game({ averageWeight: 1.5 });
      expect(matches(g, { complexityLabels: ['Heavy'] }, { manualWeight: 4.2 })).toBe(true);
      expect(matches(g, { complexityLabels: ['Light'] }, { manualWeight: 4.2 })).toBe(false);
    });

    it('lets a manual weight make an unknown-weight game eligible', () => {
      const g = game({ averageWeight: 0 });
      expect(matches(g, { complexityLabels: ['Medium'] }, { manualWeight: 2.8 })).toBe(true);
    });
  });

  describe('play time', () => {
    const g = game({ minPlaytime: 30, maxPlaytime: 60 });

    it('drops games that cannot run as long as the minimum', () => {
      expect(matches(g, { minTime: 60 })).toBe(true);
      expect(matches(g, { minTime: 90 })).toBe(false);
    });

    it('drops games whose longest time is over the maximum', () => {
      expect(matches(g, { maxTime: 60 })).toBe(true);
      expect(matches(g, { maxTime: 45 })).toBe(false);
      expect(matches(game({ minPlaytime: 60, maxPlaytime: 120 }), { maxTime: 60 })).toBe(false);
    });

    it('uses the shortest time for the maximum when no longest is listed, and keeps games with no time', () => {
      const shortestOnly = game({ minPlaytime: 90, maxPlaytime: 0 });
      expect(matches(shortestOnly, { maxTime: 60 })).toBe(false);
      expect(matches(shortestOnly, { maxTime: 90 })).toBe(true);
      expect(matches(game({ minPlaytime: 0, maxPlaytime: 0 }), { maxTime: 30 })).toBe(true);
    });

    it('treats a max of MAX_TIME_ANY as "Any"', () => {
      expect(matches(game({ minPlaytime: 300, maxPlaytime: 600 }), { maxTime: MAX_TIME_ANY })).toBe(true);
      expect(matches(game({ minPlaytime: 300, maxPlaytime: 600 }), { maxTime: 180 })).toBe(false);
    });

    it('handles marathon games: 4h and 6h are real limits, and "at least 6h" finds 6h+ games', () => {
      const epic = game({ minPlaytime: 360, maxPlaytime: 480 });
      const long = game({ minPlaytime: 180, maxPlaytime: 240 });
      expect(matches(epic, { maxTime: 240 })).toBe(false);
      expect(matches(long, { maxTime: 240 })).toBe(true);
      expect(matches(epic, { maxTime: 360 })).toBe(false);
      expect(matches(epic, { minTime: 360, maxTime: MAX_TIME_ANY })).toBe(true);
      expect(matches(long, { minTime: 360, maxTime: MAX_TIME_ANY })).toBe(false);
      // A per-game play time of 6h counts as 6h.
      expect(matches(long, { minTime: 360, maxTime: MAX_TIME_ANY }, { preferredPlaytime: 360 })).toBe(true);
    });

    it('does not drop games with unknown max play time on the minimum', () => {
      expect(matches(game({ minPlaytime: 0, maxPlaytime: 0 }), { minTime: 90 })).toBe(true);
    });

    it('uses the preferred play time override instead of the BGG range', () => {
      const pref: GamePref = { preferredPlaytime: 120 };
      expect(matches(g, { minTime: 90 }, pref)).toBe(true);
      expect(matches(g, { maxTime: 90 }, pref)).toBe(false);
      expect(matches(g, { minTime: 90, maxTime: 180 }, pref)).toBe(true);
      // Also for a game that BGG lists as longer.
      expect(matches(game({ minPlaytime: 60, maxPlaytime: 120 }), { maxTime: 60 }, { preferredPlaytime: 45 })).toBe(true);
    });
  });

  describe('player count', () => {
    it('keeps games whose BGG range includes the count', () => {
      const g = game({ minPlayers: 2, maxPlayers: 4 });
      expect(matches(g, { playerCount: 2 })).toBe(true);
      expect(matches(g, { playerCount: 4 })).toBe(true);
      expect(matches(g, { playerCount: 1 })).toBe(false);
      expect(matches(g, { playerCount: 5 })).toBe(false);
    });

    it('uses preferred player counts instead of the BGG range', () => {
      const g = game({ minPlayers: 2, maxPlayers: 4 });
      const pref: GamePref = { preferredPlayerCounts: [3, 4] };
      expect(matches(g, { playerCount: 3 }, pref)).toBe(true);
      expect(matches(g, { playerCount: 2 }, pref)).toBe(false);
    });

    it('lets preferred counts go outside the BGG range', () => {
      const g = game({ minPlayers: 2, maxPlayers: 4 });
      expect(matches(g, { playerCount: 6 }, { preferredPlayerCounts: [6] })).toBe(true);
    });

    it('falls back to the BGG range when preferred counts are empty', () => {
      const g = game({ minPlayers: 2, maxPlayers: 4 });
      expect(matches(g, { playerCount: 3 }, { preferredPlayerCounts: [] })).toBe(true);
      expect(matches(g, { playerCount: 5 }, { preferredPlayerCounts: [] })).toBe(false);
    });

    it('migrates the old single preferredPlayerCount pref', () => {
      const g = game({ minPlayers: 2, maxPlayers: 4 });
      const pref: GamePref = { preferredPlayerCount: 3 };
      expect(preferredPlayerCounts(pref)).toEqual([3]);
      expect(matches(g, { playerCount: 3 }, pref)).toBe(true);
      expect(matches(g, { playerCount: 2 }, pref)).toBe(false);
    });
  });

  describe('BGG player-count poll', () => {
    const withPoll = (notRecommended: number, total = 20, numPlayers = '4') =>
      game({
        minPlayers: 1,
        maxPlayers: 4,
        playerPollData: [
          { numPlayers, best: total - notRecommended, recommended: 0, notRecommended },
        ],
      });

    it('drops a count at or above the Not Recommended threshold', () => {
      expect(matches(withPoll(8), { playerCount: 4, notRecommendedThreshold: 40 })).toBe(false); // 40%
      expect(matches(withPoll(7), { playerCount: 4, notRecommendedThreshold: 40 })).toBe(true); // 35%
    });

    it('respects a custom threshold', () => {
      expect(matches(withPoll(8), { playerCount: 4, notRecommendedThreshold: 45 })).toBe(true);
      expect(matches(withPoll(5), { playerCount: 4, notRecommendedThreshold: 25 })).toBe(false);
    });

    it('ignores polls with fewer than 10 votes', () => {
      expect(matches(withPoll(9, 9), { playerCount: 4 })).toBe(true);
      expect(matches(withPoll(10, 10), { playerCount: 4 })).toBe(false);
    });

    it('matches "N+" poll entries', () => {
      expect(matches(withPoll(15, 20, '4+'), { playerCount: 4 })).toBe(false);
    });

    it('ignores the poll when there is no entry for the count', () => {
      expect(matches(withPoll(20, 20, '2'), { playerCount: 4 })).toBe(true);
    });

    it('skips the poll check when the threshold is null', () => {
      expect(matches(withPoll(20), { playerCount: 4, notRecommendedThreshold: null })).toBe(true);
    });

    it('skips the poll check when preferred counts are set', () => {
      expect(matches(withPoll(20), { playerCount: 4 }, { preferredPlayerCounts: [4] })).toBe(true);
    });
  });

  it('requires every filter to pass', () => {
    const g = game({ minPlayers: 2, maxPlayers: 4, averageWeight: 3.0, minPlaytime: 60, maxPlaytime: 90 });
    const opts = { playerCount: 3, complexityLabels: ['Medium' as const], minTime: 60, maxTime: 120 };
    expect(matches(g, opts)).toBe(true);
    expect(matches(g, { ...opts, playerCount: 5 })).toBe(false);
    expect(matches(g, { ...opts, complexityLabels: ['Light'] })).toBe(false);
    expect(matches(g, { ...opts, maxTime: 45 })).toBe(false);
  });
});

describe('filterGames', () => {
  const ids = (games: GameEntry[]) => games.map((g) => g.bggId);

  it('drops disabled games', () => {
    const games = [game({ bggId: 'a' }), game({ bggId: 'b', enabled: false })];
    expect(ids(filterGames(games, {}, anyFilters))).toEqual(['a']);
  });

  it('drops expansions unless includeExpansions is set', () => {
    const games = [game({ bggId: 'base' }), game({ bggId: 'exp', isExpansion: true })];
    expect(ids(filterGames(games, {}, anyFilters))).toEqual(['base']);
    expect(ids(filterGames(games, {}, { ...anyFilters, includeExpansions: true }))).toEqual(['base', 'exp']);
  });

  it('drops friend games unless includeFriendGames is set', () => {
    const games = [game({ bggId: 'mine' }), game({ bggId: 'theirs', source: 'friend' })];
    expect(ids(filterGames(games, {}, anyFilters))).toEqual(['mine']);
    expect(ids(filterGames(games, {}, { ...anyFilters, includeFriendGames: true }))).toEqual(['mine', 'theirs']);
  });

  it('applies each game\'s own prefs', () => {
    const games = [
      game({ bggId: 'a', minPlayers: 2, maxPlayers: 4 }),
      game({ bggId: 'b', minPlayers: 2, maxPlayers: 4 }),
    ];
    const prefs: Record<string, GamePref> = { b: { preferredPlayerCounts: [4] } };
    expect(ids(filterGames(games, prefs, { ...anyFilters, playerCount: 2 }))).toEqual(['a']);
  });

  it('returns an empty list when nothing matches', () => {
    expect(filterGames([game()], {}, { ...anyFilters, playerCount: 10 })).toEqual([]);
  });
});

describe('filterGames: v1.1 rules', () => {
  const ids = (games: GameEntry[]) => games.map((g) => g.bggId);
  const withExp = { ...anyFilters, includeExpansions: true };

  it('mechanism filter keeps games with any selected mechanism; empty means any', () => {
    const games = [
      game({ bggId: 'a', mechanisms: ['Dice Rolling', 'Drafting'] }),
      game({ bggId: 'b', mechanisms: ['Worker Placement'] }),
      game({ bggId: 'c' }), // old cache entry with no mechanisms
    ];
    expect(ids(filterGames(games, {}, { ...anyFilters, mechanismFilter: ['Drafting'] }))).toEqual(['a']);
    expect(
      ids(filterGames(games, {}, { ...anyFilters, mechanismFilter: ['Drafting', 'Worker Placement'] }))
    ).toEqual(['a', 'b']);
    expect(ids(filterGames(games, {}, { ...anyFilters, mechanismFilter: [] }))).toEqual(['a', 'b', 'c']);
  });

  it('widens a base game\'s player range with its owned expansions', () => {
    const games = [
      game({ bggId: 'base', minPlayers: 3, maxPlayers: 4, expansionIds: ['ext', 'notOwned'] }),
      game({ bggId: 'ext', isExpansion: true, parentGameId: 'base', minPlayers: 5, maxPlayers: 6 }),
    ];
    expect(ids(filterGames(games, {}, { ...anyFilters, playerCount: 6 }))).toEqual(['base']);
    expect(ids(filterGames(games, {}, { ...anyFilters, playerCount: 2 }))).toEqual([]);
  });

  it('a disabled owned expansion still widens the range (as in v1.1)', () => {
    const games = [
      game({ bggId: 'base', maxPlayers: 4, expansionIds: ['ext'] }),
      game({ bggId: 'ext', isExpansion: true, parentGameId: 'base', minPlayers: 5, maxPlayers: 6, enabled: false }),
    ];
    expect(ids(filterGames(games, {}, { ...anyFilters, playerCount: 6 }))).toEqual(['base']);
  });

  it('never rolls a player count extension on its own, even with includeExpansions', () => {
    const games = [
      game({ bggId: 'base', maxPlayers: 4, expansionIds: ['ext', 'big'] }),
      game({ bggId: 'ext', isExpansion: true, parentGameId: 'base', minPlayers: 5, maxPlayers: 6 }),
      game({ bggId: 'big', isExpansion: true, parentGameId: 'base', minPlayers: 2, maxPlayers: 4 }),
    ];
    expect(ids(filterGames(games, {}, withExp))).toEqual(['base', 'big']);
  });

  it('finds the parent through expansionIds when parentGameId is not in the collection', () => {
    const games = [
      game({ bggId: 'base', maxPlayers: 4, expansionIds: ['ext'] }),
      game({ bggId: 'ext', isExpansion: true, parentGameId: undefined, minPlayers: 5, maxPlayers: 6 }),
    ];
    expect(ids(filterGames(games, {}, withExp))).toEqual(['base']);
  });

  it('finds the owned base game when the saved parent is one you do not own', () => {
    const games = [
      game({ bggId: 'base', maxPlayers: 4, expansionIds: ['ext'] }),
      game({ bggId: 'ext', isExpansion: true, parentGameId: 'notOwned', minPlayers: 5, maxPlayers: 6 }),
    ];
    expect(ids(filterGames(games, {}, withExp))).toEqual(['base']);
  });

  it('never rolls an expansion of an expansion', () => {
    const games = [
      game({ bggId: 'base', expansionIds: ['exp'] }),
      game({ bggId: 'exp', isExpansion: true, parentGameId: 'base', expansionIds: ['expexp'] }),
      game({ bggId: 'expexp', isExpansion: true, parentGameId: 'exp' }),
    ];
    expect(ids(filterGames(games, {}, withExp))).toEqual(['base', 'exp']);
  });

  it('rolls an expansion whose parent is unknown when includeExpansions is set', () => {
    const games = [game({ bggId: 'orphan', isExpansion: true, parentGameId: 'missing' })];
    expect(ids(filterGames(games, {}, withExp))).toEqual(['orphan']);
    expect(ids(filterGames(games, {}, anyFilters))).toEqual([]);
  });
});

describe('buildRollPool', () => {
  const ids = (games: GameEntry[]) => games.map((g) => g.bggId);
  const friend = (overrides: Partial<GameEntry> = {}) =>
    game({ source: 'friend', friendUsername: 'bob', ...overrides });
  const poolIds = (own: GameEntry[], friends: GameEntry[], opts: Partial<CollectionFilterOptions> = {}, prefs: Record<string, GamePref> = {}) =>
    ids(buildRollPool(own, friends, prefs, { ...anyFilters, ...opts }));

  it('applies the Mechanism filter to friend games too', () => {
    const friends = [
      friend({ bggId: 'deck', mechanisms: ['Deck Building'] }),
      friend({ bggId: 'dice', mechanisms: ['Dice Rolling'] }),
      friend({ bggId: 'none' }),
    ];
    expect(poolIds([], friends, { mechanismFilter: ['Deck Building'] })).toEqual(['deck']);
    expect(poolIds([], friends).sort()).toEqual(['deck', 'dice', 'none']);
  });

  it('counts a game you and a friend both own once, keeping your copy', () => {
    const mine = game({ bggId: '7' });
    const pool = buildRollPool([mine], [friend({ bggId: '7' })], {}, anyFilters);
    expect(pool).toHaveLength(1);
    expect(pool[0].source).toBe('own');
  });

  it('counts a game two friends own once', () => {
    const friends = [friend({ bggId: '7' }), friend({ bggId: '7', friendUsername: 'cat' })];
    expect(poolIds([], friends)).toEqual(['7']);
  });

  it('does not add a friend copy of a game you excluded or filtered out', () => {
    const disabled = game({ bggId: '1', enabled: false });
    const tooLong = game({ bggId: '2', minPlaytime: 120, maxPlaytime: 180 });
    const friends = [friend({ bggId: '1' }), friend({ bggId: '2', minPlaytime: 20, maxPlaytime: 30 })];
    expect(poolIds([disabled, tooLong], friends, { maxTime: 60 })).toEqual([]);
  });

  // David, Dec 11: with only friends picked, their expansions never showed.
  it('rolls friend expansions with Expansions on, also when only friends are playing', () => {
    const friends = [
      friend({ bggId: 'cat', title: 'Catan' }),
      friend({ bggId: 'sea', title: 'Catan: Seafarers', isExpansion: true, parentGameId: 'cat' }),
    ];
    expect(poolIds([], friends, { includeExpansions: true }).sort()).toEqual(['cat', 'sea']);
    expect(poolIds([], friends, { includeExpansions: false })).toEqual(['cat']);
    const { ownGames, friendGames } = gamesOfPlayers([game({ bggId: 'mine' })], [{ username: 'bob', games: friends }], {
      meIsPlaying: false,
      playingFriends: ['bob'],
    });
    expect(poolIds(ownGames, friendGames, { includeExpansions: true }).sort()).toEqual(['cat', 'sea']);
  });

  it('never rolls a friend player-count extension on its own, with the base owned by anyone playing', () => {
    const ext = friend({ bggId: 'ext', isExpansion: true, parentGameId: 'base', minPlayers: 5, maxPlayers: 6 });
    expect(poolIds([game({ bggId: 'base', maxPlayers: 4 })], [ext], { includeExpansions: true })).toEqual(['base']);
    expect(poolIds([], [friend({ bggId: 'base', maxPlayers: 4 }), ext], { includeExpansions: true })).toEqual(['base']);
  });

  it("a friend's expansion widens the player count of a base game someone else owns", () => {
    const catan = game({ bggId: 'cat', minPlayers: 3, maxPlayers: 4, expansionIds: ['ext'] });
    const ext = friend({ bggId: 'ext', isExpansion: true, parentGameId: 'cat', minPlayers: 5, maxPlayers: 6 });
    expect(poolIds([catan], [ext], { playerCount: 6 })).toEqual(['cat']);
    expect(poolIds([catan], [], { playerCount: 6 })).toEqual([]);
  });

  it('applies your prefs to friend games and skips disabled games', () => {
    const friends = [
      friend({ bggId: 'a' }),
      friend({ bggId: 'b', enabled: false }),
      friend({ bggId: 'x', isExpansion: true, parentGameId: 'a' }),
    ];
    expect(poolIds([], friends, { includeExpansions: true })).toEqual(['a', 'x']);
    expect(poolIds([], friends, { playerCount: 2 }, { a: { preferredPlayerCounts: [4] } })).toEqual([]);
  });

  it('applies the BGG poll check to friend games that have poll data', () => {
    const poll = [{ numPlayers: '4', best: 0, recommended: 0, notRecommended: 20 }];
    const own = [game({ bggId: 'o', playerPollData: poll })];
    const friends = [
      friend({ bggId: 'f', playerPollData: poll }),
      friend({ bggId: 'g', playerPollData: [] }),
    ];
    expect(poolIds(own, friends, { playerCount: 4 })).toEqual(['g']);
  });
});

describe('countLeftOutByPoll', () => {
  const dislikedAt4 = [{ numPlayers: '4', best: 0, recommended: 0, notRecommended: 20 }];
  const lovedAt4 = [{ numPlayers: '4', best: 20, recommended: 0, notRecommended: 0 }];
  const four = { ...anyFilters, playerCount: 4 };
  const own = [
    game({ bggId: '1', playerPollData: dislikedAt4 }),
    game({ bggId: '2', playerPollData: dislikedAt4, averageWeight: 4.5 }),
    game({ bggId: '3', playerPollData: lovedAt4 }),
    game({ bggId: '4', playerPollData: dislikedAt4, maxPlayers: 3 }),
    game({ bggId: '5', playerPollData: dislikedAt4, enabled: false }),
  ];

  it('counts only games that nothing but the poll keeps out', () => {
    // Not 3 (liked), 4 (can't be played with 4) or 5 (switched off).
    expect(countLeftOutByPoll(own, [], {}, four)).toBe(2);
    // The heavy one no longer matches anyway.
    expect(countLeftOutByPoll(own, [], {}, { ...four, complexityLabels: ['Medium Light'] })).toBe(1);
    // Your own preferred counts replace the poll.
    expect(countLeftOutByPoll(own, [], { '1': { preferredPlayerCounts: [4] } as GamePref }, four)).toBe(1);
  });

  it('matches what bringing them back adds to the pool', () => {
    const size = (threshold: number | null) => buildRollPool(own, [], {}, { ...four, notRecommendedThreshold: threshold }).length;
    expect(size(null) - size(40)).toBe(countLeftOutByPoll(own, [], {}, four));
  });

  it("counts a friend's game once, and not when a copy without poll data is still rolled", () => {
    const friend = (bggId: string, friendUsername: string, playerPollData = dislikedAt4) =>
      game({ bggId, source: 'friend', friendUsername, playerPollData });
    expect(countLeftOutByPoll(own, [friend('1', 'sam'), friend('9', 'sam'), friend('9', 'bob')], {}, four)).toBe(3);
    expect(countLeftOutByPoll([], [friend('9', 'sam'), friend('9', 'bob', [])], {}, four)).toBe(0);
  });

  it('is 0 with Any players, with 8 or more, and once they are brought back', () => {
    expect(countLeftOutByPoll(own, [], {}, { ...four, playerCount: null })).toBe(0);
    expect(countLeftOutByPoll(own, [], {}, { ...four, playerCountAtLeast: true })).toBe(0);
    expect(countLeftOutByPoll(own, [], {}, { ...four, notRecommendedThreshold: null })).toBe(0);
  });
});

describe('Players chips', () => {
  it('goes Any, 1 to 7, then 8+', () => {
    expect(PLAYER_CHIPS.map(playerChipLabel)).toEqual(['Any', '1', '2', '3', '4', '5', '6', '7', '8+']);
  });

  it('lights 8+ for 8 or more, and only the exact chip below that', () => {
    expect(playerChipActive(8, 8)).toBe(true);
    expect(playerChipActive(8, 11)).toBe(true);
    expect(playerChipActive(8, 7)).toBe(false);
    expect(playerChipActive(7, 7)).toBe(true);
    expect(playerChipActive(7, 8)).toBe(false);
    expect(playerChipActive(null, null)).toBe(true);
    expect(playerChipActive(null, 3)).toBe(false);
    expect(playerChipActive(8, null)).toBe(false);
  });

  it('is spoken as "8 or more players"', () => {
    expect(playerChipSpoken(8)).toBe('8 or more players');
    expect(playerChipSpoken(1)).toBe('1 player');
    expect(playerChipSpoken(null)).toBe('Any number of players');
  });

  it('keeps counts above 6 from Who\'s playing working in the filter', () => {
    const big = game({ bggId: 'big', minPlayers: 2, maxPlayers: 10 });
    const small = game({ bggId: 'small', minPlayers: 2, maxPlayers: 4 });
    expect(filterGames([big, small], {}, { ...anyFilters, playerCount: 9, includeFriendGames: false }).map((g) => g.bggId)).toEqual(['big']);
  });

  it('8+ picked by hand means 8 or more (L24); a count from Who\'s playing stays exact', () => {
    expect(playerCountMeansAtLeast(8, true)).toBe(true);
    expect(playerCountMeansAtLeast(8, false)).toBe(false);
    expect(playerCountMeansAtLeast(7, true)).toBe(false);
    expect(playerCountMeansAtLeast(null, true)).toBe(false);
    const party = game({ minPlayers: 10, maxPlayers: 20 });
    expect(matches(party, { playerCount: 8, playerCountAtLeast: true })).toBe(true);
    expect(matches(party, { playerCount: 8 })).toBe(false); // 8 people can't play it
    expect(matches(game({ minPlayers: 2, maxPlayers: 8 }), { playerCount: 8, playerCountAtLeast: true })).toBe(true);
    expect(matches(game({ minPlayers: 2, maxPlayers: 7 }), { playerCount: 8, playerCountAtLeast: true })).toBe(false);
    // Preferred counts: any of them at 8 or more.
    expect(matches(party, { playerCount: 8, playerCountAtLeast: true }, { preferredPlayerCounts: [4, 6] })).toBe(false);
    expect(matches(game(), { playerCount: 8, playerCountAtLeast: true }, { preferredPlayerCounts: [4, 9] })).toBe(true);
  });
});

describe('suggestExpansion', () => {
  const base = game({ bggId: 'b', title: 'Catan', expansionIds: ['e1', 'e2'] });
  const exp = (bggId: string, title: string, extra: Partial<GameEntry> = {}) =>
    game({ bggId, title, isExpansion: true, parentGameId: 'b', ...extra });

  it('is null when no expansion is owned', () => {
    expect(suggestExpansion(base, [base])).toBeNull();
  });

  it('names an owned expansion without the base title', () => {
    expect(suggestExpansion(base, [base, exp('e1', 'Catan: Seafarers')], () => 0)).toBe('Seafarers');
    expect(suggestExpansion(base, [base, exp('e1', 'Catan - Cities & Knights')], () => 0)).toBe('Cities & Knights');
    expect(suggestExpansion(base, [base, exp('e1', 'Seafarers of Catan')], () => 0)).toBe('Seafarers of Catan');
  });

  it('picks at random among several, with the random value choosing', () => {
    const all = [base, exp('e1', 'Catan: A'), exp('e2', 'Catan: B')];
    expect(suggestExpansion(base, all, () => 0)).toBe('A');
    expect(suggestExpansion(base, all, () => 0.99)).toBe('B');
  });

  it('skips switched-off expansions and expansions themselves', () => {
    expect(suggestExpansion(base, [exp('e1', 'Catan: A', { enabled: false })])).toBeNull();
    expect(suggestExpansion(exp('e1', 'Catan: A'), [exp('e2', 'Catan: B')])).toBeNull();
  });

  it("suggests a playing friend's expansion, also for a friend's base game", () => {
    const fromBob = exp('e1', 'Catan: A', { source: 'friend', friendUsername: 'bob' });
    expect(suggestExpansion(base, [fromBob], () => 0)).toBe('A');
    expect(suggestExpansion({ ...base, source: 'friend', friendUsername: 'bob' }, [fromBob], () => 0)).toBe('A');
  });

  it('finds expansions by parentGameId when the base does not list them', () => {
    const lone = game({ bggId: 'b', title: 'Catan', expansionIds: [] });
    expect(suggestExpansion(lone, [exp('x', 'Catan: X')], () => 0)).toBe('X');
  });
});
