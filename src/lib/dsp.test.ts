import { describe, expect, it } from 'vitest'
import {
  AmbientChangeDetector,
  SoundEventDetector,
  assessSignalHealth,
  byteToDBFS,
  clamp,
  computeEnergyLeq,
  computeLowHighRatio,
  computePeak,
  computeProfileDrift,
  computeRMS,
  computeSpectralCentroid,
  computeSpectralFlatness,
  dbfsToByte,
  dbfsToLinear,
  findDominantFrequency,
  findTopPeaks,
  frequencyToNote,
  linearToDBFS,
  percentile,
} from './dsp'

const SAMPLE_RATE = 48_000
const FFT_SIZE = 2048
const BIN_HZ = SAMPLE_RATE / FFT_SIZE

function spectrumWithPeaks(peaks: Record<number, number>): Float32Array {
  const data = new Float32Array(FFT_SIZE / 2).fill(-100)
  for (const [bin, db] of Object.entries(peaks)) {
    data[Number(bin)] = db
  }
  return data
}

function quietSpectrum(): Float32Array {
  return new Float32Array(FFT_SIZE / 2).fill(-Infinity)
}

describe('decibel conversions and analyser byte mapping', () => {
  it('converts linear amplitude to relative dBFS', () => {
    expect(linearToDBFS(1)).toBe(0)
    expect(linearToDBFS(0.5)).toBeCloseTo(-6.0206, 3)
    expect(linearToDBFS(0.00001)).toBe(-100)
    expect(linearToDBFS(0)).toBe(-100)
    expect(linearToDBFS(Number.NaN)).toBe(-100)
    expect(linearToDBFS(2)).toBe(0)
  })

  it('converts dBFS back to linear amplitude and clamps at the floor', () => {
    expect(dbfsToLinear(0)).toBe(1)
    expect(dbfsToLinear(-6.0206)).toBeCloseTo(0.5, 4)
    expect(dbfsToLinear(-100)).toBe(0)
    expect(dbfsToLinear(-120)).toBe(0)
  })

  it('maps analyser bytes and dBFS consistently', () => {
    expect(byteToDBFS(0)).toBe(-100)
    expect(byteToDBFS(255)).toBe(0)
    expect(byteToDBFS(127.5)).toBe(-50)
    expect(byteToDBFS(-1)).toBe(-100)
    expect(byteToDBFS(300)).toBe(0)
    expect(byteToDBFS(Number.NaN)).toBe(-100)
    expect(dbfsToByte(-100)).toBe(0)
    expect(dbfsToByte(0)).toBe(255)
    expect(dbfsToByte(-50)).toBe(128)
    expect(dbfsToByte(-200)).toBe(0)
    expect(dbfsToByte(20)).toBe(255)
  })
})

describe('time-domain measurements', () => {
  it('calculates RMS and sample peak of a deterministic sine wave', () => {
    const samples = new Float32Array(480)
    for (let index = 0; index < samples.length; index++) {
      samples[index] = 0.5 * Math.sin((2 * Math.PI * 100 * index) / SAMPLE_RATE)
    }

    expect(computeRMS(samples)).toBeCloseTo(0.5 / Math.SQRT2, 5)
    expect(computePeak(samples)).toBeCloseTo(0.5, 6)
    expect(linearToDBFS(computeRMS(samples))).toBeCloseTo(-9.0309, 3)
  })

  it('treats silence and invalid samples safely', () => {
    expect(computeRMS(new Float32Array())).toBe(0)
    expect(computePeak(new Float32Array())).toBe(0)
    expect(computeRMS(new Float32Array(32))).toBe(0)
    expect(computePeak(new Float32Array(32))).toBe(0)

    const invalid = new Float32Array([Number.NaN, Infinity, -Infinity, 0.5, -0.5])
    expect(computeRMS(invalid)).toBeCloseTo(Math.sqrt(0.5 / 5), 6)
    expect(computePeak(invalid)).toBe(0.5)
  })

  it('classifies signal health from peak and RMS levels', () => {
    expect(assessSignalHealth(-0.1, -3)).toBe('clipping')
    expect(assessSignalHealth(-3, -10)).toBe('hot')
    expect(assessSignalHealth(-30, -70)).toBe('silent')
    expect(assessSignalHealth(-30, -50)).toBe('quiet')
    expect(assessSignalHealth(-20, -35)).toBe('optimal')
  })
})

describe('frequency-domain measurements', () => {
  it('maps FFT bins to hertz with parabolic interpolation', () => {
    const data = spectrumWithPeaks({ 100: -20 })
    const dominant = findDominantFrequency(data, SAMPLE_RATE, FFT_SIZE)

    expect(dominant).not.toBeNull()
    expect(dominant?.frequencyHz).toBeCloseTo(100 * BIN_HZ, 0)
    expect(dominant?.magnitudeDb).toBe(-20)
  })

  it('finds separated top peaks and rejects quiet or invalid spectra', () => {
    const peaks = findTopPeaks(spectrumWithPeaks({ 100: -20, 300: -30, 102: -25 }), SAMPLE_RATE, FFT_SIZE)
    expect(peaks).toHaveLength(2)
    expect(peaks[0].frequencyHz).toBeCloseTo(100 * BIN_HZ, 0)
    expect(peaks[1].frequencyHz).toBeCloseTo(300 * BIN_HZ, 0)

    expect(findTopPeaks(quietSpectrum(), SAMPLE_RATE, FFT_SIZE)).toEqual([])
    expect(findDominantFrequency(quietSpectrum(), SAMPLE_RATE, FFT_SIZE)).toBeNull()
    expect(findTopPeaks(new Float32Array(), SAMPLE_RATE, FFT_SIZE)).toEqual([])
    expect(findDominantFrequency(new Float32Array(), SAMPLE_RATE, FFT_SIZE)).toBeNull()
    expect(findTopPeaks(spectrumWithPeaks({}), 0, FFT_SIZE)).toEqual([])
  })

  it('converts a known frequency to a note and cent offset', () => {
    expect(frequencyToNote(440)).toEqual({ noteName: 'A4', centsOffset: 0 })
    expect(frequencyToNote(880)).toEqual({ noteName: 'A5', centsOffset: 0 })
    expect(frequencyToNote(0).noteName).toBe('--')
  })

  it('returns silence-safe centroid and flatness values', () => {
    expect(computeSpectralCentroid(quietSpectrum(), SAMPLE_RATE, FFT_SIZE)).toBe(0)
    expect(computeSpectralFlatness(quietSpectrum())).toBe(0)
    expect(computeSpectralCentroid(new Float32Array(), SAMPLE_RATE, FFT_SIZE)).toBe(0)
    expect(computeSpectralFlatness(new Float32Array())).toBe(0)

    const tone = spectrumWithPeaks({ 99: -60, 100: -20, 101: -60 })
    expect(computeSpectralCentroid(tone, SAMPLE_RATE, FFT_SIZE)).toBeCloseTo(100 * BIN_HZ, 0)
    expect(computeSpectralFlatness(tone)).toBeLessThan(0.5)
  })

  it('handles low/high energy ratios without negative or infinite values', () => {
    expect(computeLowHighRatio(quietSpectrum(), SAMPLE_RATE, FFT_SIZE)).toBe(1)

    const lowTone = spectrumWithPeaks({ 20: -20 })
    expect(computeLowHighRatio(lowTone, SAMPLE_RATE, FFT_SIZE)).toBe(10)

    const highTone = spectrumWithPeaks({ 500: -20 })
    expect(computeLowHighRatio(highTone, SAMPLE_RATE, FFT_SIZE)).toBe(0)
  })

  it('compares byte-scaled profiles without mutating them', () => {
    const baseline = [10, 20, 30]
    const current = [20, 20, 40]
    const original = [...current]

    expect(computeProfileDrift(baseline, baseline)).toBe(0)
    expect(computeProfileDrift(current, baseline)).toBeGreaterThan(0)
    expect(current).toEqual(original)
    expect(computeProfileDrift([], baseline)).toBe(0)
  })
})

describe('energy and percentile calculations', () => {
  it('uses energy, not arithmetic dB averaging, for Leq', () => {
    expect(computeEnergyLeq([-20, -20])).toBeCloseTo(-20, 6)
    expect(computeEnergyLeq([-20, -30])).toBeCloseTo(
      10 * Math.log10((10 ** -2 + 10 ** -3) / 2),
      6
    )
    expect(computeEnergyLeq([-100, -100])).toBe(-100)
  })

  it('handles empty and invalid Leq inputs', () => {
    expect(computeEnergyLeq([])).toBe(-100)
    expect(computeEnergyLeq([Number.NaN, Infinity, -Infinity])).toBe(-100)
    expect(computeEnergyLeq([5, Number.NaN])).toBe(0)
  })

  it('returns the requested percentile without mutating the source', () => {
    const values = [4, 1, 3, 2, Number.NaN]
    expect(percentile(values, 0)).toBe(1)
    expect(percentile(values, 0.5)).toBe(2)
    expect(percentile(values, 1)).toBe(4)
    expect(percentile([], 0.1)).toBe(-100)
    expect(values).toEqual([4, 1, 3, 2, Number.NaN])
  })
})

describe('event detection', () => {
  it('detects an isolated onset and enforces cooldown before rearming', () => {
    const detector = new SoundEventDetector()

    for (let index = 0; index < 10; index++) {
      expect(detector.evaluateFrame(index * 50, -60, -58, 500, 0.4, 6, 1000)).toBeNull()
    }

    const first = detector.evaluateFrame(5000, -20, -15, 900, 0.8, 6, 1000)
    expect(first?.type).toBe('transient')
    expect(first?.peakDbfs).toBe(-15)

    expect(detector.evaluateFrame(5500, -20, -15, 900, 0.8, 6, 1000)).toBeNull()
    expect(detector.evaluateFrame(6100, -20, -15, 900, 0.8, 6, 1000)).not.toBeNull()
  })

  it('detects a sustained level only after the hold time and rearm', () => {
    const detector = new SoundEventDetector()

    for (let index = 0; index < 10; index++) {
      detector.evaluateFrame(index * 50, -60, -58, 500, 0.4, 6, 1000)
    }

    let sustained = null as ReturnType<SoundEventDetector['evaluateFrame']>
    for (let index = 1; index <= 150; index++) {
      const level = -60 + index * 0.2
      const event = detector.evaluateFrame(500 + index * 50, level, level + 4, 1000, 0.05, 6, 1000)
      if (event && !sustained) sustained = event
    }

    expect(sustained?.type).toBe('sustained')
    expect(sustained?.label).toContain('Sustained tone')
    expect(sustained?.durationMs).toBeGreaterThan(1500)
  })

  it('resets baseline, sustained and cooldown state', () => {
    const detector = new SoundEventDetector()
    for (let index = 0; index < 10; index++) {
      detector.evaluateFrame(index * 50, -60, -58, 500, 0.4, 6, 0)
    }
    expect(detector.evaluateFrame(1000, -20, -15, 900, 0.8, 6, 0)).not.toBeNull()

    detector.reset()
    for (let index = 0; index < 10; index++) {
      detector.evaluateFrame(2000 + index * 50, -60, -58, 500, 0.4, 6, 0)
    }
    expect(detector.evaluateFrame(4000, -20, -15, 900, 0.8, 6, 0)).not.toBeNull()
  })

  it('detects, holds and re-arms ambient changes with hysteresis', () => {
    const detector = new AmbientChangeDetector(6, 3, 2000, 0, 15)
    expect(detector.evaluate(0, -60, -60, 1000, 1000)).toBeNull()
    expect(detector.evaluate(1000, -50, -60, 1000, 1000)).toBeNull()
    expect(detector.evaluate(2999, -50, -60, 1000, 1000)).toBeNull()

    const alert = detector.evaluate(4000, -50, -60, 1000, 1000)
    expect(alert?.direction).toBe('above')
    expect(alert?.deltaDb).toBe(10)

    expect(detector.evaluate(5000, -59, -60, 1000, 1000)).toBeNull()
    expect(detector.evaluate(7000, -50, -60, 1000, 1000)).toBeNull()
    const rearmed = detector.evaluate(9100, -50, -60, 1000, 1000)
    expect(rearmed?.direction).toBe('above')
  })

  it('clamps helper values', () => {
    expect(clamp(5, 0, 3)).toBe(3)
    expect(clamp(-1, 0, 3)).toBe(0)
    expect(clamp(2, 0, 3)).toBe(2)
  })
})
