import React from 'react';
import { Platform } from 'react-native';
import TabLayout from '@/app/(tabs)/_layout';
import { useThemeStore } from '@/stores/themeStore';
import { THEMES } from '@/theme/themes';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
let mockBottom = 0;
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, left: 0, bottom: mockBottom }),
}));
let mockOptions: Record<string, any> = {};
jest.mock('expo-router', () => {
  const Tabs = ({ screenOptions }: { screenOptions: Record<string, any> }) => {
    mockOptions = screenOptions;
    return null;
  };
  Tabs.Screen = () => null;
  return { Tabs };
});

// react-test-renderer comes with jest-expo and has no bundled types.
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => { unmount(): void };
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const os = Platform.OS;
afterEach(() => {
  (Platform as { OS: string }).OS = os;
});

async function optionsOn(platform: string, bottom: number) {
  (Platform as { OS: string }).OS = platform;
  mockBottom = bottom;
  let tree!: { unmount(): void };
  await act(async () => {
    tree = create(<TabLayout />);
  });
  await act(() => tree.unmount());
  return mockOptions;
}

// The border of the theme on screen, which the bar's height includes.
const border = () => mockOptions.tabBarStyle.borderTopWidth as number;

describe('Tab bar', () => {
  it.each([0, 24, 48, 34])('on Android leaves room for the labels above a %i inset', async (bottom) => {
    const { tabBarStyle } = await optionsOn('android', bottom);
    // Padding, icon, a 16 high label and padding, between the border and the inset.
    expect(tabBarStyle.height - border() - bottom).toBeGreaterThanOrEqual(5 + 28 + 16 + 5);
  });

  it('counts a thick theme border', async () => {
    useThemeStore.setState({ choice: 'pop' });
    const { tabBarStyle } = await optionsOn('android', 48);
    expect(border()).toBe(THEMES.pop.shape.borderWidth);
    expect(tabBarStyle.height).toBe(54 + THEMES.pop.shape.borderWidth + 48);
  });

  it('does not let large text cut the labels short', async () => {
    expect((await optionsOn('android', 24)).tabBarAllowFontScaling).toBe(false);
  });

  it('keeps the navigator height on an iPhone', async () => {
    const { tabBarStyle } = await optionsOn('ios', 34);
    expect(tabBarStyle).not.toHaveProperty('height');
  });
});
