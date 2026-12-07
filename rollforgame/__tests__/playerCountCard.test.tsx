import React from 'react';
import { PlayerCountCard } from '@/components/PlayerCountCard';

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
// eslint-disable-next-line @typescript-eslint/no-var-requires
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

const chipIds = (tree: ReactTestRenderer) =>
  tree.root
    .findAll((n) => typeof n.props.testID === 'string' && n.props.testID.startsWith('count-chip-') && typeof n.type === 'string')
    .map((n) => n.props.testID);

describe('PlayerCountCard', () => {
  it('shows Best, one chip per count and the legend', () => {
    const tree = render(<PlayerCountCard minPlayers={2} maxPlayers={6} bestWith={['4']} recommendedWith={['3', '4', '5']} />);
    const text = textOf(tree);
    expect(text).toContain('Players');
    expect(text).toContain('Best 4');
    expect(text).toContain('Filled = best · outlined = good · faded = not recommended');
    expect(chipIds(tree)).toEqual([
      'count-chip-2-faded',
      'count-chip-3-good',
      'count-chip-4-best',
      'count-chip-5-good',
      'count-chip-6-faded',
    ]);
    const card = tree.root.findAll((n) => n.props.testID === 'player-count-card' && typeof n.type === 'string')[0];
    expect(card.props.accessibilityLabel).toBe('2 to 6 players. Best with 4. Recommended with 3 to 5.');
    const four = tree.root.findAll((n) => n.props.testID === 'count-chip-4-best' && typeof n.type === 'string')[0];
    expect(four.props.accessibilityLabel).toBe('4 players: best');
  });

  it('a custom game: outlined range chips, no Best and no legend', () => {
    const tree = render(<PlayerCountCard minPlayers={2} maxPlayers={4} />);
    const text = textOf(tree);
    expect(text).not.toContain('Best');
    expect(text).not.toContain('Filled');
    expect(chipIds(tree)).toEqual(['count-chip-2-good', 'count-chip-3-good', 'count-chip-4-good']);
  });

  it('draws nothing without player data', () => {
    expect(render(<PlayerCountCard minPlayers={0} maxPlayers={0} />).toJSON()).toBeNull();
  });
});
