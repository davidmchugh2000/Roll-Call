import { Text, type TextProps, type ViewStyle } from 'react-native';
import { useAppTheme } from '@/theme/useAppTheme';
import type { Theme } from '@/theme/themes';

/**
 * A title in the theme's heading font. Use for screen titles, game names and
 * other large headings; body text stays on the system font.
 */
export function Heading({ style, ...rest }: TextProps) {
  const theme = useAppTheme();
  // A custom font file already carries its weight; fontWeight on top of it can
  // make iOS/Android fall back to the system font, so reset it.
  const fontStyle = theme.headingFont ? { fontFamily: theme.headingFont, fontWeight: 'normal' as const } : null;
  return <Text {...rest} style={[fontStyle, style]} />;
}

/** The widest a screen's content gets, side padding included. */
export const COLUMN_WIDTH = 680;

/**
 * Centers a screen's content in a readable column on tablets. Changes nothing
 * on a phone, which is narrower than the column.
 */
export const readableColumn: ViewStyle = { width: '100%', maxWidth: COLUMN_WIDTH, alignSelf: 'center' };

/** Corner radius, border width and shadow for cards and list groups. */
export function cardShape(theme: Theme): ViewStyle {
  return {
    borderRadius: theme.shape.radius,
    borderWidth: theme.shape.borderWidth,
    ...(theme.shape.shadow ? { boxShadow: theme.shape.shadow } : null),
  };
}

/** Radius and border for buttons, inputs and thumbnails. */
export function controlShape(theme: Theme): ViewStyle {
  return { borderRadius: theme.shape.radiusSmall, borderWidth: theme.shape.borderWidth };
}

/** The primary call-to-action shape: control radius plus the theme's shadow. */
export function primaryButtonShape(theme: Theme): ViewStyle {
  return {
    ...controlShape(theme),
    borderColor: theme.colors.strong,
    ...(theme.shape.shadow ? { boxShadow: theme.shape.shadow } : null),
  };
}

/** Pills and filter chips. */
export function chipShape(theme: Theme): ViewStyle {
  return { borderRadius: theme.shape.chipRadius, borderWidth: theme.shape.borderWidth };
}
