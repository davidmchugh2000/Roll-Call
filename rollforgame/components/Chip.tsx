import type { ReactNode } from 'react';
import { Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import { useAppTheme } from '@/theme/useAppTheme';
import { chipShape } from '@/components/Themed';

/**
 * How a chip reads to a screen reader: a filter you can tick (checkbox), one
 * of a set (radio), an on/off setting (switch) or a plain button.
 */
export type ChipRole = 'checkbox' | 'radio' | 'switch' | 'button';

/** Grows the touch area to about 44 pt without changing how the chip looks. */
export const CHIP_HIT_SLOP = { top: 8, bottom: 8, left: 4, right: 4 };

type ChipProps = {
  label: string;
  selected?: boolean;
  onPress: () => void;
  /** Defaults to checkbox. */
  role?: ChipRole;
  /** What a screen reader says, when the visible label is not enough. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  disabled?: boolean;
  /** A small colored dot before the label (complexity chips). */
  dotColor?: string;
  /** sm for secondary rows (sort, On/Off); md for filters. */
  size?: 'sm' | 'md';
  /** Background when not selected; filters sit on the page, so transparent. */
  idleBackground?: 'transparent' | 'surface';
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  testID?: string;
};

/** A themed pill that a screen reader announces with its role and state. */
export function Chip({
  label,
  selected = false,
  onPress,
  role = 'checkbox',
  accessibilityLabel,
  accessibilityHint,
  disabled = false,
  dotColor,
  size = 'md',
  idleBackground = 'transparent',
  style,
  testID,
}: ChipProps) {
  const theme = useAppTheme();
  const c = theme.colors;
  const state =
    role === 'checkbox' || role === 'switch'
      ? { checked: selected, disabled }
      : role === 'radio'
      ? { checked: selected, selected, disabled }
      : { selected, disabled };
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={state}
      hitSlop={CHIP_HIT_SLOP}
      testID={testID}
      style={[
        {
          paddingHorizontal: 12,
          paddingVertical: size === 'sm' ? 5 : 6,
          ...chipShape(theme),
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          backgroundColor: selected ? c.primary : idleBackground === 'surface' ? c.surface : 'transparent',
          borderColor: selected ? c.strong : c.border,
          opacity: disabled ? 0.5 : 1,
        },
        style,
      ]}
    >
      {dotColor ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dotColor }} /> : null}
      <Text style={{ fontSize: size === 'sm' ? 12 : 13, fontWeight: '600', color: selected ? c.onPrimary : c.textSecondary }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}
