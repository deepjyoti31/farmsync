// @vitest-environment jsdom
import React, { useEffect } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { format, subDays } from 'date-fns';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Pages whose lists grow past what Supabase returns in one request. The stand-in
 * below cuts every answer off at 1,000 rows without an error, as the real one does.
 */
type Row = Record<string, unknown>;
const { db, toast, downloadCsv } = vi.hoisted(() => ({
  db: { tables: {} as Record<string, Row[]>, waiting: new Set<string>() },
  toast: vi.fn(),
  downloadCsv: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => {
  const from = (table: string) => {
    let [start, end] = [0, Infinity];
    let single = false;
    const query: Row = new Proxy({} as Row, {
      get: (_target, method: string) => {
        if (method === 'then') {
          if (db.waiting.has(table)) return () => new Promise(() => {});
          const all = db.tables[table] ?? [];
          const rows = all.slice(start, Math.min(end + 1, start + 1000));
          const answer = Promise.resolve({ data: single ? rows[0] ?? null : rows, error: null, count: all.length });
          return answer.then.bind(answer);
        }
        return (...args: number[]) => {
          if (method === 'range') [start, end] = args;
          if (method === 'limit') end = args[0] - 1;
          if (method === 'single') single = true;
          return query;
        };
      },
    });
    return query;
  };
  return { supabase: { from } };
});
vi.mock('@/hooks/use-toast', () => ({ toast }));
vi.mock('@/hooks/useFarmMembers', () => ({ useFarmMembers: () => ({ data: [] }) }));
vi.mock('@/components/farms/NoFarmState', () => ({ default: () => null }));
vi.mock('@/components/tasks/TaskFormDialog', () => ({ default: () => null }));
vi.mock('@/components/sustainability/LogEntryDialog', () => ({ default: () => null }));
vi.mock('@/components/farms/FarmSelector', () => ({
  default: function Picker({ onFarmChange }: { onFarmChange: (id: string) => void }) {
    useEffect(() => onFarmChange('f1'), [onFarmChange]);
    return null;
  },
}));
vi.mock('@/lib/csv', async (original) => ({ ...(await original<typeof import('@/lib/csv')>()), downloadCsv }));

import Livestock from './Livestock';
import StandardDetail from './compliance/StandardDetail';
import Sustainability from './Sustainability';
import Tasks from './Tasks';

const repeat = (n: number, row: (i: number) => Row) => Array.from({ length: n }, (_, i) => row(i));
const input = (i: number, product_name = 'Compost') => ({
  id: `l${i}`, log_date: '2026-05-01', type: 'fertilizer', product_name, quantity: 1, unit: 'kg', method: null, notes: null, fields: { name: 'East' },
});
const water = (i: number) => ({ id: `w${i}`, usage_date: '2026-05-01', volume: 1, unit: 'liters', source: 'well', fields: { name: 'East' } });

const open = (page: React.ReactElement, path = '/') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={page} />
          <Route path="/compliance/:id" element={page} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
const openTab = (name: string) => fireEvent.mouseDown(screen.getByRole('tab', { name }), { button: 0 });

beforeEach(() => {
  db.tables = {};
  db.waiting.clear();
  toast.mockReset();
  downloadCsv.mockReset();
});
afterEach(cleanup);

describe('Tasks', () => {
  const done = (i: number) => ({ id: `d${i}`, title: `Feed ${i}`, status: 'completed', due_date: '2025-01-01', priority: 'low' });
  beforeEach(() => {
    db.tables.tasks = [
      ...repeat(1200, done),
      { id: 'open', title: 'Repair the pump', status: 'pending', due_date: '2026-01-01', priority: 'high' },
    ];
  });

  it('shows an open task that comes after 1,000 finished ones', async () => {
    open(<Tasks />);
    expect(await screen.findByText('Repair the pump', { selector: 'span' })).toBeTruthy();
    expect(screen.getByText(/^1 open/)).toBeTruthy();
  });

  it('counts every finished task but draws them in steps', async () => {
    const { container } = open(<Tasks />);
    // Plain selectors here: looking things up by role is slow with this many rows.
    const drawn = (selector: string) => container.querySelectorAll(selector).length;
    const press = (text: string) => fireEvent.click(screen.getByText(text, { selector: 'button' }));
    await screen.findByText('Repair the pump', { selector: 'span' });
    press('Done');
    expect(drawn('li')).toBe(50);
    expect(screen.getByText('50 of 1200')).toBeTruthy();
    press('Show more');
    expect(drawn('li')).toBe(100);

    press('Board');
    expect(drawn('[aria-labelledby="col-completed"] article')).toBe(100);
    expect(container.querySelector('#col-completed')?.textContent).toBe('Done1200');
  });

  it('finds a task that is not drawn yet', async () => {
    open(<Tasks />);
    await screen.findByText('Repair the pump', { selector: 'span' });
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Feed 1199' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });
});

describe('Sustainability', () => {
  it('exports every record and draws the first ones', async () => {
    db.tables.sustainability_logs = repeat(2300, (i) => input(i));
    db.tables.water_usage = repeat(1001, water);
    open(<Sustainability />);
    expect(await screen.findByText('50 of 2300')).toBeTruthy();
    expect(screen.getAllByRole('row')).toHaveLength(51); // with the heading

    openTab('Reports');
    const [inputs, waters] = await screen.findAllByRole('button', { name: /Export CSV/ });
    fireEvent.click(inputs);
    fireEvent.click(waters);
    const lines = downloadCsv.mock.calls.map(([, csv]) => (csv as string).trim().split('\n').length - 1);
    expect(lines).toEqual([2300, 1001]);
  });

  it('refuses an audit report while a log is still loading', async () => {
    db.tables.sustainability_logs = repeat(3, (i) => input(i));
    db.waiting.add('water_usage');
    open(<Sustainability />);
    expect(await screen.findAllByText('Compost')).toHaveLength(3);
    openTab('Reports');
    fireEvent.click(await screen.findByRole('button', { name: /Download PDF/ }));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Still loading' }));
  });
});

describe('Compliance check', () => {
  it('finds a banned product after 1,000 allowed ones', async () => {
    db.tables.compliance_standards = [{ id: 's1', name: 'Organic' }];
    db.tables.compliance_rules = [
      { id: 'r1', standard_id: 's1', category: 'Inputs', rule_description: 'No banned pesticides', severity: 'critical', validation_logic: { banned: ['Endosulfan'] } },
    ];
    db.tables.sustainability_logs = [...repeat(1100, (i) => input(i)), input(1100, 'Endosulfan')];
    open(<StandardDetail />, '/compliance/s1');
    fireEvent.click(await screen.findByRole('button', { name: /Run/ }));
    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(toast.mock.calls[0][0].title).toBe('1 rule failed');
  });
});

describe('Livestock', () => {
  const daysAgo = (n: number) => format(subDays(new Date(), n), 'yyyy-MM-dd');
  const cow = (i: number) => ({ id: `c${i}`, tag_id: `T${i}`, status: 'active', breed: null, livestock_type: { name: 'Cow' } });
  const checkup = (i: number) => ({ id: `h${i}`, livestock_id: `c${i % 60}`, record_type: 'checkup', record_date: daysAgo(1), next_due_date: null });
  beforeEach(() => {
    // The production chart measures its box, which jsdom cannot.
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    db.tables.livestock = repeat(60, cow);
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each([250, 1100])('reminds of an old vaccination that comes after %i newer records', async (newer) => {
    db.tables.livestock_health_records = [
      ...repeat(newer, checkup),
      { id: 'old', livestock_id: 'c7', record_type: 'vaccination', record_date: daysAgo(360), next_due_date: daysAgo(-5) },
    ];
    open(<Livestock />);
    expect(await screen.findByText(/^vaccination: .*T7/)).toBeTruthy();
  });

  it('adds up every milking of the month', async () => {
    // 40 milkings a day for 30 days, newest first, one litre each.
    db.tables.livestock_production = repeat(1200, (i) => ({
      id: `p${i}`, livestock_id: `c${i % 20}`, production_type: 'milk', production_date: daysAgo(Math.floor(i / 40)), quantity: 1, unit: 'liters',
    }));
    open(<Livestock />);
    expect((await screen.findByText(/^30 days:/)).textContent).toBe('30 days: 1,200 litres');
    expect(screen.getByText(/^7 days:/).textContent).toBe('7 days: 280 litres');
  });

  it('counts a large flock in full and draws it in steps', async () => {
    db.tables.livestock = repeat(1300, cow);
    open(<Livestock />);
    expect(await screen.findByText('1300 of 1300 animals')).toBeTruthy();
    expect(screen.getAllByRole('row')).toHaveLength(51); // with the heading
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(screen.getAllByRole('row')).toHaveLength(101);
  });
});
