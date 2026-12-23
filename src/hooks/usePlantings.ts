import { named } from '@/lib/names';
import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { fetchAllRows } from '@/lib/fetchAllRows';
import type { RowValues } from '@/lib/outbox';
import { usePendingRows } from './useOutbox';

export interface PlantingOption {
  id: string;
  name: string | null;
  planting_date: string;
  field_id: string;
  crop: { name: string } | null;
  fields: { name: string; area: number; area_unit: string; farm_id: string } | null;
}

const NONE: PlantingOption[] = [];
const latestFirst = (a: PlantingOption, b: PlantingOption) => b.planting_date.localeCompare(a.planting_date);

/** Every planting of a farm with its crop and field, latest first, with those not sent yet. */
export function usePlantings(farmId: string | null) {
  const { data = NONE, isLoading } = useQuery({
    queryKey: ['field_crops', farmId, 'with-field'],
    enabled: !!farmId,
    queryFn: async () =>
      (await fetchAllRows((from, to) =>
        supabase
          .from('field_crops')
          .select('id, name, planting_date, field_id, crop:crops(name), fields!inner(name, area, area_unit, farm_id)', { count: 'exact' })
          .eq('fields.farm_id', farmId!)
          .order('planting_date', { ascending: false })
          .order('id')
          .range(from, to),
      )) as PlantingOption[],
  });
  const ofThisFarm = useCallback((row: RowValues) => ((row as { fields?: { farm_id?: string } }).fields?.farm_id === farmId ? (row as unknown as PlantingOption) : null), [farmId]);
  return { plantings: usePendingRows('field_crops', data, ofThisFarm, latestFirst), isLoading };
}

export const cropNameOf = (planting: PlantingOption, fallback: string) => named(planting.crop?.name) || planting.name || fallback;
