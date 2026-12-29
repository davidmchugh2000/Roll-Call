import { readFileSync, readdirSync } from 'fs';
import { join } from 'path';
// @ts-expect-error react-test-renderer ships without types and @types isn't installed
import { act, create } from 'react-test-renderer';
import { DiceIcon } from '@/components/DiceIcon';
import { THEMES, THEME_IDS } from '@/theme/themes';

type ReactTestRenderer = { root: any; toJSON: () => unknown };

const mockScreens: Record<string, any> = {};
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('expo-router', () => {
  const Tabs = ({ children }: { children: unknown }) => children;
  Tabs.Screen = ({ name, options }: { name: string; options: unknown }) => {
    mockScreens[name] = options;
    return null;
  };
  return { Tabs };
});

import TabLayout from '@/app/(tabs)/_layout';

function draw(el: React.ReactElement): ReactTestRenderer {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(el);
  });
  return tree;
}

const ROOT = join(__dirname, '..');
function sources(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    return e.isDirectory() ? sources(path) : /\.tsx?$/.test(e.name) ? [path] : [];
  });
}

describe('dice icon', () => {
  it('draws the Roll tab as a vector in the tab tint, filled only when selected', () => {
    draw(<TabLayout />);
    const icon = mockScreens.index.tabBarIcon;
    for (const id of THEME_IDS) {
      const { tabActive, textMuted } = THEMES[id].colors;
      const on = draw(icon({ focused: true, color: tabActive, size: 25 })).root.findByType(DiceIcon);
      expect(on.props).toMatchObject({ outline: false, color: tabActive, size: 25 });
      const off = draw(icon({ focused: false, color: textMuted, size: 25 })).root.findByType(DiceIcon);
      expect(off.props).toMatchObject({ outline: true, color: textMuted, size: 25 });
    }
  });

  it('uses no text, so no font can turn it into a "?"', () => {
    for (const outline of [true, false]) {
      const json = JSON.stringify(draw(<DiceIcon size={24} color="#123456" outline={outline} />).toJSON());
      expect(json).toContain('RNSVGPath');
      expect(json).not.toContain('"type":"Text"');
    }
  });

  it('leaves no die or phone emoji in the app', () => {
    const files = [...sources('app'), ...sources('components')];
    expect(files.length).toBeGreaterThan(20);
    expect(files.filter((f) => /[🎲📱]/u.test(readFileSync(join(ROOT, f), 'utf8')))).toEqual([]);
  });
});
