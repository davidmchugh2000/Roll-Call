import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TouchableOpacity, View, type DimensionValue } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  barHeights,
  binIndex,
  compareToShelf,
  curveCaption,
  isWeightCurve,
  pickDots,
  placeLabels,
  sheetTitle,
  shelfGames,
  shelfSentence,
  shortName,
  weightToFraction,
  type WeightCurve,
} from '@/services/complexityChart';
import { getCatalogGame } from '@/services/search';
import { useCollectionStore } from '@/stores/collectionStore';
import { useAppTheme } from '@/theme/useAppTheme';
import { Heading } from '@/components/Themed';

const BARS_HEIGHT = 96;
const DOT = 8;
const LABEL_FONT = 10;
/** Rough width of one label character at LABEL_FONT, for the overlap check. */
const CHAR_WIDTH = 5.6;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const rawCurve: unknown = require('@/data/weightCurve.json');
const CURVE: WeightCurve | null = isWeightCurve(rawCurve) ? rawCurve : null;

const pct = (f: number): DimensionValue => `${(f * 100).toFixed(2)}%` as DimensionValue;
const rankOf = (id: string) => getCatalogGame(id)?.rank;

/**
 * Bottom sheet from the Complexity chip: where this game's BGG weight sits on
 * the curve of top-ranked games, with up to 5 of the player's own games as
 * dots and one sentence comparing it with their shelf. Drawn with plain Views
 * (no SVG module), coloured from the theme.
 */
export function ComplexitySheet({
  visible,
  onClose,
  gameId,
  name,
  weight,
  curve = CURVE,
}: {
  visible: boolean;
  onClose: () => void;
  gameId: string;
  name: string;
  weight: number;
  /** For tests; the bundled curve otherwise. */
  curve?: WeightCurve | null;
}) {
  const theme = useAppTheme();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        style={{ flex: 1, backgroundColor: theme.colors.overlay }}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close complexity"
        testID="complexity-backdrop"
      />
      <View
        className="bg-surface"
        style={{ borderTopLeftRadius: theme.shape.radius, borderTopRightRadius: theme.shape.radius, maxHeight: '85%' }}
      >
        <SafeAreaView edges={['bottom']}>
          {visible && <SheetBody gameId={gameId} name={name} weight={weight} curve={curve} onClose={onClose} />}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function SheetBody({
  gameId,
  name,
  weight,
  curve,
  onClose,
}: {
  gameId: string;
  name: string;
  weight: number;
  curve: WeightCurve | null;
  onClose: () => void;
}) {
  const theme = useAppTheme();
  const c = theme.colors;
  const games = useCollectionStore((s) => s.games);
  const prefs = useCollectionStore((s) => s.gamePrefs);
  const [width, setWidth] = useState(0);

  const shelf = useMemo(() => shelfGames(games, prefs), [games, prefs]);
  const owned = shelf.some((g) => g.id === gameId);
  const dots = useMemo(() => pickDots(shelf, gameId, rankOf), [shelf, gameId]);
  const sentence = useMemo(() => shelfSentence(compareToShelf(weight, shelf, gameId, rankOf), owned), [weight, shelf, gameId, owned]);
  const heights = useMemo(() => (curve ? barHeights(curve.bins) : []), [curve]);
  const gameBin = curve ? binIndex(weight, curve.bins.length) : -1;
  const gameX = weightToFraction(weight);

  const labels = placeLabels(
    dots.map((d) => ({
      key: d.id,
      x: weightToFraction(d.weight) * width,
      lines: d.userRated ? [shortName(d.name), 'your rating'] : [shortName(d.name)],
    })),
    width,
    { charWidth: CHAR_WIDTH }
  );
  const [gameLabel] = placeLabels([{ key: 'game', x: gameX * width, lines: [shortName(name, 22)] }], width, {
    charWidth: CHAR_WIDTH * 1.1,
  });

  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 20 }}>
      <View className="flex-row items-start mb-4" style={{ gap: 12 }}>
        <Heading className="text-textPrimary text-base flex-1" accessibilityRole="header">
          {sheetTitle(name, weight)}
        </Heading>
        <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close complexity" testID="complexity-done" className="py-0.5 pl-2">
          <Text className="text-link text-base font-semibold">Done</Text>
        </TouchableOpacity>
      </View>

      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        testID="complexity-chart"
        accessible
        accessibilityLabel={`Chart: ${name} at ${weight.toFixed(1)} of 5 on BGG's complexity curve.${dots.length ? ` Your games: ${dots.map((d) => `${d.name} ${d.weight.toFixed(1)}`).join(', ')}.` : ''}`}
      >
        {/* This game's name above its line. */}
        <View style={{ height: 16 }}>
          {gameLabel && (
            <Text
              numberOfLines={1}
              style={{ position: 'absolute', left: gameLabel.left, width: gameLabel.width, textAlign: 'center', fontSize: LABEL_FONT + 1, fontWeight: '700', color: c.accent }}
            >
              {shortName(name, 22)}
            </Text>
          )}
        </View>

        {/* The curve: one thin bar per bin, this game's bin in the accent color. */}
        <View style={{ height: BARS_HEIGHT, flexDirection: 'row', alignItems: 'flex-end' }}>
          {heights.map((h, i) => (
            <View
              key={i}
              testID={i === gameBin ? 'curve-bar-game' : undefined}
              style={{
                flex: 1,
                marginHorizontal: 0.5,
                height: Math.max(1, h * (BARS_HEIGHT - 6)),
                backgroundColor: i === gameBin ? c.accent : c.textMuted,
                opacity: i === gameBin ? 1 : 0.35,
                borderTopLeftRadius: 1.5,
                borderTopRightRadius: 1.5,
              }}
            />
          ))}
          <View
            testID="game-marker"
            style={{ position: 'absolute', top: 0, bottom: 0, left: pct(gameX), marginLeft: -1, width: 2, backgroundColor: c.accent }}
          />
          <View
            style={{ position: 'absolute', top: -3, left: pct(gameX), marginLeft: -4, width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }}
          />
        </View>

        {/* Baseline with the player's games as dots. */}
        <View style={{ height: DOT + 6, justifyContent: 'center' }}>
          <View style={{ height: 1, backgroundColor: c.border }} />
          {dots.map((d) => (
            <View
              key={d.id}
              testID={`shelf-dot-${d.id}`}
              style={{
                position: 'absolute',
                left: pct(weightToFraction(d.weight)),
                marginLeft: -DOT / 2,
                top: 3,
                width: DOT,
                height: DOT,
                borderRadius: DOT / 2,
                backgroundColor: d.userRated ? c.surface : c.primary,
                borderWidth: 1.5,
                borderColor: c.primary,
              }}
            />
          ))}
        </View>
        {dots.length > 0 && (
          <View style={{ height: dots.some((d) => d.userRated) ? 28 : 16 }}>
            {labels.map((l) => {
              const d = dots.find((x) => x.id === l.key)!;
              return (
                <View key={l.key} style={{ position: 'absolute', left: l.left, width: l.width, alignItems: 'center' }}>
                  <Text numberOfLines={1} style={{ fontSize: LABEL_FONT, color: c.textSecondary, fontWeight: '600' }}>
                    {shortName(d.name)}
                  </Text>
                  {d.userRated && (
                    <Text numberOfLines={1} style={{ fontSize: LABEL_FONT - 1, color: c.textMuted }}>
                      your rating
                    </Text>
                  )}
                </View>
              );
            })}
          </View>
        )}

        <View className="flex-row mt-1">
          <Text className="text-textMuted flex-1" style={{ fontSize: 11 }}>1 Light</Text>
          <Text className="text-textMuted flex-1 text-center" style={{ fontSize: 11 }}>3</Text>
          <Text className="text-textMuted flex-1 text-right" style={{ fontSize: 11 }}>5 Heavy</Text>
        </View>
      </View>

      {sentence !== '' && <Text className="text-textSecondary text-sm mt-4 leading-5">{sentence}</Text>}
      {curve && <Text className="text-textMuted text-xs mt-2">{curveCaption(curve)}</Text>}
    </ScrollView>
  );
}
