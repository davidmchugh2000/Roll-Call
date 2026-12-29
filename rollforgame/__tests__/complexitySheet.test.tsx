import React from 'react';
import { ComplexitySheet } from '@/components/ComplexitySheet';
import { ComplexityChip } from '@/components/ComplexityChip';
import { useCollectionStore } from '@/stores/collectionStore';
import { game } from './helpers/fixtures';
import { THEMES } from '@/theme/themes';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
  SafeAreaProvider: ({ children }: { children: React.ReactNode }) => children,
}));

// react-test-renderer comes with jest-expo and has no bundled types.
type ReactTestInstance = { type: unknown; props: Record<string, any> };
type ReactTestRenderer = {
  root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] };
  toJSON(): unknown;
  unmount(): void;
};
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

const sheet = (over: Partial<React.ComponentProps<typeof ComplexitySheet>> = {}) => (
  <ComplexitySheet visible onClose={jest.fn()} gameId="266192" name="Wingspan" weight={2.45} {...over} />
);
const ids = (tree: ReactTestRenderer, prefix: string) =>
  host(tree, (p) => typeof p.testID === 'string' && p.testID.startsWith(prefix)).map((n) => n.props.testID);
const styleOf = (n: { props: Record<string, any> }) => Object.assign({}, ...[n.props.style].flat(Infinity).filter(Boolean));

describe('ComplexitySheet', () => {
  it('titles the sheet and reads the chart as one summary', () => {
    const tree = render(sheet());
    const text = textOf(tree);
    expect(text).toContain('Complexity|Wingspan · 2.45 of 5 · Medium Light');
    const [chart] = host(tree, (p) => p.testID === 'complexity-chart');
    expect(chart.props.accessible).toBe(true);
    expect(chart.props.accessibilityLabel).toMatch(/^Effort to learn rises steeply with BGG complexity\. Wingspan sits at 2\.45, low on the curve: a short teach\. Your games: /);
  });

  it('draws the ramp as a smooth vector curve over a tinted area, with the band words under it', () => {
    const tree = render(sheet());
    layout(tree, 340);
    const line = tree.root.findAll((n) => n.props.testID === 'ramp-line' && typeof n.props.d === 'string')[0];
    const area = tree.root.findAll((n) => n.props.testID === 'ramp-area' && typeof n.props.d === 'string')[0];
    expect(line.props.d).toMatch(/^M12,/);
    expect(line.props.d.split('L')).toHaveLength(97);
    expect(line.props.fill).toBe('none');
    expect(area.props.d.endsWith('Z')).toBe(true);
    const text = textOf(tree);
    // The five Roll labels on the axis (short where the band is narrow), and this game's band in words.
    for (const w of ['Light', 'Med L', 'Medium', 'Med H', 'Heavy', 'Medium Light: a short teach', 'EFFORT TO LEARN']) expect(text).toContain(w);
  });

  it('marks this game on the ramp in the accent color, labelled with its weight', () => {
    const tree = render(sheet());
    layout(tree, 340);
    const [marker] = host(tree, (p) => p.testID === 'game-marker');
    const accent = THEMES.midnight.colors.accent;
    expect(styleOf(marker).backgroundColor).toBe(accent);
    // On the ramp: x for 2.45 across 12–328, y low on the curve.
    expect(styleOf(marker).left + 6.5).toBeCloseTo(12 + (1.45 / 4) * 316);
    expect(styleOf(marker).top + 6.5).toBeGreaterThan(140);
    expect(textOf(tree)).toContain('Wingspan 2.45');
    expect(styleOf(host(tree, (p) => p.testID === 'game-label')[0]).color).toBe(accent);
    expect(host(tree, (p) => p.testID === 'game-line')).toHaveLength(1);
  });

  it('compares with the nearest lighter and heavier games on the whole shelf', () => {
    const tree = render(sheet());
    const [sentence] = host(tree, (p) => p.testID === 'complexity-sentence');
    // Names are bold.
    expect(textOf(tree)).toContain('About as hard to learn as |Pandemic|.| |Brass: Birmingham| is a much bigger climb.');
    expect(sentence.props.accessibilityLabel).toBe('About as hard to learn as Pandemic. Brass: Birmingham is a much bigger climb.');
  });

  it('shows the full name of a tapped dot under the chart', () => {
    const tree = render(sheet());
    layout(tree, 340);
    expect(host(tree, (p) => p.testID === 'dot-detail')).toHaveLength(0);
    const [dot] = tree.root.findAll((x) => x.props.testID === 'shelf-dot-224517' && typeof x.props.onPress === 'function');
    expect(dot.props.accessibilityLabel).toBe('Brass: Birmingham, 3.87 of 5');
    act(() => dot.props.onPress());
    expect(textOf(tree)).toContain('Brass: Birmingham · 3.87 of 5');
    expect(host(tree, (p) => p.testID === 'dot-detail')).toHaveLength(1);
  });

  it('draws the best-ranked shelf games as dots on the ramp, none crowding another, with labels once it has a width', () => {
    const tree = render(sheet());
    expect(ids(tree, 'shelf-dot-')).toHaveLength(0);
    layout(tree, 340);
    const dots = ids(tree, 'shelf-dot-');
    // Gloomhaven (3.91) sits on Brass (3.87); Catan and Pandemic sit on Wingspan's own marker
    // (2.45); Ticket to Ride (1.83) on Azul (1.76): the better-ranked of each pair stays.
    expect(dots.sort()).toEqual(['shelf-dot-178900', 'shelf-dot-224517', 'shelf-dot-230802']);
    expect(dots).not.toContain('shelf-dot-900000001');
    expect(ids(tree, 'shelf-label-')).toHaveLength(3);
    expect(textOf(tree)).toContain('Dots: your 3 most popular games.');
    const centres = host(tree, (p) => typeof p.testID === 'string' && (p.testID.startsWith('shelf-dot-') || p.testID === 'game-marker')).map((n) => {
      const st = styleOf(n);
      return [st.left + st.width / 2, st.top + st.height / 2];
    });
    for (let i = 0; i < centres.length; i++)
      for (let j = i + 1; j < centres.length; j++)
        expect(Math.hypot(centres[i][0] - centres[j][0], centres[i][1] - centres[j][1])).toBeGreaterThanOrEqual(19);
    // Dots sit on the ramp: a heavy game higher up than a light one.
    const top = (id: string) => styleOf(host(tree, (p) => p.testID === `shelf-dot-${id}`)[0]).top;
    expect(top('224517')).toBeLessThan(top('178900') - 25);
  });

  it('labels a game the player rated themselves', () => {
    useCollectionStore.setState({ games: [game('13', { title: 'Catan', averageWeight: 2.29 })], gamePrefs: { '13': { manualWeight: 3.75 } } });
    const tree = render(sheet());
    layout(tree, 340);
    expect(textOf(tree)).toContain('Catan|your rating');
    expect(textOf(tree)).toContain('Dots: your most popular game.');
    const [sentence] = host(tree, (p) => p.testID === 'complexity-sentence');
    expect(sentence.props.accessibilityLabel).toBe('Lighter than anything on your shelf. Catan is a big climb up.');
  });

  it('with no games of their own: the ramp, this game and its band', () => {
    useCollectionStore.setState({ games: [], gamePrefs: {} });
    const tree = render(sheet());
    layout(tree, 340);
    const text = textOf(tree);
    expect(text).toContain('Wingspan 2.45');
    expect(text).toContain('Medium Light: a short teach.');
    // Said once, by the sentence, not again under the axis.
    expect(text.split('a short teach')).toHaveLength(2);
    expect(text).not.toContain('Dots:');
    expect(ids(tree, 'shelf-dot-')).toHaveLength(0);
  });

  it('closes from Done, the backdrop and Android back', () => {
    const onClose = jest.fn();
    const tree = render(sheet({ onClose, gameId: '1', name: 'X', weight: 3 }));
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
    expect(textOf(tree)).toContain('Complexity|Wingspan · 2.45 of 5 · Medium Light');
  });
});
