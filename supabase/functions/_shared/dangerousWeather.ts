/**
 * Weather bad enough to warn about, as opposed to the everyday advice on the
 * Weather page. Used by the app, which has a forecast while it is open, and by
 * the send-alerts function, which gets one for people who do not.
 */
export const DANGER = { frostMin: 4, heatMax: 40, heavyRainMm: 50, daysAhead: 3 };

export interface ForecastDay {
  date: string;
  temperature_min: number;
  temperature_max: number;
  precipitation_mm?: number;
}

export interface WeatherAlert {
  user_id: string;
  farm_id: string;
  kind: 'frost' | 'heat' | 'heavy_rain';
  type: 'warning';
  dedupe_key: string;
  title: string;
  message: string;
  params: Record<string, string | number>;
}

/** The alerts a forecast calls for, ready to store. One per farm, day and kind. */
export const weatherAlerts = (forecast: ForecastDay[], farm: { id: string; name: string }, userId: string, today: string): WeatherAlert[] =>
  forecast
    .filter((day) => day.date >= today)
    .slice(0, DANGER.daysAhead)
    .flatMap((day) => {
      const alert = (kind: WeatherAlert['kind'], title: string, params: Record<string, number>): WeatherAlert => ({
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
        ...(day.temperature_min <= DANGER.frostMin ? [alert('frost', `Frost risk: down to ${low}°`, { temperature: low })] : []),
        ...(day.temperature_max >= DANGER.heatMax ? [alert('heat', `Extreme heat: up to ${high}°`, { temperature: high })] : []),
        ...(rain >= DANGER.heavyRainMm ? [alert('heavy_rain', `Heavy rain: about ${rain} mm`, { rain })] : []),
      ];
    });
