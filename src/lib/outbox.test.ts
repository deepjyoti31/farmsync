// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A server that keeps rows by id, as PostgREST does, and can be out of reach or refuse. */
const { server, supabase } = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const server = {
    rows: new Map<string, Row>(),
    log: [] as string[],
    /** 'ok', no connection, or the answer got lost on the way back. */
    link: 'ok' as 'ok' | 'down' | 'answer-lost',
    refuse: null as null | { code: string; message: string },
  };
  const answer = (work: () => unknown) => ({
    abortSignal: async () => {
      const noAnswer = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 };
      if (server.link === 'down') return noAnswer;
      if (server.refuse) return { data: null, error: server.refuse, status: 403 };
      const result = work();
      return server.link === 'answer-lost' ? noAnswer : result;
    },
  });
  const supabase = {
    from: (table: string) => ({
      insert: (row: Row) =>
        answer(() => {
          const id = String(row.id);
          if (server.rows.has(id)) return { data: null, error: { code: '23505', message: `duplicate key value violates unique constraint "${table}_pkey"` }, status: 409 };
          server.rows.set(id, row);
          server.log.push(`+${table}:${row.title ?? id}`);
          return { data: null, error: null, status: 201 };
        }),
      update: (values: Row) => ({
        eq: (_column: string, id: string) => ({
          select: () =>
            answer(() => {
              const row = server.rows.get(id);
              if (!row) return { data: [], error: null, status: 200 };
              server.rows.set(id, { ...row, ...values });
              server.log.push(`~${table}:${id}`);
              return { data: [{ id }], error: null, status: 200 };
            }),
        }),
      }),
    }),
  };
  return { server, supabase };
});
vi.mock('@/integrations/supabase/client', () => ({ supabase }));

import { discardChange, discardNewRow, flushOutbox, getOutbox, newRowId, openOutbox, retryRefused, rowIdFrom, saveRow, type Change } from './outbox';

const online = vi.spyOn(navigator, 'onLine', 'get');
const add = (title: string, rowId = title): Change => ({ table: 'tasks', op: 'insert', rowId, values: { title }, label: title });
const change = (rowId: string, values: Record<string, unknown>): Change => ({ table: 'tasks', op: 'update', rowId, values, label: rowId });
const titles = () => getOutbox().items.map((item) => item.label);

const goOffline = () => {
  online.mockReturnValue(false);
  server.link = 'down';
};
const goOnline = () => {
  online.mockReturnValue(true);
  server.link = 'ok';
};

beforeEach(() => {
  localStorage.clear();
  server.rows.clear();
  server.log.length = 0;
  server.refuse = null;
  goOnline();
  openOutbox('u1');
});
afterEach(() => openOutbox(null));

describe('saving', () => {
  it('goes straight to the server when it can be reached', async () => {
    await expect(saveRow(add('a'))).resolves.toEqual({ status: 'saved' });
    expect(server.rows.get('a')).toEqual({ id: 'a', title: 'a' });
    expect(getOutbox().items).toEqual([]);
  });

  it('keeps the change on the device without a signal, and sends it later in order', async () => {
    goOffline();
    await expect(saveRow(add('a'))).resolves.toEqual({ status: 'queued' });
    await saveRow(change('a', { title: 'a2' }));
    await saveRow(add('b'));
    expect(titles()).toEqual(['a', 'a', 'b']);
    expect(server.log).toEqual([]);

    goOnline();
    await flushOutbox();
    expect(server.log).toEqual(['+tasks:a', '~tasks:a', '+tasks:b']);
    expect(server.rows.get('a')).toMatchObject({ title: 'a2' });
    expect(getOutbox().items).toEqual([]);
  });

  it('keeps it when the browser says it is online but nothing gets through', async () => {
    server.link = 'down';
    await expect(saveRow(add('a'))).resolves.toEqual({ status: 'queued' });
  });

  it('does not create a row twice when only the answer got lost', async () => {
    server.link = 'answer-lost';
    await saveRow(add('a'));
    server.link = 'ok';
    await flushOutbox();
    expect(server.log).toEqual(['+tasks:a']);
    expect(getOutbox().items).toEqual([]);
  });

  it('joins the queue while others are waiting, so nothing overtakes', async () => {
    goOffline();
    await saveRow(add('a'));
    goOnline();
    await expect(saveRow(change('a', { title: 'z' }))).resolves.toEqual({ status: 'saved' });
    expect(server.log).toEqual(['+tasks:a', '~tasks:a']);
  });

  it('reports a refusal to the form, and does not keep it', async () => {
    server.refuse = { code: '42501', message: 'new row violates row-level security policy' };
    await expect(saveRow(add('a'))).resolves.toEqual({ status: 'failed', message: 'new row violates row-level security policy', code: '42501' });
    server.refuse = null;
    await expect(saveRow(change('missing', {}))).resolves.toMatchObject({ status: 'failed', message: expect.stringContaining('was not saved') });
    expect(getOutbox().items).toEqual([]);
  });

  it('says so when nobody is signed in or the device is full', async () => {
    goOffline();
    openOutbox(null);
    await expect(saveRow(add('a'))).resolves.toMatchObject({ status: 'failed', message: expect.stringContaining('No connection') });
    openOutbox('u1');
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await expect(saveRow(add('a'))).resolves.toMatchObject({ status: 'failed', message: expect.stringContaining('no space left') });
    full.mockRestore();
  });
});

describe('sending', () => {
  it('stops at the first change that cannot get through and keeps the rest', async () => {
    goOffline();
    await saveRow(add('a'));
    await saveRow(add('b'));
    await flushOutbox();
    expect(titles()).toEqual(['a', 'b']);
  });

  it('sets a refused change aside with the reason and goes on with the others', async () => {
    goOffline();
    await saveRow(change('gone', { title: 'x' }));
    await saveRow(add('b'));
    goOnline();
    await flushOutbox();
    expect(server.log).toEqual(['+tasks:b']);
    expect(getOutbox().items).toMatchObject([{ label: 'gone', error: expect.stringContaining('may have been deleted') }]);

    server.rows.set('gone', { id: 'gone' });
    await retryRefused();
    expect(getOutbox().items).toEqual([]);
    expect(server.rows.get('gone')).toMatchObject({ title: 'x' });
  });

  it('keeps sent rows in view until the lists have been reloaded', async () => {
    let reloaded = () => {};
    openOutbox('u1', () => new Promise<void>((resolve) => (reloaded = resolve)));
    goOffline();
    await saveRow(add('a'));
    goOnline();
    const flush = flushOutbox();
    await vi.waitFor(() => expect(getOutbox().items).toEqual([]));
    expect(getOutbox().settling.map((item) => item.label)).toEqual(['a']);
    await vi.waitFor(() => expect(reloaded.toString()).not.toBe('() => {}'));
    reloaded();
    await flush;
    expect(getOutbox().settling).toEqual([]);
  });
});

describe('what stays on the device', () => {
  it('survives closing the app and is only ever shown to its owner', async () => {
    goOffline();
    await saveRow(add('a'));
    openOutbox('u2');
    expect(getOutbox().items).toEqual([]);
    await flushOutbox();
    openOutbox('u1');
    expect(titles()).toEqual(['a']);
  });

  it('can be dropped, together with later changes to the same new row', async () => {
    goOffline();
    await saveRow(add('a'));
    await saveRow(change('a', { title: 'a2' }));
    await saveRow(add('b'));
    discardChange(getOutbox().items[0].id);
    expect(titles()).toEqual(['b']);
    expect(discardNewRow('tasks', 'b')).toBe(true);
    expect(discardNewRow('tasks', 'b')).toBe(false);
    expect(localStorage.getItem('farmsync.outbox.u1')).toBeNull();
  });

  it('ignores a damaged list', () => {
    localStorage.setItem('farmsync.outbox.u1', '{broken');
    openOutbox('u1');
    expect(getOutbox().items).toEqual([]);
  });
});

describe('ids', () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[48][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  it('are valid, random for new rows and repeatable for the same text', async () => {
    expect(newRowId()).toMatch(UUID);
    expect(newRowId()).not.toBe(newRowId());
    expect(await rowIdFrom('t1 2026-11-12')).toMatch(UUID);
    expect(await rowIdFrom('t1 2026-11-12')).toBe(await rowIdFrom('t1 2026-11-12'));
    expect(await rowIdFrom('t1 2026-11-12')).not.toBe(await rowIdFrom('t1 2026-11-19'));
  });

  it('are made without crypto.randomUUID too', () => {
    const native = vi.spyOn(crypto, 'randomUUID').mockName('x');
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, value: undefined });
    expect(newRowId()).toMatch(UUID);
    Reflect.deleteProperty(crypto, 'randomUUID');
    native.mockRestore();
  });
});
