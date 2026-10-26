/** IndexedDB persistence for sessions and room baselines, plus export helpers. */

import { normalizeSavedSession, sortSessionsByCreatedAt } from './session'
import type { RoomBaseline, SavedSession } from '../types/audio'

const DB_NAME = 'roomtone_acoustic_db'
const DB_VERSION = 2
const SESSION_STORE = 'sessions'
const BASELINE_STORE = 'baselines'

let databasePromise: Promise<IDBDatabase> | null = null

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined'
}

function openDatabase(): Promise<IDBDatabase> {
  if (!isIndexedDbAvailable()) {
    return Promise.reject(new Error('IndexedDB is unavailable in this browser.'))
  }

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(SESSION_STORE)) {
        const sessionStore = database.createObjectStore(SESSION_STORE, { keyPath: 'id' })
        sessionStore.createIndex('createdAt', 'createdAt', { unique: false })
      }
      if (!database.objectStoreNames.contains(BASELINE_STORE)) {
        const baselineStore = database.createObjectStore(BASELINE_STORE, { keyPath: 'id' })
        baselineStore.createIndex('createdAt', 'createdAt', { unique: false })
      }
    }

    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => {
        database.close()
        databasePromise = null
      }
      resolve(database)
    }

    request.onerror = () => {
      databasePromise = null
      reject(request.error ?? new Error('Could not open the RoomTone database.'))
    }

    request.onblocked = () => {
      databasePromise = null
      reject(
        new Error(
          'The RoomTone database is blocked by another open tab. Close other RoomTone tabs and retry.'
        )
      )
    }
  })
}

async function getDatabase(): Promise<IDBDatabase> {
  if (!databasePromise) {
    databasePromise = openDatabase()
  }
  try {
    return await databasePromise
  } catch (error) {
    databasePromise = null
    throw error
  }
}

export function closeDatabase(): void {
  const pending = databasePromise
  databasePromise = null
  if (pending) {
    void pending.then((database) => database.close()).catch(() => {})
  }
}

function isConnectionError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'InvalidStateError' || error.name === 'NotFoundError')
}

async function withDatabase<T>(action: (database: IDBDatabase) => Promise<T>): Promise<T> {
  let lastError: unknown = null

  for (let attempt = 0; attempt < 2; attempt++) {
    const database = await getDatabase()
    try {
      return await action(database)
    } catch (error) {
      lastError = error
      if (attempt === 0 && isConnectionError(error)) {
        databasePromise = null
        continue
      }
      throw error
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Database operation failed.')
}

function putRecord<T>(storeName: string, record: T): Promise<void> {
  return withDatabase(
    (database) =>
      new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(storeName, 'readwrite')
        const store = transaction.objectStore(storeName)
        const request = store.put(record)

        request.onerror = () => reject(request.error ?? new Error('Could not write the record.'))
        transaction.oncomplete = () => resolve()
        transaction.onerror = () =>
          reject(transaction.error ?? new Error('The database transaction failed.'))
        transaction.onabort = () =>
          reject(transaction.error ?? new Error('The database transaction was aborted.'))
      })
  )
}

function getAllRecords<T>(storeName: string): Promise<T[]> {
  return withDatabase(
    (database) =>
      new Promise<T[]>((resolve, reject) => {
        const transaction = database.transaction(storeName, 'readonly')
        const store = transaction.objectStore(storeName)
        const request = store.getAll()
        let records: T[] = []

        request.onsuccess = () => {
          records = request.result as T[]
        }
        request.onerror = () =>
          reject(request.error ?? new Error('Could not read records from the database.'))
        transaction.oncomplete = () => resolve(records)
        transaction.onerror = () =>
          reject(transaction.error ?? new Error('The database transaction failed.'))
        transaction.onabort = () =>
          reject(transaction.error ?? new Error('The database transaction was aborted.'))
      })
  )
}

function deleteRecord(storeName: string, id: string): Promise<void> {
  return withDatabase(
    (database) =>
      new Promise<void>((resolve, reject) => {
        const transaction = database.transaction(storeName, 'readwrite')
        const request = transaction.objectStore(storeName).delete(id)

        request.onerror = () => reject(request.error ?? new Error('Could not delete the record.'))
        transaction.oncomplete = () => resolve()
        transaction.onerror = () =>
          reject(transaction.error ?? new Error('The database transaction failed.'))
        transaction.onabort = () =>
          reject(transaction.error ?? new Error('The database transaction was aborted.'))
      })
  )
}

export async function saveSessionToDB(session: SavedSession): Promise<void> {
  await putRecord(SESSION_STORE, session)
}

export async function getAllSessions(): Promise<SavedSession[]> {
  const sessions = await getAllRecords<SavedSession>(SESSION_STORE)
  return sortSessionsByCreatedAt(sessions.map((session) => normalizeSavedSession(session)))
}

export async function deleteSessionFromDB(id: string): Promise<void> {
  await deleteRecord(SESSION_STORE, id)
}

export async function saveBaselineToDB(baseline: RoomBaseline): Promise<void> {
  await putRecord(BASELINE_STORE, baseline)
}

export async function getAllBaselines(): Promise<RoomBaseline[]> {
  const baselines = await getAllRecords<RoomBaseline>(BASELINE_STORE)
  return [...baselines].sort((a, b) => b.createdAt - a.createdAt)
}

export async function deleteBaselineFromDB(id: string): Promise<void> {
  await deleteRecord(BASELINE_STORE, id)
}

export async function getStorageEstimate(): Promise<{ usage: number; quota: number } | null> {
  if (!navigator.storage?.estimate) return null
  try {
    const estimate = await navigator.storage.estimate()
    return {
      usage: estimate.usage ?? 0,
      quota: estimate.quota ?? 0,
    }
  } catch {
    return null
  }
}

export function describeStorageError(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'The browser could not save data. Session data remains available until this tab closes.'
  }

  switch (error.name) {
    case 'QuotaExceededError':
      return 'Browser storage is full. Delete old sessions or export and remove raw recordings, then retry.'
    case 'InvalidStateError':
      return 'The local database is temporarily unavailable. Retry the save.'
    case 'VersionError':
      return 'The local database version is newer than this app build. Reload RoomTone and retry.'
    case 'NotAllowedError':
    case 'SecurityError':
      return 'The browser blocked local storage. Check private-browsing or site-storage permissions.'
    case 'UnknownError':
      return 'The browser reported an unknown storage failure. Export the session and retry after reloading.'
    default:
      return error.message || 'The session could not be saved to browser storage.'
  }
}

export async function isLocalStorageAvailable(): Promise<boolean> {
  if (!isIndexedDbAvailable()) return false
  try {
    const database = await getDatabase()
    return database.objectStoreNames.length > 0
  } catch {
    return false
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** exponent
  return `${value.toFixed(exponent === 0 ? 0 : 1)} ${units[exponent]}`
}

function sanitizeFilename(value: string): string {
  const withoutControls = Array.from(value)
    .map((character) => (character.charCodeAt(0) < 32 ? '-' : character))
    .join('')
  const sanitized = withoutControls
    .replace(/[<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  return sanitized || 'roomtone-session'
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function audioExtensionForMimeType(mimeType?: string): string {
  const normalized = (mimeType ?? '').toLowerCase()
  if (normalized.includes('ogg')) return 'ogg'
  if (normalized.includes('mp4') || normalized.includes('m4a') || normalized.includes('aac')) {
    return 'm4a'
  }
  return 'webm'
}

export function exportSessionAudio(session: SavedSession): void {
  if (!session.audioBlob || session.audioBlob.size === 0) {
    throw new Error('This session has no stored raw audio recording.')
  }
  const extension = audioExtensionForMimeType(session.audioMimeType || session.audioBlob.type)
  triggerDownload(
    session.audioBlob,
    `${sanitizeFilename(session.name)}-${new Date(session.createdAt).toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${extension}`
  )
}

export function exportSessionAsJSON(session: SavedSession): void {
  const { audioBlob: _audioBlob, ...metadata } = session
  const payload = {
    ...metadata,
    exportedAt: new Date().toISOString(),
    audioIncluded: false,
    audioNote: _audioBlob
      ? 'Raw audio is stored locally and is not included in this JSON export. Use Export Audio to download it.'
      : 'This session has no raw audio recording.',
  }
  triggerDownload(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
    `${sanitizeFilename(session.name)}-session.json`
  )
}

function csvCell(value: string | number): string {
  const raw = String(value)
  const text =
    typeof value === 'string' && /^[\s]*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function buildSessionCSV(session: SavedSession): string {
  const header = [
    'section',
    'time_offset_sec',
    'timestamp',
    'rms_dbfs',
    'peak_dbfs',
    'dominant_hz',
    'spectral_centroid_hz',
    'noise_floor_dbfs',
    'event_type',
    'event_label',
    'confidence',
  ]

  const rows: (string | number)[][] = [
    [
      'summary',
      '',
      new Date(session.createdAt).toISOString(),
      session.metricsSummary.avgDbfs,
      session.metricsSummary.peakDbfs,
      session.metricsSummary.dominantHz,
      session.metricsSummary.spectralCentroidHz,
      session.metricsSummary.noiseFloorDbfs,
      '',
      `Leq ${session.metricsSummary.leqDbfs} dBFS; samples ${session.metricsSummary.sampleCount}`,
      '',
    ],
  ]

  for (const point of session.timeline) {
    rows.push([
      'timeline',
      point.timeOffsetSec,
      '',
      point.rmsDbfs,
      point.peakDbfs,
      point.dominantHz,
      point.spectralCentroidHz ?? '',
      point.noiseFloorDbfs ?? '',
      '',
      '',
      '',
    ])
  }

  for (const event of session.events) {
    rows.push([
      'event',
      event.timeOffsetSec ?? '',
      event.timestampFormatted,
      '',
      event.peakDbfs,
      event.dominantHz ?? '',
      '',
      '',
      event.type,
      event.label,
      event.confidence,
    ])
  }

  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')
}

export function exportSessionAsCSV(session: SavedSession): void {
  triggerDownload(
    new Blob(['\uFEFF', buildSessionCSV(session)], { type: 'text/csv;charset=utf-8' }),
    `${sanitizeFilename(session.name)}-session.csv`
  )
}
