import React from 'react';
import { readFileSync } from 'fs';
import { join } from 'path';
import appConfig from '../app.json';
import { InlineSetup } from '@/components/Onboarding';
import { LOADING_ART, StartupView } from '@/components/StartupView';
import { useThemeStore } from '@/stores/themeStore';
import { DEFAULT_THEME_CHOICE, THEME_IDS, THEMES } from '@/theme/themes';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

type ReactTestInstance = { type: unknown; props: Record<string, any>; children: (ReactTestInstance | string)[] };
type ReactTestRenderer = {
  root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] };
  toJSON(): unknown;
};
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
const view = (tree: ReactTestRenderer) => tree.root.findAll((n) => n.props.testID === 'startup-view' && n.type === 'View')[0];
const art = (tree: ReactTestRenderer) => tree.root.findAll((n) => n.type === 'Image')[0].props.source;
const spinners = (tree: ReactTestRenderer) => tree.root.findAll((n) => n.type === 'ActivityIndicator');

describe('StartupView', () => {
  it.each(THEME_IDS)('shows the %s logo, background and spinner', async (id) => {
    await act(() => {
      useThemeStore.setState({ choice: id });
    });
    const tree = await render(<StartupView themeReady />);
    expect(art(tree)).toBe(LOADING_ART[id]);
    expect(view(tree).props.style.backgroundColor).toBe(THEMES[id].colors.background);
    expect(spinners(tree)[0].props.color).toBe(THEMES[id].colors.primary);
    expect(view(tree).props.accessibilityLabel).toBe('Roll For Game is loading');
  });

  it('matches the native splash, without a spinner, until the theme is known', async () => {
    await act(() => {
      useThemeStore.setState({ choice: DEFAULT_THEME_CHOICE });
    });
    const tree = await render(<StartupView themeReady={false} />);
    expect(spinners(tree)).toHaveLength(0);
    expect(view(tree).props.style.backgroundColor).toBe(appConfig.expo.splash.backgroundColor);
    const file = (path: string) => readFileSync(join(__dirname, '..', path));
    expect(file('assets/loading/Midnight.png').equals(file(appConfig.expo.splash.image))).toBe(true);
  });
});

describe('first screen', () => {
  const actions = { onSubmit: () => {}, onAddYourself: () => {} };
  it.each(THEME_IDS)('shows the same %s logo as the loading screen', async (id) => {
    await act(() => {
      useThemeStore.setState({ choice: id });
    });
    const tree = await render(<InlineSetup {...actions} />);
    expect(art(tree)).toBe(LOADING_ART[id]);
  });
});
