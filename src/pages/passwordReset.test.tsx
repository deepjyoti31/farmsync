// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../public/locales/en/translation.json';
import { endPasswordRecovery, isPasswordRecovery, notePasswordRecovery } from '@/lib/passwordRecovery';

const { auth, api, toast } = vi.hoisted(() => ({
  auth: { user: null as { id: string; email: string } | null, loading: false },
  api: { resetPasswordForEmail: vi.fn(), updateUser: vi.fn() },
  toast: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: api } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('@/hooks/use-toast', () => ({ toast }));
vi.mock('react-i18next', () => {
  // The real English strings, so a missing one fails the test.
  const t = (key: string, options?: Record<string, string>) => {
    const text = key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], en);
    if (typeof text !== 'string') throw new Error(`Missing translation: ${key}`);
    return text.replace(/{{(\w+)}}/g, (_, name) => options?.[name] ?? '');
  };
  return { useTranslation: () => ({ t, i18n: { language: 'en', changeLanguage: () => {} } }) };
});

import ForgotPassword from './ForgotPassword';
import ResetPassword from './ResetPassword';

const LINK = '#access_token=abc&refresh_token=r&type=recovery';
const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/dashboard" element={<p>Today</p>} />
      </Routes>
    </MemoryRouter>,
  );
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  auth.user = null;
  auth.loading = false;
  api.resetPasswordForEmail.mockReset().mockResolvedValue({ error: null });
  api.updateUser.mockReset().mockResolvedValue({ error: null });
  toast.mockReset();
  endPasswordRecovery();
});
afterEach(cleanup);

describe('ForgotPassword', () => {
  it('sends a link that leads to the reset page', async () => {
    open('/forgot-password');
    type('Email', ' ravi@example.com ');
    press('Send the link');
    expect((await screen.findByRole('status')).textContent).toContain('If ravi@example.com has an account');
    expect(api.resetPasswordForEmail).toHaveBeenCalledWith('ravi@example.com', { redirectTo: `${window.location.origin}/reset-password` });
  });

  it('does not send anything for an invalid address', async () => {
    open('/forgot-password');
    type('Email', 'ravi');
    press('Send the link');
    expect(await screen.findByText('Please enter a valid email address')).toBeTruthy();
    expect(api.resetPasswordForEmail).not.toHaveBeenCalled();
  });

  it('says when the link could not be sent', async () => {
    api.resetPasswordForEmail.mockResolvedValue({ error: { message: 'email rate limit exceeded' } });
    open('/forgot-password');
    type('Email', 'ravi@example.com');
    press('Send the link');
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'email rate limit exceeded' })));
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('ResetPassword', () => {
  const fill = (password: string, again = password) => {
    type('New password', password);
    type('Confirm Password', again);
    press('Save new password');
  };

  it('saves a new password for someone who came from the email', async () => {
    notePasswordRecovery(LINK);
    auth.user = { id: 'u1', email: 'ravi@example.com' };
    open('/reset-password');
    fill('new-secret');
    expect(await screen.findByText('Today')).toBeTruthy();
    expect(api.updateUser).toHaveBeenCalledWith({ password: 'new-secret' });
    expect(isPasswordRecovery()).toBe(false);
  });

  it('checks the password before saving and stays open when saving fails', async () => {
    notePasswordRecovery(LINK);
    auth.user = { id: 'u1', email: 'ravi@example.com' };
    open('/reset-password');
    fill('abc');
    expect(await screen.findByText('Password must be at least 6 characters')).toBeTruthy();
    fill('new-secret', 'other');
    expect(await screen.findByText('Passwords do not match')).toBeTruthy();
    expect(api.updateUser).not.toHaveBeenCalled();

    api.updateUser.mockResolvedValue({ error: { message: 'New password should be different' } });
    fill('new-secret');
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })));
    expect(isPasswordRecovery()).toBe(true);
  });

  it('does not let a signed-in person skip their current password', () => {
    auth.user = { id: 'u1', email: 'ravi@example.com' };
    open('/reset-password');
    expect(screen.getByText('This link no longer works')).toBeTruthy();
    expect(screen.queryByLabelText('New password')).toBeNull();
  });

  it('offers a new link when the old one did not sign anyone in', () => {
    notePasswordRecovery(LINK);
    open('/reset-password');
    expect(screen.getByRole('link', { name: 'Send a new link' }).getAttribute('href')).toBe('/forgot-password');
    expect(isPasswordRecovery()).toBe(false);
  });
});
