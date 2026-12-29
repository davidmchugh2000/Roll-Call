import { Share } from 'react-native';

/** The app's URL scheme; must match "scheme" in app.json (a test checks). */
export const APP_SCHEME = 'rollforgame';

const isBggId = (id: string) => /^\d{1,9}$/.test(id);

export const bggGameUrl = (id: string) => `https://boardgamegeek.com/boardgame/${id}`;

/** Opens app/game/[id].tsx through Expo Router. */
export const gameDeepLink = (id: string) => `${APP_SCHEME}://game/${encodeURIComponent(id)}`;

/**
 * "Tonight: Cascadia", then the BGG page and the in-app link. A custom game
 * (no BGG id) has neither link: the other phone would not know it.
 */
export function gameShareMessage(name: string, id: string): string {
  const title = `Tonight: ${name.trim() || 'a board game'}`;
  if (!isBggId(id)) return title;
  return `${title}\n${bggGameUrl(id)}\nOpen in Roll For Game: ${gameDeepLink(id)}`;
}

/** The native share sheet; a cancelled or failed share is ignored. */
export async function shareText(message: string): Promise<void> {
  try {
    await Share.share({ message });
  } catch {
    // Nothing to tell the user: the sheet closed or could not open.
  }
}

export const shareGame = (name: string, id: string) => shareText(gameShareMessage(name, id));
