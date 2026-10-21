/**
 * Minimal inline SVG icon set.
 *
 * Replaces the platform-dependent emoji glyphs that previously used the
 * `panel-icon` slots, so the UI renders identically everywhere.
 */

export type IconName =
  | 'waveform'
  | 'spectrum'
  | 'spectrogram'
  | 'meter'
  | 'patterns'
  | 'log'
  | 'sessions'
  | 'settings'
  | 'fullscreen'
  | 'exitFullscreen'
  | 'mic'
  | 'headphones'
  | 'pause'
  | 'play'
  | 'stop'
  | 'record'
  | 'refresh'
  | 'close'
  | 'reset'
  | 'snapshot'
  | 'warning'
  | 'check'
  | 'bolt'
  | 'trash'

interface IconProps {
  name: IconName
  size?: number
  className?: string
}

const PATHS: Record<IconName, string> = {
  waveform: 'M2 12h3l2-7 3 14 3-11 2 6h5',
  spectrum: 'M3 20V10M7 20V4M11 20v-9M15 20V7M19 20v-6',
  spectrogram: 'M3 5h18v14H3zM7 5v14M11 5v14M15 5v14M19 5v14M3 9h18M3 15h18',
  meter: 'M6 20V9M12 20V4M18 20v-8',
  patterns: 'M4 18l5-6 4 3 7-9M4 21h16',
  log: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  sessions: 'M4 6h16v12H4zM8 3v3M16 3v3M4 11h16',
  settings:
    'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z',
  fullscreen: 'M8 3H5a2 2 0 00-2 2v3M16 3h3a2 2 0 012 2v3M8 21H5a2 2 0 01-2-2v-3M16 21h3a2 2 0 002-2v-3',
  exitFullscreen: 'M8 3v3a2 2 0 01-2 2H3M16 3v3a2 2 0 002 2h3M8 21v-3a2 2 0 00-2-2H3M16 21v-3a2 2 0 012-2h3',
  mic: 'M12 2a3 3 0 00-3 3v6a3 3 0 006 0V5a3 3 0 00-3-3zM5 10v1a7 7 0 0014 0v-1M12 18v4M8 22h8',
  headphones: 'M4 14v-2a8 8 0 0116 0v2M4 14a2 2 0 012 2v2a2 2 0 01-4 0v-2a2 2 0 012-2zM20 14a2 2 0 00-2 2v2a2 2 0 004 0v-2a2 2 0 00-2-2z',
  pause: 'M7 4h3v16H7zM14 4h3v16h-3z',
  play: 'M6 4l14 8-14 8z',
  stop: 'M6 6h12v12H6z',
  record: 'M12 7a5 5 0 100 10 5 5 0 000-10z',
  refresh: 'M20 11A8 8 0 006 5.3L4 7M4 4v3h3M4 13a8 8 0 0014 5.7l2-1.7M20 20v-3h-3',
  close: 'M6 6l12 12M18 6L6 18',
  reset: 'M3 12a9 9 0 109-9 9 9 0 00-6.4 2.7L3 8M3 4v4h4',
  snapshot: 'M4 8h3l2-2h6l2 2h3v11H4zM12 16a3.5 3.5 0 100-7 3.5 3.5 0 000 7z',
  warning: 'M12 3L2 20h20L12 3zM12 10v5M12 18h0',
  check: 'M4 12l5 5L20 6',
  bolt: 'M13 2L4 14h6l-1 8 9-12h-6l1-8z',
  trash: 'M4 6h16M9 6V4h6v2M6 6l1 15h10l1-15M10 11v6M14 11v6',
}

export default function Icon({ name, size = 14, className }: IconProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
