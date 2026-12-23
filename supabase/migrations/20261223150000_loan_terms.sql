-- Part 13: When a loan started, and how it is repaid
--
-- Loans could be shown but not recorded. For the app to say what is left to
-- repay it needs the day the money was received, and whether the loan is paid
-- back every month or in one go at the end, as crop loans on a Kisan Credit
-- Card are.
--
-- Idempotent: safe to re-run.

ALTER TABLE public.loans ADD COLUMN IF NOT EXISTS start_date DATE;
ALTER TABLE public.loans ADD COLUMN IF NOT EXISTS repayment TEXT NOT NULL DEFAULT 'monthly';

ALTER TABLE public.loans DROP CONSTRAINT IF EXISTS loans_repayment_check;
ALTER TABLE public.loans ADD CONSTRAINT loans_repayment_check CHECK (repayment IN ('monthly', 'at_end'));

-- A policy cannot end before it starts. NOT VALID leaves rows alone that are already there.
ALTER TABLE public.insurance_policies DROP CONSTRAINT IF EXISTS insurance_policies_period_check;
ALTER TABLE public.insurance_policies ADD CONSTRAINT insurance_policies_period_check CHECK (end_date >= start_date) NOT VALID;
