-- Part 12: Money per planting
--
-- Income and costs can be linked to the planting they belong to, so the app can
-- show what each crop and field earned. Leaving it empty means the entry is for
-- the farm as a whole.
--
-- Idempotent: safe to re-run.

ALTER TABLE public.financial_transactions
    ADD COLUMN IF NOT EXISTS field_crop_id UUID REFERENCES public.field_crops(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_finance_field_crop ON public.financial_transactions(field_crop_id);

-- Row level security checks the farm of the entry. The planting has to be on
-- that same farm, or an entry could point at a planting of someone else.
CREATE OR REPLACE FUNCTION public.check_transaction_planting()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF NEW.field_crop_id IS NOT NULL AND public.field_crop_farm_id(NEW.field_crop_id) IS DISTINCT FROM NEW.farm_id THEN
        RAISE EXCEPTION 'The planting is not on this farm' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS check_transaction_planting ON public.financial_transactions;
CREATE TRIGGER check_transaction_planting
    BEFORE INSERT OR UPDATE OF field_crop_id, farm_id ON public.financial_transactions
    FOR EACH ROW EXECUTE FUNCTION public.check_transaction_planting();
