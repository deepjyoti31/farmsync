import { describe, expect, it } from 'vitest';
import type { OutboxItem } from './outbox';
import { newestFirst, withPending } from './pendingRows';

interface Task { id: string; title: string; farm_id: string; status?: string; crop?: string }
const item = (partial: Partial<OutboxItem>): OutboxItem => ({ id: 'x', at: '', table: 'tasks', op: 'insert', rowId: 'n', values: {}, label: '', ...partial });
const ofFarm1 = (row: Record<string, unknown>) => (row.farm_id === 'f1' ? (row as unknown as Task) : null);
const saved: Task[] = [{ id: 'a', title: 'Feed', farm_id: 'f1' }];

describe('withPending', () => {
  it('returns the same list when nothing is waiting for it', () => {
    expect(withPending(saved, [], 'tasks', ofFarm1)).toBe(saved);
    expect(withPending(saved, [item({ table: 'harvests' })], 'tasks', ofFarm1)).toBe(saved);
  });

  it('adds new rows of this list, with what is only for show', () => {
    const items = [item({ rowId: 'n', values: { title: 'Mow', farm_id: 'f1' }, view: { crop: 'Wheat' } }), item({ rowId: 'm', values: { title: 'Other', farm_id: 'f2' } })];
    expect(withPending(saved, items, 'tasks', ofFarm1)).toEqual([saved[0], { id: 'n', title: 'Mow', farm_id: 'f1', crop: 'Wheat' }]);
  });

  it('applies changes in order, also to rows that are new themselves', () => {
    const items = [
      item({ op: 'update', rowId: 'a', values: { status: 'completed' } }),
      item({ rowId: 'n', values: { title: 'Mow', farm_id: 'f1' } }),
      item({ op: 'update', rowId: 'n', values: { title: 'Mow twice' } }),
      item({ op: 'update', rowId: 'elsewhere', values: { title: '?' } }),
    ];
    expect(withPending(saved, items, 'tasks', ofFarm1)).toEqual([
      { id: 'a', title: 'Feed', farm_id: 'f1', status: 'completed' },
      { id: 'n', title: 'Mow twice', farm_id: 'f1' },
    ]);
  });

  it('does not show a row twice once the server has it, nor a refused one at all', () => {
    expect(withPending(saved, [item({ rowId: 'a', values: { title: 'Feed', farm_id: 'f1' } })], 'tasks', ofFarm1)).toEqual(saved);
    expect(withPending(saved, [item({ values: { farm_id: 'f1' }, error: 'refused' })], 'tasks', ofFarm1)).toBe(saved);
  });
});

it('newestFirst sorts by a date column, undated last', () => {
  const rows = [{ d: '2026-01-01' }, { d: null }, { d: '2026-03-01' }];
  expect([...rows].sort(newestFirst('d')).map((r) => r.d)).toEqual(['2026-03-01', '2026-01-01', null]);
});
