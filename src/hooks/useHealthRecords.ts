import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';
import { fetchAllRows } from '@/lib/fetchAllRows';
import type { RowValues } from '@/lib/outbox';
import { newestFirst } from '@/lib/pendingRows';
import { usePendingRows } from './useOutbox';

export type HealthRecord = Tables<'livestock_health_records'>;
const NO_RECORDS: HealthRecord[] = [];
const byDate = newestFirst('record_date');

/**
 * Every health record of a farm's animals, newest first, with those still
 * waiting on this device to be sent. The Livestock page and
 * its health card share this one cache entry.
 *
 * Reminders need the whole history, not the latest part: a vaccination given a
 * year ago is exactly the one that is due now.
 */
export function useHealthRecords(farmId: string | null) {
  const { data = NO_RECORDS, isLoading } = useQuery({
    queryKey: ['livestock_health_records', farmId],
    enabled: !!farmId,
    queryFn: () =>
      fetchAllRows((from, to) =>
        supabase
          .from('livestock_health_records')
          .select('*, livestock!inner(farm_id)', { count: 'exact' })
          .eq('livestock.farm_id', farmId!)
          .order('record_date', { ascending: false })
          .order('id')
          .range(from, to),
      ),
  });
  const ofThisFarm = useCallback((row: RowValues) => (row.view_farm_id === farmId ? (row as unknown as HealthRecord) : null), [farmId]);
  return { data: usePendingRows('livestock_health_records', data as HealthRecord[], ofThisFarm, byDate), isLoading };
}
