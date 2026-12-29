import { create } from 'zustand';
import {
  cleanOwnPrice,
  isPriceId,
  ownPriceOf,
  readOwnPrices,
  saveOwnPrices,
  type OwnPrice,
  type OwnPrices,
} from '@/services/ownPrices';

type OwnPricesState = {
  prices: OwnPrices;
  /** True once the saved prices have been read; until then nothing is written. */
  loaded: boolean;
  /** The last read failed (a storage error). Edits are kept in memory and the read is retried on the next one. */
  loadFailed: boolean;
  loadPrices: () => Promise<void>;
  /** Sets the user's price for a game. Ignored when the amount isn't usable. */
  setPrice: (id: string, amount: number, currency: string) => void;
  /** Removes the user's price for a game. */
  clearPrice: (id: string) => void;
  /**
   * Empties the prices in memory, for a "Delete all my data" (call it before
   * removing OWN_PRICES_KEY). A read under way, or a write not yet started, is dropped, so it
   * can't save the deleted prices back.
   */
  reset: () => void;
};

// The read in flight, shared by startup and edits made before it lands.
let loading: Promise<void> | null = null;
// Bumped by reset: a read or write started before it is ignored.
let generation = 0;
// Edits made before the saved prices were read (null = removed), applied on
// top once they are.
const unsaved = new Map<string, OwnPrice | null>();
// Writes go one after another, so the last edit is the one that stays.
let writing: Promise<void> = Promise.resolve();

function withPrice(prices: OwnPrices, id: string, price: OwnPrice | null): OwnPrices {
  const { [id]: _old, ...rest } = prices;
  return price ? { ...rest, [id]: price } : rest;
}

export const useOwnPricesStore = create<OwnPricesState>((set, get) => {
  const persist = () => {
    const gen = generation;
    writing = writing.then(() => (gen === generation ? saveOwnPrices(get().prices) : undefined));
    return writing;
  };

  const edit = (id: string, price: OwnPrice | null) => {
    set({ prices: withPrice(get().prices, id, price) });
    if (get().loaded) {
      void persist();
    } else {
      // Never write over the saved prices before they are read: loading (or
      // retrying a failed read) applies this edit and saves.
      unsaved.set(id, price);
      // A read already running may fail; then this edit gets a read of its own.
      const joined = loading !== null;
      void get()
        .loadPrices()
        .then(() => (joined && !get().loaded ? get().loadPrices() : undefined));
    }
  };

  return {
    prices: {},
    loaded: false,
    loadFailed: false,

    loadPrices: () => {
      if (get().loaded) return Promise.resolve();
      // One read at a time.
      loading ??= (async () => {
        const gen = generation;
        let saved: OwnPrices;
        try {
          saved = await readOwnPrices();
        } catch (err) {
          console.warn('[ownPrices] could not read your prices; not saving until they can be read:', err);
          if (gen === generation) set({ loadFailed: true });
          return;
        }
        if (gen !== generation) return; // reset meanwhile: the saved prices are being deleted
        let merged = saved;
        for (const [id, price] of unsaved) merged = withPrice(merged, id, price);
        unsaved.clear();
        set({ prices: merged, loaded: true, loadFailed: false });
        if (merged !== saved) await persist();
      })();
      const run = loading;
      void run.finally(() => {
        if (loading === run) loading = null;
      });
      return run;
    },

    setPrice: (id, amount, currency) => {
      const price = cleanOwnPrice({ amount, currency, at: Date.now() });
      if (price && isPriceId(id)) edit(id, price);
    },

    clearPrice: (id) => {
      // Before the read, a price not in memory may still be saved.
      if (!isPriceId(id) || (get().loaded && !ownPriceOf(get().prices, id))) return;
      edit(id, null);
    },

    reset: () => {
      generation++;
      loading = null;
      unsaved.clear();
      set({ prices: {}, loaded: true, loadFailed: false });
    },
  };
});
