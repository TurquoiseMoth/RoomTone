import { useState, useCallback } from 'react'
import './App.css'
import Visualizer from './components/Visualizer'
import SoundMeter from './components/SoundMeter'
import AudioControls from './components/AudioControls'
import MessagesLog from './components/MessagesLog'
import DeviceSelector from './components/DeviceSelector'
import { useAudioAnalyzer } from './hooks/useAudioAnalyzer'

/**
 * RoomTone Root Application Component
 * 
 * Orchestrates:
 * 1. Top-Left: Audio Input Device Selector (Bluetooth earbuds, microphones)
 * 2. Top-Center: App Title & Status
 * 3. Center: Visualizer (HTML5 frequency spectrum canvas)
 * 4. Center-Right: Sound Meter (vertical RMS level meter)
 * 5. Bottom-Center: Audio Controls (START / STOP trigger button)
 * 6. Bottom-Right: Messages Log (real-time timestamped event stream)
 */
function App() {
  const [messages, setMessages] = useState<string[]>([
    'RoomTone engine initialized',
    'Awaiting audio input...',
  ])

  // Append new audio system messages to the log
  const handleLog = useCallback((msg: string) => {
    setMessages((prev) => [...prev, msg])
  }, [])

  // Hook managing getUserMedia, AudioContext, Bluetooth earbuds switching, and AnalyserNode
  const {
    isListening,
    analyser,
    devices,
    selectedDeviceId,
    selectDevice,
    refreshDevices,
    toggle,
  } = useAudioAnalyzer({
    onLog: handleLog,
  })

  return (
    <div className="app">
      {/* Top Header & Source Selector */}
      <DeviceSelector
        devices={devices}
        selectedDeviceId={selectedDeviceId}
        onSelectDevice={selectDevice}
        onRefresh={refreshDevices}
        isListening={isListening}
      />

      <div className="app-title-header">ROOMTONE</div>

      {/* 1. Center Visualizer */}
      <div className="viz-box">
        <Visualizer analyser={analyser} isListening={isListening} />
      </div>

      {/* 2. Sound Meter */}
      <div className="meter-box">
        <SoundMeter analyser={analyser} isListening={isListening} />
      </div>

      {/* 3. Audio START / STOP Toggle */}
      <AudioControls isListening={isListening} onToggle={toggle} />

      {/* 4. Messages Console */}
      <MessagesLog messages={messages} />
    </div>
  )
}

export default App
