/**
 * RoomTone — Analysis Controls & Settings Drawer Component
 * 
 * Configures:
 * 1. Web Audio Analyser FFT Size (256, 512, 1024, 2048, 4096)
 * 2. FFT Smoothing Time Constant (0.00 to 0.95)
 * 3. Default Frequency Scale (Logarithmic / Linear)
 * 4. Sound Event Detection Sensitivity & Cooldown
 * 5. Reference Calibration Offset (dB)
 * 6. Visible Panels Selector (Waveform, Spectrum, Spectrogram, Sound Meter, Patterns, Diagnostics)
 * 7. Reset all settings to factory acoustic studio defaults
 */

import type { AudioSettings, PanelVisibility } from '../types/audio'
import { DEFAULT_SETTINGS } from '../hooks/useAudioAnalyzer'

interface AnalysisSettingsProps {
  isOpen: boolean
  onClose: () => void
  settings: AudioSettings
  onUpdateSettings: (newSettings: Partial<AudioSettings>) => void
  panelVisibility: PanelVisibility
  onUpdatePanelVisibility: (panels: Partial<PanelVisibility>) => void
}

export default function AnalysisSettings({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  panelVisibility,
  onUpdatePanelVisibility,
}: AnalysisSettingsProps) {
  if (!isOpen) return null

  const handleResetDefaults = () => {
    onUpdateSettings(DEFAULT_SETTINGS)
    onUpdatePanelVisibility({
      waveform: true,
      spectrum: true,
      spectrogram: true,
      meter: true,
      patterns: true,
      diagnostics: true,
    })
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="settings-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <div className="drawer-title">
            <span className="panel-icon">⚙</span> ANALYSIS CONTROLS & SETTINGS
          </div>
          <button className="modal-close-btn" onClick={onClose}>
            ✕
          </button>
        </div>

        <div className="drawer-content-scroll">
          {/* Section: FFT & Spectrum Analysis */}
          <div className="settings-section">
            <div className="section-label">FFT SPECTRUM ENGINE</div>

            <div className="setting-row">
              <label>FFT RESOLUTION (BINS):</label>
              <select
                className="gold-select"
                value={settings.fftSize}
                onChange={(e) =>
                  onUpdateSettings({
                    fftSize: Number(e.target.value) as 256 | 512 | 1024 | 2048 | 4096,
                  })
                }
              >
                <option value="512">512 (256 Bins — Fast transients)</option>
                <option value="1024">1024 (512 Bins — Balanced)</option>
                <option value="2048">2048 (1024 Bins — Studio Default)</option>
                <option value="4096">4096 (2048 Bins — High bass resolution)</option>
              </select>
            </div>

            <div className="setting-row">
              <div className="slider-header-flex">
                <label>FFT SMOOTHING:</label>
                <span className="audio-readout">{settings.smoothingTimeConstant.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min="0.0"
                max="0.95"
                step="0.05"
                value={settings.smoothingTimeConstant}
                onChange={(e) =>
                  onUpdateSettings({ smoothingTimeConstant: Number(e.target.value) })
                }
                className="gold-slider"
              />
              <div className="slider-subtext">
                Lower = Snappier transient attack • Higher = Smoothed average curve
              </div>
            </div>
          </div>

          {/* Section: Sound Event Detection */}
          <div className="settings-section">
            <div className="section-label">SOUND EVENT DETECTION</div>

            <div className="setting-row">
              <div className="slider-header-flex">
                <label>DETECTION SENSITIVITY:</label>
                <span className="audio-readout">{settings.eventSensitivity} / 10</span>
              </div>
              <input
                type="range"
                min="1"
                max="10"
                step="1"
                value={settings.eventSensitivity}
                onChange={(e) =>
                  onUpdateSettings({ eventSensitivity: Number(e.target.value) })
                }
                className="gold-slider"
              />
            </div>

            <div className="setting-row">
              <div className="slider-header-flex">
                <label>EVENT COOLDOWN INTERVAL:</label>
                <span className="audio-readout">{settings.eventCooldownMs} ms</span>
              </div>
              <input
                type="range"
                min="200"
                max="2000"
                step="100"
                value={settings.eventCooldownMs}
                onChange={(e) =>
                  onUpdateSettings({ eventCooldownMs: Number(e.target.value) })
                }
                className="gold-slider"
              />
              <div className="slider-subtext">
                Prevents one single clap or impact from generating duplicate alerts.
              </div>
            </div>
          </div>

          {/* Section: Reference Calibration */}
          <div className="settings-section">
            <div className="section-label">LEVEL CALIBRATION</div>

            <div className="setting-row">
              <div className="slider-header-flex">
                <label>REFERENCE OFFSET:</label>
                <span className="audio-readout">
                  {settings.referenceLevelDb > 0
                    ? `+${settings.referenceLevelDb}`
                    : settings.referenceLevelDb}{' '}
                  dB
                </span>
              </div>
              <input
                type="range"
                min="-20"
                max="20"
                step="1"
                value={settings.referenceLevelDb}
                onChange={(e) =>
                  onUpdateSettings({ referenceLevelDb: Number(e.target.value) })
                }
                className="gold-slider"
              />
            </div>
          </div>

          {/* Section: Workspace Panel Visibility */}
          <div className="settings-section">
            <div className="section-label">MULTI-VIEW PANELS VISIBILITY</div>

            <div className="checkboxes-grid">
              {(
                [
                  { key: 'waveform', label: 'Waveform (Oscilloscope)' },
                  { key: 'spectrum', label: 'Spectrum (FFT Analyzer)' },
                  { key: 'spectrogram', label: 'Spectrogram (Waterfall)' },
                  { key: 'meter', label: 'Sound Level Meter' },
                  { key: 'patterns', label: 'Acoustic Patterns & Events' },
                  { key: 'diagnostics', label: 'Diagnostics Log' },
                ] as const
              ).map(({ key, label }) => (
                <label key={key} className="checkbox-item">
                  <input
                    type="checkbox"
                    checked={panelVisibility[key]}
                    onChange={(e) =>
                      onUpdatePanelVisibility({ [key]: e.target.checked })
                    }
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Drawer Footer Actions */}
        <div className="drawer-footer">
          <button className="mini-btn" onClick={handleResetDefaults}>
            ↺ RESET TO DEFAULTS
          </button>
          <button className="mini-btn action-btn" onClick={onClose}>
            DONE
          </button>
        </div>
      </div>
    </div>
  )
}
