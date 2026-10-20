/**
 * RoomTone — Live Waveform Oscilloscope Component
 * 
 * Features:
 * 1. High-precision time-domain signal rendering via getFloatTimeDomainData
 * 2. Center reference line (0.0 V) with quiet-room anti-jitter deadband
 * 3. Auto-gain amplitude scaling and manual fixed scales (1x, 2x, 5x, 10x)
 * 4. Interactive freeze / unfreeze frame inspection
 * 5. Interactive crosshair cursor displaying sample offset (ms) and amplitude
 * 6. Peak-to-peak amplitude HUD readout
 * 7. Sound event markers projected along the timeline
 */

import { useEffect, useRef, useState, useCallback } from 'react'
import type { SoundEvent } from '../types/audio'

interface WaveformProps {
  analyser: AnalyserNode | null
  isListening: boolean
  events?: SoundEvent[]
  initialScale?: 'auto' | 1 | 2 | 5 | 10
}

export default function Waveform({
  analyser,
  isListening,
  events = [],
  initialScale = 'auto',
}: WaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [isFrozen, setIsFrozen] = useState(false)
  const [scaleMode, setScaleMode] = useState<'auto' | 1 | 2 | 5 | 10>(initialScale)
  const [hoverInfo, setHoverInfo] = useState<{ ms: number; amplitude: number; x: number; y: number } | null>(null)
  const [peakDisplay, setPeakDisplay] = useState<number>(0)

  // Store frozen snapshot for static inspection
  const frozenBufferRef = useRef<Float32Array | null>(null)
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
    const canvas = canvasRef.current
    if (canvas) {
      const ctx = canvas.getContext('2d')
      if (ctx) {
        ctx.fillStyle = '#070709'
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      }
    }
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let animationId: number
    const bufferLength = analyser ? analyser.fftSize : 2048
    const liveSamples = new Float32Array(bufferLength)

    // Ballistic auto-gain tracker
    let smoothedAutoGain = 1.0

    function render() {
      if (!canvas || !ctx) return

      const dpr = window.devicePixelRatio || 1
      const width = canvas.width
      const height = canvas.height
      const centerY = height / 2

      // 1. Fetch Audio Samples
      let samplesToDraw: Float32Array
      if (isFrozenRef.current && frozenBufferRef.current) {
        samplesToDraw = frozenBufferRef.current
      } else if (analyser && isListening) {
        analyser.getFloatTimeDomainData(liveSamples)
        samplesToDraw = liveSamples
      } else {
        samplesToDraw = liveSamples.fill(0)
      }

      // 2. Clear canvas
      ctx.fillStyle = '#070709'
      ctx.fillRect(0, 0, width, height)

      // 3. Draw Grid Lines
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.12)'
      ctx.lineWidth = 1 * dpr
      ctx.setLineDash([4 * dpr, 4 * dpr])

      // Center reference zero-voltage line (solid gold highlight)
      ctx.beginPath()
      ctx.moveTo(0, centerY)
      ctx.lineTo(width, centerY)
      ctx.stroke()

      // +0.5 and -0.5 amplitude guidelines
      ctx.beginPath()
      ctx.moveTo(0, height * 0.25)
      ctx.lineTo(width, height * 0.25)
      ctx.moveTo(0, height * 0.75)
      ctx.lineTo(width, height * 0.75)
      ctx.stroke()
      ctx.setLineDash([]) // Reset dash

      // 4. Calculate Peak and Gain Multiplier
      let maxAbs = 0
      for (let i = 0; i < samplesToDraw.length; i++) {
        const abs = Math.abs(samplesToDraw[i])
        if (abs > maxAbs) maxAbs = abs
      }

      if (isListening && !isFrozenRef.current) {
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

      // 5. Draw Waveform Trace
      ctx.beginPath()
      ctx.strokeStyle = '#D4AF37'
      ctx.lineWidth = 1.8 * dpr
      ctx.shadowColor = 'rgba(212, 175, 55, 0.6)'
      ctx.shadowBlur = 6 * dpr

      const sliceWidth = width / (samplesToDraw.length - 1)
      for (let i = 0; i < samplesToDraw.length; i++) {
        let val = samplesToDraw[i] * gain

        // Anti-jitter noise gate: damp sub-perceptual micro-tremors in dead-quiet rooms
        if (Math.abs(val) < 0.005) {
          val = 0
        }

        const x = i * sliceWidth
        const y = centerY - val * (height * 0.45)

        if (i === 0) {
          ctx.moveTo(x, y)
        } else {
          ctx.lineTo(x, y)
        }
      }
      ctx.stroke()
      ctx.shadowBlur = 0 // Reset shadow

      // 6. Draw Event Markers
      if (events.length > 0 && isListening) {
        ctx.fillStyle = '#FFF5C2'
        ctx.font = `${9 * dpr}px Bahnschrift, system-ui`
        const recentEvents = events.slice(0, 3)
        recentEvents.forEach((ev, idx) => {
          const markerX = width - (idx + 1) * (60 * dpr)
          ctx.strokeStyle = 'rgba(255, 245, 194, 0.7)'
          ctx.beginPath()
          ctx.moveTo(markerX, 10 * dpr)
          ctx.lineTo(markerX, height - 10 * dpr)
          ctx.stroke()

          ctx.fillText(`⚡ ${ev.label.slice(0, 10)}`, markerX + 4 * dpr, 20 * dpr + idx * 12 * dpr)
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
  }, [analyser, isListening, events])

  const toggleFreeze = () => {
    if (!isFrozen && analyser) {
      const snap = new Float32Array(analyser.fftSize)
      analyser.getFloatTimeDomainData(snap)
      frozenBufferRef.current = snap
      setIsFrozen(true)
    } else {
      setIsFrozen(false)
      frozenBufferRef.current = null
    }
  }

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas || !analyser) return
    const rect = canvas.getBoundingClientRect()
    const mouseX = e.clientX - rect.left
    const mouseY = e.clientY - rect.top

    const normX = Math.max(0, Math.min(1, mouseX / rect.width))
    const totalMs = (analyser.fftSize / 48000) * 1000
    const currentMs = Math.round(normX * totalMs * 10) / 10

    const normY = (rect.height / 2 - mouseY) / (rect.height / 2)
    const amplitude = Math.round(normY * 1000) / 1000

    setHoverInfo({ ms: currentMs, amplitude, x: mouseX, y: mouseY })
  }

  const handleMouseLeave = () => {
    setHoverInfo(null)
  }

  return (
    <div className="analyzer-panel waveform-panel">
      {/* Panel Top Toolbar */}
      <div className="panel-toolbar">
        <div className="panel-title">
          <span className="panel-icon">∿</span> LIVE OSCILLOSCOPE WAVEFORM
        </div>

        <div className="panel-actions">
          {/* Scale Control */}
          <div className="button-group">
            <span className="toolbar-label">SCALE:</span>
            {(['auto', 1, 2, 5] as const).map((s) => (
              <button
                key={s}
                className={`mini-btn ${scaleMode === s ? 'active' : ''}`}
                onClick={() => setScaleMode(s)}
                title={s === 'auto' ? 'Automatic amplitude zoom' : `Fixed ${s}x zoom`}
              >
                {s === 'auto' ? 'AUTO' : `${s}x`}
              </button>
            ))}
          </div>

          {/* Freeze / Unfreeze */}
          <button
            className={`mini-btn action-btn ${isFrozen ? 'frozen' : ''}`}
            onClick={toggleFreeze}
            title="Freeze waveform frame for detailed inspection"
          >
            {isFrozen ? '▶ RESUME' : '⏸ FREEZE'}
          </button>

          {/* Clear */}
          <button
            className="mini-btn action-btn"
            onClick={handleClear}
            title="Clear and reset waveform trace"
          >
            ⌫ CLEAR
          </button>
        </div>
      </div>

      {/* Canvas Viewport */}
      <div className="canvas-container">
        <canvas
          ref={canvasRef}
          className="waveform-canvas"
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
        />

        {/* HUD Overlay Stats */}
        <div className="canvas-hud-overlay top-left">
          <span className="hud-metric">
            PEAK: <strong className="audio-readout">{peakDisplay.toFixed(3)}</strong>
          </span>
          <span className="hud-metric">
            STATUS: <strong className={isFrozen ? 'text-amber' : 'text-gold'}>{isFrozen ? 'FROZEN' : 'LIVE'}</strong>
          </span>
        </div>

        {/* Interactive Hover Tooltip Crosshair */}
        {hoverInfo && (
          <div
            className="canvas-tooltip"
            style={{
              left: hoverInfo.x + 12,
              top: Math.max(10, hoverInfo.y - 40),
            }}
          >
            <div>OFFSET: <span className="audio-readout">{hoverInfo.ms} ms</span></div>
            <div>AMP: <span className="audio-readout">{hoverInfo.amplitude > 0 ? `+${hoverInfo.amplitude}` : hoverInfo.amplitude}</span></div>
          </div>
        )}
      </div>

      {/* Axis Scale Labels */}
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
