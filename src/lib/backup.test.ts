import { describe, expect, it } from 'vitest'
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  createBackup,
  parseBackupJson,
  summarizeBackup,
} from './backup'
import type { RoomBaseline, SavedSession } from '../types/audio'

function session(id = 'session-1'): SavedSession {
  return {
    id,
    name: 'Room tone',
    createdAt: 1000,
    endedAt: 3000,
    durationSeconds: 2,
    deviceLabel: 'Test mic',
    sampleRate: 48_000,
    fftSize: 2048,
    referenceLevelDb: 2,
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

function baseline(): RoomBaseline {
  return {
    id: 'baseline-1',
    createdAt: 1000,
    roomName: 'Room',
    ambientRmsDbfs: -50,
    noiseFloorDbfs: -60,
    spectralCentroidHz: 500,
    spectralProfile: new Array(64).fill(10),
  }
}

describe('backup format', () => {
  it('exports metadata only and parses a round trip', () => {
    const backup = createBackup([session()], [baseline()], 5000)
    expect(backup.sessions[0].hasAudioRecording).toBe(false)
    expect('audioBlob' in backup.sessions[0]).toBe(false)
    expect(backup.baselines).toHaveLength(1)
    expect(summarizeBackup(backup)).toBe('1 session and 1 baseline')

    const parsed = parseBackupJson(JSON.stringify(backup))
    expect(parsed.format).toBe(BACKUP_FORMAT)
    expect(parsed.version).toBe(BACKUP_VERSION)
    expect(parsed.sessions[0].referenceLevelDb).toBe(2)
    expect('audioBlob' in parsed.sessions[0]).toBe(false)
  })

  it('rejects wrong formats, duplicate IDs and malformed entries', () => {
    expect(() => parseBackupJson('{bad')).toThrow('valid JSON')
    expect(() =>
      parseBackupJson(JSON.stringify({ format: 'other', version: 1 }))
    ).toThrow('not a RoomTone backup')
    expect(() =>
      parseBackupJson(
        JSON.stringify({
          format: BACKUP_FORMAT,
          version: BACKUP_VERSION,
          exportedAt: 1,
          sessions: [createBackup([session()], []).sessions[0], createBackup([session()], []).sessions[0]],
          baselines: [],
        })
      )
    ).toThrow('Duplicate')
    expect(() =>
      parseBackupJson(
        JSON.stringify({
          format: BACKUP_FORMAT,
          version: BACKUP_VERSION,
          exportedAt: 1,
          sessions: ['bad'],
          baselines: [],
        })
      )
    ).toThrow('malformed')
  })
})
