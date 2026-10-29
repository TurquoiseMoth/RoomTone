import { describe, expect, it } from 'vitest'
import {
  baselineLevelDeltaDbfs,
  getBaselineCompatibility,
  normalizeRoomBaseline,
} from './baselines'
import {
  buildSpectralProfile,
  SPECTRAL_PROFILE_MAX_HZ,
  SPECTRAL_PROFILE_VERSION,
  spectralProfileMaxHz,
} from './analysisBuffers'
import type { RoomBaseline } from '../types/audio'

function baseline(overrides: Partial<RoomBaseline> = {}): RoomBaseline {
  return {
    id: 'baseline',
    createdAt: 1000,
    roomName: 'Test room',
    ambientRmsDbfs: -50,
    noiseFloorDbfs: -60,
    spectralCentroidHz: 900,
    spectralProfile: new Array(64).fill(20),
    sampleRate: 48_000,
    fftSize: 2048,
    referenceLevelDb: 0,
    profileVersion: SPECTRAL_PROFILE_VERSION,
    profileBins: 64,
    profileMinHz: 20,
    profileMaxHz: SPECTRAL_PROFILE_MAX_HZ,
    ...overrides,
  }
}

describe('baseline compatibility', () => {
  it('uses physical log bands across different FFT sizes', () => {
    const rate = 48_000
    const toneAtOneKhz = (fftSize: number) => {
      const bytes = new Uint8Array(fftSize / 2)
      bytes[Math.round((1000 * fftSize) / rate)] = 255
      return buildSpectralProfile(bytes, 64, rate, fftSize)
    }

    const small = toneAtOneKhz(1024)
    const large = toneAtOneKhz(2048)
    const smallPeak = small.indexOf(Math.max(...small))
    const largePeak = large.indexOf(Math.max(...large))
    expect(Math.abs(smallPeak - largePeak)).toBeLessThanOrEqual(1)
    expect(spectralProfileMaxHz(16_000)).toBe(8000)
  })

  it('normalizes level deltas across different reference trims', () => {
    expect(baselineLevelDeltaDbfs(-45, 5, baseline({ ambientRmsDbfs: -55 }))).toBe(
      5
    )
  })

  it('flags legacy or differently configured profiles as approximate', () => {
    expect(
      getBaselineCompatibility(
        baseline({ profileVersion: 1 }),
        { sampleRate: 48_000, fftSize: 2048, referenceLevelDb: 0 }
      ).driftStatus
    ).toBe('approximate')
    expect(
      getBaselineCompatibility(baseline(), {
        sampleRate: 16_000,
        fftSize: 1024,
        referenceLevelDb: 3,
      }).driftStatus
    ).toBe('approximate')
    expect(
      getBaselineCompatibility(baseline({ spectralProfile: [] }), {
        sampleRate: 48_000,
        fftSize: 2048,
        referenceLevelDb: 0,
      })
    ).toMatchObject({ driftStatus: 'unsupported', levelComparable: true })
  })

  it('sanitizes corrupted persisted baselines', () => {
    const normalized = normalizeRoomBaseline({
      ...baseline(),
      id: '  bad\u0000id  ',
      roomName: '\u0000',
      ambientRmsDbfs: -500,
      spectralProfile: [Number.NaN, 999, -4],
    })
    expect(normalized.id).toBe('badid')
    expect(normalized.roomName).toBe('Untitled baseline')
    expect(normalized.ambientRmsDbfs).toBe(-100)
    expect(normalized.spectralProfile).toEqual([255, 0])
  })
})
