-- Row Level Security regression tests.
-- Run with scripts/test-db.sh against a disposable database. Every check raises
-- an exception on failure, so psql exits non-zero (ON_ERROR_STOP).
--
-- Cast of characters:
--   Asha  owns a team organization and a farm in it
--   Ben   is a stranger, later added to Asha's team as a viewer

\set ON_ERROR_STOP on
\set QUIET on

BEGIN;

-- Fixed ids keep the assertions readable.
\set asha   '''aaaaaaaa-0000-0000-0000-000000000001'''
\set ben    '''bbbbbbbb-0000-0000-0000-000000000002'''
\set team   '''cccccccc-0000-0000-0000-000000000003'''
\set farm   '''dddddddd-0000-0000-0000-000000000004'''
\set field  '''eeeeeeee-0000-0000-0000-000000000005'''
\set crop   '''ffffffff-0000-0000-0000-000000000006'''

CREATE OR REPLACE FUNCTION pg_temp.expect(label TEXT, actual BIGINT, expected BIGINT) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
    IF actual IS DISTINCT FROM expected THEN
        RAISE EXCEPTION 'FAIL: % (expected %, got %)', label, expected, actual;
    END IF;
    RAISE NOTICE 'ok: %', label;
END $$;

-- Runs a statement that must be rejected by RLS.
CREATE OR REPLACE FUNCTION pg_temp.expect_denied(label TEXT, stmt TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE stmt;
    EXCEPTION WHEN insufficient_privilege THEN
        RAISE NOTICE 'ok: %', label;
        RETURN;
    END;
    RAISE EXCEPTION 'FAIL: % (statement was allowed)', label;
END $$;

-- Runs a statement that must be rejected by a CHECK constraint.
CREATE OR REPLACE FUNCTION pg_temp.expect_invalid(label TEXT, stmt TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        EXECUTE stmt;
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'ok: %', label;
        RETURN;
    END;
    RAISE EXCEPTION 'FAIL: % (statement was allowed)', label;
END $$;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;

-- 1. Signing up creates a profile and a personal workspace -----------------------
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
    (:asha, 'asha@example.com', '{"first_name": "Asha", "last_name": "Kumar"}'),
    (:ben,  'ben@example.com',  '{"first_name": "Ben"}');

SELECT pg_temp.expect('signup creates profiles',
    (SELECT count(*) FROM public.profiles WHERE id IN (:asha, :ben)), 2);
SELECT pg_temp.expect('profile copies name from signup metadata',
    (SELECT count(*) FROM public.profiles WHERE id = :asha AND first_name = 'Asha'), 1);
SELECT pg_temp.expect('signup creates a personal workspace with owner membership',
    (SELECT count(*) FROM public.organization_members m
       JOIN public.organizations o ON o.id = m.organization_id
      WHERE o.is_personal AND m.role = 'owner' AND m.user_id IN (:asha, :ben)), 2);

-- 2. Asha builds a team farm ----------------------------------------------------
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';

INSERT INTO public.organizations (id, name, owner_id, is_personal) VALUES (:team, 'Asha Co-op', :asha, false);
INSERT INTO public.organization_members (organization_id, user_id, role) VALUES (:team, :asha, 'owner');
INSERT INTO public.farms (id, name, user_id, organization_id) VALUES (:farm, 'River Farm', :asha, :team);
INSERT INTO public.fields (id, farm_id, name, area, area_unit) VALUES (:field, :farm, 'North', 2, 'hectares');
INSERT INTO public.field_crops (id, field_id, name, planting_date, status) VALUES (:crop, :field, 'Rice', '2026-06-01', 'growing');
INSERT INTO public.harvests (field_crop_id, quantity, unit) VALUES (:crop, 35, 'quintal');
INSERT INTO public.tasks (farm_id, title, due_date) VALUES (:farm, 'Irrigate north field', '2026-11-05');
INSERT INTO public.inventory (farm_id, name, quantity) VALUES (:farm, 'Urea', 50);
INSERT INTO public.livestock (farm_id, livestock_type_id)
    SELECT :farm, id FROM public.livestock_types WHERE name = 'Goat';
INSERT INTO public.loans (farm_id, provider, amount, interest_rate, term_months) VALUES (:farm, 'Gramin Bank', 100000, 7, 12);
INSERT INTO public.sustainability_logs (field_id, type, product_name, quantity, unit) VALUES (:field, 'fertilizer', 'Vermicompost', 200, 'kg');
INSERT INTO public.forum_posts (forum_id, user_id, title, content)
    SELECT id, :asha, 'Hello', 'First post' FROM public.forums LIMIT 1;

SELECT pg_temp.expect('owner sees own harvests', (SELECT count(*) FROM public.harvests), 1);
SELECT pg_temp.expect('owner sees own tasks', (SELECT count(*) FROM public.tasks), 1);
SELECT pg_temp.expect('owner sees own loans', (SELECT count(*) FROM public.loans), 1);
SELECT pg_temp.expect('reference data is readable',
    (SELECT count(*) FROM public.livestock_types) + (SELECT count(*) FROM public.inventory_categories), 16);

-- 3. Ben is a stranger: sees nothing private and cannot join uninvited ----------
SET LOCAL request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';

SELECT pg_temp.expect('stranger cannot see the farm', (SELECT count(*) FROM public.farms WHERE id = :farm), 0);
SELECT pg_temp.expect('stranger cannot see harvests', (SELECT count(*) FROM public.harvests), 0);
SELECT pg_temp.expect('stranger cannot see tasks', (SELECT count(*) FROM public.tasks), 0);
SELECT pg_temp.expect('stranger cannot see the team', (SELECT count(*) FROM public.organizations WHERE id = :team), 0);
SELECT pg_temp.expect('stranger can read community posts', (SELECT count(*) FROM public.forum_posts), 1);
SELECT pg_temp.expect_denied('stranger cannot add themselves to a team',
    format('INSERT INTO public.organization_members (organization_id, user_id, role) VALUES (%L, %L, %L)',
           'cccccccc-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000002', 'owner'));
SELECT pg_temp.expect_denied('stranger cannot write to the farm',
    format('INSERT INTO public.tasks (farm_id, title) VALUES (%L, %L)', 'dddddddd-0000-0000-0000-000000000004', 'x'));

-- 4. Asha adds Ben as a viewer: read-only access --------------------------------
SET LOCAL request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
INSERT INTO public.organization_members (organization_id, user_id, role) VALUES (:team, :ben, 'viewer');

SET LOCAL request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
SELECT pg_temp.expect('viewer sees the team farm', (SELECT count(*) FROM public.farms WHERE id = :farm), 1);
SELECT pg_temp.expect('viewer sees harvests', (SELECT count(*) FROM public.harvests), 1);
SELECT pg_temp.expect('viewer sees input logs', (SELECT count(*) FROM public.sustainability_logs), 1);
SELECT pg_temp.expect_denied('viewer cannot add tasks',
    format('INSERT INTO public.tasks (farm_id, title) VALUES (%L, %L)', 'dddddddd-0000-0000-0000-000000000004', 'x'));

WITH changed AS (UPDATE public.tasks SET title = 'changed' RETURNING 1)
SELECT pg_temp.expect('viewer updates affect no rows', (SELECT count(*) FROM changed), 0);

-- 5. Farm-level production entries and profile pictures ----------------------
SET LOCAL request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
INSERT INTO public.livestock_production (farm_id, production_type, quantity, unit)
    VALUES (:farm, 'eggs', 120, 'pieces');
INSERT INTO public.livestock_production (livestock_id, production_type, quantity, unit)
    SELECT id, 'milk', 4.5, 'litres' FROM public.livestock WHERE farm_id = :farm LIMIT 1;
SELECT pg_temp.expect('per-animal production entries inherit the farm',
    (SELECT count(*) FROM public.livestock_production WHERE farm_id = :farm), 2);
INSERT INTO public.tasks (farm_id, title, recurrence) VALUES (:farm, 'Clean water troughs', 'weekly');
INSERT INTO public.tasks (farm_id, title, recurrence, due_date, recurrence_day)
    VALUES (:farm, 'Pay the lease', 'monthly', '2026-02-28', 31);
SELECT pg_temp.expect_invalid('tasks reject an impossible day of the month',
    format('INSERT INTO public.tasks (farm_id, title, recurrence_day) VALUES (%L, %L, 32)',
           'dddddddd-0000-0000-0000-000000000004', 'x'));
INSERT INTO public.devices (farm_id, name, type, api_key) VALUES (:farm, 'North station', 'weather_station', 'dev_secret');
SELECT pg_temp.expect('owner sees the device', (SELECT count(*) FROM public.devices WHERE farm_id = :farm), 1);
SELECT pg_temp.expect_denied('owner cannot read a device API key back', 'SELECT api_key FROM public.devices');
SELECT pg_temp.expect_invalid('tasks reject an unknown recurrence',
    format('INSERT INTO public.tasks (farm_id, title, recurrence) VALUES (%L, %L, %L)',
           'dddddddd-0000-0000-0000-000000000004', 'x', 'fortnightly'));

SET LOCAL request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
SELECT pg_temp.expect('viewer sees production entries', (SELECT count(*) FROM public.livestock_production), 2);
SELECT pg_temp.expect('viewer sees the device', (SELECT count(*) FROM public.devices WHERE name = 'North station'), 1);
SELECT pg_temp.expect_denied('viewer cannot read device API keys', 'SELECT api_key FROM public.devices');
SELECT pg_temp.expect_denied('viewer cannot read device API keys with select *', 'SELECT * FROM public.devices');
SELECT pg_temp.expect_denied('viewer cannot log production',
    format('INSERT INTO public.livestock_production (farm_id, production_type, quantity, unit) VALUES (%L, %L, 1, %L)',
           'dddddddd-0000-0000-0000-000000000004', 'eggs', 'pieces'));

INSERT INTO storage.objects (bucket_id, name) VALUES ('avatars', 'bbbbbbbb-0000-0000-0000-000000000002/avatar.png');
SELECT pg_temp.expect('user can upload into own avatar folder',
    (SELECT count(*) FROM storage.objects WHERE name LIKE 'bbbbbbbb-%'), 1);
SELECT pg_temp.expect_denied('user cannot upload into another user''s avatar folder',
    format('INSERT INTO storage.objects (bucket_id, name) VALUES (%L, %L)',
           'avatars', 'aaaaaaaa-0000-0000-0000-000000000001/avatar.png'));

-- 6. Teams: no strangers' organizations, no owner escalation, invites work ----
\set carl '''cccccccc-1111-0000-0000-000000000007'''
\set dave '''dddddddd-1111-0000-0000-000000000008'''
RESET ROLE;
INSERT INTO auth.users (id, email, raw_user_meta_data, email_confirmed_at) VALUES
    (:carl, 'carl@example.com', '{"first_name": "Carl"}', now()),
    (:dave, 'dave@example.com', '{"first_name": "Dave"}', now());
SET LOCAL ROLE authenticated;

-- Ben (a viewer) may not create farms in Asha's team or move his own farm there.
SET LOCAL request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
SELECT pg_temp.expect_denied('viewer cannot create a farm in the team',
    format('INSERT INTO public.farms (name, user_id, organization_id) VALUES (%L, %L, %L)',
           'Sneaky', 'bbbbbbbb-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000003'));

-- Asha makes Ben an admin. An admin cannot then make himself owner.
SET LOCAL request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
UPDATE public.organization_members SET role = 'admin' WHERE organization_id = :team AND user_id = :ben;
SET LOCAL request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
SELECT pg_temp.expect_denied('admin cannot promote himself to owner',
    format('UPDATE public.organization_members SET role = %L WHERE organization_id = %L AND user_id = %L',
           'owner', 'cccccccc-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000002'));
WITH removed AS (DELETE FROM public.organization_members WHERE organization_id = :team AND user_id = :asha RETURNING 1)
SELECT pg_temp.expect('admin cannot remove the owner', (SELECT count(*) FROM removed), 0);
SELECT pg_temp.expect_denied('admin cannot invite a new owner',
    format('INSERT INTO public.organization_invites (organization_id, email, role, expires_at, created_by) VALUES (%L, %L, %L, now() + interval %L, %L)',
           'cccccccc-0000-0000-0000-000000000003', 'carl@example.com', 'owner', '7 days', 'bbbbbbbb-0000-0000-0000-000000000002'));

-- An admin can invite an editor, and the invitee joins on their next sign-in.
INSERT INTO public.organization_invites (organization_id, email, role, expires_at, created_by)
    VALUES (:team, 'Carl@Example.com', 'editor', now() + interval '7 days', :ben);
SET LOCAL request.jwt.claim.sub = 'cccccccc-1111-0000-0000-000000000007';
SELECT pg_temp.expect('invitee accepts one invitation', (SELECT public.accept_organization_invites()), 1);
SELECT pg_temp.expect('invitee is now an editor of the team',
    (SELECT count(*) FROM public.organization_members WHERE organization_id = :team AND user_id = :carl AND role = 'editor'), 1);
SELECT pg_temp.expect('accepting twice joins nothing new', (SELECT public.accept_organization_invites()), 0);

-- Listings may only name a farm the seller manages.
SET LOCAL request.jwt.claim.sub = 'dddddddd-1111-0000-0000-000000000008';
SELECT pg_temp.expect_denied('cannot list produce from another person''s farm',
    format('INSERT INTO public.marketplace_listings (farm_id, seller_id, title, category, price_per_unit, unit, quantity_available) VALUES (%L, %L, %L, %L, 1, %L, 1)',
           'dddddddd-0000-0000-0000-000000000004', 'dddddddd-1111-0000-0000-000000000008', 'x', 'grains', 'kg'));
SELECT pg_temp.expect('the crop catalog is seeded', (SELECT count(*) FROM public.crops WHERE name IN ('Wheat', 'Rice', 'Tomato')), 3);

-- 6b. Workspace ownership is fixed ----------------------------------------------
SET LOCAL request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000002';
SELECT pg_temp.expect_denied('admin cannot make himself owner of the workspace',
    format('UPDATE public.organizations SET owner_id = %L WHERE id = %L',
           'bbbbbbbb-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000003'));
SELECT pg_temp.expect_denied('admin cannot turn the team into a personal workspace',
    format('UPDATE public.organizations SET is_personal = true WHERE id = %L', 'cccccccc-0000-0000-0000-000000000003'));
WITH renamed AS (UPDATE public.organizations SET name = 'Asha Farmers Co-op' WHERE id = :team RETURNING 1)
SELECT pg_temp.expect('admin can still rename the workspace', (SELECT count(*) FROM renamed), 1);
WITH removed AS (DELETE FROM public.organizations WHERE id = :team RETURNING 1)
SELECT pg_temp.expect('admin cannot delete the workspace', (SELECT count(*) FROM removed), 0);

-- 6c. Bulk orders close at their deadline ---------------------------------------
\set open_order   '''abababab-0000-0000-0000-000000000011'''
\set past_order   '''abababab-0000-0000-0000-000000000012'''
SET LOCAL request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
INSERT INTO public.bulk_orders (id, organization_id, title, deadline) VALUES
    (:open_order, :team, 'Rabi seed', now() + interval '7 days'),
    (:past_order, :team, 'Kharif seed', now() - interval '1 day');

SET LOCAL request.jwt.claim.sub = 'cccccccc-1111-0000-0000-000000000007';
INSERT INTO public.member_orders (bulk_order_id, user_id, items)
    VALUES (:open_order, :carl, '[{"product_name": "Wheat seed", "quantity": 40, "unit": "kg"}]');
SELECT pg_temp.expect('member commits to an open order', (SELECT count(*) FROM public.member_orders WHERE user_id = :carl), 1);
SELECT pg_temp.expect_denied('member cannot commit after the deadline',
    format('INSERT INTO public.member_orders (bulk_order_id, user_id, items) VALUES (%L, %L, %L)',
           'abababab-0000-0000-0000-000000000012', 'cccccccc-1111-0000-0000-000000000007', '[]'));
SELECT pg_temp.expect_denied('member cannot mark their own commitment paid',
    format('UPDATE public.member_orders SET status = %L WHERE user_id = %L', 'paid', 'cccccccc-1111-0000-0000-000000000007'));

SET LOCAL request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
WITH paid AS (UPDATE public.member_orders SET status = 'paid' WHERE user_id = :carl RETURNING 1)
SELECT pg_temp.expect('owner records the payment', (SELECT count(*) FROM paid), 1);

-- 6d. Only the seller answers a marketplace inquiry -----------------------------
\set listing '''abababab-0000-0000-0000-000000000021'''
INSERT INTO public.marketplace_listings (id, farm_id, seller_id, title, category, price_per_unit, unit, quantity_available)
    VALUES (:listing, :farm, :asha, 'Basmati rice', 'grains', 60, 'kg', 500);

SET LOCAL request.jwt.claim.sub = 'dddddddd-1111-0000-0000-000000000008';
INSERT INTO public.marketplace_inquiries (listing_id, buyer_id, message, offer_price)
    VALUES (:listing, :dave, 'Can you deliver 100 kg?', 55);
SELECT pg_temp.expect_denied('buyer cannot accept their own inquiry',
    format('UPDATE public.marketplace_inquiries SET status = %L WHERE buyer_id = %L', 'accepted', 'dddddddd-1111-0000-0000-000000000008'));
WITH edited AS (UPDATE public.marketplace_inquiries SET offer_price = 57 WHERE buyer_id = :dave RETURNING 1)
SELECT pg_temp.expect('buyer can revise a pending offer', (SELECT count(*) FROM edited), 1);

SET LOCAL request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
SELECT pg_temp.expect_denied('seller cannot rewrite the buyer''s offer',
    format('UPDATE public.marketplace_inquiries SET offer_price = 1 WHERE buyer_id = %L', 'dddddddd-1111-0000-0000-000000000008'));
WITH answered AS (UPDATE public.marketplace_inquiries SET status = 'accepted' WHERE buyer_id = :dave RETURNING 1)
SELECT pg_temp.expect('seller accepts the inquiry', (SELECT count(*) FROM answered), 1);

SET LOCAL request.jwt.claim.sub = 'dddddddd-1111-0000-0000-000000000008';
SELECT pg_temp.expect_denied('buyer cannot change an answered offer',
    format('UPDATE public.marketplace_inquiries SET offer_price = 10 WHERE buyer_id = %L', 'dddddddd-1111-0000-0000-000000000008'));

-- 6e. Alerts follow the state of the farm ---------------------------------------
\set esha       '''eeeeeeee-1111-0000-0000-000000000009'''
\set farid      '''ffffffff-1111-0000-0000-00000000000a'''
\set alert_team '''abababab-0000-0000-0000-000000000031'''
\set alert_farm '''abababab-0000-0000-0000-000000000032'''
\set cow1       '''abababab-0000-0000-0000-000000000033'''
\set cow2       '''abababab-0000-0000-0000-000000000034'''
\set urea       '''abababab-0000-0000-0000-000000000035'''
RESET ROLE;
INSERT INTO auth.users (id, email) VALUES (:esha, 'esha@example.com'), (:farid, 'farid@example.com');
INSERT INTO public.organizations (id, name, owner_id) VALUES (:alert_team, 'Alert team', :esha);
INSERT INTO public.organization_members (organization_id, user_id, role) VALUES (:alert_team, :esha, 'owner'), (:alert_team, :farid, 'viewer') ON CONFLICT DO NOTHING;
INSERT INTO public.farms (id, user_id, organization_id, name, total_area, area_unit) VALUES (:alert_farm, :esha, :alert_team, 'Hill Farm', 2, 'acres');
INSERT INTO public.inventory (id, farm_id, name, quantity, unit, minimum_stock, expiry_date) VALUES
    (:urea, :alert_farm, 'Urea', 2, 'bags', 5, NULL),
    (gen_random_uuid(), :alert_farm, 'Diesel', 0, 'L', NULL, NULL),
    (gen_random_uuid(), :alert_farm, 'Seed', 40, 'kg', 5, CURRENT_DATE + 3),
    (gen_random_uuid(), :alert_farm, 'Salt', 40, 'kg', 5, CURRENT_DATE + 90);
INSERT INTO public.livestock (id, farm_id, livestock_type_id, tag_id, status) VALUES
    (:cow1, :alert_farm, (SELECT id FROM public.livestock_types ORDER BY name LIMIT 1), '1', 'active'),
    (:cow2, :alert_farm, (SELECT id FROM public.livestock_types ORDER BY name LIMIT 1), '2', 'active'),
    (gen_random_uuid(), :alert_farm, (SELECT id FROM public.livestock_types ORDER BY name LIMIT 1), '3', 'sold');
INSERT INTO public.livestock_health_records (livestock_id, record_type, record_date, next_due_date)
    SELECT id, 'vaccination', CURRENT_DATE - 360, CURRENT_DATE - 4 FROM public.livestock WHERE farm_id = :alert_farm;
INSERT INTO public.equipment (farm_id, name, equipment_type, next_maintenance_date) VALUES
    (:alert_farm, 'Tractor', 'tractor', CURRENT_DATE + 2), (:alert_farm, 'Pump', 'pump', CURRENT_DATE + 60);
INSERT INTO public.tasks (farm_id, title, due_date, assigned_to) VALUES
    (:alert_farm, 'Mend fence', CURRENT_DATE - 2, NULL),
    (:alert_farm, 'Clean shed', CURRENT_DATE - 1, :esha),
    (:alert_farm, 'For Farid', CURRENT_DATE - 1, :farid),
    (:alert_farm, 'Tomorrow', CURRENT_DATE + 1, NULL);

SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claim.sub = 'eeeeeeee-1111-0000-0000-000000000009';
SELECT public.refresh_alerts(CURRENT_DATE);
SELECT pg_temp.expect('one alert for each thing that needs attention',
    (SELECT count(*) FROM public.notifications WHERE farm_id = :alert_farm), 6);
SELECT pg_temp.expect('low stock says how much is left',
    (SELECT count(*) FROM public.notifications WHERE kind = 'stock_low' AND params @> '{"item": "Urea", "quantity": 2, "unit": "bags", "farm": "Hill Farm"}'), 1);
SELECT pg_temp.expect('late vaccinations are one alert, without the animal that was sold',
    (SELECT (params ->> 'count')::bigint FROM public.notifications WHERE kind = 'health_late'), 2);
SELECT pg_temp.expect('late tasks are one alert, without those of other people',
    (SELECT (params ->> 'count')::bigint FROM public.notifications WHERE kind = 'tasks_late'), 2);
SELECT pg_temp.expect('refreshing again changes nothing', (SELECT public.refresh_alerts(CURRENT_DATE)), 0);

UPDATE public.notifications SET dismissed = true WHERE kind = 'stock_out';
SELECT public.refresh_alerts(CURRENT_DATE);
SELECT pg_temp.expect('a dismissed alert does not come back',
    (SELECT count(*) FROM public.notifications WHERE kind = 'stock_out' AND NOT dismissed), 0);

UPDATE public.inventory SET quantity = 1 WHERE id = :urea;
SELECT public.refresh_alerts(CURRENT_DATE);
SELECT pg_temp.expect('an alert follows the stock level',
    (SELECT (params ->> 'quantity')::bigint FROM public.notifications WHERE kind = 'stock_low'), 1);
UPDATE public.inventory SET quantity = 50 WHERE id = :urea;
INSERT INTO public.livestock_health_records (livestock_id, record_type, record_date, next_due_date) VALUES (:cow1, 'vaccination', CURRENT_DATE, CURRENT_DATE + 365);
SELECT public.refresh_alerts(CURRENT_DATE);
SELECT pg_temp.expect('restocking ends the alert', (SELECT count(*) FROM public.notifications WHERE kind = 'stock_low'), 0);
SELECT pg_temp.expect('vaccinating one animal leaves the other',
    (SELECT (params ->> 'count')::bigint FROM public.notifications WHERE kind = 'health_late'), 1);

-- Weather alerts are written by the app and end with their day.
INSERT INTO public.notifications (user_id, kind, type, title, dedupe_key, params) VALUES
    (:esha, 'frost', 'warning', 'Frost', 'frost:old', jsonb_build_object('date', CURRENT_DATE - 1)),
    (:esha, 'frost', 'warning', 'Frost', 'frost:new', jsonb_build_object('date', CURRENT_DATE + 1)),
    (:esha, NULL, 'info', 'A plain message', NULL, '{}');
SELECT public.refresh_alerts(CURRENT_DATE);
SELECT pg_temp.expect('a frost warning ends with its day', (SELECT count(*) FROM public.notifications WHERE kind = 'frost'), 1);
SELECT pg_temp.expect('other messages are left alone', (SELECT count(*) FROM public.notifications WHERE kind IS NULL AND user_id = :esha), 1);

RESET ROLE;
UPDATE auth.users SET raw_user_meta_data = '{"muted_alerts": ["stock", "weather"]}' WHERE id = :esha;
SET LOCAL ROLE authenticated;
SELECT public.refresh_alerts(CURRENT_DATE);
SELECT pg_temp.expect('alerts switched off in Settings are gone',
    (SELECT count(*) FROM public.notifications WHERE kind IN ('stock_out', 'stock_low', 'expiring', 'expired', 'frost')), 0);
SELECT pg_temp.expect('the others stay', (SELECT count(*) FROM public.notifications WHERE kind IN ('health_late', 'service_due', 'tasks_late')), 3);

SET LOCAL request.jwt.claim.sub = 'ffffffff-1111-0000-0000-00000000000a';
SELECT public.refresh_alerts(CURRENT_DATE);
SELECT pg_temp.expect('a team viewer is told about the farm but only their own late task',
    (SELECT (params ->> 'count')::bigint FROM public.notifications WHERE kind = 'tasks_late'), 1);
SELECT pg_temp.expect('nobody sees the alerts of someone else', (SELECT count(*) FROM public.notifications WHERE user_id = :esha), 0);
SET LOCAL request.jwt.claim.sub = 'dddddddd-1111-0000-0000-000000000008';
SELECT public.refresh_alerts(CURRENT_DATE);
SELECT pg_temp.expect('a stranger hears nothing about the farm', (SELECT count(*) FROM public.notifications WHERE farm_id = :alert_farm), 0);

-- 6f. Money is linked to plantings of the same farm only -------------------------
\set hill_field '''abababab-0000-0000-0000-000000000041'''
\set hill_crop  '''abababab-0000-0000-0000-000000000042'''
\set seed_cost  '''abababab-0000-0000-0000-000000000043'''
SET LOCAL request.jwt.claim.sub = 'eeeeeeee-1111-0000-0000-000000000009';
INSERT INTO public.fields (id, farm_id, name, area, area_unit) VALUES (:hill_field, :alert_farm, 'Terrace', 1, 'acres');
INSERT INTO public.field_crops (id, field_id, name, planting_date) VALUES (:hill_crop, :hill_field, 'Maize', CURRENT_DATE);
INSERT INTO public.financial_transactions (id, farm_id, amount, transaction_date, type, field_crop_id) VALUES (:seed_cost, :alert_farm, 900, CURRENT_DATE, 'expense', :hill_crop);
SELECT pg_temp.expect('a cost is linked to its planting', (SELECT count(*) FROM public.financial_transactions WHERE field_crop_id = :hill_crop), 1);
SELECT pg_temp.expect_invalid('a cost cannot be linked to a planting of another farm',
    format('INSERT INTO public.financial_transactions (farm_id, amount, transaction_date, type, field_crop_id) VALUES (%L, 1, CURRENT_DATE, %L, %L)',
           'abababab-0000-0000-0000-000000000032', 'expense', 'ffffffff-0000-0000-0000-000000000006'));
DELETE FROM public.field_crops WHERE id = :hill_crop;
SELECT pg_temp.expect('deleting the planting keeps the cost', (SELECT count(*) FROM public.financial_transactions WHERE id = :seed_cost AND field_crop_id IS NULL), 1);

-- 6g. Loans and insurance policies are kept by owners and admins ------------------
INSERT INTO public.loans (farm_id, provider, amount, interest_rate, term_months, start_date, repayment, status)
    VALUES (:alert_farm, 'Kisan Credit Card', 50000, 7, 12, CURRENT_DATE, 'at_end', 'active');
SELECT pg_temp.expect('an owner records a loan repaid in one go', (SELECT count(*) FROM public.loans WHERE repayment = 'at_end'), 1);
SELECT pg_temp.expect_invalid('a loan is repaid monthly or at the end',
    format('INSERT INTO public.loans (farm_id, provider, amount, interest_rate, term_months, repayment) VALUES (%L, %L, 1, 1, 1, %L)',
           'abababab-0000-0000-0000-000000000032', 'x', 'never'));
SELECT pg_temp.expect_invalid('a policy cannot end before it starts',
    format('INSERT INTO public.insurance_policies (farm_id, provider, policy_number, coverage_type, premium_amount, coverage_amount, start_date, end_date) VALUES (%L, %L, %L, %L, 1, 1, CURRENT_DATE, CURRENT_DATE - 1)',
           'abababab-0000-0000-0000-000000000032', 'x', '1', 'Crop'));
SET LOCAL request.jwt.claim.sub = 'ffffffff-1111-0000-0000-00000000000a';
SELECT pg_temp.expect_denied('a team viewer cannot record a loan',
    format('INSERT INTO public.loans (farm_id, provider, amount, interest_rate, term_months) VALUES (%L, %L, 1, 1, 1)', 'abababab-0000-0000-0000-000000000032', 'x'));
SELECT pg_temp.expect_denied('a team viewer cannot record a policy',
    format('INSERT INTO public.insurance_policies (farm_id, provider, policy_number, coverage_type, premium_amount, coverage_amount, start_date, end_date) VALUES (%L, %L, %L, %L, 1, 1, CURRENT_DATE, CURRENT_DATE)',
           'abababab-0000-0000-0000-000000000032', 'x', '1', 'Crop'));

-- 6h. Alerts on a device while the app is closed ----------------------------------
SET LOCAL request.jwt.claim.sub = 'eeeeeeee-1111-0000-0000-000000000009';
INSERT INTO public.push_subscriptions (endpoint, p256dh, auth, time_zone) VALUES ('https://fcm.googleapis.com/esha', 'key', 'secret', 'Asia/Kolkata');
SELECT pg_temp.expect('a device is stored for whoever is signed in', (SELECT count(*) FROM public.push_subscriptions WHERE user_id = :esha), 1);
SELECT pg_temp.expect_denied('nobody can put a device on the account of someone else',
    format('INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (%L, %L, %L, %L)', 'ffffffff-1111-0000-0000-00000000000a', 'https://fcm.googleapis.com/x', 'k', 'a'));
SELECT pg_temp.expect_invalid('an address that is not https is refused',
    format('INSERT INTO public.push_subscriptions (endpoint, p256dh, auth) VALUES (%L, %L, %L)', 'http://example.com', 'k', 'a'));
SELECT pg_temp.expect_denied('users cannot run the alerts of others', format('SELECT public.refresh_alerts_for(%L, CURRENT_DATE)', 'ffffffff-1111-0000-0000-00000000000a'));
SELECT pg_temp.expect_denied('users cannot list the farms of others', format('SELECT * FROM public.weather_farms_for(%L)', 'ffffffff-1111-0000-0000-00000000000a'));
SET LOCAL request.jwt.claim.sub = 'ffffffff-1111-0000-0000-00000000000a';
SELECT pg_temp.expect('devices of others are not visible', (SELECT count(*) FROM public.push_subscriptions), 0);
-- The browser gives a device the same address again: it must not end up with two owners.
WITH taken AS (INSERT INTO public.push_subscriptions (endpoint, p256dh, auth) VALUES ('https://fcm.googleapis.com/esha', 'k', 'a') ON CONFLICT (endpoint) DO NOTHING RETURNING 1)
SELECT pg_temp.expect('the device of someone else cannot be taken over', (SELECT count(*) FROM taken), 0);

RESET ROLE;
UPDATE auth.users SET raw_user_meta_data = '{"muted_alerts": ["stock"]}' WHERE id = :esha;
UPDATE public.farms SET gps_latitude = 26.9, gps_longitude = 94.2 WHERE id = :alert_farm;
DELETE FROM public.notifications WHERE user_id = :esha;
SET LOCAL request.jwt.claim.sub = '';
SET LOCAL ROLE service_role;
SELECT public.refresh_alerts_for(:esha, CURRENT_DATE);
RESET ROLE;
SELECT pg_temp.expect('the schedule makes the alerts of a user, without the muted ones',
    (SELECT count(*) FROM public.notifications WHERE user_id = :esha AND kind IN ('health_late', 'service_due', 'tasks_late')), 3);
SELECT pg_temp.expect('and none of a kind that is switched off', (SELECT count(*) FROM public.notifications WHERE user_id = :esha AND kind LIKE 'stock%'), 0);
SELECT pg_temp.expect('it does not stay signed in as that user', (SELECT count(*) WHERE auth.uid() IS NULL), 1);
SET LOCAL ROLE service_role;
SELECT pg_temp.expect('it finds the farms to get a forecast for', (SELECT count(*) FROM public.weather_farms_for(:esha) WHERE id = :alert_farm), 1);
RESET ROLE;
UPDATE auth.users SET raw_user_meta_data = '{"muted_alerts": ["weather"]}' WHERE id = :esha;
SET LOCAL ROLE service_role;
SELECT pg_temp.expect('and none for someone who does not want weather alerts', (SELECT count(*) FROM public.weather_farms_for(:esha)), 0);
RESET ROLE;

-- 6i. Mandi prices --------------------------------------------------------------
SELECT pg_temp.expect('the made-up price is gone', (SELECT count(*) FROM public.market_data WHERE source = 'Ministry of Agriculture'), 0);
INSERT INTO public.market_data (source, price_date, state, district, market_location, crop_name, variety, grade, unit, price_per_unit, min_price, modal_price, max_price) VALUES
    ('agmarknet', CURRENT_DATE,      'Assam',  'Jorhat', 'Jorhat',  'Potato', 'Local', 'FAQ', 'quintal', 1200, 1000, 1200, 1300),
    ('agmarknet', CURRENT_DATE,      'Assam',  'Cachar', 'Silchar', 'Potato', 'Local', 'FAQ', 'quintal', 1400, 1200, 1400, 1500),
    ('agmarknet', CURRENT_DATE - 1,  'Assam',  'Jorhat', 'Jorhat',  'Potato', 'Local', 'FAQ', 'quintal', 1000, 900, 1000, 1100),
    ('agmarknet', CURRENT_DATE - 30, 'Assam',  'Jorhat', 'Jorhat',  'Potato', 'Local', 'FAQ', 'quintal', 1, 1, 1, 1),
    ('agmarknet', CURRENT_DATE,      'Punjab', 'Moga',   'Moga',    'Potato', 'Local', 'FAQ', 'quintal', 5000, 5000, 5000, 5000),
    ('by hand',   CURRENT_DATE,      'Assam',  NULL,     'Majuli',  'Honey',  NULL,    NULL,  'kg',      300, NULL, NULL, NULL);
WITH again AS (
    INSERT INTO public.market_data (source, price_date, state, district, market_location, crop_name, variety, grade, unit, price_per_unit)
    VALUES ('agmarknet', CURRENT_DATE, 'Assam', 'Jorhat', 'Jorhat', 'Potato', 'Local', 'FAQ', 'quintal', 1)
    ON CONFLICT (source, price_date, state, district, market_location, crop_name, variety, grade) DO NOTHING RETURNING 1)
SELECT pg_temp.expect('the same price is stored once', (SELECT count(*) FROM again), 0);
SET LOCAL ROLE authenticated;
SELECT pg_temp.expect('the board averages the markets of the latest day in a state',
    (SELECT (modal_price * 1000 + markets)::bigint FROM public.mandi_board('Assam') WHERE crop_name = 'Potato'), 1300002);
SELECT pg_temp.expect('and shows the days before, without old prices',
    (SELECT (series[1] + array_length(series, 1))::bigint FROM public.mandi_board('Assam') WHERE crop_name = 'Potato'), 1002);
SELECT pg_temp.expect('a price per kilogram is shown per quintal', (SELECT modal_price::bigint FROM public.mandi_board('Assam') WHERE crop_name = 'Honey'), 30000);
SELECT pg_temp.expect('all states together', (SELECT modal_price::bigint FROM public.mandi_board() WHERE crop_name = 'Potato'), 2533);
SELECT pg_temp.expect('the states that have prices', (SELECT count(*) FROM public.mandi_states()), 2);
SELECT pg_temp.expect_denied('users cannot write prices', 'INSERT INTO public.market_data (crop_name, price_per_unit, unit, price_date) VALUES (''x'', 1, ''kg'', CURRENT_DATE)');
SELECT pg_temp.expect_denied('users cannot list where others farm', 'SELECT * FROM public.farm_states()');
RESET ROLE;

-- 7. Every public table has RLS enabled and at least one policy -----------------
RESET ROLE;
SELECT pg_temp.expect('all public tables have RLS enabled',
    (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity), 0);
SELECT pg_temp.expect('all RLS tables have at least one policy',
    (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
        AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid)), 0);

ROLLBACK;

\echo 'All RLS tests passed.'
