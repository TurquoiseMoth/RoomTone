/**
 * Defines the core Web Audio nodes RoomTone uses to capture and process microphone audio.
 */
export interface AudioNodes {
  /** The root Web Audio context that coordinates audio timing and processing */
  context: AudioContext

  /** The raw browser microphone media stream */
  stream: MediaStream

  /** The source node bridging the microphone stream into the Web Audio graph */
  source: MediaStreamAudioSourceNode

  /** The analysis node providing frequency and amplitude data to visualizers and meters */
  analyser: AnalyserNode
}

/**
 * Information about an available microphone or Bluetooth audio input device.
 */
export interface AudioInputDevice {
  /** Unique hardware identifier used by getUserMedia constraints */
  deviceId: string

  /** Friendly display label (e.g. "AirPods Pro", "Headset Microphone") */
  label: string
}
