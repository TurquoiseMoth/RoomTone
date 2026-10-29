/** IndexedDB persistence for sessions and room baselines, plus export helpers. */

import { normalizeRoomBaseline } from './baselines'
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  createBackup,
  type RoomToneBackup,
} from './backup'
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
  return baselines
    .map((baseline) => normalizeRoomBaseline(baseline))
    .sort((a, b) => b.createdAt - a.createdAt)
}

export async function deleteBaselineFromDB(id: string): Promise<void> {
  await deleteRecord(BASELINE_STORE, id)
}

export interface ImportResult {
  sessionsImported: number
  sessionsSkipped: number
  baselinesImported: number
  baselinesSkipped: number
}

export type ImportConflictBehavior = 'skip' | 'overwrite'

/** Imports sessions and baselines atomically; raw audio is never present in backups. */
export function importBackupRecords(
  sessions: readonly SavedSession[],
  baselines: readonly RoomBaseline[],
  conflict: ImportConflictBehavior
): Promise<ImportResult> {
  return withDatabase(
    (database) =>
      new Promise<ImportResult>((resolve, reject) => {
        const transaction = database.transaction(
          [SESSION_STORE, BASELINE_STORE],
          'readwrite'
        )
        const sessionStore = transaction.objectStore(SESSION_STORE)
        const baselineStore = transaction.objectStore(BASELINE_STORE)
        const result: ImportResult = {
          sessionsImported: 0,
          sessionsSkipped: 0,
          baselinesImported: 0,
          baselinesSkipped: 0,
        }

        const importRecord = <T extends { id: string }>(
          store: IDBObjectStore,
          record: T,
          importedKey: 'sessionsImported' | 'baselinesImported',
          skippedKey: 'sessionsSkipped' | 'baselinesSkipped'
        ) => {
          const existing = store.get(record.id)
          existing.onerror = () =>
            reject(existing.error ?? new Error('Could not check for an existing record.'))
          existing.onsuccess = () => {
            if (existing.result && conflict === 'skip') {
              result[skippedKey]++
              return
            }
            const write = store.put(record)
            write.onerror = () =>
              reject(write.error ?? new Error('Could not import the record.'))
            write.onsuccess = () => {
              result[importedKey]++
            }
          }
        }

        for (const session of sessions) {
          importRecord(
            sessionStore,
            normalizeSavedSession(session),
            'sessionsImported',
            'sessionsSkipped'
          )
        }
        for (const baseline of baselines) {
          importRecord(
            baselineStore,
            normalizeRoomBaseline(baseline),
            'baselinesImported',
            'baselinesSkipped'
          )
        }

        transaction.oncomplete = () => resolve(result)
        transaction.onerror = () =>
          reject(transaction.error ?? new Error('The import transaction failed.'))
        transaction.onabort = () =>
          reject(transaction.error ?? new Error('The import transaction was aborted.'))
      })
  )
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
  const safeSession = normalizeSavedSession(session)
  const extension = audioExtensionForMimeType(safeSession.audioMimeType || session.audioBlob.type)
  triggerDownload(
    session.audioBlob,
    `${sanitizeFilename(safeSession.name)}-${new Date(safeSession.createdAt).toISOString().slice(0, 19).replace(/[:T]/g, '-')}.${extension}`
  )
}

export function exportSessionAsJSON(session: SavedSession): void {
  const safeSession = normalizeSavedSession(session)
  const { audioBlob: _audioBlob, ...metadata } = safeSession
  const payload = {
    format: 'roomtone-session',
    version: 1,
    ...metadata,
    exportedAt: new Date().toISOString(),
    audioIncluded: false,
    audioNote: _audioBlob
      ? 'Raw audio is stored locally and is not included in this JSON export. Use Export Audio to download it.'
      : 'This session has no raw audio recording.',
  }
  triggerDownload(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
    `${sanitizeFilename(safeSession.name)}-session.json`
  )
}

export function exportBackupJSON(
  sessions: readonly SavedSession[],
  baselines: readonly RoomBaseline[],
  now = Date.now()
): void {
  const backup = createBackup(sessions, baselines, now)
  const date = new Date(now).toISOString().slice(0, 19).replace(/[:T]/g, '-')
  triggerDownload(
    new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }),
    `roomtone-backup-${date}.json`
  )
}

export function exportBackupForDownload(backup: RoomToneBackup): void {
  if (
    backup.format !== BACKUP_FORMAT ||
    backup.version !== BACKUP_VERSION
  ) {
    throw new Error('The backup format is invalid.')
  }
  const date = new Date(backup.exportedAt).toISOString().slice(0, 19).replace(/[:T]/g, '-')
  triggerDownload(
    new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }),
    `roomtone-backup-${date}.json`
  )
}

function csvCell(value: string | number): string {
  const raw = String(value)
  const text =
    typeof value === 'string' && /^[\s]*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

export function buildSessionCSV(session: SavedSession): string {
  const safeSession = normalizeSavedSession(session)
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
      new Date(safeSession.createdAt).toISOString(),
      safeSession.metricsSummary.avgDbfs,
      safeSession.metricsSummary.peakDbfs,
      safeSession.metricsSummary.dominantHz,
      safeSession.metricsSummary.spectralCentroidHz,
      safeSession.metricsSummary.noiseFloorDbfs,
      '',
      `Leq ${safeSession.metricsSummary.leqDbfs} dBFS; samples ${safeSession.metricsSummary.sampleCount}`,
      '',
    ],
  ]

  for (const point of safeSession.timeline) {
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

  for (const event of safeSession.events) {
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
  const safeSession = normalizeSavedSession(session)
  triggerDownload(
    new Blob(['\uFEFF', buildSessionCSV(safeSession)], { type: 'text/csv;charset=utf-8' }),
    `${sanitizeFilename(safeSession.name)}-session.csv`
  )
}
