import * as DocumentPicker from 'expo-document-picker';
import { BackupError, MAX_BACKUP_BYTES, TOO_BIG } from './backup';

/** The browser's version of backupFile.ts: a download and a file field. */

export function clearSharedCopies(): void {}

export async function shareCopy(name: string, text: string): Promise<boolean> {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

export async function pickCopy(): Promise<string | null> {
  const picked = await DocumentPicker.getDocumentAsync({ type: '*/*' });
  const file = picked.canceled ? undefined : picked.assets[0].file;
  if (!file) return null;
  if (file.size > MAX_BACKUP_BYTES) throw new BackupError(TOO_BIG);
  return file.text();
}
