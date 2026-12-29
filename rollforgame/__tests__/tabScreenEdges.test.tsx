import React from 'react';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
// Pads each edge asked for by the window's inset, as the native view does
// wherever it sits on screen.
let mockBottom = 0;
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  const { createElement } = jest.requireActual('react');
  return {
    SafeAreaView: ({ children, edges = ['top', 'right', 'bottom', 'left'] }: any) =>
      createElement(View, { testID: 'safe', padBottom: edges.includes('bottom') ? mockBottom : 0 }, children),
    SafeAreaProvider: View,
  };
});
jest.mock('@miblanchard/react-native-slider', () => ({ Slider: () => null }));
jest.mock('expo-haptics', () => ({ impactAsync: jest.fn(() => Promise.resolve()), ImpactFeedbackStyle: { Medium: 'medium' } }));

type Node = { props: Record<string, any> };
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => { root: { findAll(test: (n: Node) => boolean): Node[] }; unmount(): void };
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const screens = {
  Roll: () => require('@/app/(tabs)/index').default,
  Collection: () => require('@/app/(tabs)/collection').default,
  Friends: () => require('@/app/(tabs)/friends').default,
  Settings: () => require('@/app/(tabs)/settings').default,
};

describe.each(Object.entries(screens))('%s tab', (_name, load) => {
  it.each([0, 24, 48, 34])('leaves a %i bottom inset to the tab bar', async (bottom) => {
    mockBottom = bottom;
    const Screen = load() as React.ComponentType;
    let tree!: ReturnType<typeof create>;
    await act(async () => {
      tree = create(<Screen />);
    });
    const safe = tree.root.findAll((n) => n.props.testID === 'safe' && 'padBottom' in n.props);
    expect(safe.length).toBeGreaterThan(0);
    expect(safe.map((n) => n.props.padBottom)).toEqual(safe.map(() => 0));
    await act(() => tree.unmount());
  });
});
