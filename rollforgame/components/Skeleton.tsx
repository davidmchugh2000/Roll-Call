import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { Animated, View, type DimensionValue, type ViewStyle } from 'react-native';
import { useAppTheme } from '@/theme/useAppTheme';
import { useReduceMotion } from '@/theme/useReduceMotion';
import { cardShape } from '@/components/Themed';

/** Shared pulse, so every block in a group fades together. null: no motion. */
const PulseContext = createContext<Animated.Value | null>(null);

/**
 * A group of placeholder blocks shown while something loads. The blocks
 * fade gently in and out together; with Reduce Motion on they stay still.
 * Screen readers hear `label` once, not the blocks.
 */
export function Skeleton({ label, children, style, testID }: { label: string; children: ReactNode; style?: ViewStyle; testID?: string }) {
  const reduceMotion = useReduceMotion();
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (reduceMotion) {
      pulse.setValue(1);
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.45, duration: 700, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [reduceMotion, pulse]);

  return (
    <PulseContext.Provider value={reduceMotion ? null : pulse}>
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        accessibilityState={{ busy: true }}
        style={style}
        testID={testID}
      >
        {children}
      </View>
    </PulseContext.Provider>
  );
}

/** One placeholder block in the theme's quiet surface color. */
export function SkeletonBlock({
  width = '100%',
  height = 12,
  round = false,
  style,
}: {
  width?: DimensionValue;
  height?: number;
  /** Pill-shaped (for chips) rather than the small control radius. */
  round?: boolean;
  style?: ViewStyle;
}) {
  const theme = useAppTheme();
  const pulse = useContext(PulseContext);
  return (
    <Animated.View
      testID="skeleton-block"
      style={[
        {
          width,
          height,
          borderRadius: round ? height / 2 : Math.min(theme.shape.radiusSmall, height / 2),
          backgroundColor: theme.colors.surfaceAlt,
        },
        pulse ? { opacity: pulse } : null,
        style,
      ]}
    />
  );
}

/** Stands in for the player count card, chips and description on the game page. */
export function GameDetailsSkeleton() {
  const theme = useAppTheme();
  return (
    <Skeleton label="Loading game details" style={{ marginBottom: 20 }} testID="game-details-skeleton">
      <View className="bg-surface border-border p-4 mb-3" style={cardShape(theme)}>
        <SkeletonBlock width="40%" height={14} style={{ marginBottom: 12 }} />
        <SkeletonBlock height={28} style={{ marginBottom: 8 }} />
        <SkeletonBlock width="70%" height={10} />
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 20 }}>
        <SkeletonBlock width={110} height={32} round />
        <SkeletonBlock width={130} height={32} round />
      </View>
      <SkeletonBlock height={12} style={{ marginBottom: 8 }} />
      <SkeletonBlock height={12} style={{ marginBottom: 8 }} />
      <SkeletonBlock width="80%" height={12} />
    </Skeleton>
  );
}

/** Stands in for the top deals (one card per store) while prices load. */
export function DealsSkeleton({ rows = 3 }: { rows?: number }) {
  const theme = useAppTheme();
  return (
    <Skeleton label="Loading prices" testID="deals-skeleton">
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} className="flex-row items-center bg-surface px-4 py-3 mb-2 border-border" style={cardShape(theme)}>
          <View style={{ flex: 1 }}>
            <SkeletonBlock width="55%" height={12} style={{ marginBottom: 6 }} />
            <SkeletonBlock width="35%" height={10} />
          </View>
          <SkeletonBlock width={56} height={18} />
        </View>
      ))}
    </Skeleton>
  );
}
