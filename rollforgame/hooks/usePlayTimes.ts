import { combinePlays, dayOfTime, type BggPlayGames } from '@/services/bggPlays';
import { normalizeUsername } from '@/services/cache';
import type { PlayLog, PlayTimes } from '@/services/plays';
import { useBggPlaysStore } from '@/stores/bggPlaysStore';
import { usePlaysStore } from '@/stores/playsStore';
import { useSettingsStore } from '@/stores/settingsStore';

const NONE: BggPlayGames = {};

/** The current username's BGG plays by game, or none when the setting is off. */
export function useBggPlayGames(): BggPlayGames {
  const user = useSettingsStore((s) => (s.useBggPlays ? normalizeUsername(s.bggUsername) : ''));
  const saved = useBggPlaysStore((s) => s.saved);
  return user && saved?.user === user ? saved.games : NONE;
}

// The last answer, shared by the screens that are open at once.
let last: { phone: PlayLog; bgg: BggPlayGames; today: number; times: PlayTimes } | null = null;

/** Count and last date of every played game: the phone's log and BGG's plays together. */
export function usePlayTimes(): PlayTimes {
  const phone = usePlaysStore((s) => s.plays);
  const bgg = useBggPlayGames();
  if (bgg === NONE) return phone;
  const today = dayOfTime(Date.now());
  if (last?.phone !== phone || last.bgg !== bgg || last.today !== today) {
    last = { phone, bgg, today, times: combinePlays(phone, bgg, today) };
  }
  return last.times;
}
