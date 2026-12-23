import { day, expect, test } from './fixtures';

test('records made without a signal show at once and are sent when it returns', async ({ farmer, page }) => {
  const feeding = { id: '7d0f7d5e-0000-4000-8000-000000000001', farm_id: farmer.farmId, title: 'Feed the cattle', status: 'pending', due_date: day(), priority: 'medium', recurrence: 'daily', assigned_to: null, description: null };
  await farmer.start('/dashboard/tasks', { tasks: [feeding] });
  await expect(page.getByRole('button', { name: /^Feed the cattle/ })).toBeVisible();
  for (const name of ['Finances', 'Livestock', 'Sustainability', 'Tasks']) {
    await page.getByRole('link', { name }).first().click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    await page.waitForLoadState('networkidle');
  }
  await farmer.readyForOffline();
  await farmer.goOffline();

  // A new task, and a repeating one ticked off.
  await page.getByRole('button', { name: 'New task' }).click();
  await page.getByLabel('Title').fill('Repair the pump');
  await page.getByRole('button', { name: 'Add task' }).click();
  await expect(page.getByText('Kept on this device').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Repair the pump/ })).toContainText('Not sent yet');
  await page.getByRole('checkbox', { name: /Feed the cattle/ }).click();
  await expect(page.getByText('2 open')).toBeVisible();

  // Money, with the categories loaded beforehand.
  await page.getByRole('link', { name: 'Finances' }).first().click();
  await page.getByRole('button', { name: /Add income or expense|Add the first entry/ }).first().click();
  await page.getByRole('combobox').first().click();
  await page.getByRole('option', { name: 'Seeds' }).click();
  await page.getByLabel(/Amount/).fill('750');
  await page.getByRole('button', { name: /^(Add|Save)/ }).last().click();
  await expect(page.getByText('₹750').first()).toBeVisible();

  // The day's milk.
  await page.getByRole('link', { name: 'Livestock' }).first().click();
  await page.getByRole('button', { name: 'Log production' }).click();
  await page.getByLabel('Quantity').fill('18');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/^7 days:/)).toContainText('18');

  expect(await farmer.rows('financial_transactions')).toEqual([]);
  await expect(page.getByRole('button', { name: '5 waiting to send' })).toBeVisible();

  // Closing and opening the app changes nothing.
  await page.reload({ waitUntil: 'commit' });
  await expect(page.getByText(/^7 days:/)).toContainText('18');
  await expect(page.getByRole('button', { name: '5 waiting to send' })).toBeVisible();

  await farmer.goOnline();
  await expect(page.getByText('5 records sent').first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('button', { name: /waiting to send/ })).toHaveCount(0);

  const tasks = await farmer.rows('tasks');
  expect(tasks.map((t) => [t.title, t.status, t.due_date]).sort()).toEqual(
    [
      ['Feed the cattle', 'completed', day()],
      ['Feed the cattle', 'pending', day(1)],
      ['Repair the pump', 'pending', null],
    ].sort(),
  );
  expect(await farmer.rows('financial_transactions')).toMatchObject([{ amount: 750, type: 'expense', farm_id: farmer.farmId }]);
  expect(await farmer.rows('livestock_production')).toMatchObject([{ quantity: 18, production_type: 'milk' }]);
  await expect(page.getByText(/^7 days:/)).toContainText('18');
});

test('a harvest recorded in the field reaches the server with its quantity', async ({ farmer, page }) => {
  const planting = { id: '7d0f7d5e-0000-4000-8000-000000000002', field_id: farmer.fieldId, crop_id: farmer.wheatId, name: null, planting_date: day(-110), expected_harvest_date: day(5), actual_harvest_date: null, status: 'growing', notes: null };
  await farmer.start('/dashboard/crops', { field_crops: [planting] });
  await expect(page.getByText('Wheat').first()).toBeVisible();
  await farmer.readyForOffline();
  await farmer.goOffline();

  await page.getByRole('button', { name: /Wheat/ }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox').first().click();
  await page.getByRole('option', { name: 'Harvested' }).click();
  await dialog.getByRole('spinbutton').fill('32');
  await dialog.getByRole('button', { name: 'Update' }).click();
  await expect(page.getByText('Kept on this device').first()).toBeVisible();

  await farmer.goOnline();
  await expect.poll(async () => (await farmer.rows('harvests')).length, { timeout: 20_000 }).toBe(1);
  expect(await farmer.rows('harvests')).toMatchObject([{ field_crop_id: planting.id, quantity: 32, unit: 'quintal' }]);
  expect(await farmer.rows('field_crops')).toMatchObject([{ status: 'harvested', actual_harvest_date: day() }]);
});

test('a change the server refuses is listed with the reason and can be discarded', async ({ farmer, page }) => {
  const task = { id: '7d0f7d5e-0000-4000-8000-000000000003', farm_id: farmer.farmId, title: 'Mend the fence', status: 'pending', due_date: day(), priority: 'medium', recurrence: 'none' };
  await farmer.start('/dashboard/tasks', { tasks: [task] });
  await expect(page.getByRole('button', { name: /^Mend the fence/ })).toBeVisible();
  await farmer.readyForOffline();
  await farmer.goOffline();
  await page.getByRole('checkbox', { name: /Mend the fence/ }).click();
  await expect(page.getByRole('button', { name: '1 waiting to send' })).toBeVisible();

  // Someone else deletes the task in the meantime.
  await page.request.delete('/rest/v1/tasks', { headers: { authorization: `Bearer ${JSON.parse((await farmer.storedSession())!).access_token}` } });
  await farmer.goOnline();
  await expect(page.getByText('1 record could not be saved').first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: '1 waiting to send' }).click();
  await expect(page.getByRole('dialog')).toContainText('may have been deleted');
  await page.getByRole('button', { name: 'Discard Mend the fence' }).click();
  await expect(page.getByRole('dialog')).toContainText('Everything has been sent.');
});
