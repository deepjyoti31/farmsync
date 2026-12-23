import { describe, expect, it } from 'vitest';
import { isLoadError } from './loadError';

describe('isLoadError', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://x/assets/Finances-abc.js',
    'error loading dynamically imported module: https://x/assets/Finances-abc.js',
    'Importing a module script failed.',
    'Unable to preload CSS for /assets/index.css',
  ])('recognises "%s"', (message) => expect(isLoadError(new TypeError(message))).toBe(true));

  it.each([new TypeError("Cannot read properties of undefined (reading 'map')"), new Error('Failed to fetch'), null, 'x'])(
    'leaves %s to the general message',
    (error) => expect(isLoadError(error)).toBe(false),
  );
});
