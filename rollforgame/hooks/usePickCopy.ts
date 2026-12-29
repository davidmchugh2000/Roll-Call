import { useCallback, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { BackupError } from '@/services/backup';
import { pickCopy } from '@/services/backupFile';
import { readCopy, useBackupStore } from '@/stores/backup';

/** "Restore from a copy": picks a file, checks it, and opens app/restore.tsx to ask. `problem` says why a file was refused. */
export function usePickCopy(): { pick: () => Promise<void>; problem: string | null } {
  const router = useRouter();
  const [problem, setProblem] = useState<string | null>(null);
  const picking = useRef(false);
  const pick = useCallback(async () => {
    if (picking.current) return;
    picking.current = true;
    setProblem(null);
    try {
      const text = await pickCopy();
      if (text === null) return;
      useBackupStore.setState({ picked: readCopy(text) });
      router.push('/restore');
    } catch (err) {
      if (!(err instanceof BackupError)) console.warn('[backup] could not open a copy:', err);
      setProblem(err instanceof BackupError ? err.message : "The file couldn't be opened. Nothing was changed.");
    } finally {
      picking.current = false;
    }
  }, [router]);
  return { pick, problem };
}
