import { useEffect, useState } from 'react';
import { AccessibilityInfo, Text, TouchableOpacity, View } from 'react-native';
import { daysBetween, UNDO_MS } from '@/services/plays';
import { usePlaysStore, type PendingUndo } from '@/stores/playsStore';
import { useAppTheme } from '@/theme/useAppTheme';
import { COLUMN_WIDTH, cardShape, readableColumn } from '@/components/Themed';
import { PlayDaySheet, playDateText } from '@/components/PlayDaySheet';

/**
 * A snackbar for about five seconds after "We played this": "Logged a play of
 * Catan" with "Change day" and Undo. Sits at the bottom of the screen it is placed in.
 */
export function PlayUndoBar() {
  const movePlay = usePlaysStore((s) => s.movePlay);
  // The play whose day is being picked: the bar itself goes away meanwhile.
  const [moving, setMoving] = useState<PendingUndo | null>(null);
  return (
    <>
      <Bar onChangeDay={setMoving} />
      <PlayDaySheet
        visible={!!moving}
        title={moving?.title ?? ''}
        day={moving?.at}
        onPick={(at) => {
          if (moving) movePlay(moving, at);
          setMoving(null);
        }}
        onClose={() => setMoving(null)}
      />
    </>
  );
}

/** "Logged a play of Catan", with the date when that isn't today. */
const loggedText = ({ title, at }: PendingUndo): string =>
  `Logged a play of ${title}${daysBetween(at, Date.now()) > 0 ? ` on ${playDateText(at)}` : ''}`;

function Bar({ onChangeDay }: { onChangeDay: (play: PendingUndo) => void }) {
  const theme = useAppTheme();
  const c = theme.colors;
  const pending = usePlaysStore((s) => s.lastLogged);
  const undo = usePlaysStore((s) => s.undoLastPlay);
  const dismiss = usePlaysStore((s) => s.dismissUndo);

  useEffect(() => {
    if (!pending) return;
    AccessibilityInfo.announceForAccessibility?.(loggedText(pending));
    const t = setTimeout(() => {
      // Only the offer this timer was started for.
      if (usePlaysStore.getState().lastLogged?.at === pending.at) dismiss();
    }, UNDO_MS);
    return () => clearTimeout(t);
  }, [pending, dismiss]);

  if (!pending) return null;
  return (
    <View style={{ position: 'absolute', left: 16, right: 16, bottom: 16 }} pointerEvents="box-none">
      <View
        accessibilityLiveRegion="polite"
        style={{
          ...readableColumn, maxWidth: COLUMN_WIDTH - 32,
          flexDirection: 'row', alignItems: 'center', gap: 12,
          backgroundColor: c.surfaceAlt, borderColor: c.border, ...cardShape(theme),
          paddingHorizontal: 14, paddingVertical: 10,
        }}
      >
        <Text style={{ flex: 1, color: c.textPrimary, fontSize: 13 }} numberOfLines={2}>
          {loggedText(pending)}
        </Text>
        <TouchableOpacity
          onPress={() => onChangeDay(pending)}
          hitSlop={{ top: 14, bottom: 14, left: 6, right: 6 }}
          accessibilityRole="button"
          accessibilityHint="Logs this play for an earlier day"
        >
          <Text style={{ color: c.link, fontSize: 13, fontWeight: '600' }}>Change day</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={undo} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Undo logging ${pending.title}`}>
          <Text style={{ color: c.link, fontSize: 13, fontWeight: '700' }}>Undo</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
