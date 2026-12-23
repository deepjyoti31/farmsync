import { supabase } from '@/integrations/supabase/client';

/**
 * Alerts on this device while the app is closed. The browser gives the device
 * an address at its push service; that is stored with the account, and the
 * send-alerts function writes to it.
 */

/** Set when the site is built. Without it the site cannot send anything, and Settings does not offer it. */
const PUBLIC_KEY: string = import.meta.env.VITE_VAPID_PUBLIC_KEY ?? '';

export type PushState =
  /** This installation of FarmSync has no key, or the browser cannot do it. */
  | 'unavailable'
  /** iPhones and iPads allow it only for apps on the home screen. */
  | 'install_first'
  /** The person said no; only the browser's own settings can change that. */
  | 'blocked'
  | 'off'
  | 'on';

const isApplePhone = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

const currentSubscription = async (): Promise<PushSubscription | null> => {
  const registration = await navigator.serviceWorker?.getRegistration();
  return (await registration?.pushManager?.getSubscription()) ?? null;
};

export async function pushState(): Promise<PushState> {
  if (!PUBLIC_KEY) return 'unavailable';
  if (!('PushManager' in window) || !('Notification' in window) || !('serviceWorker' in navigator)) {
    return isApplePhone() && !isInstalled() ? 'install_first' : 'unavailable';
  }
  if (Notification.permission === 'denied') return 'blocked';
  // There is no service worker while developing (npm run dev).
  if (!(await navigator.serviceWorker.getRegistration())) return 'unavailable';
  return Notification.permission === 'granted' && (await currentSubscription()) ? 'on' : 'off';
}

const keyBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));

const save = async (subscription: PushSubscription, userId: string, language: string) => {
  const { endpoint, keys } = subscription.toJSON();
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: userId,
      endpoint: endpoint!,
      p256dh: keys!.p256dh,
      auth: keys!.auth,
      language,
      time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'endpoint' },
  );
  if (error) throw error;
};

/** Ask for permission and switch alerts on. Call it from a tap: browsers ignore the question otherwise. */
export async function turnPushOn(userId: string, language: string): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted') return pushState();
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUBLIC_KEY) });
  try {
    await save(subscription, userId, language);
  } catch (error) {
    // Known to the browser but not to the server, it would look switched on and stay silent.
    await subscription.unsubscribe();
    throw error;
  }
  return 'on';
}

/**
 * Switch alerts off on this device, also when signing out: the next person to
 * hold the phone must not see them. Works without a signal, since the push
 * service then refuses the address and the server forgets it.
 */
export async function turnPushOff(): Promise<void> {
  const subscription = await currentSubscription().catch(() => null);
  if (!subscription) return;
  const { endpoint } = subscription;
  await subscription.unsubscribe();
  await supabase.from('push_subscriptions').delete().eq('endpoint', endpoint);
}

/**
 * Keep the stored language and time zone up to date, and take alerts off a
 * device that now belongs to someone else.
 */
export async function syncPush(userId: string, language: string): Promise<void> {
  const subscription = await currentSubscription().catch(() => null);
  if (!subscription) return;
  const { data, error } = await supabase.from('push_subscriptions').select('user_id').eq('endpoint', subscription.endpoint);
  if (error) return;
  // Others' subscriptions are not visible, so this one was made by another person, or forgotten by the server.
  if (data.length === 0) await subscription.unsubscribe();
  else await save(subscription, userId, language).catch(() => undefined);
}

/** Send a message to this person's devices, to see that it arrives. Returns how many it was sent to. */
export async function testPush(): Promise<number> {
  const { data, error } = await supabase.functions.invoke('send-alerts', { body: {} });
  if (error) throw error;
  return Number(data?.sent ?? 0);
}
