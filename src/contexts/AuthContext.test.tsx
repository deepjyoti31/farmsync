// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { AuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseMock } from '@/test/supabaseMock';
import { allowRenewal, SESSION_KEY } from '@/lib/storedSession';

type Listener = (event: string, session: Session | null) => void;
const { mock, authApi } = vi.hoisted(() => ({
  mock: { current: null as unknown as ReturnType<typeof createSupabaseMock> },
  authApi: { listener: null as unknown as Listener, getSession: vi.fn(), signOut: vi.fn() },
}));
vi.mock('@/integrations/supabase/client', () => ({
  get supabase() {
    return {
      ...mock.current.client,
      auth: {
        getSession: authApi.getSession,
        signOut: authApi.signOut,
        onAuthStateChange: (listener: Listener) => {
          authApi.listener = listener;
          return { data: { subscription: { unsubscribe: () => {} } } };
        },
      },
    };
  },
}));
mock.current = createSupabaseMock();

import { AuthProvider, useAuth } from './AuthContext';

const HOUR = 3600;
const session = (secondsLeft: number, id = 'u1') =>
  ({ access_token: 'a', refresh_token: 'r', expires_at: Date.now() / 1000 + secondsLeft, user: { id } }) as unknown as Session;
const noSignal = () => new AuthRetryableFetchError('Failed to fetch', 0);
const org = { id: 'o1', name: 'Personal', is_personal: true };

const Probe = () => {
  const { user, loading, currentOrganization, userRole, organizationsReady, signOut } = useAuth();
  return (
    <>
      <output>{loading ? 'loading' : `${user?.id ?? 'nobody'} ${currentOrganization?.id ?? '-'} ${userRole ?? '-'} ${organizationsReady}`}</output>
      <button onClick={() => void signOut()}>out</button>
    </>
  );
};
const queryClient = new QueryClient();
const open = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AuthProvider>
          <Probe />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
const shown = () => screen.getByRole('status').textContent;

describe('AuthProvider without a signal', () => {
  beforeEach(() => {
    localStorage.clear();
    allowRenewal();
    mock.current.reset();
    queryClient.clear();
    authApi.getSession.mockReset().mockResolvedValue({ data: { session: null }, error: noSignal() });
    authApi.signOut.mockReset().mockResolvedValue({ error: null });
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    localStorage.setItem(SESSION_KEY, JSON.stringify(session(-HOUR)));
    localStorage.setItem('farmsync.orgs.u1', JSON.stringify({ orgs: [org], roles: { o1: 'owner' } }));
    // Both workspace requests fail, as they do without a connection.
    mock.current.respond({ error: { message: 'offline' } }, { error: { message: 'offline' } });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('opens with the saved session and workspace when the token has run out', async () => {
    open();
    await waitFor(() => expect(shown()).toBe('u1 o1 owner true'));
    act(() => authApi.listener('INITIAL_SESSION', null));
    expect(shown()).toBe('u1 o1 owner true');
  });

  it('asks for a login when nothing is saved', async () => {
    localStorage.clear();
    open();
    await waitFor(() => expect(shown()).toBe('nobody - - false'));
  });

  it('opens with the saved session when renewing takes long', async () => {
    vi.useFakeTimers();
    authApi.getSession.mockReturnValue(new Promise(() => {}));
    open();
    await act(() => vi.advanceTimersByTimeAsync(2900));
    expect(shown()).toBe('loading');
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(shown()).toBe('u1 o1 owner true');
  });

  it('reloads records and workspaces once the session is renewed', async () => {
    open();
    await waitFor(() => expect(shown()).toBe('u1 o1 owner true'));
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    mock.current.respond({ data: 0 }, { data: [{ role: 'viewer', organization: org }] });
    act(() => authApi.listener('TOKEN_REFRESHED', session(HOUR)));
    expect(invalidate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(shown()).toBe('u1 o1 viewer true'));
    // Later hourly renewals are routine.
    act(() => authApi.listener('TOKEN_REFRESHED', session(HOUR)));
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('ends a session the server has revoked', async () => {
    open();
    await waitFor(() => expect(shown()).toBe('u1 o1 owner true'));
    act(() => authApi.listener('SIGNED_OUT', null));
    expect(shown()).toBe('nobody - - false');
  });

  it.each([
    ['an expired token', -HOUR, 0],
    ['a valid token', HOUR, 1],
  ])('signs out on this device with %s, and stays signed out', async (_name, secondsLeft, serverCalls) => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session(secondsLeft)));
    authApi.signOut.mockResolvedValue({ error: noSignal() });
    open();
    await waitFor(() => expect(shown()).toBe('u1 o1 owner true'));
    queryClient.setQueryData(['farms'], ['North']);

    act(() => screen.getByRole('button').click());
    await waitFor(() => expect(shown()).toBe('nobody - - false'));
    expect(authApi.signOut).toHaveBeenCalledTimes(serverCalls);
    expect(localStorage.getItem(SESSION_KEY)).toBeNull();
    expect(queryClient.getQueryData(['farms'])).toBeUndefined();

    // A renewal that was under way comes through once the signal is back.
    act(() => authApi.listener('TOKEN_REFRESHED', session(HOUR)));
    expect(shown()).toBe('nobody - - false');
    await waitFor(() => expect(authApi.signOut).toHaveBeenCalledTimes(serverCalls + 1));

    act(() => authApi.listener('SIGNED_IN', session(HOUR, 'u2')));
    expect(shown()).toContain('u2');
  });
});
