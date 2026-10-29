import { useEffect, useRef, useState, useCallback } from 'react'
import type { AcousticMetrics, AudioConnectionStatus } from '../types/audio'
import { frequencyToNote, clamp } from '../lib/dsp'
import {
  DB_TICKS,
  MAX_DECIBEL,
  MIN_DECIBEL,
  decibelToY,
  formatFrequency,
  frequencyToX,
  getFrequencyTicks,
  yToDecibel,
  xToFrequency,
  type FrequencyScale,
} from '../lib/scales'
import Icon from './Icon'

interface SpectrumAnalyzerProps {
  analyser: AnalyserNode | null
  isListening: boolean
  status?: AudioConnectionStatus
  sampleRate: number
  metrics: AcousticMetrics
}

type FrequencyRange = 'full' | 'bass' | 'mid' | 'treble'

interface ReferenceSnapshot {
  data: Float32Array
  fftSize: number
  sampleRate: number
  capturedAt: number
}

function getFrequencyBounds(
  range: FrequencyRange,
  sampleRate: number
): { minHz: number; maxHz: number } {
  const nyquist = sampleRate / 2
  if (range === 'bass') return { minHz: 20, maxHz: Math.min(500, nyquist) }
  if (range === 'mid') return { minHz: 300, maxHz: Math.min(4000, nyquist) }
  if (range === 'treble') return { minHz: 3000, maxHz: Math.min(20000, nyquist) }
  return { minHz: 20, maxHz: Math.min(20000, nyquist) }
}

function statusText(status: AudioConnectionStatus): string {
  switch (status) {
    case 'active':
      return 'LIVE'
    case 'paused':
      return 'PAUSED'
    case 'requesting':
    case 'connecting':
      return 'CONNECTING'
    case 'error':
      return 'ERROR'
    default:
      return 'OFFLINE'
  }
}

export default function SpectrumAnalyzer({
  analyser,
  isListening,
  status = 'disconnected',
  sampleRate,
  metrics,
}: SpectrumAnalyzerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [scaleType, setScaleType] = useState<'logarithmic' | 'linear'>('logarithmic')
  const [rangeFocus, setRangeFocus] = useState<FrequencyRange>('full')
  const [showAverage, setShowAverage] = useState(false)
  const [referenceSnapshot, setReferenceSnapshot] = useState<ReferenceSnapshot | null>(null)
  const [hoverData, setHoverData] = useState<{
    freqHz: number
    dbfs: number
    note: string
    x: number
    y: number
  } | null>(null)

  const scaleTypeRef = useRef(scaleType)
  const rangeFocusRef = useRef(rangeFocus)
  const showAverageRef = useRef(showAverage)
  const referenceSnapshotRef = useRef(referenceSnapshot)
  const metricsRef = useRef(metrics)

  useEffect(() => {
    scaleTypeRef.current = scaleType
  }, [scaleType])

  useEffect(() => {
    rangeFocusRef.current = rangeFocus
  }, [rangeFocus])

  useEffect(() => {
    showAverageRef.current = showAverage
  }, [showAverage])

  useEffect(() => {
    referenceSnapshotRef.current = referenceSnapshot
  }, [referenceSnapshot])

  useEffect(() => {
    metricsRef.current = metrics
  }, [metrics])

  const captureSnapshot = useCallback(() => {
    if (!analyser || !isListening) return
    const snap = new Float32Array(analyser.frequencyBinCount)
    analyser.getFloatFrequencyData(snap)
    setReferenceSnapshot({
      data: snap,
      fftSize: analyser.fftSize,
      sampleRate,
      capturedAt: Date.now(),
    })
  }, [analyser, isListening, sampleRate])

  const frequencyScale: FrequencyScale = scaleType === 'linear' ? 'linear' : 'log'
  const bounds = getFrequencyBounds(rangeFocus, sampleRate)
  const allAxisTicks = getFrequencyTicks(bounds.minHz, bounds.maxHz, frequencyScale)
  const axisStep = Math.max(1, Math.ceil(allAxisTicks.length / 7))
  const axisTicks = allAxisTicks.filter((_, index) => index % axisStep === 0).slice(0, 7)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let animationId = 0
    let fftData = new Float32Array(analyser?.frequencyBinCount ?? 1024)
    let peakHoldData = new Float32Array(fftData.length)
    let peakVelocities = new Float32Array(fftData.length)
    let averagePower = new Float32Array(fftData.length)
    let averageCount = 0

    const render = () => {
      const activeFftSize = analyser?.fftSize ?? 2048
      const currentBinCount = analyser?.frequencyBinCount ?? activeFftSize / 2

      if (fftData.length !== currentBinCount) {
        fftData = new Float32Array(currentBinCount)
        peakHoldData = new Float32Array(currentBinCount)
        peakVelocities = new Float32Array(currentBinCount)
        averagePower = new Float32Array(currentBinCount)
        averageCount = 0
      }

      if (analyser && isListening) {
        analyser.getFloatFrequencyData(fftData)
      } else if (!analyser) {
        fftData.fill(MIN_DECIBEL)
      }

      const dpr = window.devicePixelRatio || 1
      const width = canvas.width
      const height = canvas.height
      const minHz = rangeFocusRef.current === 'bass' ? 20 : rangeFocusRef.current === 'mid' ? 300 : rangeFocusRef.current === 'treble' ? 3000 : 20
      const maxHz = Math.min(
        rangeFocusRef.current === 'bass'
          ? 500
          : rangeFocusRef.current === 'mid'
            ? 4000
            : rangeFocusRef.current === 'treble'
              ? 20000
              : 20000,
        sampleRate / 2
      )
      const scale: FrequencyScale = scaleTypeRef.current === 'linear' ? 'linear' : 'log'

      ctx.fillStyle = '#070709'
      ctx.fillRect(0, 0, width, height)

      // Acoustic regions.
      const regions = [
        { name: 'SUB-BASS', min: 20, max: 60 },
        { name: 'BASS', min: 60, max: 250 },
        { name: 'LOW-MID', min: 250, max: 500 },
        { name: 'MIDRANGE', min: 500, max: 2000 },
        { name: 'HIGH-MID', min: 2000, max: 4000 },
        { name: 'TREBLE', min: 4000, max: 20000 },
      ]

      regions.forEach((region, index) => {
        if (region.max <= minHz || region.min >= maxHz) return
        const x1 = Math.max(0, frequencyToX(Math.max(region.min, minHz), width, minHz, maxHz, scale))
        const x2 = Math.min(width, frequencyToX(Math.min(region.max, maxHz), width, minHz, maxHz, scale))
        if (x2 <= x1) return

        ctx.fillStyle = index % 2 === 0 ? 'rgba(212, 175, 55, 0.035)' : 'rgba(212, 175, 55, 0.055)'
        ctx.fillRect(x1, 0, x2 - x1, height)

        if (x2 - x1 > 54 * dpr) {
          ctx.fillStyle = 'rgba(212, 175, 55, 0.25)'
          ctx.font = `${8 * dpr}px Bahnschrift, system-ui`
          ctx.fillText(region.name, x1 + 4 * dpr, 14 * dpr)
        }
      })

      // Frequency grid and labels.
      const ticks = getFrequencyTicks(minHz, maxHz, scale)
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.1)'
      ctx.lineWidth = 1 * dpr
      ctx.fillStyle = 'rgba(212, 175, 55, 0.5)'
      ctx.font = `${9 * dpr}px Consolas, monospace`

      for (const tick of ticks) {
        const x = frequencyToX(tick.frequencyHz, width, minHz, maxHz, scale)
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, height)
        ctx.stroke()
        if (tick.major || width > 700 * dpr) {
          ctx.fillText(formatFrequency(tick.frequencyHz), x + 3 * dpr, height - 6 * dpr)
        }
      }

      // Decibel grid using the same -100..0 dBFS scale as the plotted data.
      ctx.font = `${9 * dpr}px Consolas, monospace`
      for (const decibels of DB_TICKS) {
        const y = decibelToY(decibels, height, MIN_DECIBEL, MAX_DECIBEL)
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.08)'
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(width, y)
        ctx.stroke()

        ctx.fillStyle = 'rgba(212, 175, 55, 0.35)'
        ctx.fillText(`${decibels} dB`, 4 * dpr, y - 2 * dpr)
      }

      // Average trace (energy average, not arithmetic dB average).
      if (showAverageRef.current && isListening) {
        averageCount = Math.min(100, averageCount + 1)
        for (let bin = 0; bin < fftData.length; bin++) {
          const power = 10 ** (clamp(fftData[bin], MIN_DECIBEL, MAX_DECIBEL) / 10)
          averagePower[bin] += (power - averagePower[bin]) / Math.min(averageCount, 25)
        }

        ctx.beginPath()
        ctx.strokeStyle = 'rgba(255, 200, 100, 0.5)'
        ctx.lineWidth = 1.5 * dpr
        let started = false
        for (let bin = 1; bin < fftData.length; bin++) {
          const frequency = (bin * sampleRate) / activeFftSize
          if (frequency < minHz || frequency > maxHz) continue
          const decibels = 10 * Math.log10(Math.max(1e-10, averagePower[bin]))
          const x = frequencyToX(frequency, width, minHz, maxHz, scale)
          const y = decibelToY(decibels, height, MIN_DECIBEL, MAX_DECIBEL)
          if (!started) {
            ctx.moveTo(x, y)
            started = true
          } else {
            ctx.lineTo(x, y)
          }
        }
        ctx.stroke()
      }

      // Reference snapshot is stored in dBFS and mapped by physical frequency.
      const snapshot = referenceSnapshotRef.current
      if (snapshot) {
        ctx.beginPath()
        ctx.strokeStyle = 'rgba(120, 170, 255, 0.65)'
        ctx.setLineDash([3 * dpr, 3 * dpr])
        ctx.lineWidth = 1.5 * dpr
        let started = false

        for (let bin = 1; bin < snapshot.data.length; bin++) {
          const frequency = (bin * snapshot.sampleRate) / snapshot.fftSize
          if (frequency < minHz || frequency > maxHz) continue
          const x = frequencyToX(frequency, width, minHz, maxHz, scale)
          const y = decibelToY(snapshot.data[bin], height, MIN_DECIBEL, MAX_DECIBEL)
          if (!started) {
            ctx.moveTo(x, y)
            started = true
          } else {
            ctx.lineTo(x, y)
          }
        }
        ctx.stroke()
        ctx.setLineDash([])
      }

      // Live spectrum bars with peak caps.
      const gradient = ctx.createLinearGradient(0, height, 0, 0)
      gradient.addColorStop(0, '#2d1e03')
      gradient.addColorStop(0.3, '#735211')
      gradient.addColorStop(0.7, '#D4AF37')
      gradient.addColorStop(1, '#FFF5C2')

      ctx.fillStyle = gradient
      ctx.shadowColor = 'rgba(212, 175, 55, 0.3)'
      ctx.shadowBlur = 6 * dpr

      const targetBars = Math.max(24, Math.floor(width / (4 * dpr)))
      const barStep = Math.max(1, Math.floor(fftData.length / targetBars))

      for (let bin = 1; bin < fftData.length; bin += barStep) {
        const frequency = (bin * sampleRate) / activeFftSize
        if (frequency < minHz || frequency > maxHz) continue
        const nextFrequency = ((bin + barStep) * sampleRate) / activeFftSize
        const x = frequencyToX(frequency, width, minHz, maxHz, scale)
        const nextX = frequencyToX(nextFrequency, width, minHz, maxHz, scale)
        const barWidth = Math.max(2 * dpr, nextX - x - 1 * dpr)

        let sumPower = 0
        let count = 0
        for (let index = bin; index < bin + barStep && index < fftData.length; index++) {
          sumPower += 10 ** (clamp(fftData[index], MIN_DECIBEL, MAX_DECIBEL) / 10)
          count++
        }
        const meanPower = count > 0 ? sumPower / count : 0
        const decibels = meanPower > 0 ? 10 * Math.log10(meanPower) : MIN_DECIBEL
        const y = decibelToY(decibels, height, MIN_DECIBEL, MAX_DECIBEL)
        const barHeight = height - y

        ctx.fillRect(x, y, barWidth, barHeight)

        if (barHeight >= peakHoldData[bin]) {
          peakHoldData[bin] = barHeight
          peakVelocities[bin] = 0
        } else {
          peakVelocities[bin] += 0.3 * dpr
          peakHoldData[bin] = Math.max(0, peakHoldData[bin] - peakVelocities[bin])
        }

        const capY = height - peakHoldData[bin] - 1 * dpr
        if (capY < height - 4 * dpr) {
          ctx.fillStyle = '#FFFFFF'
          ctx.fillRect(x, capY, barWidth, 2 * dpr)
          ctx.fillStyle = gradient
        }
      }
      ctx.shadowBlur = 0

      // Dominant peak tags.
      if (isListening) {
        ctx.font = `${8 * dpr}px Consolas, monospace`
        for (const peak of metricsRef.current.topPeaks) {
          if (peak.frequencyHz < minHz || peak.frequencyHz > maxHz) continue
          const x = frequencyToX(peak.frequencyHz, width, minHz, maxHz, scale)
          const y = decibelToY(peak.magnitudeDb, height, MIN_DECIBEL, MAX_DECIBEL)

          ctx.fillStyle = '#FFF5C2'
          ctx.beginPath()
          ctx.arc(x, y, 3 * dpr, 0, Math.PI * 2)
          ctx.fill()

          const label = `${Math.round(peak.frequencyHz)} Hz`
          ctx.fillStyle = 'rgba(7, 7, 9, 0.85)'
          ctx.fillRect(x - 27 * dpr, y - 18 * dpr, 54 * dpr, 14 * dpr)
          ctx.strokeStyle = '#D4AF37'
          ctx.strokeRect(x - 27 * dpr, y - 18 * dpr, 54 * dpr, 14 * dpr)
          ctx.fillStyle = '#D4AF37'
          ctx.fillText(label, x - 24 * dpr, y - 8 * dpr)
        }
      }

      animationId = requestAnimationFrame(render)
    }

    const handleResize = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      const targetWidth = Math.max(1, Math.floor(rect.width * dpr))
      const targetHeight = Math.max(1, Math.floor(rect.height * dpr))
      if (canvas.width !== targetWidth) canvas.width = targetWidth
      if (canvas.height !== targetHeight) canvas.height = targetHeight
    }

    handleResize()
    const resizeObserver = new ResizeObserver(handleResize)
    resizeObserver.observe(canvas)

    animationId = requestAnimationFrame(render)

    return () => {
      cancelAnimationFrame(animationId)
      resizeObserver.disconnect()
    }
  }, [analyser, isListening, sampleRate])

  const handleMouseMove = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const mouseX = event.clientX - rect.left
    const mouseY = event.clientY - rect.top
    const bounds = getFrequencyBounds(rangeFocus, sampleRate)

    const normalizedX = Math.max(0, Math.min(1, mouseX / Math.max(1, rect.width)))
    const freqHz = xToFrequency(
      normalizedX * rect.width,
      Math.max(1, rect.width),
      bounds.minHz,
      bounds.maxHz,
      frequencyScale
    )
    const dbfs = yToDecibel(mouseY, Math.max(1, rect.height), MIN_DECIBEL, MAX_DECIBEL)
    const { noteName, centsOffset } = frequencyToNote(freqHz)
    const centsSign = centsOffset >= 0 ? `+${centsOffset}` : `${centsOffset}`

    setHoverData({
      freqHz: Math.round(freqHz * 10) / 10,
      dbfs: Math.round(dbfs * 10) / 10,
      note: `${noteName} (${centsSign}c)`,
      x: mouseX,
      y: mouseY,
    })
  }

  const currentStatus = statusText(status)

  return (
    <div className="analyzer-panel spectrum-panel">
      <div className="panel-toolbar spectrum-toolbar">
        <div className="panel-title">
          <Icon name="spectrum" className="panel-icon" /> FFT SPECTRUM
        </div>

        <div className="panel-actions spectrum-actions">
          <div className="button-group">
            <span className="toolbar-label">SCALE:</span>
            <button
              className={`mini-btn ${scaleType === 'logarithmic' ? 'active' : ''}`}
              onClick={() => setScaleType('logarithmic')}
              title="Perceptual logarithmic scale (octave-spaced)"
              aria-pressed={scaleType === 'logarithmic'}
            >
              LOG
            </button>
            <button
              className={`mini-btn ${scaleType === 'linear' ? 'active' : ''}`}
              onClick={() => setScaleType('linear')}
              title="Linear frequency distribution"
              aria-pressed={scaleType === 'linear'}
            >
              LIN
            </button>
          </div>

          <div className="button-group">
            <span className="toolbar-label">FOCUS:</span>
            {(['full', 'bass', 'mid', 'treble'] as const).map((range) => (
              <button
                key={range}
                className={`mini-btn ${rangeFocus === range ? 'active' : ''}`}
                onClick={() => setRangeFocus(range)}
                title={`Focus spectrum on ${range.toUpperCase()} range`}
                aria-pressed={rangeFocus === range}
              >
                {range.toUpperCase()}
              </button>
            ))}
          </div>

          <button
            className={`mini-btn action-btn ${showAverage ? 'active' : ''}`}
            onClick={() => setShowAverage(!showAverage)}
            title="Display running energy-average spectrum trace"
            aria-pressed={showAverage}
          >
            AVG TRACE
          </button>

          {referenceSnapshot ? (
            <button
              className="mini-btn action-btn frozen"
              onClick={() => setReferenceSnapshot(null)}
              title="Clear captured reference spectrum snapshot"
            >
              CLEAR SNAPSHOT
            </button>
          ) : (
            <button
              className="mini-btn action-btn"
              onClick={captureSnapshot}
              title="Capture current spectrum as reference ghost snapshot"
              disabled={!analyser || !isListening}
            >
              <Icon name="snapshot" className="btn-icon" />
              SNAPSHOT
            </button>
          )}
        </div>
      </div>

      <div className="canvas-container">
        <canvas
          ref={canvasRef}
          className="spectrum-canvas"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverData(null)}
          role="img"
          aria-label={`FFT spectrum, ${currentStatus.toLowerCase()}, dominant ${metrics.dominant ? `${metrics.dominant.frequencyHz} hertz` : 'none'}, spectral centroid ${metrics.spectralCentroidHz} hertz`}
        />

        <div className="canvas-hud-overlay top-left">
          <span className="hud-metric">
            DOMINANT:{' '}
            <strong className="text-gold audio-readout">
              {metrics.dominant
                ? `${metrics.dominant.frequencyHz} Hz • ${metrics.dominant.noteName} (${metrics.dominant.magnitudeDb.toFixed(1)} dBFS)`
                : isListening
                  ? 'No stable peak'
                  : currentStatus}
            </strong>
          </span>
          <span className="hud-metric">
            CENTROID: <strong className="audio-readout">{metrics.spectralCentroidHz} Hz</strong>
          </span>
          {metrics.stableHumHz && isListening && (
            <span className="hud-badge text-amber">
              <Icon name="bolt" className="inline-icon" /> POSSIBLE HUM: {metrics.stableHumHz} Hz
            </span>
          )}
          {status !== 'active' && (
            <span className={`hud-badge status-${status}`}>{currentStatus}</span>
          )}
          {referenceSnapshot && (
            <span className="hud-badge text-blue">
              SNAPSHOT {new Date(referenceSnapshot.capturedAt).toLocaleTimeString()}
            </span>
          )}
        </div>

        {hoverData && (
          <div
            className="canvas-tooltip"
            style={{
              left: hoverData.x + 12,
              top: Math.max(10, hoverData.y - 50),
            }}
          >
            <div>
              FREQ: <strong className="audio-readout">{hoverData.freqHz} Hz</strong>
            </div>
            <div>
              LEVEL: <span className="audio-readout">{hoverData.dbfs} dBFS</span>
            </div>
            <div>
              NOTE: <span className="text-gold">{hoverData.note}</span>
            </div>
          </div>
        )}
      </div>

      <div className="panel-axis-footer" aria-hidden="true">
        {axisTicks.map((tick) => (
          <span key={tick.frequencyHz}>{formatFrequency(tick.frequencyHz)} Hz</span>
        ))}
      </div>
    </div>
  )
}
