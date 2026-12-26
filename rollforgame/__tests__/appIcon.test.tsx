import React from 'react';
import { existsSync } from 'fs';
import { join } from 'path';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { THEME_IDS } from '@/theme/themes';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

// A stand-in for the iPhone: holds the current icon and records each change.
const mockPhone = {
  supportsAlternateIcons: true,
  icon: null as string | null,
  changes: [] as (string | null)[],
  fail: false,
  failAfterChange: false,
  getAppIconName: () => mockPhone.icon,
  setAlternateAppIcon: async (name: string | null) => {
    if (mockPhone.fail) throw new Error('no');
    await Promise.resolve();
    mockPhone.icon = name;
    mockPhone.changes.push(name);
    if (mockPhone.failAfterChange) throw new Error('no');
    return name;
  },
};
let mockInstalled = true;
jest.mock('expo-modules-core', () => {
  const actual = jest.requireActual('expo-modules-core');
  return {
    ...actual,
    requireOptionalNativeModule: (name: string) =>
      name === 'ExpoAlternateAppIcons' ? (mockInstalled ? mockPhone : null) : actual.requireOptionalNativeModule(name),
  };
});

type Node = { props: Record<string, any> };
const { act, create } = require('react-test-renderer');
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { AppearancePicker } = require('@/components/AppearancePicker') as typeof import('@/components/AppearancePicker');
const { applyAppIcon, themeIcon } = require('@/services/appIcon') as typeof import('@/services/appIcon');
const { useSettingsStore } = require('@/stores/settingsStore') as typeof import('@/stores/settingsStore');
const { useThemeStore } = require('@/stores/themeStore') as typeof import('@/stores/themeStore');
const { deleteAllMyData } = require('@/stores/deleteAllData') as typeof import('@/stores/deleteAllData');

let tree: any = null;
const byLabel = (label: string): Node[] =>
  tree.root.findAll((n: Node) => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function');
const press = (label: string) => act(async () => byLabel(label)[0].props.onPress());
const SWITCH = 'Match app icon to theme';

beforeEach(async () => {
  await AsyncStorage.clear();
  Object.assign(mockPhone, { supportsAlternateIcons: true, icon: null, changes: [], fail: false, failAfterChange: false });
  useSettingsStore.setState({ matchAppIcon: false });
  useThemeStore.setState({ choice: 'midnight' });
  await act(async () => {
    tree = create(<AppearancePicker />);
  });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.restoreAllMocks();
});

describe('Match app icon to theme', () => {
  it('is off by default, and picking a theme leaves the icon alone', async () => {
    expect(useSettingsStore.getInitialState().matchAppIcon).toBe(false);
    await press('Tabletop theme');
    expect(mockPhone.changes).toEqual([]);
  });

  it('switching on applies the current theme, then follows each pick', async () => {
    await press('Tabletop theme');
    await press(SWITCH);
    await press('Dungeon theme');
    expect(mockPhone.changes).toEqual(['Tabletop', 'Dungeon']);
  });

  it('keeps the regular icon for Midnight, the default theme', async () => {
    await press(SWITCH);
    expect(mockPhone.changes).toEqual([]);
    await press('Dungeon theme');
    await press('Midnight theme');
    expect(mockPhone.changes).toEqual(['Dungeon', null]);
  });

  it('switching off, or picking Match system, restores the regular icon with null', async () => {
    await press('Daylight theme');
    await press(SWITCH);
    await press('Match system theme');
    expect(mockPhone.icon).toBeNull();
    await press('Meeple Pop theme');
    expect(mockPhone.icon).toBe('Pop');
    await press(SWITCH);
    expect(mockPhone.changes).toEqual(['Daylight', null, 'Pop', null]);
  });

  it('does not set an icon that is already showing', async () => {
    await press('Dungeon theme');
    await press(SWITCH);
    await press('Dungeon theme');
    expect(mockPhone.changes).toEqual(['Dungeon']);
  });

  it('stays on when iOS reports an error but the icon did change', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    await press('Dungeon theme');
    mockPhone.failAfterChange = true;
    await press(SWITCH);
    expect(useSettingsStore.getState().matchAppIcon).toBe(true);
    expect(alert).not.toHaveBeenCalled();
  });

  it('switches back off and says so when iOS refuses', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    await press('Dungeon theme');
    mockPhone.fail = true;
    await press(SWITCH);
    expect(useSettingsStore.getState().matchAppIcon).toBe(false);
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it('says so when iOS refuses the icon for a picked theme', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    await press(SWITCH);
    mockPhone.fail = true;
    await press('Dungeon theme');
    expect(useThemeStore.getState().choice).toBe('dungeon');
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it('is saved and loaded', async () => {
    await press(SWITCH);
    await act(async () => {
      useSettingsStore.setState({ matchAppIcon: false });
      await useSettingsStore.getState().loadSettings();
    });
    expect(useSettingsStore.getState().matchAppIcon).toBe(true);
  });

  it('Delete all my data restores the regular icon and the default', async () => {
    await press('Dungeon theme');
    await press(SWITCH);
    expect(mockPhone.icon).toBe('Dungeon');
    await act(async () => {
      await deleteAllMyData();
      await applyAppIcon(null);
    });
    expect(mockPhone.icon).toBeNull();
    expect(useSettingsStore.getState().matchAppIcon).toBe(false);
  });

  it('is hidden when the phone can not change icons', async () => {
    mockPhone.supportsAlternateIcons = false;
    await act(async () => tree.update(<AppearancePicker key="again" />));
    expect(byLabel(SWITCH)).toHaveLength(0);
  });
});

describe('applyAppIcon', () => {
  it('ends on the last of several quick requests', async () => {
    await Promise.all([applyAppIcon('Tabletop'), applyAppIcon('Pop'), applyAppIcon('Dungeon')]);
    expect(mockPhone.changes).toEqual(['Dungeon']);
  });

  it('does nothing in a build without the native module', () => {
    mockInstalled = false;
    jest.isolateModules(() => {
      const service = require('@/services/appIcon') as typeof import('@/services/appIcon');
      expect(service.canChangeAppIcon()).toBe(false);
    });
    mockInstalled = true;
  });
});

describe('icon files', () => {
  it('has an image, and a name in the build plugin, for every theme but Midnight', () => {
    const { THEME_ICONS } = require('../plugins/withThemeIcons');
    expect(themeIcon('midnight')).toBeNull();
    const names = THEME_IDS.map((id) => themeIcon(id)).filter((name) => name !== null);
    expect([...names].sort()).toEqual([...THEME_ICONS].sort());
    for (const name of names) expect(existsSync(join(__dirname, `../assets/theme-icons/${name}.png`))).toBe(true);
  });
});
