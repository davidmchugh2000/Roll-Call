import type { ReactNode } from 'react';
import { TouchableOpacity, type Insets, type StyleProp, type ViewStyle } from 'react-native';

export const MIN_TARGET = 44;

/** hitSlop that grows a w x h control to at least 44 x 44 pt. */
export function hitSlopFor(width: number, height: number = width): Insets {
  const x = Math.max(0, Math.ceil((MIN_TARGET - width) / 2));
  const y = Math.max(0, Math.ceil((MIN_TARGET - height) / 2));
  return { top: y, bottom: y, left: x, right: x };
}

/**
 * hitSlop for a short text link (Retry, Reset, Clear) set in 12-14 pt type,
 * about 16 pt tall: 14 above and below makes it at least 44 pt tall.
 */
export const TEXT_LINK_HIT_SLOP: Insets = { top: 14, bottom: 14, left: 12, right: 12 };

/**
 * A button whose face is an icon, an emoji or a symbol such as ✕ or +.
 * The label is required, since a screen reader cannot read the symbol
 * meaningfully. `size` is the drawn size; the touch area is at least 44 pt.
 */
export function IconButton({
  accessibilityLabel,
  accessibilityHint,
  onPress,
  size = 28,
  disabled = false,
  style,
  children,
  testID,
}: {
  accessibilityLabel: string;
  accessibilityHint?: string;
  onPress: () => void;
  size?: number;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  testID?: string;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      hitSlop={hitSlopFor(size)}
      testID={testID}
      style={[{ minWidth: size, minHeight: size, alignItems: 'center', justifyContent: 'center' }, style]}
    >
      {children}
    </TouchableOpacity>
  );
}
