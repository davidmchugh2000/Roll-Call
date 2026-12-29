import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Linking, Text, TouchableOpacity, View } from 'react-native';
import {
  abroadCount,
  bestDeals,
  countryFlag,
  dealPriceText,
  deviceLocale,
  deviceRegion,
  getPrices,
  isSvgUrl,
  mainItemUrl,
  regionLabel,
  storeLabel,
  PricesError,
  type Deal,
  type DealPriceMode,
  type PriceInfo,
  type PriceItem,
  type StockStatus,
} from '@/services/prices';
import { editionOf, editionPhrase, splitEdition } from '@/services/editionNames';
import { editionLookupKey, editionOptions, findEditions, unexpectedEdition, type EditionOption, type FoundEditions } from '@/services/editions';
import { ownPriceIn, ownPriceOf } from '@/services/ownPrices';
import { formatAge } from '@/services/deviceCache';
import { memoryPrice, priceMemoryText, rememberPrice, shortAmount, shortPrice, type PriceMemoryLine } from '@/services/priceMemory';
import { useOwnPricesStore } from '@/stores/ownPricesStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useAppTheme } from '@/theme/useAppTheme';
import type { ThemeColors } from '@/theme/themes';
import { cardShape } from '@/components/Themed';
import { Chip } from '@/components/Chip';
import { OwnPriceSheet } from '@/components/OwnPriceSheet';
import { EmptyState } from '@/components/EmptyState';
import { DealsSkeleton } from '@/components/Skeleton';

const STOCK_LABEL: Record<StockStatus, { text: string; color: (c: ThemeColors) => string }> = {
  in_stock: { text: 'In stock', color: (c) => c.success },
  preorder: { text: 'Pre-order', color: (c) => c.warning },
  unknown: { text: 'Stock unknown', color: (c) => c.textSecondary },
  out_of_stock: { text: 'Out of stock', color: (c) => c.danger },
};

/** Edition chips shown before "+N more". */
export const MAX_EDITION_CHIPS = 4;

type State =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; info: PriceInfo; savedAt: number; stale: boolean };
const LOADING: State = { status: 'loading' };
const NO_ITEMS: PriceItem[] = [];

function errorMessage(err: unknown): string {
  switch (err instanceof PricesError ? err.kind : 'network') {
    case 'format':
    case 'http':
      return "BoardGamePrices didn't give us usable prices just now. Try again in a bit.";
    case 'invalid':
      return "This game's prices aren't available.";
    default:
      return "Couldn't load prices. Check your connection and try again.";
  }
}

function open(url: string) {
  Linking.openURL(url).catch(() => undefined);
}

const LOGO_BACKING = '#26272E';

/**
 * Cheapest offers for a game from BoardGamePrices.com, with their attribution.
 * With the game's `name`, its other editions (deluxe, anniversary...) show as
 * a row of chips; picking one lists that edition's deals. `offerOwnPrice`
 * (the page offers "Add your price") adds a link to use an edition's price
 * as the user's own.
 */
export function DealsSection({ bggId, name, offerOwnPrice = false }: { bggId: string; name?: string; offerOwnPrice?: boolean }) {
  const region = useMemo(() => deviceRegion(), []);
  const locale = useMemo(() => deviceLocale(), []);
  // What is loaded and picked is kept with the game it is for, so another
  // game never shows it, not even for one render.
  const [loaded, setLoaded] = useState<{ bggId: string; state: State }>({ bggId, state: LOADING });
  const state = loaded.bggId === bggId ? loaded.state : LOADING;
  const [found, setFound] = useState<{ bggId: string; editions: FoundEditions | null } | null>(null);
  const [picked, setPicked] = useState<{ bggId: string; key: string } | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);
  const mode = useSettingsStore((s) => s.dealPriceMode);
  const theme = useAppTheme();
  const localOnly = useSettingsStore((s) => s.dealsLocalOnly);
  // "Show stores abroad" widens this view only; the setting is not touched.
  const [showAbroad, setShowAbroad] = useState(false);

  // Only the latest load counts: a Retry has no cleanup of its own, and its
  // answer must not land on another game.
  const latest = useRef(0);
  const load = useCallback(() => {
    const mine = ++latest.current;
    const setState = (next: State) => {
      if (mine === latest.current) setLoaded({ bggId, state: next });
    };
    setState(LOADING);
    getPrices(bggId, region)
      .then((res) => {
        setState({ status: 'ready', info: res.value, savedAt: res.savedAt, stale: res.stale });
      })
      .catch((err) => {
        setState({ status: 'error', message: errorMessage(err) });
      });
    return () => {
      latest.current++;
    };
  }, [bggId, region]);

  useEffect(() => load(), [load]);
  useEffect(() => {
    setShowAbroad(false);
    setPicked(null);
  }, [bggId]);

  // Where BoardGamePrices doesn't cover the shopper's country these are US
  // prices, and "only my country" would keep only US stores (M13): show all.
  const settingFilter = localOnly && !region.fallback;
  const mainFiltering = settingFilter && !showAbroad;

  // The other editions come after the deals, which don't wait for them.
  const info = state.status === 'ready' ? state.info : null;
  // BGG's own name can come in later, spelled a little differently.
  const lookupKey = useMemo(() => (name ? editionLookupKey(name) : ''), [name]);
  const lookupName = useRef(name);
  lookupName.current = name;
  useEffect(() => {
    const title = lookupName.current;
    if (!info || !lookupKey || !title) return;
    let cancelled = false;
    findEditions(bggId, title, region, info.items.map((it) => it.id), () => cancelled).then((editions) => {
      if (!cancelled) setFound({ bggId, editions });
    });
    return () => {
      cancelled = true;
    };
  }, [bggId, lookupKey, region, info]);
  const extra = found?.bggId === bggId ? found.editions : null;
  const options = useMemo(
    () =>
      info
        ? editionOptions(info, extra?.currency === info.currency ? extra.items : NO_ITEMS, name, region, mode, mainFiltering, settingFilter)
        : [],
    [info, extra, name, region, mode, mainFiltering, settingFilter]
  );
  // The edition picked by hand; null for the page's own, which needs no chips.
  const edition = options.find((o) => !o.isDefault && picked?.bggId === bggId && o.key === picked.key) ?? null;
  // A picked edition goes by the setting alone, with no link to show stores
  // abroad (David, Dec 29).
  const filtering = edition ? settingFilter : mainFiltering;
  const shown = edition?.info ?? info;
  const shownTitle = edition ? undefined : name;

  const deals = useMemo(
    () => (shown ? bestDeals(shown, region.languages, 5, region.destination, mode, filtering, region.country, shownTitle) : []),
    [shown, shownTitle, region, mode, filtering]
  );
  // With only stores abroad, "See all prices" still goes to the page's own edition.
  const allPricesUrl = useMemo(
    () =>
      shown
        ? mainItemUrl(
            shown,
            deals.length ? deals : bestDeals(shown, region.languages, 1, region.destination, mode, false, region.country, shownTitle)
          )
        : '',
    [shown, shownTitle, deals, region, mode]
  );
  const abroad = useMemo(
    () => (shown && filtering && !edition ? abroadCount(shown, region.languages, region.destination, region.country, shownTitle) : 0),
    [shown, shownTitle, region, filtering, edition]
  );
  // Price memory (I12): note the top deal's price, like with like (mode, store
  // filter, region), and get back a "↓ $5 since Tue" / "Lowest we've seen" line.
  const [memoryLine, setMemoryLine] = useState<PriceMemoryLine | null>(null);
  const top = deals[0];
  // Skipped when it can't be compared like with like (out of stock, or
  // unknown shipping in with-shipping mode: M21).
  const topPrice = top ? memoryPrice(top, mode) : null;
  // Each edition (BoardGamePrices item) is remembered on its own, so a switch
  // to a cheaper edition doesn't read as a price drop.
  const topItem = top?.itemId;
  const currency = state.status === 'ready' ? state.info.currency : '';
  // The other editions' prices were looked up on their own.
  const extraSeenAt = top && extra?.items.some((it) => it.id === top.itemId) ? extra.savedAt : null;
  const seenAt = extraSeenAt !== null ? extraSeenAt : state.status === 'ready' ? state.savedAt : 0;
  // A picked edition has its own memory: a game remembers only a few prices,
  // and looking through its editions must not push out the usual one.
  const memoryId = edition ? `${bggId}/${edition.key || 'standard'}` : bggId;
  useEffect(() => {
    setMemoryLine(null);
    if (topPrice === null || !currency) return;
    let cancelled = false;
    rememberPrice(memoryId, { currency, destination: region.destination, mode, localOnly: filtering, item: topItem }, topPrice, seenAt)
      .then((line) => {
        if (!cancelled) setMemoryLine(line);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [memoryId, currency, region, mode, filtering, topPrice, topItem, seenAt]);

  const abroadLink =
    abroad > 0 ? (
      <TouchableOpacity onPress={() => setShowAbroad(true)} accessibilityRole="button" className="py-1">
        <Text className="text-textMuted text-xs">
          Show {abroad} {abroad === 1 ? 'store' : 'stores'} abroad
        </Text>
      </TouchableOpacity>
    ) : null;

  // Without chips to say so: the prices are for another edition than the title.
  const unexpected = info && options.length === 0 && deals.length > 0 ? unexpectedEdition(info, name, region) : null;
  const which = options.length > 0 ? 'this edition' : 'this game';

  return (
    <View className="mb-6">
      <View className="flex-row items-center justify-between mb-2">
        <Text className="text-textSecondary text-sm font-semibold">Deals</Text>
        {state.status === 'ready' ? (
          <TouchableOpacity
            onPress={() => open(state.info.siteUrl)}
            accessibilityRole="link"
            accessibilityLabel={`Prices from ${state.info.sitename}`}
            // Their logo is white lettering, so it sits on a dark patch in every theme.
            className="rounded-lg px-2 py-1"
            style={{ backgroundColor: state.info.logo && !isSvgUrl(state.info.logo) && !logoFailed ? LOGO_BACKING : theme.colors.surfaceAlt }}
          >
            {state.info.logo && !isSvgUrl(state.info.logo) && !logoFailed ? (
              <Image
                source={{ uri: state.info.logo }}
                style={{ width: 120, height: 24 }}
                resizeMode="contain"
                onError={() => setLogoFailed(true)}
              />
            ) : (
              <Text className="text-xs font-bold text-textPrimary">
                {state.info.sitename}
              </Text>
            )}
          </TouchableOpacity>
        ) : null}
      </View>

      {state.status === 'loading' && <DealsSkeleton />}

      {state.status === 'error' && (
        <View className="bg-surface border-border p-4 items-center" style={cardShape(theme)}>
          <Text className="text-textSecondary text-sm text-center">{state.message}</Text>
          <TouchableOpacity
            onPress={load}
            accessibilityRole="button"
            accessibilityLabel="Retry loading prices"
            hitSlop={8}
            className="mt-3 bg-surfaceAlt rounded-full px-4 py-2"
          >
            <Text className="text-link font-semibold text-sm">Retry</Text>
          </TouchableOpacity>
        </View>
      )}

      {state.status === 'ready' && (
        <>
          {options.length > 0 && (
            <EditionChips
              key={bggId}
              options={options}
              selected={edition?.key ?? options[0].key}
              currency={state.info.currency}
              locale={locale}
              onSelect={(key) => setPicked({ bggId, key })}
            />
          )}
          {unexpected && (
            <Text className="text-textMuted text-xs mb-2">These prices are for the {editionPhrase(unexpected.label)}.</Text>
          )}
          {state.stale && (
            <TouchableOpacity onPress={load} className="mb-2" accessibilityRole="button" accessibilityLabel="Prices are out of date. Retry">
              <Text className="text-xs" style={{ color: theme.colors.warning }}>
                Prices from {formatAge(state.savedAt)}, couldn't refresh.{' '}
                <Text className="text-link font-semibold">Retry</Text>
              </Text>
            </TouchableOpacity>
          )}
          {deals.length === 0 ? (
            <View className="bg-surface border-border p-4" style={cardShape(theme)}>
              <EmptyState
                compact
                icon="pricetag-outline"
                message={
                  abroad > 0
                    ? `No stores in ${regionLabel(region)} have ${which}.`
                    : `No deals found ${options.length > 0 ? `for ${which} ` : ''}in ${regionLabel(region)}.`
                }
                action={
                  abroad > 0
                    ? { label: `Show ${abroad} ${abroad === 1 ? 'store' : 'stores'} abroad`, onPress: () => setShowAbroad(true) }
                    : null
                }
              />
            </View>
          ) : (
            deals.map((deal, i) => (
              <View key={deal.link}>
                <DealRow
                  deal={deal}
                  currency={state.info.currency}
                  locale={locale}
                  mode={mode}
                  showEdition={deals.some((d) => d.itemId !== deal.itemId)}
                />
                {i === 0 && memoryLine && (
                  <Text className="text-textMuted text-xs mb-2" style={{ marginTop: -4, paddingHorizontal: 4 }}>
                    {priceMemoryText(memoryLine, state.info.currency, Date.now(), locale)}
                  </Text>
                )}
              </View>
            ))
          )}
          {deals.length > 0 && abroadLink}
          {name && offerOwnPrice && state.info.currency === region.currency && (
            <UsePriceLink key={`use-price-${bggId}`} gameId={bggId} name={name} edition={edition} currency={region.currency} locale={locale} />
          )}

          <TouchableOpacity
            onPress={() => open(allPricesUrl)}
            accessibilityRole="link"
            className="py-2"
          >
            <Text className="text-link text-sm font-semibold">
              See all prices on {state.info.sitename} →
            </Text>
          </TouchableOpacity>
          <Text className="text-textMuted text-xs">
            {region.fallback
              ? `Prices in ${state.info.currency} for shipping to the US, from ${state.info.sitename}, which doesn't cover ${region.country ?? 'your country'} yet, so stores in every country are shown.`
              : `Prices in ${state.info.currency}, shipping to ${regionLabel(region)}, from ${state.info.sitename}.`}
            {deals.some((d) => !d.store) ? ` ${state.info.sitename} names the store when you tap a price.` : ''}
            {' Stores may charge differently at checkout. We don\'t earn anything from these links.'}
          </Text>
        </>
      )}
    </View>
  );
}

/** "Brass: Birmingham (Deluxe)": the item's name, with its edition when the name doesn't say it. */
function dealItemName(deal: Deal): string {
  if (!deal.edition || splitEdition(deal.itemName).label) return deal.itemName;
  const { key, label } = editionOf(deal);
  return key ? `${deal.itemName} (${label})` : deal.itemName;
}

/** One chip per edition with its price here, the page's own first. */
function EditionChips({
  options,
  selected,
  currency,
  locale,
  onSelect,
}: {
  options: EditionOption[];
  selected: string;
  currency: string;
  locale: string;
  onSelect: (key: string) => void;
}) {
  const theme = useAppTheme();
  const [expanded, setExpanded] = useState(false);
  // A picked edition is never hidden (prices can reorder them).
  const all = expanded || options.length <= MAX_EDITION_CHIPS || options.findIndex((o) => o.key === selected) >= MAX_EDITION_CHIPS;
  const hidden = all ? 0 : options.length - MAX_EDITION_CHIPS;
  return (
    // The row gap leaves room for each chip's touch area (CHIP_HIT_SLOP).
    <View className="flex-row flex-wrap items-center mb-3 mt-1" style={{ columnGap: 8, rowGap: 16 }} accessibilityRole="radiogroup">
      {(all ? options : options.slice(0, MAX_EDITION_CHIPS)).map((o) => {
        const price = o.price !== null ? shortPrice(o.price, currency, locale) : o.soldOut ? 'sold out' : o.abroadPrice !== null ? `${shortPrice(o.abroadPrice, currency, locale)} abroad` : '';
        return (
          <Chip
            key={o.key}
            role="radio"
            label={price ? `${o.label} · ${price}` : o.label}
            accessibilityLabel={`${o.label}, ${o.abroadPrice !== null ? `${shortPrice(o.abroadPrice, currency, locale)}, only in stores abroad` : price || 'no price'}`}
            selected={o.key === selected}
            onPress={() => onSelect(o.key)}
            style={{ minHeight: 32 }}
          />
        );
      })}
      {hidden > 0 && (
        <TouchableOpacity
          onPress={() => setExpanded(true)}
          accessibilityRole="button"
          accessibilityLabel={`Show ${hidden} more ${hidden === 1 ? 'edition' : 'editions'}`}
          hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
          style={{ minHeight: 32, minWidth: 44, justifyContent: 'center' }}
        >
          <Text style={{ color: theme.colors.link, fontSize: 13, fontWeight: '600' }}>+{hidden} more</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

/**
 * "Use $176 as your price": for someone who has the picked edition. Opens the
 * price dialog with that amount; Save there sets it. Not shown once it is
 * their price, for a sold-out edition, or for the standard game on the page
 * of an edition, whose price says nothing about this copy.
 */
function UsePriceLink({
  gameId,
  name,
  edition,
  currency,
  locale,
}: {
  gameId: string;
  name: string;
  edition: EditionOption | null;
  currency: string;
  locale: string;
}) {
  const saved = useOwnPricesStore((s) => ownPriceIn(ownPriceOf(s.prices, gameId), currency));
  const [open, setOpen] = useState(false);
  const amount = edition?.price != null && !edition.otherGame ? shortAmount(edition.price) : null;
  return (
    <>
      {amount !== null && amount !== saved && (
        <TouchableOpacity
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}
        >
          <Text className="text-link text-sm font-semibold">Use {shortPrice(amount, currency, locale)} as your price</Text>
        </TouchableOpacity>
      )}
      <OwnPriceSheet visible={open} gameId={gameId} title={name} suggested={amount ?? undefined} onClose={() => setOpen(false)} />
    </>
  );
}

function DealRow({
  deal,
  currency,
  locale,
  mode,
  showEdition,
}: {
  deal: Deal;
  currency: string;
  locale: string;
  mode: DealPriceMode;
  showEdition: boolean;
}) {
  const theme = useAppTheme();
  const stock = STOCK_LABEL[deal.stock];
  const { main, detail } = dealPriceText(deal, mode, currency, locale);
  const flag = countryFlag(deal.country);
  const store = storeLabel(deal);

  return (
    <TouchableOpacity
      onPress={() => open(deal.link)}
      accessibilityRole="link"
      accessibilityLabel={[store, main, detail, stock.text, ...(showEdition ? [dealItemName(deal)] : [])].join(', ')}
      className="flex-row items-center bg-surface px-4 py-3 mb-2 border-border" style={cardShape(theme)}
    >
      <View className="flex-1 pr-3">
        <Text className="text-textPrimary text-sm font-semibold" numberOfLines={1}>
          {flag ? `${flag} ` : ''}
          {store}
        </Text>
        <Text className="text-textMuted text-xs mt-0.5">{detail}</Text>
        {showEdition && (
          <Text className="text-textMuted text-xs mt-0.5" numberOfLines={1}>
            {dealItemName(deal)}
          </Text>
        )}
      </View>
      <View className="items-end">
        <Text className="text-textPrimary text-base font-bold">{main}</Text>
        <Text className="text-xs font-semibold mt-0.5" style={{ color: stock.color(theme.colors) }}>
          {stock.text}
        </Text>
      </View>
    </TouchableOpacity>
  );
}
