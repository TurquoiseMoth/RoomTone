/**
 * RoomTone — Acoustic Pattern Analysis & Sound Event Detection Component
 * 
 * Features:
 * 1. Psychoacoustic Feature Dashboard:
 *    - Spectral Centroid (perceived acoustic brightness in Hz)
 *    - Spectral Flatness (Wiener entropy: pure tone 0.0 -> white noise 1.0)
 *    - Spectral Bandwidth (spectral spread in Hz)
 *    - Low/High Balance (sub/bass rumble vs treble hiss ratio)
 *    - Stable Hum Detection (50Hz / 60Hz mains, 100/120Hz rectifier, HVAC)
 * 2. Environmental Baseline Monitor:
 *    - Establish Room Acoustic Baseline (4-second calibration)
 *    - Live delta comparator (+dB departure from baseline, spectral shift)
 * 3. Real-Time Sound Event Detection Stream:
 *    - Classifies transients, sustained noise, periodic pulses, speech formants
 *    - Sensitivity and cooldown controls
 *    - Manual event marking with custom annotation
 */

import { useState } from 'react'
import type {
  AcousticMetrics,
  SoundEvent,
  RoomBaseline,
  AudioSettings,
} from '../types/audio'

interface AcousticPatternsProps {
  metrics: AcousticMetrics
  events: SoundEvent[]
  currentBaseline: RoomBaseline | null
  isCalibratingBaseline: boolean
  isListening: boolean
  settings: AudioSettings
  onStartBaselineCalibration: (roomName?: string) => void
  onMarkEventManually: (label?: string) => void
  onClearEvents: () => void
  onUpdateSettings: (newSettings: Partial<AudioSettings>) => void
}

export default function AcousticPatterns({
  metrics,
  events,
  currentBaseline,
  isCalibratingBaseline,
  isListening,
  settings,
  onStartBaselineCalibration,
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
    baselineRmsDelta = Math.round((metrics.rmsDbfs - currentBaseline.ambientRmsDbfs) * 10) / 10
    baselineCentroidDelta = Math.round(metrics.spectralCentroidHz - currentBaseline.spectralCentroidHz)
  }

  // Tone vs Noise classification based on Spectral Flatness
  const flatnessCategory =
    metrics.spectralFlatness < 0.15
      ? 'Pure Harmonic Tone'
      : metrics.spectralFlatness < 0.4
      ? 'Mixed Tonal/Noise'
      : metrics.spectralFlatness < 0.75
      ? 'Broadband Ambient'
      : 'Diffuse White Noise'

  return (
    <div className="analyzer-panel patterns-panel">
      {/* Panel Toolbar */}
      <div className="panel-toolbar">
        <div className="panel-title">
          <span className="panel-icon">🔬</span> ACOUSTIC PATTERNS & EVENT DETECTION
        </div>

        <div className="panel-actions">
          <input
            type="text"
            className="gold-input"
            style={{ width: '130px', padding: '2px 6px', fontSize: '10px' }}
            value={manualEventLabel}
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
            <span className="banner-icon">{metrics.stableHumHz ? '⚡' : '✓'}</span>
            <div className="banner-text">
              <strong>{metrics.stableHumHz ? `STABLE HUM: ${metrics.stableHumHz} Hz` : 'NO PERSISTENT HUM'}</strong>
              <div className="banner-desc">
                {metrics.stableHumHz
                  ? `Continuous resonance detected (likely mains power grid or fan rotor).`
                  : `Ambient room has no significant continuous electrical or motor drone.`}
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

                <div className="baseline-metrics-row">
                  <div>
                    <span className="mini-label">AMBIENT RMS:</span>{' '}
                    <span className="audio-readout">{currentBaseline.ambientRmsDbfs} dBFS</span>
                  </div>
                  <div>
                    <span className="mini-label">NOISE FLOOR:</span>{' '}
                    <span className="audio-readout">{currentBaseline.noiseFloorDbfs} dBFS</span>
                  </div>
                </div>

                {baselineRmsDelta !== null && (
                  <div className="baseline-delta-card">
                    <span className="mini-label">CURRENT DEPARTURE:</span>
                    <div className="delta-values">
                      <span
                        className={`delta-badge ${
                          baselineRmsDelta > 3
                            ? 'delta-high'
                            : baselineRmsDelta < -3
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
                        {baselineRmsDelta > 4
                          ? 'Acoustic activity significantly above ambient room baseline.'
                          : baselineRmsDelta < -2
                          ? 'Room is quieter than baseline reference.'
                          : 'Acoustic environment is stable at ambient reference.'}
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
              <button className="text-link-btn" onClick={onClearEvents}>
                CLEAR
              </button>
            )}
          </div>

          {/* Sensitivity & Cooldown Sliders */}
          <div className="event-controls-row">
            <div className="slider-item">
              <span className="slider-label">SENSITIVITY: {settings.eventSensitivity}</span>
              <input
                type="range"
                min="1"
                max="10"
                value={settings.eventSensitivity}
                onChange={(e) => onUpdateSettings({ eventSensitivity: Number(e.target.value) })}
                className="gold-slider"
              />
            </div>
            <div className="slider-item">
              <span className="slider-label">COOLDOWN: {settings.eventCooldownMs}ms</span>
              <input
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
                Listening for transient impacts, claps, speech formants, or sustained drones...
              </div>
            ) : (
              events.map((ev) => (
                <div key={ev.id} className={`event-row event-type-${ev.type}`}>
                  <div className="event-time audio-readout">{ev.timestampFormatted}</div>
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
