import { useCallback, useMemo } from 'react';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFilterStore } from '@/stores/filterStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { buildRollPool, countLeftOutByPoll, gamesOfPlayers, playerCountMeansAtLeast } from '@/services/rollFilter';
import type { GameEntry } from '@/types/bgg';

/**
 * The games a roll picks from right now: whose games are rolled (Who's
 * playing) and the Roll filters, as on the Roll screen. Shared with the game
 * page's "Roll something similar", so both draw from the same pool.
 */
export function useRollPool(): {
  pool: GameEntry[];
  /** The same pool for exactly `count` players, whatever the Players filter says (Roll 3 and vote). */
  poolFor: (count: number) => GameEntry[];
  hasAnyGames: boolean;
  /** Games only the BGG poll keeps out at this player count; 0 once they are brought back. */
  leftOutByPoll: number;
  /** Everyone playing's games, unfiltered: where "Add <expansion>?" looks. */
  playerGames: GameEntry[];
  /** Who's playing, minus friends who have since been removed (review M9). */
  who: { meIsPlaying: boolean; playingFriends: string[] };
} {
  const savedThreshold = useSettingsStore((s) => s.notRecommendedThreshold);
  const includePollLeftOut = useFilterStore((s) => s.includePollLeftOut);
  const notRecommendedThreshold = includePollLeftOut ? null : savedThreshold;
  const games = useCollectionStore((s) => s.games);
  const gamePrefs = useCollectionStore((s) => s.gamePrefs);
  const friends = useFriendsStore((s) => s.friends);
  const meIsPlaying = useFilterStore((s) => s.meIsPlaying);
  const playingFriends = useFilterStore((s) => s.playingFriends);
  const playerCount = useFilterStore((s) => s.playerCount);
  const playerCountManual = useFilterStore((s) => s.playerCountManual);
  const complexityLabels = useFilterStore((s) => s.complexityLabels);
  const minTime = useFilterStore((s) => s.minTime);
  const maxTime = useFilterStore((s) => s.maxTime);
  const includeExpansions = useFilterStore((s) => s.includeExpansions);
  const mechanismFilter = useFilterStore((s) => s.mechanismFilter);

  // Who's playing, minus friends who have since been removed (review M9).
  const who = useMemo(() => {
    const friendNames = friends.map((f) => f.username);
    const current = playingFriends.filter((n) => friendNames.includes(n));
    return { meIsPlaying: meIsPlaying || current.length === 0, playingFriends: current };
  }, [meIsPlaying, playingFriends, friends]);

  // Who's playing decides whose collections the roll draws from.
  const players = useMemo(() => gamesOfPlayers(games, friends, who), [games, friends, who]);

  const opts = useMemo(
    () => ({
      playerCount,
      complexityLabels,
      minTime,
      maxTime,
      notRecommendedThreshold,
      // The "8+" chip picked by hand means 8 or more (L24).
      playerCountAtLeast: playerCountMeansAtLeast(playerCount, playerCountManual),
      includeExpansions,
      mechanismFilter,
    }),
    [
      notRecommendedThreshold,
      playerCount,
      playerCountManual,
      complexityLabels,
      minTime,
      maxTime,
      includeExpansions,
      mechanismFilter,
    ]
  );
  const pool = useMemo(
    () => buildRollPool(players.ownGames, players.friendGames, gamePrefs, opts),
    [players, gamePrefs, opts]
  );
  const poolFor = useCallback(
    (count: number) => {
      if (count === opts.playerCount && !opts.playerCountAtLeast) return pool;
      return buildRollPool(players.ownGames, players.friendGames, gamePrefs, {
        ...opts,
        playerCount: count,
        playerCountAtLeast: false,
        // Games brought back past the poll check were brought back for the filter's count only.
        notRecommendedThreshold: savedThreshold,
      });
    },
    [pool, players, gamePrefs, opts, savedThreshold]
  );
  const leftOutByPoll = useMemo(
    () => countLeftOutByPoll(players.ownGames, players.friendGames, gamePrefs, opts),
    [players, gamePrefs, opts]
  );

  const hasAnyGames = games.length > 0 || friends.some((f) => f.games.length > 0);
  const playerGames = useMemo(() => [...players.ownGames, ...players.friendGames], [players]);
  return { pool, poolFor, hasAnyGames, leftOutByPoll, who, playerGames };
}
