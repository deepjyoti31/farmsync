/**
 * Equated monthly instalment for an amortising loan.
 * @param principal loan amount
 * @param annualRatePercent nominal annual interest rate, e.g. 7.5 for 7.5%
 * @param termMonths number of monthly payments
 */
export const calculateMonthlyPayment = (
    principal: number,
    annualRatePercent: number,
    termMonths: number,
): number => {
    if (principal <= 0 || termMonths <= 0) return 0;
    const r = annualRatePercent / 100 / 12;
    if (r === 0) return principal / termMonths;
    const factor = Math.pow(1 + r, termMonths);
    return (principal * r * factor) / (factor - 1);
};
