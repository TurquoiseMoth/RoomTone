/**
 * Web Audio capture graph: device enumeration, stream acquisition, recording
 * and the [MediaStream] -> [Source] -> [AnalyserNode] chain.
 */

import type { AudioNodes, AudioInputDevice } from '../types/audio'

/**
 * Enumerates all connected audio input devices.
 */
export async function getAudioInputDevices(): Promise<AudioInputDevice[]> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    return []
  }

  try {
    const allDevices = await navigator.mediaDevices.enumerateDevices()
    const inputDevices = allDevices.filter((device) => device.kind === 'audioinput')

    return inputDevices.map((device, index) => ({
      deviceId: device.deviceId,
      label: device.label || `Microphone ${index + 1} (${device.deviceId.slice(0, 5)}...)`,
    }))
  } catch {
    return []
  }
}

/**
 * Converts browser DOMExceptions into clear, actionable human explanations.
 */
export function formatAudioError(err: unknown): string {
  if (!(err instanceof Error)) {
    return 'Unknown audio device error occurred.'
  }

  switch (err.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Microphone permission was denied. Allow microphone access in browser site settings, then retry.'
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No audio input hardware was found. Connect a microphone or headset, then retry.'
    case 'NotReadableError':
    case 'TrackStartError':
      return 'The microphone is already in use by another application or OS service. Close other audio apps, then retry.'
    case 'OverconstrainedError':
      return 'The selected microphone is no longer available. Choose another input device.'
    case 'AbortError':
      return 'Audio setup was interrupted. Please retry.'
    case 'SecurityError':
      return 'Microphone access is blocked by the browser or page security policy.'
    default:
      return err.message || 'Failed to initialize audio capture.'
  }
}

/**
 * Attempts to open a raw (unprocessed) microphone stream for a specific device,
 * progressively relaxing constraints so Bluetooth / USB / built-in devices all work.
 *
 * Fallback order:
 *   1. exact device + fully disabled OS DSP (ideal for acoustic analysis)
 *   2. exact device + browser-default processing (BT HFP devices often reject DSP flags)
 *   3. ideal device + disabled DSP (device id rotated/unavailable)
 *   4. default input + disabled DSP
 *   5. plain default `{ audio: true }` (last resort)
 */
async function openAudioStream(deviceId?: string): Promise<MediaStream> {
  const rawDsp: MediaTrackConstraints = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  }

  const attempts: MediaStreamConstraints[] = []

  if (deviceId) {
    attempts.push({ audio: { ...rawDsp, deviceId: { exact: deviceId } } })
    attempts.push({ audio: { deviceId: { exact: deviceId } } })
    attempts.push({ audio: { ...rawDsp, deviceId: { ideal: deviceId } } })
  }
  attempts.push({ audio: rawDsp })
  attempts.push({ audio: true })

  let lastError: unknown = null
  for (const constraints of attempts) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints)
    } catch (err) {
      lastError = err
      const name = err instanceof Error ? err.name : ''
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        throw err
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Failed to open microphone stream.')
}

/**
 * Initializes microphone access with a raw acoustic profile (disabling OS voice
 * processing filters where permitted) and builds the analysis graph.
 */
export async function setupAudio(
  deviceId?: string,
  fftSize: 256 | 512 | 1024 | 2048 | 4096 = 2048,
  smoothingTimeConstant = 0.8
): Promise<AudioNodes> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('This browser does not support microphone capture (getUserMedia is unavailable).')
  }

  const stream = await openAudioStream(deviceId)
  let context: AudioContext | null = null

  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext

    if (!AudioContextClass) {
      throw new Error('This browser does not support the Web Audio API.')
    }

    context = new AudioContextClass({ latencyHint: 'interactive' })

    if (context.state === 'suspended') {
      await context.resume()
    }

    const source = context.createMediaStreamSource(stream)
    const analyser = context.createAnalyser()
    analyser.fftSize = fftSize
    analyser.smoothingTimeConstant = Math.max(0, Math.min(0.95, smoothingTimeConstant))
    analyser.minDecibels = -100
    analyser.maxDecibels = 0
    source.connect(analyser)

    return { context, stream, source, analyser }
  } catch (error) {
    stream.getTracks().forEach((track) => {
      try {
        track.stop()
      } catch {
        // Ignore cleanup failure.
      }
    })
    if (context && context.state !== 'closed') {
      void context.close().catch(() => {})
    }
    throw error
  }
}

/**
 * Dynamically reconfigures an active AnalyserNode without tearing down the stream.
 */
export function reconfigureAnalyser(
  analyser: AnalyserNode,
  fftSize: 256 | 512 | 1024 | 2048 | 4096,
  smoothingTimeConstant: number
): void {
  if (analyser.fftSize !== fftSize) {
    analyser.fftSize = fftSize
  }
  analyser.smoothingTimeConstant = Math.max(0, Math.min(0.95, smoothingTimeConstant))
}

export interface SessionRecorder {
  recorder: MediaRecorder
  mimeType: string
  stopAndGetBlob: () => Promise<Blob>
}

export function isSessionAudioRecordingSupported(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof MediaRecorder.isTypeSupported === 'function'
  )
}

/**
 * Starts recording raw audio from the stream if supported. Stop is idempotent.
 */
export function createSessionRecorder(stream: MediaStream): SessionRecorder | null {
  if (!isSessionAudioRecordingSupported()) return null

  const mimeType =
    [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus',
      'audio/mp4',
    ].find((type) => MediaRecorder.isTypeSupported(type)) ?? ''

  try {
    const chunks: Blob[] = []
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
    let stopPromise: Promise<Blob> | null = null

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data)
      }
    }

    recorder.start(500)

    const stopAndGetBlob = (): Promise<Blob> => {
      if (stopPromise) return stopPromise

      stopPromise = new Promise<Blob>((resolve, reject) => {
        const finish = () => {
          resolve(new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' }))
        }

        if (recorder.state === 'inactive') {
          finish()
          return
        }

        recorder.onstop = finish
        recorder.onerror = () => {
          reject(new Error('The browser failed while finalizing the audio recording.'))
        }

        try {
          recorder.stop()
        } catch (error) {
          reject(error instanceof Error ? error : new Error('Could not stop audio recording.'))
        }
      })

      return stopPromise
    }

    return {
      recorder,
      mimeType: recorder.mimeType || mimeType || 'audio/webm',
      stopAndGetBlob,
    }
  } catch {
    return null
  }
}

/**
 * Cleanly releases all audio hardware resources, stops media tracks and closes
 * the AudioContext. Safe to call more than once.
 */
export function teardownAudio(nodes: AudioNodes): void {
  try {
    nodes.source.disconnect()
  } catch {
    // Already disconnected.
  }

  try {
    nodes.analyser.disconnect()
  } catch {
    // Already disconnected.
  }

  try {
    nodes.stream.getTracks().forEach((track) => {
      track.stop()
    })
  } catch {
    // Ignore cleanup failure.
  }

  if (nodes.context.state !== 'closed') {
    void nodes.context.close().catch(() => {})
  }
}
