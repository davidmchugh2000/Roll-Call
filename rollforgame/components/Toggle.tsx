import { TouchableOpacity, View } from 'react-native';
import { useAppTheme } from '@/theme/useAppTheme';

/** 24 pt tall track plus 10 pt above and below: a 44 pt touch target. */
export const TOGGLE_HIT_SLOP = { top: 10, bottom: 10, left: 6, right: 6 };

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
        backgroundColor: value ? theme.colors.primary : theme.colors.surfaceAlt,
        justifyContent: 'center',
        paddingHorizontal: 2,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <View
        style={{
          width: 20,
          height: 20,
          borderRadius: 10,
          backgroundColor: theme.colors.knob,
          alignSelf: value ? 'flex-end' : 'flex-start',
        }}
      />
    </TouchableOpacity>
  );
}
