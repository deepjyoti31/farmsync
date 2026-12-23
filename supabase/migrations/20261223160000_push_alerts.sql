-- Part 14: Alerts on the phone when the app is closed
--
-- Alerts were made only while someone had the app open. The send-alerts
-- function now does the same on a schedule, for people who asked for alerts on
-- a device, and sends what is new there.
--
-- Idempotent: safe to re-run.

-- One row for each device a user wants alerts on.
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    -- Where the browser's push service takes messages for the device, and the keys to encrypt them with.
    endpoint TEXT NOT NULL UNIQUE CHECK (endpoint LIKE 'https://%' AND length(endpoint) <= 1000),
    p256dh TEXT NOT NULL CHECK (length(p256dh) <= 200),
    auth TEXT NOT NULL CHECK (length(auth) <= 100),
    language TEXT NOT NULL DEFAULT 'en' CHECK (length(language) <= 20),
    -- Alerts are sent at sensible hours of the day where the device is.
    time_zone TEXT NOT NULL DEFAULT 'UTC' CHECK (length(time_zone) <= 60),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON public.push_subscriptions(user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Own push subscriptions" ON public.push_subscriptions;
CREATE POLICY "Own push subscriptions" ON public.push_subscriptions
    FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;

-- When the alert was sent to the user's devices. Each is sent once.
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS pushed_at TIMESTAMPTZ;

-- refresh_alerts() for someone who does not have the app open. It works on the
-- farms of whoever calls it, so this calls it in their name.
CREATE OR REPLACE FUNCTION public.refresh_alerts_for(p_user UUID, p_today DATE)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_sub TEXT := current_setting('request.jwt.claim.sub', true);
    v_claims TEXT := current_setting('request.jwt.claims', true);
    v_changed INTEGER;
BEGIN
    PERFORM set_config('request.jwt.claim.sub', p_user::text, true);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
    v_changed := refresh_alerts(p_today);
    PERFORM set_config('request.jwt.claim.sub', COALESCE(v_sub, ''), true);
    PERFORM set_config('request.jwt.claims', COALESCE(v_claims, ''), true);
    RETURN v_changed;
END;
$$;

-- The farms whose weather a user wants to be warned about: none when weather
-- alerts are switched off in Settings.
CREATE OR REPLACE FUNCTION public.weather_farms_for(p_user UUID)
RETURNS TABLE (id UUID, name TEXT, latitude NUMERIC, longitude NUMERIC)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT f.id, f.name, f.gps_latitude::numeric, f.gps_longitude::numeric
    FROM farms f
    WHERE f.gps_latitude IS NOT NULL AND f.gps_longitude IS NOT NULL
      AND (f.user_id = p_user
           OR EXISTS (SELECT 1 FROM organization_members m WHERE m.organization_id = f.organization_id AND m.user_id = p_user))
      AND NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user AND u.raw_user_meta_data -> 'muted_alerts' ? 'weather')
$$;

-- Both act for any user, so only the function that runs on the schedule may call them.
REVOKE ALL ON FUNCTION public.refresh_alerts_for(UUID, DATE) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.weather_farms_for(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_alerts_for(UUID, DATE) TO service_role;
GRANT EXECUTE ON FUNCTION public.weather_farms_for(UUID) TO service_role;
