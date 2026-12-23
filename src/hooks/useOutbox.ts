import { useMemo, useSyncExternalStore } from 'react';
import { getOutbox, subscribeOutbox, type OutboxTable, type RowValues } from '@/lib/outbox';
import { withPending } from '@/lib/pendingRows';

/** What is waiting on this device to be sent. */
export const useOutbox = () => useSyncExternalStore(subscribeOutbox, getOutbox);

/**
 * A list from the server together with the changes still waiting on this
 * device. `create` and `compare` must be stable (defined outside the component
 * or memoised).
 */
export function usePendingRows<T extends { id: string }>(
  table: OutboxTable,
  rows: T[],
  create: (values: RowValues & { id: string }) => T | null,
  compare?: (a: T, b: T) => number,
): T[] {
  const { items, settling } = useOutbox();
  return useMemo(() => {
    const merged = withPending(rows, [...settling, ...items], table, create);
    return merged === rows || !compare ? merged : [...merged].sort(compare);
  }, [rows, items, settling, table, create, compare]);
}

/** Ids of the rows of a table with changes that have not been sent, to mark them in lists. */
export function useWaitingIds(table: OutboxTable): ReadonlySet<string> {
  const { items } = useOutbox();
  return useMemo(() => new Set(items.filter((item) => item.table === table && !item.error).map((item) => item.rowId)), [items, table]);
}
