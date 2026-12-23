import type { Query } from '@tanstack/react-query';
import type { PersistedClient } from '@tanstack/react-query-persist-client';

/**
 * How long records stay readable on the device after the app was last used
 * online or offline. Must stay under 24 days: longer timers overflow in browsers.
 */
export const OFFLINE_CACHE_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Save every query that has data. By default only the successful ones are
 * saved, so opening the app without a signal (every refresh fails) would drop
 * the records that were just shown, and the next opening would find nothing.
 */
export const hasDataToKeep = (query: Pick<Query, 'state'>): boolean =>
  query.state.data !== undefined && query.state.status !== 'pending';

/** The saved data is good even if the last refresh failed, so do not save the failure with it. */
export const serializeOfflineCache = (client: PersistedClient): string =>
  JSON.stringify({
    ...client,
    clientState: {
      ...client.clientState,
      queries: client.clientState.queries.map((query) =>
        query.state.status === 'error' ? { ...query, state: { ...query.state, status: 'success', error: null } } : query,
      ),
    },
  });
