/** Reusable analyser buffers that stay valid when FFT size changes. */

export interface AnalysisBuffers {
  fftSize: number
  fftBytes: Uint8Array<ArrayBuffer>
  fftDb: Float32Array<ArrayBuffer>
  timeDomain: Float32Array<ArrayBuffer>
}

export function createAnalysisBuffers(fftSize: number): AnalysisBuffers {
  const safeFftSize = Math.max(32, Math.floor(fftSize))
  const binCount = Math.floor(safeFftSize / 2)
  return {
    fftSize: safeFftSize,
    fftBytes: new Uint8Array(new ArrayBuffer(binCount)),
    fftDb: new Float32Array(new ArrayBuffer(binCount * Float32Array.BYTES_PER_ELEMENT)),
    timeDomain: new Float32Array(new ArrayBuffer(safeFftSize * Float32Array.BYTES_PER_ELEMENT)),
  }
}

/**
 * Returns the current buffers when the FFT size matches, otherwise allocates
 * fresh arrays. Callers must always use the returned buffers.
 */
export function ensureAnalysisBuffers(
  current: AnalysisBuffers | null,
  fftSize: number
): { buffers: AnalysisBuffers; changed: boolean } {
  if (current && current.fftSize === fftSize) {
    return { buffers: current, changed: false }
  }
  return { buffers: createAnalysisBuffers(fftSize), changed: true }
}

export const SPECTRAL_PROFILE_VERSION = 2
export const SPECTRAL_PROFILE_BINS = 64
export const SPECTRAL_PROFILE_MIN_HZ = 20
export const SPECTRAL_PROFILE_MAX_HZ = 16_000

/**
 * Builds a compact spectral profile using fixed logarithmic frequency bands.
 * The physical band edges do not depend on FFT size, so profiles from different
 * FFT resolutions can be compared. Bands above Nyquist remain zero and must be
 * treated as unavailable rather than quiet.
 */
export function buildSpectralProfile(
  fftBytes: Uint8Array,
  profileBins = SPECTRAL_PROFILE_BINS,
  sampleRate = 48_000,
  fftSize = fftBytes.length * 2
): number[] {
  const bins = Math.max(8, Math.floor(profileBins))
  const output = new Array<number>(bins).fill(0)
  if (
    fftBytes.length === 0 ||
    !Number.isFinite(sampleRate) ||
    sampleRate <= 0 ||
    !Number.isFinite(fftSize) ||
    fftSize <= 0
  ) {
    return output
  }

  const nyquist = sampleRate / 2
  const maxHz = Math.min(SPECTRAL_PROFILE_MAX_HZ, nyquist)
  if (maxHz <= SPECTRAL_PROFILE_MIN_HZ) return output

  const logMin = Math.log(SPECTRAL_PROFILE_MIN_HZ)
  const logRange = Math.log(maxHz / SPECTRAL_PROFILE_MIN_HZ)

  for (let profileIndex = 0; profileIndex < bins; profileIndex++) {
    const startHz = Math.exp(logMin + (profileIndex / bins) * logRange)
    const endHz = Math.exp(logMin + ((profileIndex + 1) / bins) * logRange)
    const start = Math.max(
      1,
      Math.min(fftBytes.length - 1, Math.floor((startHz * fftSize) / sampleRate))
    )
    const end = Math.max(
      start + 1,
      Math.min(fftBytes.length, Math.ceil((endHz * fftSize) / sampleRate))
    )
    let sum = 0
    let count = 0
    for (let index = start; index < end; index++) {
      sum += fftBytes[index]
      count++
    }
    output[profileIndex] = count > 0 ? Math.round(sum / count) : 0
  }

  return output
}

export function spectralProfileMaxHz(sampleRate: number): number {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) return 0
  return Math.min(SPECTRAL_PROFILE_MAX_HZ, sampleRate / 2)
}
