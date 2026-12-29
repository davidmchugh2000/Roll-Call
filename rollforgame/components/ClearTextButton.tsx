import { Platform, Text, TouchableOpacity } from 'react-native';
import { useAppTheme } from '@/theme/useAppTheme';

const isAndroid = Platform.OS === 'android';

/** Keeps typed text clear of the ✕; add to the style of a field that has a ClearTextButton. */
export const CLEAR_TEXT_ROOM = isAndroid ? { paddingRight: 44 } : null;

/**
 * The ✕ that empties a text field on Android. iPhone draws its own
 * (clearButtonMode, which Android ignores), so this draws nothing there.
 * Put it right after the field, in a View that holds only the two; `right` is
 * that View's padding.
 */
export function ClearTextButton({
  value,
  onClear,
  label,
  right = 0,
}: {
  value: string;
  onClear: () => void;
  label: string;
  right?: number;
}) {
  const theme = useAppTheme();
  if (!isAndroid || !value) return null;
  return (
    <TouchableOpacity
      onPress={onClear}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ position: 'absolute', top: 0, bottom: 0, right, width: 44, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={{ color: theme.colors.textMuted, fontSize: 16 }}>✕</Text>
    </TouchableOpacity>
  );
}
