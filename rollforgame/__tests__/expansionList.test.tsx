import React from 'react';
import { ExpansionList, EXPANSION_PREVIEW, THUMB_LOOKUP_MAX } from '@/components/ExpansionList';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
const mockFetchThings = jest.fn(async (_ids: string[]) => [] as { id: string; thumbnail: string }[]);
jest.mock('@/services/bggApi', () => ({ fetchThingDetails: (ids: string[]) => mockFetchThings(ids) }));

type Node = { parent: Node | null; props: Record<string, any>; children: (Node | string)[] };
type Renderer = { root: { findAll(t: (n: Node) => boolean): Node[] }; toJSON(): unknown };
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => Renderer;
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function textOf(tree: Renderer): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (typeof n === 'string') out.push(n);
    else if (Array.isArray(n)) n.forEach(walk);
    else if (n && typeof n === 'object' && 'children' in n) ((n as { children: unknown[] | null }).children ?? []).forEach(walk);
  };
  walk(tree.toJSON());
  return out.join('').replace(/\s+/g, ' ');
}

const exp = (id: string, title: string, over = {}) => game(id, { title, isExpansion: true, parentGameId: '13', ...over });
const isButton = (n: Node) => typeof n.props.onPress === 'function' && n.props.accessibilityRole === 'button';
// findAll also matches the wrapper around each host node; keep the outermost.
const buttons = (t: Renderer) => t.root.findAll((n) => isButton(n) && !(n.parent && isButton(n.parent)));

async function render(props: Partial<React.ComponentProps<typeof ExpansionList>> = {}) {
  let tree!: Renderer;
  await act(async () => {
    tree = create(
      <ExpansionList
        baseId="13"
        baseName="Catan"
        isExpansion={false}
        ownGames={[exp('3', 'Catan: Seafarers', { yearPublished: 1997 })]}
        friendGames={[]}
        links={[{ id: '5', name: 'Catan: Barbarians' }]}
        {...props}
      />
    );
  });
  return tree;
}

beforeEach(async () => {
  mockPush.mockClear();
  mockFetchThings.mockReset().mockResolvedValue([]);
  await AsyncStorage.clear();
});
const AsyncStorage = require('@react-native-async-storage/async-storage') as { clear(): Promise<void> };
const thumbSrc = (t: Renderer) =>
  t.root.findAll((n) => n.props.testID === 'expansion-thumb' && typeof n.props.source === 'object').map((n) => n.props.source.uri);
const emptyThumbs = (t: Renderer) => t.root.findAll((n) => n.props.testID === 'expansion-thumb-empty' && !!n.props.style);

describe('ExpansionList', () => {
  it('is collapsed by default and expands on tap', async () => {
    const tree = await render();
    expect(textOf(tree)).toContain('Expansions (2)');
    expect(textOf(tree)).not.toContain('Seafarers');
    const header = buttons(tree)[0];
    expect(header.props.accessibilityState).toEqual({ expanded: false });
    await act(async () => header.props.onPress());
    expect(buttons(tree)[0].props.accessibilityState).toEqual({ expanded: true });
    const t = textOf(tree);
    expect(t).toContain('Seafarers');
    expect(t).toContain('1997');
    expect(t).toContain('Owned ✓');
    expect(t).toContain('Barbarians');
    expect(t.indexOf('Seafarers')).toBeLessThan(t.indexOf('Barbarians'));
  });

  it('opens the expansion page', async () => {
    const tree = await render();
    await act(async () => buttons(tree)[0].props.onPress());
    await act(async () => buttons(tree)[2].props.onPress());
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/game/[id]', params: { id: '5', name: 'Barbarians' } });
  });

  it('renders nothing with no expansions, or for an expansion itself', async () => {
    expect(textOf(await render({ ownGames: [], links: undefined }))).toBe('');
    expect(textOf(await render({ isExpansion: true }))).toBe('');
  });

  it('shows the first 15 and then all', async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ id: String(100 + i), name: `Add-on ${String(i).padStart(2, '0')}` }));
    const tree = await render({ ownGames: [], links: many });
    await act(async () => buttons(tree)[0].props.onPress());
    expect(buttons(tree)).toHaveLength(1 + EXPANSION_PREVIEW + 1);
    expect(textOf(tree)).toContain('Show all 20');
    await act(async () => buttons(tree)[buttons(tree).length - 1].props.onPress());
    expect(buttons(tree)).toHaveLength(21);
    expect(textOf(tree)).not.toContain('Show all');
  });

  describe('thumbnails', () => {
    it('uses the collection picture and fetches the rest only once opened', async () => {
      mockFetchThings.mockResolvedValue([{ id: '5', thumbnail: '//cf.example/5.jpg' }]);
      const tree = await render({ ownGames: [exp('3', 'Catan: Seafarers', { thumbnail: '//thumb/3' })] });
      expect(mockFetchThings).not.toHaveBeenCalled();
      await act(async () => buttons(tree)[0].props.onPress());
      expect(mockFetchThings).toHaveBeenCalledTimes(1);
      expect(mockFetchThings).toHaveBeenCalledWith(['3', '5']); // 3 for its popularity; its picture is the collection's
      expect(new Set(thumbSrc(tree))).toEqual(new Set(['https://thumb/3', 'https://cf.example/5.jpg']));
    });

    it('shows a plain tile when BGG has no picture, and remembers that', async () => {
      mockFetchThings.mockResolvedValue([{ id: '5', thumbnail: '' }]);
      const tree = await render({ ownGames: [] });
      await act(async () => buttons(tree)[0].props.onPress());
      expect(thumbSrc(tree)).toEqual([]);
      expect(emptyThumbs(tree).length).toBeGreaterThan(0);
      const again = await render({ ownGames: [] });
      await act(async () => buttons(again)[0].props.onPress());
      expect(mockFetchThings).toHaveBeenCalledTimes(1); // answered from the device cache
    });

    it('keeps a plain tile when the lookup fails, and asks again next time', async () => {
      mockFetchThings.mockResolvedValue([]);
      const tree = await render({ ownGames: [] });
      await act(async () => buttons(tree)[0].props.onPress());
      expect(emptyThumbs(tree).length).toBeGreaterThan(0);
      const again = await render({ ownGames: [] });
      await act(async () => buttons(again)[0].props.onPress());
      expect(mockFetchThings).toHaveBeenCalledTimes(2);
    });

    it('a failed BGG batch is not remembered as "no picture"; the batch that answered is', async () => {
      const many = Array.from({ length: 25 }, (_, i) => ({ id: String(200 + i), name: `Add-on ${String(i).padStart(2, '0')}` }));
      // Opening asks for all 25 (to rank them): the first batch of 20 answers, with no pictures; the other 5 fail.
      mockFetchThings.mockImplementation(async (ids: string[]) => (ids.includes('200') ? ids.map((id) => ({ id, thumbnail: '' })) : []));
      const tree = await render({ ownGames: [], links: many });
      await act(async () => buttons(tree)[0].props.onPress());
      await act(async () => buttons(tree)[buttons(tree).length - 1].props.onPress()); // Show all
      mockFetchThings.mockClear();
      mockFetchThings.mockResolvedValue([]);
      const again = await render({ ownGames: [], links: many });
      await act(async () => buttons(again)[0].props.onPress());
      await act(async () => buttons(again)[buttons(again).length - 1].props.onPress());
      // Only the 5 from the failed batch are asked again.
      expect(mockFetchThings.mock.calls.flatMap((c) => c[0]).sort()).toEqual(Array.from({ length: 5 }, (_, i) => String(220 + i)));
    });

    it('one lookup of more than 20: a failed batch is left out, the answered batch is kept', async () => {
      const { getExpansionInfo } = require('@/services/expansionThumbs') as typeof import('@/services/expansionThumbs');
      const ids = Array.from({ length: 30 }, (_, i) => String(400 + i));
      mockFetchThings.mockImplementation(async (batch: string[]) => (batch.includes('400') ? batch.map((id) => ({ id, thumbnail: '' })) : []));
      const got = await getExpansionInfo(ids);
      expect(mockFetchThings.mock.calls.map((c) => c[0].length)).toEqual([20, 10]);
      expect(Object.keys(got).sort()).toEqual(ids.slice(0, 20));
      mockFetchThings.mockClear();
      await getExpansionInfo(ids);
      expect(mockFetchThings.mock.calls.flatMap((c) => c[0])).toEqual(ids.slice(20)); // only the failed batch again
    });

    it('does not ask again for rows already being looked up when "Show all" is tapped', async () => {
      const many = Array.from({ length: 20 }, (_, i) => ({ id: String(300 + i), name: `Add-on ${String(i).padStart(2, '0')}` }));
      let release!: () => void;
      mockFetchThings.mockImplementationOnce(() => new Promise((r) => (release = () => r([]))));
      const tree = await render({ ownGames: [], links: many });
      await act(async () => buttons(tree)[0].props.onPress());
      await act(async () => buttons(tree)[buttons(tree).length - 1].props.onPress());
      await act(async () => release());
      const asked = mockFetchThings.mock.calls.flatMap((c) => c[0]);
      expect(asked).toHaveLength(20);
      expect(new Set(asked).size).toBe(20);
    });

    it('opening looks up the rows on screen and the real expansions, at most THUMB_LOOKUP_MAX', async () => {
      const many = Array.from({ length: 60 }, (_, i) => ({ id: String(100 + i), name: `Add-on ${String(i).padStart(2, '0')}` }));
      const tree = await render({ ownGames: [], links: many });
      await act(async () => buttons(tree)[0].props.onPress());
      const asked = mockFetchThings.mock.calls.flatMap((c) => c[0]);
      expect(asked).toHaveLength(THUMB_LOOKUP_MAX);
    });

    it('promos and other small add-ons go last and are not looked up until shown', async () => {
      const real = Array.from({ length: 16 }, (_, i) => ({ id: String(600 + i), name: `Catan: Big Box ${String(i).padStart(2, '0')}` }));
      const promos = [{ id: '700', name: 'Catan: Promo Card' }, { id: '701', name: 'Catan: German Language Pack' }];
      const tree = await render({ ownGames: [], links: [...promos, ...real] });
      await act(async () => buttons(tree)[0].props.onPress());
      expect(mockFetchThings.mock.calls.flatMap((c) => c[0])).not.toEqual(expect.arrayContaining(['700']));
      await act(async () => buttons(tree)[buttons(tree).length - 1].props.onPress()); // Show all
      expect(textOf(tree).indexOf('Promo Card')).toBeGreaterThan(textOf(tree).indexOf('Big Box 15'));
      expect(textOf(tree)).toContain('Promo or small add-on');
    });

    it('puts the most rated expansions first once known', async () => {
      mockFetchThings.mockImplementation(async (ids: string[]) =>
        ids.map((id) => ({ id, thumbnail: '', usersrated: id === '5' ? '900' : '10', yearpublished: '2020' }))
      );
      const tree = await render({ ownGames: [], links: [{ id: '4', name: 'Catan: Aaa' }, { id: '5', name: 'Catan: Zzz' }] });
      await act(async () => buttons(tree)[0].props.onPress());
      expect(textOf(tree).indexOf('Zzz')).toBeLessThan(textOf(tree).indexOf('Aaa'));
    });
  });
});
