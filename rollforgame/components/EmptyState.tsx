import type { ComponentProps } from 'react';
import { Text, TouchableOpacity, View, type ViewStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAppTheme } from '@/theme/useAppTheme';

export type EmptyStateAction = {
  label: string;
  onPress: () => void;
  /** Spoken instead of the label, when the label alone is unclear. */
  accessibilityLabel?: string;
};

/**
 * One look for "nothing here" (and "couldn't load") across the app: a muted
 * icon, one sentence, and at most one action, or two when there are two ways
 * to fill the screen.
 */
export function EmptyState({
  icon,
  message,
  action,
  secondAction,
  compact = false,
  style,
  testID,
}: {
  icon: ComponentProps<typeof Ionicons>['name'];
  message: string;
  action?: EmptyStateAction | null;
  secondAction?: EmptyStateAction | null;
  /** Smaller, for inside a card (Deals). */
  compact?: boolean;
  style?: ViewStyle;
  testID?: string;
}) {
  const c = useAppTheme().colors;
  return (
    <View
      style={[{ alignItems: 'center', paddingHorizontal: 24, paddingVertical: compact ? 4 : 32 }, style]}
      testID={testID}
    >
      <View accessible accessibilityRole="text" accessibilityLabel={message} style={{ alignItems: 'center' }}>
        <Ionicons
          name={icon}
          size={compact ? 22 : 32}
          color={c.textMuted}
          style={{ marginBottom: compact ? 6 : 10 }}
          accessibilityElementsHidden
          importantForAccessibility="no"
        />
        <Text style={{ color: c.textSecondary, fontSize: 14, lineHeight: 20, textAlign: 'center' }}>{message}</Text>
      </View>
      {[action, secondAction].map((a) => a ? (
        <TouchableOpacity
          key={a.label}
          onPress={a.onPress}
          accessibilityRole="button"
          accessibilityLabel={a.accessibilityLabel ?? a.label}
          hitSlop={8}
          style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, marginTop: compact ? 0 : 4 }}
        >
          <Text style={{ color: c.link, fontSize: 14, fontWeight: '600' }}>{a.label}</Text>
        </TouchableOpacity>
      ) : null)}
    </View>
  );
}
