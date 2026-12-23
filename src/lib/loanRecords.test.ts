import { describe, expect, it } from 'vitest';
import { loanPeriods, loanRecords } from './loanRecords';

const today = new Date(2026, 11, 23);
const entry = (transaction_date: string, type: 'income' | 'expense' = 'expense', amount = 100) => ({ transaction_date, type, amount });
const farm = { total_area: 2, village: 'Majuli', district: null };
const done = (records: ReturnType<typeof loanRecords>) => records.checks.filter((c) => c.done).map((c) => c.key);

describe('loanRecords', () => {
  it('covers whole calendar months', () => {
    expect(loanPeriods(today)).toEqual({ money: '2026-01-01', harvests: '2025-01-01' });
  });

  it('adds up the last 12 months only', () => {
    const records = loanRecords([entry('2026-01-01', 'income', 500), entry('2026-12-23'), entry('2025-12-31', 'income', 9999), entry('2027-01-05', 'income', 9999)], [], [], today);
    expect(records).toMatchObject({ income: 500, expense: 100, monthsWithEntries: 2, harvests: 0 });
  });

  it('ticks off what is complete', () => {
    const months = Array.from({ length: 9 }, (_, i) => entry(`2026-0${i + 1}-15`, i === 0 ? 'income' : 'expense'));
    const harvests = [{ harvest_date: '2025-04-02' }, { harvest_date: '2026-04-05' }];
    expect(done(loanRecords(months, harvests, [farm], today))).toEqual(['money', 'sales', 'harvests', 'land']);
    expect(done(loanRecords(months.slice(1), harvests.slice(1), [farm, { ...farm, total_area: null }], today))).toEqual([]);
    expect(done(loanRecords([], [], [], today))).toEqual([]);
  });
});
