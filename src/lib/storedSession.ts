import type { Session } from '@supabase/supabase-js';

/**
 * Keeps people signed in while there is no signal.
 *
 * Access tokens last an hour. When one runs out, supabase-js tries to renew it
 * and, without a connection, retries for about 25 seconds before reporting "no
 * session", even though the session is still saved on the device and will be
 * renewed as soon as the signal returns. These helpers tell the two apart: a
 * session that is really gone (signed out, revoked) is removed from storage; one
 * that only could not be renewed is still there.
 */

/** The name supabase-js picks by default, so people who are signed in stay signed in. */
export const sessionKeyFor = (supabaseUrl: string): string => {
  try {
    return `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
  } catch {
    return 'sb-auth-token';
  }
};

export const SESSION_KEY = sessionKeyFor(import.meta.env.VITE_SUPABASE_URL || '');

/** supabase-js renews a token this long before it runs out. */
const EXPIRY_MARGIN_MS = 90_000;
/** After a failed renewal, how long to go without asking again. supabase-js itself keeps trying every 30 seconds. */
const RENEWAL_PAUSE_MS = 60_000;

let renewalFailedAt = 0;

/** The session saved on this device, whether or not its access token has run out. */
export const readStoredSession = (): Session | null => {
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null');
    return saved?.access_token && saved.refresh_token && saved.expires_at && saved.user?.id ? (saved as Session) : null;
  } catch {
    return null;
  }
};

export const removeStoredSession = (): void => {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage can be unavailable in private windows */
  }
};

/** True when the saved session has run out and there is no connection to renew it over. */
export const sessionOutOfReach = (): boolean => {
  const session = readStoredSession();
  if (!session || session.expires_at! * 1000 - Date.now() >= EXPIRY_MARGIN_MS) return false;
  return !navigator.onLine || Date.now() - renewalFailedAt < RENEWAL_PAUSE_MS;
};

/** The connection is back: let the next request renew the session. */
export const allowRenewal = (): void => {
  renewalFailedAt = 0;
};

const urlOf = (input: RequestInfo | URL): string => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

/**
 * `fetch` for the Supabase client.
 *
 * When a session cannot be renewed, supabase-js sends the request with the
 * public key instead. Row level security answers that with empty lists, which
 * would replace the records saved on the device, so such a request fails here.
 */
export const sessionAwareFetch =
  (anonKey: string): typeof fetch =>
  async (input, init) => {
    const url = urlOf(input);
    if (url.includes('/auth/v1/')) {
      if (!url.includes('grant_type=refresh_token')) return fetch(input, init);
      try {
        const response = await fetch(input, init);
        // The statuses supabase-js treats as "try again later".
        renewalFailedAt = [502, 503, 504].includes(response.status) ? Date.now() : 0;
        return response;
      } catch (error) {
        renewalFailedAt = Date.now();
        throw error;
      }
    }
    if (new Headers(init?.headers).get('Authorization') === `Bearer ${anonKey}` && readStoredSession()) {
      throw new Error('No connection. Try again when the signal returns.');
    }
    return fetch(input, init);
  };
