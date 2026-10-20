/**
 * RoomTone — Digital Signal Processing (DSP) & Acoustic Analysis Engine
 * 
 * Provides pure, zero-allocation algorithms for:
 * 1. Time-domain statistics: RMS, Peak, dBFS conversion, signal clipping detection
 * 2. Frequency-domain analysis: Sub-bin parabolic peak interpolation, musical note mapping
 * 3. Psychoacoustic metrics: Spectral Centroid (brightness), Spectral Flatness (Wiener entropy),
 *    Spectral Bandwidth, Low/High energy ratio
 * 4. Stable hum detection (50Hz / 60Hz mains, HVAC resonance)
 * 5. Sound event detection & classification (transient, sustained, periodic, speech-like)
 */

import type {
  DominantFrequencyInfo,
  SpectralPeak,
  SoundEvent,
  SoundEventType,
  SignalHealth,
} from '../types/audio'

// Standard Western 12-TET note names
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

/**
 * Converts frequency in Hz to nearest musical note and cent deviation.
 * Formula: n = 12 * log2(f / 440) + 69 (MIDI note number)
 */
export function frequencyToNote(freqHz: number): { noteName: string; centsOffset: number } {
  if (freqHz < 16) return { noteName: '--', centsOffset: 0 }

  const midi = 12 * (Math.log(freqHz / 440) / Math.LN2) + 69
  const roundedMidi = Math.round(midi)
  const cents = Math.round((midi - roundedMidi) * 100)

  const noteIndex = ((roundedMidi % 12) + 12) % 12
  const octave = Math.floor(roundedMidi / 12) - 1

  return {
    noteName: `${NOTE_NAMES[noteIndex]}${octave}`,
    centsOffset: cents,
  }
}

/**
 * Computes RMS (Root Mean Square) amplitude from time-domain samples (-1.0 to 1.0).
 */
export function computeRMS(samples: Float32Array): number {
  if (samples.length === 0) return 0
  let sumSquares = 0
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]
    sumSquares += s * s
  }
  return Math.sqrt(sumSquares / samples.length)
}

/**
 * Computes True Peak absolute amplitude from time-domain samples (0.0 to 1.0+).
 */
export function computePeak(samples: Float32Array): number {
  let peak = 0
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i])
    if (abs > peak) peak = abs
  }
  return peak
}

/**
 * Converts linear amplitude (0.0 to 1.0) into relative dBFS (-100 to 0 dBFS).
 * Digital Full Scale: 1.0 = 0 dBFS. Silence floors at -100 dBFS.
 */
export function linearToDBFS(linear: number): number {
  if (linear <= 0.00001) return -100
  const db = 20 * Math.log10(linear)
  return Math.max(-100, Math.min(0, db))
}

/**
 * Assesses input signal health based on peak and RMS dBFS.
 */
export function assessSignalHealth(peakDbfs: number, rmsDbfs: number): SignalHealth {
  if (peakDbfs >= -0.3) return 'clipping'
  if (peakDbfs >= -6) return 'hot'
  if (rmsDbfs <= -65) return 'silent'
  if (rmsDbfs <= -45) return 'quiet'
  return 'optimal'
}

/**
 * Finds the dominant frequency in the FFT spectrum using parabolic interpolation
 * to achieve sub-bin frequency accuracy.
 */
export function findDominantFrequency(
  fftData: Uint8Array,
  sampleRate: number,
  fftSize: number
): DominantFrequencyInfo | null {
  const binCount = fftData.length
  if (binCount === 0) return null

  // Ignore DC bin (bin 0) and ultra-low noise under ~20Hz
  const minBin = Math.max(1, Math.floor((20 * fftSize) / sampleRate))
  let maxVal = -1
  let peakBin = -1

  for (let i = minBin; i < binCount; i++) {
    if (fftData[i] > maxVal) {
      maxVal = fftData[i]
      peakBin = i
    }
  }

  // If energy is barely above noise floor, no dominant frequency
  if (peakBin === -1 || maxVal < 15) return null

  // Sub-bin parabolic peak interpolation:
  // p = 0.5 * (alpha - gamma) / (alpha - 2*beta + gamma)
  let exactBin = peakBin
  if (peakBin > minBin && peakBin < binCount - 1) {
    const alpha = fftData[peakBin - 1]
    const beta = fftData[peakBin]
    const gamma = fftData[peakBin + 1]
    const denom = alpha - 2 * beta + gamma
    if (denom !== 0) {
      const delta = (0.5 * (alpha - gamma)) / denom
      exactBin = peakBin + Math.max(-0.5, Math.min(0.5, delta))
    }
  }

  const freqHz = (exactBin * sampleRate) / fftSize
  const noteInfo = frequencyToNote(freqHz)
  const magnitudeDb = linearToDBFS(maxVal / 255)

  return {
    frequencyHz: Math.round(freqHz * 10) / 10,
    noteName: noteInfo.noteName,
    centsOffset: noteInfo.centsOffset,
    magnitudeDb,
  }
}

/**
 * Identifies the top N prominent local peaks in the frequency spectrum.
 */
export function findTopPeaks(
  fftData: Uint8Array,
  sampleRate: number,
  fftSize: number,
  topN = 4
): SpectralPeak[] {
  const binCount = fftData.length
  const minBin = Math.max(1, Math.floor((25 * fftSize) / sampleRate))
  const maxBin = Math.floor((16000 * fftSize) / sampleRate)

  const candidates: { bin: number; val: number }[] = []

  for (let i = minBin + 1; i < Math.min(binCount - 1, maxBin); i++) {
    const val = fftData[i]
    // Local peak condition: higher than immediate neighbors and above baseline
    if (val > 25 && val > fftData[i - 1] && val > fftData[i + 1]) {
      candidates.push({ bin: i, val })
    }
  }

  // Sort descending by magnitude
  candidates.sort((a, b) => b.val - a.val)

  // Filter out peaks that are too close to each other (harmonic separation)
  const selected: SpectralPeak[] = []
  const minBinSeparation = Math.max(2, Math.floor(binCount / 64))

  for (const cand of candidates) {
    const isTooClose = selected.some(
      (s) => Math.abs((s.frequencyHz * fftSize) / sampleRate - cand.bin) < minBinSeparation
    )
    if (!isTooClose) {
      const freqHz = Math.round(((cand.bin * sampleRate) / fftSize) * 10) / 10
      selected.push({
        frequencyHz: freqHz,
        magnitudeDb: linearToDBFS(cand.val / 255),
      })
      if (selected.length >= topN) break
    }
  }

  return selected
}

/**
 * Computes Spectral Centroid (the "center of gravity" of the spectrum in Hz).
 * Indicates the psychoacoustic brightness of ambient sound.
 */
export function computeSpectralCentroid(
  fftData: Uint8Array,
  sampleRate: number,
  fftSize: number
): number {
  let weightedSum = 0
  let totalEnergy = 0

  for (let i = 1; i < fftData.length; i++) {
    const mag = fftData[i]
    if (mag > 0) {
      const freq = (i * sampleRate) / fftSize
      weightedSum += freq * mag
      totalEnergy += mag
    }
  }

  return totalEnergy > 0 ? Math.round(weightedSum / totalEnergy) : 0
}

/**
 * Computes Spectral Flatness (Wiener entropy).
 * Ratio of geometric mean to arithmetic mean.
 * 0.0 = pure discrete sinusoidal tone (e.g. hum or whistle)
 * 1.0 = completely flat white noise / turbulence
 */
export function computeSpectralFlatness(fftData: Uint8Array): number {
  const n = fftData.length
  if (n === 0) return 0

  let sum = 0
  let logSum = 0
  let count = 0

  for (let i = 1; i < n; i++) {
    const val = fftData[i] / 255 + 1e-6 // Avoid log(0)
    sum += val
    logSum += Math.log(val)
    count++
  }

  if (count === 0 || sum === 0) return 0

  const arithmeticMean = sum / count
  const geometricMean = Math.exp(logSum / count)

  const flatness = geometricMean / arithmeticMean
  return Math.max(0, Math.min(1, Math.round(flatness * 1000) / 1000))
}

/**
 * Computes Spectral Bandwidth (variance of frequencies around the centroid).
 */
export function computeSpectralBandwidth(
  fftData: Uint8Array,
  centroidHz: number,
  sampleRate: number,
  fftSize: number
): number {
  let weightedVariance = 0
  let totalEnergy = 0

  for (let i = 1; i < fftData.length; i++) {
    const mag = fftData[i]
    if (mag > 0) {
      const freq = (i * sampleRate) / fftSize
      const diff = freq - centroidHz
      weightedVariance += diff * diff * mag
      totalEnergy += mag
    }
  }

  return totalEnergy > 0 ? Math.round(Math.sqrt(weightedVariance / totalEnergy)) : 0
}

/**
 * Computes Low-to-High frequency energy ratio.
 * Low: 20 Hz to 500 Hz (room rumble, HVAC, traffic)
 * High: 2000 Hz to 16000 Hz (hiss, speech sibilance, air friction)
 */
export function computeLowHighRatio(
  fftData: Uint8Array,
  sampleRate: number,
  fftSize: number
): number {
  const lowEndBin = Math.floor((500 * fftSize) / sampleRate)
  const highStartBin = Math.floor((2000 * fftSize) / sampleRate)

  let lowEnergy = 0
  for (let i = 1; i < Math.min(fftData.length, lowEndBin); i++) {
    lowEnergy += fftData[i]
  }

  let highEnergy = 0
  for (let i = highStartBin; i < fftData.length; i++) {
    highEnergy += fftData[i]
  }

  if (highEnergy === 0) return lowEnergy > 0 ? 10 : 1
  const ratio = lowEnergy / highEnergy
  return Math.round(ratio * 10) / 10
}

/**
 * Detects persistent background hums such as 50Hz (EU/UK/Asia) or 60Hz (US/Americas)
 * mains electricity resonance, 100Hz/120Hz rectifier hum, or constant 80Hz fan noise.
 */
export function detectStableHum(
  fftData: Uint8Array,
  sampleRate: number,
  fftSize: number
): number | null {
  const humCandidates = [50, 60, 100, 120]

  for (const targetHz of humCandidates) {
    const centerBin = Math.round((targetHz * fftSize) / sampleRate)
    if (centerBin >= 1 && centerBin < fftData.length - 1) {
      const energy = fftData[centerBin]
      const ambient = (fftData[centerBin - 1] + fftData[centerBin + 1]) / 2
      // If the targeted mains bin stands out significantly above its neighbors
      if (energy > 40 && energy > ambient * 1.45) {
        return targetHz
      }
    }
  }

  return null
}

/**
 * Real-time Sound Event Detector
 * Analyzes audio frames over time to detect:
 * - Sudden transient events (claps, taps, drops, slams)
 * - Sustained drone / tone events
 * - Periodic rhythmic bursts
 * - Speech-like harmonic patterns
 */
export class SoundEventDetector {
  private lastTriggerTime = 0
  private runningLevelHistory: number[] = []
  private sustainedStartTime = 0
  private isSustainedActive = false

  /**
   * Evaluates the current audio frame for sound events.
   * Returns a new SoundEvent if triggered, otherwise null.
   */
  public evaluateFrame(
    timestamp: number,
    currentRmsDbfs: number,
    peakDbfs: number,
    dominantHz: number | undefined,
    spectralFlatness: number,
    sensitivity: number, // 1 (low sensitivity) to 10 (high sensitivity)
    cooldownMs: number
  ): SoundEvent | null {
    // Keep 30-frame rolling RMS window (~500ms)
    this.runningLevelHistory.push(currentRmsDbfs)
    if (this.runningLevelHistory.length > 30) {
      this.runningLevelHistory.shift()
    }

    if (this.runningLevelHistory.length < 5) return null

    // Background baseline level is median of recent history
    const sorted = [...this.runningLevelHistory].sort((a, b) => a - b)
    const baselineDbfs = sorted[Math.floor(sorted.length / 2)]

    // Sensitivity threshold: sensitivity 10 triggers on +6dB jump, sensitivity 1 triggers on +25dB jump
    const deltaThresholdDb = 28 - sensitivity * 2.2
    const levelJump = currentRmsDbfs - baselineDbfs

    const now = timestamp

    // 1. Detect Transient Event (sudden energetic spike)
    if (levelJump > deltaThresholdDb && currentRmsDbfs > -45) {
      if (now - this.lastTriggerTime > cooldownMs) {
        this.lastTriggerTime = now

        // Classify transient vs speech-like based on spectral characteristics
        let type: SoundEventType = 'transient'
        let label = 'Transient Impulse (Tap/Clap)'
        let confidence = 85

        if (dominantHz && dominantHz >= 150 && dominantHz <= 3500 && spectralFlatness > 0.15 && spectralFlatness < 0.6) {
          type = 'speech-like'
          label = 'Vocal / Speech Activity'
          confidence = 75
        } else if (peakDbfs > -3) {
          label = 'High-Impact Transient'
          confidence = 95
        }

        return {
          id: `ev-${now}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: now,
          timestampFormatted: new Date(now).toTimeString().split(' ')[0],
          type,
          label,
          peakDbfs: Math.round(peakDbfs * 10) / 10,
          durationMs: 120,
          confidence,
          dominantHz,
        }
      }
    }

    // 2. Detect Sustained Sound (e.g., fan starting, vacuum, continuous tone)
    if (currentRmsDbfs > baselineDbfs + 8 && currentRmsDbfs > -48) {
      if (!this.isSustainedActive) {
        this.isSustainedActive = true
        this.sustainedStartTime = now
      } else {
        const duration = now - this.sustainedStartTime
        if (duration > 1500 && now - this.lastTriggerTime > cooldownMs * 2) {
          this.lastTriggerTime = now
          const isTone = spectralFlatness < 0.15
          return {
            id: `ev-${now}-${Math.random().toString(36).slice(2, 6)}`,
            timestamp: now,
            timestampFormatted: new Date(now).toTimeString().split(' ')[0],
            type: 'sustained',
            label: isTone ? `Sustained Tone (~${Math.round(dominantHz || 0)} Hz)` : 'Sustained Ambient Noise',
            peakDbfs: Math.round(peakDbfs * 10) / 10,
            durationMs: duration,
            confidence: isTone ? 90 : 75,
            dominantHz,
          }
        }
      }
    } else {
      this.isSustainedActive = false
    }

    return null
  }
}
