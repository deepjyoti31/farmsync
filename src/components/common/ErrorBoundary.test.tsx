// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ErrorBoundary from './ErrorBoundary';

const Broken = ({ error }: { error: unknown }): React.ReactElement => {
  throw error;
};

describe('ErrorBoundary', () => {
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows a way to reload instead of a blank page', () => {
    render(<ErrorBoundary><Broken error={new Error('bug')} /></ErrorBoundary>);
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
  });

  it('says so when the page could not be downloaded', () => {
    render(<ErrorBoundary><Broken error={new TypeError('Failed to fetch dynamically imported module: /a.js')} /></ErrorBoundary>);
    expect(screen.getByRole('alert').textContent).toContain('This page did not load');
  });

  it('starts afresh on another page', () => {
    const { rerender } = render(<ErrorBoundary resetKey="/a"><Broken error={new Error('bug')} /></ErrorBoundary>);
    rerender(<ErrorBoundary resetKey="/a"><p>Tasks</p></ErrorBoundary>);
    expect(screen.queryByText('Tasks')).toBeNull();
    rerender(<ErrorBoundary resetKey="/b"><p>Tasks</p></ErrorBoundary>);
    expect(screen.getByText('Tasks')).toBeTruthy();
  });
});
