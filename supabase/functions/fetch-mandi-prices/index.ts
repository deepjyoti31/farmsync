import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { sameSecret } from "../_shared/secret.ts";
import { load, pageUrl, SOURCE, type PriceRow } from "./prices.ts";

/**
 * Loads the government's mandi prices into market_data, for the states people
 * farm in. Called by a schedule in the database with CRON_SECRET in the
 * x-cron-secret header. Deploy with --no-verify-jwt: the schedule has no user.
 */

/** Prices older than this are of no use to anyone and are removed. */
const KEEP_DAYS = 45;
const TRIES = 3;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

serve(async (req) => {
  const env = (name: string) => Deno.env.get(name) ?? '';
  if (!(await sameSecret(req.headers.get('x-cron-secret'), env('CRON_SECRET')))) return json(401, { error: 'Not allowed' });
  const apiKey = env('DATA_GOV_IN_API_KEY');
  if (!apiKey) return json(500, { error: 'DATA_GOV_IN_API_KEY is not set' });

  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  try {
    const result = await load({
      farmStates: async () => {
        const { data, error } = await db.rpc('farm_states');
        if (error) throw error;
        return data;
      },
      // The service is often slow or busy, so ask again before giving up.
      page: async (offset) => {
        for (let attempt = 1; attempt <= TRIES; attempt += 1) {
          try {
            const response = await fetch(pageUrl(apiKey, offset), { signal: AbortSignal.timeout(25_000) });
            const body = response.ok ? await response.json() : null;
            if (Array.isArray(body?.records)) return { total: Number(body.total) || 0, records: body.records };
            // The address holds the key, so only the answer is logged.
            console.error('data.gov.in answered', response.status, JSON.stringify(body?.message ?? body?.error ?? ''));
          } catch (error) {
            console.error('data.gov.in did not answer:', (error as Error).name);
          }
          await pause(attempt * 2000);
        }
        return null;
      },
      save: async (rows: PriceRow[]) => {
        const { error } = await db.from('market_data').upsert(rows, { onConflict: 'source,price_date,state,district,market_location,crop_name,variety,grade' });
        if (error) throw error;
      },
    });

    const oldest = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
    const { error } = await db.from('market_data').delete().eq('source', SOURCE).lt('price_date', oldest);
    if (error) throw error;

    console.log('Mandi prices:', JSON.stringify(result));
    return json(result.complete ? 200 : 502, result);
  } catch (error) {
    console.error('Error loading mandi prices:', error);
    return json(500, { error: 'Internal server error' });
  }
});
