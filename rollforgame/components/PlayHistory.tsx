import { useState } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';
import { MIN_TARGET } from '@/components/IconButton';
import { PlayDaySheet, playDateText } from '@/components/PlayDaySheet';
import { cardShape } from '@/components/Themed';
import { useBggPlayGames } from '@/hooks/usePlayTimes';
import { dayOfTime, playRows } from '@/services/bggPlays';
import { playSummary, type PlayTimes } from '@/services/plays';
import { usePlaysStore } from '@/stores/playsStore';
import { useAppTheme } from '@/theme/useAppTheme';

/**
 * The game page's play line: "Played 3 times · last today ▸ · Log a play".
 * Tapping the summary lists the recent play dates, each with Remove (after a confirm) for a
 * play logged by mistake, and "Add an earlier play". Plays older than the recent dates kept are only
 * counted, so they can't be listed. Plays that are only on BGG are listed as
 * such; they can be changed there, not here.
 */
export function PlayHistory({
  id,
  title,
  entry,
  onLogPlay,
}: {
  id: string;
  title: string;
  /** Counted from the phone and BGG together. */
  entry: PlayTimes[string] | undefined;
  onLogPlay: () => void;
}) {
  const theme = useAppTheme();
  const logPlay = usePlaysStore((s) => s.logPlay);
  const removePlayAt = usePlaysStore((s) => s.removePlayAt);
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const summary = playSummary(entry, Date.now());
  const onPhone = usePlaysStore((s) => s.plays[id]);
  const rows = playRows(onPhone, useBggPlayGames()[id] ?? [], dayOfTime(Date.now()));
  const older = Math.max(0, (entry?.count ?? 0) - rows.reduce((n, r) => n + r.times, 0));

  const confirmRemove = (at: number) =>
    Alert.alert('Remove this play?', `${title}, ${playDateText(at)}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removePlayAt(id, at) },
    ]);

  const listable = rows.length > 0;

  return (
    <View className="mb-4" style={{ marginTop: -8 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        {listable ? (
          <TouchableOpacity
            onPress={() => setOpen((o) => !o)}
            accessibilityRole="button"
            accessibilityLabel={`${summary}. Play history`}
            accessibilityState={{ expanded: open }}
            hitSlop={12}
          >
            <Text className="text-textMuted text-xs">
              {summary} <Text className="text-link">{open ? '▾' : '▸'}</Text>
            </Text>
          </TouchableOpacity>
        ) : (
          <Text className="text-textMuted text-xs">{summary}</Text>
        )}
        <Text className="text-textMuted text-xs">·</Text>
        <TouchableOpacity
          onPress={onLogPlay}
          accessibilityRole="button"
          accessibilityHint="Logs a play of this game on this phone"
          hitSlop={12}
        >
          <Text className="text-link text-xs font-semibold">Log a play</Text>
        </TouchableOpacity>
      </View>
      {open && listable && (
        <View className="bg-surface border-border mt-2" style={cardShape(theme)} testID="play-history">
          {rows.map(({ at, times, bgg }, i) => (
            <View
              key={`${at}${bgg}`}
              className={`px-4 ${i > 0 ? 'border-t border-border' : ''}`}
              style={{ minHeight: MIN_TARGET, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
            >
              <Text className="text-textPrimary text-sm">{playDateText(at)}</Text>
              {bgg ? (
                <Text className="text-textMuted text-sm">{times === 1 ? 'On BGG' : `${times} on BGG`}</Text>
              ) : (
                <TouchableOpacity
                  onPress={() => confirmRemove(at)}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove the play on ${playDateText(at)}`}
                  hitSlop={8}
                  style={{ paddingVertical: 8, paddingLeft: 12 }}
                >
                  <Text style={{ color: theme.colors.danger }} className="text-sm font-semibold">
                    Remove
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          ))}
          {older > 0 && (
            <Text className="text-textMuted text-xs px-4 py-2 border-t border-border">
              And {older} older {older === 1 ? 'play' : 'plays'}.
            </Text>
          )}
          <TouchableOpacity
            onPress={() => setPicking(true)}
            accessibilityRole="button"
            className="px-4 border-t border-border"
            style={{ minHeight: MIN_TARGET, justifyContent: 'center' }}
          >
            <Text className="text-link text-sm font-semibold">Add an earlier play</Text>
          </TouchableOpacity>
        </View>
      )}
      <PlayDaySheet
        visible={picking}
        title={title}
        onPick={(at) => {
          setPicking(false);
          logPlay(id, title, at);
        }}
        onClose={() => setPicking(false)}
      />
    </View>
  );
}
