import { describe, expect, it } from 'vitest';
import { calculateMonthlyPayment } from './financialCalc';

describe('calculateMonthlyPayment', () => {
  it('matches the standard EMI formula', () => {
    // ₹1,00,000 at 12% p.a. over 12 months is ₹8,884.88 per month.
    expect(calculateMonthlyPayment(100000, 12, 12)).toBeCloseTo(8884.88, 2);
  });

  it('splits evenly at zero interest', () => {
    expect(calculateMonthlyPayment(1200, 0, 12)).toBe(100);
  });

  it('returns 0 for invalid input', () => {
    expect(calculateMonthlyPayment(0, 10, 12)).toBe(0);
    expect(calculateMonthlyPayment(1000, 10, 0)).toBe(0);
  });
});
