import React from 'react';
import { PlayerCountCard } from '@/components/PlayerCountCard';
import { THEMES, THEME_IDS, voteBarColors } from '@/theme/themes';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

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

function render(el: React.ReactElement): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(el);
  });
  return tree;
}

function textOf(tree: ReactTestRenderer): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (typeof n === 'string') out.push(n);
    else if (Array.isArray(n)) n.forEach(walk);
    else if (n && typeof n === 'object' && 'children' in n) ((n as { children: unknown[] | null }).children ?? []).forEach(walk);
  };
  walk(tree.toJSON());
  return out.join(' ').replace(/\s+/g, ' ');
}

const host = (tree: ReactTestRenderer, test: (p: Record<string, any>) => boolean) =>
  tree.root.findAll((n) => typeof n.type === 'string' && test(n.props));
const colIds = (tree: ReactTestRenderer) =>
  host(tree, (p) => typeof p.testID === 'string' && p.testID.startsWith('count-col-')).map((n) => n.props.testID);
const styleOf = (tree: ReactTestRenderer, testID: string) => {
  const [n] = host(tree, (p) => p.testID === testID);
  return Object.assign({}, ...[n.props.style].flat(Infinity).filter(Boolean));
};

const codenames = [
  { numPlayers: '2', best: 40, recommended: 380, notRecommended: 860 },
  { numPlayers: '3', best: 50, recommended: 520, notRecommended: 700 },
  { numPlayers: '4', best: 780, recommended: 560, notRecommended: 70 },
  { numPlayers: '5', best: 480, recommended: 760, notRecommended: 140 },
  { numPlayers: '6', best: 820, recommended: 480, notRecommended: 60 },
  { numPlayers: '7', best: 1, recommended: 1, notRecommended: 1 },
];

describe('PlayerCountCard', () => {
  it('draws vote bars: best and good up, not recommended below the line', () => {
    const tree = render(<PlayerCountCard minPlayers={2} maxPlayers={7} poll={codenames} />);
    const text = textOf(tree);
    expect(text).toContain('Players · 2–7');
    expect(text).toContain('Best 4 or 6');
    expect(text).toContain('Not recommended (below the line)');
    expect(colIds(tree)).toEqual([
      'count-col-2-no',
      'count-col-3-no',
      'count-col-4-best',
      'count-col-5-good',
      'count-col-6-best',
      'count-col-7-thin',
    ]);
    expect(styleOf(tree, 'bar-best-4').backgroundColor).toBe(voteBarColors(THEMES.midnight).best);
    expect(styleOf(tree, 'bar-good-4').backgroundColor).toBe(voteBarColors(THEMES.midnight).good);
    expect(styleOf(tree, 'bar-good-4').borderWidth).toBeUndefined();
    expect(styleOf(tree, 'bar-no-2').backgroundColor).toBe(voteBarColors(THEMES.midnight).no);
    expect(styleOf(tree, 'bar-no-2').height).toBeGreaterThan(styleOf(tree, 'bar-no-4').height);
  });

  it('tints best columns, strikes through not-recommended counts and fades thin polls', () => {
    const tree = render(<PlayerCountCard minPlayers={2} maxPlayers={7} poll={codenames} />);
    expect(styleOf(tree, 'count-col-4-best').backgroundColor).toBe(THEMES.midnight.colors.surfaceAlt);
    expect(styleOf(tree, 'count-label-4').fontWeight).toBe('700');
    expect(styleOf(tree, 'count-col-5-good').backgroundColor).toBe('transparent');
    expect(styleOf(tree, 'count-label-2').textDecorationLine).toBe('line-through');
    expect(styleOf(tree, 'count-label-5').textDecorationLine).toBeUndefined();
    expect(styleOf(tree, 'count-col-7-thin').opacity).toBeLessThan(1);
    expect(styleOf(tree, 'count-col-4-best').opacity).toBe(1);
  });

  it('reads one summary on the title row', () => {
    const tree = render(<PlayerCountCard minPlayers={2} maxPlayers={7} poll={codenames} />);
    const [card] = host(tree, (p) => p.testID === 'player-count-summary');
    expect(card.props.accessible).toBe(true);
    expect(card.props.accessibilityLabel).toBe('2 to 7 players. Best with 4 or 6. Recommended with 4 to 6. Not recommended with 2 to 3.');
  });

  it('from the lists alone: full bars, no red, no "below the line" legend', () => {
    const tree = render(<PlayerCountCard minPlayers={2} maxPlayers={6} bestWith={['4']} recommendedWith={['3', '4', '5']} />);
    const text = textOf(tree);
    expect(text).toContain('Best 4');
    expect(text).toContain('Good');
    expect(text).not.toContain('Not recommended');
    expect(colIds(tree)).toEqual(['count-col-2-thin', 'count-col-3-good', 'count-col-4-best', 'count-col-5-good', 'count-col-6-thin']);
    expect(host(tree, (p) => typeof p.testID === 'string' && p.testID.startsWith('bar-no-'))).toHaveLength(0);
    expect(host(tree, (p) => p.testID === 'bar-best-4')).toHaveLength(1);
    expect(host(tree, (p) => p.testID === 'bar-good-3')).toHaveLength(1);
  });

  it('a custom game: just the range, no bars, no Best and no legend', () => {
    const tree = render(<PlayerCountCard minPlayers={2} maxPlayers={5} />);
    const text = textOf(tree);
    expect(text).toBe('Players · 2–5');
    expect(colIds(tree)).toEqual([]);
  });

  it('draws nothing without player data', () => {
    expect(render(<PlayerCountCard minPlayers={0} maxPlayers={0} />).toJSON()).toBeNull();
  });
});

describe('vote bar colors', () => {
  // WCAG relative luminance and contrast ratio.
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
    return (x + 0.05) / (y + 0.05);
  };

  it.each(THEME_IDS)('%s: Best and Good are clearly different, and both stand out from the card', (id) => {
    const theme = THEMES[id];
    const { best, good } = voteBarColors(theme);
    expect(contrast(best, good)).toBeGreaterThanOrEqual(THEMES[id].dark ? 1.6 : 4);
    // The card and its tinted best column.
    for (const bg of [theme.colors.surface, theme.colors.surfaceAlt]) {
      expect(Math.max(contrast(best, bg), contrast(good, bg))).toBeGreaterThanOrEqual(1.5);
      expect(contrast(best, bg) + contrast(good, bg)).toBeGreaterThan(2.6);
    }
  });

  it.each(THEME_IDS)('%s: the Good bar (its fill or its edge) is at least 3:1 against the card', (id) => {
    const theme = THEMES[id];
    const { good, goodEdge } = voteBarColors(theme);
    for (const bg of [theme.colors.surface, theme.colors.surfaceAlt]) {
      expect(Math.max(contrast(good, bg), goodEdge ? contrast(goodEdge, bg) : 0)).toBeGreaterThanOrEqual(3);
    }
  });

  it.each(THEME_IDS)('%s: Best stands out most, and Not recommended is at least 3:1 against the card', (id) => {
    const theme = THEMES[id];
    const { best, good, no } = voteBarColors(theme);
    for (const bg of [theme.colors.surface, theme.colors.surfaceAlt]) {
      expect(contrast(best, bg)).toBeGreaterThan(1.4 * contrast(good, bg));
      expect(contrast(best, bg)).toBeGreaterThan(1.4 * contrast(no, bg));
      expect(contrast(no, bg)).toBeGreaterThanOrEqual(3);
    }
  });

  // Machado et al. 2009, severity 1, on linear RGB; the distance is CIE76 delta E.
  const VISION: Record<string, number[][]> = {
    normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
    deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
    protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  };
  const lab = (hex: string, m: number[][]) => {
    const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const [r, g, b] = m.map((row) => Math.min(1, Math.max(0, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2])));
    const f = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
    const [x, y, z] = [f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), f(0.2126 * r + 0.7152 * g + 0.0722 * b), f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089)];
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  describe.each(Object.keys(VISION))('with %s vision', (vision) => {
    it.each(THEME_IDS)('%s: Best, Good and Not recommended all look different', (id) => {
      const { best, good, no } = voteBarColors(THEMES[id]);
      for (const [a, b] of [[best, good], [best, no], [good, no]]) {
        const [p, q] = [lab(a, VISION[vision]), lab(b, VISION[vision])];
        expect(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])).toBeGreaterThanOrEqual(20);
      }
    });
  });

  it('draws the edge on the Good bar in a light theme only', () => {
    expect(voteBarColors(THEMES.daylight).goodEdge).toBe(voteBarColors(THEMES.daylight).best);
    expect(voteBarColors(THEMES.midnight).goodEdge).toBeUndefined();
  });
});


describe('PlayerCountCard tap detail', () => {
  const press = (tree: ReactTestRenderer, id: string) =>
    act(() => {
      tree.root.findAll((n) => n.props.testID === id && typeof n.props.onPress === 'function')[0].props.onPress();
    });
  const poll = [{ numPlayers: '3', best: 255, recommended: 124, notRecommended: 33 }, ...codenames.slice(2, 4)];

  it('swaps the legend for percentages and votes, and back on a second tap', () => {
    const tree = render(<PlayerCountCard minPlayers={3} maxPlayers={5} poll={poll} />);
    expect(textOf(tree)).toContain('Not recommended (below the line)');
    press(tree, 'count-col-3-best');
    const t = textOf(tree);
    expect(t).toContain('3 players · 412 votes');
    expect(t).toContain('Best 62%');
    expect(t).toContain('Recommended 30%');
    expect(t).toContain('Not rec. 8%');
    expect(t).not.toContain('Not recommended (below the line)');
    expect(host(tree, (p) => p.testID === 'count-col-3-best')[0].props.accessibilityState).toEqual({ selected: true });
    press(tree, 'count-col-3-best');
    expect(textOf(tree)).toContain('Not recommended (below the line)');
    expect(textOf(tree)).not.toContain('412 votes');
  });

  it('switches between columns and labels them for screen readers', () => {
    const tree = render(<PlayerCountCard minPlayers={3} maxPlayers={5} poll={poll} />);
    press(tree, 'count-col-3-best');
    press(tree, 'count-col-4-best');
    expect(textOf(tree)).toContain('4 players');
    expect(textOf(tree)).not.toContain('412 votes');
    expect(host(tree, (p) => p.testID === 'count-col-3-best')[0].props.accessibilityLabel).toContain('3 players: best 62 percent');
  });

  it('says too few to judge for a thin column', () => {
    const tree = render(<PlayerCountCard minPlayers={2} maxPlayers={7} poll={codenames} />);
    press(tree, 'count-col-7-thin');
    expect(textOf(tree)).toContain('3 votes');
    expect(textOf(tree)).toContain('too few to judge');
  });
});
