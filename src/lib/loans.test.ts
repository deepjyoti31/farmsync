import { describe, expect, it } from 'vitest';
import { loanPosition, type LoanTerms } from './loans';

const loan = (change: Partial<LoanTerms> = {}): LoanTerms => ({ amount: 120_000, interest_rate: 12, term_months: 12, start_date: '2026-01-15', repayment: 'monthly', status: 'active', ...change });
const on = (date: string, change?: Partial<LoanTerms>) => loanPosition(loan(change), new Date(`${date}T10:00:00`));

describe('a loan repaid every month', () => {
  it('has the whole amount left before the first payment', () => {
    expect(on('2026-02-10')).toMatchObject({ left: 120_000, nextDue: '2026-02-15', ended: false });
  });

  it('counts a payment as made from the day after it was due', () => {
    expect(on('2026-02-15')).toMatchObject({ left: 120_000, nextDue: '2026-02-15' });
    // One payment of 10,661.85, of which 1,200 is interest.
    const after = on('2026-02-16');
    expect(after.payment).toBeCloseTo(10_661.85, 1);
    expect(after.left).toBeCloseTo(110_538.15, 1);
    expect(after.nextDue).toBe('2026-03-15');
  });

  it('is paid off with the last payment', () => {
    // Eleven payments made: the last one is what is left, with a month of interest.
    const last = on('2027-01-14');
    expect(last.left * 1.01).toBeCloseTo(last.payment, 4);
    expect(on('2027-01-16')).toMatchObject({ left: 0, nextDue: null, ended: true });
  });

  it('works without interest', () => {
    expect(on('2026-07-20', { interest_rate: 0 })).toMatchObject({ payment: 10_000, left: 60_000 });
  });

  it('that starts at the end of a month falls due at the end of shorter ones', () => {
    expect(on('2026-02-01', { start_date: '2026-01-31' }).nextDue).toBe('2026-02-28');
  });
});

describe('a loan repaid in one go', () => {
  it('stays whole until its day, and says what will be due then', () => {
    expect(on('2026-09-01', { repayment: 'at_end', interest_rate: 7, term_months: 12 })).toEqual({ payment: expect.closeTo(128_400, 6), left: 120_000, nextDue: '2027-01-15', ended: false });
  });
  it('does not disappear when the day has passed: only the farmer knows if it was repaid', () => {
    expect(on('2027-02-01', { repayment: 'at_end' })).toMatchObject({ left: 120_000, nextDue: '2027-01-15', ended: true });
  });
});

it('owes nothing on loans that were repaid, refused or only applied for', () => {
  for (const status of ['paid', 'rejected', 'pending', null]) expect(on('2026-06-01', { status })).toMatchObject({ left: 0, nextDue: null });
  expect(on('2026-06-01', { status: 'approved' }).left).toBeGreaterThan(0);
});

it('counts the whole amount when the start is not known', () => {
  expect(on('2026-06-01', { start_date: null })).toMatchObject({ left: 120_000, nextDue: null });
});
