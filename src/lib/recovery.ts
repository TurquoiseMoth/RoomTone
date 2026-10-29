/** Best-effort local checkpoints for interrupted sessions and failed saves. */

import type { SavedSession } from '../types/audio'
import {
  downsampleTimeline,
  normalizeSavedSession,
} from './session'

export const SESSION_DRAFT_KEY = 'roomtone:session-draft:v1'
const DRAFT_VERSION = 1
const MAX_DRAFT_TIMELINE_POINTS = 4_000

export interface SessionDraft {
  version: number
  updatedAt: number
  finalized: boolean
  session: SavedSession
}

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function getBrowserStorage(): DraftStorage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function buildDraftSession(session: SavedSession, updatedAt: number): SavedSession {
  const metadata = { ...session }
  delete metadata.audioBlob
  delete metadata.audioMimeType
  const timeline = downsampleTimeline(metadata.timeline, MAX_DRAFT_TIMELINE_POINTS)
  return normalizeSavedSession({
    ...metadata,
    endedAt: metadata.endedAt ?? updatedAt,
    durationSeconds: metadata.durationSeconds,
    timeline: timeline.points,
    timelineDownsampled: Boolean(metadata.timelineDownsampled || timeline.downsampled),
    hasAudioRecording: false,
    audioMimeType: undefined,
    audioBlob: undefined,
  })
}

export function createSessionDraft(
  session: SavedSession,
  finalized: boolean,
  updatedAt = Date.now()
): SessionDraft {
  return {
    version: DRAFT_VERSION,
    updatedAt,
    finalized,
    session: buildDraftSession(session, updatedAt),
  }
}

export function saveSessionDraft(
  draft: SessionDraft,
  storage: DraftStorage | null = getBrowserStorage()
): boolean {
  if (!storage) return false
  try {
    storage.setItem(SESSION_DRAFT_KEY, JSON.stringify(draft))
    return true
  } catch {
    try {
      const reduced = {
        ...draft,
        session: {
          ...draft.session,
          timeline: downsampleTimeline(draft.session.timeline, 800).points,
          timelineDownsampled: true,
        },
      }
      storage.setItem(SESSION_DRAFT_KEY, JSON.stringify(reduced))
      return true
    } catch {
      return false
    }
  }
}

export function loadSessionDraft(
  storage: DraftStorage | null = getBrowserStorage()
): SessionDraft | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(SESSION_DRAFT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SessionDraft>
    if (
      parsed.version !== DRAFT_VERSION ||
      typeof parsed.finalized !== 'boolean' ||
      !parsed.session ||
      typeof parsed.session !== 'object'
    ) {
      storage.removeItem(SESSION_DRAFT_KEY)
      return null
    }
    const updatedAt = Number.isFinite(parsed.updatedAt)
      ? Number(parsed.updatedAt)
      : Date.now()
    const session = normalizeSavedSession({
      ...(parsed.session as SavedSession),
      recoveredIncomplete: true,
      audioBlob: undefined,
    })
    if (!session.id || !Number.isFinite(session.createdAt) || session.createdAt <= 0) {
      storage.removeItem(SESSION_DRAFT_KEY)
      return null
    }
    return {
      version: DRAFT_VERSION,
      updatedAt,
      finalized: parsed.finalized,
      session,
    }
  } catch {
    try {
      storage.removeItem(SESSION_DRAFT_KEY)
    } catch {
      // Storage may be blocked entirely.
    }
    return null
  }
}

export function clearSessionDraft(
  storage: DraftStorage | null = getBrowserStorage()
): void {
  if (!storage) return
  try {
    storage.removeItem(SESSION_DRAFT_KEY)
  } catch {
    // Storage may be blocked entirely.
  }
}
