/** Validated persistence for user interface and analysis preferences. */

import type { AudioSettings, PanelVisibility, ViewMode } from '../types/audio'

export const PREFERENCES_STORAGE_KEY = 'roomtone:preferences:v1'

export const DEFAULT_SETTINGS: AudioSettings = {
  fftSize: 2048,
  smoothingTimeConstant: 0.8,
  eventSensitivity: 6,
  eventCooldownMs: 600,
  referenceLevelDb: 0,
}

export const DEFAULT_PANEL_VISIBILITY: PanelVisibility = {
  waveform: true,
  spectrum: true,
  spectrogram: true,
  meter: true,
  patterns: true,
  diagnostics: true,
}

const VIEW_MODES: readonly ViewMode[] = [
  'multi',
  'waveform',
  'spectrum',
  'spectrogram',
  'patterns',
  'sessions',
]

const FFT_SIZES: readonly AudioSettings['fftSize'][] = [256, 512, 1024, 2048, 4096]

export interface AppPreferences {
  settings: AudioSettings
  viewMode: ViewMode
  panelVisibility: PanelVisibility
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  settings: DEFAULT_SETTINGS,
  viewMode: 'multi',
  panelVisibility: DEFAULT_PANEL_VISIBILITY,
}

type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem'>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number
): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, value))
    : fallback
}

export function normalizeSettings(value: unknown): AudioSettings {
  const source = isRecord(value) ? value : {}
  const fftSize = FFT_SIZES.includes(source.fftSize as AudioSettings['fftSize'])
    ? (source.fftSize as AudioSettings['fftSize'])
    : DEFAULT_SETTINGS.fftSize

  return {
    fftSize,
    smoothingTimeConstant: Math.round(
      finiteNumber(
        source.smoothingTimeConstant,
        DEFAULT_SETTINGS.smoothingTimeConstant,
        0,
        0.95
      ) * 100
    ) / 100,
    eventSensitivity: Math.round(
      finiteNumber(source.eventSensitivity, DEFAULT_SETTINGS.eventSensitivity, 1, 10)
    ),
    eventCooldownMs: Math.round(
      finiteNumber(source.eventCooldownMs, DEFAULT_SETTINGS.eventCooldownMs, 0, 10000)
    ),
    referenceLevelDb: Math.round(
      finiteNumber(source.referenceLevelDb, DEFAULT_SETTINGS.referenceLevelDb, -20, 20)
    ),
  }
}

export function normalizePanelVisibility(value: unknown): PanelVisibility {
  const source = isRecord(value) ? value : {}
  const normalize = (key: keyof PanelVisibility): boolean =>
    typeof source[key] === 'boolean' ? source[key] : DEFAULT_PANEL_VISIBILITY[key]

  return {
    waveform: normalize('waveform'),
    spectrum: normalize('spectrum'),
    spectrogram: normalize('spectrogram'),
    meter: normalize('meter'),
    patterns: normalize('patterns'),
    diagnostics: normalize('diagnostics'),
  }
}

export function normalizeViewMode(value: unknown): ViewMode {
  return VIEW_MODES.includes(value as ViewMode) ? (value as ViewMode) : 'multi'
}

export function normalizePreferences(value: unknown): AppPreferences {
  const source = isRecord(value) ? value : {}
  return {
    settings: normalizeSettings(source.settings),
    viewMode: normalizeViewMode(source.viewMode),
    panelVisibility: normalizePanelVisibility(source.panelVisibility),
  }
}

function getBrowserStorage(): PreferenceStorage | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function loadPreferences(storage: PreferenceStorage | null = getBrowserStorage()): AppPreferences {
  if (!storage) return normalizePreferences(null)
  try {
    const raw = storage.getItem(PREFERENCES_STORAGE_KEY)
    if (!raw) return normalizePreferences(null)
    return normalizePreferences(JSON.parse(raw))
  } catch {
    return normalizePreferences(null)
  }
}

export function savePreferences(
  preferences: AppPreferences,
  storage: PreferenceStorage | null = getBrowserStorage()
): boolean {
  if (!storage) return false
  try {
    storage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify({
        settings: normalizeSettings(preferences.settings),
        viewMode: normalizeViewMode(preferences.viewMode),
        panelVisibility: normalizePanelVisibility(preferences.panelVisibility),
      })
    )
    return true
  } catch {
    return false
  }
}
