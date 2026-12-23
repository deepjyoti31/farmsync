import { day, expect, test } from './fixtures';

const money = { financial_transactions: [{ id: 'm1', type: 'income', amount: 5000, transaction_date: day(), description: 'Milk money', category_id: null }] };

for (const session of ['valid', 'expired'] as const) {
  test(`opens with saved records without a signal (${session} session)`, async ({ farmer, page }) => {
    await farmer.start('/dashboard', { financial_transactions: [{ ...money.financial_transactions[0], farm_id: farmer.farmId }] });
    await expect(page.getByText('24°')).toBeVisible();
    await page.getByRole('link', { name: 'Finances' }).first().click();
    await expect(page.getByText('Milk money')).toBeVisible();
    await farmer.readyForOffline();

    await farmer.goOffline();
    if (session === 'expired') await farmer.expireSession();
    // Twice: refreshes that fail must not empty what is kept for the next time.
    for (let opening = 1; opening <= 2; opening += 1) {
      await page.reload({ waitUntil: 'commit' });
      await expect(page.getByText('Milk money')).toBeVisible({ timeout: 4000 });
      await page.waitForTimeout(opening === 1 ? 9000 : 0);
    }
    await page.getByRole('link', { name: 'Today' }).first().click();
    await expect(page.getByText('24°')).toBeVisible();
    await expect(page.getByText('₹5,000').first()).toBeVisible();

    await farmer.goOnline();
    await expect.poll(() => farmer.storedSession(), { timeout: 20_000 }).toContain(farmer.id);
    await expect(page).toHaveURL(/dashboard/);
  });
}

test('opens without a signal in a language that has no translation', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'de-DE' });
  const page = await context.newPage();
  const { Farmer } = await import('./fixtures');
  const farmer = new Farmer(page);
  await farmer.start('/dashboard/tasks');
  await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible();
  await farmer.readyForOffline();
  await farmer.goOffline();
  await page.reload({ waitUntil: 'commit' });
  await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible({ timeout: 4000 });
  await context.close();
});

test('signs out without a signal and leaves nothing readable behind', async ({ farmer, page }) => {
  await farmer.start('/dashboard/finances', { financial_transactions: [{ ...money.financial_transactions[0], farm_id: farmer.farmId }] });
  await expect(page.getByText('Milk money')).toBeVisible();
  await farmer.readyForOffline();
  await farmer.goOffline();
  await farmer.expireSession();
  await page.reload({ waitUntil: 'commit' });
  await page.getByRole('button', { name: /Asha/ }).click();
  await page.getByRole('menuitem', { name: 'Logout' }).click();
  await expect(page).toHaveURL(/login/);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('Milk money');
  expect(await farmer.storedSession()).toBeNull();
});
