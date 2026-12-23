import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { mutedAlerts, weatherAlerts } from '@/lib/alerts';
import { toDateValue } from '@/lib/dateRanges';
import type { ForecastDayLike } from '@/lib/weatherAdvice';

/** Moving to another page checks again, but not more often than this. */
const FRESH_MS = 60_000;

/** Keeps the signed-in user's alerts in step with their farms, for as long as the app is open. */
export function useAlertRefresh() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { pathname } = useLocation();

  const { data: changed, dataUpdatedAt, refetch } = useQuery({
    queryKey: ['alerts', user?.id],
    enabled: !!user,
    staleTime: FRESH_MS,
    refetchInterval: 15 * 60_000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('refresh_alerts', { p_today: toDateValue(new Date()) });
      if (error) throw error;
      return data ?? 0;
    },
  });

  useEffect(() => {
    if (changed) void queryClient.invalidateQueries({ queryKey: ['notifications'] });
  }, [changed, dataUpdatedAt, queryClient]);

  useEffect(() => {
    if (dataUpdatedAt > 0 && Date.now() - dataUpdatedAt > FRESH_MS) void refetch();
    // Only when the page changes: something may just have been dealt with there.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
}

/** Warns about dangerous weather in a forecast that has just been loaded. */
export function useWeatherAlerts(farm: { id: string; name: string } | null, forecast: ForecastDayLike[] | undefined) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const muted = mutedAlerts(user?.user_metadata).includes('weather');
  const userId = user?.id;
  const farmId = farm?.id;
  const farmName = farm?.name;

  useEffect(() => {
    if (!userId || !farmId || !farmName || !forecast || muted) return;
    const alerts = weatherAlerts(forecast, { id: farmId, name: farmName }, userId, toDateValue(new Date()));
    if (alerts.length === 0) return;
    // Alerts that exist, read or dismissed ones included, are left as they are.
    void supabase
      .from('notifications')
      .upsert(alerts, { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true })
      .select('id')
      .then(({ data }) => {
        if (data?.length) void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      });
  }, [userId, farmId, farmName, forecast, muted, queryClient]);
}
