import type { AudioInputDevice } from '../types/audio'

interface DeviceSelectorProps {
  devices: AudioInputDevice[]
  selectedDeviceId: string
  onSelectDevice: (deviceId: string) => void
  onRefresh?: () => void
  isListening?: boolean
}

/**
 * Determines a friendly icon based on device name
 */
function getDeviceIcon(label: string): string {
  const lower = label.toLowerCase()
  if (
    lower.includes('bluetooth') ||
    lower.includes('earbud') ||
    lower.includes('airpod') ||
    lower.includes('headset') ||
    lower.includes('buds') ||
    lower.includes('hands-free') ||
    lower.includes('wh-') ||
    lower.includes('wf-')
  ) {
    return '🎧' // Bluetooth earbuds / headphones
  }
  return '🎙️' // Default microphone
}

/**
 * DeviceSelector Component
 * 
 * Allows users to choose which microphone hardware (such as Bluetooth earbuds)
 * is piped into RoomTone's audio analysis engine.
 */
export default function DeviceSelector({
  devices,
  selectedDeviceId,
  onSelectDevice,
  onRefresh,
}: DeviceSelectorProps) {
  const currentDevice = devices.find((d) => d.deviceId === selectedDeviceId)
  const currentIcon = currentDevice ? getDeviceIcon(currentDevice.label) : '🎙️'

  return (
    <div className="device-selector-container">
      <div className="device-selector-label">
        <span className="device-icon">{currentIcon}</span>
        <span className="label-text">INPUT SOURCE</span>
      </div>

      <div className="device-select-wrapper">
        <select
          className="device-select"
          value={selectedDeviceId}
          onChange={(e) => onSelectDevice(e.target.value)}
          title="Select audio input device (Bluetooth earbuds, microphone)"
        >
          {devices.length === 0 ? (
            <option value="">Default Microphone (Click Start to detect)</option>
          ) : (
            devices.map((device, index) => {
              const icon = getDeviceIcon(device.label)
              return (
                <option key={device.deviceId || index} value={device.deviceId}>
                  {icon} {device.label || `Microphone ${index + 1}`}
                </option>
              )
            })
          )}
        </select>

        {onRefresh && (
          <button
            type="button"
            className="device-refresh-btn"
            onClick={onRefresh}
            title="Scan for newly connected Bluetooth devices"
          >
            ↻
          </button>
        )}
      </div>
    </div>
  )
}
