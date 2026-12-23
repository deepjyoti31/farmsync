-- Part 15: Real mandi prices
--
-- The fetch-mandi-prices function loads the government's daily prices for the
-- states people farm in. Thousands of rows arrive every day, so the app asks
-- for one row per crop, summed up here, instead of loading them all.
--
-- Idempotent: safe to re-run.

-- A made-up price that every installation came with. It named a ministry as its
-- source, was shown as if it were per quintal, and because it was there the
-- app no longer said that its prices were examples.
DELETE FROM public.market_data
WHERE crop_name = 'Rice' AND market_location = 'National Commodity Exchange' AND source = 'Ministry of Agriculture' AND price_per_unit = 22.50;

ALTER TABLE public.market_data ADD COLUMN IF NOT EXISTS grade TEXT;
-- The same price arrives again when the day's prices are loaded once more.
CREATE UNIQUE INDEX IF NOT EXISTS idx_market_data_price
    ON public.market_data(source, price_date, state, district, market_location, crop_name, variety, grade);
CREATE INDEX IF NOT EXISTS idx_market_data_state_date ON public.market_data(state, price_date DESC);

-- One row per crop with prices in the last two weeks, in rupees per quintal:
-- the average over the markets of the latest day, and the daily average before.
CREATE OR REPLACE FUNCTION public.mandi_board(p_state TEXT DEFAULT NULL)
RETURNS TABLE (crop_name TEXT, price_date DATE, min_price NUMERIC, modal_price NUMERIC, max_price NUMERIC, markets INTEGER, series NUMERIC[])
LANGUAGE sql STABLE SET search_path = public AS $$
    WITH price AS (
        SELECT m.crop_name, m.price_date, m.market_location, COALESCE(m.modal_price, m.price_per_unit) AS modal, m.min_price, m.max_price,
               CASE lower(m.unit) WHEN 'quintal' THEN 1 WHEN 'kg' THEN 100 WHEN 'tonne' THEN 0.1 WHEN 'tonnes' THEN 0.1 END AS per_quintal
        FROM market_data m
        WHERE m.price_date BETWEEN CURRENT_DATE - 14 AND CURRENT_DATE + 1
          AND (p_state IS NULL OR m.state = p_state)
    ),
    day AS (
        SELECT p.crop_name, p.price_date,
               avg(COALESCE(p.min_price, p.modal) * p.per_quintal) AS lowest,
               avg(p.modal * p.per_quintal) AS modal,
               avg(COALESCE(p.max_price, p.modal) * p.per_quintal) AS highest,
               count(DISTINCT p.market_location)::integer AS markets,
               row_number() OVER (PARTITION BY p.crop_name ORDER BY p.price_date DESC) AS ago
        FROM price p
        WHERE p.per_quintal IS NOT NULL
        GROUP BY p.crop_name, p.price_date
    )
    SELECT d.crop_name,
           max(d.price_date),
           round(max(d.lowest) FILTER (WHERE d.ago = 1), 2),
           round(max(d.modal) FILTER (WHERE d.ago = 1), 2),
           round(max(d.highest) FILTER (WHERE d.ago = 1), 2),
           max(d.markets) FILTER (WHERE d.ago = 1),
           array_agg(round(d.modal, 2) ORDER BY d.price_date)
    FROM day d
    WHERE d.ago <= 7
    GROUP BY d.crop_name
    ORDER BY d.crop_name
$$;

-- The states there are prices from.
CREATE OR REPLACE FUNCTION public.mandi_states()
RETURNS SETOF TEXT
LANGUAGE sql STABLE SET search_path = public AS $$
    SELECT DISTINCT m.state FROM market_data m WHERE m.state IS NOT NULL AND m.price_date BETWEEN CURRENT_DATE - 14 AND CURRENT_DATE + 1 ORDER BY 1
$$;

-- What people typed as the state of their farm, for loading only the prices somebody needs.
CREATE OR REPLACE FUNCTION public.farm_states()
RETURNS SETOF TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT DISTINCT trim(f.state) FROM farms f WHERE trim(COALESCE(f.state, '')) <> ''
$$;

GRANT EXECUTE ON FUNCTION public.mandi_board(TEXT), public.mandi_states() TO anon, authenticated;
REVOKE ALL ON FUNCTION public.farm_states() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.farm_states() TO service_role;
