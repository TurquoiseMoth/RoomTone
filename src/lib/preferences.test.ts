import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PANEL_VISIBILITY,
  DEFAULT_SETTINGS,
  loadPreferences,
  normalizePreferences,
  normalizeSettings,
  savePreferences,
} from './preferences'

function memoryStorage(initial?: string) {
  let value = initial ?? null
  return {
    getItem: () => value,
    setItem: (_key: string, next: string) => {
      value = next
    },
    read: () => value,
  }
}

describe('preferences', () => {
  it('normalizes malformed values and clamps sliders', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(
      normalizeSettings({
        fftSize: 999,
        smoothingTimeConstant: 4,
        eventSensitivity: -3,
        eventCooldownMs: 99_999,
        referenceLevelDb: 40,
      })
    ).toMatchObject({
      fftSize: 2048,
      smoothingTimeConstant: 0.95,
      eventSensitivity: 1,
      eventCooldownMs: 10_000,
      referenceLevelDb: 20,
    })
    expect(normalizePreferences({ viewMode: 'unknown' })).toEqual({
      settings: DEFAULT_SETTINGS,
      viewMode: 'multi',
      panelVisibility: DEFAULT_PANEL_VISIBILITY,
    })
  })

  it('round-trips saved preferences and rejects malformed JSON', () => {
    const storage = memoryStorage()
    expect(
      savePreferences(
        {
          settings: { ...DEFAULT_SETTINGS, fftSize: 4096, referenceLevelDb: -4 },
          viewMode: 'sessions',
          panelVisibility: { ...DEFAULT_PANEL_VISIBILITY, meter: false },
        },
        storage
      )
    ).toBe(true)
    expect(storage.read()).toContain('"viewMode":"sessions"')
    const loaded = loadPreferences(storage)
    expect(loaded.settings.fftSize).toBe(4096)
    expect(loaded.settings.referenceLevelDb).toBe(-4)
    expect(loaded.viewMode).toBe('sessions')
    expect(loaded.panelVisibility.meter).toBe(false)

    const malformed = memoryStorage('{not-json')
    expect(loadPreferences(malformed)).toEqual(normalizePreferences(null))
  })
})
