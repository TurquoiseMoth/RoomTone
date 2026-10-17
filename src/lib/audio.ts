import type { AudioNodes, AudioInputDevice } from '../types/audio'

/**
 * Enumerates all connected audio input devices (built-in mics, USB mics, Bluetooth earbuds).
 */
export async function getAudioInputDevices(): Promise<AudioInputDevice[]> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    return []
  }

  const allDevices = await navigator.mediaDevices.enumerateDevices()

  // Filter only audio input hardware (microphones / bluetooth headsets)
  const inputDevices = allDevices.filter((device) => device.kind === 'audioinput')

  return inputDevices.map((device, index) => ({
    deviceId: device.deviceId,
    // Note: Browser privacy masks device labels until permission is granted at least once
    label: device.label || `Microphone ${index + 1} (${device.deviceId.slice(0, 5)}...)`,
  }))
}

/**
 * Initializes microphone access and connects the Web Audio analysis graph.
 * Supports choosing a specific hardware input device (like Bluetooth earbuds).
 * 
 * Audio Graph Flow:
 * [Microphone Stream (deviceId)] -> [MediaStreamSource] -> [AnalyserNode]
 */
export async function setupAudio(deviceId?: string): Promise<AudioNodes> {
  // 1. Build audio constraints.
  // We disable browser noise cancellation and AGC so we analyze the true raw room acoustics.
  const audioConstraints: MediaTrackConstraints = {
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
    ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
  }

  // Request stream from the selected device
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: audioConstraints,
  })

  // 2. Create AudioContext with low-latency interactive profile
  const AudioContextClass =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext

  // 'interactive' latencyHint tells the OS audio subsystem to use the minimum buffer size
  const context = new AudioContextClass({ latencyHint: 'interactive' })

  // Ensure AudioContext is active (browsers occasionally start in 'suspended' state)
  if (context.state === 'suspended') {
    await context.resume()
  }

  // 3. Create source node from the microphone stream
  const source = context.createMediaStreamSource(stream)

  // 4. Create an AnalyserNode
  // fftSize = 512 gives 256 frequency bins;
  // Lower smoothingTimeConstant (0.3 instead of 0.82) removes sluggish frame averaging lag
  const analyser = context.createAnalyser()
  analyser.fftSize = 512
  analyser.smoothingTimeConstant = 0.3

  // 5. Pipe the source directly into the analyser
  source.connect(analyser)

  return { context, stream, source, analyser }
}

/**
 * Cleanly disconnects audio nodes, releases the microphone hardware,
 * and closes the AudioContext.
 */
export function teardownAudio(nodes: AudioNodes): void {
  // 1. Disconnect graph connections
  nodes.source.disconnect()
  nodes.analyser.disconnect()

  // 2. Stop all microphone tracks to turn off the hardware recording light
  nodes.stream.getTracks().forEach((track) => track.stop())

  // 3. Close the audio context to free system audio processing threads
  if (nodes.context.state !== 'closed') {
    void nodes.context.close()
  }
}
