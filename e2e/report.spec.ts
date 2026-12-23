import { readFile } from 'node:fs/promises';
import { day, expect, test } from './fixtures';

test('the audit report prints names in Hindi, with English dates, when the app is in Hindi', async ({ farmer, page }) => {
  await page.addInitScript(() => localStorage.setItem('i18nextLng', 'hi'));
  await farmer.start('/dashboard/sustainability', {
    sustainability_logs: [
      { id: 's1', field_id: farmer.fieldId, log_date: day(-9), type: 'pesticide', product_name: 'नीम तेल और गोमूत्र का घोल', quantity: 2, unit: 'litres', method: 'छिड़काव', notes: 'बारिश के बाद दोबारा छिड़काव किया, हवा कम थी', created_at: `${day()}T00:00:00Z` },
      { id: 's2', field_id: farmer.fieldId, log_date: day(-4), type: 'fertilizer', product_name: 'Vermicompost', quantity: 200, unit: 'kg', method: null, notes: null, created_at: `${day()}T00:00:00Z` },
    ],
  });
  await page.getByRole('tab').nth(2).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /PDF/ }).click()]);
  const pdf = (await readFile(await download.path())).toString('latin1');

  // Three Hindi texts, each stored once.
  expect(pdf.match(/\/Subtype \/Image/g)!.length).toBeGreaterThanOrEqual(3);
  expect(pdf).toContain('Vermicompost');
  const months = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec';
  expect(pdf).toMatch(new RegExp(`Period covered: \\d\\d (${months}) \\d{4} to \\d\\d (${months}) \\d{4}`));
  // No text written with question marks for letters. (Picture data may hold any bytes.)
  expect(pdf).not.toMatch(/\([\x20-\x7e]*\?\?[\x20-\x7e]*\) Tj/);
});
