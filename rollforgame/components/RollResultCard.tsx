import { Image, Text, TouchableOpacity, View } from 'react-native';
import { effectiveWeight, playerCountFit, playerCountFitLabel } from '@/services/rollFilter';
import { complexityLabel, formatRating } from '@/services/xmlParser';
import { useCollectionStore } from '@/stores/collectionStore';
import type { ComplexityLabel, GameEntry } from '@/types/bgg';
import { useAppTheme } from '@/theme/useAppTheme';
import { complexityColor } from '@/theme/themes';
import { Heading, cardShape } from '@/components/Themed';
import { DiceIcon } from '@/components/DiceIcon';

function formatTime(min: number, max: number): string {
  if (min === 0 && max === 0) return 'Unknown';
  if (min === max || max === 0) return `${min} min`;
  return `${min}–${max} min`;
}

/**
 * A rolled game: picture, name, players, time and complexity, and how well
 * it plays at the chosen count. Tapping it opens the game page. `reason`
 * adds a line saying why it was picked (Roll something similar); `addOn`
 * suggests an owned expansion ("Add Seafarers?").
 */
export function RollResultCard({
  game,
  playerCount,
  onPress,
  reason,
  addOn,
}: {
  game: GameEntry;
  playerCount: number | null;
  onPress: () => void;
  reason?: string;
  addOn?: string | null;
}) {
  const theme = useAppTheme();
  const c = theme.colors;
  // Only from poll data already on the game; friend games often have none.
  const fit = playerCountFit(game, playerCount);
  const rating = formatRating(game.bggRating);
  // The badge goes by the same weight the Roll filter used: your own rating, else BGG's.
  const pref = useCollectionStore((s) => s.gamePrefs[game.bggId]);
  const weight = effectiveWeight(game, pref);
  return (
    <TouchableOpacity
      style={{ flexDirection: 'row', backgroundColor: c.surface, ...cardShape(theme), borderColor: c.border, overflow: 'hidden' }}
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityHint="Opens the game page"
    >
      {/* Thumbnail */}
      {game.image ? (
        <Image source={{ uri: game.image }} style={{ width: 120, height: 120 }} resizeMode="cover" />
      ) : (
        <View style={{ width: 120, height: 120, backgroundColor: c.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
          <DiceIcon size={40} color={c.textMuted} />
        </View>
      )}

      {/* Info */}
      <View style={{ flex: 1, padding: 12, justifyContent: 'space-between' }}>
        <View>
          <Heading style={{ color: c.textPrimary, fontSize: 15, marginBottom: 2, paddingRight: 28 }} numberOfLines={2}>
            {game.title}
          </Heading>
          {game.yearPublished > 0 && (
            <Text style={{ color: c.textMuted, fontSize: 12, marginBottom: 6 }}>{game.yearPublished}</Text>
          )}
        </View>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>
          <StatBadge label={game.minPlayers === game.maxPlayers ? `${game.minPlayers}p` : `${game.minPlayers}–${game.maxPlayers}p`} />
          <StatBadge label={formatTime(game.minPlaytime, game.maxPlaytime)} />
          {rating && <StatBadge label={`★ ${rating}`} accessibilityLabel={`BGG rating ${rating} out of 10`} />}
          {weight > 0 && <ComplexityBadge label={complexityLabel(weight)} />}
        </View>

        {reason ? (
          <Text style={{ color: c.textSecondary, fontSize: 12, marginTop: 6 }} numberOfLines={2}>
            {reason}
          </Text>
        ) : null}

        {fit && playerCount != null && (
          <Text
            style={{
              color: fit === 'best' ? c.success : fit === 'ok' ? c.textSecondary : c.warning,
              fontSize: 12, fontWeight: '600', marginTop: 6,
            }}
          >
            {playerCountFitLabel(fit, playerCount)}
          </Text>
        )}

        {addOn ? (
          <Text style={{ color: c.textMuted, fontSize: 12, marginTop: 6 }} numberOfLines={1}>
            Add {addOn}?
          </Text>
        ) : null}

        <Text style={{ color: c.link, fontSize: 12, fontWeight: '600', marginTop: 6 }}>
          Tap for details →
        </Text>
      </View>
    </TouchableOpacity>
  );
}

function StatBadge({ label, accessibilityLabel }: { label: string; accessibilityLabel?: string }) {
  // A game added while BGG couldn't be reached has no player count or time yet.
  if (/^(Unknown|0p|0 players)$/.test(label)) return null;
  return (
    <View className="bg-surfaceAlt rounded-full px-3 py-1" accessible={!!accessibilityLabel} accessibilityLabel={accessibilityLabel}>
      <Text className="text-textSecondary text-xs">{label}</Text>
    </View>
  );
}

function ComplexityBadge({ label }: { label: ComplexityLabel }) {
  const theme = useAppTheme();
  const color = complexityColor(theme, label);
  return (
    <View className="bg-surfaceAlt rounded-full px-3 py-1 flex-row items-center" style={{ gap: 5 }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} />
      <Text className="text-textSecondary text-xs font-semibold">{label}</Text>
    </View>
  );
}
