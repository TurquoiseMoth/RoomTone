import { useState, useRef, useEffect, useCallback } from 'react'
import type { AudioNodes, AudioInputDevice } from '../types/audio'
import { setupAudio, teardownAudio, getAudioInputDevices } from '../lib/audio'

interface UseAudioAnalyzerOptions {
  onLog?: (message: string) => void
}

/**
 * Helper to produce clean timestamped strings for our MessagesLog
 */
function getTimestamp(): string {
  const now = new Date()
  return now.toTimeString().split(' ')[0]
}

/**
 * React hook that manages microphone permissions, input device selection (Bluetooth earbuds, etc.),
 * Web Audio context lifecycle, and provides the active AnalyserNode.
 */
export function useAudioAnalyzer(options: UseAudioAnalyzerOptions = {}) {
  const { onLog } = options
  const [isListening, setIsListening] = useState(false)
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null)
  const [devices, setDevices] = useState<AudioInputDevice[]>([])
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('')

  // Store active nodes in a ref so cleanup can access them without triggering re-renders
  const nodesRef = useRef<AudioNodes | null>(null)
  const selectedDeviceIdRef = useRef<string>('')
  selectedDeviceIdRef.current = selectedDeviceId

  const log = useCallback(
    (msg: string) => {
      if (onLog) {
        onLog(`[${getTimestamp()}] ${msg}`)
      }
    },
    [onLog]
  )

  /**
   * Refreshes the list of available audio input hardware
   */
  const refreshDevices = useCallback(async () => {
    try {
      const inputDevices = await getAudioInputDevices()
      setDevices(inputDevices)

      // If no device currently selected, select the first available one
      if (inputDevices.length > 0 && !selectedDeviceIdRef.current) {
        setSelectedDeviceId(inputDevices[0].deviceId)
      }
    } catch {
      // Quiet fail if devices cannot be enumerated yet
    }
  }, [])

  const stop = useCallback(() => {
    if (nodesRef.current) {
      teardownAudio(nodesRef.current)
      nodesRef.current = null
      setAnalyser(null)
      setIsListening(false)
      log('Microphone stopped')
    }
  }, [log])

  const start = useCallback(
    async (deviceIdToUse?: string) => {
      // Clean up any existing stream before starting a new one
      if (nodesRef.current) {
        teardownAudio(nodesRef.current)
        nodesRef.current = null
      }

      const targetId = deviceIdToUse || selectedDeviceIdRef.current

      try {
        log('Connecting audio input...')
        const nodes = await setupAudio(targetId)
        nodesRef.current = nodes
        setAnalyser(nodes.analyser)
        setIsListening(true)

        // After permission is granted, browser reveals real hardware names (e.g. Bluetooth earbuds)
        const updatedDevices = await getAudioInputDevices()
        setDevices(updatedDevices)

        const activeDevice = updatedDevices.find((d) => d.deviceId === targetId)
        const label = activeDevice ? activeDevice.label : 'Default Input'
        log(`Active source: ${label}`)
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Microphone access denied'
        log(`Error: ${errorMsg}`)
        stop()
      }
    },
    [log, stop]
  )

  /**
   * Switches the active microphone input (e.g. switching to Bluetooth earbuds).
   * If currently listening, it hot-swaps the audio stream seamlessly.
   */
  const selectDevice = useCallback(
    async (deviceId: string) => {
      setSelectedDeviceId(deviceId)
      selectedDeviceIdRef.current = deviceId

      if (nodesRef.current && isListening) {
        log('Switching audio input...')
        await start(deviceId)
      }
    },
    [isListening, log, start]
  )

  const toggle = useCallback(async () => {
    if (isListening) {
      stop()
    } else {
      await start()
    }
  }, [isListening, start, stop])

  // Populate devices on mount and listen for Bluetooth connections/disconnections
  useEffect(() => {
    void refreshDevices()

    if (navigator.mediaDevices?.addEventListener) {
      const handleDeviceChange = () => {
        log('Audio device change detected')
        void refreshDevices()
      }

      navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange)
      return () => {
        navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange)
      }
    }
  }, [log, refreshDevices])

  // Automatically shut down microphone and free audio contexts if the component unmounts
  useEffect(() => {
    return () => {
      if (nodesRef.current) {
        teardownAudio(nodesRef.current)
      }
    }
  }, [])

  return {
    isListening,
    analyser,
    devices,
    selectedDeviceId,
    selectDevice,
    refreshDevices,
    start,
    stop,
    toggle,
  }
}
