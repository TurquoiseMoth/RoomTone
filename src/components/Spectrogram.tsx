/**
 * RoomTone — Continuous Spectrogram Sonogram Component
 * 
 * Features:
 * 1. Scrolling 2D time-frequency sonogram (Time on horizontal axis, Frequency on vertical)
 * 2. High-dynamic-range thermal palette (Dark obsidian -> Deep purple -> Amber -> Gold -> White)
 * 3. Highlights continuous tones (fans, HVAC hums) as horizontal bands and transient sounds as vertical stripes
 * 4. Configurable history window: 30s, 60s, or 120s
 * 5. Interactive freeze / unfreeze frame inspection
 * 6. Color intensity calibration scale / legend
 * 7. Clear & restart history buffer
 */

import { useEffect, useRef, useState, useCallback } from 'react'

interface SpectrogramProps {
  analyser: AnalyserNode | null
  isListening: boolean
  sampleRate: number
  initialHistorySec?: 30 | 60 | 120
}

export default function Spectrogram({
  analyser,
  isListening,
  sampleRate,
  initialHistorySec = 30,
}: SpectrogramProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [isFrozen, setIsFrozen] = useState(false)
  const [historySec, setHistorySec] = useState<30 | 60 | 120>(initialHistorySec)
  const [frequencyScale, setFrequencyScale] = useState<'log' | 'linear'>('log')

  // Secondary off-screen canvas for rolling history buffer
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

  // Clear spectrogram memory
  const handleClear = useCallback(() => {
    const off = offscreenCanvasRef.current
    if (off) {
      const offCtx = off.getContext('2d')
      if (offCtx) {
        offCtx.fillStyle = '#070709'
        offCtx.fillRect(0, 0, off.width, off.height)
      }
    }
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

    // Create offscreen canvas for zero-flicker scrolling
    if (!offscreenCanvasRef.current) {
      offscreenCanvasRef.current = document.createElement('canvas')
    }
    const offscreen = offscreenCanvasRef.current
    const offCtx = offscreen.getContext('2d')
    if (!offCtx) return

    let animationId: number
    const binCount = analyser ? analyser.frequencyBinCount : 1024
    const fftData = new Uint8Array(binCount)

    /**
     * Maps normalized energy (0 to 255) to scientific amber thermal palette RGB
     */
    function energyToColor(energy: number): string {
      const norm = energy / 255
      if (norm < 0.05) return '#070709'
      if (norm < 0.25) {
        // Deep warm brown
        const t = (norm - 0.05) / 0.2
        return `rgb(${Math.floor(25 + t * 45)}, ${Math.floor(15 + t * 25)}, ${Math.floor(5 + t * 10)})`
      }
      if (norm < 0.6) {
        // Bronze to amber
        const t = (norm - 0.25) / 0.35
        return `rgb(${Math.floor(70 + t * 140)}, ${Math.floor(40 + t * 110)}, ${Math.floor(15 + t * 20)})`
      }
      if (norm < 0.88) {
        // Gold
        const t = (norm - 0.6) / 0.28
        return `rgb(${Math.floor(210 + t * 40)}, ${Math.floor(150 + t * 80)}, ${Math.floor(35 + t * 65)})`
      }
      // Bright glowing white-hot tip
      const t = (norm - 0.88) / 0.12
      return `rgb(255, ${Math.floor(230 + t * 25)}, ${Math.floor(100 + t * 155)})`
    }

    function render() {
      if (!canvas || !ctx || !offscreen || !offCtx) return

      const dpr = window.devicePixelRatio || 1
      const width = canvas.width
      const height = canvas.height

      if (offscreen.width !== width || offscreen.height !== height) {
        offscreen.width = width
        offscreen.height = height
        offCtx.fillStyle = '#070709'
        offCtx.fillRect(0, 0, width, height)
      }

      if (!isFrozenRef.current && analyser && isListening) {
        analyser.getByteFrequencyData(fftData)

        // 1. Scroll offscreen canvas 1-2 pixels to the left
        const scrollSpeed = Math.max(1, Math.round((width / (historySecRef.current * 60)) * dpr))
        offCtx.drawImage(offscreen, scrollSpeed, 0, width - scrollSpeed, height, 0, 0, width - scrollSpeed, height)

        // 2. Draw newly arriving vertical column on the rightmost edge
        const colX = width - scrollSpeed
        const numSlices = Math.min(height, 220)
        const sliceH = height / numSlices

        for (let s = 0; s < numSlices; s++) {
          const normY = s / numSlices // 0 at top (high freq) to 1 at bottom (low freq)
          let binIndex: number

          if (frequencyScaleRef.current === 'log') {
            // Logarithmic mapping: inverted so high frequencies are at top, bass at bottom
            const expNorm = Math.pow(1 - normY, 2.5)
            binIndex = Math.floor(expNorm * (binCount * 0.85))
          } else {
            binIndex = Math.floor((1 - normY) * (binCount * 0.85))
          }

          binIndex = Math.max(1, Math.min(binCount - 1, binIndex))
          const energy = fftData[binIndex]
          offCtx.fillStyle = energyToColor(energy)
          offCtx.fillRect(colX, s * sliceH, scrollSpeed, sliceH + 0.5)
        }
      }

      // 3. Blit offscreen buffer to visible canvas
      ctx.drawImage(offscreen, 0, 0)

      // 4. Draw Frequency Guide Grid Lines
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.15)'
      ctx.lineWidth = 1 * dpr
      ctx.setLineDash([3 * dpr, 3 * dpr])
      ctx.fillStyle = 'rgba(212, 175, 55, 0.5)'
      ctx.font = `${8 * dpr}px Consolas, monospace`

      const guideFreqs = [100, 500, 1000, 4000, 10000]
      guideFreqs.forEach((f) => {
        let normY: number
        if (frequencyScaleRef.current === 'log') {
          const maxF = sampleRate / 2
          normY = 1 - Math.log(f / 20) / Math.log(maxF / 20)
        } else {
          normY = 1 - f / (sampleRate / 2)
        }

        const y = Math.max(10 * dpr, Math.min(height - 10 * dpr, normY * height))
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(width, y)
        ctx.stroke()

        const label = f >= 1000 ? `${f / 1000}kHz` : `${f}Hz`
        ctx.fillText(label, 6 * dpr, y - 3 * dpr)
      })
      ctx.setLineDash([])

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
  }, [analyser, isListening, sampleRate])

  return (
    <div className="analyzer-panel spectrogram-panel">
      {/* Panel Toolbar */}
      <div className="panel-toolbar">
        <div className="panel-title">
          <span className="panel-icon">🌊</span> TIME-FREQUENCY SPECTROGRAM
        </div>

        <div className="panel-actions">
          {/* History Duration */}
          <div className="button-group">
            <span className="toolbar-label">WINDOW:</span>
            {([30, 60, 120] as const).map((dur) => (
              <button
                key={dur}
                className={`mini-btn ${historySec === dur ? 'active' : ''}`}
                onClick={() => setHistorySec(dur)}
                title={`Keep last ${dur} seconds in view`}
              >
                {dur}s
              </button>
            ))}
          </div>

          {/* Scale */}
          <div className="button-group">
            <button
              className={`mini-btn ${frequencyScale === 'log' ? 'active' : ''}`}
              onClick={() => setFrequencyScale('log')}
              title="Logarithmic frequency scale"
            >
              LOG
            </button>
            <button
              className={`mini-btn ${frequencyScale === 'linear' ? 'active' : ''}`}
              onClick={() => setFrequencyScale('linear')}
              title="Linear frequency scale"
            >
              LIN
            </button>
          </div>

          {/* Freeze */}
          <button
            className={`mini-btn action-btn ${isFrozen ? 'frozen' : ''}`}
            onClick={() => setIsFrozen(!isFrozen)}
            title="Freeze rolling waterfall to inspect continuous patterns"
          >
            {isFrozen ? '▶ RESUME' : '⏸ FREEZE'}
          </button>

          {/* Clear */}
          <button
            className="mini-btn action-btn"
            onClick={handleClear}
            title="Clear spectrogram history waterfall"
          >
            ⌫ CLEAR
          </button>
        </div>
      </div>

      {/* Main Canvas Viewport */}
      <div className="canvas-container">
        <canvas ref={canvasRef} className="spectrogram-canvas" />

        {/* Color Intensity Scale Legend */}
        <div className="spectrogram-legend">
          <div className="legend-label">-80dB</div>
          <div className="legend-gradient" />
          <div className="legend-label">0dB</div>
        </div>

        {/* Time HUD */}
        <div className="canvas-hud-overlay bottom-right">
          <span className="hud-metric">
            HISTORY: <strong className="audio-readout">{historySec}s</strong>
          </span>
          <span className="hud-metric">
            STATUS: <strong className={isFrozen ? 'text-amber' : 'text-gold'}>{isFrozen ? 'PAUSED' : 'ROLLING'}</strong>
          </span>
        </div>
      </div>

      {/* Timeline Footnote */}
      <div className="panel-axis-footer">
        <span>◀ PAST ({historySec}s ago)</span>
        <span className="text-gold">TIME ELAPSED ➔</span>
        <span>NOW (LIVE)</span>
      </div>
    </div>
  )
}
