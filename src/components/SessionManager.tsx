import { useState, useEffect, useCallback } from 'react'
import type { SavedSession } from '../types/audio'
import {
  getAllSessionsFromDB,
  deleteSessionFromDB,
  saveSessionToDB,
  exportSessionToCSV,
  exportSessionToJSON,
  exportSessionAudio,
  getStorageEstimate,
} from '../lib/storage'
import Icon from './Icon'

interface SessionManagerProps {
  isRecordingSession: boolean
  sessionDurationSec: number
  sessionName: string
  onStartRecording: (name: string, recordAudio: boolean) => void
  onStopRecording: () => Promise<SavedSession | null>
  onSetSessionName: (name: string) => void
}

export default function SessionManager({
  isRecordingSession,
  sessionDurationSec,
  sessionName,
  onStartRecording,
  onStopRecording,
  onSetSessionName,
}: SessionManagerProps) {
  const [sessions, setSessions] = useState<SavedSession[]>([])
  const [recordRawAudio, setRecordRawAudio] = useState(false)
  const [storageInfo, setStorageInfo] = useState<{ usageMb: number; quotaMb: number }>({
    usageMb: 0,
    quotaMb: 0,
  })

  // Selected session for timeline inspection
  const [inspectingSession, setInspectingSession] = useState<SavedSession | null>(null)
  const [replayTimeOffset, setReplayTimeOffset] = useState<number>(0)

  // Comparison mode: two sessions
  const [compareA, setCompareA] = useState<SavedSession | null>(null)
  const [compareB, setCompareB] = useState<SavedSession | null>(null)
  const [isComparing, setIsComparing] = useState(false)

  const reloadSessions = useCallback(async () => {
    try {
      const list = await getAllSessionsFromDB()
      setSessions(list)
      const st = await getStorageEstimate()
      setStorageInfo(st)
    } catch {
      // Quiet fallback
    }
  }, [])

  useEffect(() => {
    let mounted = true
    const load = async () => {
      try {
        const list = await getAllSessionsFromDB()
        if (mounted) setSessions(list)
        const st = await getStorageEstimate()
        if (mounted) setStorageInfo(st)
      } catch {
        // Quiet fallback
      }
    }
    void load()
    return () => {
      mounted = false
    }
  }, [])

  const handleStop = async () => {
    await onStopRecording()
    await reloadSessions()
  }

  const handleDelete = async (id: string) => {
    if (confirm('Delete this saved session from local storage?')) {
      await deleteSessionFromDB(id)
      if (inspectingSession?.id === id) setInspectingSession(null)
      if (compareA?.id === id) setCompareA(null)
      if (compareB?.id === id) setCompareB(null)
      await reloadSessions()
    }
  }

  const handleRename = async (session: SavedSession) => {
    const newName = prompt('Enter new session name:', session.name)
    if (newName && newName.trim()) {
      const updated = { ...session, name: newName.trim() }
      await saveSessionToDB(updated)
      await reloadSessions()
      if (inspectingSession?.id === session.id) setInspectingSession(updated)
    }
  }

  // Effective duration must reflect the actual timeline even if durationSeconds is stale/0
  const timelineEndSec =
    inspectingSession && inspectingSession.timeline.length > 0
      ? inspectingSession.timeline[inspectingSession.timeline.length - 1].timeOffsetSec
      : 0
  const effectiveDurationSec = Math.max(
    inspectingSession?.durationSeconds || 0,
    timelineEndSec,
    0.1
  )

  // Current timeline point during scrubber replay (nearest sample to the cursor)
  const currentReplayPoint = inspectingSession?.timeline.length
    ? inspectingSession.timeline.reduce((closest, p) =>
        Math.abs(p.timeOffsetSec - replayTimeOffset) <
        Math.abs(closest.timeOffsetSec - replayTimeOffset)
          ? p
          : closest
      )
    : undefined

  return (
    <div className="analyzer-panel sessions-panel">
      {/* Panel Toolbar */}
      <div className="panel-toolbar">
        <div className="panel-title">
          <Icon name="sessions" className="panel-icon" /> SAVED SESSIONS &amp; DATA EXPORT
        </div>

        <div className="panel-actions">
          <input
            type="text"
            className="gold-input"
            style={{ width: '170px', padding: '3px 8px', fontSize: '10px' }}
            value={sessionName}
            onChange={(e) => onSetSessionName(e.target.value)}
            disabled={isRecordingSession}
            placeholder="Session name (e.g. Studio Desk)"
            title="Name for the session to be recorded"
          />

          {isRecordingSession ? (
            <button className="mini-btn action-btn recording-pulse" onClick={handleStop}>
              <Icon name="stop" className="btn-icon" />
              STOP RECORDING ({sessionDurationSec.toFixed(1)}s)
            </button>
          ) : (
            <button
              className="mini-btn action-btn active"
              onClick={() => onStartRecording(sessionName, recordRawAudio)}
            >
              <Icon name="record" className="btn-icon" />
              START RECORDING SESSION
            </button>
          )}

          <label className="checkbox-label" title="Record microphone audio as WebM in addition to metrics">
            <input
              type="checkbox"
              checked={recordRawAudio}
              onChange={(e) => setRecordRawAudio(e.target.checked)}
              disabled={isRecordingSession}
            />
            <span>Raw Audio</span>
          </label>
        </div>
      </div>

      <div className="sessions-layout-grid">
        {/* Left Column: Sessions List */}
        <div className="sessions-list-card">
          <div className="card-header flex-between">
            <span>SAVED SESSIONS ({sessions.length})</span>
            <span className="storage-badge">
              Storage: {storageInfo.usageMb} MB
            </span>
          </div>

          <div className="sessions-list-scroll">
            {sessions.length === 0 ? (
              <div className="empty-sessions-notice">
                No recorded sessions saved yet. Click <strong>Start Recording Session</strong> above to capture an acoustic timeline.
              </div>
            ) : (
              sessions.map((sess) => (
                <div
                  key={sess.id}
                  className={`session-card-item ${inspectingSession?.id === sess.id ? 'selected' : ''}`}
                  onClick={() => {
                    setInspectingSession(sess)
                    setReplayTimeOffset(0)
                  }}
                >
                  <div className="session-item-header">
                    <strong>{sess.name}</strong>
                    <span className="session-date audio-readout">
                      {new Date(sess.createdAt).toLocaleDateString()}
                    </span>
                  </div>

                  <div className="session-stats-summary audio-readout">
                    <span>{sess.durationSeconds.toFixed(1)}s</span>
                    <span>•</span>
                    <span>AVG: {sess.metricsSummary.avgDbfs} dBFS</span>
                    <span>•</span>
                    <span>EVENTS: {sess.events.length}</span>
                  </div>

                  <div className="session-actions-row" onClick={(e) => e.stopPropagation()}>
                    <button className="text-link-btn" onClick={() => exportSessionToCSV(sess)}>
                      CSV
                    </button>
                    <button className="text-link-btn" onClick={() => exportSessionToJSON(sess)}>
                      JSON
                    </button>
                    {sess.hasAudioRecording && (
                      <button className="text-link-btn" onClick={() => exportSessionAudio(sess)}>
                        AUDIO
                      </button>
                    )}
                    <button className="text-link-btn" onClick={() => handleRename(sess)}>
                      RENAME
                    </button>
                    <button className="text-link-btn delete-btn" onClick={() => handleDelete(sess.id)}>
                      DEL
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right Column: Timeline Replay & Comparison Inspector */}
        <div className="session-inspector-card">
          {inspectingSession ? (
            <div className="inspector-content">
              <div className="inspector-header">
                <div>
                  <h3>{inspectingSession.name}</h3>
                  <div className="inspector-subtitle audio-readout">
                    Device: {inspectingSession.deviceLabel} • {inspectingSession.sampleRate} Hz • FFT {inspectingSession.fftSize}
                  </div>
                </div>

                <div className="inspector-buttons">
                  <button
                    className="mini-btn action-btn"
                    onClick={() => {
                      setCompareA(inspectingSession)
                      setIsComparing(true)
                    }}
                  >
                    COMPARE
                  </button>
                </div>
              </div>

              {/* Timeline Scrubber */}
              <div className="timeline-scrubber-box">
                <div className="scrubber-header">
                  <span>TIMELINE REPLAY</span>
                  <span className="audio-readout">
                    {replayTimeOffset.toFixed(2)}s / {effectiveDurationSec.toFixed(1)}s
                  </span>
                </div>

                <input
                  type="range"
                  min="0"
                  max={effectiveDurationSec}
                  step="0.25"
                  value={replayTimeOffset}
                  onChange={(e) => setReplayTimeOffset(Number(e.target.value))}
                  className="timeline-slider"
                />
              </div>

              {/* Instantaneous Values at Scrubber Cursor */}
              {currentReplayPoint && (
                <div className="scrubber-readouts-grid">
                  <div className="scrub-metric">
                    <span className="mini-label">RMS LEVEL</span>
                    <strong className="text-gold audio-readout">{currentReplayPoint.rmsDbfs} dBFS</strong>
                  </div>
                  <div className="scrub-metric">
                    <span className="mini-label">PEAK LEVEL</span>
                    <strong className="audio-readout">{currentReplayPoint.peakDbfs} dBFS</strong>
                  </div>
                  <div className="scrub-metric">
                    <span className="mini-label">DOMINANT FREQ</span>
                    <strong className="audio-readout">{currentReplayPoint.dominantHz ? `${Math.round(currentReplayPoint.dominantHz)} Hz` : '--'}</strong>
                  </div>
                </div>
              )}

              {/* Session Events Table */}
              <div className="inspector-events-section">
                <div className="section-title">TAGGED SOUND EVENTS ({inspectingSession.events.length})</div>
                <div className="events-mini-table">
                  {inspectingSession.events.length === 0 ? (
                    <div className="empty-notice">No sound events logged during this session.</div>
                  ) : (
                    inspectingSession.events.map((ev) => (
                      <div key={ev.id} className="event-table-row">
                        <span className="audio-readout">{ev.timestampFormatted}</span>
                        <span className="badge-pill">{ev.type}</span>
                        <strong>{ev.label}</strong>
                        <span className="audio-readout">{ev.peakDbfs} dBFS</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="inspector-placeholder">
              Select a saved session from the list on the left to replay its acoustic timeline, inspect detected events, or export to CSV / JSON.
            </div>
          )}
        </div>
      </div>

      {/* Comparison Modal */}
      {isComparing && (
        <div className="modal-overlay" onClick={() => setIsComparing(false)}>
          <div className="modal-window comparison-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <span>COMPARE SESSIONS</span>
              <button
                className="modal-close-btn"
                onClick={() => setIsComparing(false)}
                title="Close comparison"
              >
                <Icon name="close" size={16} />
              </button>
            </div>

            <div className="comparison-grid">
              {/* Session A */}
              <div className="comparison-column">
                <div className="comp-select-row">
                  <label>SESSION A:</label>
                  <select
                    className="gold-select"
                    value={compareA?.id || ''}
                    onChange={(e) => setCompareA(sessions.find((s) => s.id === e.target.value) || null)}
                  >
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({new Date(s.createdAt).toLocaleDateString()})
                      </option>
                    ))}
                  </select>
                </div>

                {compareA && (
                  <div className="comp-stats-card">
                    <div><strong>DURATION:</strong> {compareA.durationSeconds.toFixed(1)}s</div>
                    <div><strong>AVG LEVEL:</strong> {compareA.metricsSummary.avgDbfs} dBFS</div>
                    <div><strong>MIN LEVEL:</strong> {compareA.metricsSummary.minDbfs} dBFS</div>
                    <div><strong>MAX LEVEL:</strong> {compareA.metricsSummary.maxDbfs} dBFS</div>
                    <div><strong>NOISE FLOOR:</strong> {compareA.metricsSummary.noiseFloorDbfs} dBFS</div>
                    <div><strong>CENTROID:</strong> {compareA.metricsSummary.spectralCentroidHz} Hz</div>
                    <div><strong>EVENTS:</strong> {compareA.events.length}</div>
                  </div>
                )}
              </div>

              {/* Session B */}
              <div className="comparison-column">
                <div className="comp-select-row">
                  <label>SESSION B:</label>
                  <select
                    className="gold-select"
                    value={compareB?.id || ''}
                    onChange={(e) => setCompareB(sessions.find((s) => s.id === e.target.value) || null)}
                  >
                    <option value="">Select session to compare...</option>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({new Date(s.createdAt).toLocaleDateString()})
                      </option>
                    ))}
                  </select>
                </div>

                {compareB && (
                  <div className="comp-stats-card">
                    <div><strong>DURATION:</strong> {compareB.durationSeconds.toFixed(1)}s</div>
                    <div><strong>AVG LEVEL:</strong> {compareB.metricsSummary.avgDbfs} dBFS</div>
                    <div><strong>MIN LEVEL:</strong> {compareB.metricsSummary.minDbfs} dBFS</div>
                    <div><strong>MAX LEVEL:</strong> {compareB.metricsSummary.maxDbfs} dBFS</div>
                    <div><strong>NOISE FLOOR:</strong> {compareB.metricsSummary.noiseFloorDbfs} dBFS</div>
                    <div><strong>CENTROID:</strong> {compareB.metricsSummary.spectralCentroidHz} Hz</div>
                    <div><strong>EVENTS:</strong> {compareB.events.length}</div>
                  </div>
                )}
              </div>
            </div>

            {/* Delta summary */}
            {compareA && compareB && (
              <div className="comp-delta-summary">
                <strong>ACOUSTIC DELTA:</strong>{' '}
                Session B average level is{' '}
                <span className="text-gold audio-readout">
                  {(compareB.metricsSummary.avgDbfs - compareA.metricsSummary.avgDbfs).toFixed(1)} dB
                </span>{' '}
                relative to Session A. Centroid shift:{' '}
                <span className="text-gold audio-readout">
                  {compareB.metricsSummary.spectralCentroidHz - compareA.metricsSummary.spectralCentroidHz} Hz
                </span>.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
