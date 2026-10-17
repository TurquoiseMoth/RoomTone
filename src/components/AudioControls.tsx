interface AudioControlsProps {
  isListening?: boolean
  onToggle?: () => void
}

/**
 * AudioControls Component
 * 
 * Provides the central START / STOP trigger button connected to the audio engine.
 */
export default function AudioControls({ isListening = false, onToggle }: AudioControlsProps) {
  return (
    <button
      className={`start-btn ${isListening ? 'active' : ''}`}
      onClick={onToggle}
    >
      {isListening ? 'STOP' : 'START'}
    </button>
  )
}