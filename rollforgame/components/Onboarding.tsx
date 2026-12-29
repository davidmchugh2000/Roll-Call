import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useCollectionStore } from '@/stores/collectionStore';
import { usePickCopy } from '@/hooks/usePickCopy';
import { useAppTheme } from '@/theme/useAppTheme';
import { Heading, controlShape, primaryButtonShape } from '@/components/Themed';
import type { SyncProgress } from '@/stores/collectionStore';
import { HexLogo } from '@/components/StartupView';

/**
 * First run on Roll: a BGG username field and Go, right here instead of a
 * trip to Settings, a way to start without a BGG account, and "Restore from a
 * copy" for a new phone.
 */
export function InlineSetup({ onSubmit, onAddYourself }: { onSubmit: (username: string) => void; onAddYourself: () => void }) {
  const theme = useAppTheme();
  // After "Change username": the old one, to correct rather than retype.
  const [name, setName] = useState(() => useCollectionStore.getState().leftUsername);
  const { pick: pickCopy, problem: copyProblem } = usePickCopy();
  const trimmed = name.trim();
  const go = () => {
    if (trimmed) onSubmit(trimmed);
  };
  return (
    <View style={{ width: '100%', maxWidth: 420, alignItems: 'center' }}>
      <View style={{ marginBottom: 16 }}><HexLogo size={96} /></View>
      <Heading className="text-textPrimary text-2xl mb-2" accessibilityRole="header">
        Roll For Game
      </Heading>
      <Text className="text-textSecondary text-center mb-5">
        What's your BoardGameGeek username? We'll load the games you own. BoardGameGeek (BGG) is a free website where people
        list their board games.
      </Text>
      <View style={{ flexDirection: 'row', gap: 8, alignSelf: 'stretch' }}>
        <TextInput
          className="flex-1 bg-surface text-textPrimary px-4 py-3 border-border"
          style={[controlShape(theme), { minHeight: 44 }]}
          placeholder="BGG username"
          placeholderTextColor={theme.colors.textMuted}
          accessibilityLabel="BoardGameGeek username"
          value={name}
          onChangeText={setName}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          onSubmitEditing={go}
        />
        <TouchableOpacity
          className="bg-primary px-5 items-center justify-center"
          style={[primaryButtonShape(theme), { minHeight: 44, opacity: trimmed ? 1 : 0.5 }]}
          onPress={go}
          disabled={!trimmed}
          accessibilityRole="button"
          accessibilityLabel="Go"
          accessibilityHint="Loads your BoardGameGeek collection"
          accessibilityState={{ disabled: !trimmed }}
        >
          <Text className="text-onPrimary font-semibold text-base">Go</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity
        onPress={onAddYourself}
        accessibilityRole="button"
        accessibilityHint="Opens Search"
        style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, marginTop: 12 }}
      >
        <Text className="text-link text-sm font-semibold text-center">No BGG account? Add games yourself</Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={pickCopy}
        accessibilityRole="button"
        accessibilityHint="Opens a file you saved from Settings on this or another phone"
        style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 12 }}
      >
        <Text className="text-link text-sm font-semibold text-center">Restore from a copy</Text>
      </TouchableOpacity>
      {copyProblem ? (
        <Text className="text-danger text-xs text-center" accessibilityLiveRegion="polite">
          {copyProblem}
        </Text>
      ) : null}
    </View>
  );
}

/** The words for where the first sync is. Exported for tests. */
export function syncProgressText(progress: SyncProgress | null, username: string): { title: string; detail: string | null } {
  switch (progress?.step) {
    case 'queued':
      return {
        title: 'BGG is preparing your collection…',
        detail: 'This can take a minute the first time. We’ll keep checking.',
      };
    case 'details':
      return {
        title: 'Getting game details…',
        detail: progress.total > 0 ? `${progress.done} of ${progress.total} games` : null,
      };
    default:
      return { title: `Loading ${username}’s collection…`, detail: null };
  }
}

/** BGG usually answers sooner; past this, say that we're still waiting. */
const SLOW_ANSWER_MS = 10000;

/** Shown while the first sync runs and nothing is saved yet. */
export function FirstSyncProgress({ progress, username }: { progress: SyncProgress | null; username: string }) {
  const theme = useAppTheme();
  const { title, detail: known } = syncProgressText(progress, username);
  const waiting = !progress || progress.step === 'collection';
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), SLOW_ANSWER_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [waiting]);
  const detail = known ?? (slow && waiting ? 'Still waiting for BoardGameGeek to answer. Check your internet connection.' : null);
  return (
    <View style={{ alignItems: 'center' }} accessible accessibilityLiveRegion="polite" accessibilityLabel={detail ? `${title} ${detail}` : title}>
      <ActivityIndicator color={theme.colors.primary} size="large" />
      <Text className="text-textPrimary mt-4 text-base font-semibold text-center">{title}</Text>
      {detail ? <Text className="text-textSecondary mt-1 text-sm text-center">{detail}</Text> : null}
    </View>
  );
}
