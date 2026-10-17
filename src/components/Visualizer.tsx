import { useEffect, useRef } from 'react'

interface VisualizerProps {
  analyser: AnalyserNode | null
  isListening?: boolean
}

/**
 * Visualizer Component
 * 
 * Features:
 * - Logarithmic frequency distribution (human perceptual scaling for low, mid, and high room acoustics)
 * - Studio-grade floating peak hold caps with gravity acceleration
 * - Cached gradients and zero-garbage allocation in the 60fps render loop
 * - Pixel-perfect high-DPI (Retina) scaling via ResizeObserver
 * - Gold ambient sine wave idle mode
 */
export default function Visualizer({ analyser, isListening = false }: VisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let animationFrameId: number
    let idlePhase = 0

    // Visual bar configuration
    const NUM_BARS = 54
    const peakPositions = new Float32Array(NUM_BARS)
    const peakVelocities = new Float32Array(NUM_BARS)
    const smoothedHeights = new Float32Array(NUM_BARS)

    // Pre-allocated frequency buffer
    const bufferLength = analyser ? analyser.frequencyBinCount : 0
    const rawFftData = analyser ? new Uint8Array(bufferLength) : new Uint8Array(0)

    // Cached drawing assets (rebuilt only on resize)
    let cachedGradient: CanvasGradient | null = null
    let cachedWidth = 0
    let cachedHeight = 0

    /**
     * Maps linear FFT bin indices into perceptual logarithmic bands.
     * Low frequencies (room resonance, rumble) get dedicated bars,
     * while high frequencies are grouped together.
     */
    function computeLogBarEnergy(barIndex: number, totalBars: number): number {
      if (!analyser || bufferLength === 0) return 0

      // Map bar index (0 to totalBars - 1) logarithmically across the FFT spectrum
      const minFreq = 1 // Skip DC offset
      const maxFreq = Math.floor(bufferLength * 0.85) // Usable audible range

      const startBin = Math.floor(
        minFreq * Math.pow(maxFreq / minFreq, barIndex / totalBars)
      )
      const endBin = Math.max(
        startBin + 1,
        Math.floor(minFreq * Math.pow(maxFreq / minFreq, (barIndex + 1) / totalBars))
      )

      // Average the energy across the frequency range
      let sum = 0
      let count = 0
      for (let b = startBin; b < endBin && b < bufferLength; b++) {
        sum += rawFftData[b]
        count++
      }

      return count > 0 ? sum / count : 0
    }

    /**
     * Resizes canvas buffer with devicePixelRatio for razor-sharp rendering.
     */
    function handleResize() {
      if (!canvas || !ctx) return
      const rect = canvas.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1

      const newWidth = Math.floor(rect.width * dpr)
      const newHeight = Math.floor(rect.height * dpr)

      if (canvas.width !== newWidth || canvas.height !== newHeight) {
        canvas.width = newWidth
        canvas.height = newHeight
        cachedWidth = newWidth
        cachedHeight = newHeight

        // Pre-create vertical gold gradient for fast rendering
        const grad = ctx.createLinearGradient(0, newHeight, 0, 0)
        grad.addColorStop(0, '#382805') // Warm deep shadow base
        grad.addColorStop(0.3, '#8C6F1E') // Mid bronze
        grad.addColorStop(0.75, '#D4AF37') // Signature gold
        grad.addColorStop(1, '#FFF5C2') // Glowing bright tip
        cachedGradient = grad
      }
    }

    handleResize()
    const resizeObserver = new ResizeObserver(handleResize)
    resizeObserver.observe(canvas)

    /**
     * High performance render loop
     */
    function render() {
      if (!canvas || !ctx) return

      const width = cachedWidth || canvas.width
      const height = cachedHeight || canvas.height
      const dpr = window.devicePixelRatio || 1

      // 1. Clear background
      ctx.fillStyle = '#070709'
      ctx.fillRect(0, 0, width, height)

      // 2. Active Audio Visualization
      if (analyser && isListening) {
        analyser.getByteFrequencyData(rawFftData)

        const barSpacing = Math.max(2 * dpr, Math.floor(width * 0.005))
        const totalSpacing = barSpacing * (NUM_BARS + 1)
        const barWidth = Math.max(2 * dpr, (width - totalSpacing) / NUM_BARS)
        const maxHeight = height * 0.88

        if (cachedGradient) {
          ctx.fillStyle = cachedGradient
        }

        ctx.shadowColor = 'rgba(212, 175, 55, 0.4)'
        ctx.shadowBlur = 8 * dpr

        for (let i = 0; i < NUM_BARS; i++) {
          const energy = computeLogBarEnergy(i, NUM_BARS) // 0 to 255
          const targetHeight = Math.max(3 * dpr, (energy / 255) * maxHeight)

          // Instant attack on sound transients, smooth exponential decay on release
          if (targetHeight > smoothedHeights[i]) {
            smoothedHeights[i] = targetHeight // Zero delay snap to rising transients
          } else {
            smoothedHeights[i] += (targetHeight - smoothedHeights[i]) * 0.25 // Smooth decay
          }
          const currentH = smoothedHeights[i]

          const x = barSpacing + i * (barWidth + barSpacing)
          const y = height - currentH

          // Draw spectrum bar with rounded top cap
          const radius = Math.min(barWidth / 2, 3 * dpr)
          ctx.beginPath()
          ctx.moveTo(x, y + radius)
          ctx.quadraticCurveTo(x, y, x + radius, y)
          ctx.lineTo(x + barWidth - radius, y)
          ctx.quadraticCurveTo(x + barWidth, y, x + barWidth, y + radius)
          ctx.lineTo(x + barWidth, height)
          ctx.lineTo(x, height)
          ctx.closePath()
          ctx.fill()

          // Physics: Peak floating cap with simulated gravity
          if (currentH >= peakPositions[i]) {
            peakPositions[i] = currentH
            peakVelocities[i] = 0 // Reset downward velocity
          } else {
            // Apply gravity
            peakVelocities[i] += 0.4 * dpr
            peakPositions[i] = Math.max(0, peakPositions[i] - peakVelocities[i])
          }

          // Draw studio peak floating cap line
          const peakY = height - peakPositions[i] - 2 * dpr
          if (peakY < height - 6 * dpr) {
            ctx.fillStyle = '#FFFFFF'
            ctx.shadowColor = '#FFFFFF'
            ctx.shadowBlur = 4 * dpr
            ctx.fillRect(x, peakY, barWidth, 2 * dpr)

            // Re-apply cached gradient for subsequent bars
            if (cachedGradient) ctx.fillStyle = cachedGradient
            ctx.shadowColor = 'rgba(212, 175, 55, 0.4)'
            ctx.shadowBlur = 8 * dpr
          }
        }

        ctx.shadowBlur = 0 // Reset shadow for next operations
      } else {
        // 3. Idle Breathing Ambient Wave
        idlePhase += 0.03
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.4)'
        ctx.lineWidth = 1.5 * dpr
        ctx.shadowColor = 'rgba(212, 175, 55, 0.25)'
        ctx.shadowBlur = 10 * dpr

        ctx.beginPath()
        const centerY = height / 2

        for (let x = 0; x < width; x += 3 * dpr) {
          const normX = x / width
          // Windowing envelope so wave tapers smoothly at left and right edges
          const envelope = Math.sin(normX * Math.PI)
          const y = centerY + Math.sin(normX * 9 + idlePhase) * 14 * dpr * envelope

          if (x === 0) {
            ctx.moveTo(x, y)
          } else {
            ctx.lineTo(x, y)
          }
        }
        ctx.stroke()
        ctx.shadowBlur = 0
      }

      animationFrameId = requestAnimationFrame(render)
    }

    render()

    return () => {
      cancelAnimationFrame(animationFrameId)
      resizeObserver.disconnect()
    }
  }, [analyser, isListening])

  return (
    <canvas
      ref={canvasRef}
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
      }}
    />
  )
}
