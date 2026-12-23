import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { day, expect, Farmer, test } from './fixtures';

type Texts = { [key: string]: string & Texts };
const textsOf = (language: string): Texts => JSON.parse(readFileSync(`public/locales/${language}/translation.json`, 'utf8'));

/** One of everything the everyday screens list, named "Xx" so it can be told apart from the app's own texts. */
const records = (farmer: Farmer) => ({
  field_crops: [{ id: 'p1', field_id: farmer.fieldId, crop_id: farmer.wheatId, name: null, planting_date: day(-100), expected_harvest_date: day(6), status: 'growing', notes: null }],
  tasks: [{ id: 't1', farm_id: farmer.farmId, title: 'Xx', status: 'pending', due_date: day(-3), priority: 'high', recurrence: 'weekly', assigned_to: null, description: null }],
  equipment: [{ id: 'e1', farm_id: farmer.farmId, name: 'Xx', equipment_type: 'Tractor', status: 'needs maintenance', next_maintenance_date: day(-2), purchase_price: 500_000 }],
  inventory: [{ id: 'i1', farm_id: farmer.farmId, name: 'Xx', quantity: 2, unit: 'bags', minimum_stock: 20, expiry_date: day(5), category_id: null }],
  livestock_health_records: [{ id: 'h1', livestock_id: farmer.cowId, record_type: 'vaccination', record_date: day(-180), next_due_date: day(3), medicine: 'Xx', dosage: null }],
  livestock_production: [{ id: 'l1', farm_id: farmer.farmId, livestock_id: null, production_type: 'milk', quantity: 18, unit: 'litres', production_date: day() }],
  financial_transactions: [{ id: 'm1', farm_id: farmer.farmId, type: 'expense', amount: 24_000, transaction_date: day(), category_id: null, description: 'Xx', payment_method: 'cash', field_crop_id: null }],
});

const pages = ['', '/tasks', '/farms', '/fields', '/crops', '/livestock', '/equipment', '/inventory', '/finances', '/weather', '/analytics', '/settings', '/finance/loans', '/finance/insurance'];

/** Every text on the page, spoken labels included. */
const textsOn = (page: Page) =>
  page.evaluate(() => {
    const found: string[] = [];
    const walker = document.createTreeWalker(document.querySelector('main') ?? document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!/^(SCRIPT|STYLE)$/.test(node.parentElement!.tagName)) found.push(node.textContent!.trim());
    }
    document.querySelectorAll('main [aria-label], main [placeholder]').forEach((element) => found.push(element.getAttribute('aria-label') ?? element.getAttribute('placeholder')!));
    return found.filter(Boolean);
  });

// Words in Latin letters that belong on a screen in another script: names from the test farm, languages, units.
const BELONGS = /Xx|River Farm|East field|Majuli|Assam|Asha|Das|Gir|FarmSync|GPS|CSV|English|Español|Français|Hindi/g;

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  // Hindi, Arabic and Chinese are not written in Latin letters, so a text that was never translated stands out.
  for (const language of ['hi', 'ar', 'zh']) {
    test(`the everyday screens are fully in ${language} and fit`, async ({ farmer, page }) => {
      test.slow();
      await page.addInitScript((chosen) => localStorage.setItem('i18nextLng', chosen), language);
      await farmer.start('/dashboard', records(farmer));
      const texts = textsOf(language);
      await expect(page.getByRole('heading', { name: texts.today.due.title })).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('dir', language === 'ar' ? 'rtl' : 'ltr');

      for (const path of pages) {
        await page.goto(`/dashboard${path}`);
        await expect(page.locator('main h1').first()).toBeVisible();
        await page.waitForLoadState('networkidle');
        const english = (await textsOn(page)).filter((text) => /[A-Za-z]{3,}/.test(text.replace(BELONGS, '')));
        expect(english, `texts in English on ${path || '/'}`).toEqual([]);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `sideways scrolling on ${path || '/'}`).toBeLessThanOrEqual(0);
      }
    });
  }
});

test('changing the language changes the screen, and is remembered', async ({ farmer, page }) => {
  await farmer.start('/dashboard/analytics');
  await expect(page.getByRole('heading', { level: 1, name: 'Analytics' })).toBeVisible();

  await page.getByRole('button', { name: 'Language: English' }).click();
  await page.getByRole('menuitem', { name: 'العربية' }).click();
  const arabic = textsOf('ar');
  await expect(page.getByRole('heading', { level: 1, name: arabic.nav.analytics })).toBeVisible();
  // Tabs set a direction of their own, so they have to be told.
  const [first, second] = await Promise.all([0, 1].map((n) => page.getByRole('tab').nth(n).boundingBox()));
  expect(first!.x).toBeGreaterThan(second!.x);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: arabic.nav.analytics })).toBeVisible();
});

test('opens without a signal in the chosen language', async ({ farmer, page }) => {
  await page.addInitScript(() => localStorage.setItem('i18nextLng', 'hi'));
  const hindi = textsOf('hi');
  await farmer.start('/dashboard/tasks');
  await expect(page.getByRole('heading', { level: 1, name: hindi.nav.tasks })).toBeVisible();
  await farmer.readyForOffline();
  await farmer.goOffline();
  await page.reload({ waitUntil: 'commit' });
  await expect(page.getByRole('heading', { level: 1, name: hindi.nav.tasks })).toBeVisible({ timeout: 4000 });
});
