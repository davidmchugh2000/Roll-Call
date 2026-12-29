import { View, type AccessibilityActionEvent } from 'react-native';
import { Slider } from '@miblanchard/react-native-slider';
import { useAppTheme } from '@/theme/useAppTheme';

/** The value after a screen-reader swipe up (increment) or down (decrement), kept in range. */
export function stepSliderValue(value: number, action: string, min: number, max: number, step: number): number {
  if (action === 'increment') return Math.min(max, value + step);
  if (action === 'decrement') return Math.max(min, value - step);
  return value;
}

/**
 * One-thumb slider that snaps to steps. Like TimeRangeSlider, the drawn
 * slider is hidden from screen readers and the block is one adjustable
 * element (swipe up or down to change it).
 */
export function StepSlider({
  value,
  min,
  max,
  step,
  onChange,
  label,
  valueText,
  testID,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  /** What a screen reader calls it. */
  label: string;
  /** What a screen reader says for the value, e.g. "40%". */
  valueText: string;
  testID?: string;
}) {
  const c = useAppTheme().colors;
  const onAction = (e: AccessibilityActionEvent) => {
    const next = stepSliderValue(value, e.nativeEvent.actionName, min, max, step);
    if (next !== value) onChange(next);
  };

  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min, max, now: value, text: valueText }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={onAction}
      testID={testID}
    >
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Slider
          value={value}
          minimumValue={min}
          maximumValue={max}
          step={step}
          onValueChange={(vals) => {
            const v = Array.isArray(vals) ? vals[0] : vals;
            if (v !== value) onChange(v);
          }}
          minimumTrackTintColor={c.primary}
          maximumTrackTintColor={c.surfaceAlt}
          thumbTintColor={c.primary}
        />
      </View>
    </View>
  );
}
