import { expect, test } from './fixtures';

test('a farm measured in the old bigha can take the one of its region', async ({ farmer, page }) => {
  await farmer.start('/dashboard/farms', {
    farms: [{ id: farmer.farmId, name: 'River Farm', user_id: farmer.id, organization_id: null, village: 'Majuli', district: 'Majuli', state: 'Assam', total_area: 8, area_unit: 'bigha' }],
    fields: [{ id: farmer.fieldId, farm_id: farmer.farmId, name: 'East field', area: 4, area_unit: 'bigha', soil_type: 'Loamy', boundaries: null }],
  });
  await expect(page.getByText('1 · 1 ha')).toBeVisible();
  await page.getByRole('button', { name: 'Choose your bigha' }).click();

  // The one of Assam is suggested, with what it does to the records.
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('radio', { name: /1,338 m² \(Assam/ })).toBeChecked();
  await expect(dialog.getByRole('listitem').filter({ hasText: 'East field' })).toContainText('1 ha to 0.54 ha');
  await dialog.getByRole('button', { name: 'Use this bigha' }).click();

  await expect(page.getByText('Areas updated').first()).toBeVisible();
  await expect(page.getByText('8 bigha')).toBeVisible();
  await expect(page.getByText('1 · 0.5 ha')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose your bigha' })).toHaveCount(0);
  expect(await farmer.rows('farms')).toMatchObject([{ area_unit: 'bigha_1338', total_area: 8 }]);
  expect(await farmer.rows('fields')).toMatchObject([{ area_unit: 'bigha_1338', area: 4 }]);

  // The map page converts with it as well: 4 bigha are 0.5 hectares, and 4 bigha again.
  await page.goto('/dashboard/fields');
  await page.getByRole('radio', { name: 'Bigha' }).or(page.getByRole('button', { name: 'Bigha', exact: true })).first().click();
  await expect(page.getByText('4.0 bigha').first()).toBeVisible();
});
