/** Review B: Deals UI links, attribution and abroad filter. */
import React from 'react';
import { Linking } from 'react-native';
import { DealsSection } from '@/components/DealsSection';
import { getPrices, parsePriceResponse, deviceRegion, regionForCountry } from '@/services/prices';
import { useSettingsStore } from '@/stores/settingsStore';
import { rawPrices } from '../helpers/pricesFixture';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@/services/prices', () => {
  const actual = jest.requireActual('@/services/prices');
  return { ...actual, getPrices: jest.fn(), deviceRegion: jest.fn(() => actual.regionForCountry('US')) };
});
const getPricesMock = getPrices as jest.MockedFunction<typeof getPrices>;
const deviceRegionMock = deviceRegion as jest.MockedFunction<typeof deviceRegion>;

type ReactTestInstance = { props: Record<string, any>; children: (ReactTestInstance | string)[] };
type ReactTestRenderer = { root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] }; toJSON(): unknown };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => ReactTestRenderer;
};
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function textOf(tree: ReactTestRenderer): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (typeof n === 'string') out.push(n);
    else if (Array.isArray(n)) n.forEach(walk);
    else if (n && typeof n === 'object' && 'children' in n) ((n as { children: unknown[] | null }).children ?? []).forEach(walk);
  };
  walk(tree.toJSON());
  return out.join('').replace(/\s+/g, ' ');
}
const pressables = (tree: ReactTestRenderer) => tree.root.findAll((n) => typeof n.props.onPress === 'function');

const info = parsePriceResponse(rawPrices, '13');
let openURL: jest.SpyInstance;

async function render(): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<DealsSection bggId="13" />);
  });
  return tree;
}

beforeEach(() => {
  getPricesMock.mockReset();
  getPricesMock.mockResolvedValue({ value: info, savedAt: Date.now(), stale: false });
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  useSettingsStore.setState({ dealPriceMode: 'withShipping', dealsLocalOnly: true });
});
afterEach(() => openURL.mockRestore());

describe('B DealsSection links and attribution', () => {
  it('a deal row opens the BoardGamePrices go-link exactly as sent, in the system browser', async () => {
    const tree = await render();
    const row = pressables(tree).find((n) => String(n.props.accessibilityLabel ?? '').startsWith('Store in'))!;
    await act(async () => row.props.onPress());
    expect(openURL).toHaveBeenCalledTimes(1);
    const url = openURL.mock.calls[0][0] as string;
    const sent = rawPrices.items!.flatMap((i) => (i.prices ?? []).map((p) => p.link));
    expect(sent).toContain(url);
    expect(url).toMatch(/^https:\/\/boardgameprices\.com\/item\/go\?/);
  });

  it('the logo links to their url and has an accessible name', async () => {
    const tree = await render();
    const logo = pressables(tree).find((n) => n.props.accessibilityLabel === 'Prices from BoardGamePrices.com')!;
    expect(logo).toBeTruthy();
    await act(async () => logo.props.onPress());
    expect(openURL).toHaveBeenCalledWith('https://boardgameprices.com');
    const imgs = tree.root.findAll((n) => n.props.source?.uri === rawPrices.logo);
    expect(imgs.length).toBeGreaterThan(0);
  });

  it('says where prices come from', async () => {
    const text = textOf(await render());
    expect(text).toContain('from BoardGamePrices.com');
    expect(text).toContain('See all prices on BoardGamePrices.com');
  });

  // FAILS: the compliance doc's suggested line includes "we don't earn from
  // them"; the current footer does not say the app earns nothing.
  // Review L12, not fixed yet.
  it.failing("says the app doesn't earn from the links", async () => {
    expect(textOf(await render())).toMatch(/don.t earn/i);
  });

  it('hides stores abroad by default and offers to show them', async () => {
    const tree = await render();
    expect(textOf(tree)).toContain('Show 1 store abroad');
    expect(textOf(tree)).not.toContain('Canada');
  });

  // FAILS: for a shopper outside the 5 supported regions (here Canada, which
  // falls back to US prices) "Only stores in my country" keeps US stores and
  // calls the Canadian one "abroad".
  it('a Canadian shopper does not see the Canadian store hidden as "abroad"', async () => {
    deviceRegionMock.mockReturnValue(regionForCountry('CA'));
    const tree = await render();
    expect(textOf(tree)).not.toContain('Show 1 store abroad');
  });
});
