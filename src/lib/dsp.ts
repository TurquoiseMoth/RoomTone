/**
 * Pure DSP helpers: time/frequency-domain statistics, psychoacoustic metrics,
 * hum detection, sound-event detection and ambient-change detection.
 */

import type {
  DominantFrequencyInfo,
  SpectralPeak,
  SoundEvent,
  SoundEventType,
  SignalHealth,
} from '../types/audio'

export const ANALYSER_MIN_DB = -100
export const ANALYSER_MAX_DB = 0
export const SILENCE_DBFS = -100

// Standard Western 12-TET note names
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/**
 * Converts frequency in Hz to nearest musical note and cent deviation.
 * Formula: n = 12 * log2(f / 440) + 69 (MIDI note number)
 */
export function frequencyToNote(freqHz: number): { noteName: string; centsOffset: number } {
  if (!Number.isFinite(freqHz) || freqHz < 16) return { noteName: '--', centsOffset: 0 }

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
    const s = Number.isFinite(samples[i]) ? samples[i] : 0
    sumSquares += s * s
  }
  return Math.sqrt(sumSquares / samples.length)
}

/**
 * Computes the sample peak (maximum absolute sample amplitude) from time-domain data.
 * This is not an oversampled/true-peak measurement.
 */
export function computePeak(samples: Float32Array): number {
  let peak = 0
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(Number.isFinite(samples[i]) ? samples[i] : 0)
    if (abs > peak) peak = abs
  }
  return peak
}

/**
 * Converts linear amplitude (0.0 to 1.0) into relative dBFS (-100 to 0 dBFS).
 * Digital Full Scale: 1.0 = 0 dBFS. Silence floors at -100 dBFS.
 */
export function linearToDBFS(linear: number): number {
  if (!Number.isFinite(linear) || linear <= 0.00001) return SILENCE_DBFS
  return clamp(20 * Math.log10(linear), SILENCE_DBFS, ANALYSER_MAX_DB)
}

/**
 * Converts dBFS to linear amplitude. The display floor is -100 dBFS.
 */
export function dbfsToLinear(dbfs: number): number {
  if (!Number.isFinite(dbfs) || dbfs <= SILENCE_DBFS) return 0
  return 10 ** (clamp(dbfs, SILENCE_DBFS, ANALYSER_MAX_DB) / 20)
}

/**
 * Converts an AnalyserNode byte frequency value to dBFS using the analyser's
 * configured min/max decibel range. Byte data is not linear amplitude.
 */
export function byteToDBFS(
  byteValue: number,
  minDecibels = ANALYSER_MIN_DB,
  maxDecibels = ANALYSER_MAX_DB
): number {
  const byte = clamp(Number.isFinite(byteValue) ? byteValue : 0, 0, 255)
  return minDecibels + (byte / 255) * (maxDecibels - minDecibels)
}

/**
 * Converts dBFS to the equivalent AnalyserNode byte value.
 */
export function dbfsToByte(
  dbfs: number,
  minDecibels = ANALYSER_MIN_DB,
  maxDecibels = ANALYSER_MAX_DB
): number {
  if (maxDecibels <= minDecibels) return 0
  const normalized = (clamp(dbfs, minDecibels, maxDecibels) - minDecibels) /
    (maxDecibels - minDecibels)
  return Math.round(normalized * 255)
}

/**
 * Energy-equivalent continuous level for a set of dBFS samples.
 * Leq = 10 * log10(mean(10 ** (L_i / 10))).
 */
export function computeEnergyLeq(levels: readonly number[]): number {
  if (levels.length === 0) return SILENCE_DBFS
  let energySum = 0
  let count = 0
  for (const level of levels) {
    if (!Number.isFinite(level)) continue
    const safe = clamp(level, SILENCE_DBFS, ANALYSER_MAX_DB)
    energySum += 10 ** (safe / 10)
    count++
  }
  if (count === 0 || energySum <= 0) return SILENCE_DBFS
  return clamp(10 * Math.log10(energySum / count), SILENCE_DBFS, ANALYSER_MAX_DB)
}

/**
 * Returns a percentile from a numeric sample set (0..1). Invalid values are ignored.
 */
export function percentile(values: readonly number[], fraction: number): number {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b)
  if (sorted.length === 0) return SILENCE_DBFS
  const index = clamp(Math.floor((sorted.length - 1) * clamp(fraction, 0, 1)), 0, sorted.length - 1)
  return sorted[index]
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
 * Finds the dominant frequency in float FFT data (already in dBFS) using
 * parabolic interpolation for sub-bin accuracy.
 */
export function findDominantFrequency(
  fftData: Float32Array,
  sampleRate: number,
  fftSize: number
): DominantFrequencyInfo | null {
  const binCount = fftData.length
  if (binCount === 0 || fftSize <= 0 || sampleRate <= 0) return null

  const minBin = Math.max(1, Math.floor((20 * fftSize) / sampleRate))
  const maxBin = Math.min(binCount - 1, Math.floor((20000 * fftSize) / sampleRate))
  let maxVal = -Infinity
  let peakBin = -1

  for (let i = minBin; i <= maxBin; i++) {
    if (fftData[i] > maxVal) {
      maxVal = fftData[i]
      peakBin = i
    }
  }

  if (peakBin === -1 || !Number.isFinite(maxVal) || maxVal < -95) return null

  let exactBin = peakBin
  if (peakBin > minBin && peakBin < maxBin) {
    const alpha = fftData[peakBin - 1]
    const beta = fftData[peakBin]
    const gamma = fftData[peakBin + 1]
    const denom = alpha - 2 * beta + gamma
    if (Number.isFinite(denom) && Math.abs(denom) > 1e-9) {
      const delta = (0.5 * (alpha - gamma)) / denom
      exactBin = peakBin + clamp(delta, -0.5, 0.5)
    }
  }

  const freqHz = (exactBin * sampleRate) / fftSize
  const noteInfo = frequencyToNote(freqHz)

  return {
    frequencyHz: Math.round(freqHz * 10) / 10,
    noteName: noteInfo.noteName,
    centsOffset: noteInfo.centsOffset,
    magnitudeDb: Math.round(maxVal * 10) / 10,
  }
}

/**
 * Identifies the top N prominent local peaks in float FFT data (already in dBFS).
 */
export function findTopPeaks(
  fftData: Float32Array,
  sampleRate: number,
  fftSize: number,
  topN = 4
): SpectralPeak[] {
  const binCount = fftData.length
  if (binCount < 3 || fftSize <= 0 || sampleRate <= 0) return []

  const minBin = Math.max(1, Math.floor((25 * fftSize) / sampleRate))
  const maxBin = Math.min(binCount - 2, Math.floor((16000 * fftSize) / sampleRate))
  const candidates: { bin: number; val: number }[] = []

  for (let i = minBin + 1; i <= maxBin; i++) {
    const val = fftData[i]
    if (val > -85 && val > fftData[i - 1] && val > fftData[i + 1]) {
      candidates.push({ bin: i, val })
    }
  }

  candidates.sort((a, b) => b.val - a.val)

  const selected: SpectralPeak[] = []
  const minBinSeparation = Math.max(2, Math.floor(binCount / 64))

  for (const cand of candidates) {
    const isTooClose = selected.some(
      (s) => Math.abs((s.frequencyHz * fftSize) / sampleRate - cand.bin) < minBinSeparation
    )
    if (!isTooClose) {
      selected.push({
        frequencyHz: Math.round(((cand.bin * sampleRate) / fftSize) * 10) / 10,
        magnitudeDb: Math.round(cand.val * 10) / 10,
      })
      if (selected.length >= topN) break
    }
  }

  return selected
}

function dbToMagnitude(dbfs: number): number {
  if (!Number.isFinite(dbfs) || dbfs <= SILENCE_DBFS) return 0
  return 10 ** (clamp(dbfs, ANALYSER_MIN_DB + 1, ANALYSER_MAX_DB) / 20)
}

/**
 * Computes Spectral Centroid (the "center of gravity" of the spectrum in Hz).
 */
export function computeSpectralCentroid(
  fftData: Float32Array,
  sampleRate: number,
  fftSize: number
): number {
  let weightedSum = 0
  let totalWeight = 0

  for (let i = 1; i < fftData.length; i++) {
    const magnitude = dbToMagnitude(fftData[i])
    if (magnitude > 0) {
      const freq = (i * sampleRate) / fftSize
      weightedSum += freq * magnitude
      totalWeight += magnitude
    }
  }

  return totalWeight > 0 ? Math.round(weightedSum / totalWeight) : 0
}

/**
 * Computes Spectral Flatness (Wiener entropy).
 * 0.0 = tonal, 1.0 = broadband/flat noise. Reported as a heuristic.
 */
export function computeSpectralFlatness(fftData: Float32Array): number {
  const n = fftData.length
  if (n === 0) return 0

  let sum = 0
  let logSum = 0
  let count = 0

  for (let i = 1; i < n; i++) {
    const magnitude = dbToMagnitude(fftData[i])
    if (magnitude <= 1e-7) continue
    const value = magnitude + 1e-9
    sum += value
    logSum += Math.log(value)
    count++
  }

  if (count === 0 || sum <= 0) return 0

  const arithmeticMean = sum / count
  const geometricMean = Math.exp(logSum / count)
  const flatness = geometricMean / arithmeticMean

  return clamp(Math.round(flatness * 1000) / 1000, 0, 1)
}

/**
 * Computes Spectral Bandwidth (variance of frequencies around the centroid).
 */
export function computeSpectralBandwidth(
  fftData: Float32Array,
  centroidHz: number,
  sampleRate: number,
  fftSize: number
): number {
  let weightedVariance = 0
  let totalWeight = 0

  for (let i = 1; i < fftData.length; i++) {
    const magnitude = dbToMagnitude(fftData[i])
    if (magnitude > 0) {
      const freq = (i * sampleRate) / fftSize
      const diff = freq - centroidHz
      weightedVariance += diff * diff * magnitude
      totalWeight += magnitude
    }
  }

  return totalWeight > 0 ? Math.round(Math.sqrt(weightedVariance / totalWeight)) : 0
}

/**
 * Computes Low-to-High frequency energy ratio.
 * Low: 20 Hz to 500 Hz; High: 2000 Hz to the displayed Nyquist limit.
 */
export function computeLowHighRatio(
  fftData: Float32Array,
  sampleRate: number,
  fftSize: number
): number {
  const lowEndBin = Math.floor((500 * fftSize) / sampleRate)
  const highStartBin = Math.floor((2000 * fftSize) / sampleRate)

  let lowEnergy = 0
  for (let i = 1; i < Math.min(fftData.length, lowEndBin); i++) {
    if (Number.isFinite(fftData[i]) && fftData[i] > -90) {
      lowEnergy += 10 ** (clamp(fftData[i], SILENCE_DBFS, ANALYSER_MAX_DB) / 10)
    }
  }

  let highEnergy = 0
  const highEndBin = Math.min(fftData.length, Math.floor((16000 * fftSize) / sampleRate))
  for (let i = highStartBin; i < highEndBin; i++) {
    if (Number.isFinite(fftData[i]) && fftData[i] > -90) {
      highEnergy += 10 ** (clamp(fftData[i], SILENCE_DBFS, ANALYSER_MAX_DB) / 10)
    }
  }

  if (lowEnergy === 0 && highEnergy === 0) return 1
  if (highEnergy === 0) return 10
  return Math.round(clamp(lowEnergy / highEnergy, 0, 99) * 10) / 10
}

/**
 * Detects persistent background hums such as 50/60 Hz mains, 100/120 Hz
 * rectifier hum, or an 80 Hz fan tone. This is a heuristic, not a diagnosis.
 */
export function detectStableHum(
  fftData: Float32Array,
  sampleRate: number,
  fftSize: number
): number | null {
  const humCandidates = [50, 60, 80, 100, 120]

  for (const targetHz of humCandidates) {
    const centerBin = Math.round((targetHz * fftSize) / sampleRate)
    if (centerBin >= 1 && centerBin < fftData.length - 1) {
      const energy = fftData[centerBin]
      const ambient = (fftData[centerBin - 1] + fftData[centerBin + 1]) / 2
      if (energy > -60 && energy > ambient + 6) {
        return targetHz
      }
    }
  }

  return null
}

/**
 * Compares a byte spectral profile with a stored baseline profile.
 * Returns a 0..100 mean absolute percentage difference.
 */
export function computeProfileDrift(
  currentProfile: readonly number[],
  baselineProfile: readonly number[]
): number {
  const count = Math.min(currentProfile.length, baselineProfile.length)
  if (count === 0) return 0
  let difference = 0
  for (let i = 0; i < count; i++) {
    difference += Math.abs(currentProfile[i] - baselineProfile[i])
  }
  return Math.round((difference / count / 255) * 1000) / 10
}

function createEvent(
  now: number,
  type: SoundEventType,
  label: string,
  peakDbfs: number,
  durationMs: number,
  confidence: number,
  dominantHz?: number
): SoundEvent {
  return {
    id: `ev-${now}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: now,
    timestampFormatted: new Date(now).toTimeString().split(' ')[0],
    type,
    label,
    peakDbfs: Math.round(peakDbfs * 10) / 10,
    durationMs,
    confidence,
    dominantHz,
  }
}

/**
 * Heuristic real-time event detector. Detects amplitude/spectral-change
 * patterns, not semantic sound identity.
 */
export class SoundEventDetector {
  private lastTriggerTime = 0
  private runningLevelHistory: number[] = []
  private sustainedStartTime = 0
  private isSustainedActive = false
  private sustainedEventEmitted = false

  public reset(): void {
    this.lastTriggerTime = 0
    this.runningLevelHistory = []
    this.sustainedStartTime = 0
    this.isSustainedActive = false
    this.sustainedEventEmitted = false
  }

  public evaluateFrame(
    timestamp: number,
    currentRmsDbfs: number,
    peakDbfs: number,
    dominantHz: number | undefined,
    spectralFlatness: number,
    sensitivity: number,
    cooldownMs: number
  ): SoundEvent | null {
    if (!Number.isFinite(currentRmsDbfs)) return null

    this.runningLevelHistory.push(currentRmsDbfs)
    if (this.runningLevelHistory.length > 100) {
      this.runningLevelHistory.shift()
    }
    if (this.runningLevelHistory.length < 5) return null

    const sorted = [...this.runningLevelHistory].sort((a, b) => a - b)
    const baselineDbfs = sorted[Math.floor(sorted.length / 2)]
    const deltaThresholdDb = 28 - clamp(sensitivity, 1, 10) * 2.2
    const levelJump = currentRmsDbfs - baselineDbfs
    const now = timestamp
    const effectiveCooldown = Math.max(0, cooldownMs)

    if (levelJump > deltaThresholdDb && currentRmsDbfs > -45) {
      if (now - this.lastTriggerTime > effectiveCooldown) {
        this.lastTriggerTime = now

        let type: SoundEventType = 'transient'
        let label = 'Transient impulse (heuristic)'
        let confidence = 75

        if (
          dominantHz &&
          dominantHz >= 150 &&
          dominantHz <= 3500 &&
          spectralFlatness > 0.15 &&
          spectralFlatness < 0.6
        ) {
          type = 'speech-like'
          label = 'Speech-like harmonic burst (heuristic)'
          confidence = 55
        } else if (peakDbfs > -3) {
          label = 'High-impact transient'
          confidence = 85
        }

        return createEvent(now, type, label, peakDbfs, 120, confidence, dominantHz)
      }
    }

    const onset = currentRmsDbfs > baselineDbfs + 8 && currentRmsDbfs > -48
    const released = currentRmsDbfs <= baselineDbfs + 4 || currentRmsDbfs <= -52

    if (onset) {
      if (!this.isSustainedActive) {
        this.isSustainedActive = true
        this.sustainedStartTime = now
        this.sustainedEventEmitted = false
      } else if (!this.sustainedEventEmitted) {
        const duration = now - this.sustainedStartTime
        if (duration > 1500 && now - this.lastTriggerTime > effectiveCooldown * 2) {
          this.lastTriggerTime = now
          this.sustainedEventEmitted = true
          const isTone = spectralFlatness < 0.15
          return createEvent(
            now,
            'sustained',
            isTone
              ? `Sustained tone ~${Math.round(dominantHz || 0)} Hz (heuristic)`
              : 'Sustained ambient level (heuristic)',
            peakDbfs,
            duration,
            isTone ? 70 : 60,
            dominantHz
          )
        }
      }
    } else if (released) {
      this.isSustainedActive = false
      this.sustainedStartTime = 0
      this.sustainedEventEmitted = false
    }

    return null
  }
}

export interface AmbientChange {
  direction: 'above' | 'below'
  deltaDb: number
  centroidDeltaHz: number
  profileDrift: number
  durationMs: number
}

/**
 * Baseline-relative ambient change detector with hysteresis and one-shot alerts.
 */
export class AmbientChangeDetector {
  private candidateDirection: 'above' | 'below' | null = null
  private candidateSince = 0
  private lastAlertTime = 0
  private lastAlertedDirection: 'above' | 'below' | null = null
  private readonly onsetDb: number
  private readonly releaseDb: number
  private readonly holdMs: number
  private readonly cooldownMs: number
  private readonly profileDriftThreshold: number

  public constructor(
    onsetDb = 6,
    releaseDb = 3,
    holdMs = 2000,
    cooldownMs = 30000,
    profileDriftThreshold = 15
  ) {
    this.onsetDb = onsetDb
    this.releaseDb = releaseDb
    this.holdMs = holdMs
    this.cooldownMs = cooldownMs
    this.profileDriftThreshold = profileDriftThreshold
  }

  public reset(): void {
    this.candidateDirection = null
    this.candidateSince = 0
    this.lastAlertTime = 0
    this.lastAlertedDirection = null
  }

  public evaluate(
    timestamp: number,
    currentRmsDbfs: number,
    baselineRmsDbfs: number,
    currentCentroidHz: number,
    baselineCentroidHz: number,
    profileDrift = 0
  ): AmbientChange | null {
    if (!Number.isFinite(currentRmsDbfs) || !Number.isFinite(baselineRmsDbfs)) return null

    const deltaDb = currentRmsDbfs - baselineRmsDbfs
    const centroidDeltaHz = currentCentroidHz - baselineCentroidHz
    const isAbove = deltaDb >= this.onsetDb || profileDrift >= this.profileDriftThreshold
    const isBelow = deltaDb <= -this.onsetDb
    const direction = isAbove ? 'above' : isBelow ? 'below' : null
    const isReleased =
      Math.abs(deltaDb) <= this.releaseDb && profileDrift < this.profileDriftThreshold * 0.6

    if (!direction || isReleased) {
      this.candidateDirection = null
      this.candidateSince = 0
      if (isReleased) this.lastAlertedDirection = null
      return null
    }

    if (direction !== this.candidateDirection) {
      this.candidateDirection = direction
      this.candidateSince = timestamp
      return null
    }

    const heldFor = timestamp - this.candidateSince
    if (
      heldFor >= this.holdMs &&
      this.lastAlertedDirection !== direction &&
      timestamp - this.lastAlertTime >= this.cooldownMs
    ) {
      this.lastAlertedDirection = direction
      this.lastAlertTime = timestamp
      return {
        direction,
        deltaDb: Math.round(deltaDb * 10) / 10,
        centroidDeltaHz: Math.round(centroidDeltaHz),
        profileDrift,
        durationMs: heldFor,
      }
    }

    return null
  }
}
