import { describe, expect, it } from 'vitest'
import { buildSpectralProfile, createAnalysisBuffers, ensureAnalysisBuffers } from './analysisBuffers'

describe('analysis buffers', () => {
  it('allocates typed buffers for the requested FFT size', () => {
    const buffers = createAnalysisBuffers(2048)
    expect(buffers.fftSize).toBe(2048)
    expect(buffers.fftBytes).toHaveLength(1024)
    expect(buffers.fftDb).toHaveLength(1024)
    expect(buffers.timeDomain).toHaveLength(2048)
    expect(buffers.fftBytes.buffer).toBeInstanceOf(ArrayBuffer)
  })

  it('reuses matching buffers and replaces stale snapshots on resize', () => {
    const current = createAnalysisBuffers(2048)
    const unchanged = ensureAnalysisBuffers(current, 2048)
    expect(unchanged.changed).toBe(false)
    expect(unchanged.buffers).toBe(current)

    const resized = ensureAnalysisBuffers(current, 4096)
    expect(resized.changed).toBe(true)
    expect(resized.buffers).not.toBe(current)
    expect(resized.buffers.fftSize).toBe(4096)
    expect(resized.buffers.fftBytes).toHaveLength(2048)
    expect(resized.buffers.timeDomain).toHaveLength(4096)
    expect(current.fftBytes).toHaveLength(1024)
  })

  it('clamps invalid FFT sizes to a practical minimum', () => {
    expect(createAnalysisBuffers(0).fftSize).toBe(32)
    expect(createAnalysisBuffers(31.9).fftSize).toBe(32)
    expect(createAnalysisBuffers(256.9).fftSize).toBe(256)
  })

  it('builds a stable log-spaced byte profile', () => {
    const bytes = new Uint8Array(1024)
    for (let index = 0; index < bytes.length; index++) {
      bytes[index] = index % 256
    }

    const profile = buildSpectralProfile(bytes, 64)
    expect(profile).toHaveLength(64)
    expect(profile.every((value) => Number.isFinite(value) && value >= 0 && value <= 255)).toBe(true)
    expect(profile.some((value) => value > 0)).toBe(true)
    expect(buildSpectralProfile(new Uint8Array(), 64)).toEqual(new Array(64).fill(0))
    expect(buildSpectralProfile(bytes, 1)).toHaveLength(8)
  })

  it('does not mutate analyser byte input', () => {
    const bytes = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7])
    const copy = [...bytes]
    buildSpectralProfile(bytes, 8)
    expect([...bytes]).toEqual(copy)
  })
})
