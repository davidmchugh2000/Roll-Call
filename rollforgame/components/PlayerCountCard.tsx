import { Text, View, type TextStyle, type ViewStyle } from 'react-native';
import { BAR_DOWN, BAR_UP, playerCountCard, type CountColumn, type PlayerCountInput } from '@/services/playerCounts';
import { useAppTheme } from '@/theme/useAppTheme';
import { voteBarColors, type Theme } from '@/theme/themes';
import { cardShape } from '@/components/Themed';


const BAR_WIDTH = 20;


/**
 * Players on the game page: "Players · 1–5 … Best 3–4" over one column of
 * vote bars per player count. Yes votes grow up from the line (best solid,
 * recommended a lighter shade of the theme's primary, best a darker one), not-recommended votes hang below it in the theme's
 * danger color. Best counts get a tinted column and a bold number,
 * not-recommended ones a struck-through number, thin polls are faded.
 * Without a poll (custom games) it is just the title line. One summary is
 * read out for the whole card.
 */
export function PlayerCountCard(props: PlayerCountInput) {
  const theme = useAppTheme();
  const c = theme.colors;
  const model = playerCountCard(props);
  if (!model) return null;
  const bars = model.mode !== 'none';
  // Old cached details only know best/good: no votes below the line to draw.
  const down = model.mode === 'poll' ? BAR_DOWN : 0;

  return (
    <View
      className="bg-surface border-border px-3 py-2.5 mb-2"
      style={cardShape(theme)}
      accessible
      accessibilityLabel={model.accessibilityLabel}
      testID="player-count-card"
    >
      <View className="flex-row items-baseline justify-between" style={{ gap: 8 }}>
        <Text className="text-textMuted text-xs">{model.title}</Text>
        {model.bestText !== '' && <Text className="text-link text-sm font-semibold">{model.bestText}</Text>}
      </View>
      {bars && (
        <>
          <View className="flex-row mt-2" style={{ gap: 4 }}>
            {model.columns.map((col) => (
              <Column key={col.label} col={col} theme={theme} down={down} />
            ))}
          </View>
          <View className="flex-row flex-wrap items-center mt-2" style={{ columnGap: 12, rowGap: 2 }}>
            <Swatch label="Best" theme={theme} style={{ backgroundColor: voteBarColors(theme).best }} />
            <Swatch label="Good" theme={theme} style={goodStyle(theme)} />
            {model.mode === 'poll' && (
              <Swatch label="Not recommended (below the line)" theme={theme} style={{ backgroundColor: c.danger }} />
            )}
          </View>
        </>
      )}
    </View>
  );
}

/** The Good fill, with its thin edge on light themes. */
function goodStyle(theme: Theme): ViewStyle {
  const { good, goodEdge } = voteBarColors(theme);
  return goodEdge ? { backgroundColor: good, borderWidth: 1, borderColor: goodEdge } : { backgroundColor: good };
}

function Column({ col, theme, down }: { col: CountColumn; theme: Theme; down: number }) {
  const c = theme.colors;
  const best = col.state === 'best';
  const label: TextStyle =
    col.state === 'best'
      ? { color: c.textPrimary, fontWeight: '700' }
      : col.state === 'good'
        ? { color: c.textSecondary, fontWeight: '500' }
        : col.state === 'no'
          ? { color: c.textMuted, fontWeight: '400', textDecorationLine: 'line-through' }
          : { color: c.textMuted, fontWeight: '400' };
  return (
    <View
      testID={`count-col-${col.label}-${col.state}`}
      style={{
        flex: 1,
        maxWidth: 38,
        paddingVertical: 6,
        borderRadius: 10,
        alignItems: 'center',
        backgroundColor: best ? c.surfaceAlt : 'transparent',
        opacity: col.state === 'thin' ? 0.45 : 1,
      }}
    >
      <View style={{ width: BAR_WIDTH, height: BAR_UP, justifyContent: 'flex-end' }}>
        {col.goodUp > 0 && (
          <View
            testID={`bar-good-${col.label}`}
            style={{
              height: col.goodUp,
              ...goodStyle(theme),
              borderBottomWidth: 0,
              borderTopLeftRadius: 4,
              borderTopRightRadius: 4,
            }}
          />
        )}
        {col.bestUp > 0 && (
          <View
            testID={`bar-best-${col.label}`}
            style={{
              height: col.bestUp,
              backgroundColor: voteBarColors(theme).best,
              borderTopLeftRadius: col.goodUp < 2 ? 4 : 0,
              borderTopRightRadius: col.goodUp < 2 ? 4 : 0,
            }}
          />
        )}
      </View>
      <View style={{ width: '80%', height: 2, backgroundColor: c.textSecondary }} />
      {down > 0 && (
        <View style={{ width: BAR_WIDTH, height: down, justifyContent: 'flex-start' }}>
          {col.noDown > 0 && (
            <View
              testID={`bar-no-${col.label}`}
              style={{ height: col.noDown, backgroundColor: c.danger, borderBottomLeftRadius: 4, borderBottomRightRadius: 4 }}
            />
          )}
        </View>
      )}
      <Text testID={`count-label-${col.label}`} style={{ marginTop: 4, fontSize: 13, ...label }}>
        {col.label}
      </Text>
    </View>
  );
}

function Swatch({ label, theme, style }: { label: string; theme: Theme; style: object }) {
  return (
    <View className="flex-row items-center" style={{ gap: 5 }}>
      <View style={{ width: 10, height: 10, borderRadius: 2, ...style }} />
      <Text style={{ fontSize: 12, color: theme.colors.textSecondary }}>{label}</Text>
    </View>
  );
}
