/**
 * RoomTone — Frequency Spectrum Analyzer Component
 * 
 * Features:
 * 1. Logarithmic (perceptual audio octave) and Linear scale modes
 * 2. Visual region shading: Sub-Bass, Bass, Midrange, High-Mid, Treble
 * 3. Dominant frequency readout with sub-bin precision and Western 12-TET musical note
 * 4. Prominent peak markers with Hz and dBFS badges
 * 5. Floating peak-hold line with gravity decay
 * 6. Running average spectrum overlay (ghost trace)
 * 7. Snapshot comparison mode: freeze a reference acoustic spectrum and overlay against live sound
 * 8. Frequency range zoom focus: Full (20Hz-20kHz), Bass (20Hz-500Hz), Mid (500Hz-4kHz), Treble (4k-20k)
 * 9. Interactive mouse hover crosshair with exact Hz, dBFS, and nearest note
 */

import { useEffect, useRef, useState, useCallback } from 'react'
import type { AcousticMetrics } from '../types/audio'
import { linearToDBFS, frequencyToNote } from '../lib/dsp'

interface SpectrumAnalyzerProps {
  analyser: AnalyserNode | null
  isListening: boolean
  sampleRate: number
  metrics: AcousticMetrics
  initialScale?: 'logarithmic' | 'linear'
}

type FrequencyRange = 'full' | 'bass' | 'mid' | 'treble'

export default function SpectrumAnalyzer({
  analyser,
  isListening,
  sampleRate,
  metrics,
  initialScale = 'logarithmic',
}: SpectrumAnalyzerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [scaleType, setScaleType] = useState<'logarithmic' | 'linear'>(initialScale)
  const [rangeFocus, setRangeFocus] = useState<FrequencyRange>('full')
  const [showAverage, setShowAverage] = useState(false)
  const [referenceSnapshot, setReferenceSnapshot] = useState<Uint8Array | null>(null)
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

  const captureSnapshot = useCallback(() => {
    if (analyser && isListening) {
      const snap = new Uint8Array(analyser.frequencyBinCount)
      analyser.getByteFrequencyData(snap)
      setReferenceSnapshot(snap)
    }
  }, [analyser, isListening])

  const clearSnapshot = useCallback(() => {
    setReferenceSnapshot(null)
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let animationId: number
    let binCount = analyser ? analyser.frequencyBinCount : 1024
    let fftData = new Uint8Array(binCount)
    let peakHoldData = new Float32Array(binCount)
    let peakVelocities = new Float32Array(binCount)
    let averageAccumulator = new Float32Array(binCount)
    let avgCount = 0

    function render() {
      if (!canvas || !ctx) return

      const activeFftSize = analyser ? analyser.fftSize : 2048
      const currentBinCount = analyser ? analyser.frequencyBinCount : activeFftSize / 2

      if (fftData.length !== currentBinCount) {
        binCount = currentBinCount
        fftData = new Uint8Array(currentBinCount)
        peakHoldData = new Float32Array(currentBinCount)
        peakVelocities = new Float32Array(currentBinCount)
        averageAccumulator = new Float32Array(currentBinCount)
      }

      const dpr = window.devicePixelRatio || 1
      const width = canvas.width
      const height = canvas.height

      // 1. Clear background
      ctx.fillStyle = '#070709'
      ctx.fillRect(0, 0, width, height)

      if (analyser && isListening) {
        analyser.getByteFrequencyData(fftData)
      } else {
        fftData.fill(0)
      }

      // Update running average
      if (showAverageRef.current && isListening) {
        avgCount = Math.min(100, avgCount + 1)
        for (let i = 0; i < binCount; i++) {
          averageAccumulator[i] += (fftData[i] - averageAccumulator[i]) / Math.min(avgCount, 25)
        }
      }

      // Determine frequency bounds based on focus range
      let minFreqHz = 20
      let maxFreqHz = Math.min(22050, sampleRate / 2)

      if (rangeFocusRef.current === 'bass') {
        minFreqHz = 20
        maxFreqHz = 500
      } else if (rangeFocusRef.current === 'mid') {
        minFreqHz = 300
        maxFreqHz = 4000
      } else if (rangeFocusRef.current === 'treble') {
        minFreqHz = 3000
        maxFreqHz = 20000
      }

      const minBin = Math.max(1, Math.floor((minFreqHz * activeFftSize) / sampleRate))
      const maxBin = Math.min(binCount - 1, Math.floor((maxFreqHz * activeFftSize) / sampleRate))

      // Helper to map frequency to X coordinate
      function freqToX(freq: number): number {
        if (scaleTypeRef.current === 'linear') {
          return ((freq - minFreqHz) / (maxFreqHz - minFreqHz)) * width
        } else {
          // Logarithmic mapping: x = log(f / fMin) / log(fMax / fMin)
          const norm = Math.log(freq / minFreqHz) / Math.log(maxFreqHz / minFreqHz)
          return Math.max(0, Math.min(width, norm * width))
        }
      }

      // 2. Draw Acoustic Region Shading (Sub-bass, Bass, Mid, Treble)
      const regions = [
        { name: 'SUB-BASS', min: 20, max: 60, color: 'rgba(212, 175, 55, 0.03)' },
        { name: 'BASS', min: 60, max: 250, color: 'rgba(212, 175, 55, 0.05)' },
        { name: 'LOW-MID', min: 250, max: 500, color: 'rgba(212, 175, 55, 0.03)' },
        { name: 'MIDRANGE', min: 500, max: 2000, color: 'rgba(212, 175, 55, 0.05)' },
        { name: 'HIGH-MID', min: 2000, max: 4000, color: 'rgba(212, 175, 55, 0.03)' },
        { name: 'TREBLE', min: 4000, max: 20000, color: 'rgba(212, 175, 55, 0.05)' },
      ]

      regions.forEach((reg) => {
        if (reg.max > minFreqHz && reg.min < maxFreqHz) {
          const x1 = Math.max(0, freqToX(Math.max(reg.min, minFreqHz)))
          const x2 = Math.min(width, freqToX(Math.min(reg.max, maxFreqHz)))
          if (x2 > x1) {
            ctx.fillStyle = reg.color
            ctx.fillRect(x1, 0, x2 - x1, height)

            // Region label at top
            ctx.fillStyle = 'rgba(212, 175, 55, 0.25)'
            ctx.font = `${8 * dpr}px Bahnschrift, system-ui`
            ctx.fillText(reg.name, x1 + 4 * dpr, 14 * dpr)
          }
        }
      })

      // 3. Draw Frequency Grid Lines & Scale Markings
      const gridFrequencies = [
        30, 60, 100, 200, 500, 1000, 2000, 5000, 10000, 16000,
      ]

      ctx.strokeStyle = 'rgba(212, 175, 55, 0.1)'
      ctx.lineWidth = 1 * dpr
      ctx.fillStyle = 'rgba(212, 175, 55, 0.5)'
      ctx.font = `${9 * dpr}px Consolas, monospace`

      gridFrequencies.forEach((f) => {
        if (f >= minFreqHz && f <= maxFreqHz) {
          const x = freqToX(f)
          ctx.beginPath()
          ctx.moveTo(x, 0)
          ctx.lineTo(x, height)
          ctx.stroke()

          const label = f >= 1000 ? `${f / 1000}k` : `${f}`
          ctx.fillText(label, x + 3 * dpr, height - 6 * dpr)
        }
      })

      // 4. Draw dBFS Horizontal Grid Lines
      const dbMarks = [-12, -24, -36, -48, -60]
      dbMarks.forEach((db) => {
        const normDb = (db + 80) / 80 // -80 to 0 dBFS mapping
        const y = height - normDb * height
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.08)'
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(width, y)
        ctx.stroke()

        ctx.fillStyle = 'rgba(212, 175, 55, 0.35)'
        ctx.fillText(`${db}dB`, 4 * dpr, y - 2 * dpr)
      })

      // 5. Draw Snapshot Ghost Reference Curve if captured
      if (referenceSnapshotRef.current) {
        const snap = referenceSnapshotRef.current
        ctx.beginPath()
        ctx.strokeStyle = 'rgba(120, 170, 255, 0.6)'
        ctx.setLineDash([3 * dpr, 3 * dpr])
        ctx.lineWidth = 1.5 * dpr

        for (let b = minBin; b <= maxBin; b++) {
          const freq = (b * sampleRate) / analyser!.fftSize
          const x = freqToX(freq)
          const mag = snap[b] / 255
          const y = height - mag * height * 0.9

          if (b === minBin) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
        ctx.setLineDash([]) // Reset dash
      }

      // 6. Draw Running Average Spectrum Curve if enabled
      if (showAverageRef.current && isListening) {
        ctx.beginPath()
        ctx.strokeStyle = 'rgba(255, 200, 100, 0.45)'
        ctx.lineWidth = 1.5 * dpr

        for (let b = minBin; b <= maxBin; b++) {
          const freq = (b * sampleRate) / analyser!.fftSize
          const x = freqToX(freq)
          const mag = averageAccumulator[b] / 255
          const y = height - mag * height * 0.9

          if (b === minBin) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.stroke()
      }

      // 7. Draw Live Spectrum Bars with Gold Gradient & Floating Peak Caps
      const grad = ctx.createLinearGradient(0, height, 0, 0)
      grad.addColorStop(0, '#2d1e03')
      grad.addColorStop(0.3, '#735211')
      grad.addColorStop(0.7, '#D4AF37')
      grad.addColorStop(1, '#FFF5C2')

      ctx.fillStyle = grad
      ctx.shadowColor = 'rgba(212, 175, 55, 0.3)'
      ctx.shadowBlur = 6 * dpr

      const barStep = Math.max(1, Math.floor((maxBin - minBin) / (width / (4 * dpr))))

      for (let b = minBin; b <= maxBin; b += barStep) {
        const freq = (b * sampleRate) / analyser!.fftSize
        const nextFreq = ((b + barStep) * sampleRate) / analyser!.fftSize
        const x = freqToX(freq)
        const nextX = freqToX(nextFreq)
        const barW = Math.max(2 * dpr, nextX - x - 1 * dpr)

        let sumEnergy = 0
        let c = 0
        for (let k = b; k < b + barStep && k < binCount; k++) {
          sumEnergy += fftData[k]
          c++
        }
        const energy = c > 0 ? sumEnergy / c : 0
        const barH = (energy / 255) * height * 0.9
        const y = height - barH

        // Draw bar
        ctx.fillRect(x, y, barW, barH)

        // Physics Peak Hold
        if (barH >= peakHoldData[b]) {
          peakHoldData[b] = barH
          peakVelocities[b] = 0
        } else {
          peakVelocities[b] += 0.3 * dpr // Gravity
          peakHoldData[b] = Math.max(0, peakHoldData[b] - peakVelocities[b])
        }

        // Draw Peak Cap Line
        const capY = height - peakHoldData[b] - 1 * dpr
        if (capY < height - 4 * dpr) {
          ctx.fillStyle = '#FFFFFF'
          ctx.fillRect(x, capY, barW, 2 * dpr)
          ctx.fillStyle = grad // Restore gradient
        }
      }
      ctx.shadowBlur = 0

      // 8. Draw Top Peak Tags
      if (metrics.topPeaks.length > 0 && isListening) {
        ctx.font = `${8 * dpr}px Consolas, monospace`
        metrics.topPeaks.forEach((pk) => {
          if (pk.frequencyHz >= minFreqHz && pk.frequencyHz <= maxFreqHz) {
            const x = freqToX(pk.frequencyHz)
            const y = height - ((pk.magnitudeDb + 80) / 80) * height * 0.9

            ctx.fillStyle = '#FFF5C2'
            ctx.beginPath()
            ctx.arc(x, y, 3 * dpr, 0, Math.PI * 2)
            ctx.fill()

            // Tag label
            ctx.fillStyle = 'rgba(7, 7, 9, 0.85)'
            ctx.fillRect(x - 24 * dpr, y - 18 * dpr, 48 * dpr, 14 * dpr)
            ctx.strokeStyle = '#D4AF37'
            ctx.strokeRect(x - 24 * dpr, y - 18 * dpr, 48 * dpr, 14 * dpr)

            ctx.fillStyle = '#D4AF37'
            ctx.fillText(`${Math.round(pk.frequencyHz)}Hz`, x - 20 * dpr, y - 8 * dpr)
          }
        })
      }

      animationId = requestAnimationFrame(render)
    }

    function handleResize() {
      if (!canvas) return
      const rect = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      canvas.width = Math.floor(rect.width * dpr)
      canvas.height = Math.floor(rect.height * dpr)
    }

    handleResize()
    const resizeObserver = new ResizeObserver(handleResize)
    resizeObserver.observe(canvas)

    render()

    return () => {
      cancelAnimationFrame(animationId)
      resizeObserver.disconnect()
    }
  }, [analyser, isListening, sampleRate, metrics])

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas || !analyser) return
    const rect = canvas.getBoundingClientRect()
    const mouseX = e.clientX - rect.left
    const mouseY = e.clientY - rect.top

    let minFreqHz = 20
    let maxFreqHz = Math.min(22050, sampleRate / 2)
    if (rangeFocus === 'bass') {
      minFreqHz = 20
      maxFreqHz = 500
    } else if (rangeFocus === 'mid') {
      minFreqHz = 300
      maxFreqHz = 4000
    } else if (rangeFocus === 'treble') {
      minFreqHz = 3000
      maxFreqHz = 20000
    }

    const normX = Math.max(0, Math.min(1, mouseX / rect.width))
    let freqHz: number
    if (scaleType === 'linear') {
      freqHz = minFreqHz + normX * (maxFreqHz - minFreqHz)
    } else {
      freqHz = minFreqHz * Math.pow(maxFreqHz / minFreqHz, normX)
    }

    const normY = Math.max(0, Math.min(1, 1 - mouseY / rect.height))
    const dbfs = linearToDBFS(normY)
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

  const handleMouseLeave = () => {
    setHoverData(null)
  }

  return (
    <div className="analyzer-panel spectrum-panel">
      {/* Panel Toolbar */}
      <div className="panel-toolbar">
        <div className="panel-title">
          <span className="panel-icon">📊</span> FFT SPECTRUM ANALYZER
        </div>

        <div className="panel-actions">
          {/* Frequency Scale Toggle */}
          <div className="button-group">
            <span className="toolbar-label">SCALE:</span>
            <button
              className={`mini-btn ${scaleType === 'logarithmic' ? 'active' : ''}`}
              onClick={() => setScaleType('logarithmic')}
              title="Perceptual logarithmic scale (octave-spaced)"
            >
              LOG
            </button>
            <button
              className={`mini-btn ${scaleType === 'linear' ? 'active' : ''}`}
              onClick={() => setScaleType('linear')}
              title="Linear frequency distribution"
            >
              LIN
            </button>
          </div>

          {/* Range Focus Focus */}
          <div className="button-group">
            <span className="toolbar-label">FOCUS:</span>
            {(['full', 'bass', 'mid', 'treble'] as const).map((r) => (
              <button
                key={r}
                className={`mini-btn ${rangeFocus === r ? 'active' : ''}`}
                onClick={() => setRangeFocus(r)}
                title={`Focus spectrum on ${r.toUpperCase()} range`}
              >
                {r.toUpperCase()}
              </button>
            ))}
          </div>

          {/* Average Overlay Toggle */}
          <button
            className={`mini-btn action-btn ${showAverage ? 'active' : ''}`}
            onClick={() => setShowAverage(!showAverage)}
            title="Display running average spectrum ghost curve"
          >
            AVG TRACE
          </button>

          {/* Reference Snapshot Compare */}
          {referenceSnapshot ? (
            <button
              className="mini-btn action-btn frozen"
              onClick={clearSnapshot}
              title="Clear captured reference spectrum snapshot"
            >
              CLEAR SNAPSHOT
            </button>
          ) : (
            <button
              className="mini-btn action-btn"
              onClick={captureSnapshot}
              title="Capture current spectrum as reference ghost snapshot"
            >
              📸 SNAPSHOT
            </button>
          )}
        </div>
      </div>

      {/* Main Canvas Viewport */}
      <div className="canvas-container">
        <canvas
          ref={canvasRef}
          className="spectrum-canvas"
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
        />

        {/* Prominent Dominant Frequency HUD */}
        <div className="canvas-hud-overlay top-left">
          <span className="hud-metric">
            DOMINANT:{' '}
            <strong className="text-gold audio-readout">
              {metrics.dominant
                ? `${metrics.dominant.frequencyHz} Hz • ${metrics.dominant.noteName} (${metrics.dominant.magnitudeDb.toFixed(1)} dBFS)`
                : 'Searching...'}
            </strong>
          </span>
          <span className="hud-metric">
            CENTROID: <strong className="audio-readout">{metrics.spectralCentroidHz} Hz</strong>
          </span>
          {metrics.stableHumHz && (
            <span className="hud-badge text-amber">
              ⚡ HUM DETECTED: {metrics.stableHumHz} Hz
            </span>
          )}
        </div>

        {/* Hover Crosshair Tooltip */}
        {hoverData && (
          <div
            className="canvas-tooltip"
            style={{
              left: hoverData.x + 12,
              top: Math.max(10, hoverData.y - 50),
            }}
          >
            <div>FREQ: <strong className="audio-readout">{hoverData.freqHz} Hz</strong></div>
            <div>LEVEL: <span className="audio-readout">{hoverData.dbfs} dBFS</span></div>
            <div>NOTE: <span className="text-gold">{hoverData.note}</span></div>
          </div>
        )}
      </div>

      {/* Axis Scale Markings */}
      <div className="panel-axis-footer">
        <span>20 Hz</span>
        <span>100 Hz</span>
        <span>500 Hz</span>
        <span>1 kHz</span>
        <span>5 kHz</span>
        <span>10 kHz</span>
        <span>20 kHz</span>
      </div>
    </div>
  )
}
