import { Image, Linking, TouchableOpacity, View } from 'react-native';
import { useAppTheme } from '@/theme/useAppTheme';

/** BGG's required attribution, linking to boardgamegeek.com. */
export function PoweredByBgg({ width = 140 }: { width?: number }) {
  const theme = useAppTheme();
  return (
    <TouchableOpacity
      onPress={() => Linking.openURL('https://boardgamegeek.com')}
      accessibilityRole="link"
      accessibilityLabel="Powered by BoardGameGeek"
      className="items-center py-3"
    >
      {/* The logo's dark lettering needs a light backdrop on the dark theme. */}
      <View className="rounded-lg px-3 py-1.5" style={{ backgroundColor: theme.colors.knob }}>
        <Image
          source={require('@/assets/powered-by-bgg.png')}
          // The asset is 900 x 264.
          style={{ width, height: (width * 264) / 900 }}
          resizeMode="contain"
        />
      </View>
    </TouchableOpacity>
  );
}
