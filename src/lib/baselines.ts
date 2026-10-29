/** Baseline normalization and measurement-compatibility helpers. */

import type { RoomBaseline } from '../types/audio'
import {
  SPECTRAL_PROFILE_BINS,
  SPECTRAL_PROFILE_MAX_HZ,
  SPECTRAL_PROFILE_MIN_HZ,
  SPECTRAL_PROFILE_VERSION,
} from './analysisBuffers'
import { clamp } from './dsp'
import { cleanDisplayText } from './text'

export type BaselineDriftStatus = 'comparable' | 'approximate' | 'unsupported'

export interface BaselineCompatibility {
  driftStatus: BaselineDriftStatus
  levelComparable: boolean
  notes: string[]
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function normalizeRoomBaseline(raw: RoomBaseline): RoomBaseline {
  const profile = Array.isArray(raw?.spectralProfile)
    ? raw.spectralProfile
        .filter((value) => Number.isFinite(value))
        .slice(0, 4096)
        .map((value) => Math.round(clamp(value, 0, 255)))
    : []
  const profileBins = Math.round(finiteOr(raw?.profileBins, profile.length || SPECTRAL_PROFILE_BINS))
  const profileMinHz = finiteOr(raw?.profileMinHz, SPECTRAL_PROFILE_MIN_HZ)
  const profileMaxHz = finiteOr(raw?.profileMaxHz, SPECTRAL_PROFILE_MAX_HZ)

  return {
    id:
      typeof raw?.id === 'string' && raw.id.trim()
        ? cleanDisplayText(raw.id, 'legacy-baseline', 200)
        : 'legacy-baseline',
    createdAt: finiteOr(raw?.createdAt, 0),
    roomName: cleanDisplayText(raw?.roomName, 'Untitled baseline', 100),
    ambientRmsDbfs: clamp(finiteOr(raw?.ambientRmsDbfs, -100), -100, 0),
    noiseFloorDbfs: clamp(finiteOr(raw?.noiseFloorDbfs, -100), -100, 0),
    spectralCentroidHz: Math.max(0, Math.round(finiteOr(raw?.spectralCentroidHz, 0))),
    spectralProfile: profile,
    sampleRate:
      Number.isFinite(raw?.sampleRate) && Number(raw.sampleRate) > 0
        ? Number(raw.sampleRate)
        : undefined,
    fftSize:
      Number.isFinite(raw?.fftSize) && Number(raw.fftSize) > 0
        ? Number(raw.fftSize)
        : undefined,
    deviceLabel:
      typeof raw?.deviceLabel === 'string' && raw.deviceLabel.trim()
        ? cleanDisplayText(raw.deviceLabel, 'Unknown input device', 120)
        : undefined,
    referenceLevelDb: Math.round(clamp(finiteOr(raw?.referenceLevelDb, 0), -20, 20)),
    profileVersion: Math.round(finiteOr(raw?.profileVersion, 0)),
    profileBins,
    profileMinHz,
    profileMaxHz,
  }
}

/**
 * Determines whether a stored profile can be compared with the current capture
 * configuration. Fixed-band profiles are comparable across FFT sizes; missing
 * metadata or a lower current Nyquist range is reported as approximate.
 */
export function getBaselineCompatibility(
  baseline: RoomBaseline,
  current: { sampleRate: number; fftSize: number; referenceLevelDb: number }
): BaselineCompatibility {
  const notes: string[] = []
  const profile = baseline.spectralProfile
  if (profile.length === 0) {
    return {
      driftStatus: 'unsupported',
      levelComparable: Number.isFinite(baseline.ambientRmsDbfs),
      notes: ['The stored baseline has no spectral profile. Level comparison only.'],
    }
  }

  const profileVersion = baseline.profileVersion ?? 0
  const profileMaxHz = baseline.profileMaxHz ?? SPECTRAL_PROFILE_MAX_HZ
  const currentMaxHz = Math.min(SPECTRAL_PROFILE_MAX_HZ, current.sampleRate / 2)
  let driftStatus: BaselineDriftStatus = 'comparable'

  if (profileVersion !== SPECTRAL_PROFILE_VERSION) {
    driftStatus = 'approximate'
    notes.push('This baseline was stored with an older spectral profile format.')
  }
  if (!baseline.sampleRate || !baseline.fftSize) {
    driftStatus = 'approximate'
    notes.push('The baseline is missing its original sample rate or FFT size.')
  } else if (baseline.fftSize !== current.fftSize) {
    driftStatus = 'approximate'
    notes.push(
      `Baseline FFT ${baseline.fftSize} differs from current FFT ${current.fftSize}; spectral detail is approximate.`
    )
  }
  if (baseline.sampleRate && baseline.sampleRate !== current.sampleRate) {
    driftStatus = 'approximate'
    notes.push(
      `Baseline input rate ${baseline.sampleRate} Hz differs from current ${current.sampleRate} Hz.`
    )
  }
  if (profileMaxHz > currentMaxHz + 1) {
    driftStatus = 'approximate'
    notes.push(
      `Bands above ${Math.round(currentMaxHz)} Hz are unavailable at the current Nyquist limit.`
    )
  }
  if ((baseline.referenceLevelDb ?? 0) !== current.referenceLevelDb) {
    notes.push('Level deltas normalize each recording to its own reference offset.')
  }
  if (baseline.deviceLabel) {
    notes.push(`Baseline input: ${baseline.deviceLabel}.`)
  }

  return {
    driftStatus,
    levelComparable: Number.isFinite(baseline.ambientRmsDbfs),
    notes,
  }
}

export function baselineLevelDeltaDbfs(
  currentRmsDbfs: number,
  currentReferenceLevelDb: number,
  baseline: RoomBaseline
): number {
  const currentUnadjusted = currentRmsDbfs - currentReferenceLevelDb
  const baselineUnadjusted = baseline.ambientRmsDbfs - (baseline.referenceLevelDb ?? 0)
  return Math.round((currentUnadjusted - baselineUnadjusted) * 10) / 10
}
