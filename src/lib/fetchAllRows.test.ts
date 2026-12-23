import { describe, expect, it, vi } from 'vitest';
import { fetchAllRows, PAGE_SIZE } from './fetchAllRows';

/** A table of `total` rows on a server that returns at most `limit` per request. */
const table = (total: number, limit = 1000, withCount = true) =>
  vi.fn(async (from: number, to: number) => ({
    data: Array.from({ length: Math.max(0, Math.min(total, from + limit, to + 1) - from) }, (_, i) => from + i),
    error: null,
    count: withCount ? total : null,
  }));
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('fetchAllRows', () => {
  it('takes one request when everything fits', async () => {
    const page = table(3);
    expect(await fetchAllRows(page)).toEqual([0, 1, 2]);
    expect(page.mock.calls).toEqual([[0, PAGE_SIZE - 1]]);
  });

  it('takes one request for an empty table and for exactly one full page', async () => {
    const empty = table(0);
    expect(await fetchAllRows(empty)).toEqual([]);
    expect(empty).toHaveBeenCalledTimes(1);
    const full = table(1000);
    expect(await fetchAllRows(full)).toHaveLength(1000);
    expect(full).toHaveBeenCalledTimes(1);
  });

  it('reads past the 1,000 row limit, each row once and in order', async () => {
    const page = table(2500);
    expect(await fetchAllRows(page)).toEqual(upTo(2500));
    expect(page).toHaveBeenCalledTimes(3);
  });

  it('copes with a server limit below the page size, and with no count', async () => {
    expect(await fetchAllRows(table(450, 100))).toEqual(upTo(450));
    expect(await fetchAllRows(table(1500, 1000, false))).toEqual(upTo(1500));
  });

  it('reports an error instead of a partial list', async () => {
    const error = { code: '500', message: 'down' };
    const page = table(1500).mockResolvedValueOnce({ data: upTo(1000), error: null, count: 1500 });
    page.mockResolvedValueOnce({ data: null, error, count: null } as never);
    await expect(fetchAllRows(page)).rejects.toBe(error);
  });

  it('keeps what it has when rows are deleted while reading', async () => {
    const page = table(1500).mockResolvedValueOnce({ data: upTo(1000), error: null, count: 1500 });
    page.mockResolvedValueOnce({ data: null, error: { code: 'PGRST103' }, count: null } as never);
    expect(await fetchAllRows(page)).toHaveLength(1000);
  });
});
