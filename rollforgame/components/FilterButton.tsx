import { Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { IconButton } from '@/components/IconButton';
import { useAppTheme } from '@/theme/useAppTheme';

/** The "Sort and filter" button beside a search box, with the number of filters on. */
export function FilterButton({ count, onPress }: { count: number; onPress: () => void }) {
  const theme = useAppTheme();
  return (
    <IconButton
      accessibilityLabel={`Sort and filter${count > 0 ? `, ${count} ${count === 1 ? 'filter' : 'filters'} on` : ''}`}
      onPress={onPress}
      size={36}
    >
      <Ionicons name="options-outline" size={24} color={theme.colors.primary} />
      {count > 0 && (
        <View
          style={{
            position: 'absolute', top: 0, right: 0, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4,
            backgroundColor: theme.colors.primary, alignItems: 'center', justifyContent: 'center',
          }}
        >
          <Text style={{ color: theme.colors.onPrimary, fontSize: 11, fontWeight: '700' }}>{count}</Text>
        </View>
      )}
    </IconButton>
  );
}
