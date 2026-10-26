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
  type AnalysisBuffers,
} from '../lib/analysisBuffers'
import {
  makeSessionId,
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

export const DEFAULT_SETTINGS: AudioSettings = {
  fftSize: 2048,
  smoothingTimeConstant: 0.8,
  eventSensitivity: 6,
  eventCooldownMs: 600,
  referenceLevelDb: 0,
}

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
  const finalizingSessionRef = useRef<Promise<SavedSession | null> | null>(null)
  const lastFailedSessionRef = useRef<SavedSession | null>(null)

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
      sessionEventsRef.current.push(event)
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

  const finalizeSession = useCallback(async (): Promise<SavedSession | null> => {
    if (!sessionActiveRef.current || sessionStartedAtRef.current <= 0) return null
    if (finalizingSessionRef.current) return finalizingSessionRef.current

    const startedAt = sessionStartedAtRef.current
    const endedAt = Date.now()
    const name = sessionNameRef.current
    const id = sessionIdRef.current || makeSessionId()
    const duration = sessionDurationSeconds(startedAt, endedAt)

    sessionActiveRef.current = false
    sessionStartedAtRef.current = 0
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

      const summary = sessionAccumulatorRef.current.getSummary()
      const session: SavedSession = {
        id,
        name,
        createdAt: startedAt,
        endedAt,
        durationSeconds: duration,
        deviceLabel: sessionDeviceLabelRef.current,
        sampleRate: sessionSampleRateRef.current,
        fftSize: sessionFftSizeRef.current,
        metricsSummary: summary,
        timeline: [...sessionTimelineRef.current],
        events: [...sessionEventsRef.current],
        hasAudioRecording: !!audioBlob,
        audioMimeType,
        audioBlob,
      }

      sessionTimelineRef.current = []
      sessionEventsRef.current = []
      sessionAccumulatorRef.current.reset()
      sessionIdRef.current = ''
      setSessionDurationSec(duration)
      lastFailedSessionRef.current = null

      try {
        await saveSessionToDB(session)
        lastFailedSessionRef.current = null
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
  }, [log, notifySessionSaved])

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
            statusRef.current = 'paused'
            setStatus('paused')
            log('Audio context suspended by the browser')
          } else if (state === 'running' && statusRef.current === 'paused') {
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
    [cleanupBaselineTimer, finalizeSession, log, refreshDevices]
  )

  const pause = useCallback(async (): Promise<void> => {
    const nodes = nodesRef.current
    if (!nodes || nodes.context.state !== 'running') return

    try {
      await nodes.context.suspend()
      if (sessionRecorderRef.current?.recorder.state === 'recording') {
        sessionRecorderRef.current.recorder.pause()
      }
      statusRef.current = 'paused'
      setStatus('paused')
      log(
        sessionActiveRef.current
          ? 'Audio processing paused. The session remains open and wall-clock duration continues.'
          : 'Audio processing paused'
      )
    } catch (error) {
      log(`Error: Could not pause audio (${formatAudioError(error)}).`)
    }
  }, [log])

  const resume = useCallback(async (): Promise<void> => {
    const nodes = nodesRef.current
    if (!nodes || nodes.context.state === 'closed') return

    try {
      await nodes.context.resume()
      if (sessionRecorderRef.current?.recorder.state === 'paused') {
        sessionRecorderRef.current.recorder.resume()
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

  const updateSettings = useCallback((newSettings: Partial<AudioSettings>) => {
    setSettings((previous) => {
      const updated = { ...previous, ...newSettings }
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
  }, [])

  const startSessionRecording = useCallback(
    (name = 'Room Tone Session', recordAudio = false): void => {
      if (!nodesRef.current || statusRef.current !== 'active') {
        log('Cannot start recording: audio is not active.')
        return
      }
      if (sessionActiveRef.current) {
        log('Cannot start recording: a session is already open.')
        return
      }

      const startedAt = Date.now()
      const trimmedName = name.trim() || 'Room Tone Session'
      const nodes = nodesRef.current

      sessionIdRef.current = makeSessionId()
      sessionStartedAtRef.current = startedAt
      sessionNameRef.current = trimmedName
      sessionFftSizeRef.current = settingsRef.current.fftSize
      sessionDeviceLabelRef.current = activeDeviceLabelRef.current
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
    },
    [log]
  )

  const stopSessionRecording = useCallback(async (): Promise<SavedSession | null> => {
    return finalizeSession()
  }, [finalizeSession])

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

        const baseline: RoomBaseline = {
          id: `baseline-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          createdAt: Date.now(),
          roomName: roomName.trim() || 'Room Baseline',
          ambientRmsDbfs,
          noiseFloorDbfs,
          spectralCentroidHz: Math.round(centroid),
          spectralProfile: averageProfile,
          sampleRate: nodesRef.current?.context.sampleRate,
          fftSize: settingsRef.current.fftSize,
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
      const event: SoundEvent = {
        id: `manual-${now}-${Math.random().toString(36).slice(2, 8)}`,
        timestamp: now,
        timestampFormatted: new Date(now).toTimeString().split(' ')[0],
        type: 'manual',
        label,
        peakDbfs: current.peakDbfs,
        durationMs: 0,
        confidence: 100,
        dominantHz: current.dominant?.frequencyHz,
      }
      pushEvent(event)
      log(`Event marked: "${label}"`)
    },
    [log, pushEvent]
  )

  const clearEvents = useCallback((): void => {
    setEvents([])
    sessionEventsRef.current = []
  }, [])

  const dismissSessionSaveNotice = useCallback((): void => {
    setSessionSaveNotice(null)
  }, [])

  const retryLastSessionSave = useCallback(async (): Promise<void> => {
    const session = lastFailedSessionRef.current
    if (!session) return
    try {
      await saveSessionToDB(session)
      lastFailedSessionRef.current = null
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
        const rmsDbfs = clamp(linearToDBFS(currentRms) + referenceOffset, SILENCE_DBFS, 0)
        const peakDbfs = clamp(linearToDBFS(currentPeak) + referenceOffset, SILENCE_DBFS, 0)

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

        const spectralProfile = buildSpectralProfile(buffers.fftBytes, 64)
        const baseline = currentBaselineRef.current
        const profileDrift = baseline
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
            rmsDbfs,
            peakDbfs,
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
          const ambientChange = ambientDetectorRef.current.evaluate(
            now,
            rmsDbfs,
            baseline.ambientRmsDbfs,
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
            rmsDbfs: round1(rmsDbfs),
            peakDbfs: round1(peakDbfs),
            dominantHz: dominant?.frequencyHz || 0,
            spectralCentroidHz,
            noiseFloorDbfs,
          })
        }
      }

      animationId = requestAnimationFrame(analysisLoop)
    }

    animationId = requestAnimationFrame(analysisLoop)
    return () => cancelAnimationFrame(animationId)
  }, [analyser, status, sampleRate, pushEvent])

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
    startBaselineCalibration,
    selectBaseline,
    deleteBaseline,
    markEventManually,
    clearEvents,
    dismissSessionSaveNotice,
    retryLastSessionSave,
  }
}
