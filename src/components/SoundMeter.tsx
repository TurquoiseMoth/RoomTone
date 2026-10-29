import { useEffect, useRef } from 'react'
import type { AcousticMetrics } from '../types/audio'
import Icon from './Icon'

interface SoundMeterProps {
  isListening: boolean
  isRecordingSession?: boolean
  metrics: AcousticMetrics
  referenceOffsetDb?: number
  onReferenceOffsetChange?: (offset: number) => void
}

export default function SoundMeter({
  isListening,
  isRecordingSession = false,
  metrics,
  referenceOffsetDb = 0,
  onReferenceOffsetChange,
}: SoundMeterProps) {
  const sparklineCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const levelHistoryRef = useRef<number[]>([])

  // Draw sparkline history
  useEffect(() => {
    const canvas = sparklineCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    if (isListening) {
      levelHistoryRef.current.push(metrics.rmsDbfs)
      if (levelHistoryRef.current.length > 600) {
        levelHistoryRef.current.shift()
      }
    } else {
      levelHistoryRef.current = []
    }

    const dpr = window.devicePixelRatio || 1
    const rect = canvas.getBoundingClientRect()
    const targetWidth = Math.max(1, Math.floor((rect.width || 180) * dpr))
    const targetHeight = Math.max(1, Math.floor((rect.height || 38) * dpr))
    if (canvas.width !== targetWidth) canvas.width = targetWidth
    if (canvas.height !== targetHeight) canvas.height = targetHeight

    const width = canvas.width
    const height = canvas.height
    const history = levelHistoryRef.current

    ctx.fillStyle = '#070709'
    ctx.fillRect(0, 0, width, height)

    if (history.length < 2) return

    // Draw baseline guideline
    ctx.strokeStyle = 'rgba(212, 175, 55, 0.15)'
    ctx.lineWidth = 1 * dpr
    ctx.beginPath()
    ctx.moveTo(0, height * 0.7)
    ctx.lineTo(width, height * 0.7)
    ctx.stroke()

    // Draw history trace
    ctx.beginPath()
    ctx.strokeStyle = '#D4AF37'
    ctx.lineWidth = 1.5 * dpr

    const stepX = width / (history.length - 1)
    for (let i = 0; i < history.length; i++) {
      const db = history[i]
      const norm = Math.max(0, Math.min(1, (db + 80) / 80))
      const x = i * stepX
      const y = height - norm * (height - 4 * dpr) - 2 * dpr

      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()

    // Fill under sparkline
    ctx.lineTo(width, height)
    ctx.lineTo(0, height)
    ctx.closePath()
    ctx.fillStyle = 'rgba(212, 175, 55, 0.08)'
    ctx.fill()
  }, [isListening, metrics.rmsDbfs])

  // Calculate percentage heights for vertical meter (mapping -80 dBFS to 0 dBFS)
  const rmsPercent = isListening
    ? Math.max(0, Math.min(100, ((metrics.rmsDbfs + 80) / 80) * 100))
    : 0

  const peakPercent = isListening
    ? Math.max(0, Math.min(100, ((metrics.peakDbfs + 80) / 80) * 100))
    : 0

  const noiseFloorPercent = isListening
    ? Math.max(0, Math.min(100, ((metrics.noiseFloorDbfs + 80) / 80) * 100))
    : 0

  // Signal health color class
  const healthBadgeClass =
    metrics.signalHealth === 'clipping'
      ? 'badge-clipping'
      : metrics.signalHealth === 'hot'
      ? 'badge-hot'
      : metrics.signalHealth === 'optimal'
      ? 'badge-optimal'
      : 'badge-muted'

  return (
    <div className="analyzer-panel sound-meter-panel">
      {/* Header */}
      <div className="panel-toolbar">
        <div className="panel-title">
          <Icon name="meter" className="panel-icon" /> SOUND LEVEL (dBFS)
        </div>
        <div className={`health-badge ${healthBadgeClass}`}>
          {metrics.signalHealth.toUpperCase()}
        </div>
      </div>

      <div className="meter-content-body">
        {/* Main Vertical Segmented Meter */}
        <div className="meter-vertical-column">
          <div className="meter-scale-labels">
            <span>0</span>
            <span>-6</span>
            <span>-12</span>
            <span>-24</span>
            <span>-36</span>
            <span>-48</span>
            <span>-60</span>
            <span>-80</span>
          </div>

          <div className="meter-vertical-track">
            {/* Dynamic Fill */}
            <div
              className={`meter-bar-fill ${metrics.isClipping ? 'clipping' : ''}`}
              style={{ height: `${rmsPercent.toFixed(1)}%` }}
            />

            {/* Peak Hold Cap Line */}
            <div
              className="meter-bar-peak"
              style={{ bottom: `${peakPercent.toFixed(1)}%` }}
            />

            {/* Noise Floor Marker */}
            <div
              className="meter-noise-floor-line"
              style={{ bottom: `${noiseFloorPercent.toFixed(1)}%` }}
              title={`Estimated ambient noise floor: ${metrics.noiseFloorDbfs} dBFS`}
            />
          </div>
        </div>

        {/* Readouts & Statistics */}
        <div className="meter-readouts-column">
          <div className="readout-block highlight">
            <span className="readout-label">RMS LEVEL</span>
            <span className="readout-value text-gold">
              {isListening ? `${metrics.rmsDbfs} dBFS` : 'OFF'}
            </span>
          </div>

          <div className="readout-block">
            <span className="readout-label">SAMPLE PEAK</span>
            <span className="readout-value audio-readout">
              {isListening ? `${metrics.peakDbfs} dBFS` : '--'}
            </span>
          </div>

          <div className="readout-block">
            <span className="readout-label">Leq (3s ENERGY)</span>
            <span className="readout-value audio-readout">
              {isListening ? `${metrics.leqDbfs} dBFS` : '--'}
            </span>
          </div>

          <div className="readout-block">
            <span className="readout-label">NOISE FLOOR (P10)</span>
            <span className="readout-value audio-readout">
              {isListening ? `${metrics.noiseFloorDbfs} dBFS` : '--'}
            </span>
          </div>

          {/* Session Min / Max / Avg */}
          <div className="session-stats-grid" aria-label="Recording-scoped level statistics">
            <div className="mini-stat">
              <span className="stat-name">MIN</span>
              <span className="stat-val audio-readout">
                {isRecordingSession ? `${metrics.sessionMinDbfs}` : '--'}
              </span>
            </div>
            <div className="mini-stat">
              <span className="stat-name">Leq</span>
              <span className="stat-val audio-readout">
                {isRecordingSession ? `${metrics.sessionAvgDbfs}` : '--'}
              </span>
            </div>
            <div className="mini-stat">
              <span className="stat-name">MAX</span>
              <span className="stat-val audio-readout">
                {isRecordingSession ? `${metrics.sessionMaxDbfs}` : '--'}
              </span>
            </div>
          </div>

          {/* Level History Sparkline Strip */}
          <div className="sparkline-container">
            <div className="sparkline-header">30s LEVEL HISTORY (RMS dBFS)</div>
            <canvas
              ref={sparklineCanvasRef}
              className="sparkline-canvas"
              role="img"
              aria-label={`${isListening ? metrics.rmsDbfs.toFixed(1) : 'inactive'} dBFS RMS level history`}
            />
          </div>

          {/* Reference Level Offset Slider */}
          {onReferenceOffsetChange && (
            <div className="reference-slider-box">
              <div className="ref-slider-label">
                <span>REF OFFSET</span>
                <span className="audio-readout">{referenceOffsetDb > 0 ? `+${referenceOffsetDb}` : referenceOffsetDb} dB</span>
              </div>
              <input
                type="range"
                min="-20"
                max="20"
                step="1"
                value={referenceOffsetDb}
                onChange={(e) => onReferenceOffsetChange(Number(e.target.value))}
                className="gold-slider"
                aria-label="Reference level offset in decibels"
              />
            </div>
          )}

          {/* Calibration Notice */}
          <div className="meter-disclaimer">
            <span className="disclaimer-icon">
              <Icon name="warning" size={12} />
            </span>
            <span>
              Digital relative dBFS. Sample peak is not true peak. Leq is 3 s energy-equivalent;
              P10 is the low tenth-percentile estimate. Not calibrated dB SPL.
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
