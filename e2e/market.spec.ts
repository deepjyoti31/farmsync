import { day, expect, test } from './fixtures';

const board = (state: string, crop_name: string, series: number[], markets = 3) => ({ state, crop_name, price_date: day(), min_price: series.at(-1)! - 100, modal_price: series.at(-1), max_price: series.at(-1)! + 100, markets, series });
const price = (state: string, market_location: string, crop_name: string, modal_price: number) => ({ id: `${market_location}-${crop_name}`, source: 'agmarknet', state, district: market_location, market_location, crop_name, variety: 'Local', grade: 'FAQ', unit: 'quintal', price_date: day(), price_per_unit: modal_price, min_price: modal_price, max_price: modal_price, modal_price });

test('prices come from the state of the farm, with its own crops first', async ({ farmer, page }) => {
  await farmer.start('/dashboard', {
    crops: [{ id: farmer.wheatId, name: 'Rice', variety: null, growing_duration: 120 }],
    field_crops: [{ id: 'p1', field_id: farmer.fieldId, crop_id: farmer.wheatId, name: null, planting_date: day(-60), status: 'growing' }],
    _mandi_board: [board('Assam', 'Onion', [1500, 1650]), board('Assam', 'Paddy', [2300]), board('Punjab', 'Wheat', [2425])],
    market_data: [price('Assam', 'Jorhat', 'Paddy', 2300), price('Assam', 'Silchar', 'Onion', 1650), price('Punjab', 'Moga', 'Wheat', 2425)],
  });
  // On Today as well.
  await expect(page.getByRole('row', { name: /Paddy.*₹2,300/ })).toBeVisible();

  await page.goto('/dashboard/market');
  await expect(page.getByRole('combobox', { name: 'State' })).toHaveText('Assam');
  await expect(page.getByText('Sample data')).toHaveCount(0);
  await expect(page.getByText(/Agmarknet, Government of India/)).toBeVisible();
  const rows = page.getByRole('region', { name: 'Price board' }).getByRole('row');
  await expect(rows.nth(1)).toContainText('Paddy');
  await expect(rows.nth(2)).toContainText('Onion');
  await expect(rows.nth(2)).toContainText('10.0%');

  // A market is found on the server, a crop on both lists.
  await page.getByRole('textbox', { name: /Search/ }).fill('silch');
  await expect(page.getByRole('cell', { name: 'Silchar', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Jorhat', exact: true })).toHaveCount(0);
  await page.getByRole('textbox', { name: /Search/ }).fill('paddy');
  await expect(page.getByRole('cell', { name: 'Jorhat', exact: true })).toBeVisible();
  await expect(rows).toHaveCount(2);

  await page.getByRole('textbox', { name: /Search/ }).fill('');
  await page.getByRole('combobox', { name: 'State' }).click();
  await page.getByRole('option', { name: 'Punjab' }).click();
  await expect(rows.nth(1)).toContainText('₹2,425');
  await expect(page.getByRole('cell', { name: 'Moga', exact: true })).toBeVisible();
});

test('says so when there are no prices from the state of the farm, or none at all', async ({ farmer, page }) => {
  await farmer.start('/dashboard/market');
  await expect(page.getByText('Sample data').first()).toBeVisible();
  await expect(page.getByText(/Agmarknet/)).toHaveCount(0);

  await farmer.seed({ _mandi_board: [board('Kerala', 'Coconut', [3000])] });
  await page.evaluate(() => localStorage.removeItem('REACT_QUERY_OFFLINE_CACHE'));
  await page.goto('/dashboard/market');
  await expect(page.getByText(/There are no prices from Assam/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Price board' })).toContainText('Coconut');
});
