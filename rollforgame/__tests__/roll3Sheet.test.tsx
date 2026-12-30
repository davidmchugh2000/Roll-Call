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
const six = [...pool, game('5', { title: 'Ark Nova' }), game('6', { title: 'Cascadia' })];

function sheet(over: Partial<React.ComponentProps<typeof Roll3Sheet>> = {}) {
  let session: RollSession = EMPTY_SESSION;
  const props: React.ComponentProps<typeof Roll3Sheet> = {
    visible: true,
    poolFor: () => pool,
    getSession: () => session,
    onSession: (s) => {
      session = s;
    },
    playerCount: null,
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
  it('asks how many players, then passes the phone', async () => {
    const { props, session } = sheet();
    const tree = await render(props);
    expect(textOf(tree)).toContain('How many players?');
    await press(byLabel(tree, 'Fewer players')); // 2 -> 1
    await press(byLabel(tree, 'More players'));
    await press(byLabel(tree, 'More players')); // 3
    expect(textOf(tree)).toContain('3');
    await press(byText(tree, 'Start voting'));
    expect(session().seen).toEqual(['1', '2', '3']);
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
    expect(props.onChoose).toHaveBeenCalledWith(expect.objectContaining({ bggId: '3' }), { players: 3 });
    await press(byText(tree, 'Go with it and log a play'));
    expect(props.onChoose).toHaveBeenLastCalledWith(expect.objectContaining({ bggId: '3' }), { played: true, players: 3 });
  });

  it('notes a random tie-break', async () => {
    const { props } = sheet();
    const tree = await render(props);
    await press(byText(tree, 'Start voting'));
    await press(byLabel(tree, 'Heart Azul'));
    await press(byText(tree, 'Next player'));
    await press(byText(tree, "I'm Player 2, show me"));
    await press(byLabel(tree, 'Heart Catan'));
    await press(byText(tree, 'See the winner'));
    expect(textOf(tree)).toContain('Go with Azul');
    expect(textOf(tree)).toContain('Tied with Catan; picked at random.');
  });

  it('starts on the Players filter', async () => {
    const poolFor = jest.fn(() => pool);
    const { props } = sheet({ playerCount: 5, poolFor });
    const tree = await render(props);
    expect(textOf(tree)).toContain('4 games for 5 players');
    expect(poolFor).toHaveBeenLastCalledWith(5);
  });

  it('asks again from the filter each time it is opened', async () => {
    const { props } = sheet({ playerCount: 3 });
    const tree = await render(props);
    await press(byLabel(tree, 'More players'));
    await press(byText(tree, 'Start voting'));
    expect(textOf(tree)).toContain("Player 1's turn");

    await act(() => tree.update(<Roll3Sheet {...props} visible={false} />));
    await act(() => tree.update(<Roll3Sheet {...props} visible />));
    expect(textOf(tree)).toContain('How many players?');
    expect(textOf(tree)).toContain('4 games for 3 players');
    expect(textOf(tree)).not.toContain("Player 1's turn");

    // The filter changed while it was closed.
    await act(() => tree.update(<Roll3Sheet {...props} visible={false} />));
    await act(() => tree.update(<Roll3Sheet {...props} visible playerCount={6} />));
    expect(textOf(tree)).toContain('4 games for 6 players');
  });

  it('counts the games for the number shown', async () => {
    const poolFor = jest.fn((n: number) => six.slice(0, n));
    const { props } = sheet({ poolFor });
    const tree = await render(props);
    expect(textOf(tree)).toContain('2 games for 2 players');
    await press(byLabel(tree, 'More players'));
    expect(poolFor).toHaveBeenLastCalledWith(3);
    expect(textOf(tree)).toContain('3 games for 3 players');
    await press(byLabel(tree, 'Fewer players'));
    await press(byLabel(tree, 'Fewer players'));
    expect(poolFor).toHaveBeenLastCalledWith(1);
    expect(textOf(tree)).toContain('1 game for 1 player');
  });

  it('cannot start when no game plays with that many', async () => {
    const onSession = jest.fn();
    const { props } = sheet({ poolFor: (n) => (n === 2 ? [] : pool), onSession });
    const tree = await render(props);
    expect(textOf(tree)).toContain('No games for 2 players with these filters.');
    expect(byText(tree, 'Start voting').props.disabled).toBe(true);
    await press(byLabel(tree, 'More players'));
    expect(textOf(tree)).not.toContain('No games for');
    expect(byText(tree, 'Start voting').props.disabled).toBe(false);
    expect(onSession).not.toHaveBeenCalled();
  });

  it('leaves the roll session alone until Start voting', async () => {
    const onSession = jest.fn();
    const { props } = sheet({ onSession });
    const tree = await render(props);
    await press(byLabel(tree, 'More players'));
    await press(byLabel(tree, 'Fewer players'));
    expect(onSession).not.toHaveBeenCalled();
    await press(byText(tree, 'Start voting'));
    expect(onSession).toHaveBeenCalledTimes(1);
    expect(onSession).toHaveBeenLastCalledWith(expect.objectContaining({ seen: ['1', '2', '3'] }));
  });

  it('"Roll 3 again" keeps the number of players and draws new games', async () => {
    const poolFor = jest.fn(() => six);
    const { props, session } = sheet({ poolFor });
    const tree = await render(props);
    await press(byLabel(tree, 'Fewer players')); // 1, not the number it opened on
    await press(byText(tree, 'Start voting'));
    await press(byLabel(tree, 'Heart Azul'));
    await press(byText(tree, 'See the winner'));
    await press(byText(tree, 'Roll 3 again'));
    expect(textOf(tree)).not.toContain('How many players?');
    expect(textOf(tree)).toContain("Player 1's turn");
    expect(poolFor).toHaveBeenLastCalledWith(1);
    for (const title of ['Root', 'Ark Nova', 'Cascadia']) expect(textOf(tree)).toContain(title);
    expect(textOf(tree)).not.toContain('Azul');
    expect(session().seen).toEqual(['1', '2', '3', '4', '5', '6']);
    // Still one voter.
    await press(byLabel(tree, 'Heart Root'));
    expect(byText(tree, 'See the winner').props.disabled).toBe(false);
  });

  it('needs two games to vote on', async () => {
    const { props } = sheet({ poolFor: () => [game('1', { title: 'Azul' })], playerCount: 5 });
    const tree = await render(props);
    expect(textOf(tree)).toContain('Only 1 game for 5 players with these filters.');
    expect(byText(tree, 'Start voting').props.disabled).toBe(true);
  });
});
