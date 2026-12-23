// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  allowRenewal,
  readStoredSession,
  removeStoredSession,
  SESSION_KEY,
  sessionAwareFetch,
  sessionKeyFor,
  sessionOutOfReach,
} from './storedSession';

const save = (secondsLeft: number) =>
  localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: Date.now() / 1000 + secondsLeft, user: { id: 'u1' } }),
  );
const online = (value: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(value);
const REFRESH = 'https://x.supabase.co/auth/v1/token?grant_type=refresh_token';
const REST = 'https://x.supabase.co/rest/v1/farms';

describe('stored session', () => {
  const network = vi.fn();
  beforeEach(() => {
    localStorage.clear();
    allowRenewal();
    network.mockReset().mockResolvedValue(new Response('[]'));
    vi.stubGlobal('fetch', network);
    online(true);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('uses the storage name supabase-js picks by default', () => {
    expect(sessionKeyFor('https://abcd.supabase.co')).toBe('sb-abcd-auth-token');
    expect(sessionKeyFor('http://localhost:54321')).toBe('sb-localhost-auth-token');
    expect(sessionKeyFor('')).toBe('sb-auth-token');
  });

  it('reads a saved session even when its token has run out', () => {
    save(-3600);
    expect(readStoredSession()?.user.id).toBe('u1');
    removeStoredSession();
    expect(readStoredSession()).toBeNull();
  });

  it.each(['not json', 'null', '{}', '{"access_token":"a","refresh_token":"r","expires_at":1}'])('ignores %s', (saved) => {
    localStorage.setItem(SESSION_KEY, saved);
    expect(readStoredSession()).toBeNull();
  });

  it('is out of reach only when it has run out and cannot be renewed', () => {
    online(false);
    expect(sessionOutOfReach()).toBe(false); // nobody signed in
    save(3600);
    expect(sessionOutOfReach()).toBe(false); // still valid
    save(-1);
    expect(sessionOutOfReach()).toBe(true);
    online(true);
    expect(sessionOutOfReach()).toBe(false); // can be renewed
  });

  it('remembers a failed renewal until one succeeds or the connection returns', async () => {
    save(-1);
    const send = sessionAwareFetch('anon');

    network.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(send(REFRESH)).rejects.toThrow('Failed to fetch');
    expect(sessionOutOfReach()).toBe(true);

    await send(REFRESH);
    expect(sessionOutOfReach()).toBe(false);

    network.mockResolvedValueOnce(new Response('', { status: 503 }));
    await send(REFRESH);
    expect(sessionOutOfReach()).toBe(true);
    allowRenewal();
    expect(sessionOutOfReach()).toBe(false);
  });

  it('does not send a signed-in request with the public key', async () => {
    const send = sessionAwareFetch('anon');
    const anonymous = { headers: { Authorization: 'Bearer anon' } };

    await send(REST, anonymous); // nobody signed in: public data is fine
    expect(network).toHaveBeenCalledTimes(1);

    save(-1);
    await expect(send(REST, anonymous)).rejects.toThrow('No connection');
    expect(network).toHaveBeenCalledTimes(1);

    await send(new URL(REST), { headers: { Authorization: 'Bearer user-token' } });
    await send(new Request('https://x.supabase.co/auth/v1/user'), anonymous);
    expect(network).toHaveBeenCalledTimes(3);
  });
});
