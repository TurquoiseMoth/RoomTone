import { useEffect, useRef, useState, useCallback } from 'react'
import type { AudioConnectionStatus } from '../types/audio'
import {
  MAX_FREQUENCY_HZ,
  MIN_FREQUENCY_HZ,
  frequencyToNormalizedY,
  formatFrequency,
  getFrequencyTicks,
  normalizedYToFrequency,
  type FrequencyScale,
} from '../lib/scales'
import Icon from './Icon'

interface SpectrogramProps {
  analyser: AnalyserNode | null
  isListening: boolean
  status?: AudioConnectionStatus
  sampleRate: number
}

function statusText(status: AudioConnectionStatus, isFrozen: boolean): string {
  if (isFrozen) return 'FROZEN'
  switch (status) {
    case 'active':
      return 'ROLLING'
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

export default function Spectrogram({
  analyser,
  isListening,
  status = 'disconnected',
  sampleRate,
}: SpectrogramProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [isFrozen, setIsFrozen] = useState(false)
  const [historySec, setHistorySec] = useState<30 | 60 | 120>(30)
  const [frequencyScale, setFrequencyScale] = useState<FrequencyScale>('log')

  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const isFrozenRef = useRef(isFrozen)
  const historySecRef = useRef(historySec)
  const frequencyScaleRef = useRef(frequencyScale)

  useEffect(() => {
    isFrozenRef.current = isFrozen
  }, [isFrozen])

  useEffect(() => {
    historySecRef.current = historySec
  }, [historySec])

  useEffect(() => {
    frequencyScaleRef.current = frequencyScale
  }, [frequencyScale])

  const clearLayers = useCallback(() => {
    const offscreen = offscreenCanvasRef.current
    if (offscreen) {
      const offscreenContext = offscreen.getContext('2d')
      if (offscreenContext) {
        offscreenContext.fillStyle = '#070709'
        offscreenContext.fillRect(0, 0, offscreen.width, offscreen.height)
      }
    }
    const canvas = canvasRef.current
    if (canvas) {
      const context = canvas.getContext('2d')
      if (context) {
        context.fillStyle = '#070709'
        context.fillRect(0, 0, canvas.width, canvas.height)
      }
    }
  }, [])

  // A different displayed history duration starts a fresh, accurately labelled window.
  useEffect(() => {
    clearLayers()
  }, [historySec, clearLayers])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const context = canvas.getContext('2d')
    if (!context) return

    if (!offscreenCanvasRef.current) {
      offscreenCanvasRef.current = document.createElement('canvas')
    }
    const offscreen = offscreenCanvasRef.current
    const offscreenContext = offscreen.getContext('2d')
    if (!offscreenContext) return

    let animationId = 0
    let fftData = new Float32Array(analyser?.frequencyBinCount ?? 1024)
    let lastColumnAt = 0
    const columnIntervalMs = 100
    const columnsPerSecond = 1000 / columnIntervalMs

    const energyToColor = (decibels: number): string => {
      const norm = Math.max(0, Math.min(1, (decibels + 100) / 100))
      if (norm < 0.05) return '#070709'
      if (norm < 0.25) {
        const t = (norm - 0.05) / 0.2
        return `rgb(${Math.floor(25 + t * 45)}, ${Math.floor(15 + t * 25)}, ${Math.floor(5 + t * 10)})`
      }
      if (norm < 0.6) {
        const t = (norm - 0.25) / 0.35
        return `rgb(${Math.floor(70 + t * 140)}, ${Math.floor(40 + t * 110)}, ${Math.floor(15 + t * 20)})`
      }
      if (norm < 0.88) {
        const t = (norm - 0.6) / 0.28
        return `rgb(${Math.floor(210 + t * 40)}, ${Math.floor(150 + t * 80)}, ${Math.floor(35 + t * 65)})`
      }
      const t = (norm - 0.88) / 0.12
      return `rgb(255, ${Math.floor(230 + t * 25)}, ${Math.floor(100 + t * 155)})`
    }

    const render = (timestamp: number) => {
      const dpr = window.devicePixelRatio || 1
      const width = canvas.width
      const height = canvas.height

      if (offscreen.width !== width || offscreen.height !== height) {
        offscreen.width = width
        offscreen.height = height
        offscreenContext.fillStyle = '#070709'
        offscreenContext.fillRect(0, 0, width, height)
        lastColumnAt = 0
      }

      const currentBinCount = analyser?.frequencyBinCount ?? fftData.length
      if (fftData.length !== currentBinCount) {
        fftData = new Float32Array(currentBinCount)
      }

      if (
        !isFrozenRef.current &&
        analyser &&
        isListening &&
        timestamp - lastColumnAt >= columnIntervalMs
      ) {
        lastColumnAt = timestamp
        analyser.getFloatFrequencyData(fftData)

        const scrollPixels = Math.max(
          0.35,
          width / (historySecRef.current * columnsPerSecond)
        )

        offscreenContext.drawImage(
          offscreen,
          scrollPixels,
          0,
          width - scrollPixels,
          height,
          0,
          0,
          width - scrollPixels,
          height
        )

        const columnX = width - scrollPixels
        const numSlices = Math.min(420, Math.max(120, Math.floor(height / (2 * dpr))))
        const sliceHeight = height / numSlices
        const nyquist = Math.min(MAX_FREQUENCY_HZ, sampleRate / 2)
        const scale = frequencyScaleRef.current

        for (let slice = 0; slice < numSlices; slice++) {
          const normalizedY = (slice + 0.5) / numSlices
          const frequency = normalizedYToFrequency(
            normalizedY,
            MIN_FREQUENCY_HZ,
            nyquist,
            scale
          )
          const bin = Math.max(
            1,
            Math.min(fftData.length - 1, Math.round((frequency * (analyser.fftSize / 2)) / (sampleRate / 2)))
          )
          offscreenContext.fillStyle = energyToColor(fftData[bin])
          offscreenContext.fillRect(
            columnX,
            slice * sliceHeight,
            scrollPixels + 0.5,
            sliceHeight + 0.5
          )
        }
      }

      context.drawImage(offscreen, 0, 0)

      // Frequency grid uses the same mapping as the waterfall data.
      const nyquist = Math.min(MAX_FREQUENCY_HZ, sampleRate / 2)
      const scale = frequencyScaleRef.current
      const ticks = getFrequencyTicks(MIN_FREQUENCY_HZ, nyquist, scale)
      context.strokeStyle = 'rgba(212, 175, 55, 0.15)'
      context.lineWidth = 1 * dpr
      context.setLineDash([3 * dpr, 3 * dpr])
      context.fillStyle = 'rgba(212, 175, 55, 0.6)'
      context.font = `${8 * dpr}px Consolas, monospace`

      for (const tick of ticks) {
        if (!tick.major && ticks.length > 8) continue
        const normalizedY = frequencyToNormalizedY(
          tick.frequencyHz,
          MIN_FREQUENCY_HZ,
          nyquist,
          scale
        )
        const y = normalizedY * height
        context.beginPath()
        context.moveTo(0, y)
        context.lineTo(width, y)
        context.stroke()
        context.fillText(formatFrequency(tick.frequencyHz), 6 * dpr, Math.max(10 * dpr, y - 3 * dpr))
      }
      context.setLineDash([])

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

  const currentStatus = statusText(status, isFrozen)
  const statusClass = isFrozen
    ? 'text-amber'
    : status === 'active'
      ? 'text-gold'
      : status === 'error'
        ? 'text-red'
        : 'text-muted'

  return (
    <div className="analyzer-panel spectrogram-panel">
      <div className="panel-toolbar">
        <div className="panel-title">
          <Icon name="spectrogram" className="panel-icon" /> SPECTROGRAM
        </div>

        <div className="panel-actions">
          <div className="button-group">
            <span className="toolbar-label">WINDOW:</span>
            {([30, 60, 120] as const).map((duration) => (
              <button
                key={duration}
                className={`mini-btn ${historySec === duration ? 'active' : ''}`}
                onClick={() => setHistorySec(duration)}
                title={`Keep approximately the last ${duration} seconds in view`}
                aria-pressed={historySec === duration}
              >
                {duration}s
              </button>
            ))}
          </div>

          <div className="button-group">
            <button
              className={`mini-btn ${frequencyScale === 'log' ? 'active' : ''}`}
              onClick={() => setFrequencyScale('log')}
              title="Logarithmic frequency scale"
              aria-pressed={frequencyScale === 'log'}
            >
              LOG
            </button>
            <button
              className={`mini-btn ${frequencyScale === 'linear' ? 'active' : ''}`}
              onClick={() => setFrequencyScale('linear')}
              title="Linear frequency scale"
              aria-pressed={frequencyScale === 'linear'}
            >
              LIN
            </button>
          </div>

          <button
            className={`mini-btn action-btn ${isFrozen ? 'frozen' : ''}`}
            onClick={() => setIsFrozen((previous) => !previous)}
            title="Freeze rolling waterfall to inspect continuous patterns"
            aria-pressed={isFrozen}
            disabled={!analyser || !isListening}
          >
            <Icon name={isFrozen ? 'play' : 'pause'} className="btn-icon" />
            {isFrozen ? 'RESUME' : 'FREEZE'}
          </button>

          <button
            className="mini-btn action-btn"
            onClick={clearLayers}
            title="Clear spectrogram history waterfall"
          >
            <Icon name="trash" className="btn-icon" />
            CLEAR
          </button>
        </div>
      </div>

      <div className="canvas-container">
        <canvas
          ref={canvasRef}
          className="spectrogram-canvas"
          role="img"
          aria-label={`Spectrogram waterfall, ${currentStatus.toLowerCase()}, approximately ${historySec} second window, ${frequencyScale} frequency scale`}
        />

        <div className="spectrogram-legend">
          <div className="legend-label">-100 dBFS</div>
          <div className="legend-gradient" />
          <div className="legend-label">0 dBFS</div>
        </div>

        <div className="canvas-hud-overlay bottom-right">
          <span className="hud-metric">
            WINDOW: <strong className="audio-readout">~{historySec}s</strong>
          </span>
          <span className="hud-metric">
            STATUS: <strong className={statusClass}>{currentStatus}</strong>
          </span>
        </div>
      </div>

      <div className="panel-axis-footer">
        <span>PAST (~{historySec}s)</span>
        <span className="text-gold">TIME</span>
        <span>NOW</span>
      </div>
    </div>
  )
}
