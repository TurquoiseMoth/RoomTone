import { useState, useEffect, useCallback, useMemo } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import type { GuidedScanState, SavedSession, SessionSummary } from '../types/audio'
import {
  getAllSessions,
  getAllBaselines,
  deleteSessionFromDB,
  saveSessionToDB,
  exportSessionAsCSV,
  exportSessionAsJSON,
  exportSessionAudio,
  exportBackupJSON,
  importBackupRecords,
  getStorageEstimate,
  formatBytes,
  type ImportConflictBehavior,
} from '../lib/storage'
import {
  MAX_BACKUP_BYTES,
  parseBackupJson,
  summarizeBackup,
  type RoomToneBackup,
} from '../lib/backup'
import Icon from './Icon'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { normalizeSessionSummary } from '../lib/session'
import { cleanDisplayText } from '../lib/text'

interface SessionManagerProps {
  isRecordingSession: boolean
  isListening: boolean
  rawAudioSupported: boolean
  sessionDurationSec: number
  sessionName: string
  guidedScan: GuidedScanState
  onStartRecording: (name: string, recordAudio: boolean) => boolean
  onStopRecording: () => Promise<SavedSession | null>
  onStartGuidedScan: (
    durationSeconds: number,
    name: string,
    recordAudio: boolean
  ) => boolean
  onCancelGuidedScan: () => void
  onSetSessionName: (name: string) => void
}

interface ImportPreview {
  filename: string
  backup: RoomToneBackup
}

function getSummary(session: SavedSession): SessionSummary {
  return normalizeSessionSummary(session.metricsSummary, session.timeline.length)
}

function sessionEnd(session: SavedSession): number {
  return session.endedAt ?? session.createdAt + session.durationSeconds * 1000
}

type SessionDialog =
  | { kind: 'rename'; session: SavedSession }
  | { kind: 'delete'; session: SavedSession }

export default function SessionManager({
  isRecordingSession,
  isListening,
  rawAudioSupported,
  sessionDurationSec,
  sessionName,
  guidedScan,
  onStartRecording,
  onStopRecording,
  onStartGuidedScan,
  onCancelGuidedScan,
  onSetSessionName,
}: SessionManagerProps) {
  const [sessions, setSessions] = useState<SavedSession[]>([])
  const [recordRawAudio, setRecordRawAudio] = useState(false)
  const [guidedDurationSec, setGuidedDurationSec] = useState(60)
  const [storageInfo, setStorageInfo] = useState<{ usage: number; quota: number } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null)
  const [importConflict, setImportConflict] = useState<ImportConflictBehavior>('skip')
  const [isImporting, setIsImporting] = useState(false)
  const [sessionDialog, setSessionDialog] = useState<SessionDialog | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [renameError, setRenameError] = useState<string | null>(null)
  const closeSessionDialog = useCallback(() => setSessionDialog(null), [])
  const sessionDialogRef = useDialogFocus<HTMLDivElement>(
    sessionDialog !== null,
    closeSessionDialog
  )
  const closeImportPreview = useCallback(() => {
    if (!isImporting) setImportPreview(null)
  }, [isImporting])
  const importDialogRef = useDialogFocus<HTMLDivElement>(
    importPreview !== null,
    closeImportPreview
  )

  // Selected session for timeline inspection
  const [inspectingSession, setInspectingSession] = useState<SavedSession | null>(null)
  const [replayTimeOffset, setReplayTimeOffset] = useState<number>(0)

  // Comparison mode: two sessions
  const [compareA, setCompareA] = useState<SavedSession | null>(null)
  const [compareB, setCompareB] = useState<SavedSession | null>(null)
  const [isComparing, setIsComparing] = useState(false)
  const closeComparison = useCallback(() => setIsComparing(false), [])
  const comparisonDialogRef = useDialogFocus<HTMLDivElement>(isComparing, closeComparison)

  const reloadSessions = useCallback(async () => {
    try {
      const list = await getAllSessions()
      setSessions(list)
      setStorageInfo(await getStorageEstimate())
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Saved sessions could not be loaded.')
    }
  }, [])

  useEffect(() => {
    let mounted = true
    const load = async () => {
      try {
        const list = await getAllSessions()
        if (mounted) setSessions(list)
        const estimate = await getStorageEstimate()
        if (mounted) setStorageInfo(estimate)
      } catch (error) {
        if (mounted) {
          setActionError(
            error instanceof Error ? error.message : 'Saved sessions could not be loaded.'
          )
        }
      }
    }
    void load()
    const handleSessionSaved = () => {
      void load()
    }
    window.addEventListener('roomtone:session-saved', handleSessionSaved)
    return () => {
      mounted = false
      window.removeEventListener('roomtone:session-saved', handleSessionSaved)
    }
  }, [])


  const handleStop = async () => {
    setActionError(null)
    try {
      await onStopRecording()
      await reloadSessions()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The session could not be stopped.')
    }
  }

  const handleDelete = async (session: SavedSession) => {
    setActionError(null)
    try {
      await deleteSessionFromDB(session.id)
      if (inspectingSession?.id === session.id) setInspectingSession(null)
      if (compareA?.id === session.id) setCompareA(null)
      if (compareB?.id === session.id) setCompareB(null)
      await reloadSessions()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The session could not be deleted.')
    }
  }

  const handleRename = async (session: SavedSession, name: string) => {
    setActionError(null)
    try {
      const updated = {
        ...session,
        name: cleanDisplayText(name, 'Untitled session', 100),
      }
      await saveSessionToDB(updated)
      await reloadSessions()
      if (inspectingSession?.id === session.id) setInspectingSession(updated)
      if (compareA?.id === session.id) setCompareA(updated)
      if (compareB?.id === session.id) setCompareB(updated)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The session could not be renamed.')
    }
  }

  const openSessionDialog = (dialog: SessionDialog) => {
    setActionError(null)
    setRenameError(null)
    if (dialog.kind === 'rename') setRenameDraft(dialog.session.name)
    setSessionDialog(dialog)
  }

  const handleSessionDialogSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!sessionDialog) return
    if (sessionDialog.kind === 'delete') {
      closeSessionDialog()
      void handleDelete(sessionDialog.session)
      return
    }
    const name = renameDraft.trim()
    if (!name) {
      setRenameError('Enter a session name before saving.')
      return
    }
    closeSessionDialog()
    void handleRename(sessionDialog.session, name)
  }

  const handleExport = (session: SavedSession, format: 'csv' | 'json' | 'audio') => {
    setActionError(null)
    try {
      if (format === 'csv') exportSessionAsCSV(session)
      else if (format === 'json') exportSessionAsJSON(session)
      else exportSessionAudio(session)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The export could not be created.')
    }
  }

  const handleBackupExport = async () => {
    setActionError(null)
    setActionMessage(null)
    try {
      const baselines = await getAllBaselines()
      exportBackupJSON(sessions, baselines)
      setActionMessage(
        `Backup created with ${sessions.length} sessions and ${baselines.length} baselines. Raw audio is not included.`
      )
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The backup could not be created.')
    }
  }

  const handleBackupFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setActionError(null)
    setActionMessage(null)
    if (file.size > MAX_BACKUP_BYTES) {
      setActionError(
        `Backup files must be smaller than ${MAX_BACKUP_BYTES / 1024 / 1024} MB.`
      )
      return
    }
    try {
      const backup = parseBackupJson(await file.text())
      setImportConflict('skip')
      setImportPreview({ filename: file.name, backup })
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The backup could not be read.')
    }
  }

  const handleImportBackup = async () => {
    if (!importPreview) return
    setIsImporting(true)
    setActionError(null)
    setActionMessage(null)
    try {
      const result = await importBackupRecords(
        importPreview.backup.sessions,
        importPreview.backup.baselines,
        importConflict
      )
      await reloadSessions()
      window.dispatchEvent(new CustomEvent('roomtone:session-saved'))
      setActionMessage(
        `Imported ${result.sessionsImported} sessions and ${result.baselinesImported} baselines. ` +
          `Skipped ${result.sessionsSkipped} sessions and ${result.baselinesSkipped} baselines.`
      )
      setImportPreview(null)
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'The backup could not be imported.')
    } finally {
      setIsImporting(false)
    }
  }

  const inspectingSummary = inspectingSession ? getSummary(inspectingSession) : null
  const compareASummary = useMemo(() => (compareA ? getSummary(compareA) : null), [compareA])
  const compareBSummary = useMemo(() => (compareB ? getSummary(compareB) : null), [compareB])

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
  const guidedProgress =
    guidedScan.durationSeconds > 0
      ? Math.min(100, (guidedScan.elapsedSeconds / guidedScan.durationSeconds) * 100)
      : 0
  const compareNormalizedDelta =
    compareASummary && compareBSummary && compareA && compareB
      ? compareBSummary.leqDbfs -
        (compareB.referenceLevelDb ?? 0) -
        (compareASummary.leqDbfs - (compareA.referenceLevelDb ?? 0))
      : 0

  // Current timeline point during scrubber replay (nearest sample to the cursor)
  const currentReplayPoint = useMemo(
    () =>
      inspectingSession?.timeline.length
        ? inspectingSession.timeline.reduce((closest, point) =>
            Math.abs(point.timeOffsetSec - replayTimeOffset) <
            Math.abs(closest.timeOffsetSec - replayTimeOffset)
              ? point
              : closest
          )
        : undefined,
    [inspectingSession, replayTimeOffset]
  )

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
            aria-label="Session name"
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
              onClick={() => onStartRecording(sessionName, recordRawAudio && rawAudioSupported)}
              disabled={!isListening}
              title={
                isListening
                  ? 'Start a timed acoustic session'
                  : 'Start microphone capture before recording a session'
              }
            >
              <Icon name="record" className="btn-icon" />
              START RECORDING SESSION
            </button>
          )}

          <label
            className="checkbox-label"
            title={
              rawAudioSupported
                ? 'Record microphone audio as WebM in addition to metrics'
                : 'Raw audio recording is unavailable in this browser'
            }
          >
            <input
              type="checkbox"
              checked={recordRawAudio && rawAudioSupported}
              onChange={(e) => setRecordRawAudio(e.target.checked)}
              disabled={isRecordingSession || !rawAudioSupported}
            />
            <span>Raw Audio{rawAudioSupported ? '' : ' (unsupported)'}</span>
          </label>

          <select
            className="gold-select guided-duration-select"
            value={guidedDurationSec}
            aria-label="Guided scan duration"
            onChange={(event) => setGuidedDurationSec(Number(event.target.value))}
            disabled={isRecordingSession}
            title="Fixed guided scan duration"
          >
            <option value={30}>30 sec</option>
            <option value={60}>1 min</option>
            <option value={120}>2 min</option>
            <option value={300}>5 min</option>
            <option value={600}>10 min</option>
          </select>
          <button
            className="mini-btn action-btn"
            onClick={() =>
              onStartGuidedScan(
                guidedDurationSec,
                sessionName.trim() || 'Guided Room Scan',
                recordRawAudio && rawAudioSupported
              )
            }
            disabled={!isListening || isRecordingSession}
            title={
              isListening
                ? 'Run a fixed-duration scan and save its summary automatically'
                : 'Start microphone capture before running a guided scan'
            }
          >
            GUIDED SCAN
          </button>

          <button
            className="text-link-btn"
            onClick={() => void handleBackupExport()}
            title="Export all session and baseline metadata without raw audio"
          >
            EXPORT BACKUP
          </button>
          <label
            className="text-link-btn"
            title="Import a versioned RoomTone JSON backup"
            aria-disabled={isRecordingSession}
          >
            IMPORT BACKUP
            <input
              type="file"
              accept="application/json,.json"
              className="file-input-hidden"
              onChange={(event) => void handleBackupFile(event)}
              disabled={isRecordingSession}
            />
          </label>
        </div>
      </div>

      {guidedScan.status === 'running' && (
        <div className="guided-scan-banner" role="status" aria-live="polite">
          <div className="guided-scan-copy">
            <strong>GUIDED SCAN · {guidedScan.elapsedSeconds.toFixed(1)}s / {guidedScan.durationSeconds}s</strong>
            <div className="guided-scan-track" aria-hidden="true">
              <div className="guided-scan-fill" style={{ width: `${guidedProgress}%` }} />
            </div>
          </div>
          <button className="text-link-btn" onClick={onCancelGuidedScan}>
            CANCEL SCAN
          </button>
        </div>
      )}

      {guidedScan.status === 'completed' && (
        <div className="inline-success" role="status">
          Guided scan finished and saved automatically.
          {guidedScan.sessionId ? ' Inspect it from the saved sessions list.' : ''}
        </div>
      )}

      {actionError && (
        <div className="inline-error" role="alert">
          <span>{actionError}</span>
          <button className="text-link-btn" onClick={() => setActionError(null)}>
            DISMISS
          </button>
        </div>
      )}

      {actionMessage && (
        <div className="inline-success" role="status">
          <span>{actionMessage}</span>
          <button className="text-link-btn" onClick={() => setActionMessage(null)}>
            DISMISS
          </button>
        </div>
      )}

      <div className="sessions-layout-grid">
        {/* Left Column: Sessions List */}
        <div className="sessions-list-card">
          <div className="card-header flex-between">
            <span>SAVED SESSIONS ({sessions.length})</span>
            <span className="storage-badge">
              Storage: {storageInfo ? formatBytes(storageInfo.usage) : 'unavailable'}
              {storageInfo && storageInfo.quota > 0
                ? ` / ${formatBytes(storageInfo.quota)}`
                : ''}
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
                    <span>{sess.durationSeconds.toFixed(1)}s wall</span>
                    <span>•</span>
                    <span>
                      {sess.capturedDurationSeconds !== undefined
                        ? `${sess.capturedDurationSeconds.toFixed(1)}s captured`
                        : 'captured time unavailable'}
                    </span>
                    <span>•</span>
                    <span>Leq: {getSummary(sess).leqDbfs.toFixed(1)} dBFS</span>
                    <span>•</span>
                    <span>EVENTS: {sess.events.length}</span>
                    {sess.recoveredIncomplete && (
                      <span className="badge-pill">recovered</span>
                    )}
                  </div>

                  <div className="session-actions-row" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="text-link-btn"
                      aria-pressed={inspectingSession?.id === sess.id}
                      title="Inspect this session's timeline"
                      onClick={() => {
                        setInspectingSession(sess)
                        setReplayTimeOffset(0)
                      }}
                    >
                      INSPECT
                    </button>
                    <button
                      className="text-link-btn"
                      onClick={() => handleExport(sess, 'csv')}
                    >
                      CSV
                    </button>
                    <button
                      className="text-link-btn"
                      onClick={() => handleExport(sess, 'json')}
                    >
                      JSON
                    </button>
                    {sess.hasAudioRecording && (
                      <button
                        className="text-link-btn"
                        onClick={() => handleExport(sess, 'audio')}
                      >
                        AUDIO
                      </button>
                    )}
                    <button
                      className="text-link-btn"
                      onClick={() => openSessionDialog({ kind: 'rename', session: sess })}
                    >
                      RENAME
                    </button>
                    <button
                      className="text-link-btn delete-btn"
                      onClick={() => openSessionDialog({ kind: 'delete', session: sess })}
                    >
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
                    Device: {inspectingSession.deviceLabel} • {inspectingSession.sampleRate} Hz • FFT{' '}
                    {inspectingSession.fftSize}
                  </div>
                  <div className="inspector-subtitle audio-readout">
                    Started: {new Date(inspectingSession.createdAt).toLocaleString()} • Ended:{' '}
                    {new Date(sessionEnd(inspectingSession)).toLocaleString()} • Wall:{' '}
                    {inspectingSession.durationSeconds.toFixed(1)}s • Captured:{' '}
                    {(inspectingSession.capturedDurationSeconds ?? effectiveDurationSec).toFixed(1)}s
                    {inspectingSession.pausedDurationSeconds
                      ? ` • Paused: ${inspectingSession.pausedDurationSeconds.toFixed(1)}s`
                      : ''}
                  </div>
                  <div className="inspector-subtitle audio-readout">
                    Reference trim: {inspectingSession.referenceLevelDb ?? 0} dB (relative dBFS,
                    not SPL calibration)
                    {inspectingSession.timelineDownsampled
                      ? ` • Timeline downsampled to ${inspectingSession.timeline.length} points`
                      : ''}
                    {inspectingSession.eventsDropped
                      ? ` • ${inspectingSession.eventsDropped} events not stored`
                      : ''}
                    {inspectingSession.recoveredIncomplete
                      ? ' • Recovered incomplete session; raw audio unavailable'
                      : ''}
                  </div>
                  {inspectingSummary && (
                    <div className="inspector-subtitle audio-readout">
                      Leq: {inspectingSummary.leqDbfs.toFixed(1)} dBFS • P10 noise floor:{' '}
                      {inspectingSummary.noiseFloorDbfs.toFixed(1)} dBFS • Samples:{' '}
                      {inspectingSummary.sampleCount}
                    </div>
                  )}
                </div>

                <div className="inspector-buttons">
                  <button
                    className="mini-btn action-btn"
                    onClick={() => {
                      setCompareA(inspectingSession)
                      setCompareB((previous) =>
                        previous?.id === inspectingSession.id ? null : previous
                      )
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
                  <span>TIMELINE INSPECTION</span>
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
                  aria-label="Session timeline replay position"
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
                        <span className="audio-readout">
                          {ev.timeOffsetSec !== undefined
                            ? `+${ev.timeOffsetSec.toFixed(1)}s`
                            : ev.timestampFormatted}
                        </span>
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
              Select a saved session from the list on the left to inspect its acoustic timeline, inspect detected events, or export to CSV / JSON.
            </div>
          )}
        </div>
      </div>

      {/* Comparison Modal */}
      {isComparing && (
        <div className="modal-overlay" onClick={closeComparison}>
          <div
            ref={comparisonDialogRef}
            className="modal-window comparison-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="comparison-modal-title"
            tabIndex={-1}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <span id="comparison-modal-title">COMPARE SESSIONS</span>
              <button
                className="modal-close-btn"
                onClick={closeComparison}
                title="Close comparison"
                aria-label="Close comparison dialog"
              >
                <Icon name="close" size={16} />
              </button>
            </div>

            <div className="comparison-grid">
              {/* Session A */}
              <div className="comparison-column">
                <div className="comp-select-row">
                  <label htmlFor="compare-session-a">SESSION A:</label>
                  <select
                    id="compare-session-a"
                    className="gold-select"
                    value={compareA?.id || ''}
                    onChange={(e) => setCompareA(sessions.find((s) => s.id === e.target.value) || null)}
                  >
                    <option value="">Select session...</option>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({new Date(s.createdAt).toLocaleDateString()})
                      </option>
                    ))}
                  </select>
                </div>

                {compareA && compareASummary && (
                  <div className="comp-stats-card">
                    <div><strong>WALL / CAPTURED:</strong> {compareA.durationSeconds.toFixed(1)}s / {(compareA.capturedDurationSeconds ?? compareA.durationSeconds).toFixed(1)}s</div>
                    <div><strong>REFERENCE TRIM:</strong> {compareA.referenceLevelDb ?? 0} dB</div>
                    <div><strong>Leq LEVEL:</strong> {compareASummary.leqDbfs.toFixed(1)} dBFS</div>
                    <div><strong>MIN LEVEL:</strong> {compareASummary.minDbfs.toFixed(1)} dBFS</div>
                    <div><strong>MAX LEVEL:</strong> {compareASummary.maxDbfs.toFixed(1)} dBFS</div>
                    <div><strong>P10 NOISE FLOOR:</strong> {compareASummary.noiseFloorDbfs.toFixed(1)} dBFS</div>
                    <div><strong>CENTROID:</strong> {Math.round(compareASummary.spectralCentroidHz)} Hz</div>
                    <div><strong>EVENTS:</strong> {compareA.events.length}</div>
                  </div>
                )}
              </div>

              {/* Session B */}
              <div className="comparison-column">
                <div className="comp-select-row">
                  <label htmlFor="compare-session-b">SESSION B:</label>
                  <select
                    id="compare-session-b"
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

                {compareB && compareBSummary && (
                  <div className="comp-stats-card">
                    <div><strong>WALL / CAPTURED:</strong> {compareB.durationSeconds.toFixed(1)}s / {(compareB.capturedDurationSeconds ?? compareB.durationSeconds).toFixed(1)}s</div>
                    <div><strong>REFERENCE TRIM:</strong> {compareB.referenceLevelDb ?? 0} dB</div>
                    <div><strong>Leq LEVEL:</strong> {compareBSummary.leqDbfs.toFixed(1)} dBFS</div>
                    <div><strong>MIN LEVEL:</strong> {compareBSummary.minDbfs.toFixed(1)} dBFS</div>
                    <div><strong>MAX LEVEL:</strong> {compareBSummary.maxDbfs.toFixed(1)} dBFS</div>
                    <div><strong>P10 NOISE FLOOR:</strong> {compareBSummary.noiseFloorDbfs.toFixed(1)} dBFS</div>
                    <div><strong>CENTROID:</strong> {Math.round(compareBSummary.spectralCentroidHz)} Hz</div>
                    <div><strong>EVENTS:</strong> {compareB.events.length}</div>
                  </div>
                )}
              </div>
            </div>

            {/* Delta summary */}
            {compareA && compareB && compareASummary && compareBSummary && (
              <div className="comp-delta-summary">
                <strong>ACOUSTIC DELTA:</strong>{' '}
                Session B is{' '}
                <span className="text-gold audio-readout">
                  {compareNormalizedDelta.toFixed(1)} dB
                </span>{' '}
                relative to Session A after normalizing each session&apos;s reference trim.
                Centroid shift:{' '}
                <span className="text-gold audio-readout">
                  {Math.round(compareBSummary.spectralCentroidHz - compareASummary.spectralCentroidHz)} Hz
                </span>
                .{' '}
                {(compareA.sampleRate !== compareB.sampleRate ||
                  compareA.fftSize !== compareB.fftSize) &&
                  'Different sample rates or FFT sizes make spectral comparisons approximate.'}
              </div>
            )}
          </div>
        </div>
      )}

      {importPreview && (
        <div className="modal-overlay" onClick={closeImportPreview}>
          <div
            ref={importDialogRef}
            className="modal-window session-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-dialog-title"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <span id="import-dialog-title">IMPORT ROOMTONE BACKUP</span>
              <button
                className="modal-close-btn"
                onClick={closeImportPreview}
                title="Close import"
                aria-label="Close import dialog"
                disabled={isImporting}
              >
                <Icon name="close" size={16} />
              </button>
            </div>

            <div className="session-dialog-body">
              <p className="session-dialog-copy">
                <strong>{importPreview.filename}</strong> contains{' '}
                {summarizeBackup(importPreview.backup)}. Backups contain session and baseline
                metadata only; raw audio recordings are not included.
              </p>
              <div className="comp-select-row">
                <label htmlFor="import-conflict">DUPLICATE IDS:</label>
                <select
                  id="import-conflict"
                  className="gold-select"
                  value={importConflict}
                  onChange={(event) =>
                    setImportConflict(event.target.value as ImportConflictBehavior)
                  }
                  disabled={isImporting}
                >
                  <option value="skip">Skip existing records (safer)</option>
                  <option value="overwrite">Overwrite existing records</option>
                </select>
              </div>
              <p className="session-dialog-copy">
                Imported records are normalized and written in one database transaction.
              </p>
              {actionError && (
                <div className="inline-error" role="alert">
                  <span>{actionError}</span>
                </div>
              )}
              <div className="session-dialog-actions">
                <button
                  type="button"
                  className="mini-btn action-btn"
                  onClick={closeImportPreview}
                  disabled={isImporting}
                >
                  CANCEL
                </button>
                <button
                  type="button"
                  className="mini-btn action-btn active"
                  onClick={() => void handleImportBackup()}
                  disabled={isImporting}
                >
                  {isImporting ? 'IMPORTING…' : 'IMPORT BACKUP'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {sessionDialog && (
        <div className="modal-overlay" onClick={closeSessionDialog}>
          <div
            ref={sessionDialogRef}
            className="modal-window session-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="session-dialog-title"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <span id="session-dialog-title">
                {sessionDialog.kind === 'rename' ? 'RENAME SESSION' : 'DELETE SESSION'}
              </span>
              <button
                className="modal-close-btn"
                onClick={closeSessionDialog}
                title="Close session action"
                aria-label="Close session action dialog"
              >
                <Icon name="close" size={16} />
              </button>
            </div>

            <form className="session-dialog-body" onSubmit={handleSessionDialogSubmit}>
              {sessionDialog.kind === 'rename' ? (
                <>
                  <label className="session-dialog-label" htmlFor="session-rename-input">
                    SESSION NAME
                  </label>
                  <input
                    id="session-rename-input"
                    className="gold-input"
                    type="text"
                    value={renameDraft}
                    onChange={(event) => {
                      setRenameDraft(event.target.value)
                      setRenameError(null)
                    }}
                    maxLength={100}
                    data-autofocus
                  />
                  {renameError && (
                    <div className="inline-error" role="alert">
                      <span>{renameError}</span>
                    </div>
                  )}
                </>
              ) : (
                <p className="session-dialog-copy">
                  Delete <strong>{sessionDialog.session.name}</strong> from local storage? This
                  cannot be undone.
                </p>
              )}

              <div className="session-dialog-actions">
                <button type="button" className="mini-btn action-btn" onClick={closeSessionDialog}>
                  CANCEL
                </button>
                <button
                  type="submit"
                  className={`mini-btn action-btn ${
                    sessionDialog.kind === 'delete' ? 'danger-action' : ''
                  }`}
                >
                  {sessionDialog.kind === 'rename' ? 'SAVE NAME' : 'DELETE SESSION'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
