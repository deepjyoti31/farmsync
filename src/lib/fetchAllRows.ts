/** Rows asked for at a time. Supabase returns at most 1,000 per request unless the project raises its limit. */
export const PAGE_SIZE = 1000;

/** PostgREST's "requested range not satisfiable": rows were deleted while the pages were being read. */
const PAST_THE_END = 'PGRST103';

interface Page<T> {
  data: T[] | null;
  error: unknown;
  count: number | null;
}

/**
 * Every row of a query, however many there are. Supabase cuts a longer result
 * off without an error, so a total computed from one request can be wrong.
 *
 * Select with `{ count: 'exact' }`, so a list that fits in one page takes one
 * request, and order by something unique (such as `id`) last, so that no row
 * is skipped or repeated between pages:
 *
 *   fetchAllRows((from, to) =>
 *     supabase.from('t').select('*', { count: 'exact' }).order('id').range(from, to))
 */
export async function fetchAllRows<T>(page: (from: number, to: number) => PromiseLike<Page<T>>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, error, count } = await page(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) {
      if (rows.length > 0 && (error as { code?: string }).code === PAST_THE_END) return rows;
      throw error;
    }
    const batch = data ?? [];
    rows.push(...batch);
    // Go by the count, not by a short page: a project's own limit can be below PAGE_SIZE.
    if (batch.length === 0 || (count !== null && rows.length >= count)) return rows;
  }
}
