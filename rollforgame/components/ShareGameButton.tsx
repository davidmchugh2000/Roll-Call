import Ionicons from '@expo/vector-icons/Ionicons';
import { Platform, type StyleProp, type ViewStyle } from 'react-native';
import { IconButton } from '@/components/IconButton';
import { shareGame } from '@/services/share';
import { useAppTheme } from '@/theme/useAppTheme';

/** A small share icon: "Tonight: <game>" with the BGG and in-app links. */
export function ShareGameButton({
  name,
  id,
  size = 20,
  style,
}: {
  name: string;
  id: string;
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useAppTheme();
  return (
    <IconButton
      accessibilityLabel={`Share ${name}`}
      accessibilityHint="Opens the share sheet"
      onPress={() => shareGame(name, id)}
      size={size + 8}
      style={style}
    >
      <Ionicons name={SHARE_ICON} size={size} color={theme.colors.link} />
    </IconButton>
  );
}

/** Each platform's own share glyph. */
export const SHARE_ICON = Platform.OS === 'android' ? ('share-social-outline' as const) : ('share-outline' as const);
