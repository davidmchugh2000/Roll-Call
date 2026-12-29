import React from 'react';
import { Text } from 'react-native';
import { RollResultCard } from '@/components/RollResultCard';
import { game } from './helpers/fixtures';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => { root: { findAllByType(t: unknown): { props: { children: unknown } }[] }; unmount(): void };
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// A game added while BGG couldn't be reached.
const bare = game('13', { title: 'Catan', minPlayers: 0, maxPlayers: 0, minPlaytime: 0, maxPlaytime: 0 });

it('leaves the player count and time chips out when they are not known', async () => {
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(<RollResultCard game={bare} playerCount={null} onPress={() => {}} />);
  });
  const texts = tree.root.findAllByType(Text).map((n) => [n.props.children].flat().join(''));
  expect(texts).toContain('Catan');
  expect(texts).not.toContain('0p');
  expect(texts).not.toContain('Unknown');
  await act(() => tree.unmount());
});
