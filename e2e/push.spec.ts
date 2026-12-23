import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures';

/** Stands in for the browser's push service, which a test browser is not connected to. Outlives a reload, like the real one. */
const fakePushService = (page: Page) =>
  page.addInitScript(() => {
    const KEY = 'test.push';
    const subscription = (endpoint: string) => ({
      endpoint,
      toJSON: () => ({ endpoint, keys: { p256dh: 'device-key', auth: 'device-secret' } }),
      unsubscribe: async () => (localStorage.removeItem(KEY), true),
    });
    Object.assign(PushManager.prototype, {
      subscribe: async ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
        if (applicationServerKey.length !== 65) throw new Error('not a public key');
        const endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`;
        localStorage.setItem(KEY, endpoint);
        return subscription(endpoint);
      },
      getSubscription: async () => (localStorage.getItem(KEY) ? subscription(localStorage.getItem(KEY)!) : null),
    });
  });

/** Hand a message to the service worker, as the browser does when one arrives. */
const deliver = async (context: BrowserContext, page: Page, message: object) => {
  const session = await context.newCDPSession(page);
  const registered = new Promise<string>((resolve) => {
    session.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => registrations[0] && resolve(registrations[0].registrationId));
  });
  await session.send('ServiceWorker.enable');
  await session.send('ServiceWorker.deliverPushMessage', { origin: new URL(page.url()).origin, registrationId: await registered, data: JSON.stringify(message) });
};

const shown = (page: Page) =>
  page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(({ title, body, data }) => ({ title, body, url: data.url })));

// The slim browser the other tests run in cannot show notifications.
test.use({ channel: 'chromium', permissions: ['notifications'] });

test('alerts can be switched on for a device, and leave it with whoever signs out', async ({ farmer, page }) => {
  await fakePushService(page);
  await farmer.start('/dashboard/settings');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.getByRole('tab', { name: 'Notifications' }).click();
  await page.getByRole('switch', { name: 'Send alerts to this device' }).click();
  await expect(page.getByRole('switch', { name: 'Send alerts to this device' })).toBeChecked();
  expect(await farmer.rows('push_subscriptions')).toMatchObject([{ user_id: farmer.id, p256dh: 'device-key', auth: 'device-secret', language: 'en', time_zone: expect.stringMatching(/^Asia\/(Kolkata|Calcutta)$/) }]);

  await page.getByRole('button', { name: 'Send a test alert' }).click();
  await expect(page.getByText('Sent. It should appear within a minute.').first()).toBeVisible();

  // Alerts come in the language the device uses now.
  await page.getByRole('button', { name: 'Language: English' }).click();
  await page.getByRole('menuitem', { name: 'हिंदी' }).click();
  await expect.poll(async () => (await farmer.rows('push_subscriptions'))[0].language).toBe('hi');

  await page.reload();
  await page.getByRole('button', { name: /Asha/ }).click();
  // In Hindi by now; signing out is the last entry.
  await page.getByRole('menuitem').last().click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await farmer.rows('push_subscriptions')).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('test.push'))).toBeNull();
});

test('an alert that arrives without a signal is shown in the language of the device, and opens the right page', async ({ farmer, page, context }) => {
  await farmer.start('/dashboard');
  await expect(page.getByText('24°')).toBeVisible();
  await farmer.readyForOffline();
  await page.reload();
  await farmer.goOffline();

  await deliver(context, page, {
    language: 'hi',
    alert: { id: 'a1', kind: 'stock_low', title: 'Urea is running low', message: '', params: { item: 'यूरिया', quantity: 2, unit: 'bags', minimum: 20, farm: 'नदी फार्म' } },
  });
  await expect.poll(() => shown(page)).toEqual([{ title: 'यूरिया कम बचा है', body: '2 बोरी बचा है, दोबारा मँगाने का स्तर 20 · नदी फार्म', url: '/dashboard/inventory' }]);

  const [worker] = context.serviceWorkers();
  await worker.evaluate(async () => {
    const scope = self as unknown as { registration: ServiceWorkerRegistration } & EventTarget;
    const [notification] = await scope.registration.getNotifications();
    const Clicked = (self as unknown as { NotificationEvent: new (type: string, init: object) => Event }).NotificationEvent;
    scope.dispatchEvent(new Clicked('notificationclick', { notification }));
  });
  await expect(page).toHaveURL(/\/dashboard\/inventory$/);
  expect(await shown(page)).toEqual([]);
});
