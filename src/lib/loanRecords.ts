import { addMonths, format, startOfMonth } from 'date-fns';
import { totalOfType, type TransactionLike } from './financeSummary';

/**
 * How complete the records are that a lender usually asks to see. These are
 * facts from the farm's own books. FarmSync does not score anyone or say how
 * much they can borrow: it cannot know, and people would rely on it.
 */
export interface LoanRecords {
  /** Over the last 12 months. */
  income: number;
  expense: number;
  /** Of the last 12 calendar months, this one included. */
  monthsWithEntries: number;
  /** Over the last 24 months. */
  harvests: number;
  checks: { key: 'money' | 'sales' | 'harvests' | 'land'; done: boolean }[];
}

/** Gaps of a few months are normal in farming; half a year without any entry is not a set of books. */
const ENOUGH_MONTHS = 9;
const ENOUGH_HARVESTS = 2;

/** First day of the 12 and 24 month periods, for loading only what is needed. */
export const loanPeriods = (today = new Date()) => {
  const start = (months: number) => format(startOfMonth(addMonths(today, -(months - 1))), 'yyyy-MM-dd');
  return { money: start(12), harvests: start(24) };
};

export function loanRecords(
  transactions: TransactionLike[],
  harvests: { harvest_date: string }[],
  farms: { total_area: number | null; village: string | null; district: string | null }[],
  today = new Date(),
): LoanRecords {
  const since = loanPeriods(today);
  const until = format(today, 'yyyy-MM-dd');
  const year = transactions.filter((t) => t.transaction_date >= since.money && t.transaction_date <= until);
  const income = totalOfType(year, 'income');
  const monthsWithEntries = new Set(year.map((t) => t.transaction_date.slice(0, 7))).size;
  const recentHarvests = harvests.filter((h) => h.harvest_date >= since.harvests && h.harvest_date <= until).length;
  return {
    income,
    expense: totalOfType(year, 'expense'),
    monthsWithEntries,
    harvests: recentHarvests,
    checks: [
      { key: 'money', done: monthsWithEntries >= ENOUGH_MONTHS },
      { key: 'sales', done: income > 0 },
      { key: 'harvests', done: recentHarvests >= ENOUGH_HARVESTS },
      { key: 'land', done: farms.length > 0 && farms.every((f) => Number(f.total_area) > 0 && !!(f.village || f.district)) },
    ],
  };
}
