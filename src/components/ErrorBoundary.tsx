import { Component, type ReactNode } from 'react';

/** Without this, one broken page would leave the whole app blank. Going to another page (`at` changes) clears the error. */
export class ErrorBoundary extends Component<{ at: string; children: ReactNode }, { error: unknown; at: string }> {
  state = { error: null as unknown, at: this.props.at };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  static getDerivedStateFromProps(p: { at: string }, s: { at: string }) {
    return p.at === s.at ? null : { error: null, at: p.at };
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="center-pad error" role="alert">
        <p>This page ran into a problem: {error instanceof Error ? error.message : String(error)}</p>
        <button className="btn" data-autofocus onClick={() => location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}
