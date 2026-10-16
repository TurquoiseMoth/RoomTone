import { useState } from 'react'

export default function AudioControls() {
  const [running, setRunning] = useState(false)

  function handleClick() {
    setRunning(!running)
  }

  return (
    <button className="start-btn" onClick={handleClick}>
      {running ? 'STOP' : 'START'}
    </button>
  )
}