import { useState } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';
import { MIN_TARGET } from '@/components/IconButton';
import { cardShape } from '@/components/Themed';
import { playSummary, type PlayEntry } from '@/services/plays';
import { usePlaysStore } from '@/stores/playsStore';
import { useAppTheme } from '@/theme/useAppTheme';

/** "Tue, Dec 8, 2026" in the phone's locale. */
export function playDateText(at: number): string {
  return new Date(at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * The game page's play line: "Played 3 times · last today ▸ · Log a play".
 * Tapping the summary lists the recent play dates, each with Remove (after a confirm) for a
 * play logged by mistake. Plays older than the recent dates kept are only
 * counted, so they can't be listed.
 */
export function PlayHistory({
  id,
  title,
  entry,
  onLogPlay,
}: {
  id: string;
  title: string;
  entry: PlayEntry | undefined;
  onLogPlay: () => void;
}) {
  const theme = useAppTheme();
  const removePlayAt = usePlaysStore((s) => s.removePlayAt);
  const [open, setOpen] = useState(false);
  const summary = playSummary(entry, Date.now());
  const dates = entry?.recent ?? [];
  const older = Math.max(0, (entry?.count ?? 0) - dates.length);

  const confirmRemove = (at: number) =>
    Alert.alert('Remove this play?', `${title}, ${playDateText(at)}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => removePlayAt(id, at) },
    ]);

  const listable = dates.length > 0;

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
          {dates.map((at, i) => (
            <View
              key={at}
              className={`px-4 ${i > 0 ? 'border-t border-border' : ''}`}
              style={{ minHeight: MIN_TARGET, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
            >
              <Text className="text-textPrimary text-sm">{playDateText(at)}</Text>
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
            </View>
          ))}
          {older > 0 && (
            <Text className="text-textMuted text-xs px-4 py-2 border-t border-border">
              And {older} older {older === 1 ? 'play' : 'plays'}.
            </Text>
          )}
        </View>
      )}
    </View>
  );
}
