/**
 * Remembers that this tab was opened from a "reset your password" email.
 *
 * supabase-js signs the person in from the link and then removes it from the
 * address bar, so this has to be noted before the client is created. Only such
 * a tab may set a new password without the current one: being signed in is not
 * enough, or an unattended device could be used to take over the account.
 */
const KEY = 'farmsync.password-recovery';

let openedFromLink = false;

export const isRecoveryHash = (hash: string): boolean => {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  return params.get('type') === 'recovery' && !!params.get('access_token');
};

export const notePasswordRecovery = (hash: string): void => {
  if (!isRecoveryHash(hash)) return;
  openedFromLink = true;
  try {
    // Kept for the tab, so reloading the page does not need a new email.
    sessionStorage.setItem(KEY, '1');
  } catch {
    /* storage can be unavailable in private windows */
  }
};

/** True when this page load came straight from the email link. */
export const openedFromRecoveryLink = (): boolean => openedFromLink;

export const isPasswordRecovery = (): boolean => {
  if (openedFromLink) return true;
  try {
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

export const endPasswordRecovery = (): void => {
  openedFromLink = false;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* storage can be unavailable in private windows */
  }
};
