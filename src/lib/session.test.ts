import { describe, expect, it } from 'vitest'
import {
  SessionAccumulator,
  downsampleTimeline,
  makeSessionId,
  normalizeSavedSession,
  sessionDurationSeconds,
  sortSessionsByCreatedAt,
} from './session'
import type { SavedSession } from '../types/audio'
import type { SessionSample } from './session'

function sample(overrides: Partial<SessionSample> = {}): SessionSample {
  return {
    rmsDbfs: -40,
    peakDbfs: -30,
    dominantHz: 1000,
    spectralCentroidHz: 1500,
    spectralFlatness: 0.2,
    ...overrides,
  }
}

function savedSession(id: string, createdAt: number): SavedSession {
  return {
    id,
    name: id,
    createdAt,
    durationSeconds: 1,
    deviceLabel: 'Test microphone',
    sampleRate: 48_000,
    fftSize: 2048,
    metricsSummary: {
      minDbfs: -40,
      maxDbfs: -40,
      peakDbfs: -30,
      avgDbfs: -40,
      leqDbfs: -40,
      noiseFloorDbfs: -40,
      dominantHz: 1000,
      spectralCentroidHz: 1500,
      spectralFlatness: 0.2,
      sampleCount: 1,
    },
    timeline: [],
    events: [],
    hasAudioRecording: false,
  }
}

describe('recording-scoped aggregation', () => {
  it('ignores samples before start and reports an empty summary', () => {
    const accumulator = new SessionAccumulator()
    accumulator.addSample(sample())
    expect(accumulator.getSampleCount()).toBe(0)
    expect(accumulator.getSummary()).toMatchObject({
      minDbfs: -100,
      maxDbfs: -100,
      peakDbfs: -100,
      leqDbfs: -100,
      noiseFloorDbfs: -100,
      sampleCount: 0,
    })
  })

  it('uses energy Leq and tracks peaks, floor and spectral means', () => {
    const accumulator = new SessionAccumulator()
    accumulator.start(1000)
    accumulator.addSample(sample({ rmsDbfs: -20, peakDbfs: -10, dominantHz: 1000 }))
    accumulator.addSample(
      sample({
        rmsDbfs: -30,
        peakDbfs: -25,
        dominantHz: 2000,
        spectralCentroidHz: 2500,
        spectralFlatness: 0.4,
      })
    )

    const summary = accumulator.getSummary()
    expect(summary.sampleCount).toBe(2)
    expect(summary.minDbfs).toBe(-30)
    expect(summary.maxDbfs).toBe(-20)
    expect(summary.peakDbfs).toBe(-10)
    expect(summary.leqDbfs).toBeCloseTo(-22.6, 1)
    expect(summary.avgDbfs).toBe(summary.leqDbfs)
    expect(summary.noiseFloorDbfs).toBe(-30)
    expect(summary.dominantHz).toBe(1500)
    expect(summary.spectralCentroidHz).toBe(2000)
    expect(summary.spectralFlatness).toBe(0.3)
  })

  it('does not let invalid samples corrupt valid aggregates', () => {
    const accumulator = new SessionAccumulator()
    accumulator.start(1000)
    accumulator.addSample(sample({ rmsDbfs: -40, spectralCentroidHz: Number.NaN }))
    accumulator.addSample(
      sample({
        rmsDbfs: Number.NaN,
        peakDbfs: -20,
        spectralFlatness: Number.NaN,
      })
    )
    accumulator.addSample(sample({ rmsDbfs: -50, spectralFlatness: 0.5 }))

    const summary = accumulator.getSummary()
    expect(summary.sampleCount).toBe(2)
    expect(summary.minDbfs).toBe(-50)
    expect(summary.maxDbfs).toBe(-40)
    expect(summary.spectralCentroidHz).toBe(1500)
    expect(summary.spectralFlatness).toBe(0.35)
  })

  it('resets all aggregated state', () => {
    const accumulator = new SessionAccumulator()
    accumulator.start(1000)
    accumulator.addSample(sample())
    accumulator.reset()

    expect(accumulator.getStartTime()).toBe(0)
    expect(accumulator.getSampleCount()).toBe(0)
    expect(accumulator.getSummary().sampleCount).toBe(0)
  })
})

describe('session identity and ordering', () => {
  it('creates IDs without collisions in a small batch', () => {
    const ids = new Set(Array.from({ length: 50 }, () => makeSessionId()))
    expect(ids.size).toBe(50)
  })

  it('sorts newest first without mutating the source', () => {
    const source = [savedSession('old', 10), savedSession('new', 30), savedSession('mid', 20)]
    const sorted = sortSessionsByCreatedAt(source)

    expect(sorted.map((session) => session.id)).toEqual(['new', 'mid', 'old'])
    expect(source.map((session) => session.id)).toEqual(['old', 'new', 'mid'])
  })

  it('creates honest durations from timestamps', () => {
    expect(sessionDurationSeconds(1000, 3500)).toBe(2.5)
    expect(sessionDurationSeconds(1000, 1000)).toBe(0)
    expect(sessionDurationSeconds(2000, 1000)).toBe(0)
    expect(sessionDurationSeconds(Number.NaN, 1000)).toBe(0)
  })
})

describe('persisted session normalization', () => {
  it('repairs missing metrics, timeline values and events', () => {
    const normalized = normalizeSavedSession({
      ...savedSession('legacy', 5000),
      name: '   ',
      endedAt: 8000,
      durationSeconds: Number.NaN,
      audioMimeType: 'audio/webm',
      metricsSummary: {
        avgDbfs: -42,
        sampleCount: Number.NaN,
      },
      timeline: [
        { timeOffsetSec: 2, rmsDbfs: -50, peakDbfs: -45, dominantHz: 100 },
        { timeOffsetSec: -1, rmsDbfs: -40, peakDbfs: -30, dominantHz: 200 },
        { timeOffsetSec: 1, rmsDbfs: Number.NaN, peakDbfs: -35, dominantHz: 300 },
      ],
      events: [
        {
          timestamp: Number.NaN,
          timestampFormatted: '',
          peakDbfs: Number.NaN,
          confidence: 160,
          durationMs: -5,
        },
      ],
    } as unknown as SavedSession)

    expect(normalized.name).toBe('Untitled session')
    expect(normalized.durationSeconds).toBe(3)
    expect(normalized.metricsSummary).toMatchObject({
      minDbfs: -42,
      maxDbfs: -42,
      peakDbfs: -42,
      avgDbfs: -42,
      leqDbfs: -42,
      noiseFloorDbfs: -42,
      dominantHz: 0,
      spectralCentroidHz: 0,
      spectralFlatness: 0,
      sampleCount: 2,
    })
    expect(normalized.timeline.map((point) => point.timeOffsetSec)).toEqual([1, 2])
    expect(normalized.timeline[0]).toMatchObject({
      rmsDbfs: -100,
      peakDbfs: -35,
      dominantHz: 300,
    })
    expect(normalized.events).toHaveLength(1)
    expect(normalized.events[0]).toMatchObject({
      id: 'legacy-5000',
      timestamp: 5000,
      peakDbfs: -100,
      durationMs: 0,
      confidence: 100,
    })
    expect(normalized.hasAudioRecording).toBe(false)
    expect(normalized.audioBlob).toBeUndefined()
  })

  it('preserves valid persisted fields and positive audio', () => {
    const audioBlob = new Blob(['audio'], { type: 'audio/webm' })
    const session = savedSession('valid', 9000)
    const normalized = normalizeSavedSession({ ...session, audioBlob })

    expect(normalized.id).toBe('valid')
    expect(normalized.name).toBe('valid')
    expect(normalized.metricsSummary).toEqual(session.metricsSummary)
    expect(normalized.hasAudioRecording).toBe(true)
    expect(normalized.audioBlob).toBe(audioBlob)
  })
})

describe('timeline retention', () => {
  it('downsamples large timelines while preserving endpoints', () => {
    const points = Array.from({ length: 200 }, (_, index) => ({
      timeOffsetSec: index / 4,
      rmsDbfs: -40,
      peakDbfs: -30,
      dominantHz: 100,
    }))
    const result = downsampleTimeline(points, 50)
    expect(result.downsampled).toBe(true)
    expect(result.points.length).toBeLessThanOrEqual(51)
    expect(result.points[0]).toEqual(points[0])
    expect(result.points[result.points.length - 1]).toEqual(points[points.length - 1])
  })
})
