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

/**
 * Builds a compact, logarithmically spaced spectral profile from analyser byte
 * data. Stored baselines and live frames use the same binning so comparisons
 * are meaningful.
 */
export function buildSpectralProfile(fftBytes: Uint8Array, profileBins = 64): number[] {
  const bins = Math.max(8, Math.floor(profileBins))
  const output = new Array<number>(bins).fill(0)
  if (fftBytes.length === 0) return output

  const minIndex = 1
  const maxIndex = Math.max(minIndex + 1, fftBytes.length - 1)
  const logMin = Math.log(minIndex)
  const logRange = Math.log(maxIndex) - logMin

  for (let profileIndex = 0; profileIndex < bins; profileIndex++) {
    const start = Math.floor(Math.exp(logMin + (profileIndex / bins) * logRange))
    const end = Math.max(
      start + 1,
      Math.floor(Math.exp(logMin + ((profileIndex + 1) / bins) * logRange))
    )
    let sum = 0
    let count = 0
    for (let index = start; index < Math.min(end, fftBytes.length); index++) {
      sum += fftBytes[index]
      count++
    }
    output[profileIndex] = count > 0 ? Math.round(sum / count) : 0
  }

  return output
}
