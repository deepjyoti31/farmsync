// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { endPasswordRecovery, isPasswordRecovery, isRecoveryHash, notePasswordRecovery, openedFromRecoveryLink } from './passwordRecovery';

const LINK = '#access_token=abc&expires_in=3600&refresh_token=r&token_type=bearer&type=recovery';

describe('password recovery', () => {
  beforeEach(endPasswordRecovery);

  it('recognises only a password email link', () => {
    expect(isRecoveryHash(LINK)).toBe(true);
    expect(isRecoveryHash('')).toBe(false);
    expect(isRecoveryHash('#type=recovery')).toBe(false);
    expect(isRecoveryHash('#access_token=abc&type=signup')).toBe(false);
    expect(isRecoveryHash('#error=access_denied&error_code=otp_expired')).toBe(false);
  });

  it('lasts until the password is saved, across a reload of the tab', async () => {
    notePasswordRecovery('#overview');
    expect(isPasswordRecovery()).toBe(false);
    notePasswordRecovery(LINK);
    expect(isPasswordRecovery()).toBe(true);
    expect(openedFromRecoveryLink()).toBe(true);

    vi.resetModules();
    const reloaded = await import('./passwordRecovery');
    expect(reloaded.isPasswordRecovery()).toBe(true);
    expect(reloaded.openedFromRecoveryLink()).toBe(false);

    endPasswordRecovery();
    expect(isPasswordRecovery()).toBe(false);
  });
});
