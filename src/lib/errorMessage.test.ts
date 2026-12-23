import { describe, expect, it } from 'vitest';
import { errorMessage } from './errorMessage';

describe('errorMessage', () => {
  it('reads Error instances, Supabase error objects and strings', () => {
    expect(errorMessage(new Error('boom'))).toBe('boom');
    // supabase-js returns errors as plain objects, not Error instances.
    expect(errorMessage({ message: 'violates foreign key constraint', code: '23503' })).toBe('violates foreign key constraint');
    expect(errorMessage('plain text')).toBe('plain text');
  });

  it('falls back when there is no usable message', () => {
    expect(errorMessage(null)).toBe('An unknown error occurred');
    expect(errorMessage({ message: 42 })).toBe('An unknown error occurred');
    expect(errorMessage(new Error(''), 'Nope')).toBe('Nope');
    expect(errorMessage('', 'Nope')).toBe('Nope');
  });

  it('explains the errors people run into in the language of the app, by their code', () => {
    expect(errorMessage({ message: 'Invalid login credentials', code: 'invalid_credentials' })).toBe('Incorrect email or password.');
    expect(errorMessage({ message: 'new row violates row-level security policy for table "fields"', code: '42501' })).toBe('Your role does not allow this.');
    expect(errorMessage(new TypeError('Failed to fetch'))).toBe('No connection. Try again when the signal returns.');
  });
});
