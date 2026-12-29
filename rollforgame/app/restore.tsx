import { useEffect, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Heading, cardShape, controlShape, primaryButtonShape, readableColumn } from '@/components/Themed';
import { BackupError, copyDateText, countBackup } from '@/services/backup';
import { normalizeUsername } from '@/services/cache';
import { restoreCopy, useBackupStore } from '@/stores/backup';
import { useSettingsStore } from '@/stores/settingsStore';
import { useAppTheme } from '@/theme/useAppTheme';

/** Asks before restoring the copy just picked (hooks/usePickCopy.ts), showing what is in it. */
export default function RestoreScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  // Kept for as long as the screen is open.
  const [copy] = useState(() => useBackupStore.getState().picked);
  const [phoneUser] = useState(() => useSettingsStore.getState().bggUsername);
  const [step, setStep] = useState<'ask' | 'restoring' | 'done'>('ask');
  const [problem, setProblem] = useState<string | null>(null);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  useEffect(() => () => useBackupStore.setState({ picked: null }), []);

  const restore = async () => {
    if (!copy || step !== 'ask') return;
    setStep('restoring');
    setProblem(null);
    try {
      await restoreCopy(copy);
      setStep('done');
    } catch (err) {
      if (!(err instanceof BackupError)) console.warn('[backup] restoring failed:', err);
      setProblem(err instanceof BackupError ? err.message : 'Something went wrong. Nothing you had was deleted. Try again.');
      setStep('ask');
    }
  };

  const username = typeof copy?.data.settings.bggUsername === 'string' ? copy.data.settings.bggUsername : '';
  const newUser = username && phoneUser && normalizeUsername(username) !== normalizeUsername(phoneUser);
  const counts = copy ? countBackup(copy.data) : null;
  const rows: [string, string][] = counts
    ? [
        ['Plays', counts.plays.toLocaleString()],
        ['Your prices', counts.ownPrices.toLocaleString()],
        ['Game preferences', counts.gamePrefs.toLocaleString()],
        ['Games you added', counts.added.toLocaleString()],
        ['Hidden games', counts.hidden.toLocaleString()],
        ['Friends', counts.friends.toLocaleString()],
        ['Settings and theme', counts.settings ? 'Yes' : 'No'],
      ]
    : [];

  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView contentContainerStyle={{ paddingBottom: 40, ...readableColumn }}>
        <View className="px-4 pt-6">
          {!copy ? (
            // Opened by a link, with no file picked.
            <Message title="No copy to restore" text="Pick one with Restore from a copy in Settings." />
          ) : step === 'done' ? (
            <Message
              title="Copy restored"
              text={username || copy.data.friends.length ? 'Collections from BGG are loading by themselves.' : 'Everything in the copy is on this phone.'}
            />
          ) : (
            <>
              <Heading className="text-textPrimary text-2xl mb-1" accessibilityRole="header">
                Restore this copy?
              </Heading>
              <Text className="text-textSecondary text-sm mb-5">
                Saved {copyDateText(copy.savedAt)}
                {copy.device ? ` from an ${copy.device}` : ''}
              </Text>
              <View className="bg-surface px-4 border-border mb-4" style={cardShape(theme)}>
                {rows.map(([label, value], i) => (
                  <View
                    key={label}
                    className={`flex-row items-center justify-between py-3 ${i ? 'border-t border-border' : ''}`}
                    accessible
                    accessibilityLabel={`${label}: ${value}`}
                  >
                    <Text className="text-textPrimary">{label}</Text>
                    <Text className="text-textPrimary font-semibold">{value}</Text>
                  </View>
                ))}
              </View>
              <Text className="text-textSecondary text-sm mb-5">
                This adds to what is on this phone and deletes nothing. Where they disagree, the copy wins.
                {newUser ? ` Your BGG username changes from ${phoneUser} to ${username}.` : ''}
                {username ? ' Your BGG collection loads again by itself.' : ''}
              </Text>
            </>
          )}
          {problem ? (
            <Text className="text-danger text-sm mb-4" accessibilityLiveRegion="polite">
              {problem}
            </Text>
          ) : null}
          {copy && step !== 'done' ? (
            <TouchableOpacity
              className="bg-primary px-4 py-3 items-center mb-3"
              style={[primaryButtonShape(theme), { minHeight: 48, justifyContent: 'center' }]}
              onPress={restore}
              disabled={step === 'restoring'}
              accessibilityRole="button"
              accessibilityState={{ disabled: step === 'restoring', busy: step === 'restoring' }}
            >
              <Text className="text-onPrimary font-semibold text-base">{step === 'restoring' ? 'Restoring…' : 'Restore'}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            className="bg-surface border-border px-4 py-3 items-center"
            style={[controlShape(theme), { minHeight: 48, justifyContent: 'center', opacity: step === 'restoring' ? 0.5 : 1 }]}
            onPress={close}
            disabled={step === 'restoring'}
            accessibilityRole="button"
            accessibilityState={{ disabled: step === 'restoring' }}
          >
            <Text className="text-textPrimary font-semibold text-base">{copy && step !== 'done' ? 'Cancel' : 'Done'}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <View accessibilityLiveRegion="polite">
      <Heading className="text-textPrimary text-2xl mb-1" accessibilityRole="header">
        {title}
      </Heading>
      <Text className="text-textSecondary text-sm mb-5">{text}</Text>
    </View>
  );
}
