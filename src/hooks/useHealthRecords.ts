import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { fetchAllRows } from '@/lib/fetchAllRows';

/**
 * Every health record of a farm's animals, newest first. The Livestock page and
 * its health card share this one cache entry.
 *
 * Reminders need the whole history, not the latest part: a vaccination given a
 * year ago is exactly the one that is due now.
 */
export function useHealthRecords(farmId: string | null) {
  return useQuery({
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
}
