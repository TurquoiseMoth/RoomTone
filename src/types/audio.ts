/** Shared types for the audio graph, DSP metrics, events and persistence. */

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
  profileDrift: number // 0..100 mean difference from the selected baseline profile
  profileDriftStatus: 'none' | 'comparable' | 'approximate' | 'unsupported'
  isClipping: boolean
  signalHealth: SignalHealth
}

export type SoundEventType =
  | 'transient' // Claps, taps, clicks, sudden impacts
  | 'sustained' // Fans, drones, continuous hums
  | 'periodic' // Engine idles, rhythmic pulses
  | 'speech-like' // Vocal formant harmonics (heuristic)
  | 'ambient-change' // Deviation from a stored room baseline
  | 'manual' // User-marked annotation

export interface SoundEvent {
  id: string
  timestamp: number // Epoch milliseconds
  timeOffsetSec?: number // Seconds from capture start when observed during a session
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
  spectralProfile: number[] // Byte-scaled profile snapshot (0..255)
  sampleRate?: number
  fftSize?: number
  deviceLabel?: string
  referenceLevelDb?: number
  profileVersion?: number
  profileBins?: number
  profileMinHz?: number
  profileMaxHz?: number
}

export interface SessionTimelinePoint {
  timeOffsetSec: number
  rmsDbfs: number
  peakDbfs: number
  dominantHz: number
  spectralCentroidHz?: number
  noiseFloorDbfs?: number
}

export interface SessionSummary {
  minDbfs: number
  maxDbfs: number
  peakDbfs: number
  avgDbfs: number
  leqDbfs: number
  noiseFloorDbfs: number
  dominantHz: number
  spectralCentroidHz: number
  spectralFlatness: number
  sampleCount: number
}

export interface SavedSession {
  id: string
  name: string
  createdAt: number // Epoch milliseconds when capture started
  endedAt?: number // Epoch milliseconds when capture stopped (missing on legacy records)
  durationSeconds: number
  deviceLabel: string
  sampleRate: number
  fftSize: number
  referenceLevelDb?: number // Relative trim applied to stored levels; never dB SPL calibration
  capturedDurationSeconds?: number // Time spent actively analysing, excluding pauses
  pausedDurationSeconds?: number
  timelineCoverageSeconds?: number // Span of the saved timeline; can exceed captured time when paused
  timelineDownsampled?: boolean
  eventsDropped?: number
  recoveredIncomplete?: boolean
  metricsSummary: SessionSummary
  timeline: SessionTimelinePoint[]
  events: SoundEvent[]
  hasAudioRecording: boolean
  audioMimeType?: string
  audioBlob?: Blob
}

export interface SessionSaveNotice {
  kind: 'success' | 'warning' | 'error'
  message: string
  canRetry?: boolean
}

export interface GuidedScanState {
  status: 'idle' | 'running' | 'completed' | 'cancelled'
  durationSeconds: number
  elapsedSeconds: number
  sessionId: string | null
  name: string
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
