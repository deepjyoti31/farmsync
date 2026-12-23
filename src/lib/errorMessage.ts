import { exists, t } from 'i18next';

/**
 * The message of anything thrown or returned as an error. Supabase returns
 * errors as plain objects (not Error instances), so check for a message field.
 * It writes them in English only: the ones people run into are translated here
 * by their code.
 */
export const errorMessage = (error: unknown, fallback = t('errors.an_unknown_error_occurred')): string => {
  // What browsers say when a request cannot be sent; none of it means anything to a farmer.
  if (/failed to fetch|networkerror|load failed|aborterror|signal timed out/i.test(String((error as { message?: unknown } | null)?.message ?? ''))) {
    return t('errors.no_connection_try_again_when_the');
  }
  const code = String((error as { code?: unknown } | null)?.code ?? '');
  if (code && exists(`errors.code.${code}`)) return t(`errors.code.${code}`);
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  if (typeof error === 'string' && error) return error;
  return fallback;
};
