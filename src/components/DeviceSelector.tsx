import type { AudioInputDevice, AudioConnectionStatus } from '../types/audio'
import Icon from './Icon'

interface DeviceSelectorProps {
  devices: AudioInputDevice[]
  selectedDeviceId: string
  onSelectDevice: (deviceId: string) => void
  onRefresh?: () => void
  status: AudioConnectionStatus
  sampleRate: number
  onPause?: () => void
  onResume?: () => void
  onStop?: () => void
}

function getDeviceIconName(label: string): 'headphones' | 'mic' {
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
    return 'headphones'
  }
  return 'mic'
}

export default function DeviceSelector({
  devices,
  selectedDeviceId,
  onSelectDevice,
  onRefresh,
  status,
  sampleRate,
  onPause,
  onResume,
  onStop,
}: DeviceSelectorProps) {
  const currentDevice = devices.find((d) => d.deviceId === selectedDeviceId)
  const currentIcon = currentDevice ? getDeviceIconName(currentDevice.label) : 'mic'

  const statusLabel =
    status === 'active'
      ? 'ACTIVE'
      : status === 'paused'
      ? 'PAUSED'
      : status === 'connecting'
      ? 'CONNECTING'
      : status === 'requesting'
      ? 'REQUESTING MIC'
      : status === 'error'
      ? 'ERROR'
      : 'STANDBY'

  const statusBadgeClass =
    status === 'active'
      ? 'status-active'
      : status === 'paused'
      ? 'status-paused'
      : status === 'error'
      ? 'status-error'
      : status === 'connecting' || status === 'requesting'
      ? 'status-pending'
      : 'status-idle'

  return (
    <div className="header-device-panel">
      {/* Device Picker Section */}
      <div className="device-picker-group">
        <div className="device-select-wrapper">
          <span className="device-icon-preview">
            <Icon name={currentIcon} size={15} />
          </span>
          <select
            className="device-select"
            value={selectedDeviceId}
            onChange={(e) => onSelectDevice(e.target.value)}
            title="Choose active audio capture hardware"
          >
            {devices.length === 0 ? (
              <option value="">Default Input (Click Start to detect)</option>
            ) : (
              devices.map((device, index) => (
                <option key={device.deviceId || index} value={device.deviceId}>
                  {device.label || `Microphone ${index + 1}`}
                </option>
              ))
            )}
          </select>

          {onRefresh && (
            <button
              type="button"
              className="device-refresh-btn"
              onClick={onRefresh}
              title="Rescan connected audio devices"
            >
              <Icon name="refresh" size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Engine Status & Quick Controls */}
      <div className="header-status-group">
        <div className={`status-pill ${statusBadgeClass}`}>
          <span className="status-dot" />
          <span>{statusLabel}</span>
        </div>

        {status === 'active' && (
          <span className="sample-rate-tag audio-readout" title="Audio hardware sampling rate">
            {sampleRate} Hz
          </span>
        )}

        {/* Quick Pause / Resume */}
        {status === 'active' && onPause && (
          <button className="mini-btn action-btn" onClick={onPause} title="Pause audio stream">
            <Icon name="pause" className="btn-icon" /> PAUSE
          </button>
        )}
        {status === 'paused' && onResume && (
          <button className="mini-btn action-btn" onClick={onResume} title="Resume audio stream">
            <Icon name="play" className="btn-icon" /> RESUME
          </button>
        )}
        {(status === 'active' || status === 'paused') && onStop && (
          <button className="mini-btn mute-btn" onClick={onStop} title="Immediate mute & stop capture">
            <Icon name="close" className="btn-icon" /> MUTE
          </button>
        )}
      </div>
    </div>
  )
}
