import { useEffect, useRef } from 'react'
import Icon from './Icon'

interface MessagesLogProps {
  messages: string[]
  errorMessage?: string | null
  onRetry?: () => void
  onClear?: () => void
}

export default function MessagesLog({
  messages,
  errorMessage,
  onRetry,
  onClear,
}: MessagesLogProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0
    }
  }, [messages.length])

  // Deduplicate consecutive identical messages
  const deduplicated: { text: string; count: number }[] = []
  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]
    if (deduplicated.length > 0 && deduplicated[deduplicated.length - 1].text === msg) {
      deduplicated[deduplicated.length - 1].count++
    } else {
      deduplicated.push({ text: msg, count: 1 })
    }
  }

  const reversed = deduplicated.slice().reverse()

  return (
    <div className="analyzer-panel diagnostics-panel">
      <div className="panel-toolbar">
        <div className="panel-title">
          <Icon name="log" className="panel-icon" /> DIAGNOSTICS &amp; SYSTEM LOG
        </div>
        {onClear && (
          <button
            className="text-link-btn"
            onClick={onClear}
            title="Clear diagnostic messages"
            aria-label="Clear diagnostic log"
          >
            CLEAR
          </button>
        )}
      </div>

      {/* Actionable Error Banner with Retry */}
      {errorMessage && (
        <div className="diagnostics-error-banner" role="alert">
          <div className="error-message-text">
            <strong>HARDWARE / PERMISSION ERROR:</strong> {errorMessage}
          </div>
          {onRetry && (
            <button
              className="mini-btn retry-btn"
              onClick={onRetry}
              aria-label="Retry microphone connection"
            >
              <Icon name="refresh" className="btn-icon" />
              RETRY CONNECTION
            </button>
          )}
        </div>
      )}

      {/* Messages Stream */}
      <div
        className="diagnostics-scroll-container"
        ref={scrollRef}
        role="log"
        aria-live="polite"
        aria-label="Diagnostic messages, newest first"
      >
        {reversed.length === 0 ? (
          <div className="empty-log-notice">No diagnostic events recorded yet.</div>
        ) : (
          reversed.map((item, idx) => {
            const isError = item.text.toLowerCase().includes('error') || item.text.toLowerCase().includes('denied')
            const isHighlight = item.text.toLowerCase().includes('active') || item.text.toLowerCase().includes('connected')

            return (
              <div
                key={`${idx}-${item.text}`}
                className={`log-line ${isError ? 'log-error' : isHighlight ? 'log-highlight' : ''}`}
              >
                <span>{item.text}</span>
                {item.count > 1 && <span className="log-count-badge">×{item.count}</span>}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
