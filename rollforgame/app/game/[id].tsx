import { useState, useEffect } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  View,
  Text,
  ScrollView,
  Image,
  TouchableOpacity,
  Alert,
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCollectionStore } from '@/stores/collectionStore';
import { useFriendsStore } from '@/stores/friendsStore';
import { complexityLabel } from '@/services/xmlParser';
import type { ComplexityLabel } from '@/types/bgg';
import { useAppTheme } from '@/theme/useAppTheme';
import { complexityColor } from '@/theme/themes';
import { Heading, cardShape, chipShape, controlShape, primaryButtonShape } from '@/components/Themed';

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
];

function decodeDescription(text: string): string {
  return text
    .replace(/&#10;/g, '\n')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&hellip;/g, '…')
    .replace(/&bull;/g, '•')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#\d+;/g, (match) => {
      const code = parseInt(match.slice(2, -1), 10);
      return String.fromCharCode(code);
    });
}

function formatTime(min: number, max: number): string {
  if (min === 0 && max === 0) return 'Unknown';
  if (min === max || max === 0) return `${min} min`;
  return `${min}–${max} min`;
}

export default function GameDetailScreen() {
  const theme = useAppTheme();
  const c = theme.colors;
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();

  const games = useCollectionStore((s) => s.games);
  const gamePrefs = useCollectionStore((s) => s.gamePrefs);
  const setGamePref = useCollectionStore((s) => s.setGamePref);
  const toggleGame = useCollectionStore((s) => s.toggleGame);
  const removeGame = useCollectionStore((s) => s.removeGame);
  const blacklistGame = useCollectionStore((s) => s.blacklistGame);
  const friends = useFriendsStore((s) => s.friends);

  const game = games.find((g) => g.bggId === id)
    ?? friends.flatMap((f) => f.games).find((g) => g.bggId === id);
  const ownedExpansions = games.filter((g) => g.isExpansion && g.parentGameId === id);
  const [selectedCounts, setSelectedCounts] = useState<number[]>([]);
  const [playtime, setPlaytime] = useState<number | null>(null);
  const [manualComplexity, setManualComplexity] = useState<ComplexityLabel | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const pref = gamePrefs[id ?? ''] ?? {};
    const counts = pref.preferredPlayerCounts ??
      (pref.preferredPlayerCount != null ? [pref.preferredPlayerCount] : []);
    setSelectedCounts(counts);
    setPlaytime(pref.preferredPlaytime ?? null);
    setManualComplexity(pref.manualWeight != null ? complexityLabel(pref.manualWeight) : null);
  }, [id]);

  if (!game) {
    return (
      <SafeAreaView className="flex-1 bg-background items-center justify-center">
        <Text className="text-textSecondary">Game not found.</Text>
        <TouchableOpacity onPress={() => router.back()} className="mt-4">
          <Text className="text-link">Go back</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const manualWeight = manualComplexity != null ? COMPLEXITY_LABEL_WEIGHTS[manualComplexity] : null;
  const effectiveWeight = manualWeight ?? game.averageWeight;
  const effectiveLabel = manualComplexity ?? (effectiveWeight > 0 ? complexityLabel(effectiveWeight) : game.complexityLabel);
  const weightColor = complexityColor(theme, effectiveLabel);

  const hasPrefCounts = selectedCounts.length > 0;
  const hasPrefs = hasPrefCounts || playtime != null || manualComplexity != null;

  const handleSavePrefs = () => {
    setGamePref(game.bggId, {
      preferredPlayerCounts: selectedCounts.length > 0 ? selectedCounts : null,
      preferredPlaytime: playtime,
      manualWeight,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const toggleCount = (n: number) => {
    setSelectedCounts((prev) =>
      prev.includes(n) ? prev.filter((c) => c !== n) : [...prev, n]
    );
  };

  const handleRemove = () => {
    Alert.alert(
      'Remove Game',
      `What would you like to do with "${game.title}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove (this session)',
          onPress: () => { removeGame(game.bggId); router.back(); },
        },
        ...(game.source === 'own' ? [{
          text: 'Always Exclude',
          style: 'destructive' as const,
          onPress: () => { blacklistGame(game.bggId); router.back(); },
        }] : []),
      ]
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView>
        {/* Cover art */}
        {game.image ? (
          <Image source={{ uri: game.image }} className="w-full h-56" resizeMode="cover" />
        ) : (
          <View className="w-full h-56 bg-surface items-center justify-center">
            <Text className="text-5xl">🎲</Text>
          </View>
        )}

        <View className="px-4 py-5">
          {/* Back + enable toggle */}
          <View className="flex-row items-center justify-between mb-4">
            <TouchableOpacity
              onPress={() => router.back()}
              className="bg-surfaceAlt rounded-full px-4 py-2"
            >
              <Text className="text-textSecondary font-semibold">← Back</Text>
            </TouchableOpacity>
            <View className="flex-row items-center gap-2">
              <Text className="text-textMuted text-sm">
                {game.enabled ? 'Active' : 'Inactive'}
              </Text>
              <Switch
                value={game.enabled}
                onValueChange={() => toggleGame(game.bggId)}
                trackColor={{ false: c.surfaceAlt, true: c.primary }}
                thumbColor={c.knob}
              />
            </View>
          </View>

          {/* Title */}
          <Heading className="text-textPrimary text-2xl mb-0.5">{game.title}</Heading>
          {game.yearPublished > 0 && (
            <Text className="text-textMuted text-sm mb-4">{game.yearPublished}</Text>
          )}

          {/* Stats grid */}
          <View className="flex-row flex-wrap gap-2 mb-5">
            <StatChip label="Players" value={
              game.minPlayers === game.maxPlayers
                ? `${game.minPlayers} ${game.minPlayers === 1 ? 'player' : 'players'}`
                : `${game.minPlayers}–${game.maxPlayers} players`
            } />
            <StatChip label="Time" value={formatTime(game.minPlaytime, game.maxPlaytime)} />
            {effectiveWeight > 0 && (
              <StatChip
                label={manualComplexity != null ? 'Complexity (manual)' : 'Complexity'}
                value={effectiveLabel}
                color={weightColor}
              />
            )}
          </View>

          {/* BGG poll breakdown */}
          {game.playerPollData.length > 0 && (
            <View className="mb-5">
              <View className="flex-row items-center justify-between mb-2">
                <Text className="text-textSecondary text-sm font-semibold">Community Player Count</Text>
                <View className="flex-row gap-3">
                  <Text className="text-xs" style={{ color: c.success }}>● Best</Text>
                  <Text className="text-xs" style={{ color: c.primary }}>● Rec</Text>
                  <Text className="text-xs" style={{ color: c.danger }}>● Not Rec</Text>
                </View>
              </View>
              {game.playerPollData.map((poll) => {
                const total = poll.best + poll.recommended + poll.notRecommended;
                if (total === 0) return null;
                const bestPct = Math.round((poll.best / total) * 100);
                const recPct = Math.round((poll.recommended / total) * 100);
                const notRecPct = Math.round((poll.notRecommended / total) * 100);
                return (
                  <View key={poll.numPlayers} className="flex-row items-center mb-1.5 gap-2">
                    <Text className="text-textMuted text-xs w-6 text-right">{poll.numPlayers}</Text>
                    <View className="flex-1 flex-row h-3 rounded-full overflow-hidden bg-surfaceAlt">
                      {bestPct > 0 && <View style={{ width: `${bestPct}%`, backgroundColor: c.success }} />}
                      {recPct > 0 && <View style={{ width: `${recPct}%`, backgroundColor: c.primary }} />}
                      {notRecPct > 0 && <View style={{ width: `${notRecPct}%`, backgroundColor: c.danger }} />}
                    </View>
                  </View>
                );
              })}
            </View>
          )}

          {/* Owned expansions */}
          {ownedExpansions.length > 0 && (
            <View className="mb-5">
              <Text className="text-textSecondary text-sm font-semibold mb-2">Your Expansions</Text>
              {ownedExpansions.map((exp) => (
                <View key={exp.bggId} className="bg-surface px-4 py-3 mb-1 border-border" style={cardShape(theme)}>
                  <Text className="text-textPrimary text-sm">{exp.title}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Description */}
          {game.description ? (
            <View className="mb-6">
              <Text className="text-textSecondary text-sm font-semibold mb-2">About</Text>
              <Text className="text-textMuted text-sm leading-5">
                {decodeDescription(game.description)}
              </Text>
            </View>
          ) : null}

          {/* ── Preferences ── */}
          <View className="border-t border-border pt-5 mb-5">
            <Text className="text-textMuted text-xs font-semibold uppercase tracking-widest mb-4">
              My Preferences
            </Text>

            {/* Preferred player count — multiselect */}
            <Text className="text-textSecondary text-sm font-semibold mb-1">Preferred Player Count</Text>
            <Text className="text-textMuted text-xs mb-3">
              Select all counts that work well. Overrides the BGG range when filtering.
            </Text>
            <View className="flex-row flex-wrap mb-5" style={{ gap: 8 }}>
              {PREF_PLAYER_OPTIONS.map((n) => {
                const active = selectedCounts.includes(n);
                return (
                  <TouchableOpacity
                    key={n}
                    onPress={() => toggleCount(n)}
                    style={{
                      paddingHorizontal: 16, paddingVertical: 8, ...chipShape(theme),
                      backgroundColor: active ? c.primary : 'transparent',
                      borderColor: active ? c.strong : c.border,
                    }}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '600', color: active ? c.onPrimary : c.textSecondary }}>{n}</Text>
                  </TouchableOpacity>
                );
              })}
              {hasPrefCounts && (
                <TouchableOpacity
                  onPress={() => setSelectedCounts([])}
                  style={{ paddingHorizontal: 16, paddingVertical: 8, ...chipShape(theme), borderColor: c.border }}
                >
                  <Text style={{ fontSize: 14, fontWeight: '600', color: c.textMuted }}>Clear</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Preferred playtime */}
            <Text className="text-textSecondary text-sm font-semibold mb-1">Preferred Playtime</Text>
            <Text className="text-textMuted text-xs mb-3">
              Overrides the BGG time range for this game when filtering.
            </Text>
            <View className="flex-row flex-wrap mb-5" style={{ gap: 8 }}>
              <TouchableOpacity
                onPress={() => setPlaytime(null)}
                style={{
                  paddingHorizontal: 16, paddingVertical: 8, ...chipShape(theme),
                  backgroundColor: playtime === null ? c.primary : 'transparent',
                  borderColor: playtime === null ? c.strong : c.border,
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: playtime === null ? c.onPrimary : c.textSecondary }}>None</Text>
              </TouchableOpacity>
              {PREF_TIME_OPTIONS.map(({ label, value }) => (
                <TouchableOpacity
                  key={value}
                  onPress={() => setPlaytime(playtime === value ? null : value)}
                  style={{
                    paddingHorizontal: 16, paddingVertical: 8, ...chipShape(theme),
                    backgroundColor: playtime === value ? c.primary : 'transparent',
                    borderColor: playtime === value ? c.strong : c.border,
                  }}
                >
                  <Text style={{ fontSize: 14, fontWeight: '600', color: playtime === value ? c.onPrimary : c.textSecondary }}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* Manual complexity override */}
            <Text className="text-textSecondary text-sm font-semibold mb-1">Complexity Override</Text>
            <Text className="text-textMuted text-xs mb-3">
              Overrides BGG complexity data for this game when filtering.
            </Text>
            <View className="flex-row flex-wrap mb-5" style={{ gap: 8 }}>
              <TouchableOpacity
                onPress={() => setManualComplexity(null)}
                style={{
                  paddingHorizontal: 16, paddingVertical: 8, ...chipShape(theme),
                  backgroundColor: manualComplexity === null ? c.primary : 'transparent',
                  borderColor: manualComplexity === null ? c.strong : c.border,
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: manualComplexity === null ? c.onPrimary : c.textSecondary }}>None</Text>
              </TouchableOpacity>
              {COMPLEXITY_LABELS.map((label) => {
                const active = manualComplexity === label;
                const color = complexityColor(theme, label);
                return (
                  <TouchableOpacity
                    key={label}
                    onPress={() => setManualComplexity(active ? null : label)}
                    style={{
                      paddingHorizontal: 16, paddingVertical: 8, ...chipShape(theme),
                      flexDirection: 'row', alignItems: 'center', gap: 6,
                      backgroundColor: active ? c.primary : 'transparent',
                      borderColor: active ? c.strong : c.border,
                    }}
                  >
                    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
                    <Text style={{ fontSize: 14, fontWeight: '600', color: active ? c.onPrimary : c.textSecondary }}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Save button */}
            <TouchableOpacity
              onPress={handleSavePrefs}
              style={{
                backgroundColor: saved ? c.success : c.primary,
                ...primaryButtonShape(theme), borderColor: saved ? c.success : c.strong, paddingVertical: 14, alignItems: 'center', marginBottom: 8,
              }}
            >
              <Text style={{ color: c.onPrimary, fontWeight: 'bold', fontSize: 15 }}>
                {saved ? 'Saved ✓' : 'Save Preferences'}
              </Text>
            </TouchableOpacity>
            {hasPrefs && (
              <TouchableOpacity
                onPress={() => {
                  setSelectedCounts([]);
                  setPlaytime(null);
                  setManualComplexity(null);
                  setGamePref(game.bggId, {
                    preferredPlayerCounts: null,
                    preferredPlaytime: null,
                    manualWeight: null,
                  });
                }}
                style={{ alignItems: 'center', paddingVertical: 10 }}
              >
                <Text className="text-textMuted text-sm">Clear all preferences</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* ── Remove / Exclude — own games only ── */}
          {game.source === 'own' && (
            <View className="border-t border-border pt-5 mb-8">
              <TouchableOpacity
                onPress={handleRemove}
                className="bg-surface border-border px-4 py-4 items-center"
                style={controlShape(theme)}
              >
                <Text className="text-danger font-semibold">Remove Game…</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function StatChip({ label, value, color }: { label: string; value: string; color?: string }) {
  const theme = useAppTheme();
  return (
    <View className="bg-surface px-3 py-2 border-border" style={cardShape(theme)}>
      <Text className="text-textMuted text-xs mb-0.5">{label}</Text>
      <View className="flex-row items-center" style={{ gap: 5 }}>
        {color ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} /> : null}
        <Text className="text-textPrimary font-semibold text-sm">{value}</Text>
      </View>
    </View>
  );
}
