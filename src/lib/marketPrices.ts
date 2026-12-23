import { named } from './names';
import type { Tables } from '@/integrations/supabase/types';

/** A wholesale (mandi) price observation as displayed in the Market page. */
export interface MarketPrice {
  commodity: string;
  variety: string;
  market: string;
  state: string;
  district: string;
  min_price: number;
  max_price: number;
  modal_price: number;
  date: string;
}

/** Select values that mean "do not filter". */
export const ALL_COMMODITIES = 'all_commodities';
export const ALL_STATES = 'all_states';

const QUINTALS: Record<string, number> = { quintal: 1, kg: 0.01, tonne: 10, tonnes: 10 };

/** Convert a `market_data` row into the shape used by the UI, where every price is per quintal. */
export function toMarketPrice(row: Omit<Tables<'market_data'>, 'grade'>): MarketPrice {
  const perQuintal = (price: number) => Math.round((Number(price) / (QUINTALS[row.unit?.toLowerCase() ?? ''] ?? 1)) * 100) / 100;
  const modal = perQuintal(row.modal_price ?? row.price_per_unit);
  return {
    commodity: row.crop_name,
    variety: row.variety ?? '',
    market: row.market_location ?? '',
    state: row.state ?? '',
    district: row.district ?? '',
    min_price: row.min_price == null ? modal : perQuintal(row.min_price),
    max_price: row.max_price == null ? modal : perQuintal(row.max_price),
    modal_price: modal,
    date: row.price_date,
  };
}

export interface MarketFilters {
  search?: string;
  commodity?: string | null;
  state?: string | null;
}

export function filterMarketPrices(prices: MarketPrice[], filters: MarketFilters): MarketPrice[] {
  const search = filters.search?.trim().toLowerCase() ?? '';
  const commodity = filters.commodity && filters.commodity !== ALL_COMMODITIES ? filters.commodity : null;
  const state = filters.state && filters.state !== ALL_STATES ? filters.state : null;

  return prices.filter((p) => {
    if (search && !`${p.commodity} ${named(p.commodity)}`.toLowerCase().includes(search) && !p.market.toLowerCase().includes(search)) {
      return false;
    }
    if (commodity && p.commodity !== commodity) return false;
    if (state && p.state !== state) return false;
    return true;
  });
}

function average(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, v) => sum + v, 0) / values.length;
}

export interface BoardRow {
  commodity: string;
  /** Latest price date for this commodity */
  date: string;
  min: number;
  modal: number;
  max: number;
  /** Average modal price per day, oldest first, up to `days` points */
  series: number[];
  /** Change of the latest day's average versus the day before, in percent */
  changePercent: number | null;
  /** True when the farm grows this crop */
  pinned: boolean;
  markets: number;
}

/** What a crop is called when it is sold: rice leaves the farm as paddy. */
const SOLD_AS: Record<string, string[]> = { rice: ['paddy', 'rice'], corn: ['maize'] };

const namesSold = (crops: string[]) =>
  new Set(crops.map((crop) => crop.trim().toLowerCase()).flatMap((crop) => SOLD_AS[crop] ?? [crop]));

const pinnedFirst = (a: BoardRow, b: BoardRow) => Number(b.pinned) - Number(a.pinned) || a.commodity.localeCompare(b.commodity);

/** A row of mandi_board(), which sums the prices up in the database. */
export interface BoardSource {
  crop_name: string;
  price_date: string;
  min_price: number;
  modal_price: number;
  max_price: number;
  markets: number;
  series: number[];
}

/** The price board as the database worked it out, with the crops the farm grows first. */
export function boardRows(rows: BoardSource[], grown: string[] = []): BoardRow[] {
  const pin = namesSold(grown);
  return rows
    .map((row) => {
      const series = row.series.map(Number);
      const before = series.at(-2);
      const last = Number(row.modal_price);
      return {
        commodity: row.crop_name,
        date: row.price_date,
        min: Number(row.min_price),
        modal: last,
        max: Number(row.max_price),
        series,
        changePercent: before ? ((last - before) / before) * 100 : null,
        pinned: pin.has(row.crop_name.toLowerCase()),
        markets: row.markets,
      };
    })
    .sort(pinnedFirst);
}

/** A few prices for the Today page: the farm's own crops, then what is sold in most markets. */
export const pricesForToday = (rows: BoardRow[], limit = 4): BoardRow[] =>
  [...rows].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.markets - a.markets || a.commodity.localeCompare(b.commodity)).slice(0, limit);

export function filterBoard(rows: BoardRow[], filters: Pick<MarketFilters, 'search' | 'commodity'>): BoardRow[] {
  const search = filters.search?.trim().toLowerCase() ?? '';
  const commodity = filters.commodity && filters.commodity !== ALL_COMMODITIES ? filters.commodity : null;
  return rows.filter((row) => (!commodity || row.commodity === commodity) && (!search || `${row.commodity} ${named(row.commodity)}`.toLowerCase().includes(search)));
}

/**
 * One row per commodity for the price board: the latest day's min / modal / max
 * (averaged over markets), a short trend, and the change since the previous day.
 * Crops in `pinned` (matched case-insensitively) come first, then alphabetical.
 */
export function priceBoard(prices: MarketPrice[], pinned: string[] = [], days = 7): BoardRow[] {
  const pin = namesSold(pinned);
  const by = new Map<string, MarketPrice[]>();
  for (const p of prices) by.set(p.commodity, [...(by.get(p.commodity) ?? []), p]);

  const rows: BoardRow[] = [];
  for (const [commodity, items] of by) {
    const dates = Array.from(new Set(items.map((i) => i.date))).sort();
    const latest = dates[dates.length - 1];
    const today = items.filter((i) => i.date === latest);
    const series = dates.slice(-days).map((d) => average(items.filter((i) => i.date === d).map((i) => i.modal_price)));
    const prev = series.length > 1 ? series[series.length - 2] : null;
    const last = series[series.length - 1];
    rows.push({
      commodity,
      date: latest,
      min: average(today.map((i) => i.min_price)),
      modal: last,
      max: average(today.map((i) => i.max_price)),
      series,
      changePercent: prev && prev > 0 ? ((last - prev) / prev) * 100 : null,
      pinned: pin.has(commodity.toLowerCase()),
      markets: new Set(today.map((i) => i.market)).size,
    });
  }
  return rows.sort(pinnedFirst);
}

/** SVG polyline points for a sparkline of `values` in a `w` x `h` box. */
export function sparklinePoints(values: number[], w = 96, h = 28, pad = 3): string {
  if (values.length === 0) return '';
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const step = values.length > 1 ? (w - 2 * pad) / (values.length - 1) : 0;
  return values
    .map((v, i) => {
      const x = values.length > 1 ? pad + i * step : w / 2;
      const y = hi === lo ? h / 2 : h - pad - ((v - lo) / span) * (h - 2 * pad);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}
