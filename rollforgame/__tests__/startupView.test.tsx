import React from 'react';
import { StartupView } from '@/components/StartupView';
import { useThemeStore } from '@/stores/themeStore';
import { THEMES } from '@/theme/themes';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

type ReactTestInstance = { type: unknown; props: Record<string, any>; children: (ReactTestInstance | string)[] };
type ReactTestRenderer = {
  root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] };
  toJSON(): unknown;
};
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => ReactTestRenderer;
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function render(el: React.ReactElement) {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(el);
  });
  return tree;
}
const texts = (tree: ReactTestRenderer) =>
  tree.root.findAll((n) => n.type === 'Text').flatMap((n) => n.children).join('');
const view = (tree: ReactTestRenderer) => tree.root.findAll((n) => n.props.testID === 'startup-view' && n.type === 'View')[0];

describe('StartupView', () => {
  it('shows the app name and a spinner in the saved theme', async () => {
    useThemeStore.setState({ choice: 'daylight' });
    const tree = await render(<StartupView themeReady />);
    expect(texts(tree)).toBe('Roll For Game');
    expect(tree.root.findAll((n) => n.type === 'ActivityIndicator').length).toBe(1);
    expect(view(tree).props.style.backgroundColor).toBe(THEMES.daylight.colors.background);
    expect(view(tree).props.accessibilityLabel).toBe('Roll For Game is loading');
  });

  it('is only the background until the theme is known', async () => {
    useThemeStore.setState({ choice: 'midnight' });
    const tree = await render(<StartupView themeReady={false} />);
    expect(texts(tree)).toBe('');
    expect(view(tree).props.style.backgroundColor).toBe(THEMES.midnight.colors.background);
  });
});
