import { useState } from 'react'
import type {
  AcousticMetrics,
  SoundEvent,
  RoomBaseline,
  AudioSettings,
} from '../types/audio'
import Icon from './Icon'
import { baselineLevelDeltaDbfs } from '../lib/baselines'

interface AcousticPatternsProps {
  metrics: AcousticMetrics
  events: SoundEvent[]
  currentBaseline: RoomBaseline | null
  baselines?: RoomBaseline[]
  isCalibratingBaseline: boolean
  isListening: boolean
  settings: AudioSettings
  onStartBaselineCalibration: (roomName?: string) => void
  onSelectBaseline?: (id: string) => void
  onDeleteBaseline?: (id: string) => Promise<void> | void
  onMarkEventManually: (label?: string) => void
  onClearEvents: () => void
  onUpdateSettings: (newSettings: Partial<AudioSettings>) => void
}

export default function AcousticPatterns({
  metrics,
  events,
  currentBaseline,
  baselines = [],
  isCalibratingBaseline,
  isListening,
  settings,
  onStartBaselineCalibration,
  onSelectBaseline,
  onDeleteBaseline,
  onMarkEventManually,
  onClearEvents,
  onUpdateSettings,
}: AcousticPatternsProps) {
  const [customRoomName, setCustomRoomName] = useState('Studio Ambient')
  const [manualEventLabel, setManualEventLabel] = useState('Acoustic Marker')

  // Calculate baseline delta if active
  let baselineRmsDelta: number | null = null
  let baselineCentroidDelta: number | null = null

  if (currentBaseline && isListening) {
    baselineRmsDelta = baselineLevelDeltaDbfs(
      metrics.rmsDbfs,
      settings.referenceLevelDb,
      currentBaseline
    )
    baselineCentroidDelta = Math.round(metrics.spectralCentroidHz - currentBaseline.spectralCentroidHz)
  }

  // Tone vs Noise classification based on Spectral Flatness
  const flatnessCategory =
    metrics.spectralFlatness < 0.15
      ? 'Tone-like'
      : metrics.spectralFlatness < 0.4
        ? 'Mixed tonal/noise-like'
        : metrics.spectralFlatness < 0.75
          ? 'Broadband'
          : 'Noise-like (diffuse)'

  const baselineThreshold = 6
  const isNotableDeparture =
    baselineRmsDelta !== null && Math.abs(baselineRmsDelta) >= baselineThreshold

  return (
    <div className="analyzer-panel patterns-panel">
      {/* Panel Toolbar */}
      <div className="panel-toolbar">
        <div className="panel-title">
          <Icon name="patterns" className="panel-icon" /> ACOUSTIC PATTERNS &amp; EVENT DETECTION
        </div>

        <div className="panel-actions">
          <input
            type="text"
            className="gold-input"
            style={{ width: '130px', minWidth: '110px', flex: '0 1 130px', padding: '2px 6px', fontSize: '10px' }}
              value={manualEventLabel}
              aria-label="Manual event annotation"
              onChange={(e) => setManualEventLabel(e.target.value)}
            placeholder="Event annotation"
          />
          <button
            className="mini-btn action-btn"
            onClick={() => onMarkEventManually(manualEventLabel)}
            title="Mark a manual event annotation"
          >
            + MARK EVENT
          </button>
        </div>
      </div>

      <div className="patterns-layout-grid">
        {/* Left Column: Psychoacoustic Gauges */}
        <div className="patterns-card">
          <div className="card-header">SPECTRAL ATTRIBUTES</div>

          <div className="metrics-gauge-grid">
            {/* Spectral Centroid */}
            <div className="gauge-item">
              <span className="gauge-label">SPECTRAL CENTROID</span>
              <span className="gauge-value text-gold audio-readout">
                {isListening ? `${metrics.spectralCentroidHz} Hz` : '--'}
              </span>
              <span className="gauge-subtext">Acoustic Brightness</span>
            </div>

            {/* Spectral Flatness */}
            <div className="gauge-item">
              <span className="gauge-label">SPECTRAL FLATNESS</span>
              <span className="gauge-value audio-readout">
                {isListening ? `${metrics.spectralFlatness.toFixed(3)}` : '--'}
              </span>
              <span className="gauge-subtext">{isListening ? flatnessCategory : 'Wiener Entropy'}</span>
            </div>

            {/* Spectral Bandwidth */}
            <div className="gauge-item">
              <span className="gauge-label">SPECTRAL BANDWIDTH</span>
              <span className="gauge-value audio-readout">
                {isListening ? `±${metrics.spectralBandwidthHz} Hz` : '--'}
              </span>
              <span className="gauge-subtext">Frequency Dispersion</span>
            </div>

            {/* Low / High Balance Ratio */}
            <div className="gauge-item">
              <span className="gauge-label">SPECTRAL BALANCE</span>
              <span className="gauge-value audio-readout">
                {isListening ? `${metrics.lowHighRatio}x` : '--'}
              </span>
              <span className="gauge-subtext">Low (&lt;500Hz) vs High (&gt;2kHz)</span>
            </div>
          </div>

          {/* Stable Hum Detection Alert */}
          <div className={`hum-detector-banner ${metrics.stableHumHz ? 'active' : ''}`}>
            <span className="banner-icon">
              <Icon name={metrics.stableHumHz ? 'bolt' : 'check'} />
            </span>
            <div className="banner-text">
              <strong>
                {metrics.stableHumHz
                  ? `POSSIBLE STEADY HUM: ${metrics.stableHumHz} Hz`
                  : 'NO NARROW-BAND HUM CANDIDATE'}
              </strong>
              <div className="banner-desc">
                {metrics.stableHumHz
                  ? 'A stable narrow-band peak was found. This is a heuristic, not an electrical or mechanical diagnosis.'
                  : 'No steady narrow-band peak currently exceeds the hum-detection heuristic threshold.'}
              </div>
            </div>
          </div>
        </div>

        {/* Center Column: Environmental Baseline Calibration */}
        <div className="patterns-card">
          <div className="card-header">ENVIRONMENTAL BASELINE</div>

          <div className="baseline-content">
            <div className="baseline-input-row">
              <input
                type="text"
                className="gold-input"
                value={customRoomName}
                aria-label="Baseline room name"
                onChange={(e) => setCustomRoomName(e.target.value)}
                placeholder="Room Name (e.g. Studio Desk)"
              />
              <button
                className={`calibrate-btn ${isCalibratingBaseline ? 'calibrating' : ''}`}
                onClick={() => onStartBaselineCalibration(customRoomName)}
                disabled={!isListening || isCalibratingBaseline}
              >
                {isCalibratingBaseline ? 'CALIBRATING...' : 'CALIBRATE'}
              </button>
            </div>

            {currentBaseline ? (
              <div className="baseline-status-box">
                <div className="baseline-title">
                  BASELINE: <strong>{currentBaseline.roomName}</strong>
                </div>

                {baselines.length > 1 && onSelectBaseline && (
                  <div className="baseline-selector-row">
                    <label htmlFor="baseline-select" className="mini-label">
                      STORED BASELINES:
                    </label>
                    <select
                      id="baseline-select"
                      className="gold-input"
                      value={currentBaseline.id}
                      onChange={(event) => onSelectBaseline(event.target.value)}
                    >
                      {baselines.map((baseline) => (
                        <option key={baseline.id} value={baseline.id}>
                          {baseline.roomName} — {new Date(baseline.createdAt).toLocaleString()}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="baseline-metrics-row">
                  <div>
                    <span className="mini-label">AMBIENT RMS:</span>{' '}
                    <span className="audio-readout">{currentBaseline.ambientRmsDbfs} dBFS</span>
                  </div>
                  <div>
                    <span className="mini-label">NOISE FLOOR:</span>{' '}
                    <span className="audio-readout">{currentBaseline.noiseFloorDbfs} dBFS</span>
                  </div>
                  <div>
                    <span className="mini-label">PROFILE DRIFT:</span>{' '}
                    <span className="audio-readout">
                      {!isListening
                        ? '0.0%'
                        : metrics.profileDriftStatus === 'unsupported'
                          ? 'unavailable'
                          : `${metrics.profileDrift.toFixed(1)}%`}
                    </span>
                  </div>
                </div>
                <div className="mini-label">
                  Reference trim {currentBaseline.referenceLevelDb ?? 0} dB ·{' '}
                  {metrics.profileDriftStatus === 'approximate'
                    ? 'Approximate comparison: baseline FFT/input rate differs or metadata is legacy.'
                    : metrics.profileDriftStatus === 'unsupported'
                      ? 'Spectral comparison is unavailable; level comparison remains relative dBFS.'
                      : 'Comparable spectral profile.'}
                </div>

                {onDeleteBaseline && (
                  <button
                    className="text-link-btn baseline-delete-btn"
                    onClick={() => {
                      if (
                        window.confirm(
                          `Delete stored baseline "${currentBaseline.roomName}"? This cannot be undone.`
                        )
                      ) {
                        void onDeleteBaseline(currentBaseline.id)
                      }
                    }}
                    title="Delete this stored baseline from local storage"
                  >
                    DELETE BASELINE
                  </button>
                )}

                {baselineRmsDelta !== null && (
                  <div className="baseline-delta-card">
                    <span className="mini-label">CURRENT DEPARTURE:</span>
                    <div className="delta-values">
                      <span
                        className={`delta-badge ${
                          baselineRmsDelta >= baselineThreshold
                            ? 'delta-high'
                            : baselineRmsDelta <= -baselineThreshold
                              ? 'delta-low'
                              : 'delta-neutral'
                        }`}
                      >
                        {baselineRmsDelta > 0 ? `+${baselineRmsDelta}` : baselineRmsDelta} dB
                      </span>
                      {baselineCentroidDelta !== null && (
                        <span className="delta-badge delta-neutral audio-readout">
                          Δ Centroid: {baselineCentroidDelta > 0 ? `+${baselineCentroidDelta}` : baselineCentroidDelta} Hz
                        </span>
                      )}
                      <span className="delta-note">
                        {isNotableDeparture
                          ? baselineRmsDelta > 0
                            ? 'Sustained level is meaningfully above the stored ambient baseline.'
                            : 'Room is meaningfully quieter than the stored baseline.'
                          : 'Current level is within the baseline hysteresis band.'}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="baseline-placeholder">
                No room baseline established yet. Click <strong>Calibrate</strong> while the room is quiet to set an acoustic benchmark.
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Sound Event Detector Feed */}
        <div className="patterns-card event-feed-card">
          <div className="card-header flex-between">
            <span>SOUND EVENTS ({events.length})</span>
            {events.length > 0 && (
              <button
                className="text-link-btn"
                onClick={onClearEvents}
                title="Clear the live event display. Events recorded in an active session are preserved."
              >
                CLEAR FEED
              </button>
            )}
          </div>

          {/* Sensitivity & Cooldown Sliders */}
          <div className="event-controls-row">
            <div className="slider-item">
                <label className="slider-label" htmlFor="event-sensitivity">
                  SENSITIVITY: {settings.eventSensitivity}
                </label>
                <input
                  id="event-sensitivity"
                  type="range"
                min="1"
                max="10"
                value={settings.eventSensitivity}
                onChange={(e) => onUpdateSettings({ eventSensitivity: Number(e.target.value) })}
                className="gold-slider"
              />
            </div>
            <div className="slider-item">
                <label className="slider-label" htmlFor="event-cooldown">
                  COOLDOWN: {settings.eventCooldownMs}ms
                </label>
                <input
                  id="event-cooldown"
                  type="range"
                min="200"
                max="1500"
                step="100"
                value={settings.eventCooldownMs}
                onChange={(e) => onUpdateSettings({ eventCooldownMs: Number(e.target.value) })}
                className="gold-slider"
              />
            </div>
          </div>

          {/* Event Stream List */}
          <div className="event-list-container">
            {events.length === 0 ? (
              <div className="empty-events-notice">
                Listening for amplitude transients, stable tones, ambient changes, and user markers.
                Detected labels are heuristics, not verified source identification.
              </div>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className={`event-row event-type-${ev.type}`}>
                  <div className="event-time audio-readout">
                    {ev.timeOffsetSec !== undefined
                      ? `+${ev.timeOffsetSec.toFixed(1)}s`
                      : ev.timestampFormatted}
                  </div>
                  <div className="event-details">
                    <div className="event-title">
                      <span className="event-type-badge">{ev.type.toUpperCase()}</span>
                      <strong>{ev.label}</strong>
                    </div>
                    <div className="event-stats audio-readout">
                      PEAK: {ev.peakDbfs} dBFS • CONFIDENCE: {ev.confidence}%
                      {ev.dominantHz ? ` • ~${Math.round(ev.dominantHz)}Hz` : ''}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
