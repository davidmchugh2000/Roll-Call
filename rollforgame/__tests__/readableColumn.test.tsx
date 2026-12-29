import React from 'react';
import { Text } from 'react-native';
import { COLUMN_WIDTH, readableColumn } from '@/components/Themed';
import SettingsScreen from '@/app/(tabs)/settings';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('@miblanchard/react-native-slider', () => ({ Slider: () => null }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1' } } }));

const { act, create } = require('react-test-renderer');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('is wider than any phone, so it only changes tablets', () => {
  expect(COLUMN_WIDTH).toBeGreaterThan(480);
  expect(readableColumn).toEqual({ width: '100%', maxWidth: COLUMN_WIDTH, alignSelf: 'center' });
});

it('holds the content of a tab', async () => {
  let tree: any;
  await act(async () => {
    tree = create(<SettingsScreen />);
  });
  const scroll = tree.root.findAll((n: any) => n.props.contentContainerStyle && n.findAllByType(Text).length > 0)[0];
  expect(scroll.props.contentContainerStyle).toMatchObject(readableColumn);
});
