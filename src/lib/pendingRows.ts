import type { OutboxItem, OutboxTable, RowValues } from './outbox';

/**
 * A list from the server with the changes that have not reached it yet, so a
 * record saved without a signal shows up where it belongs.
 *
 * `create` turns a new row's values into a row of this list, or null when it
 * belongs to another one (another farm, say). Refused changes are left out:
 * they are not saved, and are listed separately for the user to deal with.
 */
export function withPending<T extends { id: string }>(
  rows: T[],
  items: OutboxItem[],
  table: OutboxTable,
  create: (values: RowValues & { id: string }) => T | null,
): T[] {
  const changes = items.filter((item) => item.table === table && !item.error);
  if (changes.length === 0) return rows;

  const byId = new Map(rows.map((row) => [row.id, row]));
  for (const { op, rowId, values, view } of changes) {
    const existing = byId.get(rowId);
    if (op === 'update') {
      if (existing) byId.set(rowId, { ...existing, ...values, ...view });
    } else if (!existing) {
      const row = create({ ...values, ...view, id: rowId });
      if (row) byId.set(rowId, row);
    }
  }
  return Array.from(byId.values());
}

/** For lists ordered by a date column, newest first. */
export const newestFirst =
  <K extends string>(column: K) =>
  <T extends Partial<Record<K, unknown>>>(a: T, b: T): number =>
    String(b[column] ?? '').localeCompare(String(a[column] ?? ''));
