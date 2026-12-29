import type { ComplexityLabel, GameEntry, GamePref } from '@/types/bgg';
import { complexityLabel } from './xmlParser';

/** Number of complexity labels; selecting all of them means "Any". */
export const COMPLEXITY_LABEL_COUNT = 5;

/** Every complexity label, lightest first. */
export const ALL_COMPLEXITY: ComplexityLabel[] = ['Light', 'Medium Light', 'Medium', 'Medium Heavy', 'Heavy'];

/**
 * The labels after tapping one: from "Any" (all of them) only that one is
 * kept; after that taps add and remove, and removing the last means "Any".
 */
export function toggleLabel(current: ComplexityLabel[], label: ComplexityLabel): ComplexityLabel[] {
  if (current.length === ALL_COMPLEXITY.length) return [label];
  const next = current.includes(label) ? current.filter((l) => l !== label) : [...current, label];
  return next.length > 0 ? next : [...ALL_COMPLEXITY];
}

/**
 * Slider ceiling for play time. A max of this value means "Any" (no limit);
 * the stop below it is 6 hours. Builds before 1.1 used 240 for Any.
 */
export const MAX_TIME_ANY = 480;
/** Play time stops in minutes for the Roll slider: 0 at the low end means no minimum, the top stop means any length. */
export const TIME_STEPS = [0, 30, 45, 60, 90, 120, 180, 240, 360, MAX_TIME_ANY];
/** The "Any" value older saved filters used, before the 4h and 6h stops. */
export const OLD_MAX_TIME_ANY = 240;

/** Minimum BGG poll votes before the "Not Recommended" check applies. */
export const MIN_POLL_VOTES = 10;

export type RollFilterOptions = {
  playerCount: number | null;
  complexityLabels: ComplexityLabel[];
  minTime: number;
  maxTime: number;
  /**
   * Exclude a game when this % (or more) of BGG voters rate the chosen player
   * count "Not Recommended". Pass null to skip the poll check entirely.
   */
  notRecommendedThreshold: number | null;
  /**
   * `playerCount` means "this many or more" (the "8+" chip, picked by hand):
   * a game passes when it plays some count at or above it (L24).
   */
  playerCountAtLeast?: boolean;
};

/** Resolves per-game preferred player counts, migrating the old single-value pref. */
export function preferredPlayerCounts(pref: GamePref | undefined): number[] | null {
  return (
    pref?.preferredPlayerCounts ??
    (pref?.preferredPlayerCount != null ? [pref.preferredPlayerCount] : null)
  );
}

export type PlayerRange = { min: number; max: number };

/**
 * The weight the Roll filter, the result card and the collection sort go by:
 * your own complexity rating when you set one, else BGG's. 0 means unknown
 * (no weight, or a bad value such as a missing or non-numeric one).
 */
export function effectiveWeight(game: Pick<GameEntry, 'averageWeight'>, pref: GamePref | undefined): number {
  const known = (w: number | null | undefined) => (typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : 0);
  return known(pref?.manualWeight) || known(game.averageWeight);
}

/**
 * Whether a single game passes the roll filters (complexity, play time,
 * player count). Does not look at enabled / expansion / source / mechanism
 * flags. `range` overrides the game's own player range (see effectivePlayerRange).
 */
export function gameMatchesFilters(
  game: GameEntry,
  pref: GamePref | undefined,
  opts: RollFilterOptions,
  range: PlayerRange = { min: game.minPlayers, max: game.maxPlayers }
): boolean {
  const { playerCount, complexityLabels, minTime, maxTime, notRecommendedThreshold } = opts;

  // Complexity: "Any" (all labels) includes unknown-weight games;
  // a specific selection excludes games with no known weight.
  const weight = effectiveWeight(game, pref);
  const isAnyComplexity = new Set(complexityLabels).size >= COMPLEXITY_LABEL_COUNT;
  if (!isAnyComplexity) {
    if (weight === 0) return false;
    if (!complexityLabels.includes(complexityLabel(weight))) return false;
  }

  // Play time: a preferred play time overrides the BGG range.
  const prefPlaytime = pref?.preferredPlaytime ?? null;
  if (prefPlaytime != null) {
    if (minTime > 0 && prefPlaytime < minTime) return false;
    if (maxTime < MAX_TIME_ANY && prefPlaytime > maxTime) return false;
  } else {
    if (minTime > 0 && game.maxPlaytime > 0 && game.maxPlaytime < minTime) return false;
    // The maximum is about finishing in time, so the longest listed time counts
    // (the shortest when BGG lists no longest).
    if (maxTime < MAX_TIME_ANY && Math.max(game.minPlaytime, game.maxPlaytime) > maxTime) return false;
  }

  // Player count: preferred counts override the BGG range and poll.
  if (playerCount !== null && opts.playerCountAtLeast) {
    // "8 or more": any count from playerCount up. The poll check is about one
    // exact count, so it doesn't apply here.
    const prefPcs = preferredPlayerCounts(pref);
    if (prefPcs && prefPcs.length > 0) {
      if (!prefPcs.some((c) => c >= playerCount)) return false;
    } else if (range.max < playerCount) {
      return false;
    }
  } else if (playerCount !== null) {
    const prefPcs = preferredPlayerCounts(pref);
    if (prefPcs && prefPcs.length > 0) {
      if (!prefPcs.includes(playerCount)) return false;
    } else {
      const inRange = range.min <= playerCount && range.max >= playerCount;
      if (!inRange) return false;

      if (notRecommendedThreshold != null && game.playerPollData.length > 0) {
        const poll = game.playerPollData.find(
          (p) => p.numPlayers === String(playerCount) || p.numPlayers === `${playerCount}+`
        );
        if (poll) {
          const total = poll.best + poll.recommended + poll.notRecommended;
          if (total >= MIN_POLL_VOTES) {
            const notRecPct = (poll.notRecommended / total) * 100;
            if (notRecPct >= notRecommendedThreshold) return false;
          }
        }
      }
    }
  }

  return true;
}

export type CollectionFilterOptions = RollFilterOptions & {
  includeExpansions: boolean;
  includeFriendGames: boolean;
  /** Keep only games with at least one of these mechanisms. Empty = any. */
  mechanismFilter?: string[];
};

/** Finds an expansion's parent: by parentGameId when that game is there, else by a base game listing it in expansionIds. */
export function findParent(
  game: GameEntry,
  byId: Map<string, GameEntry>,
  parentOf: Map<string, GameEntry>
): GameEntry | undefined {
  return (game.parentGameId ? byId.get(game.parentGameId) : undefined) ?? parentOf.get(game.bggId);
}

/**
 * An expansion that can never be rolled on its own: an expansion of an
 * expansion, or a player count extension (needs more players than its parent
 * supports, e.g. a 5-6 player extension).
 */
export function isNeverRollable(game: GameEntry, parent: GameEntry | undefined): boolean {
  if (!game.isExpansion || !parent) return false;
  return parent.isExpansion || game.minPlayers > parent.maxPlayers;
}

/** A game's player range widened by the owned expansions it lists. */
export function effectivePlayerRange(game: GameEntry, byId: Map<string, GameEntry>): PlayerRange {
  const owned = (game.expansionIds ?? [])
    .map((id) => byId.get(id))
    .filter((g): g is GameEntry => g != null);
  return {
    min: Math.min(game.minPlayers, ...owned.map((e) => e.minPlayers)),
    max: Math.max(game.maxPlayers, ...owned.map((e) => e.maxPlayers)),
  };
}

/** Filters a collection down to the games eligible for a roll. */
export function filterGames(
  games: GameEntry[],
  gamePrefs: Record<string, GamePref>,
  opts: CollectionFilterOptions,
  /**
   * Where an expansion's base game is looked up (default: `games`). A friend's
   * expansion can be played on a base game anyone at the table owns.
   */
  parentLookup: GameEntry[] = games
): GameEntry[] {
  const byId = new Map(games.map((g) => [g.bggId, g]));
  const parentById = parentLookup === games ? byId : new Map(parentLookup.map((g) => [g.bggId, g]));
  const parentOf = new Map<string, GameEntry>();
  for (const g of parentLookup) {
    if (g.isExpansion) continue;
    for (const id of g.expansionIds ?? []) if (!parentOf.has(id)) parentOf.set(id, g);
  }
  const mechanisms = opts.mechanismFilter ?? [];

  return games.filter((game) => {
    if (!game.enabled) return false;
    if (!opts.includeFriendGames && game.source === 'friend') return false;
    if (isNeverRollable(game, findParent(game, parentById, parentOf))) return false;
    if (!opts.includeExpansions && game.isExpansion) return false;
    if (mechanisms.length > 0 && !game.mechanisms?.some((m) => mechanisms.includes(m))) return false;
    return gameMatchesFilters(game, gamePrefs[game.bggId], opts, effectivePlayerRange(game, parentById));
  });
}

export type RollPoolOptions = Omit<CollectionFilterOptions, 'includeFriendGames'>;

/**
 * The games a roll picks from: your eligible games plus your enabled friends'
 * eligible games, each game once. Friend games go through the same filters
 * (mechanisms and the BGG poll check included, when their poll data is
 * present). With expansions on, friends' expansions roll too, like yours;
 * their base game is looked up across everyone playing.
 * A game you own is decided by your own copy and prefs, so a friend's copy
 * never adds it back (or twice); a game two friends own counts once.
 */
export function buildRollPool(
  ownGames: GameEntry[],
  friendGames: GameEntry[],
  gamePrefs: Record<string, GamePref>,
  opts: RollPoolOptions
): GameEntry[] {
  // Everyone playing brings their games: an expansion's base game, and the
  // expansions that widen a base game's player count, are looked up across
  // all of them.
  const everyone = [...ownGames, ...friendGames];
  const pool = filterGames(ownGames, gamePrefs, { ...opts, includeFriendGames: false }, everyone);
  if (friendGames.length === 0) return pool;

  // Filter each friend's games on their own list (a friend's disabled games
  // stay theirs), with parents and expansions looked up across everyone.
  const byFriend = new Map<string, GameEntry[]>();
  for (const g of friendGames) {
    const key = g.friendUsername ?? '';
    const list = byFriend.get(key);
    if (list) list.push(g);
    else byFriend.set(key, [g]);
  }

  const seen = new Set(ownGames.map((g) => g.bggId));
  const friendOpts: CollectionFilterOptions = { ...opts, includeFriendGames: true };
  for (const games of byFriend.values()) {
    for (const g of filterGames(games, gamePrefs, friendOpts, everyone)) {
      if (seen.has(g.bggId)) continue;
      seen.add(g.bggId);
      pool.push(g);
    }
  }
  return pool;
}

/**
 * How many games only the poll check ("Not Recommended" at the chosen count)
 * keeps out of the roll pool: they pass every other filter. Always 0 with
 * "Any" players or "8 or more", where the check doesn't apply.
 */
export function countLeftOutByPoll(
  ownGames: GameEntry[],
  friendGames: GameEntry[],
  gamePrefs: Record<string, GamePref>,
  opts: RollPoolOptions
): number {
  if (opts.playerCount === null || opts.playerCountAtLeast || opts.notRecommendedThreshold === null) return 0;
  const size = (o: RollPoolOptions) => buildRollPool(ownGames, friendGames, gamePrefs, o).length;
  return size({ ...opts, notRecommendedThreshold: null }) - size(opts);
}

/** Who's playing tonight: you, plus friends by username. */
export type WhoIsPlaying = { meIsPlaying: boolean; playingFriends: string[] };

/**
 * The collections a Game Night roll draws from: yours if you're playing, plus
 * the picked friends' games. Names of friends who were removed are ignored.
 * If nobody valid is picked, it falls back to just you. Feed the result to
 * buildRollPool, which filters and dedupes.
 */
export function gamesOfPlayers(
  ownGames: GameEntry[],
  friends: { username: string; games: GameEntry[] }[],
  who: WhoIsPlaying
): { ownGames: GameEntry[]; friendGames: GameEntry[] } {
  const picked = friends.filter((f) => who.playingFriends.includes(f.username));
  const me = who.meIsPlaying || picked.length === 0;
  return {
    ownGames: me ? ownGames : [],
    friendGames: picked.flatMap((f) => f.games),
  };
}

/**
 * Player count implied by who's playing: the number of people picked (you
 * included). Just you on your own (the default) means "Any", so the default
 * picker and the default filters agree.
 */
export function playerCountForPeople(who: WhoIsPlaying): number | null {
  const n = (who.meIsPlaying ? 1 : 0) + who.playingFriends.length;
  if (n === 0) return null;
  if (n === 1 && who.meIsPlaying) return null;
  return n;
}

export type PlayerCountFit = 'best' | 'ok' | 'poor';

/**
 * How well a game plays at a count, from the BGG player-count poll: "best"
 * when Best has the most votes, "ok" when Best + Recommended beat Not
 * Recommended, else "poor". Null without a poll entry for that count, or with
 * fewer than MIN_POLL_VOTES votes.
 */
export function playerCountFit(game: GameEntry, count: number | null): PlayerCountFit | null {
  if (count == null || !game.playerPollData?.length) return null;
  const poll =
    game.playerPollData.find((p) => p.numPlayers === String(count)) ??
    game.playerPollData.find((p) => p.numPlayers === `${count}+`);
  if (!poll) return null;
  const total = poll.best + poll.recommended + poll.notRecommended;
  if (total < MIN_POLL_VOTES) return null;
  if (poll.best >= poll.recommended && poll.best >= poll.notRecommended) return 'best';
  if (poll.best + poll.recommended > poll.notRecommended) return 'ok';
  return 'poor';
}

/** "Best with 4", "OK with 4" or "Not great with 4". */
export function playerCountFitLabel(fit: PlayerCountFit, count: number): string {
  const prefix = fit === 'best' ? 'Best' : fit === 'ok' ? 'OK' : 'Not great';
  return `${prefix} with ${count}`;
}

/** The Players chips: Any, 1 to 7, and the last one meaning that many or more. */
export const PLAYER_CHIPS: (number | null)[] = [null, 1, 2, 3, 4, 5, 6, 7, 8];
export const PLAYER_CHIP_MAX = 8;

export function playerChipLabel(chip: number | null): string {
  return chip === null ? 'Any' : chip >= PLAYER_CHIP_MAX ? `${PLAYER_CHIP_MAX}+` : String(chip);
}

export function playerChipSpoken(chip: number | null): string {
  if (chip === null) return 'Any number of players';
  if (chip >= PLAYER_CHIP_MAX) return `${PLAYER_CHIP_MAX} or more players`;
  return chip === 1 ? '1 player' : `${chip} players`;
}

/**
 * Whether Players means "this many or more": only the last chip ("8+") picked
 * by hand. A count from Who's playing is how many people there are, exactly.
 */
export function playerCountMeansAtLeast(playerCount: number | null, manual: boolean): boolean {
  return manual && playerCount !== null && playerCount >= PLAYER_CHIP_MAX;
}

/** The last chip lights up for 8 and above (Who's playing can set 9, 10, ...). */
export function playerChipActive(chip: number | null, playerCount: number | null): boolean {
  if (chip === null) return playerCount === null;
  if (chip >= PLAYER_CHIP_MAX) return playerCount !== null && playerCount >= PLAYER_CHIP_MAX;
  return playerCount === chip;
}

/**
 * For a rolled base game: the short name of one random switched-on expansion
 * in `owned` ("Seafarers" for "Catan: Seafarers"), or null when there is
 * none. Pass the games of everyone playing, so a friend's copy (base game or
 * expansion) counts when that friend is playing. `rand` returns [0, 1).
 * `keep` is the name suggested before: it stays while it is still available.
 */
export function suggestExpansion(
  game: GameEntry,
  owned: GameEntry[],
  rand: () => number = Math.random,
  keep?: string | null
): string | null {
  if (game.isExpansion) return null;
  const ids = new Set(game.expansionIds ?? []);
  const found = owned.filter(
    (g) => g.isExpansion && g.enabled && (ids.has(g.bggId) || g.parentGameId === game.bggId)
  );
  if (found.length === 0) return null;
  const names = found.map((g) => {
    const m = g.title.startsWith(game.title)
      ? g.title.slice(game.title.length).match(/^\s*(?::|-|–|—)\s*(.+)$/)
      : null;
    return m ? m[1] : g.title;
  });
  if (keep && names.includes(keep)) return keep;
  return names[Math.min(names.length - 1, Math.floor(rand() * names.length))];
}
