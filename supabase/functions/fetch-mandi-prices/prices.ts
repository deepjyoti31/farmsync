import { stateOf } from '../_shared/states.ts';

/**
 * "Current Daily Price of Various Commodities from Various Markets (Mandi)" on
 * data.gov.in, collected by Agmarknet. Published under the Government Open Data
 * License India, which asks for the source to be named: the Market page does.
 */
const RESOURCE = '9ef84268-d588-465a-a308-a864a43d0070';
export const SOURCE = 'agmarknet';
export const PAGE = 1000;

export const pageUrl = (apiKey: string, offset: number): string =>
  `https://api.data.gov.in/resource/${RESOURCE}?${new URLSearchParams({ 'api-key': apiKey, format: 'json', offset: String(offset), limit: String(PAGE) })}`;

export interface PriceRow {
  crop_name: string;
  variety: string;
  grade: string;
  state: string;
  district: string;
  market_location: string;
  price_date: string;
  /** In rupees per quintal. */
  price_per_unit: number;
  min_price: number;
  max_price: number;
  modal_price: number;
  unit: 'quintal';
  source: typeof SOURCE;
}

/**
 * Crops under the name this app has for them. The list writes "Paddy(Dhan)
 * (Common)" and "Bajra(Pearl Millet/Cumbu)". The first match counts, so the
 * special comes before the general.
 */
const CROPS: [name: string, written: RegExp][] = [
  ['Paddy', /^paddy/],
  ['Rice', /^rice/],
  ['Wheat', /^wheat(?! atta)/],
  ['Maize', /^maize/],
  ['Millet', /^bajra/],
  ['Sorghum', /^jowar/],
  ['Finger Millet', /^ragi/],
  ['Barley', /^barley/],
  ['Oats', /^oats?\b/],
  ['Chickpea', /^bengal gram ?\(gram\)|^gram raw/],
  ['Pigeon Pea', /^arhar ?\(tur/],
  ['Green Gram', /^green gram ?\(moong\)/],
  ['Black Gram', /^black gram ?\(urd/],
  ['Lentil', /^lentil ?\(masur\)/],
  ['Mustard', /^mustard$/],
  ['Soybean', /^soyabean|^soybean/],
  ['Groundnut', /^groundnut/],
  ['Sunflower', /^sunflower/],
  ['Sesame', /^sesamum/],
  ['Cotton', /^cotton/],
  ['Jute', /^jute/],
  ['Tomato', /^tomato/],
  ['Potato', /^potato/],
  ['Onion', /^onion$/],
  ['Garlic', /^garlic/],
  ['Ginger', /^ginger/],
  ['Turmeric', /^turmeric/],
  ['Carrot', /^carrot/],
  ['Cabbage', /^cabbage/],
  ['Cauliflower', /^cauliflower/],
  ['Broccoli', /^broccoli/],
  ['Spinach', /^spinach/],
  ['Eggplant', /^brinjal/],
  ['Okra', /^bhindi/],
  ['Green Chilli', /^green chilli/],
  ['Dry Chillies', /^dry chillies/],
  ['Peas', /^green peas|^peas wet/],
  ['Cucumber', /^cucumb/],
  ['Pumpkin', /^pumpkin/],
  ['Bottle Gourd', /^bottle gourd/],
  ['Bitter Gourd', /^bitter gourd/],
  ['Radish', /^raddish|^radish/],
  ['Coriander', /^coriander ?\(leaves/],
  ['Lemon', /^lemon|^lime/],
  ['Apple', /^apple/],
  ['Banana', /^banana(?! ?- ?green)/],
  ['Orange', /^orange/],
  ['Mango', /^mango$/],
  ['Grapes', /^grapes/],
  ['Papaya', /^papaya(?! ?\(raw)/],
  ['Pineapple', /^pineapple/],
  ['Pomegranate', /^pomegranate/],
  ['Guava', /^guava/],
  ['Watermelon', /^water ?melon/],
  ['Coconut', /^coconut$/],
  ['Marigold', /^marigold/],
  ['Rose', /^rose/],
  ['Jasmine', /^jasmine/],
];

/** Other names are kept, with a space before the bracket. */
export const cropOf = (commodity: string): string => {
  const written = commodity.trim().replace(/\s+/g, ' ');
  return CROPS.find(([, pattern]) => pattern.test(written.toLowerCase()))?.[0] ?? written.replace(/(\S)\(/g, '$1 (');
};

/** "23/12/2026" or "2026-12-23" as a date for the database, or null when it is neither. */
const dateOf = (text: string): string | null => {
  const [, day, month, year] = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(text) ?? [];
  const date = year ? `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}` : text.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) ? date : null;
};

/**
 * One line of the list, or null when it cannot be used: no price, no date, a
 * place outside India's states. The service spells its columns in more than one
 * way ("min_price", "Min_x0020_Price"), so they are compared without case and separators.
 */
export function priceOf(record: Record<string, unknown>): PriceRow | null {
  const columns = new Map(Object.entries(record).map(([key, value]) => [key.toLowerCase().replace(/_x0020_|[^a-z]/g, ''), String(value ?? '').trim()]));
  const text = (column: string) => columns.get(column) ?? '';
  const state = stateOf(text('state'));
  const date = dateOf(text('arrivaldate'));
  const modal = Number(text('modalprice'));
  if (!state || !date || !text('market') || !text('commodity') || !(modal > 0)) return null;

  // Now and then the lowest is above the highest, or left out.
  const others = [text('minprice'), text('maxprice')].map(Number).filter((price) => price > 0);
  return {
    crop_name: cropOf(text('commodity')),
    variety: text('variety'),
    grade: text('grade'),
    state,
    district: text('district'),
    market_location: text('market'),
    price_date: date,
    price_per_unit: modal,
    min_price: Math.min(modal, ...others),
    max_price: Math.max(modal, ...others),
    modal_price: modal,
    unit: 'quintal',
    source: SOURCE,
  };
}

/** Two lines for the same thing cannot be saved in one go. The later one counts. */
export const withoutRepeats = (rows: PriceRow[]): PriceRow[] => [
  ...new Map(rows.map((row) => [[row.price_date, row.state, row.district, row.market_location, row.crop_name, row.variety, row.grade].join('|'), row])).values(),
];

/** Everything outside this file, so loading can be tested without a server. */
export interface Outside {
  farmStates(): Promise<string[]>;
  /** A page of the list. Null when the service could not answer. */
  page(offset: number): Promise<{ total: number; records: Record<string, unknown>[] } | null>;
  save(rows: PriceRow[]): Promise<void>;
}

/** The whole list takes about 15. A key that is only for trying things out gets 10 lines a page, and would go on for ever. */
const MOST_PAGES = 40;

/** Load the day's prices for the states of the farms. Each page is saved at once, so little is lost when time runs out. */
export async function load(outside: Outside) {
  const states = new Set((await outside.farmStates()).map(stateOf).filter((state) => state !== null));
  const result = { states: [...states].sort(), read: 0, saved: 0, complete: true };
  if (states.size === 0) return result;

  for (let pages = 0; ; pages += 1) {
    const page = pages < MOST_PAGES ? await outside.page(result.read) : null;
    if (!page) {
      result.complete = false;
      break;
    }
    if (page.records.length === 0) break;
    result.read += page.records.length;
    const rows = withoutRepeats(page.records.map(priceOf).filter((row) => row !== null && states.has(row.state)) as PriceRow[]);
    if (rows.length > 0) await outside.save(rows);
    result.saved += rows.length;
    if (page.total > 0 ? result.read >= page.total : page.records.length < PAGE) break;
  }
  return result;
}
