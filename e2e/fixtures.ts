import { randomUUID } from 'node:crypto';
import { expect, test as base, type Page } from '@playwright/test';

type Row = Record<string, unknown>;
export type Tables = Record<string, Row[]>;

const pad = (n: number) => String(n).padStart(2, '0');
/** A calendar date in the browser's time zone (see playwright.config.ts), `days` from today. */
export const day = (days = 0): string => {
  const d = new Date(Date.now() + 5.5 * 3600_000 + days * 86400_000);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};

const SESSION_KEY = 'sb-localhost-auth-token';

/** One signed-in farmer with a farm of their own, and what a test needs to do with it. */
export class Farmer {
  readonly id = randomUUID();
  readonly farmId = randomUUID();
  readonly fieldId = randomUUID();
  readonly cowId = randomUUID();
  readonly wheatId = randomUUID();

  constructor(readonly page: Page) {}

  get email() {
    return `${this.id.slice(0, 8)}@example.com`;
  }

  private basics(): Tables {
    const org = randomUUID();
    return {
      _metadata: [{ first_name: 'Asha' }],
      profiles: [{ id: this.id, first_name: 'Asha', last_name: 'Das' }],
      organizations: [{ id: org, name: 'Personal', is_personal: true, owner_id: this.id }],
      organization_members: [{ id: randomUUID(), user_id: this.id, organization_id: org, role: 'owner' }],
      farms: [{ id: this.farmId, name: 'River Farm', user_id: this.id, organization_id: org, village: 'Majuli', district: 'Majuli', state: 'Assam', total_area: 4, area_unit: 'acres', gps_latitude: 26.9, gps_longitude: 94.2 }],
      fields: [{ id: this.fieldId, farm_id: this.farmId, name: 'East field', area: 2, area_unit: 'acres', soil_type: 'Loamy', soil_ph: 6.5, boundaries: null }],
      crops: [{ id: this.wheatId, name: 'Wheat', variety: null, growing_duration: 120 }],
      financial_categories: [{ id: randomUUID(), name: 'Seeds', type: 'expense' }, { id: randomUUID(), name: 'Crop sales', type: 'income' }],
      inventory_categories: [{ id: randomUUID(), name: 'Seeds', type: 'input' }],
      livestock_types: [{ id: 'cow', name: 'Cow' }],
      livestock: [{ id: this.cowId, farm_id: this.farmId, livestock_type_id: 'cow', tag_id: '12', status: 'active', breed: 'Gir' }],
      _weather: [{ current: { temperature: 24, humidity: 60, precipitation: 0, wind_speed: 9, condition: 'Clear' }, forecast: [0, 1, 2, 3, 4].map((n) => ({ date: day(n), temperature_min: 12, temperature_max: 28, condition: 'Sunny', precipitation_chance: 10 })) }],
    };
  }

  async seed(tables: Tables) {
    return (await this.page.request.post('/__seed', { data: { user: this.id, tables } })).json();
  }

  /** Create the account with its farm, plus any other rows, and open the app signed in. */
  async start(path = '/dashboard', tables: Tables = {}) {
    const session = await this.seed({ ...this.basics(), ...tables });
    await this.page.goto('/landing');
    await this.page.evaluate(([key, value]) => localStorage.setItem(key, value), [SESSION_KEY, JSON.stringify(session)]);
    await this.page.goto(path);
  }

  /** What has reached the server. */
  async rows(table: string): Promise<Row[]> {
    return (await this.page.request.get('/__rows', { params: { user: this.id, table } })).json();
  }

  async requests(): Promise<string[]> {
    return (await this.page.request.get('/__requests', { params: { user: this.id } })).json();
  }

  /** Wait until the app can be opened without a signal: installed, and what is on screen saved. */
  async readyForOffline() {
    await this.page.evaluate(() => navigator.serviceWorker.ready);
    await this.page.waitForFunction(async () => (await (await caches.open((await caches.keys()).find((k) => k.includes('precache')) ?? '')).keys()).length > 100);
    await this.page.waitForLoadState('networkidle');
    // The query cache is written at most once a second.
    await this.page.waitForTimeout(1500);
  }

  goOffline() {
    return this.page.context().setOffline(true);
  }
  goOnline() {
    return this.page.context().setOffline(false);
  }

  /** As if the app was last used hours ago: access tokens last one hour. */
  async expireSession() {
    await this.page.evaluate((key) => {
      const session = JSON.parse(localStorage.getItem(key)!);
      localStorage.setItem(key, JSON.stringify({ ...session, expires_at: Math.floor(Date.now() / 1000) - 3600 }));
    }, SESSION_KEY);
  }

  storedSession() {
    return this.page.evaluate((key) => localStorage.getItem(key), SESSION_KEY);
  }
}

export const test = base.extend<{ farmer: Farmer }>({
  farmer: async ({ page }, provide) => {
    await provide(new Farmer(page));
  },
});

export { expect };
