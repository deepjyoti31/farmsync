import { randomUUID } from 'node:crypto';
import { day, expect, test } from './fixtures';

test('totals count every entry, also past the 1,000 rows of one request', async ({ farmer, page }) => {
  const entry = (type: string, amount: number, date: string) => ({ id: randomUUID(), farm_id: farmer.farmId, type, amount, transaction_date: date, description: null, category_id: null, field_crop_id: null });
  const year = day().slice(0, 4);
  await farmer.start('/dashboard/finances', {
    financial_transactions: [...Array.from({ length: 1400 }, () => entry('expense', 100, day())), ...Array.from({ length: 100 }, () => entry('income', 10_000, `${year}-01-01`))],
  });
  await expect(page.getByText('₹10,00,000').first()).toBeVisible();
  await expect(page.getByText('₹1,40,000').first()).toBeVisible();
});

test('linking money to a planting shows what the crop earned', async ({ farmer, page }) => {
  const planting = randomUUID();
  const entry = (type: string, amount: number, description: string, field_crop_id: string | null) => ({ id: randomUUID(), farm_id: farmer.farmId, type, amount, transaction_date: day(), description, category_id: null, field_crop_id });
  await farmer.start('/dashboard/finances', {
    field_crops: [{ id: planting, field_id: farmer.fieldId, crop_id: farmer.wheatId, name: null, planting_date: day(-120), status: 'harvested' }],
    harvests: [{ id: randomUUID(), field_crop_id: planting, quantity: 30, unit: 'quintal', revenue: null }],
    financial_transactions: [entry('income', 66_000, 'Sold wheat', planting), entry('expense', 24_000, 'Fertiliser', null)],
  });
  await page.getByRole('combobox', { name: 'Crop for Fertiliser' }).click();
  await page.getByRole('option', { name: /Wheat · East field/ }).click();
  await expect(page.getByText('Entry updated').first()).toBeVisible();

  await page.goto('/dashboard/analytics');
  await page.getByRole('tab', { name: 'Profit by crop' }).click();
  const row = page.getByRole('row', { name: /Wheat/ });
  await expect(row).toContainText('₹42,000');
  await expect(row).toContainText('30 quintals');
  await expect(row).toContainText('₹800 a quintal');
});
