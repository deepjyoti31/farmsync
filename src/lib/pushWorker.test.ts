import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import i18next from 'i18next';
import { describe, expect, it, vi } from 'vitest';
import { describeAlert } from './alerts';

type Shown = { title: string; options: { body: string; dir: string; tag: string; lang: string; data: { url: string } } };

const file = (language: string) => JSON.parse(readFileSync(join(__dirname, `../../public/locales/${language}/translation.json`), 'utf8'));

/** Runs public/push-worker.js as a service worker would, and returns what a message puts on screen. */
async function shownFor(message: object | null, stored = true): Promise<Shown> {
  const listeners: Record<string, (event: object) => void> = {};
  let shown: Shown | undefined;
  const response = (path: string) => ({ json: async () => file(path.split('/')[2]) });
  runInNewContext(readFileSync(join(__dirname, '../../public/push-worker.js'), 'utf8'), {
    self: {
      addEventListener: (name: string, listener: (event: object) => void) => { listeners[name] = listener; },
      registration: { showNotification: async (title: string, options: Shown['options']) => { shown = { title, options }; } },
    },
    clients: {},
    caches: { match: async (path: string) => (stored ? response(path) : undefined) },
    fetch: async () => { throw new TypeError('offline'); },
    console: { error: () => {} },
    Intl,
    Date,
  });
  let done: Promise<void> | undefined;
  listeners.push({ data: { json: () => { if (!message) throw new SyntaxError('empty'); return message; } }, waitUntil: (work: Promise<void>) => { done = work; } });
  await done;
  return shown!;
}

const farm = 'River Farm';
const alerts = [
  { kind: 'stock_out', params: { farm, item: 'Urea' } },
  { kind: 'stock_low', params: { farm, item: 'Urea', quantity: 2, unit: 'bags', minimum: 20 } },
  { kind: 'expired', params: { farm, item: 'Seed', date: '2026-12-01' } },
  { kind: 'expiring', params: { farm, item: 'Seed', date: '2026-12-30' } },
  ...[1, 2, 5, 40].flatMap((count) => [
    { kind: 'health_due', params: { farm, record_type: 'vaccination', count, animal: 'Cow #12', date: '2026-12-26' } },
    { kind: 'health_late', params: { farm, record_type: 'deworming', count, animal: 'Cow #12', date: '2026-12-20' } },
    { kind: 'tasks_late', params: { farm, count, task: 'Mend the fence', date: '2026-12-20' } },
  ]),
  { kind: 'service_due', params: { farm, machine: 'Tractor', date: '2026-12-26' } },
  { kind: 'service_late', params: { farm, machine: 'Tractor', date: '2026-12-20' } },
  { kind: 'frost', params: { farm, date: '2026-12-25', temperature: 1 } },
  { kind: 'heat', params: { farm, date: '2026-12-25', temperature: 43 } },
  { kind: 'heavy_rain', params: { farm, date: '2026-12-25', rain: 80 } },
].map((alert, i) => ({ id: `a${i}`, title: 'English title', message: 'English text', ...alert }));

describe.each(['en', 'hi', 'es', 'fr', 'zh', 'ar'])('alerts shown while the app is closed, in %s', (language) => {
  it('say the same as in the app, and open the same page', async () => {
    const inApp = i18next.cloneInstance({ lng: language, resources: { [language]: { translation: file(language) } } });
    i18next.addResourceBundle(language, 'translation', file(language));
    await i18next.changeLanguage(language);
    try {
      for (const alert of alerts) {
        const { title, body, href } = describeAlert(alert, inApp.t, language);
        const shown = await shownFor({ language, alert });
        expect(shown.title, alert.kind).toBe(title);
        expect(shown.options.body, alert.kind).toBe(body);
        expect(shown.options.data.url, alert.kind).toBe(href);
        expect(`${shown.title} ${shown.options.body}`).not.toMatch(/\{\{|undefined/);
      }
    } finally {
      await i18next.changeLanguage('en');
    }
  });
});

describe('other messages', () => {
  it('sum up many alerts, right to left in Arabic', async () => {
    expect(await shownFor({ language: 'en', count: 6 })).toMatchObject({ title: '6 things need attention', options: { data: { url: '/dashboard/notifications' }, dir: 'ltr' } });
    expect((await shownFor({ language: 'ar', count: 6 })).options.dir).toBe('rtl');
  });
  it('confirm that alerts arrive', async () => {
    expect((await shownFor({ language: 'hi', test: true })).title).toBe(file('hi').push.test_title);
  });
  it('are shown in English when the texts are not at hand', async () => {
    expect(await shownFor({ language: 'hi', alert: alerts[0] }, false)).toMatchObject({ title: 'English title', options: { body: 'English text' } });
  });
  it('always show something, since browsers punish silence', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await shownFor(null)).title).toBe('FarmSync');
  });
});
