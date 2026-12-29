import { useEffect, useState } from 'react';
import { Alert, Text, TouchableOpacity, View } from 'react-native';
import { usePickCopy } from '@/hooks/usePickCopy';
import { BackupError, copyDateText } from '@/services/backup';
import { shareCopy } from '@/services/backupFile';
import { makeCopy, useBackupStore } from '@/stores/backup';
import { cardShape } from '@/components/Themed';
import { useAppTheme } from '@/theme/useAppTheme';

/** "Leave this out and save the rest?", for parts whose saved data is damaged. */
const askToSaveRest = (damaged: string[]): Promise<boolean> =>
  new Promise((resolve) =>
    Alert.alert(
      'Some data is damaged',
      `This couldn't be read on this phone and won't be in the copy: ${damaged.join(', ')}. Save the rest?`,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Save the rest', onPress: () => resolve(true) },
      ],
      { cancelable: false }
    )
  );

/** Settings' Backup card: save a copy, restore from one, and when the last was saved (Android doesn't say). */
export function BackupSection() {
  const theme = useAppTheme();
  const lastSaved = useBackupStore((s) => s.lastSaved);
  const { pick, problem: pickProblem } = usePickCopy();
  const [saving, setSaving] = useState(false);
  const [saveProblem, setSaveProblem] = useState<string | null>(null);
  useEffect(() => {
    void useBackupStore.getState().loadLastSaved();
  }, []);

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setSaveProblem(null);
    try {
      const now = Date.now();
      const { name, text, damaged } = await makeCopy(now);
      if (damaged.length && !(await askToSaveRest(damaged))) return;
      if (await shareCopy(name, text)) await useBackupStore.getState().noteSaved(now);
    } catch (err) {
      if (!(err instanceof BackupError)) console.warn('[backup] could not save a copy:', err);
      setSaveProblem(err instanceof BackupError ? err.message : "The copy couldn't be saved. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View className="bg-surface p-4 border-border mb-6" style={cardShape(theme)}>
      <Row
        title="Save a copy"
        about="Saves your plays, prices, preferences, added and hidden games, settings, the BGG usernames used on this phone and your friends' usernames in one file. You choose where it goes. It is not encrypted: anyone who has it can read it."
        action="Save"
        onPress={save}
        problem={saveProblem}
      />
      <View className="mt-4 pt-4 border-t border-border">
        <Row
          title="Restore from a copy"
          about="Open a file you saved earlier, from iPhone or Android."
          action="Open"
          onPress={pick}
          problem={pickProblem}
        />
      </View>
      {lastSaved !== null && (
        <Text className="text-textMuted text-xs mt-4 pt-4 border-t border-border">Last copy saved {copyDateText(lastSaved)}</Text>
      )}
    </View>
  );
}

function Row({ title, about, action, onPress, problem }: { title: string; about: string; action: string; onPress: () => void; problem: string | null }) {
  return (
    <>
      <TouchableOpacity
        className="flex-row items-center justify-between"
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityHint={about}
      >
        <View className="flex-1 pr-3">
          <Text className="text-textPrimary font-semibold">{title}</Text>
          <Text className="text-textMuted text-xs mt-0.5">{about}</Text>
        </View>
        <Text className="text-link text-sm font-semibold">{action}</Text>
      </TouchableOpacity>
      {problem ? (
        <Text className="text-danger text-xs mt-1" accessibilityLiveRegion="polite">
          {problem}
        </Text>
      ) : null}
    </>
  );
}
