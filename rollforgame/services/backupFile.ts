import { Platform, Share } from 'react-native';
import { BackupError, MAX_BACKUP_BYTES, NOT_READABLE, TOO_BIG } from './backup';

/**
 * Hands a copy to the phone's share sheet and opens one with the phone's file
 * picker (backupFile.web.ts is the browser's version). The native modules load
 * when they are used: a build made before they were added then fails here with
 * a message instead of at launch.
 */

const copiesFolder = () => {
  const { Directory, Paths } = require('expo-file-system') as typeof import('expo-file-system');
  return new Directory(Paths.cache, 'copies');
};

/** Removes the copies made for sharing from the app's own cache. Never throws. */
export function clearSharedCopies(): void {
  try {
    const folder = copiesFolder();
    if (folder.exists) folder.delete();
  } catch (err) {
    console.warn('[backup] could not remove old copies:', err);
  }
}

/**
 * Opens the share sheet with the copy as a file. True only when the copy is
 * known to have gone somewhere: false when the sheet was closed, and always on
 * Android, which doesn't say.
 */
export async function shareCopy(name: string, text: string): Promise<boolean> {
  const { File } = require('expo-file-system') as typeof import('expo-file-system');
  clearSharedCopies();
  const folder = copiesFolder();
  folder.create({ intermediates: true, idempotent: true });
  const file = new File(folder, name);
  file.create({ overwrite: true });
  file.write(text);
  if (Platform.OS === 'ios') {
    // React Native's own sheet says whether the copy went anywhere; expo-sharing's doesn't.
    return (await Share.share({ url: file.uri })).action === Share.sharedAction;
  }
  const Sharing = require('expo-sharing') as typeof import('expo-sharing');
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Save a copy' });
  return false;
}

/** The text of the file picked, or null when the picker was closed. Throws a BackupError for a file that can't be one of ours. */
export async function pickCopy(): Promise<string | null> {
  const { File } = require('expo-file-system') as typeof import('expo-file-system');
  const DocumentPicker = require('expo-document-picker') as typeof import('expo-document-picker');
  // Any type: some apps hand a .json file over as plain data, and the picker would grey it out.
  const picked = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  if (picked.canceled) return null;
  const file = new File(picked.assets[0].uri);
  try {
    if (file.size > MAX_BACKUP_BYTES) throw new BackupError(TOO_BIG);
    return await file.text();
  } catch (err) {
    if (err instanceof BackupError) throw err;
    // Not text, most likely.
    console.warn('[backup] could not read the picked file:', err);
    throw new BackupError(NOT_READABLE);
  } finally {
    // The picker's own copy, in the app's cache.
    try {
      file.delete();
    } catch {
      // The phone clears the cache by itself.
    }
  }
}
