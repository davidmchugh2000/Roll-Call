import { useCallback, useRef } from 'react';
import type { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollView, View } from 'react-native';

/** Space left under the block when it is scrolled in. */
const GAP = 8;

/**
 * Scrolls a ScrollView just enough to show one block in it (the rolled game),
 * and not at all when the block already fits. Spread `scrollProps` on the
 * ScrollView and `blockProps` on the block, whose parent has to start at the
 * top of the content; then call `bringIntoView` when the block has changed.
 */
export function useBringIntoView(reduceMotion: boolean) {
  const scrollRef = useRef<ScrollView>(null);
  const offset = useRef(0);
  const height = useRef(0);
  const block = useRef<{ y: number; height: number } | null>(null);
  const wanted = useRef(false);

  const scroll = useCallback(() => {
    // Not measured yet: onLayout below calls again.
    if (!wanted.current || !block.current || height.current === 0) return;
    wanted.current = false;
    const top = block.current.y;
    const bottom = top + block.current.height;
    if (top >= offset.current && bottom <= offset.current + height.current) return;
    // The end of the block at the bottom of the screen, but never past its top.
    const y = Math.max(0, Math.min(top, bottom + GAP - height.current));
    scrollRef.current?.scrollTo?.({ y, animated: !reduceMotion });
  }, [reduceMotion]);

  const bringIntoView = useCallback(() => {
    wanted.current = true;
    // A block that keeps its place and size gets no onLayout.
    setTimeout(scroll, 100);
  }, [scroll]);

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = e.nativeEvent.contentOffset.y;
  }, []);
  const onScrollLayout = useCallback(
    (e: LayoutChangeEvent) => {
      height.current = e.nativeEvent.layout.height;
      scroll();
    },
    [scroll]
  );
  const onBlockLayout = useCallback(
    (e: LayoutChangeEvent) => {
      block.current = e.nativeEvent.layout;
      scroll();
    },
    [scroll]
  );
  // A block that was taken away and comes back has to be measured again.
  // (Animated views detach and reattach the same node, which changes nothing.)
  const blockNode = useRef<View | null>(null);
  const blockRef = useCallback((node: View | null) => {
    if (!node || node === blockNode.current) return;
    blockNode.current = node;
    block.current = null;
  }, []);

  return {
    bringIntoView,
    scrollProps: { ref: scrollRef, onScroll, scrollEventThrottle: 16, onLayout: onScrollLayout },
    blockProps: { ref: blockRef, onLayout: onBlockLayout },
  };
}
