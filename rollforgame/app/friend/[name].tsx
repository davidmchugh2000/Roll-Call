import { useMemo, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFriendsStore } from '@/stores/friendsStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { friendLinkStatus } from '@/services/friendLink';
import { useAppTheme } from '@/theme/useAppTheme';
import { Heading, cardShape, controlShape, primaryButtonShape } from '@/components/Themed';

/**
 * Opened by a rollforgame://friend/<username> link ("Share my username" on
 * Friends). Asks before adding, then uses the Friends tab's add flow.
 */
export default function FriendLinkScreen() {
  const theme = useAppTheme();
  const c = theme.colors;
  const router = useRouter();
  const { name: raw } = useLocalSearchParams<{ name: string }>();
  const friends = useFriendsStore((s) => s.friends);
  const addFriend = useFriendsStore((s) => s.addFriend);
  const myUsername = useSettingsStore((s) => s.bggUsername);
  // Decided once on opening: adding the friend must not flip it to "already".
  const [status] = useState(() => friendLinkStatus(raw, { friends, myUsername }));
  const [state, setState] = useState<'ask' | 'adding' | 'error'>('ask');

  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
  const toFriends = () => router.replace('/friends');

  const add = async () => {
    if (status.kind !== 'ask') return;
    setState('adding');
    try {
      await addFriend(status.name);
      toFriends();
    } catch {
      setState('error');
    }
  };

  const body = useMemo(() => {
    switch (status.kind) {
      case 'invalid':
        return { title: "That friend link doesn't work", text: 'It has no BGG username in it. Ask for the link again, or add the username on the Friends tab.' };
      case 'self':
        return { title: "That's you", text: `${status.name} is your own BGG username. Send the link to a friend instead.` };
      case 'already':
        return { title: `${status.name} is already a friend`, text: 'Their games are already in your rolls.' };
      case 'ask':
        return state === 'error'
          ? { title: `Couldn't add ${status.name}`, text: 'Check your connection and try again. BGG may also not know this username.' }
          : { title: `Add ${status.name} as a friend?`, text: 'Their BGG collection joins your rolls when they play.' };
    }
  }, [status, state]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.background, justifyContent: 'center', padding: 24 }}>
      <View style={{ backgroundColor: c.surface, ...cardShape(theme), borderColor: c.border, padding: 20, gap: 8 }}>
        <Heading style={{ color: c.textPrimary, fontSize: 20 }} accessibilityRole="header">
          {body.title}
        </Heading>
        <Text style={{ color: c.textSecondary, fontSize: 14 }}>{body.text}</Text>

        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 12, marginTop: 12 }}>
          {status.kind === 'ask' ? (
            <>
              <TouchableOpacity
                onPress={leave}
                disabled={state === 'adding'}
                accessibilityRole="button"
                style={{ paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' }}
              >
                <Text style={{ color: c.link, fontSize: 15, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={add}
                disabled={state === 'adding'}
                accessibilityRole="button"
                accessibilityLabel={state === 'adding' ? `Adding ${status.name}` : state === 'error' ? 'Try again' : `Add ${status.name}`}
                accessibilityState={{ disabled: state === 'adding', busy: state === 'adding' }}
                style={[primaryButtonShape(theme), { backgroundColor: c.primary, paddingHorizontal: 20, minHeight: 44, minWidth: 88, alignItems: 'center', justifyContent: 'center' }]}
              >
                {state === 'adding' ? (
                  <ActivityIndicator color={c.onPrimary} size="small" />
                ) : (
                  <Text style={{ color: c.onPrimary, fontSize: 15, fontWeight: '700' }}>{state === 'error' ? 'Try again' : 'Add'}</Text>
                )}
              </TouchableOpacity>
            </>
          ) : (
            <TouchableOpacity
              onPress={status.kind === 'already' ? toFriends : leave}
              accessibilityRole="button"
              style={[controlShape(theme), { borderColor: c.border, paddingHorizontal: 20, minHeight: 44, justifyContent: 'center' }]}
            >
              <Text style={{ color: c.link, fontSize: 15, fontWeight: '600' }}>
                {status.kind === 'already' ? 'Go to Friends' : 'OK'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}
