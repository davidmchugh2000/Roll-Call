import React from 'react';
import { StyleSheet } from 'react-native';
import { Chip } from '@/components/Chip';
import { useThemeStore } from '@/stores/themeStore';
import { THEME_IDS, THEMES, complexityColor } from '@/theme/themes';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

const { act, create } = require('react-test-renderer');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe.each(THEME_IDS)('%s complexity dot', (id) => {
  const dot = (selected: boolean) => {
    let tree: any;
    act(() => {
      useThemeStore.setState({ choice: id });
      tree = create(<Chip label="Medium" selected={selected} dotColor={complexityColor(THEMES[id], 'Medium')} onPress={() => {}} />);
    });
    return StyleSheet.flatten(tree.root.findAll((n: any) => n.type === 'View' && n.props.testID === 'chip-dot')[0].props.style);
  };

  it('has a ring in the label color on a selected chip, and takes the same room', () => {
    const [on, off] = [dot(true), dot(false)];
    // onPrimary on primary is at least 4.5:1 in every theme (themes.test.ts).
    expect(on.borderColor).toBe(THEMES[id].colors.onPrimary);
    expect(on.borderWidth).toBe(2);
    expect(on.width + 2 * on.margin).toBe(off.width);
    expect(off.borderWidth).toBeUndefined();
  });
});
