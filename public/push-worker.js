/*
 * Shows alerts that arrive while the app is closed. Loaded into the service
 * worker (importScripts in vite.config.ts), so it is plain JavaScript without
 * imports.
 *
 * The server sends what an alert is about, not its text. The words come from
 * the translation files stored with the app, in the language the device last
 * used. src/lib/pushWorker.test.ts checks that they are the same words as in
 * the app.
 */
/* global self, clients, caches */

const PAGES = {
  stock_out: 'inventory', stock_low: 'inventory', expired: 'inventory', expiring: 'inventory',
  health_due: 'livestock', health_late: 'livestock',
  service_due: 'equipment', service_late: 'equipment',
  tasks_late: 'tasks',
  frost: 'weather', heat: 'weather', heavy_rain: 'weather',
};

const loadTexts = async (language) => {
  const path = `/locales/${language}/translation.json`;
  // The stored file has a version in its address.
  const response = (await caches.match(path, { ignoreSearch: true })) || (await fetch(path));
  return response.json();
};

/** A text by its key, in the plural form for `count`, with the values filled in. */
const textFor = (texts, language, key, values) => {
  const at = (path) => path.split('.').reduce((found, part) => found && found[part], texts);
  const text = at(`${key}_${new Intl.PluralRules(language).select(Number(values.count))}`) || at(`${key}_other`) || at(key);
  return typeof text === 'string' ? text.replace(/\{\{(\w+)\}\}/g, (whole, name) => (name in values ? String(values[name]) : '')) : undefined;
};

const nameFor = (texts, value) => {
  const key = value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return texts.names[key] || (/^[a-z_]+$/.test(value) ? value.replace(/_/g, ' ') : value);
};

/** What to show for a message: title, text and the page to open. */
const describe = (message, texts) => {
  const language = message.language;
  if (message.test) return { title: texts.push.test_title, body: texts.push.test_body, page: 'notifications' };
  if (message.count) {
    return { title: textFor(texts, language, 'push.several', { count: message.count }), body: texts.push.several_body, page: 'notifications' };
  }
  const alert = message.alert;
  const params = alert.params || {};
  const values = { ...params, count: Number(params.count === undefined ? 1 : params.count) };
  if (typeof params.date === 'string') {
    values.date = new Date(`${params.date}T00:00:00`).toLocaleDateString(language, { weekday: 'short', day: 'numeric', month: 'short' });
  }
  if (params.record_type) values.record = nameFor(texts, String(params.record_type));
  if (params.unit) values.unit = nameFor(texts, String(params.unit));
  return {
    title: textFor(texts, language, `alerts.${alert.kind}.title`, values) || alert.title,
    body: textFor(texts, language, `alerts.${alert.kind}.body`, values) || alert.message || '',
    page: PAGES[alert.kind] || 'notifications',
  };
};

const show = async (message) => {
  // Whatever happens, something has to be shown: browsers stop delivering to apps that receive silently.
  let view = { title: (message.alert && message.alert.title) || 'FarmSync', body: (message.alert && message.alert.message) || '', page: 'notifications' };
  try {
    view = describe(message, await loadTexts(message.language));
  } catch (error) {
    console.error('Alert shown in English:', error);
  }
  await self.registration.showNotification(view.title, {
    body: view.body,
    lang: message.language,
    dir: message.language === 'ar' ? 'rtl' : 'ltr',
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    // The same alert again replaces the one on screen.
    tag: message.alert ? message.alert.id : message.test ? 'test' : 'several',
    data: { url: `/dashboard/${view.page}` },
  });
};

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data.json();
  } catch {
    // An empty or damaged message still has to be shown as something.
  }
  event.waitUntil(show({ language: 'en', ...message }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data.url;
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      const open = windows[0];
      if (!open) return clients.openWindow(url);
      await open.focus().catch(() => {});
      return open.navigate(url).catch(() => clients.openWindow(url));
    }),
  );
});
