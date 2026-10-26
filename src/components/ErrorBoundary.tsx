import { Component, type ErrorInfo, type ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  error: Error | null
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('RoomTone render failure', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children

    return (
      <main className="fatal-error-screen" role="alert">
        <div className="fatal-error-card">
          <div className="fatal-error-kicker">ROOMTONE RECOVERY</div>
          <h1>Something interrupted the interface.</h1>
          <p>
            Microphone data is processed locally. A saved session already written to browser
            storage is not removed by this error.
          </p>
          <pre className="fatal-error-detail">{this.state.error.message}</pre>
          <div className="fatal-error-actions">
            <button className="master-trigger-btn" onClick={() => window.location.reload()}>
              RELOAD ROOMTONE
            </button>
            <button
              className="mini-btn"
              onClick={() => this.setState({ error: null })}
            >
              TRY AGAIN
            </button>
          </div>
        </div>
      </main>
    )
  }
}
