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

const COMPLEXITY_COLORS: Record<ComplexityLabel, string> = {
  Light: '#10B981',
  'Medium Light': '#06B6D4',
  Medium: '#F59E0B',
  'Medium Heavy': '#F97316',
  Heavy: '#EF4444',
};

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
          <Text className="text-primary">Go back</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const manualWeight = manualComplexity != null ? COMPLEXITY_LABEL_WEIGHTS[manualComplexity] : null;
  const effectiveWeight = manualWeight ?? game.averageWeight;
  const effectiveLabel = manualComplexity ?? (effectiveWeight > 0 ? complexityLabel(effectiveWeight) : game.complexityLabel);
  const complexityColor = COMPLEXITY_COLORS[effectiveLabel];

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
                trackColor={{ false: '#262626', true: '#06B6D4' }}
                thumbColor="#fff"
              />
            </View>
          </View>

          {/* Title */}
          <Text className="text-textPrimary text-2xl font-bold mb-0.5">{game.title}</Text>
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
                color={complexityColor}
              />
            )}
          </View>

          {/* BGG poll breakdown */}
          {game.playerPollData.length > 0 && (
            <View className="mb-5">
              <View className="flex-row items-center justify-between mb-2">
                <Text className="text-textSecondary text-sm font-semibold">Community Player Count</Text>
                <View className="flex-row gap-3">
                  <Text className="text-xs" style={{ color: '#10B981' }}>● Best</Text>
                  <Text className="text-xs" style={{ color: '#06B6D4' }}>● Rec</Text>
                  <Text className="text-xs" style={{ color: '#EF4444' }}>● Not Rec</Text>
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
                      {bestPct > 0 && <View style={{ width: `${bestPct}%`, backgroundColor: '#10B981' }} />}
                      {recPct > 0 && <View style={{ width: `${recPct}%`, backgroundColor: '#06B6D4' }} />}
                      {notRecPct > 0 && <View style={{ width: `${notRecPct}%`, backgroundColor: '#EF4444' }} />}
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
                <View key={exp.bggId} className="bg-surface rounded-xl px-4 py-3 mb-1 border border-border">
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
                      paddingHorizontal: 16, paddingVertical: 8, borderRadius: 99, borderWidth: 1,
                      backgroundColor: active ? '#06B6D4' : 'transparent',
                      borderColor: active ? '#06B6D4' : '#2A2A2A',
                    }}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '600', color: active ? '#000' : '#A3A3A3' }}>{n}</Text>
                  </TouchableOpacity>
                );
              })}
              {hasPrefCounts && (
                <TouchableOpacity
                  onPress={() => setSelectedCounts([])}
                  style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 99, borderWidth: 1, borderColor: '#2A2A2A' }}
                >
                  <Text style={{ fontSize: 14, fontWeight: '600', color: '#737373' }}>Clear</Text>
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
                  paddingHorizontal: 16, paddingVertical: 8, borderRadius: 99, borderWidth: 1,
                  backgroundColor: playtime === null ? '#06B6D4' : 'transparent',
                  borderColor: playtime === null ? '#06B6D4' : '#2A2A2A',
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: playtime === null ? '#000' : '#A3A3A3' }}>None</Text>
              </TouchableOpacity>
              {PREF_TIME_OPTIONS.map(({ label, value }) => (
                <TouchableOpacity
                  key={value}
                  onPress={() => setPlaytime(playtime === value ? null : value)}
                  style={{
                    paddingHorizontal: 16, paddingVertical: 8, borderRadius: 99, borderWidth: 1,
                    backgroundColor: playtime === value ? '#06B6D4' : 'transparent',
                    borderColor: playtime === value ? '#06B6D4' : '#2A2A2A',
                  }}
                >
                  <Text style={{ fontSize: 14, fontWeight: '600', color: playtime === value ? '#000' : '#A3A3A3' }}>{label}</Text>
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
                  paddingHorizontal: 16, paddingVertical: 8, borderRadius: 99, borderWidth: 1,
                  backgroundColor: manualComplexity === null ? '#06B6D4' : 'transparent',
                  borderColor: manualComplexity === null ? '#06B6D4' : '#2A2A2A',
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: manualComplexity === null ? '#000' : '#A3A3A3' }}>None</Text>
              </TouchableOpacity>
              {COMPLEXITY_LABELS.map((label) => {
                const active = manualComplexity === label;
                const color = COMPLEXITY_COLORS[label];
                return (
                  <TouchableOpacity
                    key={label}
                    onPress={() => setManualComplexity(active ? null : label)}
                    style={{
                      paddingHorizontal: 16, paddingVertical: 8, borderRadius: 99, borderWidth: 1,
                      backgroundColor: active ? color : 'transparent',
                      borderColor: active ? color : '#2A2A2A',
                    }}
                  >
                    <Text style={{ fontSize: 14, fontWeight: '600', color: active ? '#000' : '#A3A3A3' }}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Save button */}
            <TouchableOpacity
              onPress={handleSavePrefs}
              style={{
                backgroundColor: saved ? '#10B981' : '#06B6D4',
                borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginBottom: 8,
              }}
            >
              <Text style={{ color: '#000', fontWeight: 'bold', fontSize: 15 }}>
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
                className="bg-surface border border-border rounded-xl px-4 py-4 items-center"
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
  return (
    <View className="bg-surface rounded-xl px-3 py-2 border border-border">
      <Text className="text-textMuted text-xs mb-0.5">{label}</Text>
      <Text className="font-semibold text-sm" style={{ color: color ?? '#F5F5F5' }}>
        {value}
      </Text>
    </View>
  );
}
