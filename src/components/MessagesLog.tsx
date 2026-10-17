import { useEffect, useRef } from 'react'

interface MessagesLogProps {
  messages: string[]
}

/**
 * MessagesLog Component
 * 
 * Displays timestamped diagnostic events with auto-scroll and error color-coding.
 */
export default function MessagesLog({ messages }: MessagesLogProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null)

  // Scroll to latest message when new events arrive
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0
    }
  }, [messages.length])

  // Reverse a copy of the array so newest messages appear at the top
  const displayMessages = messages.slice().reverse()

  return (
    <div className="messages-box" ref={scrollRef}>
      <div className="messages-header">DIAGNOSTICS LOG</div>
      <div className="messages-list">
        {displayMessages.map((msg, idx) => {
          const isError = msg.toLowerCase().includes('error')
          const isHighlight = msg.toLowerCase().includes('active') || msg.toLowerCase().includes('connected')
          return (
            <div
              key={`${messages.length - 1 - idx}-${msg}`}
              className={`message ${isError ? 'message-error' : isHighlight ? 'message-highlight' : ''}`}
            >
              {msg}
            </div>
          )
        })}
      </div>
    </div>
  )
}
