import { addMonths, differenceInCalendarDays, differenceInMonths, format, parseISO } from 'date-fns';
import { calculateMonthlyPayment } from './financialCalc';

export const REPAYMENTS = ['monthly', 'at_end'] as const;
export const LOAN_STATUSES = ['active', 'approved', 'pending', 'paid', 'rejected'] as const;

export interface LoanTerms {
  amount: number;
  /** Percent a year. */
  interest_rate: number;
  term_months: number;
  start_date: string | null;
  repayment: string;
  status: string | null;
}

export interface LoanPosition {
  /** Each month, or once at the end. */
  payment: number;
  /** What is still owed of the amount borrowed, if every payment so far was made. */
  left: number;
  /** Null when the start is not known, or nothing is due any more. */
  nextDue: string | null;
  /** The last payment was due before today. Whether it was made only the farmer knows. */
  ended: boolean;
}

/** Money is owed on these. A loan that was only applied for, refused or repaid is not a debt. */
export const isOwed = (status: string | null): boolean => status === 'active' || status === 'approved';

/**
 * Where a loan stands by its own plan. FarmSync does not record repayments, so
 * this is what should be true, and the page says so.
 */
export function loanPosition(loan: LoanTerms, today: Date = new Date()): LoanPosition {
  const { amount, interest_rate: rate, term_months: months } = loan;
  const atEnd = loan.repayment === 'at_end';
  // Interest on a loan repaid in one go is not added to the loan along the way.
  const payment = atEnd ? amount * (1 + (rate / 100) * (months / 12)) : calculateMonthlyPayment(amount, rate, months);
  if (!isOwed(loan.status)) return { payment, left: 0, nextDue: null, ended: false };
  if (!loan.start_date) return { payment, left: amount, nextDue: null, ended: false };

  const start = parseISO(loan.start_date);
  const day = (date: Date) => format(date, 'yyyy-MM-dd');
  const end = addMonths(start, months);
  // On the day a payment is due it counts as still to be made.
  const ended = differenceInCalendarDays(today, end) > 0;
  if (atEnd) return { payment, left: amount, nextDue: day(end), ended };
  if (ended) return { payment, left: 0, nextDue: null, ended };

  const passed = Math.max(0, differenceInMonths(today, start));
  const dueToday = passed > 0 && differenceInCalendarDays(today, addMonths(start, passed)) === 0;
  const made = dueToday ? passed - 1 : passed;
  const r = rate / 100 / 12;
  const growth = Math.pow(1 + r, made);
  const left = r === 0 ? amount * (1 - made / months) : amount * growth - payment * ((growth - 1) / r);
  return { payment, left: Math.max(0, left), nextDue: day(addMonths(start, made + 1)), ended };
}
