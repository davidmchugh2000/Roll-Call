import { TouchableOpacity, View } from 'react-native';
import { useAppTheme } from '@/theme/useAppTheme';
import type { Theme } from '@/theme/themes';

/** 24 pt tall track plus 10 pt above and below: a 44 pt touch target. */
export const TOGGLE_HIT_SLOP = { top: 10, bottom: 10, left: 6, right: 6 };

/**
 * Colors of the switch. The off track (surfaceAlt) is barely different from
 * the card it sits on, so it is outlined in textMuted, which is at least 3:1
 * against background and surface in every theme (review M16). The on track
 * keeps the same outline width in primary, so the switch doesn't change size.
 */
export function toggleColors(theme: Theme, value: boolean) {
  const c = theme.colors;
  return {
    track: value ? c.primary : c.surfaceAlt,
    outline: value ? c.primary : c.textMuted,
    knob: c.knob,
  };
}

/** Outline width of the track, on and off. */
export const TOGGLE_OUTLINE_WIDTH = 1.5;

/**
 * The app's small on/off switch, drawn with theme colors. A screen reader
 * hears "<label>, switch, on/off". The label is required: the switch has no
 * visible text of its own.
 */
export function Toggle({
  value,
  onValueChange,
  accessibilityLabel,
  disabled = false,
  testID,
}: {
  value: boolean;
  onValueChange: () => void;
  accessibilityLabel: string;
  disabled?: boolean;
  testID?: string;
}) {
  const theme = useAppTheme();
  const colors = toggleColors(theme, value);
  return (
    <TouchableOpacity
      onPress={onValueChange}
      disabled={disabled}
      activeOpacity={0.8}
      accessibilityRole="switch"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: value, disabled }}
      hitSlop={TOGGLE_HIT_SLOP}
      testID={testID}
      style={{
        width: 42,
        height: 24,
        borderRadius: 12,
        backgroundColor: colors.track,
        borderWidth: TOGGLE_OUTLINE_WIDTH,
        borderColor: colors.outline,
        justifyContent: 'center',
        paddingHorizontal: 0.5,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <View
        style={{
          width: 19,
          height: 19,
          borderRadius: 9.5,
          backgroundColor: colors.knob,
          alignSelf: value ? 'flex-end' : 'flex-start',
        }}
      />
    </TouchableOpacity>
  );
}
