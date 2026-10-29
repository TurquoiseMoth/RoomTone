import { describe, expect, it } from 'vitest'
import {
  clearSessionDraft,
  createSessionDraft,
  loadSessionDraft,
  saveSessionDraft,
} from './recovery'
import type { SavedSession } from '../types/audio'

function session(): SavedSession {
  return {
    id: 'session-1',
    name: 'Interrupted room',
    createdAt: 1000,
    endedAt: 3000,
    durationSeconds: 2,
    deviceLabel: 'Test mic',
    sampleRate: 48_000,
    fftSize: 2048,
    timeline: [{ timeOffsetSec: 0, rmsDbfs: -40, peakDbfs: -30, dominantHz: 200 }],
    events: [],
    hasAudioRecording: true,
    audioMimeType: 'audio/webm',
    audioBlob: new Blob(['audio']),
    metricsSummary: {
      minDbfs: -40,
      maxDbfs: -40,
      peakDbfs: -30,
      avgDbfs: -40,
      leqDbfs: -40,
      noiseFloorDbfs: -40,
      dominantHz: 200,
      spectralCentroidHz: 300,
      spectralFlatness: 0.2,
      sampleCount: 10,
    },
  }
}

function memoryStorage(initial?: string) {
  let value = initial ?? null
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => {
      value = next
    },
    removeItem: () => {
      value = null
    },
    read: () => value,
  }
}

describe('session recovery drafts', () => {
  it('saves and restores metadata without raw audio', () => {
    const storage = memoryStorage()
    const draft = createSessionDraft(session(), false, 4000)
    expect(draft.session.hasAudioRecording).toBe(false)
    expect(draft.session.audioBlob).toBeUndefined()
    expect(saveSessionDraft(draft, storage)).toBe(true)
    expect(storage.read()).toContain('"finalized":false')

    const loaded = loadSessionDraft(storage)
    expect(loaded?.updatedAt).toBe(4000)
    expect(loaded?.session.name).toBe('Interrupted room')
    expect(loaded?.session.recoveredIncomplete).toBe(true)
  })

  it('clears malformed drafts and supports explicit removal', () => {
    const malformed = memoryStorage('{"version":1,"finalized":false,"session":{"id":""}}')
    expect(loadSessionDraft(malformed)).toBeNull()
    expect(malformed.read()).toBeNull()

    const storage = memoryStorage()
    saveSessionDraft(createSessionDraft(session(), true, 4000), storage)
    clearSessionDraft(storage)
    expect(storage.read()).toBeNull()
  })
})
