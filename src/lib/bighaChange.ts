import type { Polygon } from 'geojson';
import { calculateArea } from '@/utils/mapUtils';
import { isBigha, isUnspecifiedBigha } from './bigha';
import { toHectares } from './yieldAnalytics';

interface Plot {
  id: string;
  name: string;
  area: number | null;
  unit: string | null;
  boundaries: unknown;
}

export interface PlotChange {
  table: 'farms' | 'fields';
  id: string;
  name: string;
  values: { area_unit: string; total_area?: number; area?: number };
  /** The size in hectares as it is counted now, and as it will be. */
  before: number;
  after: number;
}

/**
 * What giving a farm another bigha means for its records.
 *
 * "2 bigha" that someone typed stays 2, and turns out larger or smaller. An
 * area worked out from the map is right as it is in hectares, so there the
 * number changes instead.
 */
export function bighaChange(
  farm: { id: string; name: string; total_area: number | null; area_unit: string | null; boundaries: unknown },
  fields: { id: string; name: string; area: number; area_unit: string; boundaries: unknown }[],
  unit: string,
): PlotChange[] {
  const change = (table: 'farms' | 'fields', { id, name, area, unit: old, boundaries }: Plot): PlotChange[] => {
    if (!isBigha(old) || old === unit) return [];
    const column = table === 'farms' ? 'total_area' : 'area';
    const drawn = boundaries ? calculateArea(boundaries as Polygon, old!) : 0;
    const fromMap = !!area && drawn > 0 && Math.abs(area - drawn) / drawn < 0.01;
    const next = fromMap ? Math.round(calculateArea(boundaries as Polygon, unit) * 100) / 100 : area;
    return [{
      table,
      id,
      name,
      values: { area_unit: unit, ...(fromMap ? { [column]: next } : {}) },
      before: toHectares(area ?? 0, old) ?? 0,
      after: toHectares(next ?? 0, unit) ?? 0,
    }];
  };
  return [
    ...change('farms', { ...farm, area: farm.total_area, unit: farm.area_unit }),
    ...fields.flatMap((field) => change('fields', { ...field, unit: field.area_unit })),
  ];
}

type Measured = { area_unit: string | null };

/** True when a farm or one of its fields is measured in a bigha whose size was never chosen. */
export const needsBighaSize = (farm: Measured, fields: Measured[]): boolean => [farm, ...fields].some((plot) => isUnspecifiedBigha(plot.area_unit));

export const usesBigha = (farm: Measured, fields: Measured[]): boolean => [farm, ...fields].some((plot) => isBigha(plot.area_unit));
