import { Text, View, type AccessibilityActionEvent } from 'react-native';
import { Slider } from '@miblanchard/react-native-slider';
import { TIME_STEPS } from '@/services/rollFilter';
import { useAppTheme } from '@/theme/useAppTheme';

export { TIME_STEPS };
const TIME_STEP_LABELS = ['', '30m', '45m', '1h', '90m', '2h', '3h', '4h', '6h', 'Any'];
/** The library's thumb width. A thumb's middle stops half of it short of each end of the track. */
const THUMB = 20;

export type TimeRangeAction = 'increment' | 'decrement' | 'longerMinimum' | 'shorterMinimum';

/**
 * The screen-reader controls for the range: swipe up/down (increment,
 * decrement) moves the longest time; two custom actions move the shortest.
 * The two ends never cross. Returns stop indexes.
 */
export function stepTimeRange(lo: number, hi: number, action: TimeRangeAction, last = TIME_STEPS.length - 1): [number, number] {
  switch (action) {
    case 'increment':
      return [lo, Math.min(last, hi + 1)];
    case 'decrement':
      return [lo, Math.max(lo, hi - 1)];
    case 'longerMinimum':
      return [Math.min(hi, lo + 1), hi];
    case 'shorterMinimum':
      return [Math.max(0, lo - 1), hi];
  }
}

function spoken(minutes: number): string {
  if (minutes % 60 === 0) return minutes === 60 ? '1 hour' : `${minutes / 60} hours`;
  return `${minutes} minutes`;
}

/** What a screen reader says for the range, e.g. "30 minutes to 2 hours". */
export function timeRangeText(lo: number, hi: number, last = TIME_STEPS.length - 1): string {
  const min = TIME_STEPS[lo];
  const anyLength = hi >= last;
  if (min === 0 && anyLength) return 'Any length';
  if (min === 0) return `Up to ${spoken(TIME_STEPS[hi])}`;
  if (anyLength) return `At least ${spoken(min)}`;
  return `${spoken(min)} to ${spoken(TIME_STEPS[hi])}`;
}

/**
 * Two-thumb play time slider. The drawn slider is hidden from screen
 * readers; the whole block is one adjustable element instead.
 */
export function TimeRangeSlider({
  minTime,
  maxTime,
  onChange,
}: {
  minTime: number;
  maxTime: number;
  onChange: (minTime: number, maxTime: number) => void;
}) {
  const theme = useAppTheme();
  const c = theme.colors;
  const last = TIME_STEPS.length - 1;
  const lo = Math.max(0, TIME_STEPS.indexOf(minTime));
  const hiIdx = TIME_STEPS.indexOf(maxTime);
  const hi = hiIdx >= 0 ? hiIdx : last;

  const onAction = (e: AccessibilityActionEvent) => {
    const [nlo, nhi] = stepTimeRange(lo, hi, e.nativeEvent.actionName as TimeRangeAction, last);
    if (nlo !== lo || nhi !== hi) onChange(TIME_STEPS[nlo], TIME_STEPS[nhi]);
  };

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Play time"
      accessibilityHint="Swipe up or down to change the longest time. Use actions to change the shortest."
      accessibilityValue={{ text: timeRangeText(lo, hi, last) }}
      accessibilityActions={[
        { name: 'increment', label: 'Longer maximum' },
        { name: 'decrement', label: 'Shorter maximum' },
        { name: 'longerMinimum', label: 'Longer minimum' },
        { name: 'shorterMinimum', label: 'Shorter minimum' },
      ]}
      onAccessibilityAction={onAction}
      testID="time-range"
    >
      <View
        style={{ marginHorizontal: THUMB / 2, marginBottom: 2 }}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        {TIME_STEP_LABELS.map((label, i) => (
          <Text
            key={i}
            // One step wide, centered on its step; larger text shrinks to fit rather than overlap.
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{
              // The first label is empty; it stays in the flow to give the row its height.
              position: i === 0 ? 'relative' : 'absolute',
              left: `${((i - 0.5) / last) * 100}%`,
              width: `${100 / last}%`,
              textAlign: 'center',
              fontSize: 12,
              color: i >= lo && i <= hi ? c.primaryText : c.textMuted,
              fontWeight: i === lo || i === hi ? '700' : '400',
            }}
          >
            {label || '\u00A0'}
          </Text>
        ))}
      </View>
      <Slider
        value={[lo, hi]}
        minimumValue={0}
        maximumValue={last}
        step={1}
        onValueChange={(vals) => {
          const [a, b] = vals as [number, number];
          onChange(TIME_STEPS[a], TIME_STEPS[b]);
        }}
        minimumTrackTintColor={c.primary}
        maximumTrackTintColor={c.surfaceAlt}
        thumbTintColor={c.primary}
        containerStyle={{ marginBottom: 8 }}
      />
    </View>
  );
}
