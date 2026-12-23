import { dehydrate, hydrate, QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { hasDataToKeep, OFFLINE_CACHE_MS, serializeOfflineCache } from './offlineCache';

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const saveAndReopen = (client: QueryClient) => {
  const saved = serializeOfflineCache({
    buster: '',
    timestamp: 1,
    clientState: dehydrate(client, { shouldDehydrateQuery: hasDataToKeep }),
  });
  const reopened = newClient();
  hydrate(reopened, JSON.parse(saved).clientState);
  return reopened;
};

describe('offline cache', () => {
  it('keeps records whose last refresh failed', async () => {
    const client = newClient();
    await client.prefetchQuery({ queryKey: ['farms'], queryFn: async () => ['North'] });
    // Without a signal the refresh fails; React Query keeps the data but marks the query as failed.
    await client.prefetchQuery({ queryKey: ['farms'], queryFn: async () => Promise.reject(new Error('offline')) });
    expect(client.getQueryState(['farms'])?.status).toBe('error');

    const once = saveAndReopen(client);
    expect(once.getQueryState(['farms'])).toMatchObject({ status: 'success', data: ['North'], error: null });
    expect(saveAndReopen(once).getQueryData(['farms'])).toEqual(['North']);
  });

  it('does not save queries that never loaded', async () => {
    const client = newClient();
    await client.prefetchQuery({ queryKey: ['tasks'], queryFn: async () => Promise.reject(new Error('offline')) });
    expect(saveAndReopen(client).getQueryCache().getAll()).toEqual([]);
  });

  it('stays within what a browser timer can hold', () => {
    expect(OFFLINE_CACHE_MS).toBeLessThan(2 ** 31);
  });
});
