import { useEffect, useState } from 'react';
import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { complexityLabel } from '@/services/xmlParser';
import type { ComplexityLabel, GamePref } from '@/types/bgg';
import { useAppTheme } from '@/theme/useAppTheme';
import { complexityColor } from '@/theme/themes';
import { ChipDot } from '@/components/Chip';
import { Heading, chipShape, primaryButtonShape, readableColumn } from '@/components/Themed';

const COMPLEXITY_LABELS: ComplexityLabel[] = ['Light', 'Medium Light', 'Medium', 'Medium Heavy', 'Heavy'];
const COMPLEXITY_LABEL_WEIGHTS: Record<ComplexityLabel, number> = {
  Light: 1.5,
  'Medium Light': 2.25,
  Medium: 3.0,
  'Medium Heavy': 3.75,
  Heavy: 4.5,
};
const PREF_PLAYER_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8];
const PREF_TIME_OPTIONS = [
  { label: '30m', value: 30 },
  { label: '45m', value: 45 },
  { label: '60m', value: 60 },
  { label: '90m', value: 90 },
  { label: '2h', value: 120 },
  { label: '3h', value: 180 },
  { label: '4h', value: 240 },
  { label: '5h', value: 300 },
  { label: '6h', value: 360 },
  { label: '8h', value: 480 },
];

/** A play-time chip read aloud, as it reads on screen: "60 minutes", "2 hours". */
function spokenTime(minutes: number): string {
  return minutes < 120 || minutes % 60 !== 0 ? `${minutes} minutes` : `${minutes / 60} hours`;
}

/** "90 min", or whole hours from 2 up: "6 h". */
export function formatPrefTime(minutes: number): string {
  return minutes >= 120 && minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} min`;
}

/** Preferred player counts, reading the old single-count field too. */
export function prefCounts(pref: GamePref | undefined): number[] {
  if (!pref) return [];
  return pref.preferredPlayerCounts ?? (pref.preferredPlayerCount != null ? [pref.preferredPlayerCount] : []);
}

/** One short line for the game page, e.g. "3, 4 players · 60 min · Medium"; '' when nothing is set. */
export function prefSummary(pref: GamePref | undefined): string {
  if (!pref) return '';
  const counts = [...prefCounts(pref)].sort((a, b) => a - b);
  const parts: string[] = [];
  if (counts.length) parts.push(`${counts.join(', ')} ${counts.length === 1 && counts[0] === 1 ? 'player' : 'players'}`);
  if (pref.preferredPlaytime != null) parts.push(formatPrefTime(pref.preferredPlaytime));
  if (pref.manualWeight != null) parts.push(complexityLabel(pref.manualWeight));
  return parts.join(' · ');
}

/** Edits one game's preferences in a sheet; nothing is saved until Save. */
export function GamePrefsSheet({
  visible,
  title,
  pref,
  onSave,
  onClose,
}: {
  visible: boolean;
  title: string;
  pref: GamePref | undefined;
  onSave: (pref: GamePref) => void;
  onClose: () => void;
}) {
  const theme = useAppTheme();
  const c = theme.colors;
  const [counts, setCounts] = useState<number[]>([]);
  const [playtime, setPlaytime] = useState<number | null>(null);
  const [complexity, setComplexity] = useState<ComplexityLabel | null>(null);

  // Start from what is saved each time the sheet opens.
  useEffect(() => {
    if (!visible) return;
    setCounts(prefCounts(pref));
    setPlaytime(pref?.preferredPlaytime ?? null);
    setComplexity(pref?.manualWeight != null ? complexityLabel(pref.manualWeight) : null);
  }, [visible]);

  const chip = (active: boolean) => ({
    paddingHorizontal: 14,
    paddingVertical: 7,
    ...chipShape(theme),
    backgroundColor: active ? c.primary : 'transparent',
    borderColor: active ? c.strong : c.border,
  });
  const chipText = (active: boolean) => ({ fontSize: 14, fontWeight: '600' as const, color: active ? c.onPrimary : c.textSecondary });

  const save = (next: GamePref) => {
    onSave(next);
    onClose();
  };
  const hasAny = counts.length > 0 || playtime != null || complexity != null;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView className="flex-1 bg-background" edges={['top', 'bottom']}>
        <View className="flex-row items-center justify-between px-4 pt-4 pb-2" style={readableColumn}>
          <TouchableOpacity onPress={onClose} accessibilityRole="button" className="py-1 pr-3">
            <Text className="text-link text-base">Cancel</Text>
          </TouchableOpacity>
          <Heading className="text-textPrimary text-base font-bold flex-1 text-center" numberOfLines={1}>
            {title}
          </Heading>
          <View style={{ width: 56 }} />
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32, ...readableColumn }}>
          <Text className="text-textMuted text-xs mb-5">
            Used when rolling instead of BGG's numbers for this game.
          </Text>

          <Text className="text-textSecondary text-sm font-semibold mb-2">Player counts</Text>
          <View className="flex-row flex-wrap mb-5" style={{ gap: 8 }}>
            {PREF_PLAYER_OPTIONS.map((n) => {
              const active = counts.includes(n);
              return (
                <TouchableOpacity
                  key={n}
                  onPress={() => setCounts((p) => (p.includes(n) ? p.filter((x) => x !== n) : [...p, n]))}
                  style={chip(active)}
                  accessibilityRole="button"
                  accessibilityLabel={`${n} ${n === 1 ? 'player' : 'players'}`}
                  accessibilityState={{ selected: active }}
                >
                  <Text style={chipText(active)}>{n}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text className="text-textSecondary text-sm font-semibold mb-2">Play time</Text>
          <View className="flex-row flex-wrap mb-5" style={{ gap: 8 }}>
            <TouchableOpacity
              onPress={() => setPlaytime(null)}
              style={chip(playtime === null)}
              accessibilityRole="button"
              accessibilityLabel="Play time any"
              accessibilityState={{ selected: playtime === null }}
            >
              <Text style={chipText(playtime === null)}>Any</Text>
            </TouchableOpacity>
            {PREF_TIME_OPTIONS.map(({ label, value }) => (
              <TouchableOpacity
                key={value}
                onPress={() => setPlaytime(playtime === value ? null : value)}
                style={chip(playtime === value)}
                accessibilityRole="button"
                accessibilityLabel={`Play time ${spokenTime(value)}`}
                accessibilityState={{ selected: playtime === value }}
              >
                <Text style={chipText(playtime === value)}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text className="text-textSecondary text-sm font-semibold mb-2">Complexity</Text>
          <View className="flex-row flex-wrap mb-6" style={{ gap: 8 }}>
            <TouchableOpacity
              onPress={() => setComplexity(null)}
              style={chip(complexity === null)}
              accessibilityRole="button"
              accessibilityLabel="Complexity from BGG"
              accessibilityState={{ selected: complexity === null }}
            >
              <Text style={chipText(complexity === null)}>BGG's</Text>
            </TouchableOpacity>
            {COMPLEXITY_LABELS.map((label) => {
              const active = complexity === label;
              return (
                <TouchableOpacity
                  key={label}
                  onPress={() => setComplexity(active ? null : label)}
                  style={{ ...chip(active), flexDirection: 'row', alignItems: 'center', gap: 6 }}
                  accessibilityRole="button"
                  accessibilityLabel={`Complexity ${label}`}
                  accessibilityState={{ selected: active }}
                >
                  <ChipDot color={complexityColor(theme, label)} selected={active} />
                  <Text style={chipText(active)}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            onPress={() =>
              save({
                preferredPlayerCounts: counts.length ? [...counts].sort((a, b) => a - b) : null,
                preferredPlaytime: playtime,
                manualWeight: complexity != null ? COMPLEXITY_LABEL_WEIGHTS[complexity] : null,
              })
            }
            accessibilityRole="button"
            style={{ backgroundColor: c.primary, ...primaryButtonShape(theme), paddingVertical: 14, alignItems: 'center' }}
          >
            <Text style={{ color: c.onPrimary, fontWeight: 'bold', fontSize: 15 }}>Save</Text>
          </TouchableOpacity>
          {(hasAny || prefSummary(pref) !== '') && (
            <TouchableOpacity
              onPress={() => save({ preferredPlayerCounts: null, preferredPlaytime: null, manualWeight: null })}
              accessibilityRole="button"
              style={{ alignItems: 'center', paddingVertical: 12 }}
            >
              <Text className="text-textMuted text-sm">Clear all</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
