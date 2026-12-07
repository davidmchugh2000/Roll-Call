import React from 'react';
import { AccessibilityInfo, Animated } from 'react-native';
import { Skeleton, SkeletonBlock } from '@/components/Skeleton';
import { THEMES } from '@/theme/themes';
import { useThemeStore } from '@/stores/themeStore';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

type ReactTestInstance = { type: unknown; props: Record<string, any> };
type ReactTestRenderer = { root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] }; unmount(): void };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => ReactTestRenderer;
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function render(reduceMotion: boolean) {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(reduceMotion);
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      <Skeleton label="Loading things">
        <SkeletonBlock width={80} height={12} />
      </Skeleton>
    );
  });
  await act(async () => {}); // let the Reduce Motion answer land
  return tree;
}

afterEach(() => jest.restoreAllMocks());
const opacityOf = (tree: ReactTestRenderer) => {
  const block = tree.root.findAll((n) => n.props.testID === 'skeleton-block')[0];
  return Object.assign({}, ...[block.props.style].flat(Infinity).filter(Boolean)).opacity;
};

describe('Skeleton (P6)', () => {
  it('is one labelled busy element with theme-colored blocks', async () => {
    useThemeStore.setState({ choice: 'tabletop' });
    const tree = await render(false);
    const group = tree.root.findAll((n) => n.props.accessibilityLabel === 'Loading things' && n.props.accessible)[0];
    expect(group.props.accessibilityState).toEqual({ busy: true });
    const block = tree.root.findAll((n) => n.props.testID === 'skeleton-block')[0];
    const style = Object.assign({}, ...[block.props.style].flat(Infinity).filter(Boolean));
    expect(style.backgroundColor).toBe(THEMES.tabletop.colors.surfaceAlt);
    await act(() => tree.unmount());
  });

  it('pulses normally, and stays still with Reduce Motion on', async () => {
    const loop = jest.spyOn(Animated, 'loop');
    const moving = await render(false);
    expect(loop).toHaveBeenCalled();
    expect(opacityOf(moving)).toBeDefined();
    await act(() => moving.unmount());

    const still = await render(true);
    expect(opacityOf(still)).toBeUndefined();
    await act(() => still.unmount());
  });
});
