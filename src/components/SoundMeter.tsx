import { useEffect, useRef } from 'react'

interface SoundMeterProps {
  analyser: AnalyserNode | null
  isListening?: boolean
}

/**
 * SoundMeter Component
 * 
 * Features:
 * - High-efficiency direct DOM mutation for 60fps animations (avoids React re-render thrashing)
 * - Decibel calculation with calibrated noise floor (-60dB to 0dB)
 * - Realistic ballistic response with rapid attack and smoothed exponential decay
 * - Throttled text updates so numeric readings don't flicker
 */
export default function SoundMeter({ analyser, isListening = false }: SoundMeterProps) {
  // Direct DOM refs to avoid 60 React re-renders per second
  const fillRef = useRef<HTMLDivElement | null>(null)
  const peakRef = useRef<HTMLDivElement | null>(null)
  const readoutRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!fillRef.current || !readoutRef.current) return

    if (!analyser || !isListening) {
      if (fillRef.current) fillRef.current.style.height = '0%'
      if (peakRef.current) peakRef.current.style.bottom = '0%'
      if (readoutRef.current) readoutRef.current.textContent = 'OFF'
      return
    }

    let animationFrameId: number
    const bufferLength = analyser.fftSize
    const timeDomainData = new Uint8Array(bufferLength)

    let peakHold = 0
    let smoothedLevel = 0
    let lastTextUpdate = 0

    function measure(timestamp: number) {
      if (!analyser) return

      analyser.getByteTimeDomainData(timeDomainData)

      // 1. Calculate Root Mean Square (RMS) of audio waveform
      let sumSquares = 0
      for (let i = 0; i < bufferLength; i++) {
        const normalizedSample = (timeDomainData[i] - 128) / 128
        sumSquares += normalizedSample * normalizedSample
      }
      const rms = Math.sqrt(sumSquares / bufferLength)

      // 2. Convert to Decibels (-60dB studio noise floor to 0dB peak)
      const clampedRms = Math.max(rms, 0.00001)
      const db = 20 * Math.log10(clampedRms)
      const currentLevel = Math.min(1, Math.max(0, (db + 60) / 60))

      // 3. Studio Ballistics: instantaneous attack, smooth decay
      if (currentLevel > smoothedLevel) {
        smoothedLevel = currentLevel // Instant jump on transients (0ms delay)
      } else {
        smoothedLevel += (currentLevel - smoothedLevel) * 0.15 // Gentle release
      }

      // 4. Peak hold line decay
      if (smoothedLevel > peakHold) {
        peakHold = smoothedLevel
      } else {
        peakHold = Math.max(0, peakHold - 0.008)
      }

      // 5. Direct DOM updates (zero React re-render overhead)
      if (fillRef.current) {
        fillRef.current.style.height = `${(smoothedLevel * 100).toFixed(1)}%`
      }

      if (peakRef.current) {
        peakRef.current.style.bottom = `${(peakHold * 100).toFixed(1)}%`
      }

      // Throttle text readout to ~10 FPS for pleasant readability
      if (timestamp - lastTextUpdate > 100 && readoutRef.current) {
        lastTextUpdate = timestamp
        readoutRef.current.textContent = `${Math.round(db)} dB`
      }

      animationFrameId = requestAnimationFrame(measure)
    }

    animationFrameId = requestAnimationFrame(measure)

    return () => {
      cancelAnimationFrame(animationFrameId)
    }
  }, [analyser, isListening])

  return (
    <div className="meter-container">
      {/* Decibel Label at top */}
      <div className="meter-header">RMS</div>

      {/* Vertical Bar Track */}
      <div className="meter-track">
        {/* Dynamic Level Fill */}
        <div ref={fillRef} className="meter-fill" style={{ height: '0%' }} />

        {/* Studio Peak Hold Line */}
        <div ref={peakRef} className="meter-peak-line" style={{ bottom: '0%' }} />

        {/* Segmented meter ticks */}
        <div className="meter-ticks">
          <span>0</span>
          <span>-12</span>
          <span>-24</span>
          <span>-36</span>
          <span>-48</span>
          <span>-60</span>
        </div>
      </div>

      {/* Numeric Readout at bottom */}
      <div ref={readoutRef} className="meter-footer">
        OFF
      </div>
    </div>
  )
}
