import React from 'react';
import { ComplexitySheet } from '@/components/ComplexitySheet';
import { ComplexityChip } from '@/components/ComplexityChip';
import { useCollectionStore } from '@/stores/collectionStore';
import type { WeightCurve } from '@/services/complexityChart';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));

// react-test-renderer comes with jest-expo and has no bundled types.
type ReactTestInstance = { type: unknown; props: Record<string, any> };
type ReactTestRenderer = {
  root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] };
  toJSON(): unknown;
  unmount(): void;
};
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => void) => void;
  create: (el: React.ReactElement) => ReactTestRenderer;
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const trees: ReactTestRenderer[] = [];
function render(el: React.ReactElement): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(el);
  });
  trees.push(tree);
  return tree;
}
afterEach(() => {
  act(() => trees.splice(0).forEach((t) => t.unmount()));
});

function textOf(tree: ReactTestRenderer): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (typeof n === 'string') out.push(n);
    else if (Array.isArray(n)) n.forEach(walk);
    else if (n && typeof n === 'object' && 'children' in n) ((n as { children: unknown[] | null }).children ?? []).forEach(walk);
  };
  walk(tree.toJSON());
  return out.join('|');
}

const host = (tree: ReactTestRenderer, test: (p: Record<string, any>) => boolean) =>
  tree.root.findAll((n) => typeof n.type === 'string' && test(n.props));

function layout(tree: ReactTestRenderer, width: number) {
  const [chart] = host(tree, (p) => p.testID === 'complexity-chart');
  act(() => chart.props.onLayout({ nativeEvent: { layout: { width, height: 150, x: 0, y: 0 } } }));
}

const curve: WeightCurve = {
  v: 1,
  source: 'test',
  guess: false,
  generatedAt: '2026-12-07',
  games: 4987,
  min: 1,
  max: 5,
  bins: Array.from({ length: 40 }, (_, i) => (i < 20 ? i + 1 : 40 - i)),
};

// Real BGG ids, so ranks come from the bundled search index.
const shelf = [
  game('13', { title: 'Catan', averageWeight: 2.29 }),
  game('30549', { title: 'Pandemic', averageWeight: 2.4 }),
  game('224517', { title: 'Brass: Birmingham', averageWeight: 3.87 }),
  game('174430', { title: 'Gloomhaven', averageWeight: 3.91 }),
  game('230802', { title: 'Azul', averageWeight: 1.76 }),
  game('178900', { title: 'Codenames', averageWeight: 1.22 }),
  game('9209', { title: 'Ticket to Ride', averageWeight: 1.83 }),
  game('900000001', { title: 'Seafarers', averageWeight: 2.4, isExpansion: true }),
];

beforeEach(() => {
  useCollectionStore.setState({ games: shelf, gamePrefs: {} });
});

describe('ComplexitySheet', () => {
  it('titles the sheet and draws the curve with this game marked', () => {
    const tree = render(<ComplexitySheet visible onClose={jest.fn()} gameId="266192" name="Wingspan" weight={2.45} curve={curve} />);
    const text = textOf(tree);
    expect(text).toContain('Complexity · Wingspan · 2.45 of 5 · Medium Light');
    expect(text).toContain('1 Light');
    expect(text).toContain('5 Heavy');
    expect(host(tree, (p) => p.testID === 'curve-bar-game')).toHaveLength(1);
    expect(host(tree, (p) => p.testID === 'game-marker')[0].props.style.left).toBe('36.25%');
  });

  it('compares with the shelf and names the two closest games', () => {
    const text = textOf(render(<ComplexitySheet visible onClose={jest.fn()} gameId="266192" name="Wingspan" weight={2.45} curve={curve} />));
    expect(text).toContain('Heavier than 5 of your 7 games. Closest on your shelf: Pandemic and Catan.');
    expect(text).toContain('Curve: about 5,000 top-ranked BGG games.');
  });

  it('draws up to 5 of the best-ranked shelf games as dots, and labels them once it has a width', () => {
    const tree = render(<ComplexitySheet visible onClose={jest.fn()} gameId="266192" name="Wingspan" weight={2.45} curve={curve} />);
    const dots = host(tree, (p) => typeof p.testID === 'string' && p.testID.startsWith('shelf-dot-')).map((n) => n.props.testID);
    expect(dots).toHaveLength(5);
    expect(dots).toContain('shelf-dot-224517');
    expect(dots).not.toContain('shelf-dot-900000001');
    expect(textOf(tree)).not.toContain('Brass');
    layout(tree, 320);
    const text = textOf(tree);
    expect(text).toContain('Brass');
    expect(text).toContain('Wingspan');
  });

  it('labels a game the player rated themselves', () => {
    useCollectionStore.setState({ games: [game('13', { title: 'Catan', averageWeight: 2.29 })], gamePrefs: { '13': { manualWeight: 3.75 } } });
    const tree = render(<ComplexitySheet visible onClose={jest.fn()} gameId="266192" name="Wingspan" weight={2.45} curve={curve} />);
    layout(tree, 320);
    expect(textOf(tree)).toContain('Catan|your rating');
    expect(textOf(tree)).toContain('Lighter than the one game on your shelf.');
  });

  it('with no games of their own: just the curve and this game', () => {
    useCollectionStore.setState({ games: [], gamePrefs: {} });
    const tree = render(<ComplexitySheet visible onClose={jest.fn()} gameId="266192" name="Wingspan" weight={2.45} curve={curve} />);
    layout(tree, 320);
    const text = textOf(tree);
    expect(text).toContain('Wingspan');
    expect(text).not.toContain('your shelf');
    expect(host(tree, (p) => typeof p.testID === 'string' && p.testID.startsWith('shelf-dot-'))).toHaveLength(0);
  });

  it('says when the curve is a guess', () => {
    const text = textOf(render(<ComplexitySheet visible onClose={jest.fn()} gameId="1" name="X" weight={3} curve={{ ...curve, guess: true }} />));
    expect(text).toContain('estimated shape');
  });

  it('closes from Done, the backdrop and Android back', () => {
    const onClose = jest.fn();
    const tree = render(<ComplexitySheet visible onClose={onClose} gameId="1" name="X" weight={3} curve={curve} />);
    const press = (testID: string) => {
      const [n] = tree.root.findAll((x) => x.props.testID === testID && typeof x.props.onPress === 'function');
      act(() => n.props.onPress());
    };
    press('complexity-done');
    press('complexity-backdrop');
    expect(onClose).toHaveBeenCalledTimes(2);
    const modal = tree.root.findAll((n) => typeof n.props.onRequestClose === 'function')[0];
    act(() => modal.props.onRequestClose());
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});

describe('ComplexityChip', () => {
  it('opens the sheet when tapped', () => {
    const tree = render(<ComplexityChip gameId="266192" name="Wingspan" weight={2.45} />);
    expect(textOf(tree)).toContain('Medium Light · 2.5');
    expect(textOf(tree)).not.toContain('of 5');
    const [chip] = tree.root.findAll(
      (n) => typeof n.props.onPress === 'function' && n.props.accessibilityLabel === 'Complexity Medium Light, 2.5 of 5. Show how it compares'
    );
    act(() => chip.props.onPress());
    expect(textOf(tree)).toContain('Complexity · Wingspan · 2.45 of 5 · Medium Light');
  });
});
