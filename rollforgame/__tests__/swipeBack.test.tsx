import React from 'react';
import RootLayout from '@/app/_layout';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('../global.css', () => ({}));
jest.mock('expo-font', () => ({ ...jest.requireActual('expo-font'), useFonts: () => [true, null] }));

type Options = { presentation?: string; gestureEnabled?: boolean; gestureDirection?: string };
const mockScreens: Record<string, Options> = {};
jest.mock('expo-router', () => {
  const { Children } = jest.requireActual('react');
  const Stack = ({ children, screenOptions }: any) => {
    Children.forEach(children, (child: any) => {
      mockScreens[child.props.name] = { ...screenOptions, ...child.props.options };
    });
    return null;
  };
  Stack.Screen = () => null;
  return { Stack };
});

// react-test-renderer comes with jest-expo and has no bundled types.
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => { unmount(): void };
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/**
 * iOS only offers the swipe from the left edge on a pushed ("card") screen.
 * A modal can only be dragged down, so making one of these a modal, or
 * turning its gesture off, breaks swipe to go back.
 */
describe('swipe from the edge to go back', () => {
  let tree: { unmount(): void };
  beforeAll(async () => {
    await act(async () => {
      tree = create(<RootLayout />);
    });
    // Let the startup gate finish loading saved data.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
  });
  afterAll(() => act(() => tree.unmount()));

  it.each(['game/[id]', 'friend/[name]', 'wishlist'])('%s is a pushed screen with the gesture on', (name) => {
    const options = mockScreens[name];
    expect(options).toBeDefined();
    expect(options.presentation ?? 'card').toBe('card');
    expect(options.gestureEnabled ?? true).toBe(true);
    expect(options.gestureDirection ?? 'horizontal').toBe('horizontal');
  });
});
