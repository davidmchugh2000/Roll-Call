import React from 'react';
import { Roll3Sheet } from '@/components/Roll3Sheet';
import { EMPTY_SESSION, type RollSession } from '@/services/rollPick';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));

// react-test-renderer comes with jest-expo and has no bundled types.
type ReactTestInstance = { props: Record<string, any>; children: (ReactTestInstance | string)[] };
type ReactTestRenderer = {
  root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] };
  toJSON(): unknown;
  update(el: React.ReactElement): void;
  unmount(): void;
};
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

const byLabel = (tree: ReactTestRenderer, label: string) => {
  const hits = tree.root.findAll((n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === label);
  if (!hits.length) throw new Error(`No control labelled "${label}"`);
  return hits[0];
};
const text = (n: ReactTestInstance | string): string => (typeof n === 'string' ? n : n.children.map(text).join(''));
const byText = (tree: ReactTestRenderer, label: string) => {
  const hits = tree.root.findAll((n) => typeof n.props.onPress === 'function' && text(n).includes(label));
  if (!hits.length) throw new Error(`Nothing to press with "${label}"`);
  return hits[hits.length - 1];
};
const press = (n: ReactTestInstance) => act(() => n.props.onPress());

const pool = [game('1', { title: 'Azul' }), game('2', { title: 'Catan' }), game('3', { title: 'Wingspan' }), game('4', { title: 'Root' })];

function sheet(over: Partial<React.ComponentProps<typeof Roll3Sheet>> = {}) {
  let session: RollSession = EMPTY_SESSION;
  const props: React.ComponentProps<typeof Roll3Sheet> = {
    visible: true,
    pool,
    getSession: () => session,
    onSession: (s) => {
      session = s;
    },
    who: { meIsPlaying: true, playingFriends: [] },
    headcount: null,
    onClose: jest.fn(),
    onChoose: jest.fn(),
    random: () => 0,
    ...over,
  };
  return { props, session: () => session };
}

async function render(props: React.ComponentProps<typeof Roll3Sheet>) {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<Roll3Sheet {...props} />);
  });
  return tree;
}

describe('Roll 3 and vote', () => {
  it('asks how many players when it is just you, then passes the phone', async () => {
    const { props, session } = sheet();
    const tree = await render(props);
    expect(textOf(tree)).toContain('How many players?');
    expect(session().seen).toEqual(['1', '2', '3']);
    await press(byLabel(tree, 'Fewer players')); // 2 -> 1
    await press(byLabel(tree, 'More players'));
    await press(byLabel(tree, 'More players')); // 3
    expect(textOf(tree)).toContain('3');
    await press(byText(tree, 'Start voting'));
    expect(textOf(tree)).toContain("Player 1's turn");

    // Next player stays off until something is chosen.
    expect(byText(tree, 'Next player').props.disabled).toBe(true);
    await press(byLabel(tree, 'Heart Catan'));
    expect(byLabel(tree, 'Heart Catan').props.accessibilityState).toEqual({ checked: true });
    await press(byText(tree, 'Next player'));
    expect(textOf(tree)).toContain('Pass the phone to Player 2');

    await press(byText(tree, "I'm Player 2, show me"));
    // The previous player's heart is hidden.
    expect(byLabel(tree, 'Heart Catan').props.accessibilityState).toEqual({ checked: false });
    await press(byLabel(tree, 'Veto Catan'));
    await press(byLabel(tree, 'Heart Wingspan'));
    await press(byText(tree, 'Next player'));
    await press(byText(tree, "I'm Player 3, show me"));
    await press(byLabel(tree, 'Heart Wingspan'));
    await press(byText(tree, 'See the winner'));

    expect(textOf(tree)).toContain("Tonight's pick");
    expect(textOf(tree)).toContain('Go with Wingspan');
    await press(byText(tree, 'Go with Wingspan'));
    expect(props.onChoose).toHaveBeenCalledWith(expect.objectContaining({ bggId: '3' }));
    await press(byText(tree, 'Go with it and log a play'));
    expect(props.onChoose).toHaveBeenLastCalledWith(expect.objectContaining({ bggId: '3' }), { played: true });
  });

  it("uses who's playing for the turns and notes a random tie-break", async () => {
    const { props } = sheet({ who: { meIsPlaying: true, playingFriends: ['sam'] } });
    const tree = await render(props);
    expect(textOf(tree)).toContain('Your turn');
    await press(byLabel(tree, 'Heart Azul'));
    await press(byText(tree, 'Next player'));
    expect(textOf(tree)).toContain('Pass the phone to sam');
    await press(byText(tree, "I'm sam, show me"));
    expect(textOf(tree)).toContain("sam's turn");
    await press(byLabel(tree, 'Heart Catan'));
    await press(byText(tree, 'See the winner'));
    expect(textOf(tree)).toContain('Go with Azul');
    expect(textOf(tree)).toContain('Tied with Catan; picked at random.');
  });

  it('Roll 3 again draws new games and skips the setup', async () => {
    const { props } = sheet({ who: { meIsPlaying: false, playingFriends: ['sam'] } });
    const tree = await render(props);
    await press(byLabel(tree, 'Veto Azul'));
    await press(byText(tree, 'See the winner'));
    await press(byText(tree, 'Roll 3 again'));
    expect(textOf(tree)).toContain("sam's turn");
    expect(textOf(tree)).toContain('Root');
  });
});

it('shows no player count for a game whose count is not known', async () => {
  const bare = game('9', { title: 'Catan', minPlayers: 0, maxPlayers: 0 });
  const tree = await render(sheet({ pool: [bare] }).props);
  await press(byText(tree, 'Start voting'));
  expect(textOf(tree)).toContain('Catan');
  expect(textOf(tree)).not.toContain('0p');
  await act(() => tree.unmount());
});
