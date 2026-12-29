import { Text, TouchableOpacity, View } from 'react-native';
import { ALL_COMPLEXITY, TIME_STEPS, playerChipSpoken } from '@/services/rollFilter';
import type { ComplexityLabel } from '@/types/bgg';
import { TEXT_LINK_HIT_SLOP } from '@/components/IconButton';
import { cardShape } from '@/components/Themed';
import { timeRangeText } from '@/components/TimeRangeSlider';
import { useAppTheme } from '@/theme/useAppTheme';

export type RollFilterValues = {
  /** Who's playing, minus friends who were removed. */
  who: { meIsPlaying: boolean; playingFriends: string[] };
  playerCount: number | null;
  /** The "8+" chip: that many or more. */
  playerCountAtLeast: boolean;
  minTime: number;
  maxTime: number;
  complexityLabels: ComplexityLabel[];
  includeExpansions: boolean;
  mechanismFilter: string[];
};

function whoText({ meIsPlaying, playingFriends }: RollFilterValues['who']): string {
  if (playingFriends.length === 0) return '';
  const friends = playingFriends.length === 1 ? playingFriends[0] : `${playingFriends.length} friends`;
  return meIsPlaying ? `You and ${friends}` : `Only ${friends}`;
}

function timeText(minTime: number, maxTime: number): string {
  const text = timeRangeText(TIME_STEPS.indexOf(minTime), TIME_STEPS.indexOf(maxTime));
  return text.toLowerCase().replace(/minutes/g, 'min');
}

/** "any weight", "medium weight", "light or heavy weight", "light to medium weight". */
function weightText(labels: ComplexityLabel[]): string {
  const picked = ALL_COMPLEXITY.filter((l) => labels.includes(l)).map((l) => l.toLowerCase());
  if (picked.length === ALL_COMPLEXITY.length) return 'any weight';
  if (picked.length <= 2) return `${picked.join(' or ')} weight`;
  const first = ALL_COMPLEXITY.findIndex((l) => labels.includes(l));
  const inARow = ALL_COMPLEXITY.slice(first, first + picked.length).every((l) => labels.includes(l));
  return inARow ? `${picked[0]} to ${picked[picked.length - 1]} weight` : `${picked.length} weights`;
}

/**
 * The Roll filters in plain words: "3 players · up to 90 min · any weight".
 * Who's playing, expansions and mechanisms are named only when they are set.
 */
export function rollFilterSummary(f: RollFilterValues): string {
  const players =
    f.playerCount === null
      ? 'any players'
      : f.playerCountAtLeast
      ? playerChipSpoken(f.playerCount)
      : `${f.playerCount} ${f.playerCount === 1 ? 'player' : 'players'}`;
  const mechanisms = f.mechanismFilter.length;
  const text = [
    whoText(f.who),
    players,
    timeText(f.minTime, f.maxTime),
    weightText(f.complexityLabels),
    f.includeExpansions ? 'with expansions' : '',
    mechanisms > 0 ? `${mechanisms} ${mechanisms === 1 ? 'mechanism' : 'mechanisms'}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The folded Roll filters: one line of words and a link that opens them again. */
export function RollFilterSummary({ text, onChange, disabled }: { text: string; onChange: () => void; disabled?: boolean }) {
  const theme = useAppTheme();
  const c = theme.colors;
  return (
    <View
      style={{
        flexDirection: 'row', alignItems: 'center', gap: 12,
        backgroundColor: c.surface, ...cardShape(theme), borderColor: c.border,
        paddingHorizontal: 14, paddingVertical: 11, marginBottom: 12,
      }}
    >
      <Text style={{ flex: 1, color: c.textSecondary, fontSize: 13 }}>{text}</Text>
      <TouchableOpacity
        onPress={onChange}
        disabled={disabled}
        hitSlop={TEXT_LINK_HIT_SLOP}
        accessibilityRole="button"
        accessibilityLabel="Change filters"
      >
        <Text style={{ color: c.link, fontSize: 13, fontWeight: '600' }}>Change</Text>
      </TouchableOpacity>
    </View>
  );
}
