/** Versioned, metadata-only backup format for local RoomTone data. */

import type { RoomBaseline, SavedSession } from '../types/audio'
import { normalizeRoomBaseline } from './baselines'
import { normalizeSavedSession } from './session'

export const BACKUP_FORMAT = 'roomtone-backup'
export const BACKUP_VERSION = 1
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024
export const MAX_BACKUP_SESSIONS = 5_000
export const MAX_BACKUP_BASELINES = 1_000

export type BackupSession = Omit<
  SavedSession,
  'audioBlob' | 'audioMimeType' | 'hasAudioRecording'
> & {
  hasAudioRecording: false
}

export interface RoomToneBackup {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_VERSION
  exportedAt: number
  sessions: BackupSession[]
  baselines: RoomBaseline[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function stripSessionAudio(session: SavedSession): BackupSession {
  const metadata = { ...session }
  delete metadata.audioBlob
  delete metadata.audioMimeType
  return {
    ...metadata,
    hasAudioRecording: false,
  }
}

export function createBackup(
  sessions: readonly SavedSession[],
  baselines: readonly RoomBaseline[],
  exportedAt = Date.now()
): RoomToneBackup {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt,
    sessions: sessions.map((session) =>
      stripSessionAudio(normalizeSavedSession(session))
    ),
    baselines: baselines.map((baseline) => normalizeRoomBaseline(baseline)),
  }
}

export function parseBackupJson(text: string): RoomToneBackup {
  if (text.length > MAX_BACKUP_BYTES) {
    throw new Error(`Backup is larger than the ${MAX_BACKUP_BYTES / 1024 / 1024} MB limit.`)
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('The selected file is not valid JSON.')
  }
  if (!isRecord(parsed)) throw new Error('The backup JSON must be an object.')
  if (parsed.format !== BACKUP_FORMAT) {
    throw new Error('This file is not a RoomTone backup.')
  }
  if (parsed.version !== BACKUP_VERSION) {
    throw new Error(`Unsupported backup version: ${String(parsed.version)}.`)
  }
  if (!Array.isArray(parsed.sessions) || !Array.isArray(parsed.baselines)) {
    throw new Error('The backup is missing its sessions or baselines list.')
  }
  if (parsed.sessions.length > MAX_BACKUP_SESSIONS) {
    throw new Error(`The backup contains more than ${MAX_BACKUP_SESSIONS} sessions.`)
  }
  if (parsed.baselines.length > MAX_BACKUP_BASELINES) {
    throw new Error(`The backup contains more than ${MAX_BACKUP_BASELINES} baselines.`)
  }

  const sessionIds = new Set<string>()
  const sessions = parsed.sessions.map((value) => {
    if (!isRecord(value)) throw new Error('A session entry is malformed.')
    const session = stripSessionAudio(normalizeSavedSession(value as unknown as SavedSession))
    if (!session.id || sessionIds.has(session.id)) {
      throw new Error(`Duplicate or missing session ID: ${session.id || '(empty)'}.`)
    }
    sessionIds.add(session.id)
    return session
  })

  const baselineIds = new Set<string>()
  const baselines = parsed.baselines.map((value) => {
    if (!isRecord(value)) throw new Error('A baseline entry is malformed.')
    const baseline = normalizeRoomBaseline(value as unknown as RoomBaseline)
    if (!baseline.id || baselineIds.has(baseline.id)) {
      throw new Error(`Duplicate or missing baseline ID: ${baseline.id || '(empty)'}.`)
    }
    baselineIds.add(baseline.id)
    return baseline
  })

  const exportedAt = Number.isFinite(parsed.exportedAt)
    ? Number(parsed.exportedAt)
    : Date.now()

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt,
    sessions,
    baselines,
  }
}

export function summarizeBackup(backup: RoomToneBackup): string {
  return `${backup.sessions.length} session${backup.sessions.length === 1 ? '' : 's'} and ${backup.baselines.length} baseline${backup.baselines.length === 1 ? '' : 's'}`
}
