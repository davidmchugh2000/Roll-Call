import React from 'react';
import { DealsSection } from '@/components/DealsSection';
import { bestDeals, dealPrice, deviceRegion, getPrices, parsePriceResponse, PricesError, regionForCountry, type DealPriceMode, type PriceInfo } from '@/services/prices';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PRICE_MEMORY_KEY, resetPriceMemoryCache, variantKey } from '@/services/priceMemory';
import { useSettingsStore } from '@/stores/settingsStore';
import { rawPrices } from './helpers/pricesFixture';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('@/services/prices', () => {
  const actual = jest.requireActual('@/services/prices');
  return { ...actual, getPrices: jest.fn(), deviceRegion: jest.fn(actual.deviceRegion) };
});
const getPricesMock = getPrices as jest.MockedFunction<typeof getPrices>;
const deviceRegionMock = deviceRegion as jest.MockedFunction<typeof deviceRegion>;

// react-test-renderer comes with jest-expo and has no bundled types.
type ReactTestInstance = { props: Record<string, any>; children: (ReactTestInstance | string)[] };
type ReactTestRenderer = {
  root: { findAll(test: (n: ReactTestInstance) => boolean): ReactTestInstance[] };
  toJSON(): unknown;
};
const { act, create } = require('react-test-renderer') as {
  act: (fn: () => Promise<void> | void) => Promise<void>;
  create: (el: React.ReactElement) => ReactTestRenderer;
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const info = parsePriceResponse(rawPrices, '13');
const empty: PriceInfo = { ...info, items: [] };
const HOUR = 60 * 60 * 1000;

/** All text on screen, joined. */
function textOf(tree: ReactTestRenderer): string {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (typeof n === 'string') out.push(n);
    else if (n && typeof n === 'object' && 'children' in n) ((n as { children: unknown[] | null }).children ?? []).forEach(walk);
  };
  walk(tree.toJSON());
  return out.join('').replace(/\s+/g, ' ');
}

/** Calls onPress of the innermost pressable whose text includes `label`. */
function pressByText(tree: ReactTestRenderer, label: string) {
  const text = (n: ReactTestInstance | string): string =>
    typeof n === 'string' ? n : n.children.map(text).join('');
  const hits = tree.root.findAll((n) => typeof n.props.onPress === 'function' && text(n).includes(label));
  if (!hits.length) throw new Error(`Nothing to press with "${label}"`);
  hits[hits.length - 1].props.onPress();
}

/** Accessibility labels of the deal rows, in order: "store, main, detail, stock". */
function dealLabels(tree: ReactTestRenderer): string[] {
  // One row shows up as a few nested nodes with the same props.
  const rows = tree.root.findAll(
    (n) => n.props.accessibilityRole === 'link' && typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('Store')
  );
  return [...new Set(rows.map((n) => n.props.accessibilityLabel as string))];
}

async function render(): Promise<ReactTestRenderer> {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<DealsSection bggId="13" />);
  });
  return tree;
}

describe('DealsSection states', () => {
  beforeEach(() => getPricesMock.mockReset());

  it('shows placeholder rows while loading (P6)', async () => {
    getPricesMock.mockReturnValue(new Promise(() => undefined));
    const tree = await render();
    const text = textOf(tree);
    expect(text).toContain('Deals');
    expect(text).not.toContain('Retry');
    const skeleton = tree.root.findAll((n) => n.props.testID === 'deals-skeleton' && n.props.accessibilityLabel)[0];
    expect(skeleton.props.accessibilityLabel).toBe('Loading prices');
    expect(tree.root.findAll((n) => (n as { type?: unknown }).type === 'ActivityIndicator')).toHaveLength(0);
  });

  it('shows prices when loaded', async () => {
    getPricesMock.mockResolvedValue({ value: info, savedAt: Date.now(), stale: false });
    const text = textOf(await render());
    expect(text).toContain('$44.99');
    expect(text).not.toContain("couldn't refresh");
    expect(text).not.toContain('No deals found');
  });

  it('shows an error with Retry, and retries', async () => {
    getPricesMock.mockRejectedValueOnce(new PricesError('x', 'network'));
    const tree = await render();
    expect(textOf(tree)).toContain("Couldn't load prices");
    expect(textOf(tree)).toContain('Retry');
    getPricesMock.mockResolvedValueOnce({ value: info, savedAt: Date.now(), stale: false });
    await act(async () => pressByText(tree, 'Retry'));
    expect(textOf(tree)).toContain('$44.99');
  });

  it('says so when the answer was not usable', async () => {
    getPricesMock.mockRejectedValue(new PricesError('x', 'format'));
    expect(textOf(await render())).toContain("didn't give us usable prices");
  });

  it('shows "No deals found in <region>" for an empty result', async () => {
    getPricesMock.mockResolvedValue({ value: empty, savedAt: Date.now(), stale: false });
    expect(textOf(await render())).toMatch(/No deals found in (the US|the UK|Europe|Denmark|Sweden)\./);
  });

  it('shows how old stale prices are', async () => {
    getPricesMock.mockResolvedValue({ value: info, savedAt: Date.now() - 5 * HOUR, stale: true });
    const text = textOf(await render());
    expect(text).toContain("Prices from 5 h ago, couldn't refresh.");
    expect(text).toContain('$44.99');
  });
});

describe('DealsSection logo', () => {
  beforeEach(() => getPricesMock.mockReset());
  const logoImages = (tree: ReactTestRenderer) =>
    tree.root.findAll((n) => typeof n.props.source?.uri === 'string' && n.props.source.uri.includes('logo'));

  it('shows a png logo as an image', async () => {
    getPricesMock.mockResolvedValue({ value: info, savedAt: Date.now(), stale: false });
    const tree = await render();
    expect(logoImages(tree).length).toBeGreaterThan(0);
  });

  it('puts the white logo on a dark patch', async () => {
    getPricesMock.mockResolvedValue({ value: info, savedAt: Date.now(), stale: false });
    const tree = await render();
    const [link] = tree.root.findAll((n) => n.props.accessibilityLabel === `Prices from ${info.sitename}`);
    const [r, g, b] = link.props.style.backgroundColor.slice(1).match(/../g)!.map((h: string) => parseInt(h, 16));
    expect(Math.max(r, g, b)).toBeLessThan(80);
  });

  it('shows the site name as text for an svg logo, which Image cannot draw', async () => {
    const svg = { ...info, logo: 'https://boardgameprices.com/img/logo.svg?v=2', sitename: 'BoardGamePrices' };
    getPricesMock.mockResolvedValue({ value: svg, savedAt: Date.now(), stale: false });
    const tree = await render();
    expect(logoImages(tree)).toHaveLength(0);
    expect(textOf(tree)).toContain('BoardGamePrices');
  });
});

describe('DealsSection price mode', () => {
  beforeEach(() => {
    getPricesMock.mockReset();
    getPricesMock.mockResolvedValue({ value: info, savedAt: Date.now(), stale: false });
  });
  afterEach(() => useSettingsStore.setState({ dealPriceMode: 'withShipping' }));

  /** The deal rows, in order, as "<big number><second line>" (from their "store, main, detail, stock" labels). */
  const rows = (tree: ReactTestRenderer) =>
    dealLabels(tree).map((label) => {
      const [, main, detail] = label.split(', ');
      return `${main}${detail}`;
    });

  // Fixture, US stores in stock: $39.99 + $5.00 = $44.99; $43.99 + $6.90 = $50.89;
  // $39.99 with unknown shipping. Then a CA store and a stock-unknown one.
  // Unknown shipping ranks after the known ones in both modes (H4).
  it('headlines the total with the product + shipping breakdown underneath', async () => {
    useSettingsStore.setState({ dealPriceMode: 'withShipping' });
    expect(rows(await render()).slice(0, 3)).toEqual([
      '$44.99$39.99 + $5.00 shipping',
      '$50.89$43.99 + $6.90 shipping',
      '$39.99+ shipping',
    ]);
  });

  it('headlines the product price with the total underneath', async () => {
    useSettingsStore.setState({ dealPriceMode: 'withoutShipping' });
    expect(rows(await render()).slice(0, 3)).toEqual([
      '$39.99$44.99 incl. shipping',
      '$43.99$50.89 incl. shipping',
      '$39.99shipping unknown',
    ]);
  });

  it('ranks by the chosen price: a cheaper product with dear shipping moves up when shipping is left out', async () => {
    const dear = {
      ...info,
      items: [
        {
          ...info.items[0],
          offers: [
            { ...info.items[0].offers[0], total: 40, product: 30, shipping: 10, link: 'https://boardgameprices.com/item/go?a=1' },
            { ...info.items[0].offers[0], total: 36, product: 35, shipping: 1, link: 'https://boardgameprices.com/item/go?a=2' },
          ],
        },
      ],
    };
    getPricesMock.mockResolvedValue({ value: dear, savedAt: Date.now(), stale: false });
    useSettingsStore.setState({ dealPriceMode: 'withShipping' });
    expect(rows(await render()).map((r) => r.slice(0, 3))).toEqual(['$36', '$40']);
    useSettingsStore.setState({ dealPriceMode: 'withoutShipping' });
    expect(rows(await render()).map((r) => r.slice(0, 3))).toEqual(['$30', '$35']);
  });

  it('switches when the setting changes', async () => {
    const tree = await render();
    expect(textOf(tree)).toContain('$39.99 + $5.00 shipping');
    await act(async () => useSettingsStore.setState({ dealPriceMode: 'withoutShipping' }));
    expect(textOf(tree)).toContain('$44.99 incl. shipping');
    expect(textOf(tree)).not.toContain('$39.99 + $5.00 shipping');
  });
});

describe('DealsSection stores abroad', () => {
  const offer = (country: string, total: number, n: number) => ({
    ...info.items[0].offers[0],
    country,
    total,
    product: total,
    shipping: 0,
    link: `https://boardgameprices.com/item/go?n=${n}`,
  });
  const withOffers = (...offers: ReturnType<typeof offer>[]): PriceInfo => ({ ...info, items: [{ ...info.items[0], offers }] });
  const ready = (value: PriceInfo) => getPricesMock.mockResolvedValue({ value, savedAt: Date.now(), stale: false });

  beforeEach(() => {
    getPricesMock.mockReset();
    deviceRegionMock.mockReturnValue(regionForCountry('US'));
    useSettingsStore.setState({ dealsLocalOnly: true, dealPriceMode: 'withShipping' });
  });
  afterEach(() => {
    deviceRegionMock.mockImplementation(jest.requireActual('@/services/prices').deviceRegion);
    useSettingsStore.setState({ dealsLocalOnly: true });
  });

  it('hides stores abroad and offers one small link to show them', async () => {
    ready(info); // 5 US stores and one in CA
    const text = textOf(await render());
    expect(text).not.toContain('Store in Canada');
    expect(text).toContain('Show 1 store abroad');
    expect(text.match(/Show \d+ stores? abroad/g)).toHaveLength(1);
  });

  it('shows them for this view only when the link is pressed, leaving the setting alone', async () => {
    ready(info);
    const tree = await render();
    await act(async () => pressByText(tree, 'Show 1 store abroad'));
    expect(textOf(tree)).toContain('Store in Canada');
    expect(textOf(tree)).not.toContain('stores abroad');
    expect(textOf(tree)).not.toContain('store abroad');
    expect(useSettingsStore.getState().dealsLocalOnly).toBe(true);
    // A fresh view starts local again.
    expect(textOf(await render())).not.toContain('Store in Canada');
  });

  it('counts several stores abroad in the plural', async () => {
    ready(withOffers(offer('US', 40, 1), offer('GB', 30, 2), offer('CA', 35, 3)));
    expect(textOf(await render())).toContain('Show 2 stores abroad');
  });

  it('shows no link when nothing is hidden', async () => {
    ready(withOffers(offer('US', 40, 1), offer('US', 41, 2)));
    expect(textOf(await render())).not.toContain('abroad');
  });

  it('shows stores abroad (after home ones) and no link when the setting is off', async () => {
    useSettingsStore.setState({ dealsLocalOnly: false });
    ready(withOffers(offer('US', 40, 1), offer('CA', 30, 2)));
    const text = textOf(await render());
    expect(text).toContain('Store in Canada');
    expect(text).not.toContain('abroad');
  });

  it('with no store in the country, says so and offers the link', async () => {
    ready(withOffers(offer('GB', 30, 1), offer('CA', 35, 2)));
    const tree = await render();
    expect(textOf(tree)).toContain('No stores in the US have this game');
    expect(textOf(tree)).not.toContain('No deals found');
    expect(dealLabels(tree)).toEqual([]);
    await act(async () => pressByText(tree, 'Show 2 stores abroad'));
    expect(textOf(tree)).not.toContain('No stores in');
    expect(textOf(tree)).toContain('Store in the UK');
    expect(textOf(tree)).toContain('Store in Canada');
  });

  it('keeps "No deals found" without a link when no store anywhere has the game', async () => {
    ready(empty);
    const text = textOf(await render());
    expect(text).toMatch(/No deals found in the US\./);
    expect(text).not.toContain('abroad');
  });

  it('treats other euro countries as local for a euro user', async () => {
    deviceRegionMock.mockReturnValue(regionForCountry('FR'));
    ready(withOffers(offer('DE', 40, 1), offer('NL', 41, 2), offer('US', 30, 3)));
    const text = textOf(await render());
    expect(text).toContain('Store in the Netherlands');
    expect(text).not.toContain('Store in the US');
    expect(text).toContain('Show 1 store abroad');
  });

  it('says Europe for a euro user with no euro store', async () => {
    deviceRegionMock.mockReturnValue(regionForCountry('FR'));
    ready(withOffers(offer('US', 30, 1)));
    expect(textOf(await render())).toContain('No stores in Europe have this game');
  });

  it('follows the setting live', async () => {
    ready(info);
    const tree = await render();
    expect(textOf(tree)).not.toContain('Store in Canada');
    await act(async () => useSettingsStore.setState({ dealsLocalOnly: false }));
    expect(textOf(tree)).toContain('Store in Canada');
    expect(textOf(tree)).not.toContain('abroad');
  });
});

describe('DealsSection store names', () => {
  beforeEach(async () => {
    getPricesMock.mockReset();
    deviceRegionMock.mockReturnValue(regionForCountry('US'));
    // Trees from earlier tests are still mounted and listen to the store.
    await act(async () => useSettingsStore.setState({ dealsLocalOnly: true, dealPriceMode: 'withShipping' }));
  });
  afterEach(() => deviceRegionMock.mockImplementation(jest.requireActual('@/services/prices').deviceRegion));

  it('labels each deal with its store country, as BoardGamePrices sends no store names', async () => {
    getPricesMock.mockResolvedValue({ value: info, savedAt: Date.now(), stale: false });
    const tree = await render();
    const labels = dealLabels(tree);
    expect(labels.length).toBeGreaterThan(0);
    labels.forEach((l) => expect(l.startsWith('Store in the US, ')).toBe(true));
    expect(textOf(tree)).toContain('names the store when you tap a price');
  });

  it('shows the store name when there is one, and drops the tap hint', async () => {
    const named: PriceInfo = {
      ...info,
      items: [{ ...info.items[0], offers: info.items[0].offers.slice(0, 2).map((o, i) => ({ ...o, store: `Shop ${i + 1}` })) }],
    };
    getPricesMock.mockResolvedValue({ value: named, savedAt: Date.now(), stale: false });
    const tree = await render();
    const text = textOf(tree);
    expect(text).toContain('Shop 1');
    expect(text).toContain('Shop 2');
    expect(text).not.toContain('Store in');
    expect(text).not.toContain('names the store');
  });
});

describe('DealsSection price memory (I12)', () => {
  const DAY = 86400000;
  beforeEach(async () => {
    getPricesMock.mockReset();
    await AsyncStorage.clear();
    resetPriceMemoryCache();
    useSettingsStore.setState({ dealPriceMode: 'withShipping', dealsLocalOnly: true });
  });

  const region = deviceRegion();
  // The fixture's top with-shipping deal has unknown shipping, which is not
  // remembered (M21); these tests use the offers with known shipping.
  const known: PriceInfo = { ...info, items: info.items.map((it) => ({ ...it, offers: it.offers.filter((o) => o.shipping !== null) })) };
  // Only stores whose shipping is unknown: with known-shipping offers present,
  // an unknown-shipping one is never the top deal (H4).
  const unknownOnly: PriceInfo = { ...info, items: info.items.map((it) => ({ ...it, offers: it.offers.filter((o) => o.shipping === null) })) };
  const topDeal = () => bestDeals(known, region.languages, 5, region.destination, 'withShipping', true)[0];
  const top = () => dealPrice(topDeal(), 'withShipping');
  const seed = async (
    low: number,
    lowAt: number,
    variant: { mode: DealPriceMode; localOnly: boolean; item?: number } = { mode: 'withShipping', localOnly: true }
  ) => {
    const key = variantKey({ currency: info.currency, destination: region.destination, item: topDeal().itemId, ...variant });
    await AsyncStorage.setItem(
      PRICE_MEMORY_KEY,
      JSON.stringify({ v: 1, games: { '13': { used: lowAt, variants: { [key]: { low, lowAt, high: low, seen: lowAt } } } } })
    );
  };

  it('says nothing the first time, and remembers the top deal', async () => {
    getPricesMock.mockResolvedValue({ value: known, savedAt: Date.now(), stale: false });
    const tree = await render();
    expect(textOf(tree)).not.toContain('↓');
    expect(textOf(tree)).not.toContain("Lowest we've seen");
    const saved = JSON.parse((await AsyncStorage.getItem(PRICE_MEMORY_KEY))!);
    expect(Object.values(saved.games['13'].variants)[0]).toMatchObject({ low: top() });
  });

  it('shows a grey "↓ $10 since ..." line under the top deal after a meaningful drop', async () => {
    await seed(top() + 10, Date.now() - 20 * DAY);
    getPricesMock.mockResolvedValue({ value: known, savedAt: Date.now(), stale: false });
    const text = textOf(await render());
    expect(text).toMatch(/↓ \S*10 since [A-Z][a-z]{2} \d+/);
  });

  it('compares like with like: a memory without shipping is not used with shipping', async () => {
    await seed(top() + 10, Date.now() - 20 * DAY, { mode: 'withoutShipping', localOnly: true });
    getPricesMock.mockResolvedValue({ value: known, savedAt: Date.now(), stale: false });
    expect(textOf(await render())).not.toContain('↓');
  });

  it('a drop under $1 or 3% says nothing', async () => {
    await seed(top() + 0.5, Date.now() - 2 * DAY);
    getPricesMock.mockResolvedValue({ value: known, savedAt: Date.now(), stale: false });
    expect(textOf(await render())).not.toContain('↓');
  });

  it('with shipping, an unknown-shipping top deal is not remembered and says nothing (M21)', async () => {
    await seed(50, Date.now() - 2 * DAY);
    getPricesMock.mockResolvedValue({ value: unknownOnly, savedAt: Date.now(), stale: false });
    const tree = await render();
    expect(textOf(tree)).toContain('+ shipping'); // the top deal's shipping is unknown
    expect(textOf(tree)).not.toContain('↓');
    const saved = JSON.parse((await AsyncStorage.getItem(PRICE_MEMORY_KEY))!);
    expect(Object.values(saved.games['13'].variants)[0]).toMatchObject({ low: 50 });
  });

  it('a lower price for another edition (BoardGamePrices item) is not a drop', async () => {
    await seed(top() + 10, Date.now() - 20 * DAY, { mode: 'withShipping', localOnly: true, item: topDeal().itemId + 1 });
    getPricesMock.mockResolvedValue({ value: known, savedAt: Date.now(), stale: false });
    expect(textOf(await render())).not.toContain('↓');
  });
});
