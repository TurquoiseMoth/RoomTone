import { useState, useCallback, useEffect, useRef } from 'react'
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
import Icon from './components/Icon'
import { useAudioAnalyzer } from './hooks/useAudioAnalyzer'
import { usePwaStatus } from './hooks/usePwaStatus'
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
    baselines,
    currentBaseline,
    isCalibratingBaseline,
    isRecordingSession,
    sessionSaveNotice,
    rawAudioSupported,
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
    selectBaseline,
    deleteBaseline,
    markEventManually,
    clearEvents,
    dismissSessionSaveNotice,
    retryLastSessionSave,
  } = useAudioAnalyzer({
    onLog: handleLog,
  })

  const isListening = status === 'active' || status === 'paused'
  const pwa = usePwaStatus()
  const offlineReadyLoggedRef = useRef(false)

  useEffect(() => {
    if (!pwa.isOfflineReady || offlineReadyLoggedRef.current) return
    offlineReadyLoggedRef.current = true
    handleLog('Offline application shell ready. Relaunch will work without a network connection.')
  }, [pwa.isOfflineReady, handleLog])

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {})
      return
    }
    if (!document.fullscreenEnabled || !document.documentElement.requestFullscreen) {
      handleLog('Fullscreen mode is not available in this browser.')
      return
    }
    void document.documentElement.requestFullscreen().catch(() => {
      handleLog('Fullscreen mode could not be entered.')
    })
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
          {isRecordingSession && (
            <button
              className="recording-badge"
              onClick={() => setViewMode('sessions')}
              title="Session recording in progress — open the sessions view"
              aria-label="Session recording in progress. Open sessions view."
            >
              <span className="recording-badge-dot" aria-hidden="true" />
              REC {sessionDurationSec.toFixed(1)}s
            </button>
          )}

          {!pwa.isOnline && (
            <span className="offline-badge" title="Microphone analysis continues without a network connection">
              OFFLINE
            </span>
          )}

          {pwa.canInstall && (
            <button
              className="mini-btn action-btn install-btn"
              onClick={() => {
                void pwa.install().catch(() => {
                  handleLog('Install prompt was dismissed or is no longer available.')
                })
              }}
              title="Install RoomTone as a standalone app"
            >
              INSTALL
            </button>
          )}

          {/* Master Start / Stop Button */}
          <button
            className={`master-trigger-btn ${isListening ? 'active' : ''}`}
            onClick={toggle}
            title={
              isRecordingSession
                ? 'Stop audio capture and save the active session'
                : isListening
                  ? 'Stop audio capture'
                  : 'Start audio capture'
            }
          >
            <Icon name={isListening ? 'stop' : 'play'} className="btn-icon" />
            {isListening ? 'STOP CAPTURE' : 'START CAPTURE'}
          </button>

          {/* Settings Drawer Button */}
          <button
            className="icon-action-btn"
            onClick={() => setIsSettingsOpen(true)}
            title="Analysis settings & display options"
          >
            <Icon name="settings" size={16} />
          </button>

          {/* Fullscreen Toggle */}
          <button
            className="icon-action-btn"
            onClick={toggleFullscreen}
            title={isFullscreen ? 'Exit fullscreen' : 'Distraction-free fullscreen'}
          >
            <Icon name={isFullscreen ? 'exitFullscreen' : 'fullscreen'} size={16} />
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
                  status={status}
                  events={events}
                  sampleRate={sampleRate}
                />
              </div>
            )}

            {panelVisibility.spectrum && (
              <div className="grid-cell cell-spectrum">
                <SpectrumAnalyzer
                  analyser={analyser}
                  isListening={status === 'active'}
                  status={status}
                  sampleRate={sampleRate}
                  metrics={metrics}
                />
              </div>
            )}

            {/* Sound Level Meter Column */}
            {panelVisibility.meter && (
              <div className="grid-cell cell-meter">
                <SoundMeter
                  isListening={status === 'active'}
                  isRecordingSession={isRecordingSession}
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
                  status={status}
                  sampleRate={sampleRate}
                />
              </div>
            )}

            {panelVisibility.patterns && (
              <div className="grid-cell cell-patterns">
                <AcousticPatterns
                  metrics={metrics}
                  events={events}
                  currentBaseline={currentBaseline}
                  baselines={baselines}
                  isCalibratingBaseline={isCalibratingBaseline}
                  isListening={status === 'active'}
                  onSelectBaseline={selectBaseline}
                  onDeleteBaseline={deleteBaseline}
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
              status={status}
              events={events}
              sampleRate={sampleRate}
            />
          </div>
        )}

        {viewMode === 'spectrum' && (
          <div className="dedicated-full-view">
            <SpectrumAnalyzer
              analyser={analyser}
              isListening={status === 'active'}
              status={status}
              sampleRate={sampleRate}
              metrics={metrics}
            />
          </div>
        )}

        {viewMode === 'spectrogram' && (
          <div className="dedicated-full-view">
            <Spectrogram
              analyser={analyser}
              isListening={status === 'active'}
              status={status}
              sampleRate={sampleRate}
            />
          </div>
        )}

        {viewMode === 'patterns' && (
          <div className="dedicated-full-view">
            <AcousticPatterns
              metrics={metrics}
              events={events}
              currentBaseline={currentBaseline}
              baselines={baselines}
              isCalibratingBaseline={isCalibratingBaseline}
              isListening={status === 'active'}
              onSelectBaseline={selectBaseline}
              onDeleteBaseline={deleteBaseline}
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
              isListening={status === 'active'}
              rawAudioSupported={rawAudioSupported}
              sessionDurationSec={sessionDurationSec}
              sessionName={sessionName}
              onStartRecording={startSessionRecording}
              onStopRecording={stopSessionRecording}
              onSetSessionName={setSessionName}
            />
          </div>
        )}
      </main>

      {/* 3. Session save notification */}
      {pwa.updateAvailable && (
        <div className="pwa-update-banner" role="status" aria-live="polite">
          <span>A newer RoomTone application shell is ready.</span>
          <button className="text-link-btn" onClick={pwa.applyUpdate}>
            UPDATE AND RELOAD
          </button>
        </div>
      )}

      {sessionSaveNotice && (
        <div
          className={`session-toast toast-${sessionSaveNotice.kind}`}
          role={sessionSaveNotice.kind === 'error' ? 'alert' : 'status'}
          aria-live={sessionSaveNotice.kind === 'error' ? 'assertive' : 'polite'}
        >
          <span className="session-toast-message">{sessionSaveNotice.message}</span>
          <div className="session-toast-actions">
            {sessionSaveNotice.canRetry && (
              <button className="text-link-btn" onClick={() => void retryLastSessionSave()}>
                RETRY
              </button>
            )}
            <button
              className="text-link-btn"
              onClick={dismissSessionSaveNotice}
              aria-label="Dismiss session save notification"
            >
              DISMISS
            </button>
          </div>
        </div>
      )}

      {/* 4. Settings & Controls Drawer */}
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
