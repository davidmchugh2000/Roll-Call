import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Line, Path } from 'react-native-svg';
import {
  BANDS,
  GAME_SIDES,
  bandFor,
  chartSummary,
  comparisonSentence,
  neighbours,
  pickDots,
  placeRampLabels,
  rampPaths,
  rampX,
  rampY,
  sentenceText,
  sheetSubtitle,
  shelfGames,
  shortName,
  type RampBox,
  type Rect,
} from '@/services/complexityChart';
import { getCatalogGame } from '@/services/search';
import { useCollectionStore } from '@/stores/collectionStore';
import { useAppTheme } from '@/theme/useAppTheme';
import { Heading, readableColumn } from '@/components/Themed';

/** Chart geometry, after the mockup: ramp from y 24 (weight 5) down to the line at 170. */
const PAD = 12;
const RAMP_TOP = 24;
const BASE = 170;
const CHART_HEIGHT = BASE + 56;
const STROKE = 2.5;
const GAME_DOT = 13;
const DOT = 13;
const LABEL_FONT = 11;
const GAME_FONT = 12;
/** Rough label widths per character, for the overlap check. */
const CHAR_WIDTH = 6.2;
const GAME_CHAR_WIDTH = 7.2;

const rankOf = (id: string) => getCatalogGame(id)?.rank;

import { withAlpha } from '@/theme/themes';

/**
 * Bottom sheet from the Complexity chip: a ramp of effort to learn across
 * BGG weight, getting steeper as games get heavier, with this game marked in
 * the accent color, up to 5 of the player's best-ranked games as dots on it,
 * and one sentence comparing it with its nearest games on their shelf. Drawn
 * with plain Views (no SVG module), coloured from the theme.
 */
export function ComplexitySheet({
  visible,
  onClose,
  gameId,
  name,
  weight,
  bggWeight,
}: {
  visible: boolean;
  onClose: () => void;
  gameId: string;
  name: string;
  weight: number;
  /** Set when `weight` is the player's own rating: BGG's weight (0 when unknown), named under the title. */
  bggWeight?: number;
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
          {visible && <SheetBody gameId={gameId} name={name} weight={weight} bggWeight={bggWeight} onClose={onClose} />}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function SheetBody({ gameId, name, weight, bggWeight, onClose }: { gameId: string; name: string; weight: number; bggWeight?: number; onClose: () => void }) {
  const theme = useAppTheme();
  const c = theme.colors;
  const games = useCollectionStore((s) => s.games);
  const prefs = useCollectionStore((s) => s.gamePrefs);
  const [width, setWidth] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const shelf = useMemo(() => shelfGames(games, prefs), [games, prefs]);
  // Dots at least a dot and a half apart (centre to centre), so none crowd another or this game's marker.
  const dots = useMemo(
    () => pickDots(shelf, gameId, rankOf, undefined, { box: { width, pad: PAD, top: RAMP_TOP, base: BASE }, gameWeight: weight, minGap: DOT * 1.5 }),
    [shelf, gameId, width, weight]
  );
  const nb = useMemo(() => neighbours(weight, shelf, gameId, rankOf), [weight, shelf, gameId]);
  const sentence = useMemo(() => comparisonSentence(weight, nb), [weight, nb]);
  // With nothing on the shelf to compare, the sentence already describes the band.
  const showBandWords = !!(nb.lighter || nb.heavier);

  const box: RampBox = { width, pad: PAD, top: RAMP_TOP, base: BASE };
  const paths = useMemo(() => rampPaths({ width, pad: PAD, top: RAMP_TOP, base: BASE }), [width]);
  const at = (w: number) => ({ x: rampX(w, box), y: rampY(w, box) });
  const game = at(weight);

  const chartNames = useMemo(() => [name, ...dots.map((d) => d.name)], [name, dots]);
  const selected = dots.find((d) => d.id === selectedId) ?? null;
  const short = (n: string, max?: number) => shortName(n, max, chartNames);

  // Labels: this game's first, then the dots in rank order; a label that
  // can't find a free side is dropped (its dot stays).
  const gameText = `${short(name, 18)} ${weight.toFixed(2)}`;
  const square = (x: number, y: number, size: number): Rect => ({ left: x - size / 2, top: y - size / 2, width: size, height: size });
  const title: Rect = { left: 0, top: 0, width: 120, height: 15 };
  const dotRects = [square(game.x, game.y, GAME_DOT), ...dots.map((d) => square(at(d.weight).x, at(d.weight).y, DOT))];
  const [gameLabel] = placeRampLabels(
    [{ key: 'game', weight, width: gameText.length * GAME_CHAR_WIDTH + 4, height: 16, sides: GAME_SIDES }],
    box,
    [title, ...dotRects]
  );
  const dotLabels = placeRampLabels(
    dots.map((d) => ({
      key: d.id,
      weight: d.weight,
      width: Math.max(short(d.name).length * CHAR_WIDTH, d.userRated ? 11 * CHAR_WIDTH * 0.9 : 0) + 4,
      height: d.userRated ? 28 : 15,
    })),
    box,
    [title, ...dotRects, ...(gameLabel ? [gameLabel] : []), ...(gameLabel?.leader ? [gameLabel.leader] : [])]
  );

  const footnote = dots.length
    ? `Each point of BGG weight feels like more work than the last, so the curve gets steeper. Dots: your ${dots.length === 1 ? 'most popular game' : `${dots.length} most popular games`}.`
    : 'Each point of BGG weight feels like more work than the last, so the curve gets steeper.';
  const bandX = (w: number) => rampX(w, box);

  return (
    <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 22, ...readableColumn }}>
      <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: c.border, alignSelf: 'center', marginBottom: 12 }} />
      <View className="flex-row items-start mb-3" style={{ gap: 12 }}>
        <View className="flex-1">
          <Heading className="text-textPrimary text-xl" accessibilityRole="header">
            Complexity
          </Heading>
          <Text className="text-textSecondary text-sm">{sheetSubtitle(name, weight, bggWeight)}</Text>
        </View>
        <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close complexity" testID="complexity-done" className="py-0.5 pl-2">
          <Text className="text-link text-base font-semibold">Done</Text>
        </TouchableOpacity>
      </View>

      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        testID="complexity-chart"
        accessible
        accessibilityRole="image"
        accessibilityLabel={chartSummary(name, weight, dots)}
        style={{ height: CHART_HEIGHT }}
      >
        {width > 0 && (
          <>
            {/* Vector drawing: dashed band boundaries at the Roll complexity cutoffs, the ramp's tinted area and its curve, the baseline. */}
            <Svg testID="ramp" width={width} height={BASE + 1} style={{ position: 'absolute', left: 0, top: 0 }}>
              {BANDS.slice(1).map((b) => b.from).map((w) => (
                <Line key={w} x1={bandX(w) + 0.5} x2={bandX(w) + 0.5} y1={20} y2={BASE} stroke={c.border} strokeWidth={1} strokeDasharray="3 4" />
              ))}
              <Path testID="ramp-area" d={paths.area} fill={withAlpha(c.link, 0.13)} />
              <Path
                testID="ramp-line"
                d={paths.line}
                fill="none"
                stroke={withAlpha(c.link, 0.6)}
                strokeWidth={STROKE}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <Line x1={PAD} x2={width - PAD} y1={BASE + 0.5} y2={BASE + 0.5} stroke={c.border} strokeWidth={1} />
            </Svg>

            <Text
              style={{ position: 'absolute', left: 0, top: 0, fontSize: 12, letterSpacing: 0.6, color: c.textMuted }}
            >
              EFFORT TO LEARN
            </Text>

            {/* This game: an accent point on the ramp, its name above on a line down to it. */}
            {gameLabel?.leader && (
              <View
                testID="game-line"
                style={{ position: 'absolute', left: gameLabel.leader.left, top: gameLabel.leader.top, width: 2, height: game.y - gameLabel.leader.top, backgroundColor: c.accent }}
              />
            )}
            <View
              testID="game-marker"
              style={{
                position: 'absolute',
                left: game.x - GAME_DOT / 2,
                top: game.y - GAME_DOT / 2,
                width: GAME_DOT,
                height: GAME_DOT,
                borderRadius: GAME_DOT / 2,
                backgroundColor: c.accent,
                borderWidth: 2.5,
                borderColor: c.surface,
              }}
            />
            {gameLabel && (
              <Text
                testID="game-label"
                numberOfLines={1}
                style={{
                  position: 'absolute',
                  left: gameLabel.left,
                  top: gameLabel.top,
                  width: gameLabel.width,
                  textAlign: gameLabel.side === 'left' || gameLabel.side === 'aboveLeft' ? 'right' : gameLabel.side === 'right' ? 'left' : 'center',
                  fontSize: GAME_FONT,
                  fontWeight: '700',
                  color: c.accent,
                }}
              >
                {gameText}
              </Text>
            )}

            {/* The player's games as dots on the ramp. */}
            {dots.map((d) => {
              const p = at(d.weight);
              return (
                <Pressable
                  key={d.id}
                  testID={`shelf-dot-${d.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${d.name}, ${d.weight.toFixed(2)} of 5`}
                  hitSlop={10}
                  onPress={() => setSelectedId((cur) => (cur === d.id ? null : d.id))}
                  style={{
                    position: 'absolute',
                    left: p.x - DOT / 2,
                    top: p.y - DOT / 2,
                    width: DOT,
                    height: DOT,
                    borderRadius: DOT / 2,
                    backgroundColor: c.textPrimary,
                    borderWidth: 2,
                    borderColor: c.surface,
                  }}
                />
              );
            })}
            {dotLabels.map((l) =>
              l.leader ? (
                <View
                  key={`line-${l.key}`}
                  style={{ position: 'absolute', left: l.leader.left + 0.5, top: l.leader.top, width: 1, height: l.leader.height, backgroundColor: c.textMuted, opacity: 0.6 }}
                />
              ) : null
            )}
            {dotLabels.map((l) => {
              const d = dots.find((x) => x.id === l.key)!;
              const align = l.side === 'left' || l.side === 'aboveLeft' ? 'flex-end' : l.side === 'right' ? 'flex-start' : 'center';
              return (
                <Pressable
                  key={l.key}
                  testID={`shelf-label-${l.key}`}
                  accessibilityRole="button"
                  accessibilityLabel={d.name}
                  onPress={() => setSelectedId((cur) => (cur === d.id ? null : d.id))}
                  style={{ position: 'absolute', left: l.left, top: l.top, width: l.width, alignItems: align }}
                >
                  <Text numberOfLines={1} style={{ fontSize: LABEL_FONT, color: c.textSecondary }}>
                    {short(d.name)}
                  </Text>
                  {d.userRated && (
                    <Text numberOfLines={1} style={{ fontSize: LABEL_FONT - 1, color: c.textMuted }}>
                      your rating
                    </Text>
                  )}
                </Pressable>
              );
            })}

            {/* Band names under the line (short ones fit the narrow middle bands); this game's band is bold. */}
            <View style={{ position: 'absolute', left: PAD, top: BASE + 6, flexDirection: 'row' }}>
              {BANDS.map((b) => (
                <View key={b.label} style={{ width: bandX(b.to) - bandX(b.from), alignItems: 'center' }}>
                  <Text
                    numberOfLines={1}
                    accessibilityLabel={b.label}
                    style={{ fontSize: 11, lineHeight: 15, fontWeight: bandFor(weight) === b ? '700' : '500', color: bandFor(weight) === b ? c.textPrimary : c.textMuted }}
                  >
                    {b.short}
                  </Text>
                </View>
              ))}
            </View>
            {showBandWords && <Text style={{ position: 'absolute', left: PAD, right: PAD, top: BASE + 22, fontSize: 12, lineHeight: 15, color: c.textMuted, textAlign: 'center' }}>
              {`${bandFor(weight).label}: ${bandFor(weight).words}`}
            </Text>}
          </>
        )}
      </View>

      {selected && (
        <Text className="text-textSecondary mt-2" style={{ fontSize: 13 }} testID="dot-detail" accessibilityLiveRegion="polite">
          {sheetSubtitle(selected.name, selected.weight)}
        </Text>
      )}
      <Text className="text-textPrimary mt-3" style={{ fontSize: 15, lineHeight: 22 }} accessibilityLabel={sentenceText(sentence)} testID="complexity-sentence">
        {sentence.map((p, i) => (
          <Text key={i} style={p.strong ? { fontWeight: '600' } : undefined}>
            {p.text}
          </Text>
        ))}
      </Text>
      <Text className="text-textMuted mt-2" style={{ fontSize: 12, lineHeight: 15 }}>
        {footnote}
      </Text>
    </ScrollView>
  );
}
