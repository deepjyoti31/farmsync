import { queryOptions, type QueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/**
 * Lists the record forms choose from. They hardly ever change, and are loaded
 * as soon as the app opens so the forms can be filled in without a signal.
 */
const DAY_MS = 24 * 60 * 60 * 1000;

export const financialCategories = queryOptions({
  queryKey: ['financial_categories'],
  staleTime: DAY_MS,
  queryFn: async () => {
    const { data, error } = await supabase.from('financial_categories').select('*').order('name');
    if (error) throw error;
    return data ?? [];
  },
});

export const inventoryCategories = queryOptions({
  queryKey: ['inventory-categories'],
  staleTime: DAY_MS,
  queryFn: async () => {
    const { data, error } = await supabase.from('inventory_categories').select('*').order('name');
    if (error) throw error;
    return data ?? [];
  },
});

export const cropCatalogue = queryOptions({
  queryKey: ['crops'],
  staleTime: DAY_MS,
  queryFn: async () => {
    const { data, error } = await supabase.from('crops').select('*').order('name');
    if (error) throw error;
    return data ?? [];
  },
});

/** Every field the user can see, with its farm, for choosing where to plant. */
export const fieldsWithFarm = queryOptions({
  queryKey: ['fields', 'with-farm'],
  queryFn: async () => {
    const { data, error } = await supabase.from('fields').select('*, farm:farm_id(id, name, organization_id)').order('name');
    if (error) throw error;
    return data ?? [];
  },
});

export const prefetchReferenceData = (queryClient: QueryClient) =>
  Promise.all([
    queryClient.prefetchQuery(financialCategories),
    queryClient.prefetchQuery(inventoryCategories),
    queryClient.prefetchQuery(cropCatalogue),
    queryClient.prefetchQuery(fieldsWithFarm),
  ]);
