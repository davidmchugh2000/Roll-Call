import { useEffect } from 'react';
import { AccessibilityInfo, Text, TouchableOpacity, View } from 'react-native';
import { UNDO_MS } from '@/services/plays';
import { usePlaysStore } from '@/stores/playsStore';
import { useAppTheme } from '@/theme/useAppTheme';
import { COLUMN_WIDTH, cardShape, readableColumn } from '@/components/Themed';

/**
 * A snackbar for about five seconds after "We played this": "Logged a play of
 * Catan" with Undo. Sits at the bottom of the screen it is placed in.
 */
export function PlayUndoBar() {
  const theme = useAppTheme();
  const c = theme.colors;
  const pending = usePlaysStore((s) => s.lastLogged);
  const undo = usePlaysStore((s) => s.undoLastPlay);
  const dismiss = usePlaysStore((s) => s.dismissUndo);

  useEffect(() => {
    if (!pending) return;
    AccessibilityInfo.announceForAccessibility?.(`Logged a play of ${pending.title}`);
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
          Logged a play of {pending.title}
        </Text>
        <TouchableOpacity onPress={undo} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Undo logging ${pending.title}`}>
          <Text style={{ color: c.link, fontSize: 13, fontWeight: '700' }}>Undo</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
