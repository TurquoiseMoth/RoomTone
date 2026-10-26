/** Shared frequency/decibel scale conversions used by every canvas renderer. */

export const MIN_FREQUENCY_HZ = 20
export const MAX_FREQUENCY_HZ = 20000
export const MIN_DECIBEL = -100
export const MAX_DECIBEL = 0

export const DB_TICKS = [-12, -24, -36, -48, -60, -72, -84, -96]

const LOG_FREQUENCY_TICKS = [
  20, 30, 50, 70, 100, 200, 300, 500, 700, 1000, 2000, 3000, 5000, 7000, 10000,
  16000, 20000,
]

export type FrequencyScale = 'log' | 'linear'

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function frequencyToNormalized(
  frequencyHz: number,
  minHz = MIN_FREQUENCY_HZ,
  maxHz = MAX_FREQUENCY_HZ,
  scale: FrequencyScale = 'log'
): number {
  if (maxHz <= minHz) return 0
  const frequency = clamp(frequencyHz, minHz, maxHz)
  if (scale === 'linear') {
    return (frequency - minHz) / (maxHz - minHz)
  }
  return Math.log(frequency / minHz) / Math.log(maxHz / minHz)
}

export function normalizedToFrequency(
  normalized: number,
  minHz = MIN_FREQUENCY_HZ,
  maxHz = MAX_FREQUENCY_HZ,
  scale: FrequencyScale = 'log'
): number {
  const value = clamp(normalized, 0, 1)
  if (scale === 'linear') {
    return minHz + value * (maxHz - minHz)
  }
  return minHz * (maxHz / minHz) ** value
}

export function frequencyToX(
  frequencyHz: number,
  width: number,
  minHz = MIN_FREQUENCY_HZ,
  maxHz = MAX_FREQUENCY_HZ,
  scale: FrequencyScale = 'log'
): number {
  return frequencyToNormalized(frequencyHz, minHz, maxHz, scale) * width
}

export function xToFrequency(
  x: number,
  width: number,
  minHz = MIN_FREQUENCY_HZ,
  maxHz = MAX_FREQUENCY_HZ,
  scale: FrequencyScale = 'log'
): number {
  if (width <= 0) return minHz
  return normalizedToFrequency(x / width, minHz, maxHz, scale)
}

/** Returns 0 at the bottom (bass) and 1 at the top (treble). */
export function frequencyToNormalizedY(
  frequencyHz: number,
  minHz = MIN_FREQUENCY_HZ,
  maxHz = MAX_FREQUENCY_HZ,
  scale: FrequencyScale = 'log'
): number {
  return 1 - frequencyToNormalized(frequencyHz, minHz, maxHz, scale)
}

export function normalizedYToFrequency(
  normalizedY: number,
  minHz = MIN_FREQUENCY_HZ,
  maxHz = MAX_FREQUENCY_HZ,
  scale: FrequencyScale = 'log'
): number {
  return normalizedToFrequency(1 - normalizedY, minHz, maxHz, scale)
}

export function decibelToNormalized(
  decibels: number,
  minDb = MIN_DECIBEL,
  maxDb = MAX_DECIBEL
): number {
  if (maxDb <= minDb) return 0
  return (clamp(decibels, minDb, maxDb) - minDb) / (maxDb - minDb)
}

export function normalizedToDecibel(
  normalized: number,
  minDb = MIN_DECIBEL,
  maxDb = MAX_DECIBEL
): number {
  return minDb + clamp(normalized, 0, 1) * (maxDb - minDb)
}

export function decibelToY(
  decibels: number,
  height: number,
  minDb = MIN_DECIBEL,
  maxDb = MAX_DECIBEL
): number {
  return (1 - decibelToNormalized(decibels, minDb, maxDb)) * height
}

export function yToDecibel(
  y: number,
  height: number,
  minDb = MIN_DECIBEL,
  maxDb = MAX_DECIBEL
): number {
  if (height <= 0) return minDb
  return normalizedToDecibel(1 - y / height, minDb, maxDb)
}

function niceLinearStep(span: number, targetTicks: number): number {
  const rough = span / Math.max(1, targetTicks)
  const exponent = Math.floor(Math.log10(Math.max(1, rough)))
  const fraction = rough / 10 ** exponent
  const niceFraction = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10
  return niceFraction * 10 ** exponent
}

/** Major/minor frequency ticks shared by axes, grids and labels. */
export function getFrequencyTicks(
  minHz = MIN_FREQUENCY_HZ,
  maxHz = MAX_FREQUENCY_HZ,
  scale: FrequencyScale = 'log'
): { frequencyHz: number; major: boolean }[] {
  const low = Math.max(1, Math.min(minHz, maxHz))
  const high = Math.max(low, maxHz)

  if (scale === 'log') {
    return LOG_FREQUENCY_TICKS.filter((frequency) => frequency >= low && frequency <= high).map(
      (frequency) => ({
        frequencyHz: frequency,
        major: frequency === 20 || frequency % 1000 === 0 || frequency === 50 || frequency === 100,
      })
    )
  }

  const step = niceLinearStep(high - low, 8)
  const first = Math.ceil(low / step) * step
  const ticks: { frequencyHz: number; major: boolean }[] = []
  for (let frequency = first; frequency <= high + step * 0.001; frequency += step) {
    ticks.push({
      frequencyHz: Math.round(frequency),
      major: true,
    })
  }
  return ticks
}

export function formatFrequency(frequencyHz: number): string {
  if (!Number.isFinite(frequencyHz)) return '--'
  if (frequencyHz >= 1000) {
    const value = frequencyHz / 1000
    return `${value % 1 === 0 ? value.toFixed(0) : value.toFixed(1)}k`
  }
  return `${Math.round(frequencyHz)}`
}

export function formatFrequencyLong(frequencyHz: number): string {
  if (!Number.isFinite(frequencyHz)) return '-- Hz'
  if (frequencyHz >= 1000) {
    const value = frequencyHz / 1000
    return `${value % 1 === 0 ? value.toFixed(0) : value.toFixed(1)} kHz`
  }
  return `${Math.round(frequencyHz)} Hz`
}

export function formatDecibels(decibels: number, digits = 1): string {
  if (!Number.isFinite(decibels)) return '-- dBFS'
  return `${decibels.toFixed(digits)} dBFS`
}
