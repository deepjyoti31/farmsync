import { t } from 'i18next';
import { DANGER } from '../../supabase/functions/_shared/dangerousWeather';
import { format, parseISO } from 'date-fns';

export interface ForecastDayLike {
  date: string;
  temperature_min: number;
  temperature_max: number;
  condition: string;
  precipitation_chance: number;
  /** Missing until the get-weather function has been redeployed. */
  precipitation_mm?: number;
}

export interface CurrentLike {
  temperature: number;
  humidity: number;
  wind_speed: number;
  condition: string;
}

export type AdviceKind = 'spray' | 'irrigate' | 'heat' | 'frost' | 'harvest';
export type AdviceTone = 'go' | 'wait';

export interface Advice {
  kind: AdviceKind;
  tone: AdviceTone;
  title: string;
  detail: string;
}

/** Thresholds behind the advice. Simple, conservative rules of thumb; not agronomic advice for a specific crop. */
export const WEATHER_RULES = {
  wetChance: 60,
  sprayMaxWind: 15,
  heatMax: 35,
  frostMin: DANGER.frostMin,
};

/** Weekday of a yyyy-MM-dd date in local time (new Date() would read it as UTC midnight). */
const dayName = (iso: string) => format(parseISO(iso), 'EEEE');

/** Plain-language advice for field work from the current conditions and the next few days. */
export function fieldWorkAdvice(current: CurrentLike, forecast: ForecastDayLike[]): Advice[] {
  const r = WEATHER_RULES;
  const out: Advice[] = [];
  const next2 = forecast.slice(0, 2);
  const wetSoon = next2.find((d) => d.precipitation_chance >= r.wetChance);
  const wetWeek = forecast.find((d) => d.precipitation_chance >= r.wetChance);

  if (current.wind_speed > r.sprayMaxWind) {
    out.push({ kind: 'spray', tone: 'wait', title: t('weather.too_windy_to_spray'), detail: t('weather.wind_is_km_h_spray_drifts', { windspeed: current.wind_speed, sprayMaxWind: r.sprayMaxWind }) });
  } else if (wetSoon) {
    out.push({ kind: 'spray', tone: 'wait', title: t('weather.hold_off_spraying'), detail: t('weather.rain_is_likely_and_could_wash', { date: dayName(wetSoon.date), precipitationchance: wetSoon.precipitation_chance }) });
  } else {
    out.push({ kind: 'spray', tone: 'go', title: t('weather.good_for_spraying'), detail: t('weather.light_wind_km_h_and_no', { windspeed: current.wind_speed }) });
  }

  if (wetWeek) {
    out.push({ kind: 'irrigate', tone: 'wait', title: t('weather.rain_on_the_way'), detail: t('weather.has_a_chance_of_rain_you', { date: dayName(wetWeek.date), precipitationchance: wetWeek.precipitation_chance }) });
  } else {
    out.push({ kind: 'irrigate', tone: 'go', title: t('weather.dry_week_ahead'), detail: t('weather.no_day_has_a_good_chance') });
  }

  const hot = forecast.find((d) => d.temperature_max >= r.heatMax);
  if (hot) {
    out.push({ kind: 'heat', tone: 'wait', title: t('weather.hot_on', { date: dayName(hot.date) }), detail: t('weather.up_to_irrigate_early_or_late', { temperaturemax: Math.round(hot.temperature_max) }) });
  }

  const cold = forecast.find((d) => d.temperature_min <= r.frostMin);
  if (cold) {
    out.push({ kind: 'frost', tone: 'wait', title: t('weather.frost_risk_on', { date: dayName(cold.date) }), detail: t('weather.down_to_cover_seedlings_and_avoid', { temperaturemin: Math.round(cold.temperature_min) }) });
  }

  const dryRun = forecast.slice(0, 3).every((d) => d.precipitation_chance < 30);
  if (dryRun && forecast.length >= 3) {
    out.push({ kind: 'harvest', tone: 'go', title: t('weather.three_dry_days'), detail: t('weather.a_good_window_for_harvesting_threshing') });
  }

  return out;
}

/**
 * Whether a saved forecast is recent enough to show. Records stay on the device
 * for two weeks, but last week's weather must not pass for today's.
 */
export const isCurrentForecast = (updatedAt: number, now = Date.now()): boolean => now - updatedAt < 24 * 60 * 60 * 1000;
