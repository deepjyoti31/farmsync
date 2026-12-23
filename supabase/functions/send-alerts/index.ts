import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sameSecret } from "../_shared/secret.ts";
import { sendPush, type VapidKeys } from "../_shared/webPush.ts";
import { forecastUrl, toWeather } from "../get-weather/weather.ts";
import { run, type Outside, type Subscription } from "./run.ts";

/**
 * Sends alerts to phones while the app is closed.
 *
 * Called every hour by a schedule in the database, with CRON_SECRET in the
 * x-cron-secret header, or by a signed-in user, who gets a test message on
 * their own devices. Deploy with --no-verify-jwt: the schedule has no user.
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const PAGE = 1000;

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const env = (name: string) => Deno.env.get(name) ?? '';
  const keys: VapidKeys = { publicKey: env('VAPID_PUBLIC_KEY'), privateKey: env('VAPID_PRIVATE_KEY'), subject: env('VAPID_SUBJECT') };
  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

  try {
    const scheduled = await sameSecret(req.headers.get('x-cron-secret'), env('CRON_SECRET'));
    const token = req.headers.get('authorization')?.replace(/^Bearer /i, '');
    const user = !scheduled && token ? (await db.auth.getUser(token)).data.user : null;
    if (!scheduled && !user) return json(401, { error: 'Not allowed' });
    if (!keys.publicKey || !keys.privateKey || !keys.subject) return json(500, { error: 'VAPID keys are not set' });

    const subscriptions: Subscription[] = [];
    for (let from = 0; ; from += PAGE) {
      const query = db.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth, language, time_zone, created_at').order('id').range(from, from + PAGE - 1);
      const { data, error } = await (user ? query.eq('user_id', user.id) : query);
      if (error) throw error;
      subscriptions.push(...data);
      if (data.length < PAGE) break;
    }

    const check = async (query: PromiseLike<{ error: unknown }>) => {
      const { error } = await query;
      if (error) throw error;
    };
    const forget = (ids: string[]) => check(db.from('push_subscriptions').delete().in('id', ids));

    if (user) {
      let sent = 0;
      for (const target of subscriptions) {
        const outcome = await sendPush(target, JSON.stringify({ language: target.language, test: true }), keys, 600);
        if (outcome === 'sent') sent += 1;
        if (outcome === 'gone') await forget([target.id]);
      }
      return json(200, { sent });
    }

    const outside: Outside = {
      refresh: (userId, today) => check(db.rpc('refresh_alerts_for', { p_user: userId, p_today: today })),
      weatherFarms: async (userId) => {
        const { data, error } = await db.rpc('weather_farms_for', { p_user: userId });
        if (error) throw error;
        return data;
      },
      forecast: async (place) => {
        const response = await fetch(forecastUrl(env('WEATHER_API_KEY'), place));
        if (!response.ok) throw new Error(`Weather service answered ${response.status}`);
        return toWeather(await response.json()).forecast;
      },
      saveWeather: (alerts) => check(db.from('notifications').upsert(alerts, { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true })),
      unsent: async (userId, since) => {
        const { data, error } = await db
          .from('notifications')
          .select('id, kind, type, title, message, params')
          .eq('user_id', userId)
          .eq('read', false)
          .eq('dismissed', false)
          .is('pushed_at', null)
          .gte('created_at', since)
          .order('created_at', { ascending: false })
          .limit(50);
        if (error) throw error;
        return data;
      },
      markSent: (ids) => check(db.from('notifications').update({ pushed_at: new Date().toISOString() }).in('id', ids)),
      forget,
      send: (target, message) => sendPush(target, message, keys),
    };
    const result = await run(subscriptions, outside);
    console.log('Alerts sent:', JSON.stringify(result));
    return json(200, result);
  } catch (error) {
    console.error('Error sending alerts:', error);
    return json(500, { error: 'Internal server error' });
  }
});
