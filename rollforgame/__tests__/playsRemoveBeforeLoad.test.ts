/** A play removed before the saved log is read stays removed once it is. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { usePlaysStore } from '@/stores/playsStore';
import { PLAYS_KEY, type PlayLog } from '@/services/plays';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
const initial = usePlaysStore.getState();
const DAY = 86400000;
const saved = async () => JSON.parse((await AsyncStorage.getItem(PLAYS_KEY)) ?? '{"games":{}}').games as PlayLog;
const flush = () => new Promise((r) => setTimeout(r, 20));

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.restoreAllMocks();
  usePlaysStore.setState(initial, true);
});

describe('removing a play before the log is read', () => {
  it('a saved play removed before the read does not come back with it', async () => {
    const t0 = Date.now() - 3 * DAY;
    const t1 = Date.now() - DAY;
    await AsyncStorage.setItem(PLAYS_KEY, JSON.stringify({ v: 1, games: { '13': { count: 2, last: t1, recent: [t1, t0] } } }));
    usePlaysStore.setState({ plays: { '13': { count: 2, last: t1, recent: [t1, t0] } }, loaded: false });
    usePlaysStore.getState().removePlayAt('13', t1);
    await usePlaysStore.getState().loadPlays();
    await flush();
    expect(usePlaysStore.getState().plays['13'].recent).toEqual([t0]);
    expect((await saved())['13'].recent).toEqual([t0]);
  });

  it('after a failed read, the removal is still applied when the read works', async () => {
    const t0 = Date.now() - 2 * DAY;
    await AsyncStorage.setItem(PLAYS_KEY, JSON.stringify({ v: 1, games: { '7': { count: 1, last: t0, recent: [t0] } } }));
    const getItem = jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk'));
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    usePlaysStore.setState({ plays: { '7': { count: 1, last: t0, recent: [t0] } }, loaded: false });
    usePlaysStore.getState().removePlayAt('7', t0);
    await flush();
    expect(usePlaysStore.getState().loadFailed).toBe(true);
    getItem.mockRestore();
    await usePlaysStore.getState().loadPlays();
    await flush();
    expect(usePlaysStore.getState().plays['7']).toBeUndefined();
    expect((await saved())['7']).toBeUndefined();
  });

  it('Undo before the read takes the play out of the saved log too', async () => {
    usePlaysStore.getState().logPlay('5', 'Azul');
    usePlaysStore.getState().undoLastPlay();
    await usePlaysStore.getState().loadPlays();
    await flush();
    expect(usePlaysStore.getState().plays['5']).toBeUndefined();
  });
});
