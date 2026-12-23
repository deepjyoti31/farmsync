import { describe, expect, it, vi } from 'vitest';
import type { PushResult } from '../_shared/webPush';
import { localTime, messagesFor, run, type Alert, type Outside, type Subscription } from './run';

const device = (change: Partial<Subscription> = {}): Subscription => ({
  id: 'd1', user_id: 'asha', endpoint: 'https://fcm.googleapis.com/1', p256dh: 'k', auth: 'a', language: 'hi', time_zone: 'Asia/Kolkata', created_at: '2026-12-01T00:00:00Z', ...change,
});
const alert = (id: string, type = 'warning'): Alert => ({ id, kind: 'stock_low', type, title: id, message: null, params: {} });
const frosty = [{ date: '2026-12-24', temperature_min: -1, temperature_max: 20 }];
/** 06:30 in India. */
const MORNING = new Date('2026-12-24T01:00:00Z');

function outside(change: Partial<Outside> = {}) {
  return {
    refresh: vi.fn(async () => {}),
    weatherFarms: vi.fn(async () => [{ id: 'f1', name: 'River Farm', latitude: 26.9001, longitude: 94.2 }]),
    forecast: vi.fn(async () => frosty),
    saveWeather: vi.fn(async () => {}),
    unsent: vi.fn(async () => [alert('a1')]),
    markSent: vi.fn(async () => {}),
    forget: vi.fn(async () => {}),
    send: vi.fn(async (): Promise<PushResult> => 'sent'),
    ...change,
  } satisfies Outside;
}

describe('localTime', () => {
  it('gives the date and hour where the user is', () => {
    expect(localTime('Asia/Kolkata', new Date('2026-12-23T19:00:00Z'))).toEqual({ date: '2026-12-24', hour: 0 });
    expect(localTime('America/Lima', new Date('2026-12-23T04:00:00Z'))).toEqual({ date: '2026-12-22', hour: 23 });
    expect(localTime('Nowhere/Land', new Date('2026-12-23T04:00:00Z'))).toEqual({ date: '2026-12-23', hour: 4 });
  });
});

describe('messagesFor', () => {
  it('sends a few alerts one by one, the most urgent last so it is on top', () => {
    const messages = messagesFor([alert('urgent', 'alert'), alert('note', 'info'), alert('warn')], 'hi').map((m) => JSON.parse(m));
    expect(messages.map((m) => m.alert.id)).toEqual(['note', 'warn', 'urgent']);
    expect(messages[0].language).toBe('hi');
  });
  it('makes one message of many', () => {
    expect(messagesFor([1, 2, 3, 4].map((n) => alert(String(n))), 'en').map((m) => JSON.parse(m))).toEqual([{ language: 'en', count: 4 }]);
  });
});

describe('run', () => {
  it('brings alerts up to date for the day where the user is, then sends and marks what is new', async () => {
    const world = outside();
    await expect(run([device()], world, MORNING)).resolves.toEqual({ users: 1, sent: 1, gone: 0, failed: 0 });
    expect(world.refresh).toHaveBeenCalledWith('asha', '2026-12-24');
    expect(world.saveWeather).toHaveBeenCalledWith([expect.objectContaining({ kind: 'frost', user_id: 'asha', dedupe_key: 'frost:f1:2026-12-24' })]);
    expect(world.unsent).toHaveBeenCalledWith('asha', '2026-12-01T00:00:00Z');
    expect(world.markSent).toHaveBeenCalledWith(['a1']);
  });

  it('leaves people alone at other hours, whatever the time is elsewhere', async () => {
    const world = outside();
    const lima = device({ id: 'd2', user_id: 'ben', time_zone: 'America/Lima' });
    await expect(run([device(), lima], world, MORNING)).resolves.toMatchObject({ users: 1 });
    expect(world.refresh).toHaveBeenCalledTimes(1);
  });

  it('does not ask for a forecast at noon', async () => {
    const world = outside();
    await run([device()], world, new Date('2026-12-24T07:00:00Z'));
    expect(world.refresh).toHaveBeenCalled();
    expect(world.weatherFarms).not.toHaveBeenCalled();
  });

  it('asks once for farms next to each other', async () => {
    const world = outside();
    await run([device(), device({ id: 'd2', user_id: 'ben' })], world, MORNING);
    expect(world.forecast).toHaveBeenCalledTimes(1);
    expect(world.forecast).toHaveBeenCalledWith({ latitude: 26.9, longitude: 94.2 });
  });

  it('still sends the rest when there is no forecast', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const world = outside({ forecast: async () => { throw new Error('down'); } });
    await expect(run([device()], world, MORNING)).resolves.toMatchObject({ sent: 1, failed: 0 });
  });

  it('reaches every device of a person, and forgets the ones that are gone', async () => {
    const world = outside({ send: vi.fn(async (target): Promise<PushResult> => (target.endpoint.endsWith('old') ? 'gone' : 'sent')) });
    await expect(run([device({ id: 'old', endpoint: 'https://fcm.googleapis.com/old' }), device()], world, MORNING)).resolves.toMatchObject({ users: 1, sent: 1, gone: 1 });
    expect(world.forget).toHaveBeenCalledWith(['old']);
    expect(world.markSent).toHaveBeenCalled();
  });

  it('tries again at the next hour when nothing could be delivered', async () => {
    const world = outside({ send: vi.fn(async (): Promise<PushResult> => 'failed') });
    await run([device()], world, MORNING);
    expect(world.markSent).not.toHaveBeenCalled();
    expect(world.forget).not.toHaveBeenCalled();
  });

  it('goes on with the others when one account fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const world = outside({ refresh: vi.fn(async (user) => { if (user === 'asha') throw new Error('broken'); }) });
    await expect(run([device(), device({ id: 'd2', user_id: 'ben' })], world, MORNING)).resolves.toMatchObject({ users: 2, sent: 1, failed: 1 });
  });
});
