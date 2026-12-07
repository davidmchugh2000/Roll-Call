import { Text, View } from 'react-native';
import { PLAYER_COUNT_LEGEND, playerCountCard, type CountChipState, type PlayerCountInput } from '@/services/playerCounts';
import { useAppTheme } from '@/theme/useAppTheme';
import { cardShape, chipShape } from '@/components/Themed';

const STATE_WORD: Record<CountChipState, string> = { best: 'best', good: 'recommended', faded: 'not recommended' };

/**
 * Players on the game page: "Players … Best 3–4" over one chip per count.
 * Filled = best, outlined = good, faded = not recommended or too few votes.
 * Without a poll (custom games) every count in the box is outlined and the
 * legend is left out; with no player data at all nothing is drawn.
 */
export function PlayerCountCard(props: PlayerCountInput) {
  const theme = useAppTheme();
  const c = theme.colors;
  const model = playerCountCard(props);
  if (!model) return null;

  const border = Math.max(1, theme.shape.borderWidth);
  return (
    <View
      className="bg-surface border-border px-3 py-2.5 mb-2"
      style={cardShape(theme)}
      accessible
      accessibilityLabel={model.accessibilityLabel}
      testID="player-count-card"
    >
      <View className="flex-row items-center justify-between mb-2">
        <Text className="text-textMuted text-xs">Players</Text>
        {model.bestText !== '' && <Text className="text-textPrimary text-sm font-semibold">{model.bestText}</Text>}
      </View>
      <View className="flex-row flex-wrap" style={{ gap: 6 }}>
        {model.chips.map((chip) => {
          const filled = chip.state === 'best';
          const faded = chip.state === 'faded';
          return (
            <View
              key={chip.label}
              accessibilityLabel={model.hasPoll ? `${chip.label} players: ${STATE_WORD[chip.state]}` : `${chip.label} players`}
              testID={`count-chip-${chip.label}-${chip.state}`}
              style={{
                ...chipShape(theme),
                borderWidth: border,
                minWidth: 30,
                paddingHorizontal: 8,
                paddingVertical: 4,
                alignItems: 'center',
                backgroundColor: filled ? c.primary : 'transparent',
                borderColor: filled ? c.strong : faded ? c.border : c.primary,
                opacity: faded ? 0.55 : 1,
              }}
            >
              <Text
                style={{
                  fontSize: 13,
                  fontWeight: filled ? '700' : '600',
                  color: filled ? c.onPrimary : faded ? c.textMuted : c.textPrimary,
                }}
              >
                {chip.label}
              </Text>
            </View>
          );
        })}
      </View>
      {model.hasPoll && <Text className="text-textMuted mt-2" style={{ fontSize: 11 }}>{PLAYER_COUNT_LEGEND}</Text>}
    </View>
  );
}
