import i18next from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../../public/locales/en/translation.json';
import { ALERT_GROUPS, describeAlert, mutedAlerts, weatherAlerts } from './alerts';

const i18n = i18next.createInstance();
beforeAll(() => i18n.init({ lng: 'en', resources: { en: { translation: en } }, interpolation: { escapeValue: false } }));
const describe_ = (kind: string | null, params: Record<string, string | number> = {}) =>
  describeAlert({ kind, params, title: 'As written', message: 'By hand' }, i18n.t, 'en-IN');

describe('describeAlert', () => {
  it('words an alert from its kind and parameters', () => {
    expect(describe_('stock_low', { farm: 'Hill Farm', item: 'Urea', quantity: 2, unit: 'bags', minimum: 5 })).toMatchObject({
      title: 'Urea is running low',
      body: '2 bags left, reorder level 5 · Hill Farm',
      href: '/dashboard/inventory',
      group: 'stock',
    });
  });

  it('names one animal and counts several', () => {
    const due = { farm: 'Hill Farm', record_type: 'vaccination', animal: 'Cow #12', date: '2026-12-30' };
    expect(describe_('health_due', { ...due, count: 1 })).toMatchObject({ title: 'Vaccination due for Cow #12', body: 'On Wed, 30 Dec · Hill Farm' });
    expect(describe_('health_late', { ...due, count: 40 }).title).toBe('Vaccination overdue for 40 animals');
    expect(describe_('health_due', { ...due, record_type: 'hoof trimming', count: 1 }).title).toBe('hoof trimming due for Cow #12');
  });

  it('shows other messages, and kinds from a newer version, as they were written', () => {
    expect(describe_(null)).toEqual({ title: 'As written', body: 'By hand' });
    expect(describe_('from_the_future')).toEqual({ title: 'As written', body: 'By hand' });
  });

  it('has words for every kind the database creates', () => {
    for (const kind of ['stock_out', 'stock_low', 'expired', 'expiring', 'health_due', 'health_late', 'service_due', 'service_late', 'tasks_late', 'frost', 'heat', 'heavy_rain']) {
      const { title, body } = describe_(kind, { count: 1 });
      expect(title, kind).not.toMatch(/^alerts\.|As written/);
      expect(body, kind).not.toMatch(/^alerts\./);
    }
  });
});

describe('weatherAlerts', () => {
  const farm = { id: 'f1', name: 'Hill Farm' };
  const day = (date: string, low: number, high: number, mm?: number) => ({ date, temperature_min: low, temperature_max: high, condition: '', precipitation_chance: 0, precipitation_mm: mm });
  const alerts = (...days: ReturnType<typeof day>[]) => weatherAlerts(days, farm, 'u1', '2026-12-23');

  it('warns about frost, extreme heat and heavy rain, once per day and kind', () => {
    const found = alerts(day('2026-12-23', 3.6, 18), day('2026-12-24', 25, 41.2, 80));
    expect(found.map((a) => a.dedupe_key)).toEqual(['frost:f1:2026-12-23', 'heat:f1:2026-12-24', 'heavy_rain:f1:2026-12-24']);
    expect(found[0]).toMatchObject({ user_id: 'u1', farm_id: 'f1', params: { farm: 'Hill Farm', date: '2026-12-23', temperature: 4 } });
  });

  it('stays quiet in ordinary weather, without rain figures, for past days and too far ahead', () => {
    expect(alerts(day('2026-12-23', 12, 35, 20), day('2026-12-24', 12, 28))).toEqual([]);
    expect(alerts(day('2026-12-22', 0, 10))).toEqual([]);
    const mild = [23, 24, 25].map((d) => day(`2026-12-${d}`, 12, 28));
    expect(alerts(...mild, day('2026-12-26', 0, 10))).toEqual([]);
  });
});

it('mutedAlerts reads only known groups', () => {
  expect(mutedAlerts({ muted_alerts: ['weather', 'nonsense', 'stock'] })).toEqual(['stock', 'weather']);
  expect(mutedAlerts({ muted_alerts: 'weather' })).toEqual([]);
  expect(mutedAlerts(undefined)).toEqual([]);
  expect(ALERT_GROUPS).toHaveLength(5);
});
