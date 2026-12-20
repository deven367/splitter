import { Component } from 'react';

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.handleRetry = this.handleRetry.bind(this);
    this.handleReload = this.handleReload.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Splitter crashed:', error, info?.componentStack);
  }

  handleRetry() {
    this.setState({ error: null });
  }

  handleReload() {
    window.location.reload();
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <div className="error-boundary" role="alert">
        <div className="error-boundary-card">
          <h1>😵 Something went wrong</h1>
          <p>
            Splitter hit an unexpected error. Your data saved on this device has not been deleted,
            and any changes waiting to sync will be retried after reloading.
          </p>
          <pre className="error-boundary-detail">{String(this.state.error?.message || this.state.error)}</pre>
          <div className="error-boundary-actions">
            <button className="btn btn-primary" onClick={this.handleRetry}>Try again</button>
            <button className="btn btn-secondary" onClick={this.handleReload}>Reload page</button>
          </div>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
