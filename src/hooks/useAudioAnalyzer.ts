/**
 * RoomTone — Primary Audio Analyzer Hook
 * 
 * Central coordinator for:
 * 1. Audio stream lifecycle & device hot-swapping (Bluetooth earbuds, USB, built-in)
 * 2. Connection state machine: disconnected -> requesting -> connecting -> active -> paused -> error
 * 3. Real-time acoustic metric extraction (RMS, Peak, dBFS, Centroid, Flatness, Hum)
 * 4. Sound-event detection loop with debounce and confidence classification
 * 5. Session timeline recorder and local IndexedDB persistence
 * 6. Environmental baseline calibration & deviation monitoring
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
} from '../types/audio'
import {
  setupAudio,
  teardownAudio,
  getAudioInputDevices,
  formatAudioError,
  reconfigureAnalyser,
  createSessionRecorder,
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
  SoundEventDetector,
} from '../lib/dsp'
import { saveSessionToDB } from '../lib/storage'

export const DEFAULT_SETTINGS: AudioSettings = {
  fftSize: 2048,
  smoothingTimeConstant: 0.8,
  minDecibels: -100,
  maxDecibels: 0,
  frequencyScale: 'logarithmic',
  waveformScale: 'auto',
  timeWindowMs: 50,
  spectrogramDurationSec: 30,
  eventSensitivity: 6,
  eventCooldownMs: 600,
  referenceLevelDb: 0,
}

const DEFAULT_METRICS: AcousticMetrics = {
  rmsDbfs: -100,
  peakDbfs: -100,
  leqDbfs: -100,
  noiseFloorDbfs: -90,
  sessionMinDbfs: 0,
  sessionMaxDbfs: -100,
  sessionAvgDbfs: -100,
  dominant: null,
  topPeaks: [],
  spectralCentroidHz: 0,
  spectralFlatness: 0,
  spectralBandwidthHz: 0,
  lowHighRatio: 1,
  stableHumHz: null,
  isClipping: false,
  signalHealth: 'silent',
}

interface UseAudioAnalyzerOptions {
  onLog?: (message: string) => void
  settings?: AudioSettings
}

export function useAudioAnalyzer(options: UseAudioAnalyzerOptions = {}) {
  const { onLog } = options
  const [settings, setSettings] = useState<AudioSettings>(options.settings || DEFAULT_SETTINGS)
  const [status, setStatus] = useState<AudioConnectionStatus>('disconnected')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const [devices, setDevices] = useState<AudioInputDevice[]>([])
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('')
  const [sampleRate, setSampleRate] = useState<number>(48000)

  // Direct reference to the Web Audio nodes
  const nodesRef = useRef<AudioNodes | null>(null)
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null)

  // Live acoustic metrics state (updated at ~15-20 fps to avoid React re-render choke while canvas runs at 60fps)
  const [metrics, setMetrics] = useState<AcousticMetrics>(DEFAULT_METRICS)

  // Real-time Sound Events feed
  const [events, setEvents] = useState<SoundEvent[]>([])
  const eventDetectorRef = useRef<SoundEventDetector>(new SoundEventDetector())

  // Room baseline for environmental monitoring
  const [currentBaseline, setCurrentBaseline] = useState<RoomBaseline | null>(null)
  const [isCalibratingBaseline, setIsCalibratingBaseline] = useState(false)
  const baselineBufferRef = useRef<{ rms: number[]; centroids: number[]; profiles: number[][] }>({
    rms: [],
    centroids: [],
    profiles: [],
  })

  // Session recording state
  const [isRecordingSession, setIsRecordingSession] = useState(false)
  const [sessionDurationSec, setSessionDurationSec] = useState(0)
  const [sessionName, setSessionName] = useState('Room Tone Session')
  const sessionTimelineRef = useRef<SessionTimelinePoint[]>([])
  const sessionEventsRef = useRef<SoundEvent[]>([])
  const sessionStartTimeRef = useRef<number>(0)
  const sessionRecorderRef = useRef<{ recorder: MediaRecorder; stopAndGetBlob: () => Promise<Blob> } | null>(null)

  // Leq (equivalent continuous sound level) running window
  const leqHistoryRef = useRef<number[]>([])
  const sessionLevelsRef = useRef<number[]>([])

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

  const log = useCallback(
    (msg: string) => {
      if (onLog) {
        const time = new Date().toTimeString().split(' ')[0]
        onLog(`[${time}] ${msg}`)
      }
    },
    [onLog]
  )

  /**
   * Refreshes list of connected microphones
   */
  const refreshDevices = useCallback(async () => {
    try {
      const devList = await getAudioInputDevices()
      setDevices(devList)
      if (devList.length > 0 && !selectedDeviceIdRef.current) {
        setSelectedDeviceId(devList[0].deviceId)
      }
    } catch {
      // Ignore initial enumeration failures
    }
  }, [])

  /**
   * Stops audio capture and cleans up all hardware resources
   */
  const stop = useCallback(() => {
    if (nodesRef.current) {
      teardownAudio(nodesRef.current)
      nodesRef.current = null
      setAnalyser(null)
      setStatus('disconnected')
      log('Audio engine stopped')
    }
  }, [log])

  /**
   * Starts microphone capture with specific hardware device
   */
  const start = useCallback(
    async (deviceIdToUse?: string) => {
      // Clean up existing audio session
      if (nodesRef.current) {
        teardownAudio(nodesRef.current)
        nodesRef.current = null
      }

      const targetDeviceId = deviceIdToUse || selectedDeviceIdRef.current

      setStatus('requesting')
      setErrorMessage(null)
      log('Requesting microphone permission...')

      try {
        setStatus('connecting')
        const nodes = await setupAudio(
          targetDeviceId,
          settingsRef.current.fftSize,
          settingsRef.current.smoothingTimeConstant
        )

        nodesRef.current = nodes
        setAnalyser(nodes.analyser)
        setSampleRate(nodes.context.sampleRate)
        setStatus('active')

        // Re-enumerate devices now that permission exposes real hardware names
        const updatedDevices = await getAudioInputDevices()
        setDevices(updatedDevices)

        const activeDevice = updatedDevices.find((d) => d.deviceId === targetDeviceId)
        const deviceName = activeDevice ? activeDevice.label : 'Default Microphone'
        log(`Active audio input: ${deviceName} (${nodes.context.sampleRate} Hz)`)

        // Handle browser or OS auto-suspension (e.g. laptop lid close / sleep)
        nodes.context.onstatechange = () => {
          if (nodes.context.state === 'suspended' && statusRef.current === 'active') {
            setStatus('paused')
            log('Audio context suspended by browser')
          } else if (nodes.context.state === 'running' && statusRef.current === 'paused') {
            setStatus('active')
            log('Audio context resumed')
          }
        }

        // Listen for track ending (e.g., Bluetooth earbuds disconnected or turned off)
        const audioTracks = nodes.stream.getAudioTracks()
        if (audioTracks.length > 0) {
          audioTracks[0].onended = () => {
            log('Audio input device disconnected unexpectedly')
            setStatus('error')
            setErrorMessage('Audio device was disconnected.')
            stop()
            void refreshDevices()
          }
        }
      } catch (err) {
        const errorText = formatAudioError(err)
        setErrorMessage(errorText)
        setStatus('error')
        log(`Error: ${errorText}`)
        stop()
      }
    },
    [log, stop, refreshDevices]
  )

  /**
   * Pauses or Resumes audio processing
   */
  const pause = useCallback(async () => {
    if (nodesRef.current && nodesRef.current.context.state === 'running') {
      await nodesRef.current.context.suspend()
      setStatus('paused')
      log('Audio processing paused')
    }
  }, [log])

  const resume = useCallback(async () => {
    if (nodesRef.current && nodesRef.current.context.state === 'suspended') {
      await nodesRef.current.context.resume()
      setStatus('active')
      log('Audio processing resumed')
    }
  }, [log])

  /**
   * Switches to a new microphone hardware device on the fly
   */
  const selectDevice = useCallback(
    async (deviceId: string) => {
      setSelectedDeviceId(deviceId)
      selectedDeviceIdRef.current = deviceId

      if (nodesRef.current && (statusRef.current === 'active' || statusRef.current === 'paused')) {
        log('Switching audio device...')
        await start(deviceId)
      }
    },
    [log, start]
  )

  /**
   * Toggles Start / Stop
   */
  const toggle = useCallback(async () => {
    if (status === 'active' || status === 'paused') {
      stop()
    } else {
      await start()
    }
  }, [status, start, stop])

  /**
   * Updates audio analysis settings dynamically
   */
  const updateSettings = useCallback(
    (newSettings: Partial<AudioSettings>) => {
      setSettings((prev) => {
        const updated = { ...prev, ...newSettings }
        settingsRef.current = updated

        if (nodesRef.current && nodesRef.current.analyser) {
          reconfigureAnalyser(
            nodesRef.current.analyser,
            updated.fftSize,
            updated.smoothingTimeConstant
          )
        }
        return updated
      })
    },
    []
  )

  /**
   * Starts Session Recording
   */
  const startSessionRecording = useCallback(
    (name = 'Room Tone Session', recordAudio = false) => {
      if (!nodesRef.current || statusRef.current !== 'active') {
        log('Cannot start recording: audio is not active.')
        return
      }

      setSessionName(name)
      setIsRecordingSession(true)
      setSessionDurationSec(0)
      sessionStartTimeRef.current = Date.now()
      sessionTimelineRef.current = []
      sessionEventsRef.current = []

      if (recordAudio && nodesRef.current.stream) {
        sessionRecorderRef.current = createSessionRecorder(nodesRef.current.stream)
      } else {
        sessionRecorderRef.current = null
      }

      log(`Session recording started: "${name}"`)
    },
    [log]
  )

  /**
   * Stops Session Recording and writes session to IndexedDB
   */
  const stopSessionRecording = useCallback(async (): Promise<SavedSession | null> => {
    if (!isRecordingSession) return null

    setIsRecordingSession(false)
    const duration = (Date.now() - sessionStartTimeRef.current) / 1000

    let audioBlob: Blob | undefined
    if (sessionRecorderRef.current) {
      try {
        audioBlob = await sessionRecorderRef.current.stopAndGetBlob()
      } catch {
        // Continue without audio blob
      }
      sessionRecorderRef.current = null
    }

    const currentDevice = devices.find((d) => d.deviceId === selectedDeviceIdRef.current)
    const deviceLabel = currentDevice ? currentDevice.label : 'Default Input'

    // Compute metrics summary
    const allRms = sessionTimelineRef.current.map((p) => p.rmsDbfs)
    const minDbfs = allRms.length > 0 ? Math.min(...allRms) : -100
    const maxDbfs = allRms.length > 0 ? Math.max(...allRms) : -100
    const avgDbfs =
      allRms.length > 0
        ? Math.round((allRms.reduce((a, b) => a + b, 0) / allRms.length) * 10) / 10
        : -100

    const session: SavedSession = {
      id: `session-${Date.now()}`,
      name: sessionName,
      createdAt: sessionStartTimeRef.current,
      durationSeconds: duration,
      deviceLabel,
      sampleRate,
      fftSize: settingsRef.current.fftSize,
      metricsSummary: {
        minDbfs,
        maxDbfs,
        avgDbfs,
        noiseFloorDbfs: metrics.noiseFloorDbfs,
        dominantHz: metrics.dominant?.frequencyHz || 0,
        spectralCentroidHz: metrics.spectralCentroidHz,
      },
      timeline: [...sessionTimelineRef.current],
      events: [...sessionEventsRef.current],
      hasAudioRecording: !!audioBlob,
      audioBlob,
    }

    try {
      await saveSessionToDB(session)
      log(`Session saved: "${sessionName}" (${duration.toFixed(1)}s, ${session.events.length} events)`)
    } catch {
      log('Warning: Failed to save session into local IndexedDB storage.')
    }

    return session
  }, [isRecordingSession, sessionName, devices, sampleRate, metrics, log])

  /**
   * Calibrates Room Baseline over a 4-second period
   */
  const startBaselineCalibration = useCallback(
    (roomName = 'Room Baseline') => {
      if (!nodesRef.current || statusRef.current !== 'active') {
        log('Cannot calibrate: audio is not active.')
        return
      }

      setIsCalibratingBaseline(true)
      baselineBufferRef.current = { rms: [], centroids: [], profiles: [] }
      log(`Calibrating room acoustic baseline for "${roomName}"... (hold room silent for 4s)`)

      setTimeout(() => {
        setIsCalibratingBaseline(false)
        const buf = baselineBufferRef.current
        if (buf.rms.length === 0) return

        const avgRms = Math.round((buf.rms.reduce((a, b) => a + b, 0) / buf.rms.length) * 10) / 10
        const minRms = Math.min(...buf.rms)
        const avgCentroid = Math.round(buf.centroids.reduce((a, b) => a + b, 0) / buf.centroids.length)

        // Average frequency profile
        const numBins = buf.profiles[0]?.length || 0
        const avgProfile = new Array(numBins).fill(0)
        for (const prof of buf.profiles) {
          for (let b = 0; b < numBins; b++) {
            avgProfile[b] += prof[b]
          }
        }
        for (let b = 0; b < numBins; b++) {
          avgProfile[b] = Math.round(avgProfile[b] / buf.profiles.length)
        }

        const baseline: RoomBaseline = {
          id: `baseline-${Date.now()}`,
          createdAt: Date.now(),
          roomName,
          ambientRmsDbfs: avgRms,
          noiseFloorDbfs: minRms,
          spectralCentroidHz: avgCentroid,
          spectralProfile: avgProfile,
        }

        setCurrentBaseline(baseline)
        log(`Baseline calibrated for "${roomName}": Ambient ${avgRms} dBFS, Noise floor ${minRms} dBFS.`)
      }, 4000)
    },
    [log]
  )

  /**
   * Allows the user to manually mark an acoustic sound event
   */
  const markEventManually = useCallback(
    (label = 'Manual Event Marker') => {
      const now = Date.now()
      const newEvent: SoundEvent = {
        id: `manual-${now}`,
        timestamp: now,
        timestampFormatted: new Date(now).toTimeString().split(' ')[0],
        type: 'manual',
        label,
        peakDbfs: metrics.peakDbfs,
        durationMs: 0,
        confidence: 100,
        dominantHz: metrics.dominant?.frequencyHz,
      }

      setEvents((prev) => [newEvent, ...prev.slice(0, 49)])
      if (isRecordingSession) {
        sessionEventsRef.current.push(newEvent)
      }
      log(`Event marked: "${label}"`)
    },
    [metrics, isRecordingSession, log]
  )

  /**
   * Clear events list
   */
  const clearEvents = useCallback(() => {
    setEvents([])
  }, [])

  // DSP and Metrics update loop (~20 FPS)
  useEffect(() => {
    if (!analyser || status !== 'active') return

    let animationId: number
    let lastMetricsUpdate = 0
    let lastTimelineSample = 0

    const fftBuffer = new Uint8Array(analyser.frequencyBinCount)
    const timeDomainFloat = new Float32Array(analyser.fftSize)

    function analysisLoop(timestamp: number) {
      if (!analyser) return

      // Run metrics calculations at ~20 FPS for responsive UI without React thrashing
      if (timestamp - lastMetricsUpdate > 50) {
        lastMetricsUpdate = timestamp

        analyser.getByteFrequencyData(fftBuffer)
        analyser.getFloatTimeDomainData(timeDomainFloat)

        const currentRms = computeRMS(timeDomainFloat)
        const currentPeak = computePeak(timeDomainFloat)
        const rawRmsDbfs = linearToDBFS(currentRms)
        const rawPeakDbfs = linearToDBFS(currentPeak)

        // Apply user-defined reference calibration offset
        const rmsDbfs = Math.max(-100, Math.min(0, rawRmsDbfs + settingsRef.current.referenceLevelDb))
        const peakDbfs = Math.max(-100, Math.min(0, rawPeakDbfs + settingsRef.current.referenceLevelDb))

        // Leq 3-second running average
        leqHistoryRef.current.push(rmsDbfs)
        if (leqHistoryRef.current.length > 60) {
          leqHistoryRef.current.shift()
        }
        const leqDbfs =
          Math.round(
            (leqHistoryRef.current.reduce((a, b) => a + b, 0) / leqHistoryRef.current.length) * 10
          ) / 10

        // Session Min/Max/Avg tracking
        sessionLevelsRef.current.push(rmsDbfs)
        const sessionMin = Math.min(...sessionLevelsRef.current)
        const sessionMax = Math.max(...sessionLevelsRef.current)
        const sessionAvgDbfs =
          Math.round(
            (sessionLevelsRef.current.reduce((a, b) => a + b, 0) / sessionLevelsRef.current.length) * 10
          ) / 10

        // Estimate noise floor (10th percentile of recent levels)
        const sortedLeq = [...leqHistoryRef.current].sort((a, b) => a - b)
        const noiseFloorDbfs = sortedLeq[Math.floor(sortedLeq.length * 0.1)] || -90

        // Frequency analysis
        const dominant = findDominantFrequency(fftBuffer, sampleRate, analyser.fftSize)
        const topPeaks = findTopPeaks(fftBuffer, sampleRate, analyser.fftSize)
        const spectralCentroidHz = computeSpectralCentroid(fftBuffer, sampleRate, analyser.fftSize)
        const spectralFlatness = computeSpectralFlatness(fftBuffer)
        const spectralBandwidthHz = computeSpectralBandwidth(
          fftBuffer,
          spectralCentroidHz,
          sampleRate,
          analyser.fftSize
        )
        const lowHighRatio = computeLowHighRatio(fftBuffer, sampleRate, analyser.fftSize)
        const stableHumHz = detectStableHum(fftBuffer, sampleRate, analyser.fftSize)
        const signalHealth = assessSignalHealth(peakDbfs, rmsDbfs)
        const isClipping = signalHealth === 'clipping'

        setMetrics({
          rmsDbfs: Math.round(rmsDbfs * 10) / 10,
          peakDbfs: Math.round(peakDbfs * 10) / 10,
          leqDbfs,
          noiseFloorDbfs: Math.round(noiseFloorDbfs * 10) / 10,
          sessionMinDbfs: Math.round(sessionMin * 10) / 10,
          sessionMaxDbfs: Math.round(sessionMax * 10) / 10,
          sessionAvgDbfs,
          dominant,
          topPeaks,
          spectralCentroidHz,
          spectralFlatness,
          spectralBandwidthHz,
          lowHighRatio,
          stableHumHz,
          isClipping,
          signalHealth,
        })

        // Event Detection
        const detectedEvent = eventDetectorRef.current.evaluateFrame(
          Date.now(),
          rmsDbfs,
          peakDbfs,
          dominant?.frequencyHz,
          spectralFlatness,
          settingsRef.current.eventSensitivity,
          settingsRef.current.eventCooldownMs
        )

        if (detectedEvent) {
          setEvents((prev) => [detectedEvent, ...prev.slice(0, 49)])
          if (sessionEventsRef.current) {
            sessionEventsRef.current.push(detectedEvent)
          }
        }

        // Baseline calibration accumulation
        if (baselineBufferRef.current) {
          baselineBufferRef.current.rms.push(rmsDbfs)
          baselineBufferRef.current.centroids.push(spectralCentroidHz)
          baselineBufferRef.current.profiles.push(Array.from(fftBuffer.slice(0, 64)))
        }

        // Session timeline recording sampled every 250ms
        if (sessionStartTimeRef.current > 0 && timestamp - lastTimelineSample > 250) {
          lastTimelineSample = timestamp
          const offsetSec = (Date.now() - sessionStartTimeRef.current) / 1000
          setSessionDurationSec(offsetSec)
          sessionTimelineRef.current.push({
            timeOffsetSec: offsetSec,
            rmsDbfs,
            peakDbfs,
            dominantHz: dominant?.frequencyHz || 0,
          })
        }
      }

      animationId = requestAnimationFrame(analysisLoop)
    }

    animationId = requestAnimationFrame(analysisLoop)
    return () => cancelAnimationFrame(animationId)
  }, [analyser, status, sampleRate])

  // Mount effect: Enumerate audio devices and listen for hot-plugging
  useEffect(() => {
    let mounted = true
    getAudioInputDevices().then((devList) => {
      if (mounted) {
        setDevices(devList)
        if (devList.length > 0 && !selectedDeviceIdRef.current) {
          setSelectedDeviceId(devList[0].deviceId)
        }
      }
    }).catch(() => {})

    if (navigator.mediaDevices?.addEventListener) {
      const handleDeviceChange = () => {
        log('Hardware audio device change detected')
        void refreshDevices()
      }
      navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange)
      return () => {
        mounted = false
        navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange)
      }
    }

    return () => {
      mounted = false
    }
  }, [log, refreshDevices])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (nodesRef.current) {
        teardownAudio(nodesRef.current)
      }
    }
  }, [])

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
    currentBaseline,
    isCalibratingBaseline,
    isRecordingSession,
    sessionDurationSec,
    sessionName,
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
    markEventManually,
    clearEvents,
  }
}
