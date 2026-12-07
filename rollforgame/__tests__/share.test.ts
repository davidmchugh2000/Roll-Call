import { Share } from 'react-native';
import { APP_SCHEME, bggGameUrl, gameDeepLink, gameShareMessage, shareGame } from '@/services/share';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { extractExpoPathFromURL } = require('expo-router/build/fork/extractPathFromURL') as {
  extractExpoPathFromURL: (prefixes: string[], url: string) => string;
};
// eslint-disable-next-line @typescript-eslint/no-var-requires
const appJson = require('../app.json');

describe('sharing a game', () => {
  it('uses the scheme from app.json', () => {
    expect(appJson.expo.scheme).toBe(APP_SCHEME);
  });

  it('builds "Tonight:" with the BGG and in-app links', () => {
    expect(gameShareMessage('Cascadia', '295947')).toBe(
      'Tonight: Cascadia\nhttps://boardgamegeek.com/boardgame/295947\nOpen in Roll For Game: rollforgame://game/295947'
    );
    expect(bggGameUrl('13')).toBe('https://boardgamegeek.com/boardgame/13');
  });

  it('leaves the links out for a custom game', () => {
    expect(gameShareMessage('Our house rules', 'custom-1700000000')).toBe('Tonight: Our house rules');
    expect(gameShareMessage('  ', 'custom-1')).toBe('Tonight: a board game');
  });

  it('the deep link resolves to the game page route', () => {
    expect(extractExpoPathFromURL([], gameDeepLink('13'))).toBe('game/13');
  });

  it('opens the share sheet and ignores a failure', async () => {
    const spy = jest.spyOn(Share, 'share').mockRejectedValueOnce(new Error('dismissed'));
    await expect(shareGame('Catan', '13')).resolves.toBeUndefined();
    expect(spy).toHaveBeenCalledWith({ message: expect.stringContaining('Tonight: Catan') });
  });
});
