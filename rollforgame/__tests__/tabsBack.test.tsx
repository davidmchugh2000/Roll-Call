import React from 'react';
import { Text } from 'react-native';
import { ExpoRoot, router } from 'expo-router';
import { inMemoryContext } from 'expo-router/build/testing-library/context-stubs';
import TabLayout from '@/app/(tabs)/_layout';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

// react-test-renderer comes with jest-expo and has no bundled types.
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => { unmount(): void };
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The path on screen, from the router's own state. */
const path = () => require('expo-router/build/global-state/router-store').store.getRouteInfo().pathname;
const screen = (name: string) => () => <Text>{name}</Text>;

/** Android's Back button asks the router to go back, and leaves the app when it can't. */
describe('Back on the tabs', () => {
  let tree: { unmount(): void };
  const open = (at: string) =>
    act(async () => {
      tree = create(
        <ExpoRoot
          location={new URL(at, 'http://localhost')}
          context={inMemoryContext({
            '(tabs)/_layout': TabLayout,
            '(tabs)/search': screen('search'),
            '(tabs)/index': screen('roll'),
            '(tabs)/collection': screen('collection'),
            '(tabs)/friends': screen('friends'),
            '(tabs)/settings': screen('settings'),
          })}
        />
      );
    });
  afterEach(() => act(() => tree.unmount()));

  it('leaves the app from Roll', async () => {
    await open('/');
    expect(path()).toBe('/');
    expect(router.canGoBack()).toBe(false);
  });

  it.each(['/search', '/collection', '/friends', '/settings'])('goes from %s to Roll, then leaves the app', async (tab) => {
    await open('/');
    await act(async () => router.navigate('/friends'));
    await act(async () => router.navigate(tab as '/search'));
    expect(path()).toBe(tab);
    await act(async () => router.back());
    expect(path()).toBe('/');
    expect(router.canGoBack()).toBe(false);
  });
});
