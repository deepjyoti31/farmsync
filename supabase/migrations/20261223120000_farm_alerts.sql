-- Part 11: Alerts
--
-- The notifications table existed, but nothing ever wrote to it. The app now
-- calls refresh_alerts() when it opens and every few minutes. It compares the
-- farms the caller can see with their alerts and makes the two agree: a new
-- alert when stock runs low, stock expires, animals or machines are due, or
-- tasks are late, and no alert any more once that has been dealt with.
--
-- An alert is stored as a kind with its parameters, so the app can show it in
-- the reader's language. title and message hold the same in English, for
-- anything else that reads the table.
--
-- Idempotent: safe to re-run.

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS kind TEXT;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS params JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS farm_id UUID REFERENCES public.farms(id) ON DELETE CASCADE;
-- What the alert is about. One alert per user and key.
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS dedupe_key TEXT;
-- Set instead of deleting the row, which would only bring the alert back.
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS dismissed BOOLEAN NOT NULL DEFAULT false;

-- Rows without a key (NULL) never clash.
CREATE UNIQUE INDEX IF NOT EXISTS idx_notifications_user_key ON public.notifications(user_id, dedupe_key);
CREATE INDEX IF NOT EXISTS idx_notifications_farm ON public.notifications(farm_id);

-- p_today is the date where the user is. The server's own date is used when it
-- is further off than time zones allow. Returns how many alerts changed.
CREATE OR REPLACE FUNCTION public.refresh_alerts(p_today DATE DEFAULT CURRENT_DATE)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_user UUID := auth.uid();
    v_today DATE := CASE WHEN p_today BETWEEN CURRENT_DATE - 1 AND CURRENT_DATE + 1 THEN p_today ELSE CURRENT_DATE END;
    -- Groups the user switched off in Settings: stock, health, equipment, tasks, weather.
    v_muted JSONB;
    v_changed INTEGER := 0;
    v_expired INTEGER := 0;
BEGIN
    IF v_user IS NULL THEN
        RETURN 0;
    END IF;

    SELECT CASE WHEN jsonb_typeof(u.raw_user_meta_data -> 'muted_alerts') = 'array' THEN u.raw_user_meta_data -> 'muted_alerts' ELSE '[]'::jsonb END
    INTO v_muted
    FROM auth.users u WHERE u.id = v_user;
    v_muted := COALESCE(v_muted, '[]'::jsonb);

    WITH farm AS (
        SELECT f.id, f.name
        FROM farms f
        WHERE f.user_id = v_user
           OR EXISTS (SELECT 1 FROM organization_members m WHERE m.organization_id = f.organization_id AND m.user_id = v_user)
    ),
    -- Only the latest record of each kind counts: once the next vaccination is
    -- logged, the earlier one no longer asks for it.
    follow_up AS (
        SELECT DISTINCT ON (h.livestock_id, h.record_type)
               farm.id AS farm_id, farm.name AS farm_name, h.record_type, h.next_due_date,
               trim(COALESCE(t.name, 'Animal') || COALESCE(' #' || l.tag_id, '')) AS animal
        FROM livestock_health_records h
        JOIN livestock l ON l.id = h.livestock_id
        JOIN farm ON farm.id = l.farm_id
        LEFT JOIN livestock_types t ON t.id = l.livestock_type_id
        WHERE COALESCE(l.status, 'active') = 'active'
        ORDER BY h.livestock_id, h.record_type, h.record_date DESC, h.created_at DESC
    ),
    wanted (alert_group, kind, type, farm_id, dedupe_key, params, title, message) AS (
        SELECT 'stock', 'stock_out', 'alert', farm.id, 'stock_out:' || i.id,
               jsonb_build_object('farm', farm.name, 'item', i.name),
               i.name || ' is out of stock', farm.name
        FROM inventory i JOIN farm ON farm.id = i.farm_id
        WHERE i.quantity <= 0

        UNION ALL
        SELECT 'stock', 'stock_low', 'warning', farm.id, 'stock_low:' || i.id,
               jsonb_build_object('farm', farm.name, 'item', i.name, 'quantity', i.quantity, 'unit', COALESCE(i.unit, ''), 'minimum', i.minimum_stock),
               i.name || ' is running low', i.quantity || ' ' || COALESCE(i.unit, '') || ' left on ' || farm.name
        FROM inventory i JOIN farm ON farm.id = i.farm_id
        WHERE i.quantity > 0 AND i.quantity <= i.minimum_stock

        UNION ALL
        SELECT 'stock', CASE WHEN i.expiry_date < v_today THEN 'expired' ELSE 'expiring' END, 'warning', farm.id,
               CASE WHEN i.expiry_date < v_today THEN 'expired:' ELSE 'expiring:' END || i.id || ':' || i.expiry_date,
               jsonb_build_object('farm', farm.name, 'item', i.name, 'date', i.expiry_date),
               i.name || CASE WHEN i.expiry_date < v_today THEN ' has expired' ELSE ' expires soon' END, 'Date: ' || i.expiry_date || ', ' || farm.name
        FROM inventory i JOIN farm ON farm.id = i.farm_id
        WHERE i.quantity > 0 AND i.expiry_date <= v_today + 14

        UNION ALL
        SELECT 'health', 'health_due', 'info', f.farm_id, 'health_due:' || f.farm_id || ':' || f.record_type || ':' || f.next_due_date,
               jsonb_build_object('farm', f.farm_name, 'record_type', f.record_type, 'count', count(*), 'animal', min(f.animal), 'date', f.next_due_date),
               initcap(f.record_type) || ' due for ' || CASE WHEN count(*) = 1 THEN min(f.animal) ELSE count(*) || ' animals' END, 'Date: ' || f.next_due_date || ', ' || f.farm_name
        FROM follow_up f
        WHERE f.next_due_date BETWEEN v_today AND v_today + 7
        GROUP BY f.farm_id, f.farm_name, f.record_type, f.next_due_date

        UNION ALL
        SELECT 'health', 'health_late', 'alert', f.farm_id, 'health_late:' || f.farm_id || ':' || f.record_type,
               jsonb_build_object('farm', f.farm_name, 'record_type', f.record_type, 'count', count(*), 'animal', min(f.animal), 'date', min(f.next_due_date)),
               initcap(f.record_type) || ' late for ' || CASE WHEN count(*) = 1 THEN min(f.animal) ELSE count(*) || ' animals' END, 'Since ' || min(f.next_due_date) || ', ' || f.farm_name
        FROM follow_up f
        WHERE f.next_due_date < v_today
        GROUP BY f.farm_id, f.farm_name, f.record_type

        UNION ALL
        SELECT 'equipment', CASE WHEN e.next_maintenance_date < v_today THEN 'service_late' ELSE 'service_due' END,
               CASE WHEN e.next_maintenance_date < v_today THEN 'warning' ELSE 'info' END, farm.id,
               CASE WHEN e.next_maintenance_date < v_today THEN 'service_late:' ELSE 'service_due:' END || e.id || ':' || e.next_maintenance_date,
               jsonb_build_object('farm', farm.name, 'machine', e.name, 'date', e.next_maintenance_date),
               e.name || CASE WHEN e.next_maintenance_date < v_today THEN ' is overdue for service' ELSE ' is due for service' END, 'Date: ' || e.next_maintenance_date || ', ' || farm.name
        FROM equipment e JOIN farm ON farm.id = e.farm_id
        WHERE e.next_maintenance_date <= v_today + 7 AND COALESCE(e.status, 'active') NOT IN ('inactive', 'retired')

        UNION ALL
        -- One alert per farm, not one per task. Tasks of other people are left to them.
        SELECT 'tasks', 'tasks_late', 'warning', farm.id, 'tasks_late:' || farm.id,
               jsonb_build_object('farm', farm.name, 'count', count(*), 'task', (array_agg(t.title ORDER BY t.due_date, t.title))[1], 'date', min(t.due_date)),
               CASE WHEN count(*) = 1 THEN min(t.title) || ' is late' ELSE count(*) || ' tasks are late' END, 'Since ' || min(t.due_date) || ', ' || farm.name
        FROM tasks t JOIN farm ON farm.id = t.farm_id
        WHERE t.status IN ('pending', 'in_progress') AND t.due_date < v_today
          AND (t.assigned_to = v_user OR (t.assigned_to IS NULL AND can_edit_farm(t.farm_id)))
        GROUP BY farm.id, farm.name
    ),
    shown AS (
        SELECT * FROM wanted w WHERE NOT v_muted ? w.alert_group
    ),
    gone AS (
        DELETE FROM notifications n
        WHERE n.user_id = v_user
          AND n.kind IN ('stock_out', 'stock_low', 'expired', 'expiring', 'health_due', 'health_late', 'service_due', 'service_late', 'tasks_late')
          AND NOT EXISTS (SELECT 1 FROM shown s WHERE s.dedupe_key = n.dedupe_key)
        RETURNING 1
    ),
    saved AS (
        INSERT INTO notifications AS n (user_id, farm_id, kind, type, dedupe_key, params, title, message)
        SELECT v_user, s.farm_id, s.kind, s.type, s.dedupe_key, s.params, s.title, s.message FROM shown s
        ON CONFLICT (user_id, dedupe_key) DO UPDATE
            SET params = EXCLUDED.params, title = EXCLUDED.title, message = EXCLUDED.message
            WHERE n.params IS DISTINCT FROM EXCLUDED.params
        RETURNING 1
    )
    SELECT (SELECT count(*) FROM gone) + (SELECT count(*) FROM saved) INTO v_changed;

    -- Weather alerts come from the app, which has the forecast. They end with the day they are about.
    DELETE FROM notifications n
    WHERE n.user_id = v_user
      AND n.kind IN ('frost', 'heat', 'heavy_rain')
      AND (v_muted ? 'weather' OR n.params ->> 'date' < v_today::text);
    GET DIAGNOSTICS v_expired = ROW_COUNT;

    RETURN v_changed + v_expired;
END;
$$;

REVOKE ALL ON FUNCTION public.refresh_alerts(DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_alerts(DATE) TO authenticated;
