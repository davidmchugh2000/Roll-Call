/** Expansion pictures: lookups are capped, and stop when the list goes away. */
import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ExpansionList, THUMB_LOOKUP_MAX } from '@/components/ExpansionList';
import { getExpansionThumbs } from '@/services/expansionThumbs';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
const mockFetchThings = jest.fn(async (_ids: string[]) => [] as { id: string; thumbnail: string }[]);
jest.mock('@/services/bggApi', () => ({
  fetchThingDetails: (ids: string[], _p?: unknown, o?: { isCancelled?: () => boolean }) =>
    o?.isCancelled?.() ? Promise.resolve([]) : mockFetchThings(ids),
}));

type Node = { parent: Node | null; props: Record<string, any> };
type Renderer = { root: { findAll(t: (n: Node) => boolean): Node[] }; unmount(): void };
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => Renderer;
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const isButton = (n: Node) => typeof n.props.onPress === 'function' && n.props.accessibilityRole === 'button';
const buttons = (t: Renderer) => t.root.findAll((n) => isButton(n) && !(n.parent && isButton(n.parent)));
const links = Array.from({ length: 100 }, (_, i) => ({ id: String(1000 + i), name: `Add-on ${String(i).padStart(3, '0')}` }));
const answer = async (ids: string[]) => ids.map((id) => ({ id, thumbnail: `https://x/${id}.jpg` }));

beforeEach(async () => {
  mockFetchThings.mockReset().mockImplementation(answer);
  await AsyncStorage.clear();
});

async function openAll() {
  let tree!: Renderer;
  await act(async () => {
    tree = create(<ExpansionList baseId="13" baseName="Catan" isExpansion={false} ownGames={[]} friendGames={[]} links={links} />);
  });
  await act(async () => buttons(tree)[0].props.onPress());
  await act(async () => buttons(tree)[buttons(tree).length - 1].props.onPress()); // Show all 100
  return tree;
}

describe('expansion picture lookups', () => {
  it('with "Show all", asks in lookups of a few rows, each row once, while the list is open', async () => {
    const tree = await openAll();
    const asked = mockFetchThings.mock.calls.flatMap((c) => c[0]);
    expect(new Set(asked).size).toBe(asked.length);
    expect(asked).toHaveLength(links.length);
    expect(Math.max(...mockFetchThings.mock.calls.map((c) => c[0].length))).toBeLessThanOrEqual(20);
    expect(THUMB_LOOKUP_MAX).toBeLessThanOrEqual(40);
    tree.unmount();
  });

  it('stops asking once the list is gone', async () => {
    let release!: () => void;
    mockFetchThings.mockImplementationOnce((ids) => new Promise((r) => (release = () => r(answer(ids)))));
    let tree!: Renderer;
    await act(async () => {
      tree = create(<ExpansionList baseId="13" baseName="Catan" isExpansion={false} ownGames={[]} friendGames={[]} links={links} />);
    });
    await act(async () => buttons(tree)[0].props.onPress());
    const before = mockFetchThings.mock.calls.length;
    await act(async () => tree.unmount());
    await act(async () => release());
    expect(mockFetchThings.mock.calls.length).toBe(before);
  });

  it('getExpansionThumbs stops between batches when cancelled', async () => {
    let cancelled = false;
    mockFetchThings.mockImplementation(async (ids) => {
      cancelled = true;
      return answer(ids);
    });
    const ids = Array.from({ length: 60 }, (_, i) => String(5000 + i));
    const got = await getExpansionThumbs(ids, { isCancelled: () => cancelled });
    expect(mockFetchThings).toHaveBeenCalledTimes(1);
    expect(Object.keys(got)).toHaveLength(20);
  });
});
