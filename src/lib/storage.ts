/**
 * RoomTone — Offline Storage & Data Export System
 * 
 * Powered by native IndexedDB (zero external dependencies).
 * Features:
 * 1. Persistent session storage (metadata, timeline points, events, optional audio recordings)
 * 2. Room baseline storage for environmental acoustic comparisons
 * 3. CSV export (time-series measurement data)
 * 4. JSON export (full session metadata + events)
 * 5. Storage quota estimation and safe cleanup
 */

import type { SavedSession, RoomBaseline } from '../types/audio'

const DB_NAME = 'roomtone_acoustic_db'
const DB_VERSION = 1
const SESSIONS_STORE = 'sessions'
const BASELINES_STORE = 'baselines'

/**
 * Initializes and upgrades the IndexedDB database schema.
 */
function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB is not supported in this browser environment.'))
      return
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result
      if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
        db.createObjectStore(SESSIONS_STORE, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(BASELINES_STORE)) {
        db.createObjectStore(BASELINES_STORE, { keyPath: 'id' })
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error || new Error('Failed to open database'))
  })
}

/**
 * Saves or updates a session in IndexedDB.
 */
export async function saveSessionToDB(session: SavedSession): Promise<void> {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SESSIONS_STORE, 'readwrite')
    const store = tx.objectStore(SESSIONS_STORE)
    const request = store.put(session)

    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
  })
}

/**
 * Retrieves all saved sessions ordered by creation date descending.
 */
export async function getAllSessionsFromDB(): Promise<SavedSession[]> {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SESSIONS_STORE, 'readonly')
    const store = tx.objectStore(SESSIONS_STORE)
    const request = store.getAll()

    request.onsuccess = () => {
      const sessions = (request.result as SavedSession[]) || []
      sessions.sort((a, b) => b.createdAt - a.createdAt)
      resolve(sessions)
    }
    request.onerror = () => reject(request.error)
  })
}

/**
 * Deletes a session by its unique ID.
 */
export async function deleteSessionFromDB(id: string): Promise<void> {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SESSIONS_STORE, 'readwrite')
    const store = tx.objectStore(SESSIONS_STORE)
    const request = store.delete(id)

    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
  })
}

/**
 * Saves a room baseline profile for environmental comparison.
 */
export async function saveRoomBaseline(baseline: RoomBaseline): Promise<void> {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(BASELINES_STORE, 'readwrite')
    const store = tx.objectStore(BASELINES_STORE)
    const request = store.put(baseline)

    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
  })
}

/**
 * Retrieves all saved room baselines.
 */
export async function getAllRoomBaselines(): Promise<RoomBaseline[]> {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(BASELINES_STORE, 'readonly')
    const store = tx.objectStore(BASELINES_STORE)
    const request = store.getAll()

    request.onsuccess = () => resolve((request.result as RoomBaseline[]) || [])
    request.onerror = () => reject(request.error)
  })
}

/**
 * Deletes a room baseline by ID.
 */
export async function deleteRoomBaseline(id: string): Promise<void> {
  const db = await openDatabase()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(BASELINES_STORE, 'readwrite')
    const store = tx.objectStore(BASELINES_STORE)
    const request = store.delete(id)

    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
  })
}

/**
 * Queries estimated storage usage and quota from the browser.
 */
export async function getStorageEstimate(): Promise<{ usageMb: number; quotaMb: number }> {
  if (navigator.storage && navigator.storage.estimate) {
    try {
      const { usage = 0, quota = 0 } = await navigator.storage.estimate()
      return {
        usageMb: Math.round((usage / (1024 * 1024)) * 10) / 10,
        quotaMb: Math.round((quota / (1024 * 1024)) * 10) / 10,
      }
    } catch {
      // Fallback if permission/origin error
    }
  }
  return { usageMb: 0, quotaMb: 0 }
}

/**
 * Generates and triggers browser download for a CSV file of the session timeline and events.
 */
export function exportSessionToCSV(session: SavedSession): void {
  const rows: string[] = []

  // 1. Session Metadata Header
  rows.push('# RoomTone Acoustic Session Export')
  rows.push(`# Session Name: ${session.name}`)
  rows.push(`# Date: ${new Date(session.createdAt).toISOString()}`)
  rows.push(`# Device: ${session.deviceLabel}`)
  rows.push(`# Sample Rate: ${session.sampleRate} Hz`)
  rows.push(`# FFT Size: ${session.fftSize}`)
  rows.push(`# Duration: ${session.durationSeconds.toFixed(1)} s`)
  rows.push(`# Min dBFS: ${session.metricsSummary.minDbfs}`)
  rows.push(`# Max dBFS: ${session.metricsSummary.maxDbfs}`)
  rows.push(`# Avg dBFS: ${session.metricsSummary.avgDbfs}`)
  rows.push('')

  // 2. Timeline Series Table
  rows.push('Time (s),RMS (dBFS),Peak (dBFS),Dominant Frequency (Hz)')
  for (const pt of session.timeline) {
    rows.push(
      `${pt.timeOffsetSec.toFixed(2)},${pt.rmsDbfs.toFixed(1)},${pt.peakDbfs.toFixed(1)},${pt.dominantHz.toFixed(1)}`
    )
  }

  // 3. Detected Events Table
  if (session.events.length > 0) {
    rows.push('')
    rows.push('# Detected Sound Events')
    rows.push('Timestamp,Type,Label,Peak (dBFS),Duration (ms),Confidence (%)')
    for (const ev of session.events) {
      rows.push(
        `"${ev.timestampFormatted}","${ev.type}","${ev.label}",${ev.peakDbfs},${ev.durationMs},${ev.confidence}`
      )
    }
  }

  const csvContent = rows.join('\r\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  downloadBlob(blob, `${slugify(session.name)}_measurements.csv`)
}

/**
 * Generates and triggers browser download for a JSON file of the complete session data.
 */
export function exportSessionToJSON(session: SavedSession): void {
  // Exclude audioBlob binary from pure JSON export for portable text sharing
  const exportable: Partial<SavedSession> = { ...session }
  delete exportable.audioBlob
  const jsonContent = JSON.stringify(exportable, null, 2)
  const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8;' })
  downloadBlob(blob, `${slugify(session.name)}_metadata.json`)
}

/**
 * Helper to download raw audio blob if recorded.
 */
export function exportSessionAudio(session: SavedSession): void {
  if (!session.audioBlob) return
  downloadBlob(session.audioBlob, `${slugify(session.name)}_audio.webm`)
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '_') || 'session'
}
