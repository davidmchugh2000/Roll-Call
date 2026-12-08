/** Review B: Search tab as-you-type behaviour. */
import React from 'react';
import SearchScreen from '@/app/(tabs)/search';
import { searchGames } from '@/services/bggApi';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@/services/bggApi', () => ({ searchGames: jest.fn() }));
const searchOnline = searchGames as jest.MockedFunction<typeof searchGames>;

type ReactTestInstance = { props: Record<string, any>; children: (ReactTestInstance | string)[] };
type ReactTestRenderer = { root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] }; toJSON(): unknown; unmount(): void };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => ReactTestRenderer;
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function textOf(tree: ReactTestRenderer): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (typeof n === 'string') out.push(n);
    else if (Array.isArray(n)) n.forEach(walk);
    else if (n && typeof n === 'object' && 'children' in n) ((n as { children: unknown[] | null }).children ?? []).forEach(walk);
  };
  walk(tree.toJSON());
  return out.join('').replace(/\s+/g, ' ');
}

async function render(): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<SearchScreen />);
  });
  return tree;
}
const input = (tree: ReactTestRenderer) => tree.root.findAll((n) => typeof n.props.onChangeText === 'function')[0];

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick'] });
  searchOnline.mockReset();
});
afterEach(() => jest.useRealTimers());

describe('B Search tab typing', () => {
  it('caps input at 100 characters', async () => {
    const tree = await render();
    expect(input(tree).props.maxLength).toBe(100);
  });

  it('1-character query shows results', async () => {
    const tree = await render();
    await act(async () => input(tree).props.onChangeText('a'));
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    expect(textOf(tree)).not.toContain('No ranked games match');
    expect(textOf(tree)).toContain('#');
  });

  // Failed at review (M12, fixed): results were cleared as soon as the text changed (local.query !==
  // trimmed) and only come back after the 120 ms debounce, so the list blanks
  // on every keystroke while typing.
  it('keeps the previous results on screen while the next keystroke is debounced', async () => {
    const tree = await render();
    await act(async () => input(tree).props.onChangeText('cata'));
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    expect(textOf(tree)).toContain('Catan');
    await act(async () => input(tree).props.onChangeText('catan'));
    expect(textOf(tree)).toContain('Catan');
  });

  it('a query sent to BGG online is only the typed text (no username/token in the call)', async () => {
    searchOnline.mockResolvedValue([]);
    const tree = await render();
    await act(async () => input(tree).props.onChangeText('zzzz'));
    await act(async () => {
      jest.advanceTimersByTime(200);
    });
    const text = (n: ReactTestInstance | string): string => (typeof n === 'string' ? n : n.children.map(text).join(''));
    const link = tree.root.findAll((n) => typeof n.props.onPress === 'function' && text(n).includes('Search all of BGG'));
    await act(async () => link[link.length - 1].props.onPress());
    expect(searchOnline).toHaveBeenCalledWith('zzzz', { retries: 0, timeoutMs: 8000 });
  });
});
