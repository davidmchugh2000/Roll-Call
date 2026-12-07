import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  BANDS,
  GAME_SIDES,
  bandFor,
  chartSummary,
  comparisonSentence,
  neighbours,
  pickDots,
  placeRampLabels,
  rampColumns,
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
import { Heading } from '@/components/Themed';

/** Chart geometry, after the mockup: ramp from y 24 (weight 5) down to the line at 170. */
const PAD = 12;
const RAMP_TOP = 24;
const BASE = 170;
const CHART_HEIGHT = BASE + 48;
/** One ramp column per this many points of width. */
const COLUMN_WIDTH = 2;
const STROKE = 2.5;
const GAME_DOT = 13;
const DOT = 13;
const LABEL_FONT = 11;
const GAME_FONT = 12;
/** Rough label widths per character, for the overlap check. */
const CHAR_WIDTH = 6.2;
const GAME_CHAR_WIDTH = 7.2;

const rankOf = (id: string) => getCatalogGame(id)?.rank;

/** "#22C3DD" at 0.13 -> "rgba(34,195,221,0.13)"; other color forms are returned as they are. */
export function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!m) return color;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${alpha})`;
}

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
}: {
  visible: boolean;
  onClose: () => void;
  gameId: string;
  name: string;
  weight: number;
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
          {visible && <SheetBody gameId={gameId} name={name} weight={weight} onClose={onClose} />}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function SheetBody({ gameId, name, weight, onClose }: { gameId: string; name: string; weight: number; onClose: () => void }) {
  const theme = useAppTheme();
  const c = theme.colors;
  const games = useCollectionStore((s) => s.games);
  const prefs = useCollectionStore((s) => s.gamePrefs);
  const [width, setWidth] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const shelf = useMemo(() => shelfGames(games, prefs), [games, prefs]);
  const dots = useMemo(() => pickDots(shelf, gameId, rankOf), [shelf, gameId]);
  const sentence = useMemo(() => comparisonSentence(weight, neighbours(weight, shelf, gameId, rankOf)), [weight, shelf, gameId]);

  const box: RampBox = { width, pad: PAD, top: RAMP_TOP, base: BASE };
  const columns = useMemo(() => rampColumns(Math.max(0, Math.round((width - 2 * PAD) / COLUMN_WIDTH))), [width]);
  const at = (w: number) => ({ x: rampX(w, box), y: rampY(w, box) });
  const game = at(weight);

  const chartNames = useMemo(() => [name, ...dots.map((d) => d.name)], [name, dots]);
  const selected = dots.find((d) => d.id === selectedId) ?? null;
  const short = (n: string, max?: number) => shortName(n, max, chartNames);

  // Labels: this game's first, then the dots in rank order; a label that
  // can't find a free side is dropped (its dot stays).
  const gameText = `${short(name, 18)} ${weight.toFixed(2)}`;
  const square = (x: number, y: number, size: number): Rect => ({ left: x - size / 2, top: y - size / 2, width: size, height: size });
  const title: Rect = { left: 0, top: 0, width: 100, height: 12 };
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
    <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 10, paddingBottom: 22 }}>
      <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: c.border, alignSelf: 'center', marginBottom: 12 }} />
      <View className="flex-row items-start mb-3" style={{ gap: 12 }}>
        <View className="flex-1">
          <Heading className="text-textPrimary text-xl" accessibilityRole="header">
            Complexity
          </Heading>
          <Text className="text-textSecondary text-sm">{sheetSubtitle(name, weight)}</Text>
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
            {/* Band boundaries at 2 and 3.5, dashed. */}
            {[2, 3.5].map((w) => (
              <View key={w} style={{ position: 'absolute', left: bandX(w), top: 20, height: BASE - 20, width: 1 }}>
                {Array.from({ length: Math.floor((BASE - 20) / 7) }, (_, i) => (
                  <View key={i} style={{ position: 'absolute', top: i * 7, width: 1, height: 3, backgroundColor: c.border }} />
                ))}
              </View>
            ))}

            {/* The ramp: thin columns under the curve, each topped with a stroke. */}
            <View
              testID="ramp"
              style={{ position: 'absolute', left: PAD, width: width - 2 * PAD, top: 0, height: BASE, flexDirection: 'row', alignItems: 'flex-end' }}
            >
              {columns.map((h, i) => (
                <View
                  key={i}
                  testID={i === 0 ? 'ramp-first' : i === columns.length - 1 ? 'ramp-last' : undefined}
                  style={{
                    flex: 1,
                    height: h * (BASE - RAMP_TOP) + STROKE,
                    backgroundColor: withAlpha(c.link, 0.13),
                    borderTopWidth: STROKE,
                    borderTopColor: withAlpha(c.link, 0.6),
                  }}
                />
              ))}
            </View>
            <View style={{ position: 'absolute', left: PAD, width: width - 2 * PAD, top: BASE, height: 1, backgroundColor: c.border }} />

            <Text
              style={{ position: 'absolute', left: 0, top: 0, fontSize: 10, letterSpacing: 0.6, color: c.textMuted }}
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

            {/* Band words under the line. */}
            <View style={{ position: 'absolute', left: PAD, top: BASE + 6, flexDirection: 'row' }}>
              {BANDS.map((b) => (
                <View key={b.label} style={{ width: bandX(b.to) - bandX(b.from), alignItems: 'center' }}>
                  <Text style={{ fontSize: 11, lineHeight: 14, fontWeight: '600', color: bandFor(weight) === b ? c.textPrimary : c.textSecondary }}>
                    {b.label}
                  </Text>
                  <Text style={{ fontSize: 11, lineHeight: 14, color: c.textMuted, textAlign: 'center' }}>
                    {b.words}
                  </Text>
                </View>
              ))}
            </View>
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
      <Text className="text-textMuted mt-2" style={{ fontSize: 11, lineHeight: 15 }}>
        {footnote}
      </Text>
    </ScrollView>
  );
}
