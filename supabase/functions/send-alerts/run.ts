import { weatherAlerts, type ForecastDay, type WeatherAlert } from '../_shared/dangerousWeather.ts';
import type { PushResult, PushTarget } from '../_shared/webPush.ts';

/**
 * Hours of the day, where the user is, at which alerts go out: before the
 * day's work, at noon, and while there is still time to cover seedlings for
 * the night. The function is called every hour and picks who it is time for.
 */
export const SEND_HOURS = [6, 12, 17];
/** The forecast hardly changes over midday. */
export const WEATHER_HOURS = [6, 17];

/** Up to this many alerts are shown one by one; more become one message. */
const ONE_BY_ONE = 3;
/** Users worked on at the same time. */
const AT_ONCE = 8;

export interface Subscription extends PushTarget {
  id: string;
  user_id: string;
  language: string;
  time_zone: string;
  created_at: string;
}

export interface Alert {
  id: string;
  kind: string | null;
  type: string;
  title: string;
  message: string | null;
  params: unknown;
}

export interface WeatherFarm {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
}

/** Everything outside this file, so the schedule can be tested without a server. */
export interface Outside {
  refresh(userId: string, today: string): Promise<void>;
  weatherFarms(userId: string): Promise<WeatherFarm[]>;
  forecast(place: { latitude: number; longitude: number }): Promise<ForecastDay[]>;
  /** Alerts the user has already, read or dismissed ones included, are left as they are. */
  saveWeather(alerts: WeatherAlert[]): Promise<void>;
  /** Alerts made since `since` that were neither read nor sent. */
  unsent(userId: string, since: string): Promise<Alert[]>;
  markSent(alertIds: string[]): Promise<void>;
  forget(subscriptionIds: string[]): Promise<void>;
  send(target: PushTarget, message: string): Promise<PushResult>;
}

/** Date and hour in a time zone. One the server does not know counts as UTC. */
export function localTime(timeZone: string, now: Date): { date: string; hour: number } {
  const format = (zone: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = format(timeZone);
  } catch {
    parts = format('UTC');
  }
  const get = (type: string) => parts.find((part) => part.type === type)!.value;
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) };
}

const URGENT_FIRST = ['alert', 'warning', 'info'];

/** What to send for these alerts. public/push-worker.js puts it into words, in the language of the device. */
export function messagesFor(alerts: Alert[], language: string): string[] {
  if (alerts.length > ONE_BY_ONE) return [JSON.stringify({ language, count: alerts.length })];
  const rank = (alert: Alert) => URGENT_FIRST.indexOf(alert.type) + 1 || URGENT_FIRST.length + 1;
  return [...alerts]
    // The last one to arrive is on top.
    .sort((a, b) => rank(b) - rank(a))
    .map(({ id, kind, params, title, message }) => JSON.stringify({ language, alert: { id, kind, params, title, message } }));
}

export async function run(subscriptions: Subscription[], outside: Outside, now: Date = new Date()) {
  const result = { users: 0, sent: 0, gone: 0, failed: 0 };

  const devices = new Map<string, Subscription[]>();
  for (const subscription of subscriptions) devices.set(subscription.user_id, [...(devices.get(subscription.user_id) ?? []), subscription]);

  // Farms next to each other share a forecast. Two decimals are about a kilometre.
  const forecasts = new Map<string, Promise<ForecastDay[]>>();
  const forecastAt = ({ latitude, longitude }: WeatherFarm) => {
    const place = { latitude: Number(Number(latitude).toFixed(2)), longitude: Number(Number(longitude).toFixed(2)) };
    const key = `${place.latitude},${place.longitude}`;
    if (!forecasts.has(key)) forecasts.set(key, outside.forecast(place));
    return forecasts.get(key)!;
  };

  const serve = async (userId: string, targets: Subscription[]) => {
    // The device set up last says where the user is now.
    const newest = targets.reduce((a, b) => (a.created_at > b.created_at ? a : b));
    const { date, hour } = localTime(newest.time_zone, now);
    if (!SEND_HOURS.includes(hour)) return;
    result.users += 1;

    await outside.refresh(userId, date);
    if (WEATHER_HOURS.includes(hour)) {
      try {
        for (const farm of await outside.weatherFarms(userId)) {
          const alerts = weatherAlerts(await forecastAt(farm), farm, userId, date);
          if (alerts.length > 0) await outside.saveWeather(alerts);
        }
      } catch (error) {
        // Stock, animals and tasks can still be sent without a forecast.
        console.error('No weather alerts for', userId, error);
      }
    }

    // What was there before alerts were switched on is in the app, not news.
    const since = targets.reduce((a, b) => (a.created_at < b.created_at ? a : b)).created_at;
    const alerts = await outside.unsent(userId, since);
    if (alerts.length === 0) return;

    const gone: string[] = [];
    let reached = false;
    for (const target of targets) {
      for (const message of messagesFor(alerts, target.language)) {
        const outcome = await outside.send(target, message);
        result[outcome] += 1;
        if (outcome === 'sent') reached = true;
        if (outcome === 'gone') {
          gone.push(target.id);
          break;
        }
      }
    }
    if (gone.length > 0) await outside.forget(gone);
    // Left unmarked when no device could be reached, to try again at the next hour of the day.
    if (reached) await outside.markSent(alerts.map((alert) => alert.id));
  };

  const users = [...devices];
  for (let i = 0; i < users.length; i += AT_ONCE) {
    await Promise.all(
      users.slice(i, i + AT_ONCE).map(([userId, targets]) =>
        // One account in trouble must not keep the others waiting.
        serve(userId, targets).catch((error) => {
          console.error('Alerts failed for', userId, error);
          result.failed += 1;
        }),
      ),
    );
  }
  return result;
}
