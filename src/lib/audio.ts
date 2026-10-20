/**
 * RoomTone — Web Audio Capture & Graph Engine
 * 
 * Manages:
 * 1. Hardware microphone enumeration and selection (Bluetooth earbuds, USB mics, built-in)
 * 2. Low-latency AudioContext graph lifecycle: [MediaStream] -> [Source] -> [AnalyserNode]
 * 3. Dynamic reconfiguration of FFT size and smoothing constants without audio stream drops
 * 4. Optional high-fidelity MediaRecorder session audio capture
 * 5. Detailed human-friendly permission and hardware error descriptions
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
      return 'Microphone permission was denied. Please allow microphone access in your browser site settings.'
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No audio input hardware was found. Check that your microphone or headset is connected.'
    case 'NotReadableError':
    case 'TrackStartError':
      return 'Microphone is already in use by another application or OS service. Close other audio apps and retry.'
    case 'OverconstrainedError':
      return 'The requested microphone hardware is no longer available. Re-selecting default input.'
    case 'AbortError':
      return 'Audio setup was interrupted. Please retry.'
    default:
      return err.message || 'Failed to initialize audio capture.'
  }
}

/**
 * Initializes microphone access with studio raw acoustic profile (disabling OS voice processing filters)
 * and builds the Web Audio analysis graph.
 */
export async function setupAudio(
  deviceId?: string,
  fftSize: 256 | 512 | 1024 | 2048 | 4096 = 2048,
  smoothingTimeConstant = 0.8
): Promise<AudioNodes> {
  // Disable OS voice DSP (noise suppression, AEC, AGC) to analyze the authentic room acoustics
  const audioConstraints: MediaTrackConstraints = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: audioConstraints,
  })

  const AudioContextClass =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext

  // Use 'interactive' latency hint for responsive visual feedback
  const context = new AudioContextClass({ latencyHint: 'interactive' })

  if (context.state === 'suspended') {
    await context.resume()
  }

  const source = context.createMediaStreamSource(stream)
  const analyser = context.createAnalyser()
  analyser.fftSize = fftSize
  analyser.smoothingTimeConstant = smoothingTimeConstant
  analyser.minDecibels = -100
  analyser.maxDecibels = 0

  source.connect(analyser)

  return { context, stream, source, analyser }
}

/**
 * Dynamically reconfigures an active AnalyserNode without tearing down the audio stream.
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

/**
 * Starts recording raw audio from the stream if supported.
 */
export function createSessionRecorder(stream: MediaStream): {
  recorder: MediaRecorder
  stopAndGetBlob: () => Promise<Blob>
} | null {
  if (typeof MediaRecorder === 'undefined') return null

  // Check supported mime types
  const mimeType = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ].find((type) => MediaRecorder.isTypeSupported(type))

  try {
    const chunks: Blob[] = []
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        chunks.push(e.data)
      }
    }

    recorder.start(500) // 500ms chunks

    const stopAndGetBlob = (): Promise<Blob> => {
      return new Promise((resolve) => {
        recorder.onstop = () => {
          const finalBlob = new Blob(chunks, { type: mimeType || 'audio/webm' })
          resolve(finalBlob)
        }
        recorder.stop()
      })
    }

    return { recorder, stopAndGetBlob }
  } catch {
    return null
  }
}

/**
 * Cleanly releases all audio hardware resources, stops media tracks, and closes AudioContext.
 */
export function teardownAudio(nodes: AudioNodes): void {
  try {
    if (nodes.source) {
      nodes.source.disconnect()
    }
    if (nodes.analyser) {
      nodes.analyser.disconnect()
    }
  } catch {
    // Ignore if already disconnected
  }

  // Turn off hardware recording indicator LED
  try {
    nodes.stream.getTracks().forEach((track) => {
      track.stop()
    })
  } catch {
    // Ignore
  }

  // Free system audio subsystem thread
  if (nodes.context && nodes.context.state !== 'closed') {
    void nodes.context.close().catch(() => {})
  }
}
