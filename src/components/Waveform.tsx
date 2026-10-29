import { useEffect, useRef, useState, useCallback } from 'react'
import type { AudioConnectionStatus, SoundEvent } from '../types/audio'
import Icon from './Icon'

interface WaveformProps {
  analyser: AnalyserNode | null
  isListening: boolean
  status?: AudioConnectionStatus
  events?: SoundEvent[]
  sampleRate?: number
}

export default function Waveform({
  analyser,
  isListening,
  status = 'disconnected',
  events = [],
  sampleRate = 48000,
}: WaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [isFrozen, setIsFrozen] = useState(false)
  const [scaleMode, setScaleMode] = useState<'auto' | 1 | 2 | 5 | 10>('auto')
  const [hoverInfo, setHoverInfo] = useState<{
    ms: number
    amplitude: number
    x: number
    y: number
  } | null>(null)
  const [peakDisplay, setPeakDisplay] = useState<number>(0)

  const frozenBufferRef = useRef<Float32Array | null>(null)
  const latestSamplesRef = useRef<Float32Array>(new Float32Array(2048))
  const visibleSamplesRef = useRef<Float32Array>(new Float32Array(2048))
  const isFrozenRef = useRef(isFrozen)
  const scaleModeRef = useRef(scaleMode)

  useEffect(() => {
    isFrozenRef.current = isFrozen
  }, [isFrozen])

  useEffect(() => {
    scaleModeRef.current = scaleMode
  }, [scaleMode])

  const handleClear = useCallback(() => {
    frozenBufferRef.current = null
    setIsFrozen(false)
    setPeakDisplay(0)
    visibleSamplesRef.current = new Float32Array(analyser?.fftSize ?? 2048)
  }, [analyser])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let animationId = 0
    let liveSamples = new Float32Array(analyser?.fftSize ?? 2048)
    let smoothedAutoGain = 1.0
    let lastPeakUpdate = 0

    const render = (timestamp: number) => {
      const expectedLength = analyser?.fftSize ?? 2048
      if (liveSamples.length !== expectedLength) {
        liveSamples = new Float32Array(expectedLength)
      }

      let samplesToDraw: Float32Array
      if (isFrozenRef.current && frozenBufferRef.current) {
        samplesToDraw = frozenBufferRef.current
      } else if (analyser && isListening) {
        analyser.getFloatTimeDomainData(liveSamples)
        latestSamplesRef.current = liveSamples
        samplesToDraw = liveSamples
      } else {
        samplesToDraw = analyser ? latestSamplesRef.current : liveSamples.fill(0)
      }
      visibleSamplesRef.current = samplesToDraw

      const dpr = window.devicePixelRatio || 1
      const width = canvas.width
      const height = canvas.height
      const centerY = height / 2

      ctx.fillStyle = '#070709'
      ctx.fillRect(0, 0, width, height)

      ctx.strokeStyle = 'rgba(212, 175, 55, 0.12)'
      ctx.lineWidth = 1 * dpr
      ctx.setLineDash([4 * dpr, 4 * dpr])

      ctx.beginPath()
      ctx.moveTo(0, centerY)
      ctx.lineTo(width, centerY)
      ctx.stroke()

      ctx.beginPath()
      ctx.moveTo(0, height * 0.25)
      ctx.lineTo(width, height * 0.25)
      ctx.moveTo(0, height * 0.75)
      ctx.lineTo(width, height * 0.75)
      ctx.stroke()
      ctx.setLineDash([])

      let maxAbs = 0
      for (let index = 0; index < samplesToDraw.length; index++) {
        const abs = Math.abs(samplesToDraw[index])
        if (abs > maxAbs) maxAbs = abs
      }

      if (isListening && !isFrozenRef.current && timestamp - lastPeakUpdate > 100) {
        lastPeakUpdate = timestamp
        setPeakDisplay(Math.round(maxAbs * 1000) / 1000)
      }

      let gain: number
      if (scaleModeRef.current === 'auto') {
        const targetGain = maxAbs > 0.03 ? Math.min(12, 0.85 / maxAbs) : 1.0
        smoothedAutoGain += (targetGain - smoothedAutoGain) * 0.1
        gain = smoothedAutoGain
      } else {
        gain = scaleModeRef.current
      }

      ctx.beginPath()
      ctx.strokeStyle = '#D4AF37'
      ctx.lineWidth = 1.8 * dpr
      ctx.shadowColor = 'rgba(212, 175, 55, 0.6)'
      ctx.shadowBlur = 6 * dpr

      const sliceWidth = width / Math.max(1, samplesToDraw.length - 1)
      for (let index = 0; index < samplesToDraw.length; index++) {
        let value = samplesToDraw[index] * gain
        if (Math.abs(value) < 0.005) value = 0

        const x = index * sliceWidth
        const y = centerY - value * (height * 0.45)

        if (index === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.stroke()
      ctx.shadowBlur = 0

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
  }, [analyser, isListening])

  const toggleFreeze = () => {
    if (!isFrozen && analyser && isListening) {
      const snap = new Float32Array(analyser.fftSize)
      analyser.getFloatTimeDomainData(snap)
      frozenBufferRef.current = snap
      setIsFrozen(true)
    } else {
      setIsFrozen(false)
      frozenBufferRef.current = null
    }
  }

  const handleMouseMove = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const mouseX = event.clientX - rect.left
    const mouseY = event.clientY - rect.top
    const samples = visibleSamplesRef.current

    const normalizedX = Math.max(0, Math.min(1, mouseX / Math.max(1, rect.width)))
    const sampleIndex = Math.min(
      Math.max(0, Math.round(normalizedX * (samples.length - 1))),
      Math.max(0, samples.length - 1)
    )
    const secondsPerWindow = samples.length / Math.max(1, sampleRate)
    const currentMs = Math.round(normalizedX * secondsPerWindow * 1000 * 10) / 10
    const amplitude = samples.length > 0 ? samples[sampleIndex] : 0

    setHoverInfo({
      ms: currentMs,
      amplitude: Math.round(amplitude * 1000) / 1000,
      x: mouseX,
      y: mouseY,
    })
  }

  const statusLabel = isFrozen
    ? 'FROZEN'
    : status === 'active'
      ? 'LIVE'
      : status === 'paused'
        ? 'PAUSED'
        : status === 'requesting' || status === 'connecting'
          ? 'CONNECTING'
          : status === 'error'
            ? 'ERROR'
            : 'OFFLINE'

  const statusClass =
    statusLabel === 'LIVE'
      ? 'text-gold'
      : statusLabel === 'FROZEN'
        ? 'text-amber'
        : statusLabel === 'ERROR'
          ? 'text-red'
          : 'text-muted'

  const latestEvent = events[0]
  const windowSeconds = (analyser?.fftSize ?? 2048) / Math.max(1, sampleRate)
  const windowLabel =
    windowSeconds < 0.1
      ? `${Math.round(windowSeconds * 1000)} ms`
      : `${windowSeconds.toFixed(1)} s`

  return (
    <div className="analyzer-panel waveform-panel">
      <div className="panel-toolbar">
        <div className="panel-title">
          <Icon name="waveform" className="panel-icon" /> OSCILLOSCOPE WAVEFORM
        </div>

        <div className="panel-actions">
          <div className="button-group">
            <span className="toolbar-label">SCALE:</span>
            {(['auto', 1, 2, 5] as const).map((scale) => (
              <button
                key={scale}
                className={`mini-btn ${scaleMode === scale ? 'active' : ''}`}
                onClick={() => setScaleMode(scale)}
                title={scale === 'auto' ? 'Automatic amplitude zoom' : `Fixed ${scale}x zoom`}
                aria-pressed={scaleMode === scale}
              >
                {scale === 'auto' ? 'AUTO' : `${scale}x`}
              </button>
            ))}
          </div>

          <button
            className={`mini-btn action-btn ${isFrozen ? 'frozen' : ''}`}
            onClick={toggleFreeze}
            title="Freeze waveform frame for detailed inspection"
            aria-pressed={isFrozen}
            disabled={!analyser || !isListening}
          >
            <Icon name={isFrozen ? 'play' : 'pause'} className="btn-icon" />
            {isFrozen ? 'RESUME' : 'FREEZE'}
          </button>

          <button
            className="mini-btn action-btn"
            onClick={handleClear}
            title="Clear and reset waveform trace"
          >
            <Icon name="trash" className="btn-icon" />
            CLEAR
          </button>
        </div>
      </div>

      <div className="canvas-container">
        <canvas
          ref={canvasRef}
          className="waveform-canvas"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverInfo(null)}
          role="img"
          aria-label={`Oscilloscope waveform, ${statusLabel.toLowerCase()}, sample peak ${peakDisplay.toFixed(3)}, ${windowLabel} window`}
        />

        <div className="canvas-hud-overlay top-left">
          <span className="hud-metric">
            PEAK: <strong className="audio-readout">{peakDisplay.toFixed(3)}</strong>
          </span>
          <span className="hud-metric">
            STATUS: <strong className={statusClass}>{statusLabel}</strong>
          </span>
          {latestEvent && (
            <span className="hud-metric hud-event">
              LAST: <strong>{latestEvent.label.slice(0, 32)}</strong>
            </span>
          )}
        </div>

        {hoverInfo && (
          <div
            className="canvas-tooltip"
            style={{
              left: hoverInfo.x + 12,
              top: Math.max(10, hoverInfo.y - 40),
            }}
          >
            <div>
              OFFSET: <span className="audio-readout">{hoverInfo.ms} ms</span>
            </div>
            <div>
              SAMPLE:{' '}
              <span className="audio-readout">
                {hoverInfo.amplitude > 0 ? `+${hoverInfo.amplitude}` : hoverInfo.amplitude}
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="panel-axis-footer">
        <span>-1.0</span>
        <span>-0.5</span>
        <span className="text-gold">0.0 (CENTER REF)</span>
        <span>+0.5</span>
        <span>+1.0</span>
      </div>
    </div>
  )
}
