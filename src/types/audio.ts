/**
 * RoomTone — Audio System & Analysis Types
 * 
 * Defines core types for:
 * 1. Web Audio graph nodes and device enumeration
 * 2. Real-time DSP measurements (RMS, Peak, dBFS, Centroid, Flatness)
 * 3. Acoustic sound event detection & classification
 * 4. Room acoustic baseline & environmental monitoring
 * 5. Session recording and local IndexedDB persistence
 */

export type AudioConnectionStatus =
  | 'disconnected'
  | 'requesting'
  | 'connecting'
  | 'active'
  | 'paused'
  | 'error'

export type SignalHealth = 'silent' | 'quiet' | 'optimal' | 'hot' | 'clipping'

export interface AudioInputDevice {
  deviceId: string
  label: string
}

export interface AudioNodes {
  context: AudioContext
  stream: MediaStream
  source: MediaStreamAudioSourceNode
  analyser: AnalyserNode
  mediaRecorder?: MediaRecorder
}

export interface AudioSettings {
  fftSize: 256 | 512 | 1024 | 2048 | 4096
  smoothingTimeConstant: number
  minDecibels: number
  maxDecibels: number
  frequencyScale: 'logarithmic' | 'linear'
  waveformScale: 'auto' | 1 | 2 | 5 | 10
  timeWindowMs: number
  spectrogramDurationSec: number
  eventSensitivity: number // 1 to 10
  eventCooldownMs: number
  referenceLevelDb: number // User offset
}

export interface DominantFrequencyInfo {
  frequencyHz: number
  noteName: string
  centsOffset: number
  magnitudeDb: number
}

export interface SpectralPeak {
  frequencyHz: number
  magnitudeDb: number
  label?: string
}

export interface AcousticMetrics {
  rmsDbfs: number
  peakDbfs: number
  leqDbfs: number // Short-term 3-second equivalent continuous level
  noiseFloorDbfs: number
  sessionMinDbfs: number
  sessionMaxDbfs: number
  sessionAvgDbfs: number
  dominant: DominantFrequencyInfo | null
  topPeaks: SpectralPeak[]
  spectralCentroidHz: number // Spectral brightness
  spectralFlatness: number // 0 (pure tone) to 1 (white noise)
  spectralBandwidthHz: number
  lowHighRatio: number // Ratio of bass (<500Hz) to treble (>2kHz) energy
  stableHumHz: number | null // E.g., 50Hz, 60Hz or 120Hz mains/fan hum
  isClipping: boolean
  signalHealth: SignalHealth
}

export type SoundEventType =
  | 'transient' // Claps, taps, clicks, sudden impacts
  | 'sustained' // Fans, drones, continuous hums
  | 'periodic' // Engine idles, rhythmic pulses
  | 'speech-like' // Vocal formant harmonics
  | 'manual' // User-marked annotation

export interface SoundEvent {
  id: string
  timestamp: number // Milliseconds from session start or epoch
  timestampFormatted: string
  type: SoundEventType
  label: string
  peakDbfs: number
  durationMs: number
  confidence: number // 0% to 100%
  dominantHz?: number
}

export interface RoomBaseline {
  id: string
  createdAt: number
  roomName: string
  ambientRmsDbfs: number
  noiseFloorDbfs: number
  spectralCentroidHz: number
  spectralProfile: number[] // Normalized frequency snapshot
}

export interface SessionTimelinePoint {
  timeOffsetSec: number
  rmsDbfs: number
  peakDbfs: number
  dominantHz: number
}

export interface SavedSession {
  id: string
  name: string
  createdAt: number
  durationSeconds: number
  deviceLabel: string
  sampleRate: number
  fftSize: number
  metricsSummary: {
    minDbfs: number
    maxDbfs: number
    avgDbfs: number
    noiseFloorDbfs: number
    dominantHz: number
    spectralCentroidHz: number
  }
  timeline: SessionTimelinePoint[]
  events: SoundEvent[]
  hasAudioRecording: boolean
  audioBlob?: Blob
}

export type ViewMode =
  | 'multi'
  | 'waveform'
  | 'spectrum'
  | 'spectrogram'
  | 'patterns'
  | 'sessions'

export interface PanelVisibility {
  waveform: boolean
  spectrum: boolean
  spectrogram: boolean
  meter: boolean
  patterns: boolean
  diagnostics: boolean
}
