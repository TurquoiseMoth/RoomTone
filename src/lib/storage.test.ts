import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  audioExtensionForMimeType,
  buildSessionCSV,
  deleteBaselineFromDB,
  deleteSessionFromDB,
  describeStorageError,
  formatBytes,
  getAllBaselines,
  getAllSessions,
  importBackupRecords,
  saveBaselineToDB,
  saveSessionToDB,
} from './storage'
import type { RoomBaseline, SavedSession } from '../types/audio'

const DB_NAME = 'roomtone_acoustic_db'

function createLegacyDatabase(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('sessions', { keyPath: 'id' })
    }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result
      const transaction = database.transaction('sessions', 'readwrite')
      transaction.objectStore('sessions').put(legacySession())
      transaction.oncomplete = () => {
        database.close()
        resolve()
      }
      transaction.onerror = () => reject(transaction.error)
    }
  })
}

function legacySession(): SavedSession {
  return {
    id: 'legacy',
    name: 'Legacy room',
    createdAt: 10,
    durationSeconds: 3,
    deviceLabel: 'Old microphone',
    sampleRate: 44_100,
    fftSize: 1024,
    metricsSummary: {
      minDbfs: -70,
      maxDbfs: -20,
      avgDbfs: -45,
      noiseFloorDbfs: -65,
      dominantHz: 120,
      spectralCentroidHz: 800,
    },
    timeline: [{ timeOffsetSec: 1, rmsDbfs: -50, peakDbfs: -42, dominantHz: 120 }],
    events: [],
    hasAudioRecording: false,
  } as unknown as SavedSession
}

function session(id: string, createdAt: number): SavedSession {
  return {
    id,
    name: `Session ${id}`,
    createdAt,
    endedAt: createdAt + 2000,
    durationSeconds: 2,
    deviceLabel: 'Test microphone',
    sampleRate: 48_000,
    fftSize: 2048,
    metricsSummary: {
      minDbfs: -60,
      maxDbfs: -20,
      peakDbfs: -10,
      avgDbfs: -35.5,
      leqDbfs: -35.5,
      noiseFloorDbfs: -58,
      dominantHz: 440,
      spectralCentroidHz: 1200,
      spectralFlatness: 0.2,
      sampleCount: 40,
    },
    timeline: [],
    events: [],
    hasAudioRecording: false,
  }
}

function baseline(id: string, createdAt: number): RoomBaseline {
  return {
    id,
    createdAt,
    roomName: `Room ${id}`,
    ambientRmsDbfs: -50,
    noiseFloorDbfs: -55,
    spectralCentroidHz: 900,
    spectralProfile: new Array(64).fill(12),
  }
}

beforeAll(async () => {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB_NAME)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Test database deletion was blocked.'))
  })
  await createLegacyDatabase()
})

describe('session persistence and migration', () => {
  it('upgrades the v1 store and normalizes legacy session fields', async () => {
    const sessions = await getAllSessions()
    const legacy = sessions.find((entry) => entry.id === 'legacy')
    expect(legacy).toBeDefined()
    expect(legacy?.endedAt).toBeUndefined()
    expect(legacy?.metricsSummary.leqDbfs).toBe(-45)
    expect(legacy?.metricsSummary.peakDbfs).toBe(-45)
    expect(legacy?.metricsSummary.sampleCount).toBe(1)
    expect(legacy?.timeline[0].spectralCentroidHz).toBeUndefined()
    expect(legacy?.hasAudioRecording).toBe(false)
  })

  it('saves, replaces and chronologically sorts sessions', async () => {
    await saveSessionToDB(session('newer', 30))
    await saveSessionToDB(session('older', 20))
    await saveSessionToDB({ ...session('newer', 30), name: 'Updated name' })

    const sessions = await getAllSessions()
    expect(sessions.map((entry) => entry.id).slice(0, 3)).toEqual(['newer', 'older', 'legacy'])
    expect(sessions.find((entry) => entry.id === 'newer')?.name).toBe('Updated name')
  })

  it('deletes sessions without disturbing the rest', async () => {
    await deleteSessionFromDB('older')
    const sessions = await getAllSessions()
    expect(sessions.some((entry) => entry.id === 'older')).toBe(false)
    expect(sessions.some((entry) => entry.id === 'legacy')).toBe(true)
  })

  it('surfaces malformed write failures rather than reporting success', async () => {
    await expect(saveSessionToDB({} as SavedSession)).rejects.toBeTruthy()
  })
})

describe('baseline persistence', () => {
  it('saves, orders and deletes baselines newest first', async () => {
    await saveBaselineToDB(baseline('a', 100))
    await saveBaselineToDB(baseline('b', 200))

    const baselines = await getAllBaselines()
    expect(baselines.map((entry) => entry.id)).toEqual(['b', 'a'])

    await deleteBaselineFromDB('b')
    expect((await getAllBaselines()).map((entry) => entry.id)).toEqual(['a'])
  })
})

describe('storage helpers', () => {
  it('explains common storage failures', () => {
    expect(describeStorageError(new DOMException('full', 'QuotaExceededError'))).toContain(
      'storage is full'
    )
    expect(describeStorageError(new Error('custom failure'))).toBe('custom failure')
    expect(describeStorageError(null)).toContain('could not save data')
  })

  it('formats byte sizes and audio extensions', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1024)).toBe('1.0 KB')
    expect(formatBytes(1_048_576)).toBe('1.0 MB')
    expect(formatBytes(Number.NaN)).toBe('0 B')
    expect(audioExtensionForMimeType('audio/webm;codecs=opus')).toBe('webm')
    expect(audioExtensionForMimeType('audio/ogg;codecs=opus')).toBe('ogg')
    expect(audioExtensionForMimeType('audio/mp4')).toBe('m4a')
    expect(audioExtensionForMimeType()).toBe('webm')
  })
})

describe('CSV export safety', () => {
  it('prefixes spreadsheet formulas and escapes quotes and separators', () => {
    const csv = buildSessionCSV({
      ...session('csv', 0),
      events: [
        {
          id: 'event-1',
          timestamp: 1000,
          timeOffsetSec: 0.5,
          timestampFormatted: '  +SUM(1,1)',
          type: 'manual',
          label: '=HYPERLINK("https://example.test/")',
          peakDbfs: -20,
          durationMs: 100,
          confidence: 80,
        },
      ],
    })

    expect(csv).toContain('section,time_offset_sec,timestamp')
    expect(csv).not.toContain(',=HYPERLINK')
    expect(csv).toContain(`"'=HYPERLINK(""https://example.test/"")"`)
    expect(csv).toContain(`"'  +SUM(1,1)"`)
  })
})

describe('backup import', () => {
  it('imports atomically and skips or overwrites duplicate IDs', async () => {
    await saveSessionToDB(session('existing', 50))
    const skipped = await importBackupRecords(
      [session('existing', 50), session('imported', 60)],
      [baseline('import-baseline', 300)],
      'skip'
    )
    expect(skipped.sessionsSkipped).toBe(1)
    expect(skipped.sessionsImported).toBe(1)
    expect(skipped.baselinesImported).toBe(1)

    const overwritten = await importBackupRecords(
      [{ ...session('existing', 50), name: 'Overwritten' }],
      [],
      'overwrite'
    )
    expect(overwritten.sessionsImported).toBe(1)
    const sessions = await getAllSessions()
    expect(sessions.find((entry) => entry.id === 'existing')?.name).toBe('Overwritten')
  })
})
