import React from 'react';
import ErrorScreen from './ErrorScreen';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fullScreen?: boolean;
  /** A change of this value (the page's address, say) clears the error and tries again. */
  resetKey?: string;
}

interface ErrorBoundaryState {
  failed: boolean;
  error: unknown;
}

/** Without this, React removes the whole app from the screen when any part of it throws. */
class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { failed: false, error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { failed: true, error };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('A page failed:', error, info.componentStack);
  }

  componentDidUpdate(previous: ErrorBoundaryProps) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false, error: null });
  }

  render() {
    return this.state.failed ? <ErrorScreen error={this.state.error} fullScreen={this.props.fullScreen} /> : this.props.children;
  }
}

export default ErrorBoundary;
