import { useEffect, useRef, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useRollPool } from '@/hooks/useRollPool';
import { pickSimilar, type SimilarPick, type SimilarSource } from '@/services/similar';
import { suggestExpansion } from '@/services/rollFilter';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFilterStore } from '@/stores/filterStore';
import { useAppTheme } from '@/theme/useAppTheme';
import { RollResultCard } from '@/components/RollResultCard';

/**
 * "Roll something similar" on the game page: a quiet text button that picks a
 * game close to this one from the current roll pool (who's playing and the
 * Roll filters) and shows it as a roll result with a reason line. Tapping
 * again rolls another of the closest, not repeating until all were shown.
 */
export function SimilarRoll({ source }: { source: SimilarSource }) {
  const theme = useAppTheme();
  const c = theme.colors;
  const router = useRouter();
  const { pool } = useRollPool();
  const gamePrefs = useCollectionStore((s) => s.gamePrefs);
  const games = useCollectionStore((s) => s.games);
  const playerCount = useFilterStore((s) => s.playerCount);
  const filtersActive = useFilterStore((s) => s.hasActiveFilters());
  const resetFilters = useFilterStore((s) => s.resetFilters);

  const [outcome, setOutcome] = useState<SimilarPick | null>(null);
  const [shown, setShown] = useState<string[]>([]);
  const [addOn, setAddOn] = useState<string | null>(null);
  const rollWhenPoolChanges = useRef(false);

  const roll = () => {
    const next = pickSimilar(source, pool, { avoid: shown, prefs: gamePrefs });
    setOutcome(next);
    setAddOn(next.kind === 'pick' ? suggestExpansion(next.game, games) : null);
    if (next.kind === 'pick') setShown((s) => [...s.filter((id) => id !== next.game.bggId), next.game.bggId]);
  };

  // "Clear filters" rolls again once the wider pool is in.
  useEffect(() => {
    if (!rollWhenPoolChanges.current) return;
    rollWhenPoolChanges.current = false;
    roll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool]);

  const clearFilters = () => {
    rollWhenPoolChanges.current = true;
    resetFilters();
  };

  const picked = outcome?.kind === 'pick' ? outcome : null;
  const emptyText =
    outcome?.kind === 'empty-pool'
      ? filtersActive
        ? 'No games match your Roll filters.'
        : 'No other games to roll from yet.'
      : outcome?.kind === 'none-close'
      ? filtersActive
        ? 'Nothing close enough in your games with these filters.'
        : 'Nothing close enough in your games.'
      : null;

  return (
    <View className="mb-5">
      <TouchableOpacity
        onPress={roll}
        accessibilityRole="button"
        accessibilityLabel={picked ? 'Roll another similar game' : 'Roll something similar'}
        accessibilityHint="Picks a game like this one from the games you roll from"
        hitSlop={8}
        style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, paddingVertical: 6 }}
      >
        <Ionicons name="shuffle" size={15} color={c.link} />
        <Text style={{ color: c.link, fontSize: 14, fontWeight: '600' }}>
          {picked ? 'Roll another similar' : 'Roll something similar'}
        </Text>
      </TouchableOpacity>

      {picked && (
        <View style={{ marginTop: 8 }}>
          <RollResultCard
            game={picked.game}
            playerCount={playerCount}
            reason={picked.reason}
            addOn={addOn}
            onPress={() => router.push({ pathname: '/game/[id]', params: { id: picked.game.bggId, name: picked.game.title } })}
          />
        </View>
      )}

      {emptyText && (
        <View style={{ marginTop: 4 }} accessibilityLiveRegion="polite">
          <Text style={{ color: c.textMuted, fontSize: 13 }}>{emptyText}</Text>
          {filtersActive && (
            <TouchableOpacity
              onPress={clearFilters}
              accessibilityRole="button"
              accessibilityHint="Resets the Roll filters and who's playing, then tries again"
              hitSlop={8}
              style={{ alignSelf: 'flex-start', paddingVertical: 6 }}
            >
              <Text style={{ color: c.link, fontSize: 13, fontWeight: '600' }}>Clear filters</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}
