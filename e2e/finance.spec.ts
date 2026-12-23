import { day, expect, test } from './fixtures';

test('a crop loan and its repayment can be recorded, changed and deleted', async ({ farmer, page }) => {
  await farmer.start('/dashboard/finance/loans');
  await expect(page.getByText('No loans recorded')).toBeVisible();
  await page.getByRole('button', { name: 'Record a loan' }).click();

  const dialog = page.getByRole('dialog');
  // The only farm is filled in already, so what is missing is the rest.
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Fill in: Lender');
  await dialog.getByLabel('Lender').fill('Gramin Bank');
  await dialog.getByLabel('Amount (₹)').fill('0');
  await dialog.getByLabel('Interest (% a year)').fill('7');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Amount (₹): enter 1 or more');
  await dialog.getByLabel('Amount (₹)').fill('120000');
  await expect(dialog.getByText('₹10,383 a month, 12 times')).toBeVisible();
  await dialog.getByLabel('How it is repaid').click();
  await page.getByRole('option', { name: /All at once/ }).click();
  await expect(dialog.getByText('₹1,28,400 at the end, interest included')).toBeVisible();
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByText('Loan recorded').first()).toBeVisible();
  const card = page.getByRole('main').getByRole('listitem').filter({ hasText: 'Gramin Bank' });
  await expect(card).toContainText('River Farm');
  await expect(card).toContainText('₹1,28,400');
  expect(await farmer.rows('loans')).toMatchObject([{ provider: 'Gramin Bank', amount: 120000, interest_rate: 7, term_months: 12, repayment: 'at_end', start_date: day(), status: 'active', farm_id: farmer.farmId }]);

  // Repaid: it stays on record and is no longer owed.
  await expect(page.getByText('₹1,20,000').first()).toBeVisible();
  await card.getByRole('button', { name: 'Edit Gramin Bank' }).click();
  await dialog.getByLabel('Status').click();
  await page.getByRole('option', { name: 'Repaid', exact: true }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByText('Repaid', { exact: true })).toBeVisible();
  await expect(page.getByRole('main').getByText('₹0', { exact: true })).toBeVisible();

  await card.getByRole('button', { name: 'Delete: Gramin Bank' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('No loans recorded')).toBeVisible();
  expect(await farmer.rows('loans')).toEqual([]);
});

test('an insurance policy is recorded and says when it has to be renewed', async ({ farmer, page }) => {
  await farmer.start('/dashboard/finance/insurance');
  await page.getByRole('button', { name: 'Record a policy' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Insurer').fill('PMFBY');
  await dialog.getByLabel('Policy number').fill('KH-1');
  await dialog.getByLabel('Cover (₹)').fill('90000');
  await dialog.getByLabel('Premium (₹)').fill('1800');
  await dialog.getByLabel('Ends on').fill(day(-400));
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toContainText('ends before it starts');
  await dialog.getByLabel('Ends on').fill(day(20));
  await dialog.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByText('Policy recorded').first()).toBeVisible();
  await expect(page.getByText('Renew in 20d')).toBeVisible();
  expect(await farmer.rows('insurance_policies')).toMatchObject([{ provider: 'PMFBY', coverage_type: 'Crop', coverage_amount: 90000, premium_amount: 1800, end_date: day(20), status: 'active' }]);
});
