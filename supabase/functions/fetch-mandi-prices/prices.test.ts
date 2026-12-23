import { describe, expect, it, vi } from 'vitest';
import { STATE_NAMES, stateOf } from '../_shared/states';
import { cropOf, load, pageUrl, priceOf, withoutRepeats, type Outside } from './prices';

const record = (change: Record<string, unknown> = {}) => ({
  state: 'Assam', district: 'Jorhat', market: 'Jorhat', commodity: 'Paddy(Dhan)(Common)', variety: 'Ranjit', grade: 'FAQ',
  arrival_date: '23/12/2026', min_price: '2100', max_price: '2369', modal_price: '2300', ...change,
});

describe('stateOf', () => {
  it('understands how people and the price list write a state', () => {
    const written = { Assam: ['assam', ' ASSAM ', 'অসম', 'असम'], 'Uttar Pradesh': ['uttar  pradesh', 'U.P.', 'up', 'उत्तर प्रदेश'], Uttarakhand: ['Uttrakhand', 'Uttaranchal'], Chhattisgarh: ['Chattisgarh'], Delhi: ['NCT of Delhi'], Odisha: ['Orissa'], 'West Bengal': ['পশ্চিমবঙ্গ'] };
    for (const [state, ways] of Object.entries(written)) for (const way of ways) expect(stateOf(way), way).toBe(state);
  });
  it('knows every state by its own name, and nothing else', () => {
    for (const name of STATE_NAMES) expect(stateOf(name), name).toBe(name);
    for (const other of ['', null, undefined, 'Lombardia', 'Bangladesh', 'upper farm']) expect(stateOf(other)).toBeNull();
  });
});

describe('cropOf', () => {
  it('uses the names of this app where it has one', () => {
    const names = { 'Paddy(Dhan)(Common)': 'Paddy', 'Bajra(Pearl Millet/Cumbu)': 'Millet', 'Bhindi(Ladies Finger)': 'Okra', 'Water Melon': 'Watermelon', Brinjal: 'Eggplant', 'Arhar (Tur/Red Gram)(Whole)': 'Pigeon Pea', 'Barley (Jau)': 'Barley' };
    for (const [written, name] of Object.entries(names)) expect(cropOf(written), written).toBe(name);
  });
  it('does not mix up things that only sound alike', () => {
    expect(cropOf('Onion Green')).toBe('Onion Green');
    expect(cropOf('Banana - Green')).toBe('Banana - Green');
    expect(cropOf('Wheat Atta')).toBe('Wheat Atta');
    expect(cropOf('Mustard Oil')).toBe('Mustard Oil');
    expect(cropOf('Tapioca(Cassava)')).toBe('Tapioca (Cassava)');
  });
});

describe('priceOf', () => {
  it('reads a line of the list', () => {
    expect(priceOf(record())).toEqual({
      crop_name: 'Paddy', variety: 'Ranjit', grade: 'FAQ', state: 'Assam', district: 'Jorhat', market_location: 'Jorhat', price_date: '2026-12-23',
      price_per_unit: 2300, min_price: 2100, max_price: 2369, modal_price: 2300, unit: 'quintal', source: 'agmarknet',
    });
  });
  it('reads the other way the service writes its columns', () => {
    const line = { State: 'Assam', District: 'Jorhat', Market: 'Jorhat', Commodity: 'Potato', Variety: 'Local', Grade: 'FAQ', Arrival_Date: '2026-12-23T00:00:00Z', Min_x0020_Price: 900, Max_x0020_Price: 1100, Modal_x0020_Price: 1000 };
    expect(priceOf(line)).toMatchObject({ crop_name: 'Potato', price_date: '2026-12-23', min_price: 900, max_price: 1100, modal_price: 1000 });
  });
  it('skips lines without a price, date, market or known state', () => {
    for (const change of [{ modal_price: '0' }, { modal_price: 'NR' }, { arrival_date: '31/31/2026' }, { arrival_date: '' }, { market: '' }, { state: 'Elsewhere' }]) expect(priceOf(record(change)), JSON.stringify(change)).toBeNull();
  });
  it('puts right a lowest price above the highest, and one that is missing', () => {
    expect(priceOf(record({ min_price: '2500', max_price: '2100' }))).toMatchObject({ min_price: 2100, max_price: 2500 });
    expect(priceOf(record({ min_price: '0', max_price: '' }))).toMatchObject({ min_price: 2300, max_price: 2300 });
  });
});

it('keeps the later of two lines for the same thing', () => {
  const rows = [priceOf(record())!, priceOf(record({ modal_price: '2350' }))!, priceOf(record({ variety: 'Joha' }))!];
  expect(withoutRepeats(rows).map((row) => [row.variety, row.modal_price])).toEqual([['Ranjit', 2350], ['Joha', 2300]]);
});

it('asks for a page of the official list', () => {
  const url = new URL(pageUrl('a key', 2000));
  expect(url.origin + url.pathname).toBe('https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070');
  expect(Object.fromEntries(url.searchParams)).toEqual({ 'api-key': 'a key', format: 'json', offset: '2000', limit: '1000' });
});

describe('load', () => {
  const world = (lines: ReturnType<typeof record>[], change: Partial<Outside> = {}) => ({
    farmStates: vi.fn(async () => ['assam', 'असम', 'Somewhere']),
    page: vi.fn(async (offset: number) => ({ total: lines.length, records: lines.slice(offset, offset + 2) })),
    save: vi.fn(async () => {}),
    ...change,
  }) satisfies Outside;

  it('goes through the whole list and keeps the states people farm in', async () => {
    const outside = world([record(), record({ state: 'Kerala' }), record({ commodity: 'Potato' }), record({ state: 'Punjab' }), record({ commodity: 'Onion' })]);
    await expect(load(outside)).resolves.toEqual({ states: ['Assam'], read: 5, saved: 3, complete: true });
    expect(outside.page.mock.calls.map(([offset]) => offset)).toEqual([0, 2, 4]);
    expect(outside.save).toHaveBeenCalledTimes(3);
  });
  it('asks for nothing when nobody farms in a state it knows', async () => {
    const outside = world([record()], { farmStates: vi.fn(async () => ['Lombardia']) });
    await expect(load(outside)).resolves.toMatchObject({ read: 0, complete: true });
    expect(outside.page).not.toHaveBeenCalled();
  });
  it('keeps what it has when the service stops answering, and says so', async () => {
    const lines = [record(), record({ commodity: 'Potato' }), record({ commodity: 'Onion' })];
    const outside = world(lines, { page: vi.fn(async (offset: number) => (offset === 0 ? { total: 3, records: lines.slice(0, 2) } : null)) });
    await expect(load(outside)).resolves.toMatchObject({ saved: 2, complete: false });
  });
  it('stops at some point with a key that gives only a few lines at a time', async () => {
    const outside = world([], { page: vi.fn(async () => ({ total: 13_000, records: [record()] })) });
    await expect(load(outside)).resolves.toMatchObject({ complete: false });
    expect(outside.page).toHaveBeenCalledTimes(40);
  });
});
