/**
 * Central hook: audio lifecycle, metric extraction loop, event detection,
 * baseline calibration and recording-scoped session persistence.
 */

import { useState, useRef, useEffect, useCallback } from 'react'
import type {
  AudioNodes,
  AudioInputDevice,
  AudioConnectionStatus,
  AudioSettings,
  AcousticMetrics,
  SoundEvent,
  RoomBaseline,
  SessionTimelinePoint,
  SavedSession,
  SessionSaveNotice,
  GuidedScanState,
} from '../types/audio'
import {
  setupAudio,
  teardownAudio,
  getAudioInputDevices,
  formatAudioError,
  reconfigureAnalyser,
  createSessionRecorder,
  isSessionAudioRecordingSupported,
  type SessionRecorder,
} from '../lib/audio'
import {
  computeRMS,
  computePeak,
  linearToDBFS,
  findDominantFrequency,
  findTopPeaks,
  computeSpectralCentroid,
  computeSpectralFlatness,
  computeSpectralBandwidth,
  computeLowHighRatio,
  detectStableHum,
  assessSignalHealth,
  computeEnergyLeq,
  percentile,
  computeProfileDrift,
  clamp,
  SILENCE_DBFS,
  SoundEventDetector,
  AmbientChangeDetector,
} from '../lib/dsp'
import {
  buildSpectralProfile,
  ensureAnalysisBuffers,
  SPECTRAL_PROFILE_BINS,
  SPECTRAL_PROFILE_MAX_HZ,
  SPECTRAL_PROFILE_MIN_HZ,
  SPECTRAL_PROFILE_VERSION,
  type AnalysisBuffers,
} from '../lib/analysisBuffers'
import { getBaselineCompatibility } from '../lib/baselines'
import { DEFAULT_SETTINGS, normalizeSettings } from '../lib/preferences'
import {
  clearSessionDraft,
  createSessionDraft,
  loadSessionDraft,
  saveSessionDraft,
  type SessionDraft,
} from '../lib/recovery'
import {
  downsampleTimeline,
  makeSessionId,
  MAX_SESSION_EVENTS,
  MAX_SESSION_TIMELINE_POINTS,
  sessionDurationSeconds,
  SessionAccumulator,
} from '../lib/session'
import {
  saveSessionToDB,
  getAllBaselines,
  saveBaselineToDB,
  deleteBaselineFromDB,
  describeStorageError,
} from '../lib/storage'
import { cleanDisplayText } from '../lib/text'

export { DEFAULT_SETTINGS }

const DEFAULT_METRICS: AcousticMetrics = {
  rmsDbfs: SILENCE_DBFS,
  peakDbfs: SILENCE_DBFS,
  leqDbfs: SILENCE_DBFS,
  noiseFloorDbfs: SILENCE_DBFS,
  sessionMinDbfs: SILENCE_DBFS,
  sessionMaxDbfs: SILENCE_DBFS,
  sessionAvgDbfs: SILENCE_DBFS,
  dominant: null,
  topPeaks: [],
  spectralCentroidHz: 0,
  spectralFlatness: 0,
  spectralBandwidthHz: 0,
  lowHighRatio: 1,
  stableHumHz: null,
  profileDrift: 0,
  profileDriftStatus: 'none',
  isClipping: false,
  signalHealth: 'silent',
}

const SESSION_SAVED_EVENT = 'roomtone:session-saved'

interface UseAudioAnalyzerOptions {
  onLog?: (message: string) => void
  settings?: AudioSettings
}

function round1(value: number): number {
  return Math.round(value * 10) / 10
}

export function useAudioAnalyzer(options: UseAudioAnalyzerOptions = {}) {
  const { onLog } = options
  const [settings, setSettings] = useState<AudioSettings>(options.settings || DEFAULT_SETTINGS)
  const [status, setStatus] = useState<AudioConnectionStatus>('disconnected')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const [devices, setDevices] = useState<AudioInputDevice[]>([])
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('')
  const [sampleRate, setSampleRate] = useState<number>(48000)

  const nodesRef = useRef<AudioNodes | null>(null)
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null)

  const [metrics, setMetrics] = useState<AcousticMetrics>(DEFAULT_METRICS)
  const metricsRef = useRef<AcousticMetrics>(DEFAULT_METRICS)

  const [events, setEvents] = useState<SoundEvent[]>([])
  const eventDetectorRef = useRef<SoundEventDetector>(new SoundEventDetector())
  const ambientDetectorRef = useRef<AmbientChangeDetector>(new AmbientChangeDetector())

  const [baselines, setBaselines] = useState<RoomBaseline[]>([])
  const [currentBaseline, setCurrentBaseline] = useState<RoomBaseline | null>(null)
  const currentBaselineRef = useRef<RoomBaseline | null>(null)
  const [isCalibratingBaseline, setIsCalibratingBaseline] = useState(false)
  const isCalibratingBaselineRef = useRef(false)
  const baselineTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const baselineBufferRef = useRef<{ rms: number[]; centroids: number[]; profiles: number[][] }>({
    rms: [],
    centroids: [],
    profiles: [],
  })

  const [isRecordingSession, setIsRecordingSession] = useState(false)
  const [sessionDurationSec, setSessionDurationSec] = useState(0)
  const [sessionName, setSessionName] = useState('Room Tone Session')
  const [sessionSaveNotice, setSessionSaveNotice] = useState<SessionSaveNotice | null>(null)
  const sessionActiveRef = useRef(false)
  const sessionStartedAtRef = useRef(0)
  const sessionNameRef = useRef(sessionName)
  const sessionIdRef = useRef('')
  const sessionTimelineRef = useRef<SessionTimelinePoint[]>([])
  const sessionEventsRef = useRef<SoundEvent[]>([])
  const sessionRecorderRef = useRef<SessionRecorder | null>(null)
  const sessionAccumulatorRef = useRef(new SessionAccumulator())
  const sessionFftSizeRef = useRef<AudioSettings['fftSize']>(DEFAULT_SETTINGS.fftSize)
  const sessionSampleRateRef = useRef(48000)
  const sessionDeviceLabelRef = useRef('Default Input')
  const sessionReferenceLevelDbRef = useRef(0)
  const sessionCapturedMsRef = useRef(0)
  const sessionPausedMsRef = useRef(0)
  const sessionResumedAtRef = useRef(0)
  const sessionPausedAtRef = useRef(0)
  const sessionTimelineDownsampledRef = useRef(false)
  const sessionEventsDroppedRef = useRef(0)
  const lastDraftSavedAtRef = useRef(0)
  const finalizingSessionRef = useRef<Promise<SavedSession | null> | null>(null)
  const lastFailedSessionRef = useRef<SavedSession | null>(null)
  const [recoveryDraft, setRecoveryDraft] = useState<SessionDraft | null>(() => loadSessionDraft())
  const recoveryDraftRef = useRef<SessionDraft | null>(recoveryDraft)

  const [guidedScan, setGuidedScan] = useState<GuidedScanState>({
    status: 'idle',
    durationSeconds: 60,
    elapsedSeconds: 0,
    sessionId: null,
    name: '',
  })
  const guidedDeadlineRef = useRef(0)
  const guidedCompletingRef = useRef(false)

  const leqHistoryRef = useRef<{ timestamp: number; level: number }[]>([])
  const activeDeviceLabelRef = useRef('Default Microphone')
  const startRequestIdRef = useRef(0)

  const selectedDeviceIdRef = useRef(selectedDeviceId)
  const settingsRef = useRef(settings)
  const statusRef = useRef(status)

  useEffect(() => {
    selectedDeviceIdRef.current = selectedDeviceId
  }, [selectedDeviceId])

  useEffect(() => {
    settingsRef.current = settings
  }, [settings])

  useEffect(() => {
    statusRef.current = status
  }, [status])

  useEffect(() => {
    sessionNameRef.current = sessionName
  }, [sessionName])

  useEffect(() => {
    currentBaselineRef.current = currentBaseline
  }, [currentBaseline])

  useEffect(() => {
    if (!sessionSaveNotice || sessionSaveNotice.kind === 'error') return
    const timeout = window.setTimeout(() => setSessionSaveNotice(null), 7000)
    return () => window.clearTimeout(timeout)
  }, [sessionSaveNotice])

  useEffect(() => {
    if (!isRecordingSession) return
    const interval = window.setInterval(() => {
      if (sessionStartedAtRef.current > 0) {
        setSessionDurationSec((Date.now() - sessionStartedAtRef.current) / 1000)
      }
    }, 500)
    return () => window.clearInterval(interval)
  }, [isRecordingSession])

  const log = useCallback(
    (message: string) => {
      if (!onLog) return
      const time = new Date().toTimeString().split(' ')[0]
      onLog(`[${time}] ${message}`)
    },
    [onLog]
  )

  const notifySessionSaved = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SESSION_SAVED_EVENT))
    }
  }, [])

  const pushEvent = useCallback((event: SoundEvent) => {
    if (sessionStartedAtRef.current > 0) {
      event.timeOffsetSec = Math.max(
        0,
        Math.round(((event.timestamp - sessionStartedAtRef.current) / 1000) * 10) / 10
      )
    }
    setEvents((previous) => [event, ...previous.slice(0, 49)])
    if (sessionActiveRef.current) {
      if (sessionEventsRef.current.length < MAX_SESSION_EVENTS) {
        sessionEventsRef.current.push(event)
      } else {
        sessionEventsDroppedRef.current++
      }
    }
  }, [])

  const refreshDevices = useCallback(async () => {
    try {
      const deviceList = await getAudioInputDevices()
      setDevices(deviceList)
      if (deviceList.length > 0 && !selectedDeviceIdRef.current) {
        setSelectedDeviceId(deviceList[0].deviceId)
        selectedDeviceIdRef.current = deviceList[0].deviceId
      }
    } catch {
      // Device enumeration can fail before permission; retry after capture starts.
    }
  }, [])

  const capturedDurationMs = useCallback((endedAt: number): number => {
    if (sessionStartedAtRef.current <= 0) return 0
    let capturedMs = sessionCapturedMsRef.current
    if (sessionResumedAtRef.current > 0) {
      capturedMs += Math.max(0, endedAt - sessionResumedAtRef.current)
    }
    return Math.max(0, capturedMs)
  }, [])

  const pausedDurationMs = useCallback((endedAt: number): number => {
    let pausedMs = sessionPausedMsRef.current
    if (sessionPausedAtRef.current > 0) {
      pausedMs += Math.max(0, endedAt - sessionPausedAtRef.current)
    }
    return Math.max(0, pausedMs)
  }, [])

  const buildSessionSnapshot = useCallback(
    (endedAt: number): SavedSession | null => {
      const startedAt = sessionStartedAtRef.current
      if (startedAt <= 0) return null
      const duration = sessionDurationSeconds(startedAt, endedAt)
      const capturedSeconds =
        Math.round((capturedDurationMs(endedAt) / 1000) * 10) / 10
      const pausedSeconds = Math.round((pausedDurationMs(endedAt) / 1000) * 10) / 10
      const timelineResult = downsampleTimeline(
        sessionTimelineRef.current,
        MAX_SESSION_TIMELINE_POINTS
      )
      const timeline = timelineResult.points
      const timelineCoverageSeconds =
        timeline.length > 1
          ? Math.max(
              0,
              timeline[timeline.length - 1].timeOffsetSec - timeline[0].timeOffsetSec
            )
          : 0

      return {
        id: sessionIdRef.current || makeSessionId(),
        name: sessionNameRef.current,
        createdAt: startedAt,
        endedAt,
        durationSeconds: Math.round(duration * 10) / 10,
        deviceLabel: sessionDeviceLabelRef.current,
        sampleRate: sessionSampleRateRef.current,
        fftSize: sessionFftSizeRef.current,
        referenceLevelDb: sessionReferenceLevelDbRef.current,
        capturedDurationSeconds: Math.min(capturedSeconds, duration),
        pausedDurationSeconds: Math.min(pausedSeconds, duration),
        timelineCoverageSeconds,
        timelineDownsampled: Boolean(
          sessionTimelineDownsampledRef.current || timelineResult.downsampled
        ),
        eventsDropped: sessionEventsDroppedRef.current,
        recoveredIncomplete: false,
        metricsSummary: sessionAccumulatorRef.current.getSummary(),
        timeline,
        events: [...sessionEventsRef.current],
        hasAudioRecording: false,
      }
    },
    [capturedDurationMs, pausedDurationMs]
  )

  const checkpointSession = useCallback(
    (finalized = false) => {
      if (sessionStartedAtRef.current <= 0) return
      const now = Date.now()
      const session = buildSessionSnapshot(now)
      if (!session) return
      const saved = saveSessionDraft(createSessionDraft(session, finalized, now))
      if (!saved) {
        log('Warning: The local session checkpoint could not be written.')
      }
    },
    [buildSessionSnapshot, log]
  )

  const finalizeSession = useCallback(async (): Promise<SavedSession | null> => {
    if (!sessionActiveRef.current || sessionStartedAtRef.current <= 0) return null
    if (finalizingSessionRef.current) return finalizingSessionRef.current

    const endedAt = Date.now()
    const snapshot = buildSessionSnapshot(endedAt)
    if (!snapshot) return null
    const name = snapshot.name
    const duration = snapshot.durationSeconds
    const summary = snapshot.metricsSummary
    const draft = createSessionDraft(snapshot, true, endedAt)
    saveSessionDraft(draft)

    sessionActiveRef.current = false
    sessionStartedAtRef.current = 0
    sessionResumedAtRef.current = 0
    sessionPausedAtRef.current = 0
    setIsRecordingSession(false)

    const operation = (async (): Promise<SavedSession | null> => {
      let audioBlob: Blob | undefined
      let audioMimeType: string | undefined
      let audioWarning: string | null = null

      const activeRecorder = sessionRecorderRef.current
      sessionRecorderRef.current = null
      if (activeRecorder) {
        try {
          audioBlob = await activeRecorder.stopAndGetBlob()
          audioMimeType = audioBlob.type || activeRecorder.mimeType
          if (audioBlob.size === 0) {
            audioBlob = undefined
            audioMimeType = undefined
            audioWarning = 'The browser produced an empty raw-audio file.'
          }
        } catch (error) {
          audioWarning =
            error instanceof Error ? error.message : 'Raw audio recording could not be finalized.'
        }
      }

      const session: SavedSession = {
        ...snapshot,
        hasAudioRecording: !!audioBlob,
        audioMimeType,
        audioBlob,
      }

      sessionTimelineRef.current = []
      sessionEventsRef.current = []
      sessionAccumulatorRef.current.reset()
      sessionIdRef.current = ''
      sessionCapturedMsRef.current = 0
      sessionPausedMsRef.current = 0
      sessionTimelineDownsampledRef.current = false
      sessionEventsDroppedRef.current = 0
      lastDraftSavedAtRef.current = 0
      setSessionDurationSec(duration)
      lastFailedSessionRef.current = null

      try {
        await saveSessionToDB(session)
        lastFailedSessionRef.current = null
        clearSessionDraft()
        setRecoveryDraft(null)
        recoveryDraftRef.current = null
        notifySessionSaved()
        setSessionSaveNotice({
          kind: audioWarning ? 'warning' : 'success',
          message: audioWarning
            ? `Session "${name}" saved without raw audio: ${audioWarning}`
            : `Session "${name}" saved (${duration.toFixed(1)}s, ${session.events.length} events).`,
        })
        log(
          `Session saved: "${name}" (${duration.toFixed(1)}s, ${session.events.length} events, ${summary.sampleCount} samples)`
        )
      } catch (error) {
        const message = describeStorageError(error)
        lastFailedSessionRef.current = session
        setRecoveryDraft(draft)
        recoveryDraftRef.current = draft
        setSessionSaveNotice({ kind: 'error', message, canRetry: true })
        log(`Error: ${message}`)
      }

      return session
    })()

    finalizingSessionRef.current = operation
    try {
      return await operation
    } finally {
      finalizingSessionRef.current = null
    }
  }, [buildSessionSnapshot, log, notifySessionSaved])

  const cleanupBaselineTimer = useCallback(() => {
    if (baselineTimeoutRef.current) {
      clearTimeout(baselineTimeoutRef.current)
      baselineTimeoutRef.current = null
    }
    isCalibratingBaselineRef.current = false
    setIsCalibratingBaseline(false)
  }, [])

  const stop = useCallback(async (): Promise<void> => {
    startRequestIdRef.current++
    cleanupBaselineTimer()

    if (sessionActiveRef.current) {
      await finalizeSession()
    }

    if (nodesRef.current) {
      teardownAudio(nodesRef.current)
      nodesRef.current = null
      setAnalyser(null)
      statusRef.current = 'disconnected'
      setStatus('disconnected')
      log('Audio engine stopped')
    } else {
      statusRef.current = 'disconnected'
      setStatus('disconnected')
    }

    eventDetectorRef.current.reset()
    ambientDetectorRef.current.reset()
    leqHistoryRef.current = []
    setMetrics(DEFAULT_METRICS)
    metricsRef.current = DEFAULT_METRICS
  }, [cleanupBaselineTimer, finalizeSession, log])

  useEffect(() => {
    if (recoveryDraftRef.current) {
      log(
        `Recovered an unfinished session checkpoint from ${new Date(recoveryDraftRef.current.updatedAt).toLocaleString()}.`
      )
    }
  }, [log])

  const start = useCallback(
    async (deviceIdToUse?: string): Promise<void> => {
      if (statusRef.current === 'requesting' || statusRef.current === 'connecting') return

      cleanupBaselineTimer()
      const requestId = ++startRequestIdRef.current
      const targetDeviceId = deviceIdToUse ?? selectedDeviceIdRef.current

      if (nodesRef.current) {
        if (sessionActiveRef.current) {
          await finalizeSession()
        }
        teardownAudio(nodesRef.current)
        nodesRef.current = null
        setAnalyser(null)
      }

      statusRef.current = 'requesting'
      setStatus('requesting')
      setErrorMessage(null)
      setSessionSaveNotice(null)
      log('Requesting microphone permission...')

      try {
        statusRef.current = 'connecting'
        setStatus('connecting')
        const nodes = await setupAudio(
          targetDeviceId,
          settingsRef.current.fftSize,
          settingsRef.current.smoothingTimeConstant
        )

        if (requestId !== startRequestIdRef.current) {
          teardownAudio(nodes)
          return
        }

        nodesRef.current = nodes
        setAnalyser(nodes.analyser)
        setSampleRate(nodes.context.sampleRate)
        sessionSampleRateRef.current = nodes.context.sampleRate
        statusRef.current = 'active'
        setStatus('active')

        const updatedDevices = await getAudioInputDevices()
        if (requestId !== startRequestIdRef.current) return
        setDevices(updatedDevices)

        const openedTrack = nodes.stream.getAudioTracks()[0]
        const openedSettings = openedTrack?.getSettings?.() || {}
        const actualDeviceId = openedSettings.deviceId || targetDeviceId
        const activeDevice = updatedDevices.find((device) => device.deviceId === actualDeviceId)
        const deviceName = activeDevice ? activeDevice.label : openedTrack?.label || 'Default Microphone'
        activeDeviceLabelRef.current = deviceName

        if (actualDeviceId && actualDeviceId !== selectedDeviceIdRef.current) {
          setSelectedDeviceId(actualDeviceId)
          selectedDeviceIdRef.current = actualDeviceId
        }

        const isBluetooth = /bluetooth|hands[- ]?free|headset|airpod|earbud|buds|wh-|wf-|bt/i.test(
          deviceName
        )
        log(`Active audio input: ${deviceName} (${nodes.context.sampleRate} Hz)`)
        if (isBluetooth) {
          log(
            'Bluetooth input active (HFP/HSP). BT microphones often run mono at 8/16 kHz with OS processing.'
          )
        }

        nodes.context.onstatechange = () => {
          if (nodesRef.current !== nodes) return
          const state = nodes.context.state
          if (state === 'suspended' && statusRef.current === 'active') {
            if (sessionActiveRef.current && sessionResumedAtRef.current > 0) {
              const now = Date.now()
              sessionCapturedMsRef.current += Math.max(0, now - sessionResumedAtRef.current)
              sessionResumedAtRef.current = 0
              sessionPausedAtRef.current = now
              checkpointSession(false)
            }
            if (sessionRecorderRef.current?.recorder.state === 'recording') {
              try {
                sessionRecorderRef.current.recorder.pause()
              } catch {
                // Ignore recorder pause error
              }
            }
            statusRef.current = 'paused'
            setStatus('paused')
            log('Audio context suspended by the browser')
          } else if (state === 'running' && statusRef.current === 'paused') {
            if (sessionActiveRef.current) {
              const now = Date.now()
              if (sessionPausedAtRef.current > 0) {
                sessionPausedMsRef.current += Math.max(0, now - sessionPausedAtRef.current)
              }
              sessionPausedAtRef.current = 0
              sessionResumedAtRef.current = now
            }
            if (sessionRecorderRef.current?.recorder.state === 'paused') {
              try {
                sessionRecorderRef.current.recorder.resume()
              } catch {
                // Ignore recorder resume error
              }
            }
            statusRef.current = 'active'
            setStatus('active')
            log('Audio context resumed')
          } else if (state === 'closed' && statusRef.current !== 'disconnected') {
            log('Audio context closed unexpectedly')
          }
        }

        const handleDeviceLost = async () => {
          if (nodesRef.current !== nodes) return
          cleanupBaselineTimer()
          log('Audio input device disconnected unexpectedly')
          if (sessionActiveRef.current) {
            await finalizeSession()
          }
          if (nodesRef.current !== nodes) return
          teardownAudio(nodes)
          if (nodesRef.current === nodes) {
            nodesRef.current = null
          }
          setAnalyser(null)
          statusRef.current = 'error'
          setStatus('error')
          setErrorMessage('Audio device was disconnected.')
          eventDetectorRef.current.reset()
          ambientDetectorRef.current.reset()
          setMetrics(DEFAULT_METRICS)
          metricsRef.current = DEFAULT_METRICS
          void refreshDevices()
        }

        const audioTracks = nodes.stream.getAudioTracks()
        if (audioTracks.length > 0) {
          audioTracks[0].onended = () => {
            void handleDeviceLost()
          }
          audioTracks[0].onmute = () => {
            log('Audio input track muted by the browser or operating system.')
          }
          audioTracks[0].onunmute = () => {
            log('Audio input track resumed.')
          }
        }
      } catch (error) {
        if (requestId !== startRequestIdRef.current) return
        const errorText = formatAudioError(error)
        setErrorMessage(errorText)
        statusRef.current = 'error'
        setStatus('error')
        log(`Error: ${errorText}`)
      }
    },
    [checkpointSession, cleanupBaselineTimer, finalizeSession, log, refreshDevices]
  )

  const pause = useCallback(async (): Promise<void> => {
    const nodes = nodesRef.current
    if (!nodes || nodes.context.state !== 'running') return

    try {
      await nodes.context.suspend()
      if (sessionRecorderRef.current?.recorder.state === 'recording') {
        sessionRecorderRef.current.recorder.pause()
      }
      if (sessionActiveRef.current && sessionResumedAtRef.current > 0) {
        const now = Date.now()
        sessionCapturedMsRef.current += Math.max(0, now - sessionResumedAtRef.current)
        sessionResumedAtRef.current = 0
        sessionPausedAtRef.current = now
        checkpointSession(false)
      }
      statusRef.current = 'paused'
      setStatus('paused')
      log(
        sessionActiveRef.current
          ? 'Audio processing paused. Wall-clock duration continues; captured time excludes this pause.'
          : 'Audio processing paused'
      )
    } catch (error) {
      log(`Error: Could not pause audio (${formatAudioError(error)}).`)
    }
  }, [checkpointSession, log])

  const resume = useCallback(async (): Promise<void> => {
    const nodes = nodesRef.current
    if (!nodes || nodes.context.state === 'closed') return

    try {
      await nodes.context.resume()
      if (sessionRecorderRef.current?.recorder.state === 'paused') {
        sessionRecorderRef.current.recorder.resume()
      }
      if (sessionActiveRef.current) {
        const now = Date.now()
        if (sessionPausedAtRef.current > 0) {
          sessionPausedMsRef.current += Math.max(0, now - sessionPausedAtRef.current)
        }
        sessionPausedAtRef.current = 0
        sessionResumedAtRef.current = now
      }
      statusRef.current = 'active'
      setStatus('active')
      log('Audio processing resumed')
    } catch (error) {
      log(`Error: Could not resume audio (${formatAudioError(error)}).`)
    }
  }, [log])

  const selectDevice = useCallback(
    async (deviceId: string): Promise<void> => {
      setSelectedDeviceId(deviceId)
      selectedDeviceIdRef.current = deviceId

      if (nodesRef.current && (statusRef.current === 'active' || statusRef.current === 'paused')) {
        log('Switching audio device...')
        if (sessionActiveRef.current) {
          await finalizeSession()
        }
        await start(deviceId)
      }
    },
    [finalizeSession, log, start]
  )

  const toggle = useCallback(async (): Promise<void> => {
    if (statusRef.current === 'active' || statusRef.current === 'paused') {
      await stop()
    } else {
      await start()
    }
  }, [start, stop])

  const updateSettings = useCallback(
    (newSettings: Partial<AudioSettings>) => {
      setSettings((previous) => {
        const updated = normalizeSettings({ ...previous, ...newSettings })
        if (
          sessionActiveRef.current &&
          updated.referenceLevelDb !== previous.referenceLevelDb
        ) {
          log(
            'Reference offset changed. The open session keeps its original offset so all saved levels remain consistent.'
          )
        }
        settingsRef.current = updated

        if (nodesRef.current) {
          reconfigureAnalyser(
            nodesRef.current.analyser,
            updated.fftSize,
            updated.smoothingTimeConstant
          )
        }
        return updated
      })
    },
    [log]
  )

  const startSessionRecording = useCallback(
    (name = 'Room Tone Session', recordAudio = false): boolean => {
      if (!nodesRef.current || statusRef.current !== 'active') {
        log('Cannot start recording: audio is not active.')
        return false
      }
      if (sessionActiveRef.current) {
        log('Cannot start recording: a session is already open.')
        return false
      }
      if (recoveryDraftRef.current) {
        const message =
          'An unfinished session checkpoint must be saved to sessions or discarded before starting another recording.'
        setSessionSaveNotice({ kind: 'error', message })
        log(`Cannot start recording: ${message}`)
        return false
      }

      const startedAt = Date.now()
      const trimmedName = cleanDisplayText(name, 'Room Tone Session', 100)
      const nodes = nodesRef.current

      sessionIdRef.current = makeSessionId()
      sessionStartedAtRef.current = startedAt
      sessionNameRef.current = trimmedName
      sessionFftSizeRef.current = settingsRef.current.fftSize
      sessionSampleRateRef.current = nodes.context.sampleRate
      sessionDeviceLabelRef.current = activeDeviceLabelRef.current
      sessionReferenceLevelDbRef.current = settingsRef.current.referenceLevelDb
      sessionCapturedMsRef.current = 0
      sessionPausedMsRef.current = 0
      sessionResumedAtRef.current = startedAt
      sessionPausedAtRef.current = 0
      sessionTimelineDownsampledRef.current = false
      sessionEventsDroppedRef.current = 0
      lastDraftSavedAtRef.current = 0
      sessionTimelineRef.current = []
      sessionEventsRef.current = []
      sessionActiveRef.current = true
      sessionAccumulatorRef.current.start(startedAt)
      eventDetectorRef.current.reset()
      ambientDetectorRef.current.reset()
      setSessionName(trimmedName)
      setIsRecordingSession(true)
      setSessionDurationSec(0)
      setSessionSaveNotice(null)

      let warning: string | null = null
      if (recordAudio) {
        const recorder = createSessionRecorder(nodes.stream)
        if (recorder) {
          sessionRecorderRef.current = recorder
        } else {
          warning =
            'Raw audio recording is not supported by this browser. Measurements will still be saved.'
          setSessionSaveNotice({ kind: 'warning', message: warning })
        }
      } else {
        sessionRecorderRef.current = null
      }

      setMetrics((previous) => ({
        ...previous,
        sessionMinDbfs: SILENCE_DBFS,
        sessionMaxDbfs: SILENCE_DBFS,
        sessionAvgDbfs: SILENCE_DBFS,
      }))

      log(
        `Session recording started: "${trimmedName}"${sessionRecorderRef.current ? ' with raw audio' : ''}.`
      )
      if (warning) log(`Warning: ${warning}`)
      return true
    },
    [log]
  )

  const finishGuidedScan = useCallback(
    async (status: 'completed' | 'cancelled'): Promise<SavedSession | null> => {
      if (guidedCompletingRef.current) return null
      guidedCompletingRef.current = true
      guidedDeadlineRef.current = 0
      setGuidedScan((previous) => ({
        ...previous,
        status,
        elapsedSeconds:
          status === 'completed' ? previous.durationSeconds : previous.elapsedSeconds,
      }))
      const session = await finalizeSession()
      if (session) {
        setGuidedScan((previous) => ({ ...previous, sessionId: session.id }))
      }
      guidedCompletingRef.current = false
      return session
    },
    [finalizeSession]
  )

  const stopSessionRecording = useCallback(async (): Promise<SavedSession | null> => {
    if (guidedScan.status === 'running') {
      return finishGuidedScan('cancelled')
    }
    return finalizeSession()
  }, [finalizeSession, finishGuidedScan, guidedScan.status])

  const startGuidedScan = useCallback(
    (
      durationSeconds: number,
      name = 'Guided Room Scan',
      recordAudio = false
    ): boolean => {
      const duration = clamp(Math.round(durationSeconds), 5, 3600)
      if (guidedScan.status === 'running') {
        log('Cannot start a guided scan: one is already running.')
        return false
      }
      const started = startSessionRecording(name, recordAudio)
      if (!started) return false
      guidedDeadlineRef.current = Date.now() + duration * 1000
      setGuidedScan({
        status: 'running',
        durationSeconds: duration,
        elapsedSeconds: 0,
        sessionId: sessionIdRef.current,
        name: sessionNameRef.current,
      })
      log(`Guided scan started for ${duration}s: "${sessionNameRef.current}".`)
      return true
    },
    [guidedScan.status, log, startSessionRecording]
  )

  const cancelGuidedScan = useCallback((): void => {
    if (guidedScan.status !== 'running') return
    log('Guided scan cancelled.')
    void finishGuidedScan('cancelled')
  }, [finishGuidedScan, guidedScan.status, log])

  useEffect(() => {
    if (guidedScan.status !== 'running') return
    const timer = window.setInterval(() => {
      if (!sessionActiveRef.current) {
        guidedDeadlineRef.current = 0
        setGuidedScan((previous) => ({ ...previous, status: 'cancelled' }))
        return
      }
      const remainingMs = Math.max(0, guidedDeadlineRef.current - Date.now())
      const elapsedSeconds = Math.min(
        guidedScan.durationSeconds,
        Math.round((guidedScan.durationSeconds - remainingMs / 1000) * 10) / 10
      )
      setGuidedScan((previous) =>
        previous.status === 'running' ? { ...previous, elapsedSeconds } : previous
      )
      if (remainingMs <= 0) {
        void finishGuidedScan('completed')
      }
    }, 250)
    return () => window.clearInterval(timer)
  }, [finishGuidedScan, guidedScan.durationSeconds, guidedScan.status])

  const startBaselineCalibration = useCallback(
    (roomName = 'Room Baseline'): void => {
      if (!nodesRef.current || statusRef.current !== 'active') {
        log('Cannot calibrate: audio is not active.')
        return
      }
      if (isCalibratingBaselineRef.current) return

      cleanupBaselineTimer()
      setIsCalibratingBaseline(true)
      isCalibratingBaselineRef.current = true
      baselineBufferRef.current = { rms: [], centroids: [], profiles: [] }
      log(`Calibrating room acoustic baseline for "${roomName}"... (hold the room quiet for 4s)`)

      baselineTimeoutRef.current = setTimeout(() => {
        setIsCalibratingBaseline(false)
        isCalibratingBaselineRef.current = false
        baselineTimeoutRef.current = null
        const buffer = baselineBufferRef.current
        if (buffer.rms.length === 0) {
          log('Warning: Baseline calibration ended without usable samples.')
          return
        }

        const ambientRmsDbfs = round1(computeEnergyLeq(buffer.rms))
        const noiseFloorDbfs = round1(percentile(buffer.rms, 0.1))
        const centroid =
          buffer.centroids.reduce((sum, value) => sum + value, 0) / buffer.centroids.length
        const profileLength = buffer.profiles[0]?.length || 0
        const averageProfile = new Array<number>(profileLength).fill(0)

        for (const profile of buffer.profiles) {
          for (let bin = 0; bin < profileLength; bin++) {
            averageProfile[bin] += profile[bin]
          }
        }
        for (let bin = 0; bin < profileLength; bin++) {
          averageProfile[bin] = Math.round(averageProfile[bin] / buffer.profiles.length)
        }

        const baselineSampleRate =
          nodesRef.current?.context.sampleRate ?? sessionSampleRateRef.current
        const baseline: RoomBaseline = {
          id: `baseline-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          createdAt: Date.now(),
          roomName: cleanDisplayText(roomName, 'Room Baseline', 100),
          ambientRmsDbfs,
          noiseFloorDbfs,
          spectralCentroidHz: Math.round(centroid),
          spectralProfile: averageProfile,
          sampleRate: baselineSampleRate,
          fftSize: settingsRef.current.fftSize,
          deviceLabel: activeDeviceLabelRef.current,
          referenceLevelDb: settingsRef.current.referenceLevelDb,
          profileVersion: SPECTRAL_PROFILE_VERSION,
          profileBins: averageProfile.length || SPECTRAL_PROFILE_BINS,
          profileMinHz: SPECTRAL_PROFILE_MIN_HZ,
          profileMaxHz: Math.min(SPECTRAL_PROFILE_MAX_HZ, baselineSampleRate / 2),
        }

        setCurrentBaseline(baseline)
        currentBaselineRef.current = baseline
        setBaselines((previous) => [baseline, ...previous.filter((item) => item.id !== baseline.id)])
        ambientDetectorRef.current.reset()

        void saveBaselineToDB(baseline).catch((error) => {
          log(`Warning: Baseline was applied but could not be saved (${describeStorageError(error)}).`)
        })
        log(
          `Baseline calibrated for "${baseline.roomName}": Leq ${ambientRmsDbfs} dBFS, P10 ${noiseFloorDbfs} dBFS.`
        )
      }, 4000)
    },
    [cleanupBaselineTimer, log]
  )

  const selectBaseline = useCallback(
    (id: string): void => {
      const baseline = baselines.find((item) => item.id === id) ?? null
      setCurrentBaseline(baseline)
      currentBaselineRef.current = baseline
      ambientDetectorRef.current.reset()
      if (baseline) {
        log(`Baseline selected: "${baseline.roomName}" (${baseline.ambientRmsDbfs} dBFS)`)
      } else {
        log('Baseline monitoring disabled.')
      }
    },
    [baselines, log]
  )

  const deleteBaseline = useCallback(
    async (id: string): Promise<void> => {
      try {
        await deleteBaselineFromDB(id)
        setBaselines((previous) => previous.filter((item) => item.id !== id))
        if (currentBaselineRef.current?.id === id) {
          setCurrentBaseline(null)
          currentBaselineRef.current = null
          ambientDetectorRef.current.reset()
        }
        log('Baseline deleted.')
      } catch (error) {
        log(`Error: Baseline could not be deleted (${describeStorageError(error)}).`)
      }
    },
    [log]
  )

  const markEventManually = useCallback(
    (label = 'Manual Event Marker'): void => {
      const now = Date.now()
      const current = metricsRef.current
      const safeLabel = cleanDisplayText(label, 'Manual Event Marker', 200)
      const event: SoundEvent = {
        id: `manual-${now}-${Math.random().toString(36).slice(2, 8)}`,
        timestamp: now,
        timestampFormatted: new Date(now).toTimeString().split(' ')[0],
        type: 'manual',
        label: safeLabel,
        peakDbfs: current.peakDbfs,
        durationMs: 0,
        confidence: 100,
        dominantHz: current.dominant?.frequencyHz,
      }
      pushEvent(event)
      log(`Event marked: "${safeLabel}"`)
    },
    [log, pushEvent]
  )

  const clearEvents = useCallback((): void => {
    setEvents([])
    if (!sessionActiveRef.current) {
      sessionEventsRef.current = []
    } else {
      log('Event feed cleared. Events already captured remain in the active session.')
    }
  }, [log])

  const dismissSessionSaveNotice = useCallback((): void => {
    setSessionSaveNotice(null)
  }, [])

  const retryLastSessionSave = useCallback(async (): Promise<void> => {
    const session = lastFailedSessionRef.current
    if (!session) return
    try {
      await saveSessionToDB(session)
      lastFailedSessionRef.current = null
      clearSessionDraft()
      setRecoveryDraft(null)
      recoveryDraftRef.current = null
      notifySessionSaved()
      setSessionSaveNotice({
        kind: 'success',
        message: `Session "${session.name}" saved after retry.`,
      })
      log(`Session saved after retry: "${session.name}"`)
    } catch (error) {
      const message = describeStorageError(error)
      setSessionSaveNotice({ kind: 'error', message, canRetry: true })
      log(`Error: ${message}`)
    }
  }, [log, notifySessionSaved])

  const resumeRecoveryDraft = useCallback(async (): Promise<void> => {
    const draft = recoveryDraftRef.current
    if (!draft) return
    const session: SavedSession = {
      ...draft.session,
      recoveredIncomplete: true,
      audioBlob: undefined,
      hasAudioRecording: false,
      audioMimeType: undefined,
    }
    try {
      await saveSessionToDB(session)
      lastFailedSessionRef.current = null
      clearSessionDraft()
      setRecoveryDraft(null)
      recoveryDraftRef.current = null
      notifySessionSaved()
      setSessionSaveNotice({
        kind: 'success',
        message: `Recovered session "${session.name}" saved to sessions.`,
      })
      log(`Recovered session saved: "${session.name}"`)
    } catch (error) {
      const message = describeStorageError(error)
      setSessionSaveNotice({ kind: 'error', message })
      log(`Error: ${message}`)
    }
  }, [log, notifySessionSaved])

  const discardRecoveryDraft = useCallback((): void => {
    clearSessionDraft()
    setRecoveryDraft(null)
    recoveryDraftRef.current = null
    setSessionSaveNotice(null)
    log('Unfinished session checkpoint discarded.')
  }, [log])

  // DSP and metrics update loop (~20 FPS)
  useEffect(() => {
    if (!analyser || status !== 'active') return

    let animationId = 0
    let lastMetricsUpdate = 0
    let lastTimelineSample = 0
    let buffers: AnalysisBuffers | null = null

    const analysisLoop = (timestamp: number) => {
      if (nodesRef.current?.analyser !== analyser) return

      if (timestamp - lastMetricsUpdate > 50) {
        lastMetricsUpdate = timestamp

        const ensured = ensureAnalysisBuffers(buffers, analyser.fftSize)
        buffers = ensured.buffers
        if (ensured.changed) lastTimelineSample = 0

        analyser.getByteFrequencyData(buffers.fftBytes)
        analyser.getFloatFrequencyData(buffers.fftDb)
        analyser.getFloatTimeDomainData(buffers.timeDomain)

        const currentRms = computeRMS(buffers.timeDomain)
        const currentPeak = computePeak(buffers.timeDomain)
        const referenceOffset = settingsRef.current.referenceLevelDb
        const unadjustedRmsDbfs = clamp(linearToDBFS(currentRms), SILENCE_DBFS, 0)
        const unadjustedPeakDbfs = clamp(linearToDBFS(currentPeak), SILENCE_DBFS, 0)
        const rmsDbfs = clamp(unadjustedRmsDbfs + referenceOffset, SILENCE_DBFS, 0)
        const peakDbfs = clamp(unadjustedPeakDbfs + referenceOffset, SILENCE_DBFS, 0)
        const sessionReferenceOffset = sessionReferenceLevelDbRef.current
        const sessionRmsDbfs = clamp(
          unadjustedRmsDbfs + sessionReferenceOffset,
          SILENCE_DBFS,
          0
        )
        const sessionPeakDbfs = clamp(
          unadjustedPeakDbfs + sessionReferenceOffset,
          SILENCE_DBFS,
          0
        )

        const now = Date.now()
        leqHistoryRef.current.push({ timestamp: now, level: rmsDbfs })
        while (
          leqHistoryRef.current.length > 0 &&
          leqHistoryRef.current[0].timestamp < now - 3000
        ) {
          leqHistoryRef.current.shift()
        }
        const leqDbfs = round1(computeEnergyLeq(leqHistoryRef.current.map((item) => item.level)))
        const noiseFloorDbfs = round1(
          percentile(
            leqHistoryRef.current.map((item) => item.level),
            0.1
          )
        )

        const spectralProfile = buildSpectralProfile(
          buffers.fftBytes,
          SPECTRAL_PROFILE_BINS,
          sampleRate,
          analyser.fftSize
        )
        const baseline = currentBaselineRef.current
        const baselineCompatibility = baseline
          ? getBaselineCompatibility(baseline, {
              sampleRate,
              fftSize: analyser.fftSize,
              referenceLevelDb: referenceOffset,
            })
          : null
        const profileDriftStatus = baselineCompatibility?.driftStatus ?? 'none'
        const profileDrift =
          baseline && profileDriftStatus !== 'unsupported'
            ? computeProfileDrift(spectralProfile, baseline.spectralProfile)
            : 0

        const dominant = findDominantFrequency(buffers.fftDb, sampleRate, analyser.fftSize)
        const topPeaks = findTopPeaks(buffers.fftDb, sampleRate, analyser.fftSize)
        const spectralCentroidHz = computeSpectralCentroid(
          buffers.fftDb,
          sampleRate,
          analyser.fftSize
        )
        const spectralFlatness = computeSpectralFlatness(buffers.fftDb)
        const spectralBandwidthHz = computeSpectralBandwidth(
          buffers.fftDb,
          spectralCentroidHz,
          sampleRate,
          analyser.fftSize
        )
        const lowHighRatio = computeLowHighRatio(buffers.fftDb, sampleRate, analyser.fftSize)
        const stableHumHz = detectStableHum(buffers.fftDb, sampleRate, analyser.fftSize)
        const signalHealth = assessSignalHealth(peakDbfs, rmsDbfs)
        const isClipping = signalHealth === 'clipping'

        let sessionMinDbfs = SILENCE_DBFS
        let sessionMaxDbfs = SILENCE_DBFS
        let sessionAvgDbfs = SILENCE_DBFS

        if (sessionActiveRef.current) {
          sessionAccumulatorRef.current.addSample({
            rmsDbfs: sessionRmsDbfs,
            peakDbfs: sessionPeakDbfs,
            dominantHz: dominant?.frequencyHz ?? null,
            spectralCentroidHz,
            spectralFlatness,
          })
          const summary = sessionAccumulatorRef.current.getSummary()
          sessionMinDbfs = summary.minDbfs
          sessionMaxDbfs = summary.maxDbfs
          sessionAvgDbfs = summary.leqDbfs
        }

        const nextMetrics: AcousticMetrics = {
          rmsDbfs: round1(rmsDbfs),
          peakDbfs: round1(peakDbfs),
          leqDbfs,
          noiseFloorDbfs,
          sessionMinDbfs,
          sessionMaxDbfs,
          sessionAvgDbfs,
          dominant,
          topPeaks,
          spectralCentroidHz,
          spectralFlatness,
          spectralBandwidthHz,
          lowHighRatio,
          stableHumHz,
          profileDrift,
          profileDriftStatus,
          isClipping,
          signalHealth,
        }
        metricsRef.current = nextMetrics
        setMetrics(nextMetrics)

        const detectedEvent = eventDetectorRef.current.evaluateFrame(
          now,
          rmsDbfs,
          peakDbfs,
          dominant?.frequencyHz,
          spectralFlatness,
          settingsRef.current.eventSensitivity,
          settingsRef.current.eventCooldownMs
        )
        if (detectedEvent) pushEvent(detectedEvent)

        if (baseline && !isCalibratingBaselineRef.current) {
          const baselineReferenceOffset = baseline.referenceLevelDb ?? 0
          const ambientChange = ambientDetectorRef.current.evaluate(
            now,
            unadjustedRmsDbfs,
            baseline.ambientRmsDbfs - baselineReferenceOffset,
            spectralCentroidHz,
            baseline.spectralCentroidHz,
            profileDrift
          )
          if (ambientChange) {
            const direction = ambientChange.direction === 'above' ? 'above' : 'below'
            pushEvent({
              id: `ambient-${now}-${Math.random().toString(36).slice(2, 8)}`,
              timestamp: now,
              timestampFormatted: new Date(now).toTimeString().split(' ')[0],
              type: 'ambient-change',
              label: `Ambient level ${direction} baseline (${ambientChange.deltaDb > 0 ? '+' : ''}${ambientChange.deltaDb} dB, ${ambientChange.durationMs} ms)`,
              peakDbfs: round1(peakDbfs),
              durationMs: ambientChange.durationMs,
              confidence: 70,
              dominantHz: dominant?.frequencyHz,
            })
          }
        }

        if (isCalibratingBaselineRef.current) {
          const buffer = baselineBufferRef.current
          buffer.rms.push(rmsDbfs)
          buffer.centroids.push(spectralCentroidHz)
          buffer.profiles.push(spectralProfile)
          if (buffer.rms.length > 120) {
            buffer.rms.shift()
            buffer.centroids.shift()
            buffer.profiles.shift()
          }
        }

        if (
          sessionActiveRef.current &&
          sessionStartedAtRef.current > 0 &&
          timestamp - lastTimelineSample > 250
        ) {
          lastTimelineSample = timestamp
          const offsetSec = (now - sessionStartedAtRef.current) / 1000
          setSessionDurationSec(offsetSec)
          sessionTimelineRef.current.push({
            timeOffsetSec: Math.round(offsetSec * 100) / 100,
            rmsDbfs: round1(sessionRmsDbfs),
            peakDbfs: round1(sessionPeakDbfs),
            dominantHz: dominant?.frequencyHz || 0,
            spectralCentroidHz,
            noiseFloorDbfs: round1(
              clamp(
                noiseFloorDbfs + sessionReferenceOffset - referenceOffset,
                SILENCE_DBFS,
                0
              )
            ),
          })

          if (sessionTimelineRef.current.length > MAX_SESSION_TIMELINE_POINTS) {
            const reduced = downsampleTimeline(
              sessionTimelineRef.current,
              MAX_SESSION_TIMELINE_POINTS
            )
            sessionTimelineRef.current = reduced.points
            sessionTimelineDownsampledRef.current = true
          }

          if (now - lastDraftSavedAtRef.current > 5000) {
            lastDraftSavedAtRef.current = now
            checkpointSession(false)
          }
        }
      }

      animationId = requestAnimationFrame(analysisLoop)
    }

    animationId = requestAnimationFrame(analysisLoop)
    return () => cancelAnimationFrame(animationId)
  }, [analyser, status, sampleRate, pushEvent, checkpointSession])

  // Enumerate devices on mount, load persisted baselines and watch hot-plugging.
  useEffect(() => {
    let mounted = true
    const refreshTimer = window.setTimeout(() => {
      if (mounted) void refreshDevices()
    }, 0)

    void getAllBaselines()
      .then((saved) => {
        if (!mounted) return
        setBaselines(saved)
        if (saved.length > 0) {
          setCurrentBaseline(saved[0])
          currentBaselineRef.current = saved[0]
          log(`Loaded ${saved.length} saved baseline${saved.length === 1 ? '' : 's'}.`)
        }
      })
      .catch((error) => {
        if (mounted) log(`Warning: Saved baselines could not be loaded (${describeStorageError(error)}).`)
      })

    const handleDeviceChange = () => {
      log('Hardware audio device change detected')
      void refreshDevices()
    }

    if (navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange)
    }

    return () => {
      mounted = false
      window.clearTimeout(refreshTimer)
      if (navigator.mediaDevices?.removeEventListener) {
        navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange)
      }
    }
  }, [log, refreshDevices])

  // Cleanup on unmount. Finalize an open session before releasing the stream.
  useEffect(() => {
    const requestIdRef = startRequestIdRef
    return () => {
      requestIdRef.current++
      cleanupBaselineTimer()
      const activeNodes = nodesRef.current
      nodesRef.current = null
      void finalizeSession().finally(() => {
        if (activeNodes) teardownAudio(activeNodes)
      })
    }
  }, [cleanupBaselineTimer, finalizeSession])

  return {
    status,
    errorMessage,
    devices,
    selectedDeviceId,
    sampleRate,
    analyser,
    settings,
    metrics,
    events,
    baselines,
    currentBaseline,
    isCalibratingBaseline,
    isRecordingSession,
    sessionDurationSec,
    sessionName,
    sessionSaveNotice,
    recoveryDraft,
    guidedScan,
    rawAudioSupported: isSessionAudioRecordingSupported(),
    setSessionName,
    selectDevice,
    refreshDevices,
    start,
    stop,
    pause,
    resume,
    toggle,
    updateSettings,
    startSessionRecording,
    stopSessionRecording,
    startGuidedScan,
    cancelGuidedScan,
    startBaselineCalibration,
    selectBaseline,
    deleteBaseline,
    markEventManually,
    clearEvents,
    dismissSessionSaveNotice,
    retryLastSessionSave,
    resumeRecoveryDraft,
    discardRecoveryDraft,
  }
}
