import { describe, expect, it } from 'vitest';
import { cropProfit, unlinkedMoney, type PlantingLike } from './cropProfit';

const planting = (id: string, crop: string, field: string, area = 1, areaUnit = 'hectares'): PlantingLike => ({ id, crop, field, plantingDate: '2026-06-01', area, areaUnit });
const money = (type: 'income' | 'expense', amount: number, field_crop_id: string | null) => ({ type, amount, field_crop_id });

const wheat = planting('w', 'Wheat', 'East', 2);
const rice = planting('r', 'Rice', 'East');
const wheat2 = planting('w2', 'Wheat', 'West', 1, 'acres');

describe('cropProfit', () => {
  it('adds up income and costs per planting, best first', () => {
    const lines = cropProfit([wheat, rice], [money('expense', 10000, 'w'), money('income', 50000, 'w'), money('expense', 4000, 'w'), money('expense', 3000, 'r')], [{ field_crop_id: 'w', quantity: 4, unit: 'tonnes' }]);
    expect(lines.map((l) => [l.key, l.profit])).toEqual([['w', 36000], ['r', -3000]]);
    expect(lines[0]).toMatchObject({ income: 50000, cost: 14000, hectares: 2, costPerHectare: 7000, profitPerHectare: 18000, harvested: 40, breakEvenPrice: 350 });
    expect(lines[1]).toMatchObject({ harvested: null, breakEvenPrice: null });
  });

  it('groups by crop and by field', () => {
    const transactions = [money('income', 100, 'w'), money('income', 40, 'w2'), money('expense', 30, 'r')];
    expect(cropProfit([wheat, rice, wheat2], transactions, [], 'crop').map((l) => [l.key, l.profit, l.plantings, l.field])).toEqual([['Wheat', 140, 2, 'East, West'], ['Rice', -30, 1, 'East']]);
    expect(cropProfit([wheat, rice, wheat2], transactions, [], 'field').map((l) => [l.key, l.profit, l.crop])).toEqual([['East', 70, 'Wheat, Rice'], ['West', 40, 'Wheat']]);
  });

  it('uses the revenue noted with a harvest only when no income is linked', () => {
    const harvest = { field_crop_id: 'w', quantity: 10, unit: 'quintal', revenue: 20000 };
    expect(cropProfit([wheat], [money('expense', 5000, 'w')], [harvest])[0].income).toBe(20000);
    expect(cropProfit([wheat], [money('income', 21000, 'w')], [harvest])[0].income).toBe(21000);
    expect(cropProfit([wheat], [], [harvest])[0].profit).toBe(20000);
  });

  it('compares break-even with the plantings that were harvested only', () => {
    const lines = cropProfit([wheat, wheat2], [money('expense', 1000, 'w'), money('expense', 9000, 'w2')], [{ field_crop_id: 'w', quantity: 10, unit: 'quintal' }], 'crop');
    expect(lines[0]).toMatchObject({ cost: 10000, harvested: 10, breakEvenPrice: 100 });
  });

  it('leaves out plantings without money and copes with unknown units', () => {
    expect(cropProfit([wheat], [], [])).toEqual([]);
    const [line] = cropProfit([planting('x', 'Okra', 'Plot', 3, 'ropani')], [money('expense', 10, 'x')], [{ field_crop_id: 'x', quantity: 3, unit: 'crates' }]);
    expect(line).toMatchObject({ hectares: 0, costPerHectare: null, harvested: null, breakEvenPrice: null });
  });
});

it('unlinkedMoney adds up what belongs to the farm as a whole', () => {
  expect(unlinkedMoney([money('expense', 5, null), money('income', 7, null), money('expense', 100, 'w')])).toEqual({ income: 7, cost: 5 });
});
