import type { StyleProp, ViewStyle } from 'react-native';
import Svg, { Ellipse, Path } from 'react-native-svg';

/** Outline paths and pips of the die, on a 512 x 512 grid. */
const OUTLINE = [
  'M448 341.37V170.61A32 32 0 00432.11 143l-152-88.46a47.94 47.94 0 00-48.24 0L79.89 143A32 32 0 0064 170.61v170.76A32 32 0 0079.89 369l152 88.46a48 48 0 0048.24 0l152-88.46A32 32 0 00448 341.37z',
  'M69 153.99l187 110 187-110M256 463.99v-200',
];
const PIPS = [
  { cx: 256, cy: 152, rx: 24, ry: 16 },
  { cx: 208, cy: 296, rx: 16, ry: 24 },
  { cx: 112, cy: 328, rx: 16, ry: 24 },
  { cx: 304, cy: 296, rx: 16, ry: 24 },
  { cx: 400, cy: 240, rx: 16, ry: 24 },
  { cx: 304, cy: 384, rx: 16, ry: 24 },
  { cx: 400, cy: 328, rx: 16, ry: 24 },
];
const FILLED =
  'M440.88 129.37L288.16 40.62a64.14 64.14 0 00-64.33 0L71.12 129.37a4 4 0 000 6.9L254 243.85a4 4 0 004.06 0L440.9 136.27a4 4 0 00-.02-6.9zM256 152c-13.25 0-24-7.16-24-16s10.75-16 24-16 24 7.16 24 16-10.75 16-24 16zM238 270.81L54 163.48a4 4 0 00-6 3.46v173.92a48 48 0 0023.84 41.39L234 479.48a4 4 0 006-3.46V274.27a4 4 0 00-2-3.46zM96 368c-8.84 0-16-10.75-16-24s7.16-24 16-24 16 10.75 16 24-7.16 24-16 24zm96-32c-8.84 0-16-10.75-16-24s7.16-24 16-24 16 10.75 16 24-7.16 24-16 24zM458 163.51L274 271.56a4 4 0 00-2 3.45V476a4 4 0 006 3.46l162.15-97.23A48 48 0 00464 340.86V167a4 4 0 00-6-3.49zM320 424c-8.84 0-16-10.75-16-24s7.16-24 16-24 16 10.75 16 24-7.16 24-16 24zm0-88c-8.84 0-16-10.75-16-24s7.16-24 16-24 16 10.75 16 24-7.16 24-16 24zm96 32c-8.84 0-16-10.75-16-24s7.16-24 16-24 16 10.75 16 24-7.16 24-16 24zm0-88c-8.84 0-16-10.75-16-24s7.16-24 16-24 16 10.75 16 24-7.16 24-16 24z';

/**
 * The app's die, drawn as a vector so it needs no emoji or icon font (some
 * iOS simulators show the die emoji as a "?" box). Same shape as Ionicons'
 * `dice` and `dice-outline` (MIT), to match the other tab icons. Decorative:
 * hidden from screen readers, so label whatever holds it.
 */
export function DiceIcon({
  size,
  color,
  outline = false,
  style,
}: {
  size: number;
  color: string;
  outline?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Svg
      testID="dice-icon"
      width={size}
      height={size}
      viewBox="0 0 512 512"
      style={style}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {outline ? (
        <>
          {OUTLINE.map((d) => (
            <Path key={d} d={d} fill="none" stroke={color} strokeWidth={32} strokeLinecap="round" strokeLinejoin="round" />
          ))}
          {PIPS.map((p) => (
            <Ellipse key={`${p.cx},${p.cy}`} {...p} fill={color} />
          ))}
        </>
      ) : (
        <Path d={FILLED} fill={color} />
      )}
    </Svg>
  );
}
