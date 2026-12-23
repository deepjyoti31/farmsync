import { supabase } from '@/integrations/supabase/client';
import { sessionOutOfReach } from './storedSession';

/**
 * Records saved without a signal.
 *
 * A change that cannot reach the server is kept on the device, in order, and
 * sent when the connection returns. Every new row gets its id here rather than
 * in the database, so sending one twice (the answer to the first attempt got
 * lost) is recognised instead of creating a second row.
 *
 * Kept in localStorage under the user's id: it survives closing the app and
 * signing out, and is never shown or sent for anyone else.
 */
export type OutboxTable =
  | 'tasks'
  | 'financial_transactions'
  | 'field_crops'
  | 'harvests'
  | 'inventory'
  | 'livestock_health_records'
  | 'livestock_production'
  | 'sustainability_logs'
  | 'water_usage';

export type RowValues = Record<string, unknown>;

export interface Change {
  table: OutboxTable;
  op: 'insert' | 'update';
  rowId: string;
  values: RowValues;
  /** What to call it when listing what is waiting, e.g. the task's title. */
  label: string;
  /** For showing the row before it is sent: names of related rows and so on. Not sent. */
  view?: RowValues;
}

export interface OutboxItem extends Change {
  id: string;
  /** When it was saved on the device. */
  at: string;
  /** Why the server refused it. Such an item waits for the user to try again or discard it. */
  error?: string;
}

export type SaveResult = { status: 'saved' } | { status: 'queued' } | { status: 'failed'; message: string; code?: string };

export interface OutboxState {
  /** Everything not on the server yet, oldest first. */
  items: OutboxItem[];
  /** Sent, but the lists on screen have not been reloaded yet. */
  settling: OutboxItem[];
  sending: boolean;
}

/** Long enough for a slow connection, short enough not to leave someone waiting in a field. */
const SEND_TIMEOUT_MS = 15_000;

const offline = () => navigator.onLine === false;
const keyFor = (user: string) => `farmsync.outbox.${user}`;

let userId: string | null = null;
let state: OutboxState = { items: [], settling: [], sending: false };
let flushing: Promise<void> | null = null;
let reload: () => Promise<unknown> = async () => {};
const listeners = new Set<() => void>();

const setState = (next: Partial<OutboxState>) => {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
};

const readItems = (user: string): OutboxItem[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(keyFor(user)) ?? '[]');
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
};

/** Change the saved list. Reads it again first: another tab may have changed it. Throws when the device is full. */
const updateItems = (user: string, change: (items: OutboxItem[]) => OutboxItem[]) => {
  const items = change(readItems(user));
  if (items.length > 0) localStorage.setItem(keyFor(user), JSON.stringify(items));
  else localStorage.removeItem(keyFor(user));
  if (user === userId) setState({ items });
};

export const subscribeOutbox = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const getOutbox = (): OutboxState => state;

/** Switch to a user's outbox (null when nobody is signed in). `onSent` reloads the lists after sending. */
export const openOutbox = (user: string | null, onSent: () => Promise<unknown> = async () => {}) => {
  userId = user;
  reload = onSent;
  setState({ items: user ? readItems(user) : [], settling: [] });
};

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (userId && event.key === keyFor(userId)) setState({ items: readItems(userId) });
  });
}

/** A random UUID, also where crypto.randomUUID is missing (older browsers, plain http). */
export const newRowId = (): string => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return toUuid(crypto.getRandomValues(new Uint8Array(16)), 4);
};

const toUuid = (bytes: Uint8Array, version: number): string => {
  const b = bytes.slice(0, 16);
  b[6] = (b[6] & 0x0f) | (version << 4);
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
};

/** The same UUID every time for the same text, so two attempts at creating one thing create it once. */
export const rowIdFrom = async (text: string): Promise<string> => {
  if (!crypto.subtle) return newRowId();
  return toUuid(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), 8);
};

type Outcome = { kind: 'done' } | { kind: 'unreachable' } | { kind: 'refused'; message: string; code?: string };

interface Answer {
  data: unknown[] | null;
  error: { message: string; code?: string } | null;
  status?: number;
}

const send = async (change: Change): Promise<Outcome> => {
  const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(SEND_TIMEOUT_MS) : new AbortController().signal;
  // The generated table types are too deep to resolve through a table name that varies.
  const table = supabase.from(change.table) as unknown as {
    insert(v: unknown): { abortSignal(s: AbortSignal): PromiseLike<Answer> };
    update(v: unknown): { eq(c: string, v: string): { select(c: string): { abortSignal(s: AbortSignal): PromiseLike<Answer> } } };
  };
  const { data, error, status } =
    change.op === 'insert'
      ? await table.insert({ ...change.values, id: change.rowId }).abortSignal(signal)
      : await table.update(change.values).eq('id', change.rowId).select('id').abortSignal(signal);

  if (error) {
    // 0 is no answer at all; 401 a session that ran out and is about to be renewed.
    if (status !== undefined && [0, 401, 408, 429, 502, 503, 504].includes(status)) return { kind: 'unreachable' };
    // The row is already there: an earlier attempt arrived after all.
    if (change.op === 'insert' && error.code === '23505' && error.message.includes('_pkey')) return { kind: 'done' };
    return { kind: 'refused', message: error.message, code: error.code };
  }
  // Row level security skips rows the user may not change without an error.
  if (change.op === 'update' && !data?.length) {
    return { kind: 'refused', message: `"${change.label}" was not saved. It may have been deleted, or your role does not allow changing it.` };
  }
  return { kind: 'done' };
};

/**
 * Save a change, on the server if it can be reached and on the device if not.
 * Changes always arrive in the order they were made, so while others are
 * waiting a new one joins the end of the queue.
 */
export const saveRow = async (change: Change): Promise<SaveResult> => {
  const waiting = state.items.some((item) => !item.error);
  if (!waiting && !offline() && !sessionOutOfReach()) {
    const outcome = await send(change);
    if (outcome.kind === 'done') return { status: 'saved' };
    if (outcome.kind === 'refused') return { status: 'failed', message: outcome.message, code: outcome.code };
  }

  const user = userId;
  if (!user) return { status: 'failed', message: 'No connection. Try again when the signal returns.' };
  const item: OutboxItem = { ...change, id: newRowId(), at: new Date().toISOString() };
  try {
    updateItems(user, (items) => [...items, item]);
  } catch {
    return { status: 'failed', message: 'There is no space left on this device to keep the record until the signal returns.' };
  }
  if (!waiting || offline()) return { status: 'queued' };

  await flushOutbox();
  const left = readItems(user).find((i) => i.id === item.id);
  if (!left) return { status: 'saved' };
  if (!left.error) return { status: 'queued' };
  // Refused while the person is still looking at the form: tell them there.
  updateItems(user, (items) => items.filter((i) => i.id !== item.id));
  return { status: 'failed', message: left.error };
};

const sendAll = async (user: string) => {
  const sent: OutboxItem[] = [];
  setState({ sending: true });
  try {
    while (user === userId) {
      const next = readItems(user).find((item) => !item.error);
      if (!next) break;
      const outcome = await send(next);
      if (outcome.kind === 'unreachable') break;
      if (outcome.kind === 'done') {
        sent.push(next);
        // Keep it on screen until the reloaded lists include it.
        if (user === userId) setState({ settling: [...state.settling, next] });
        updateItems(user, (items) => items.filter((item) => item.id !== next.id));
      } else {
        updateItems(user, (items) => items.map((item) => (item.id === next.id ? { ...item, error: outcome.message } : item)));
      }
    }
  } finally {
    setState({ sending: false });
  }
  if (sent.length > 0) {
    await reload().catch(() => {});
    setState({ settling: state.settling.filter((item) => !sent.includes(item)) });
  }
};

/** Send what is waiting, oldest first, stopping at the first change that cannot get through. */
export const flushOutbox = (): Promise<void> => {
  const user = userId;
  if (!user || flushing || !state.items.some((item) => !item.error)) return flushing ?? Promise.resolve();
  // One tab at a time.
  const run = () => sendAll(user);
  const turn: Promise<unknown> = navigator.locks ? navigator.locks.request('farmsync.outbox', run) : run();
  flushing = turn.then(() => {}).finally(() => {
    flushing = null;
  });
  return flushing;
};

/** Try the changes the server refused once more. */
export const retryRefused = (): Promise<void> => {
  if (userId) updateItems(userId, (items) => items.map(({ error: _refused, ...item }) => item));
  return flushOutbox();
};

/** Give up on a change that was not sent. Dropping a new row drops the changes made to it as well. */
export const discardChange = (id: string): void => {
  if (!userId) return;
  updateItems(userId, (items) => {
    const gone = items.find((item) => item.id === id);
    if (!gone) return items;
    return items.filter((item) => item.id !== id && !(gone.op === 'insert' && item.rowId === gone.rowId));
  });
};

/** Drop a row that only exists on this device. Returns false when it is not one. */
export const discardNewRow = (table: OutboxTable, rowId: string): boolean => {
  const item = state.items.find((i) => i.table === table && i.op === 'insert' && i.rowId === rowId);
  if (!item) return false;
  discardChange(item.id);
  return true;
};
