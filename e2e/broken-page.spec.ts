import { expect, test } from './fixtures';

test('a page that cannot be downloaded says so, and Reload brings it back', async ({ farmer, page, context }) => {
  // Without the service worker, as for a first visit on a bad connection.
  await context.route('**/sw.js', (route) => route.abort());
  await farmer.start('/dashboard');
  await expect(page.getByText('24°')).toBeVisible();

  const files = '**/assets/Finances-*.js';
  await page.route(files, (route) => route.abort());
  await page.getByRole('link', { name: 'Finances' }).first().click();
  await expect(page.getByRole('alert')).toContainText('This page did not load');

  // The rest of the app keeps working.
  await page.getByRole('link', { name: 'Tasks' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();

  await page.getByRole('link', { name: 'Finances' }).first().click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.unroute(files);
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Finances' })).toBeVisible();
});

test('an address that does not exist leads back to the app', async ({ farmer, page }) => {
  await farmer.start('/dashboard/no-such-page');
  await expect(page.getByText('This page is not on the map')).toBeVisible();
  await page.getByRole('main').getByRole('link', { name: 'Go to Today' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
});
