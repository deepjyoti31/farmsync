import { transactionType, type TransactionLike } from './financeSummary';
import { toHectares, toTonnes } from './yieldAnalytics';

/** Mandi prices are per quintal, so costs per harvested quantity are too. */
const QUINTALS_PER_TONNE = 10;

export interface PlantingLike {
  id: string;
  /** What to call the crop, e.g. "Wheat". */
  crop: string;
  field: string;
  plantingDate: string;
  area: number;
  areaUnit: string;
}

export interface HarvestLike {
  field_crop_id: string;
  quantity: number;
  unit: string;
  revenue?: number | null;
}

export interface CropProfit {
  /** The planting, crop or field this line is about. */
  key: string;
  crop: string;
  field: string;
  /** First sowing date of the plantings in this line. */
  plantingDate: string;
  plantings: number;
  hectares: number;
  income: number;
  cost: number;
  profit: number;
  /** Per hectare; null when the area is unknown. */
  costPerHectare: number | null;
  profitPerHectare: number | null;
  /** Quintals; null when nothing has been harvested in a known unit. */
  harvested: number | null;
  /** What a quintal has to sell for to cover the costs. */
  breakEvenPrice: number | null;
}

const line = (key: string, plantings: PlantingLike[], money: Map<string, { income: number; cost: number }>, harvests: Map<string, number>): CropProfit => {
  const hectares = plantings.reduce((sum, p) => sum + (toHectares(p.area, p.areaUnit) ?? 0), 0);
  const income = plantings.reduce((sum, p) => sum + (money.get(p.id)?.income ?? 0), 0);
  const cost = plantings.reduce((sum, p) => sum + (money.get(p.id)?.cost ?? 0), 0);
  const quantities = plantings.filter((p) => harvests.has(p.id)).map((p) => harvests.get(p.id)!);
  const harvested = quantities.length > 0 ? quantities.reduce((a, b) => a + b, 0) : null;
  // Costs of plantings still in the ground say nothing about what was harvested.
  const costOfHarvested = plantings.reduce((sum, p) => sum + (harvests.has(p.id) ? money.get(p.id)?.cost ?? 0 : 0), 0);
  const names = (pick: (p: PlantingLike) => string) => Array.from(new Set(plantings.map(pick))).join(', ');
  return {
    key,
    crop: names((p) => p.crop),
    field: names((p) => p.field),
    plantingDate: plantings.map((p) => p.plantingDate).sort()[0],
    plantings: plantings.length,
    hectares,
    income,
    cost,
    profit: income - cost,
    costPerHectare: hectares > 0 ? cost / hectares : null,
    profitPerHectare: hectares > 0 ? (income - cost) / hectares : null,
    harvested,
    breakEvenPrice: harvested && costOfHarvested > 0 ? costOfHarvested / harvested : null,
  };
};

export type ProfitGroup = 'planting' | 'crop' | 'field';

/**
 * What each planting, crop or field earned, most profitable first.
 *
 * Income is the income linked to a planting. Only when there is none does the
 * revenue noted with its harvest count, so a sale is never counted twice.
 * Plantings without any money are left out.
 */
export function cropProfit(
  plantings: PlantingLike[],
  transactions: (Pick<TransactionLike, 'amount' | 'type' | 'category'> & { field_crop_id: string | null })[],
  harvests: HarvestLike[],
  group: ProfitGroup = 'planting',
): CropProfit[] {
  const money = new Map<string, { income: number; cost: number }>();
  for (const t of transactions) {
    const type = transactionType(t);
    if (!t.field_crop_id || !type) continue;
    const entry = money.get(t.field_crop_id) ?? { income: 0, cost: 0 };
    entry[type === 'income' ? 'income' : 'cost'] += Number(t.amount) || 0;
    money.set(t.field_crop_id, entry);
  }

  const quintals = new Map<string, number>();
  const revenue = new Map<string, number>();
  for (const h of harvests) {
    const tonnes = toTonnes(Number(h.quantity), h.unit);
    if (tonnes) quintals.set(h.field_crop_id, (quintals.get(h.field_crop_id) ?? 0) + tonnes * QUINTALS_PER_TONNE);
    if (h.revenue) revenue.set(h.field_crop_id, (revenue.get(h.field_crop_id) ?? 0) + Number(h.revenue));
  }
  for (const [id, amount] of revenue) {
    const entry = money.get(id) ?? { income: 0, cost: 0 };
    if (entry.income === 0) money.set(id, { ...entry, income: amount });
  }

  const groups = new Map<string, PlantingLike[]>();
  for (const planting of plantings) {
    if (!money.has(planting.id)) continue;
    const key = group === 'planting' ? planting.id : planting[group];
    groups.set(key, [...(groups.get(key) ?? []), planting]);
  }
  return Array.from(groups, ([key, members]) => line(key, members, money, quintals)).sort((a, b) => b.profit - a.profit);
}

/** Money of the farm that is not linked to any planting. */
export const unlinkedMoney = (transactions: (Pick<TransactionLike, 'amount' | 'type' | 'category'> & { field_crop_id: string | null })[]) => {
  const total = { income: 0, cost: 0 };
  for (const t of transactions) {
    const type = transactionType(t);
    if (type && !t.field_crop_id) total[type === 'income' ? 'income' : 'cost'] += Number(t.amount) || 0;
  }
  return total;
};
