import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { BoardSource } from '@/lib/marketPrices';
import { stateOf } from '../../supabase/functions/_shared/states';

/** New prices arrive a few times a day. */
const FRESH_MS = 30 * 60_000;

/** States with prices from the last two weeks. Empty until prices have been loaded into this installation. */
export function useMandiStates(enabled = true) {
  return useQuery({
    queryKey: ['mandi', 'states'],
    enabled,
    staleTime: FRESH_MS,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('mandi_states');
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** One row per crop for a state, or for all of them together (null). */
export function useMandiBoard(state: string | null, enabled = true) {
  return useQuery({
    queryKey: ['mandi', 'board', state],
    enabled,
    staleTime: FRESH_MS,
    queryFn: async (): Promise<BoardSource[]> => {
      const { data, error } = await supabase.rpc('mandi_board', state ? { p_state: state } : {});
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** The state to start with: the farm's own when there are prices from it. `missing` is the farm's state when there are none. */
export const mandiStateFor = (farmState: string | null | undefined, states: string[]): { state: string | null; missing: string | null } => {
  const own = stateOf(farmState);
  return own && states.includes(own) ? { state: own, missing: null } : { state: null, missing: own };
};
