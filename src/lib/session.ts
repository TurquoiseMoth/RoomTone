/** Pure helpers for recording-scoped statistics and session identity. */

import { SILENCE_DBFS, clamp } from './dsp'
import { cleanDisplayText } from './text'
import type {
  SessionSummary,
  SessionTimelinePoint,
  SavedSession,
  SoundEvent,
  SoundEventType,
} from '../types/audio'

const HISTOGRAM_MIN_DB = -100
const HISTOGRAM_MAX_DB = 0
const HISTOGRAM_BIN_DB = 0.5
const HISTOGRAM_BINS =
  Math.round((HISTOGRAM_MAX_DB - HISTOGRAM_MIN_DB) / HISTOGRAM_BIN_DB) + 1

export const MAX_SESSION_TIMELINE_POINTS = 20_000
export const MAX_SESSION_EVENTS = 5_000

const EVENT_TYPES: readonly SoundEventType[] = [
  'transient',
  'sustained',
  'periodic',
  'speech-like',
  'ambient-change',
  'manual',
]

export interface SessionSample {
  rmsDbfs: number
  peakDbfs: number
  dominantHz: number | null
  spectralCentroidHz: number
  spectralFlatness: number
}

export class SessionAccumulator {
  private startTime = 0
  private sampleCount = 0
  private minDbfs = SILENCE_DBFS
  private maxDbfs = SILENCE_DBFS
  private peakDbfs = SILENCE_DBFS
  private energySum = 0
  private dominantSum = 0
  private dominantCount = 0
  private centroidSum = 0
  private centroidCount = 0
  private flatnessSum = 0
  private flatnessCount = 0
  private histogram = new Int32Array(HISTOGRAM_BINS)

  public start(timestamp: number): void {
    this.reset()
    this.startTime = timestamp
  }

  public reset(): void {
    this.startTime = 0
    this.sampleCount = 0
    this.minDbfs = SILENCE_DBFS
    this.maxDbfs = SILENCE_DBFS
    this.peakDbfs = SILENCE_DBFS
    this.energySum = 0
    this.dominantSum = 0
    this.dominantCount = 0
    this.centroidSum = 0
    this.centroidCount = 0
    this.flatnessSum = 0
    this.flatnessCount = 0
    this.histogram = new Int32Array(HISTOGRAM_BINS)
  }

  public getStartTime(): number {
    return this.startTime
  }

  public getSampleCount(): number {
    return this.sampleCount
  }

  public addSample(sample: SessionSample): void {
    if (this.startTime <= 0) return
    if (!Number.isFinite(sample.rmsDbfs) || !Number.isFinite(sample.peakDbfs)) return

    const rms = clamp(sample.rmsDbfs, SILENCE_DBFS, 0)
    const peak = clamp(sample.peakDbfs, SILENCE_DBFS, 0)

    if (this.sampleCount === 0) {
      this.minDbfs = rms
      this.maxDbfs = rms
      this.peakDbfs = peak
    } else {
      this.minDbfs = Math.min(this.minDbfs, rms)
      this.maxDbfs = Math.max(this.maxDbfs, rms)
      this.peakDbfs = Math.max(this.peakDbfs, peak)
    }

    this.sampleCount++
    this.energySum += 10 ** (rms / 10)

    if (
      sample.dominantHz &&
      Number.isFinite(sample.dominantHz) &&
      sample.dominantHz > 0
    ) {
      this.dominantSum += sample.dominantHz
      this.dominantCount++
    }
    if (Number.isFinite(sample.spectralCentroidHz)) {
      this.centroidSum += Math.max(0, sample.spectralCentroidHz)
      this.centroidCount++
    }
    if (Number.isFinite(sample.spectralFlatness)) {
      this.flatnessSum += clamp(sample.spectralFlatness, 0, 1)
      this.flatnessCount++
    }

    const bin = clamp(
      Math.floor((rms - HISTOGRAM_MIN_DB) / HISTOGRAM_BIN_DB),
      0,
      HISTOGRAM_BINS - 1
    )
    this.histogram[bin]++
  }

  public getSummary(): SessionSummary {
    if (this.sampleCount === 0) {
      return {
        minDbfs: SILENCE_DBFS,
        maxDbfs: SILENCE_DBFS,
        peakDbfs: SILENCE_DBFS,
        avgDbfs: SILENCE_DBFS,
        leqDbfs: SILENCE_DBFS,
        noiseFloorDbfs: SILENCE_DBFS,
        dominantHz: 0,
        spectralCentroidHz: 0,
        spectralFlatness: 0,
        sampleCount: 0,
      }
    }

    const leq =
      this.energySum > 0
        ? clamp(10 * Math.log10(this.energySum / this.sampleCount), SILENCE_DBFS, 0)
        : SILENCE_DBFS

    return {
      minDbfs: Math.round(this.minDbfs * 10) / 10,
      maxDbfs: Math.round(this.maxDbfs * 10) / 10,
      peakDbfs: Math.round(this.peakDbfs * 10) / 10,
      avgDbfs: Math.round(leq * 10) / 10,
      leqDbfs: Math.round(leq * 10) / 10,
      noiseFloorDbfs: Math.round(this.percentile(0.1) * 10) / 10,
      dominantHz: this.dominantCount > 0 ? Math.round(this.dominantSum / this.dominantCount) : 0,
      spectralCentroidHz:
        this.centroidCount > 0 ? Math.round(this.centroidSum / this.centroidCount) : 0,
      spectralFlatness:
        this.flatnessCount > 0
          ? Math.round((this.flatnessSum / this.flatnessCount) * 1000) / 1000
          : 0,
      sampleCount: this.sampleCount,
    }
  }

  private percentile(fraction: number): number {
    const target = Math.max(1, Math.ceil(this.sampleCount * clamp(fraction, 0, 1)))
    let cumulative = 0
    for (let index = 0; index < this.histogram.length; index++) {
      cumulative += this.histogram[index]
      if (cumulative >= target) {
        return HISTOGRAM_MIN_DB + index * HISTOGRAM_BIN_DB
      }
    }
    return this.maxDbfs
  }
}

export function normalizeSessionSummary(
  raw: Partial<SessionSummary> | undefined,
  sampleFallback = 0
): SessionSummary {
  const source = raw ?? {}
  const avgDbfs = clamp(
    Number.isFinite(source.avgDbfs) ? Number(source.avgDbfs) : SILENCE_DBFS,
    SILENCE_DBFS,
    0
  )
  const minDbfs = clamp(
    Number.isFinite(source.minDbfs) ? Number(source.minDbfs) : avgDbfs,
    SILENCE_DBFS,
    0
  )
  const maxDbfs = clamp(
    Number.isFinite(source.maxDbfs) ? Number(source.maxDbfs) : avgDbfs,
    SILENCE_DBFS,
    0
  )
  return {
    minDbfs: Math.min(minDbfs, maxDbfs),
    maxDbfs: Math.max(minDbfs, maxDbfs),
    peakDbfs: clamp(
      Number.isFinite(source.peakDbfs) ? Number(source.peakDbfs) : avgDbfs,
      SILENCE_DBFS,
      0
    ),
    avgDbfs,
    leqDbfs: clamp(
      Number.isFinite(source.leqDbfs) ? Number(source.leqDbfs) : avgDbfs,
      SILENCE_DBFS,
      0
    ),
    noiseFloorDbfs: clamp(
      Number.isFinite(source.noiseFloorDbfs) ? Number(source.noiseFloorDbfs) : avgDbfs,
      SILENCE_DBFS,
      0
    ),
    dominantHz: Math.max(
      0,
      Number.isFinite(source.dominantHz) ? Number(source.dominantHz) : 0
    ),
    spectralCentroidHz: Math.max(
      0,
      Number.isFinite(source.spectralCentroidHz) ? Number(source.spectralCentroidHz) : 0
    ),
    spectralFlatness: clamp(
      Number.isFinite(source.spectralFlatness) ? Number(source.spectralFlatness) : 0,
      0,
      1
    ),
    sampleCount:
      Number.isFinite(source.sampleCount) && Number(source.sampleCount) >= 0
        ? Math.floor(Number(source.sampleCount))
        : Math.max(0, Math.floor(sampleFallback)),
  }
}

function normalizeTimelinePoint(point: SessionTimelinePoint): SessionTimelinePoint | null {
  if (!point || !Number.isFinite(point.timeOffsetSec) || point.timeOffsetSec < 0) return null
  return {
    timeOffsetSec: Math.round(point.timeOffsetSec * 100) / 100,
    rmsDbfs: clamp(
      Number.isFinite(point.rmsDbfs) ? point.rmsDbfs : SILENCE_DBFS,
      SILENCE_DBFS,
      0
    ),
    peakDbfs: clamp(
      Number.isFinite(point.peakDbfs) ? point.peakDbfs : SILENCE_DBFS,
      SILENCE_DBFS,
      0
    ),
    dominantHz: Math.max(0, Number.isFinite(point.dominantHz) ? point.dominantHz : 0),
    spectralCentroidHz:
      typeof point.spectralCentroidHz === 'number' &&
      Number.isFinite(point.spectralCentroidHz)
        ? Math.max(0, point.spectralCentroidHz)
        : undefined,
    noiseFloorDbfs:
      typeof point.noiseFloorDbfs === 'number' && Number.isFinite(point.noiseFloorDbfs)
        ? clamp(point.noiseFloorDbfs, SILENCE_DBFS, 0)
        : undefined,
  }
}

function normalizeEvent(event: SoundEvent, createdAt: number): SoundEvent | null {
  if (!event || typeof event !== 'object') return null
  const timestamp = Number.isFinite(event.timestamp) ? event.timestamp : createdAt
  const timeOffsetSec =
    typeof event.timeOffsetSec === 'number' && Number.isFinite(event.timeOffsetSec)
      ? Math.max(0, event.timeOffsetSec)
      : undefined
  const type = EVENT_TYPES.includes(event.type) ? event.type : 'manual'
  return {
    ...event,
    id: cleanDisplayText(event.id, `legacy-${timestamp}`, 200),
    timestamp,
    timestampFormatted: cleanDisplayText(
      event.timestampFormatted,
      new Date(timestamp).toTimeString().split(' ')[0],
      32
    ),
    type,
    label: cleanDisplayText(event.label, 'Recorded event', 200),
    peakDbfs: clamp(
      Number.isFinite(event.peakDbfs) ? event.peakDbfs : SILENCE_DBFS,
      SILENCE_DBFS,
      0
    ),
    durationMs:
      Number.isFinite(event.durationMs) && event.durationMs >= 0
        ? Math.round(event.durationMs)
        : 0,
    confidence: Number.isFinite(event.confidence) ? clamp(event.confidence, 0, 100) : 50,
    dominantHz:
      Number.isFinite(event.dominantHz) && Number(event.dominantHz) > 0
        ? Number(event.dominantHz)
        : undefined,
    timeOffsetSec,
  }
}

/** Normalizes legacy or partially corrupted persisted sessions before display. */
export function normalizeSavedSession(raw: SavedSession): SavedSession {
  if (!raw || typeof raw !== 'object') raw = {} as SavedSession
  const createdAt = Number.isFinite(raw.createdAt) ? raw.createdAt : 0
  const normalizedTimeline = Array.isArray(raw.timeline)
    ? raw.timeline
        .map((point) => normalizeTimelinePoint(point))
        .filter((point): point is SessionTimelinePoint => point !== null)
        .sort((a, b) => a.timeOffsetSec - b.timeOffsetSec)
    : []
  const timelineResult = downsampleTimeline(normalizedTimeline, MAX_SESSION_TIMELINE_POINTS)
  const timeline = timelineResult.points
  const events = Array.isArray(raw.events)
    ? raw.events
        .map((event) => normalizeEvent(event, createdAt))
        .filter((event): event is SoundEvent => event !== null)
        .slice(0, MAX_SESSION_EVENTS)
    : []
  const endedAt = Number.isFinite(raw.endedAt) ? raw.endedAt : undefined
  const timelineEnd = timeline.length > 0 ? timeline[timeline.length - 1].timeOffsetSec : 0
  const derivedDuration = endedAt
    ? sessionDurationSeconds(createdAt, endedAt)
    : timelineEnd
  const durationSeconds =
    Number.isFinite(raw.durationSeconds) && raw.durationSeconds >= 0
      ? Math.round(Number(raw.durationSeconds) * 10) / 10
      : derivedDuration
  const capturedDurationSeconds = clamp(
    Number.isFinite(raw.capturedDurationSeconds)
      ? Number(raw.capturedDurationSeconds)
      : durationSeconds,
    0,
    Math.max(durationSeconds, timelineEnd, 0)
  )
  const pausedDurationSeconds = clamp(
    Number.isFinite(raw.pausedDurationSeconds)
      ? Number(raw.pausedDurationSeconds)
      : Math.max(0, durationSeconds - capturedDurationSeconds),
    0,
    durationSeconds
  )
  const timelineCoverageSeconds = clamp(
    Number.isFinite(raw.timelineCoverageSeconds)
      ? Number(raw.timelineCoverageSeconds)
      : timelineEnd,
    0,
    Math.max(durationSeconds, timelineEnd, 0)
  )
  const audioBlob =
    raw.audioBlob instanceof Blob && raw.audioBlob.size > 0 ? raw.audioBlob : undefined
  const eventsDropped =
    Number.isFinite(raw.eventsDropped) && Number(raw.eventsDropped) > 0
      ? Math.floor(Number(raw.eventsDropped))
      : 0

  return {
    id: cleanDisplayText(raw.id, `legacy-session-${createdAt}`, 200),
    name: cleanDisplayText(raw.name, 'Untitled session', 100),
    createdAt,
    endedAt,
    durationSeconds,
    deviceLabel: cleanDisplayText(raw.deviceLabel, 'Unknown input device', 120),
    sampleRate: Number.isFinite(raw.sampleRate) && raw.sampleRate > 0 ? raw.sampleRate : 48000,
    fftSize: Number.isFinite(raw.fftSize) && raw.fftSize > 0 ? raw.fftSize : 2048,
    referenceLevelDb: Math.round(
      clamp(
        Number.isFinite(raw.referenceLevelDb) ? Number(raw.referenceLevelDb) : 0,
        -20,
        20
      )
    ),
    capturedDurationSeconds,
    pausedDurationSeconds,
    timelineCoverageSeconds,
    timelineDownsampled: Boolean(raw.timelineDownsampled || timelineResult.downsampled),
    eventsDropped,
    recoveredIncomplete: Boolean(raw.recoveredIncomplete),
    metricsSummary: normalizeSessionSummary(raw.metricsSummary, timeline.length),
    timeline,
    events,
    hasAudioRecording: Boolean(audioBlob),
    audioMimeType:
      typeof raw.audioMimeType === 'string'
        ? cleanDisplayText(raw.audioMimeType, 'audio/webm', 80)
        : undefined,
    audioBlob,
  }
}

/**
 * Reduces a timeline while preserving its first and last points. Summary
 * metrics are accumulated separately and remain based on every analysis frame.
 */
export function downsampleTimeline(
  points: readonly SessionTimelinePoint[],
  maxPoints = MAX_SESSION_TIMELINE_POINTS
): { points: SessionTimelinePoint[]; downsampled: boolean } {
  const maximum = Math.max(2, Math.floor(maxPoints))
  if (points.length <= maximum) return { points: [...points], downsampled: false }

  const stride = Math.ceil(points.length / maximum)
  const reduced: SessionTimelinePoint[] = []
  for (let index = 0; index < points.length; index += stride) {
    reduced.push(points[index])
  }
  const last = points[points.length - 1]
  if (reduced[reduced.length - 1] !== last) reduced.push(last)
  return { points: reduced, downsampled: true }
}

export function makeSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `session-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/** Sort newest first without mutating the source array. */
export function sortSessionsByCreatedAt(sessions: readonly SavedSession[]): SavedSession[] {
  return [...sessions].sort((a, b) => {
    const aTime = Number.isFinite(a.createdAt) ? a.createdAt : 0
    const bTime = Number.isFinite(b.createdAt) ? b.createdAt : 0
    return bTime - aTime
  })
}

export function sessionDurationSeconds(startedAt: number, endedAt: number): number {
  if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt) || endedAt <= startedAt) return 0
  return Math.round(((endedAt - startedAt) / 1000) * 10) / 10
}
