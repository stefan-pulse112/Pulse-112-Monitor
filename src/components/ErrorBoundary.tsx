import { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
  onReset?: () => void;
  resetLabel?: string;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
  };

  public static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Pulse 112 weergavefout:', error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false });
    this.props.onReset?.();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[60dvh] flex items-center justify-center px-5 py-12 p112-bg p112-text">
          <div className="w-full max-w-sm p112-surface border p112-border rounded-2xl p-5 text-center space-y-3">
            <h2 className="text-base font-bold p112-text">
              {this.props.fallbackTitle || 'Er ging iets mis bij het laden'}
            </h2>
            <p className="text-xs p112-text-muted leading-relaxed">
              Dit scherm kon niet worden geopend. Ga terug naar Monitor en probeer het opnieuw.
            </p>
            <button
              type="button"
              onClick={this.handleReset}
              className="w-full min-h-[44px] rounded-xl p112-primary-bg text-xs font-semibold active:scale-[0.98] transition-transform"
            >
              {this.props.resetLabel || '← Terug naar Monitor'}
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
