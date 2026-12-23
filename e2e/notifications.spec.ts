import { day, expect, test } from './fixtures';

test('a frost in the forecast raises an alert once, and settings can switch it off', async ({ farmer, page }) => {
  const forecast = [0, 1, 2, 3, 4].map((n) => ({ date: day(n), temperature_min: n === 1 ? 2 : 12, temperature_max: 24, condition: 'Clear', precipitation_chance: 5 }));
  await farmer.start('/landing');
  await farmer.seed({ notifications: [{ id: '7d0f7d5e-0000-4000-8000-000000000009', user_id: farmer.id, kind: 'stock_low', type: 'warning', title: 'Urea', message: null, read: false, dismissed: false, created_at: `${day()}T01:00:00Z`, params: { farm: 'River Farm', item: 'Urea', quantity: 2, unit: 'bags', minimum: 5 } }] });
  await page.route('**/functions/v1/get-weather', (route) =>
    route.fulfill({ json: { current: { temperature: 9, humidity: 60, precipitation: 0, wind_speed: 4, condition: 'Clear' }, forecast } }),
  );
  await page.goto('/dashboard');
  const bell = page.getByRole('button', { name: 'Notifications, 2 unread' });
  await expect(bell).toBeVisible();
  await bell.click();
  await expect(page.getByRole('menuitem', { name: /Urea is running low/ })).toContainText('2 bags left, reorder level 5 · River Farm');
  await expect(page.getByRole('menuitem', { name: /Frost risk/ })).toContainText('Down to 2°');

  await page.getByRole('menuitem', { name: 'View all notifications' }).click();
  await page.getByRole('button', { name: /^Dismiss: Frost risk/ }).click();
  await expect(page.getByText(/Frost risk/)).toHaveCount(0);
  // The same forecast must not bring a dismissed alert back.
  await page.goto('/dashboard');
  await expect(page.getByText('9°').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Notifications, 1 unread' })).toBeVisible();
  expect((await farmer.rows('notifications')).filter((n) => n.kind === 'frost')).toHaveLength(1);

  await page.goto('/dashboard/settings');
  await page.getByRole('tab', { name: 'Notifications' }).click();
  await page.getByRole('switch', { name: 'Dangerous weather' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Alert settings saved').first()).toBeVisible();
  expect(await farmer.rows('_metadata')).toMatchObject([{ first_name: 'Asha', muted_alerts: ['weather'] }]);
});
