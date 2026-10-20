/**
 * RoomTone — Professional Acoustic Room Analyzer
 * 
 * Orchestrates:
 * 1. Top Header: Device Selector, Connection Status, Sample Rate, View Mode Navigation, Master Start/Stop
 * 2. Visualizer Workspace:
 *    - MULTI-VIEW: Quad-studio paneling (Waveform, Spectrum, Spectrogram, Meter, Patterns, Diagnostics)
 *    - WAVEFORM: Dedicated full-screen oscilloscope
 *    - SPECTRUM: Dedicated full-screen FFT frequency analyzer
 *    - SPECTROGRAM: Dedicated full-screen waterfall sonogram
 *    - PATTERNS: Dedicated psychoacoustics & room baseline calibration dashboard
 *    - SESSIONS: Saved sessions browser, timeline replay scrubber, comparison, CSV/JSON export
 * 3. Settings Drawer: Dynamic FFT size, smoothing, sensitivity, reference levels, panel toggles
 */

import { useState, useCallback, useEffect } from 'react'
import './App.css'
import DeviceSelector from './components/DeviceSelector'
import Waveform from './components/Waveform'
import SpectrumAnalyzer from './components/SpectrumAnalyzer'
import Spectrogram from './components/Spectrogram'
import SoundMeter from './components/SoundMeter'
import AcousticPatterns from './components/AcousticPatterns'
import SessionManager from './components/SessionManager'
import AnalysisSettings from './components/AnalysisSettings'
import MessagesLog from './components/MessagesLog'
import { useAudioAnalyzer } from './hooks/useAudioAnalyzer'
import type { ViewMode, PanelVisibility } from './types/audio'

function App() {
  const [messages, setMessages] = useState<string[]>([
    'RoomTone acoustic engine initialized.',
    'Awaiting microphone activation. Offline ready.',
  ])

  const [viewMode, setViewMode] = useState<ViewMode>('multi')
  const [isSettingsOpen, setIsSettingsOpen] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)

  // Configurable visibility of panels in Multi-View mode
  const [panelVisibility, setPanelVisibility] = useState<PanelVisibility>({
    waveform: true,
    spectrum: true,
    spectrogram: true,
    meter: true,
    patterns: true,
    diagnostics: true,
  })

  const handleLog = useCallback((msg: string) => {
    setMessages((prev) => [...prev.slice(-99), msg])
  }, [])

  const handleClearLog = useCallback(() => {
    setMessages([])
  }, [])

  // Audio Engine Hook
  const {
    status,
    errorMessage,
    devices,
    selectedDeviceId,
    sampleRate,
    analyser,
    settings,
    metrics,
    events,
    currentBaseline,
    isCalibratingBaseline,
    isRecordingSession,
    sessionDurationSec,
    sessionName,
    setSessionName,
    selectDevice,
    refreshDevices,
    start,
    stop,
    pause,
    resume,
    toggle,
    updateSettings,
    startSessionRecording,
    stopSessionRecording,
    startBaselineCalibration,
    markEventManually,
    clearEvents,
  } = useAudioAnalyzer({
    onLog: handleLog,
  })

  const isListening = status === 'active' || status === 'paused'

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {})
      setIsFullscreen(true)
    } else {
      document.exitFullscreen().catch(() => {})
      setIsFullscreen(false)
    }
  }

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement)
    }
    document.addEventListener('fullscreenchange', handleFsChange)
    return () => document.removeEventListener('fullscreenchange', handleFsChange)
  }, [])

  const handleUpdatePanelVisibility = (updates: Partial<PanelVisibility>) => {
    setPanelVisibility((prev) => ({ ...prev, ...updates }))
  }

  return (
    <div className="app-container">
      {/* 1. Top Header Bar */}
      <header className="app-top-header">
        {/* Hardware Input Selector */}
        <DeviceSelector
          devices={devices}
          selectedDeviceId={selectedDeviceId}
          onSelectDevice={selectDevice}
          onRefresh={refreshDevices}
          status={status}
          sampleRate={sampleRate}
          onPause={pause}
          onResume={resume}
          onStop={stop}
        />

        {/* Center Logo & View Navigation */}
        <div className="header-nav-center">
          <div className="app-brand-title">ROOMTONE</div>

          <nav className="view-mode-tabs">
            {(
              [
                { mode: 'multi', label: 'MULTI-VIEW' },
                { mode: 'spectrum', label: 'SPECTRUM' },
                { mode: 'waveform', label: 'WAVEFORM' },
                { mode: 'spectrogram', label: 'SPECTROGRAM' },
                { mode: 'patterns', label: 'PATTERNS' },
                { mode: 'sessions', label: 'SESSIONS' },
              ] as const
            ).map(({ mode, label }) => (
              <button
                key={mode}
                className={`nav-tab-btn ${viewMode === mode ? 'active' : ''}`}
                onClick={() => setViewMode(mode)}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>

        {/* Right Header Actions */}
        <div className="header-actions-right">
          {/* Master Start / Stop Button */}
          <button
            className={`master-trigger-btn ${isListening ? 'active' : ''}`}
            onClick={toggle}
            title={isListening ? 'Stop audio capture' : 'Start audio capture'}
          >
            {isListening ? '■ STOP CAPTURE' : '▶ START CAPTURE'}
          </button>

          {/* Settings Drawer Button */}
          <button
            className="icon-action-btn"
            onClick={() => setIsSettingsOpen(true)}
            title="Analysis settings & display options"
          >
            ⚙
          </button>

          {/* Fullscreen Toggle */}
          <button
            className="icon-action-btn"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit fullscreen' : 'Distraction-free fullscreen'}
          >
            {isFullscreen ? '⤦' : '⛶'}
          </button>
        </div>
      </header>

      {/* 2. Main Workspace Viewport */}
      <main className="app-main-viewport">
        {viewMode === 'multi' && (
          <div className="multi-view-grid">
            {/* Upper Row: Waveform & Spectrum */}
            {panelVisibility.waveform && (
              <div className="grid-cell cell-waveform">
                <Waveform
                  analyser={analyser}
                  isListening={status === 'active'}
                  events={events}
                  initialScale={settings.waveformScale}
                />
              </div>
            )}

            {panelVisibility.spectrum && (
              <div className="grid-cell cell-spectrum">
                <SpectrumAnalyzer
                  analyser={analyser}
                  isListening={status === 'active'}
                  sampleRate={sampleRate}
                  metrics={metrics}
                  initialScale={settings.frequencyScale}
                />
              </div>
            )}

            {/* Sound Level Meter Column */}
            {panelVisibility.meter && (
              <div className="grid-cell cell-meter">
                <SoundMeter
                  isListening={status === 'active'}
                  metrics={metrics}
                  referenceOffsetDb={settings.referenceLevelDb}
                  onReferenceOffsetChange={(offset) =>
                    updateSettings({ referenceLevelDb: offset })
                  }
                />
              </div>
            )}

            {/* Lower Row: Spectrogram, Patterns & Diagnostics */}
            {panelVisibility.spectrogram && (
              <div className="grid-cell cell-spectrogram">
                <Spectrogram
                  analyser={analyser}
                  isListening={status === 'active'}
                  sampleRate={sampleRate}
                  initialHistorySec={settings.spectrogramDurationSec as 30 | 60 | 120}
                />
              </div>
            )}

            {panelVisibility.patterns && (
              <div className="grid-cell cell-patterns">
                <AcousticPatterns
                  metrics={metrics}
                  events={events}
                  currentBaseline={currentBaseline}
                  isCalibratingBaseline={isCalibratingBaseline}
                  isListening={status === 'active'}
                  settings={settings}
                  onStartBaselineCalibration={startBaselineCalibration}
                  onMarkEventManually={markEventManually}
                  onClearEvents={clearEvents}
                  onUpdateSettings={updateSettings}
                />
              </div>
            )}

            {panelVisibility.diagnostics && (
              <div className="grid-cell cell-diagnostics">
                <MessagesLog
                  messages={messages}
                  errorMessage={errorMessage}
                  onRetry={() => start()}
                  onClear={handleClearLog}
                />
              </div>
            )}
          </div>
        )}

        {viewMode === 'waveform' && (
          <div className="dedicated-full-view">
            <Waveform
              analyser={analyser}
              isListening={status === 'active'}
              events={events}
              initialScale={settings.waveformScale}
            />
          </div>
        )}

        {viewMode === 'spectrum' && (
          <div className="dedicated-full-view">
            <SpectrumAnalyzer
              analyser={analyser}
              isListening={status === 'active'}
              sampleRate={sampleRate}
              metrics={metrics}
              initialScale={settings.frequencyScale}
            />
          </div>
        )}

        {viewMode === 'spectrogram' && (
          <div className="dedicated-full-view">
            <Spectrogram
              analyser={analyser}
              isListening={status === 'active'}
              sampleRate={sampleRate}
              initialHistorySec={settings.spectrogramDurationSec as 30 | 60 | 120}
            />
          </div>
        )}

        {viewMode === 'patterns' && (
          <div className="dedicated-full-view">
            <AcousticPatterns
              metrics={metrics}
              events={events}
              currentBaseline={currentBaseline}
              isCalibratingBaseline={isCalibratingBaseline}
              isListening={status === 'active'}
              settings={settings}
              onStartBaselineCalibration={startBaselineCalibration}
              onMarkEventManually={markEventManually}
              onClearEvents={clearEvents}
              onUpdateSettings={updateSettings}
            />
          </div>
        )}

        {viewMode === 'sessions' && (
          <div className="dedicated-full-view">
            <SessionManager
              isRecordingSession={isRecordingSession}
              sessionDurationSec={sessionDurationSec}
              sessionName={sessionName}
              onStartRecording={startSessionRecording}
              onStopRecording={stopSessionRecording}
              onSetSessionName={setSessionName}
            />
          </div>
        )}
      </main>

      {/* 3. Settings & Controls Drawer */}
      <AnalysisSettings
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={updateSettings}
        panelVisibility={panelVisibility}
        onUpdatePanelVisibility={handleUpdatePanelVisibility}
      />
    </div>
  )
}

export default App
