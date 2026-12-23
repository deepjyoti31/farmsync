import { named } from './names';
import type { TFunction } from 'i18next';
import type { Tables, TablesInsert } from '@/integrations/supabase/types';
import { WEATHER_RULES, type ForecastDayLike } from './weatherAdvice';

export type NotificationRow = Tables<'notifications'>;

/** What can be switched off in Settings. The same names are used by refresh_alerts() in the database. */
export const ALERT_GROUPS = ['stock', 'health', 'equipment', 'tasks', 'weather'] as const;
export type AlertGroup = (typeof ALERT_GROUPS)[number];

const KINDS: Record<string, { group: AlertGroup; href: string }> = {
  stock_out: { group: 'stock', href: '/dashboard/inventory' },
  stock_low: { group: 'stock', href: '/dashboard/inventory' },
  expired: { group: 'stock', href: '/dashboard/inventory' },
  expiring: { group: 'stock', href: '/dashboard/inventory' },
  health_due: { group: 'health', href: '/dashboard/livestock' },
  health_late: { group: 'health', href: '/dashboard/livestock' },
  service_due: { group: 'equipment', href: '/dashboard/equipment' },
  service_late: { group: 'equipment', href: '/dashboard/equipment' },
  tasks_late: { group: 'tasks', href: '/dashboard/tasks' },
  frost: { group: 'weather', href: '/dashboard/weather' },
  heat: { group: 'weather', href: '/dashboard/weather' },
  heavy_rain: { group: 'weather', href: '/dashboard/weather' },
};

export interface AlertView {
  title: string;
  body: string;
  /** Where to deal with it. */
  href?: string;
  group?: AlertGroup;
}

/** An alert in the reader's language. Messages without a kind are shown as they were written. */
export const describeAlert = (row: Pick<NotificationRow, 'kind' | 'params' | 'title' | 'message'>, t: TFunction, language: string): AlertView => {
  const kind = row.kind ? KINDS[row.kind] : undefined;
  if (!kind) return { title: row.title, body: row.message ?? '' };

  const params = (row.params ?? {}) as Record<string, string | number>;
  const values: Record<string, string | number> = { ...params, count: Number(params.count ?? 1) };
  if (typeof params.date === 'string') {
    // A calendar date: read as local time, or it can shift by a day.
    values.date = new Date(`${params.date}T00:00:00`).toLocaleDateString(language, { weekday: 'short', day: 'numeric', month: 'short' });
  }
  if (params.record_type) values.record = named(String(params.record_type));
  if (params.unit) values.unit = named(String(params.unit));
  return { ...kind, title: t(`alerts.${row.kind}.title`, values), body: t(`alerts.${row.kind}.body`, values) };
};

/** Weather bad enough to warn about, as opposed to the everyday advice on the Weather page. */
const DANGER = { heatMax: 40, heavyRainMm: 50, daysAhead: 3 };

type Day = ForecastDayLike & { precipitation_mm?: number };

/** The alerts a forecast calls for, ready to store. One per farm, day and kind. */
export const weatherAlerts = (
  forecast: Day[],
  farm: { id: string; name: string },
  userId: string,
  today: string,
): TablesInsert<'notifications'>[] =>
  forecast
    .filter((day) => day.date >= today)
    .slice(0, DANGER.daysAhead)
    .flatMap((day) => {
      const alert = (kind: string, title: string, params: Record<string, number>) => ({
        user_id: userId,
        farm_id: farm.id,
        kind,
        type: 'warning',
        dedupe_key: `${kind}:${farm.id}:${day.date}`,
        title,
        message: `${day.date}, ${farm.name}`,
        params: { farm: farm.name, date: day.date, ...params },
      });
      const low = Math.round(day.temperature_min);
      const high = Math.round(day.temperature_max);
      const rain = Math.round(day.precipitation_mm ?? 0);
      return [
        ...(day.temperature_min <= WEATHER_RULES.frostMin ? [alert('frost', `Frost risk: down to ${low}°`, { temperature: low })] : []),
        ...(day.temperature_max >= DANGER.heatMax ? [alert('heat', `Extreme heat: up to ${high}°`, { temperature: high })] : []),
        ...(rain >= DANGER.heavyRainMm ? [alert('heavy_rain', `Heavy rain: about ${rain} mm`, { rain })] : []),
      ];
    });

/** The alert groups a user has switched off. */
export const mutedAlerts = (metadata: Record<string, unknown> | undefined): AlertGroup[] => {
  const muted = metadata?.muted_alerts;
  return Array.isArray(muted) ? ALERT_GROUPS.filter((group) => muted.includes(group)) : [];
};
