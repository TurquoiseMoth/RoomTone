# RoomTone — Complete Project and Codebase Description

> AI onboarding and implementation reference. This document describes the
> repository as it exists in the current working tree, including behavior that
> is easy to miss by reading the README alone.
>
> Last reviewed: 2026-10-29

---

## 0. How to use this document

This file is a map of the whole project. Read it before changing code. It covers:

- what RoomTone is and is not,
- how the app starts and how audio flows through it,
- every runtime module and its responsibilities,
- the exact measurement definitions used,
- event and baseline heuristics,
- session and IndexedDB persistence,
- PWA/offline and security behavior,
- layout, styling, responsiveness, and accessibility,
- tests and build tooling,
- known limitations, sharp edges, and the safest places to extend behavior.

File references use either a path (`src/lib/dsp.ts`) or a path plus symbol
(`src/hooks/useAudioAnalyzer.ts` → `useAudioAnalyzer`). Line numbers are avoided
where possible because they drift; symbol names are stable.

---

## 1. What RoomTone is

RoomTone is a browser-based, local-only acoustic room analyzer. It captures
microphone input with the Web Audio API and turns it into:

- a live oscilloscope waveform,
- a live FFT spectrum with peak labels,
- a scrolling spectrogram/waterfall,
- a segmented RMS/peak sound meter with a history sparkline,
- derived spectral metrics,
- heuristic sound-event detection,
- room-baseline calibration and drift comparison,
- timed recording sessions stored in IndexedDB,
- JSON, CSV, and optional raw-audio export,
- an installable, offline-capable PWA shell.

All signal processing happens in the browser. There is no backend, no remote
API, no analytics, no telemetry, and no cloud storage.

The app is intentionally dense, dark, technical, and gold/amber themed. It is a
single-page React application with view switching rather than routing.

---

## 2. What RoomTone is not

This distinction matters for correctness and for future feature work:

- **It is not a calibrated sound-level meter.** It reports dBFS (decibels
  relative to digital full scale), not dB SPL (sound pressure level). There is
  no reference microphone, no acoustic sensitivity calibration, and no
  certified weighting (A/C/Z). Values are useful for relative comparison on the
  same input chain only.
- **It does not identify sound sources.** Event labels such as "transient",
  "sustained", "speech-like", and "ambient-change" are heuristics based on
  amplitude and spectral shape. They are not source classification, fault
  diagnosis, or machine learning.
- **It is not a standards-compliant acoustics instrument.** Leq, noise floor,
  peak, centroid, flatness, bandwidth, and hum detection are practical
  descriptive estimates implemented in local code.
- **It is not a server product.** There is no synchronization or account
  system. Data lives in the browser and is subject to browser storage quotas and
  eviction.

---

## 3. Feature inventory

| Area | Current behavior |
| --- | --- |
| Audio capture | `getUserMedia`, device selection, rescan, pause/resume, stop, device-disconnect handling, permission error messages |
| Raw capture constraints | Requests echo cancellation, noise suppression, and AGC off, with progressive fallbacks for Bluetooth and restrictive devices |
| Waveform | Canvas oscilloscope, auto/fixed gain, freeze, clear, hover amplitude/time readout, peak HUD |
| Spectrum | Canvas FFT bars, log/linear scale, full/bass/mid/treble focus, energy-average trace, reference snapshot overlay, top-peak tags, hover frequency/dB/note |
| Spectrogram | Scrolling waterfall, 30/60/120 s windows, log/linear scale, freeze, clear, color legend |
| Meter | RMS fill, sample-peak cap, P10 noise-floor marker, signal-health badge, 30 s sparkline, reference offset slider |
| Metrics | RMS, sample peak, 3 s Leq, 3 s P10 noise floor, dominant frequency/note, top peaks, centroid, flatness, bandwidth, low/high ratio, stable hum, profile drift |
| Event detection | Transient, high-impact transient, speech-like burst, sustained tone/ambient level, ambient change versus baseline, manual markers |
| Baselines | 4-second calibration, average spectral profile, persist multiple baselines, select/delete, profile drift, departure display |
| Sessions | Timed recording, timeline samples, recording-scoped summary, detected events, optional raw audio, rename, delete, inspect, compare two sessions |
| Export | Session JSON, session CSV, raw audio blob; JSON/CSV intentionally exclude the audio blob |
| PWA | Install prompt handling, online/offline state, service-worker precache, offline reload, manual update-and-reload |
| Safety | Strict build CSP, local-only network policy, CSV formula-injection mitigation, filename sanitization, React error boundary |
| Tests | 4 Vitest files (42 tests) and 8 Playwright tests |

---

## 4. Runtime in one paragraph

`src/main.tsx` mounts `<App />` inside `StrictMode` and `ErrorBoundary`.
`App.tsx` owns the view mode, panel visibility, settings drawer, fullscreen
state, and diagnostic message list. It calls `useAudioAnalyzer`, which owns the
audio graph, analysis loop, metrics, events, baselines, and session lifecycle.
The hook exposes state and callbacks to `App`, which passes them to visualizer
components and the session manager. Audio flows
`MediaStream → MediaStreamAudioSourceNode → AnalyserNode`; the analysis loop
reads time-domain and frequency-domain data from the analyser, computes metrics,
updates React state, feeds heuristics, and optionally accumulates a session.
Canvas components independently read the same `AnalyserNode` via
`requestAnimationFrame` for smooth drawing. Sessions and baselines are persisted
directly to IndexedDB. Production builds inject a strict CSP and assemble a
hashed service-worker precache manifest.

---

## 5. Quick start

Requirements:

- Node.js 22 or newer (README verified with Node 24.18.0 / npm 11.16.0)
- A modern browser with `getUserMedia`, Web Audio API, IndexedDB, and
  `requestAnimationFrame`
- Microphone access over a secure context (`https://` or `localhost`)
- For E2E tests: locally installed Google Chrome (`channel: 'chrome'`)

Commands:

```bash
npm install
npm run dev        # Vite dev server
npm run build      # tsc -b && vite build (production)
npm run preview    # serve dist/
npm run lint       # ESLint
npm test           # Vitest unit tests
npm run test:watch # Vitest watch mode
npm run test:e2e   # npm run build then Playwright against preview
```

Important: the service worker is registered only when `import.meta.env.PROD` is
true, so offline behavior must be tested with `npm run preview` or a deployed
production build, not the dev server.

---

## 6. Stack and toolchain

### Runtime dependencies

- `react` 19.x
- `react-dom` 19.x

There are no routing, state-management, charting, UI-kit, CSS, or audio
libraries. Everything is implemented with React, Web Audio, Canvas 2D, CSS, and
browser APIs.

### Development dependencies

- Vite 8
- TypeScript 6
- `@vitejs/plugin-react`
- Vitest 5
- `fake-indexeddb` for storage tests
- Playwright 1.64
- ESLint 10 with TypeScript, React Hooks, and React Refresh plugins

### TypeScript configuration

- Application target: ES2023, DOM libraries, `moduleResolution: bundler`,
  `jsx: react-jsx`, `noEmit`, `noUnusedLocals`, `noUnusedParameters`,
  `erasableSyntaxOnly`, `noFallthroughCasesInSwitch`.
- `strict` is **not** enabled in the current tsconfig.
- `vite.config.ts` is type-checked by `tsconfig.node.json` with Node types.
- ESLint ignores `dist` and lints `**/*.{ts,tsx}` with browser globals.

### Project metadata

- Package name: `roomtone`, private, version `0.0.0`.
- ESM (`"type": "module"`).
- Root-path deployment assumption (`/`) for manifest start URL, scope, and
  service-worker registration.

---

## 7. Repository map

```text
RoomTone/
  index.html                     Vite entry HTML, manifest/PWA meta, title/theme
  package.json                   scripts and dependency manifest
  vite.config.ts                 React plugin, production CSP, SW manifest builder
  playwright.config.ts           Chrome fake-microphone E2E configuration
  eslint.config.js               flat ESLint config
  tsconfig*.json                 project references and compiler options
  public/
    manifest.json                PWA manifest (root-scoped, standalone)
    sw.js                        service-worker template with build placeholders
    favicon.svg                  vector icon
    icon-192.png                  PWA icon
    icon-512.png                  PWA icon
    icon-maskable-512.png         maskable PWA icon
    apple-touch-icon.png          iOS home-screen icon
  src/
    main.tsx                     React root + StrictMode + ErrorBoundary
    App.tsx                      shell, view routing, header, notices, panels
    App.css                      full design system and responsive layout
    index.css                    global reset, palette, scrollbars, selection
    types/audio.ts               shared domain types
    hooks/
      useAudioAnalyzer.ts        central state/audio/session/baseline engine
      usePwaStatus.ts            install/offline/update state and SW registration
      useDialogFocus.ts          modal focus trap, Escape, focus restoration
    lib/
      audio.ts                   capture graph, device enumeration, recorder, teardown
      dsp.ts                     pure DSP, spectral metrics, event detectors
      analysisBuffers.ts         reusable typed analyser buffers, spectral profile
      scales.ts                  frequency/dB coordinate and formatting helpers
      session.ts                 accumulator, normalization, IDs, sorting
      storage.ts                 IndexedDB, migration, errors, export helpers
      *.test.ts                  Vitest suites
    components/
      DeviceSelector.tsx         input picker and capture status/controls
      Waveform.tsx               oscilloscope canvas
      SpectrumAnalyzer.tsx       FFT spectrum canvas and interactions
      Spectrogram.tsx            waterfall canvas
      SoundMeter.tsx             meter, sparkline, reference offset
      AcousticPatterns.tsx       gauges, baseline UI, event feed
      SessionManager.tsx         session list, inspector, dialogs, comparison
      AnalysisSettings.tsx       settings drawer and panel visibility
      MessagesLog.tsx            diagnostics stream and error retry
      ErrorBoundary.tsx          fatal render recovery screen
      Icon.tsx                   inline SVG icon set
  tests/
    e2e/app.spec.ts              Playwright end-to-end scenarios
  README.md                      user/operator documentation
  note.txt                       historical task prompt for an audit document
  ProjectDesc.md                 this document
```

Documentation caveat: `README.md` references
`ROOMTONE_RELEASE_REPORT.md` and `ROOMTONE_PROJECT_AUDIT.md`, but those files are
not present in the current working tree. Git status also shows staged legacy
documents (`project.md`, `prompt.md`, `agents.md`, `release.md`,
`RESUME_PROMPT.md`) that are deleted or absent from the working tree. Do not
assume those files exist at runtime.

---

## 8. Startup and component composition

### Entry point

`src/main.tsx`:

```text
StrictMode
  ErrorBoundary
    App
```

`ErrorBoundary` is a class component. On a render error it logs to the console,
shows a recovery card, and offers “RELOAD ROOMTONE” and “TRY AGAIN”. It does not
clear IndexedDB.

### App shell

`src/App.tsx` owns:

- initial diagnostic messages,
- `viewMode`: `multi | waveform | spectrum | spectrogram | patterns | sessions`,
- settings drawer visibility,
- fullscreen state,
- multi-view panel visibility,
- the diagnostic message list (capped at 100 entries),
- PWA/status notices,
- session-save toast,
- the settings drawer.

It calls:

- `useAudioAnalyzer({ onLog })` for audio and session state,
- `usePwaStatus()` for install/offline/update state.

Header sections:

- left: `DeviceSelector` (input, status, sample rate, pause/resume/stop),
- center: brand title and view tabs,
- right: recording badge, offline badge, install button, master
  start/stop-capture button, settings button, fullscreen button.

View behavior:

- `MULTI-VIEW` renders a fixed grid of visible panels.
- `SPECTRUM`, `WAVEFORM`, `SPECTROGRAM`, `PATTERNS`, and `SESSIONS` render a
  single full-height panel.
- Panel visibility settings affect only the multi-view grid.
- The `SESSIONS` view contains its own start/stop recording controls.
- The master header button starts/stops the whole audio engine. Stopping it
  finalizes and saves an open session first.

Notices:

- Recording badge shows live `REC <seconds>s` and jumps to the sessions view.
- Offline badge appears when `navigator.onLine` is false.
- Install button appears only when the browser fires
  `beforeinstallprompt`.
- Update banner appears when a new service worker is waiting.
- Session save toast has success/warning/error variants; non-error toasts
  auto-dismiss after 7 s; errors stay until dismissed and may offer RETRY.
- “Offline application shell ready” is logged once per mount when the service
  worker takes control.

---

## 9. Audio engine deep dive

The central module is `src/hooks/useAudioAnalyzer.ts`. It is the source of truth
for capture, metrics, events, baselines, and sessions. Most logic is held in
refs to avoid stale closures inside animation frames and async callbacks, with
React state mirrors for rendering.

### 9.1 Defaults

`DEFAULT_SETTINGS`:

```ts
{
  fftSize: 2048,
  smoothingTimeConstant: 0.8,
  eventSensitivity: 6,
  eventCooldownMs: 600,
  referenceLevelDb: 0,
}
```

`DEFAULT_METRICS` is a fully silent state: RMS/peak/Leq/noise floor at `-100`
dBFS, no dominant frequency, no peaks, zero spectral values, low/high ratio `1`,
no hum, zero drift, not clipping, signal health `silent`.

### 9.2 Capture setup (`src/lib/audio.ts`)

`getAudioInputDevices()` enumerates `audioinput` devices. Before permission,
labels may be blank; fallback labels are generated. Enumeration failures are
swallowed and retried after capture starts.

`openAudioStream(deviceId)` attempts constraints in this order:

1. exact device + raw DSP flags (EC/NS/AGC off),
2. exact device + browser defaults,
3. ideal device + raw DSP flags,
4. default input + raw DSP flags,
5. plain `{ audio: true }`.

Permission-denied and security errors abort immediately; other errors fall
through to the next constraint attempt. This is designed to tolerate Bluetooth
hands-free devices that reject processing flags and devices whose IDs rotated.

`setupAudio(deviceId, fftSize, smoothing)`:

- Verifies `navigator.mediaDevices.getUserMedia`.
- Opens the stream.
- Creates `AudioContext({ latencyHint: 'interactive' })`, resuming if suspended.
- Creates `MediaStreamAudioSourceNode` and `AnalyserNode`.
- Sets `fftSize`, clamped `smoothingTimeConstant` (0..0.95), `minDecibels = -100`,
  `maxDecibels = 0`.
- Connects source to analyser.
- On failure, stops tracks, closes context, and rethrows.

`reconfigureAnalyser` changes FFT size and smoothing on the live analyser
without tearing down the stream.

`isSessionAudioRecordingSupported()` checks `MediaRecorder` and
`MediaRecorder.isTypeSupported`.

`createSessionRecorder(stream)` chooses the first supported MIME type from:

- `audio/webm;codecs=opus`
- `audio/webm`
- `audio/ogg;codecs=opus`
- `audio/mp4`

It starts MediaRecorder with a 500 ms timeslice, collects chunks, and exposes an
idempotent `stopAndGetBlob()`. If the recorder is already inactive, stop resolves
immediately with the collected blob. Recorder errors reject with a readable
message.

`teardownAudio(nodes)` disconnects source and analyser, stops all stream tracks,
and closes the context. It is safe to call repeatedly.

`formatAudioError` maps common DOMExceptions to actionable messages:
permission denied, no hardware, device busy, overconstrained device, aborted
setup, security block, and fallback.

### 9.3 Graph and lifecycle

```text
MediaStream
  -> MediaStreamAudioSourceNode
  -> AnalyserNode
       -> analysis loop reads getFloatTimeDomainData / getFloatFrequencyData /
          getByteFrequencyData
       -> canvas components read the same analyser independently
```

### 9.4 Status state machine

`AudioConnectionStatus`:

```text
disconnected -> requesting -> connecting -> active <-> paused
                                                 |
                                                 +-> error
active/paused -> disconnected (stop)
```

Details:

- `start()` ignores calls while requesting/connecting.
- A monotonically increasing `startRequestIdRef` invalidates stale async starts.
- Starting while a graph exists finalizes an open session and tears the graph
  down before creating a new one.
- The AudioContext `onstatechange` maps browser-driven suspend/resume to
  paused/active.
- An unexpected context close is logged.
- The first audio track's `onended` triggers device-loss handling: finalize the
  open session, tear down, set status/error, reset detectors and metrics,
  refresh devices.
- Track `onmute` and `onunmute` are logged.
- `pause()` suspends the AudioContext and pauses MediaRecorder if recording.
  The session remains open and wall-clock duration continues.
- `resume()` resumes the context and recorder.
- `stop()` finalizes the session, tears down audio, resets detectors, clears the
  3 s Leq history, and resets metrics to defaults. It does **not** clear the
  event list or baselines.
- `selectDevice()` sets the device ID and, if capture is active/paused, finalizes
  any open session and restarts capture on the new device.
- `toggle()` stops when active/paused, otherwise starts.
- Unmount increments the request ID, cancels baseline calibration, clears nodes,
  finalizes an open session, and then tears down audio.

### 9.5 Analysis loop

The loop is a `requestAnimationFrame` loop that is only mounted while
`analyser` exists and `status === 'active'`. It gates expensive work to roughly
20 Hz:

```text
if (timestamp - lastMetricsUpdate > 50) { ...compute... }
```

Per update:

1. Ensure typed buffers match the current `analyser.fftSize`.
2. Read:
   - `getByteFrequencyData` into `Uint8Array`,
   - `getFloatFrequencyData` into `Float32Array` (dBFS),
   - `getFloatTimeDomainData` into `Float32Array`.
3. Compute time-domain RMS and sample peak.
4. Apply `referenceLevelDb` offset and clamp to `[-100, 0]`.
5. Maintain a 3-second history of RMS samples:
   - live `Leq` is energy-equivalent over the history,
   - live `noiseFloorDbfs` is the 10th percentile of the same 3-second history.
6. Build a 64-bin log-spaced spectral profile from the byte FFT data.
7. Compute profile drift if a baseline is selected.
8. Compute dominant frequency, top peaks, centroid, flatness, bandwidth,
   low/high ratio, stable hum, and signal health.
9. If a session is active:
   - add a sample to `SessionAccumulator`,
   - derive session min/max/Leq for display.
10. Publish a new `AcousticMetrics` object to React at ~20 Hz.
11. Run the heuristic event detector.
12. If a baseline exists and calibration is not running, run the ambient-change
    detector.
13. If calibrating, append RMS/centroid/profile samples (max 120).
14. If a session is active, append a timeline point every ~250 ms.

Important consequences:

- The loop stops while paused, so paused time is not represented in timeline
  samples, while session duration still includes paused time.
- Live Leq/noise floor are **3-second** values. Session summary Leq/noise floor
  are computed over the whole recording.
- The reference offset shifts RMS/peak and therefore Leq, noise floor, session
  summary, and event thresholds. It does not shift spectral dB values.

### 9.6 Metrics and exact definitions

`src/lib/dsp.ts` contains all pure math.

| Metric | Definition |
| --- | --- |
| `rmsDbfs` | `20*log10(RMS)` of the current time-domain buffer + reference offset, clamped `[-100, 0]` |
| `peakDbfs` | `20*log10(max(abs(sample)))` + reference offset, clamped `[-100, 0]` |
| `leqDbfs` | `10*log10(mean(10^(L_i/10)))` over the last 3 s of RMS samples |
| live `noiseFloorDbfs` | 10th percentile of the last 3 s of RMS samples |
| session `noiseFloorDbfs` | 10th percentile from the session histogram, reported at the lower 0.5 dB bin edge |
| `dominant` | strongest bin in 20 Hz–20 kHz (above -95 dB), parabolic sub-bin interpolation, note name + cents |
| `topPeaks` | up to 4 local maxima from 25 Hz–16 kHz above -85 dB, separated by at least `floor(binCount/64)` bins |
| `spectralCentroidHz` | amplitude-weighted mean frequency of the FFT frame |
| `spectralFlatness` | geometric mean / arithmetic mean of FFT amplitudes; 0 tonal, 1 noise-like |
| `spectralBandwidthHz` | amplitude-weighted standard deviation around the centroid |
| `lowHighRatio` | 20–500 Hz power divided by 2–16 kHz power; returns `1` for all silence, `10` if only low energy, clamps to 99 |
| `stableHumHz` | first of 50/60/80/100/120 Hz whose bin exceeds -60 dB and is at least 6 dB above its neighboring bins |
| `profileDrift` | mean absolute difference between current and baseline 64-bin byte profiles, scaled to 0–100 |
| `isClipping` / `signalHealth` | peak >= -0.3 clipping; peak >= -6 hot; RMS <= -65 silent; RMS <= -45 quiet; otherwise optimal |

Conversion helpers:

- `linearToDBFS(linear)`: silent below `1e-5`, clamps to `[-100, 0]`.
- `dbfsToLinear`: 0 at or below -100 dBFS.
- `byteToDBFS` / `dbfsToByte`: linear mapping of analyser bytes over
  `-100..0` dBFS.
- `frequencyToNote`: 12-TET MIDI conversion (`n = 12*log2(f/440)+69`), returns
  note name like `A4` and cents offset; below 16 Hz returns `--`.
- `clamp`, `percentile`, `computeEnergyLeq`, `computeProfileDrift` are shared
  helpers.

### 9.7 Sound-event detection

`SoundEventDetector.evaluateFrame()` is invoked on every analysis update. It is
deliberately heuristic.

Rolling baseline:

- Keeps up to 100 RMS values.
- Requires at least 5 frames.
- Uses the median of the history as the current baseline.

Transient detection:

- Fires when `currentRms - median > 28 - sensitivity*2.2` and current RMS > -45.
- Sensitivity 1–10 yields a threshold of ~25.8 dB down to ~6 dB.
- Cooldown is `eventCooldownMs`.
- Default result: `transient`, label “Transient impulse (heuristic)”,
  duration 120 ms, confidence 75.
- If the dominant frequency is 150–3500 Hz and flatness is between 0.15 and
  0.6: `speech-like`, confidence 55.
- Else if peak > -3 dBFS: label “High-impact transient”, confidence 85.

Sustained detection:

- Onset when current RMS > median + 8 and > -48.
- A sustained event is emitted after being continuously above onset for more
  than 1500 ms and after `cooldown * 2` since the last trigger.
- Tone if flatness < 0.15: label includes the dominant frequency and confidence
  70. Otherwise “Sustained ambient level”, confidence 60.
- Released when RMS <= median + 4 or RMS <= -52; this re-arms detection.

`SoundEvent` objects contain an ID, epoch timestamp, formatted time,
optional session-relative offset, type, label, peak dBFS, duration, confidence,
and optional dominant Hz.

`pushEvent`:

- Adds `timeOffsetSec` only when a session is active.
- Prepends to live `events`, capping the live list at 50.
- Appends to `sessionEventsRef` when a session is active; session event lists
  are not capped.

### 9.8 Baselines and ambient change

`startBaselineCalibration(roomName)`:

- Requires active capture.
- Refuses if already calibrating.
- Collects up to 120 analysis samples over 4 seconds.
- On completion:
  - ambient RMS = energy Leq of collected RMS samples,
  - noise floor = P10 of collected RMS samples,
  - centroid = arithmetic mean of collected centroids,
  - spectral profile = element-wise average of 64-bin byte profiles,
  - stores `sampleRate` and current `fftSize`,
  - sets it as current, resets the ambient detector, and saves to IndexedDB.
- If no samples arrived, it logs a warning and does not create a baseline.
- A storage failure still applies the baseline in memory and logs a warning.

`AmbientChangeDetector` defaults:

- onset above: level >= baseline + 6 dB **or** profile drift >= 15,
- onset below: level <= baseline - 6 dB,
- release: within 3 dB and drift < 9,
- hold: 2000 ms before alerting,
- cooldown: 30 s,
- one alert per direction until release.

An ambient event gets confidence 70 and a label showing direction, dB delta, and
hold duration. Baseline comparison uses the **selected** baseline only. Saved
baselines are loaded on mount; the newest saved baseline becomes current
automatically. Stored baselines can be selected or deleted. Deleting the current
baseline disables ambient monitoring.

Profile drift depends on FFT size and sample rate because the profile is built
from the current FFT bin layout. Baselines store those values, but drift
comparison does not rescale profiles; comparing across different FFT sizes or
sample rates is approximate at best.

### 9.9 Sessions

`startSessionRecording(name, recordAudio)`:

- Requires active capture and no other active session.
- Snapshots name, FFT size, active device label, and start time.
- Clears the session timeline and session event list.
- Starts `SessionAccumulator`.
- Resets event and ambient detectors.
- Optionally creates a `MediaRecorder`; if unsupported, it continues with
  metrics only and shows a warning.
- Resets session min/max/Leq display to silence.

While recording, the analysis loop:

- adds RMS, peak, dominant, centroid, and flatness to the accumulator,
- appends timeline points roughly every 250 ms,
- adds newly detected or manual events to the session event list,
- updates elapsed time roughly every 500 ms via an interval.

`finalizeSession()`:

- Returns `null` if no session is active.
- Coalesces concurrent finalization through `finalizingSessionRef`.
- Captures end time and wall-clock duration.
- Stops MediaRecorder if present and captures the blob; empty blobs are dropped
  with a warning; recorder errors also produce a warning while metrics save.
- Builds a `SavedSession` from the accumulator summary, timeline, events, device,
  sample rate, and FFT size.
- Saves to IndexedDB.
- On success:
  - emits a `roomtone:session-saved` window event,
  - shows a success or warning toast,
  - logs the save.
- On failure:
  - keeps the session in `lastFailedSessionRef`,
  - shows an error toast with RETRY,
  - logs the described storage error.
- Clears session refs/accumulator and resets the notice path regardless of save
  outcome. A failed session is retryable only in the current page lifetime.

Session duration is wall-clock `endedAt - startedAt`, rounded to 0.1 s. It
includes paused time. Timeline sampling stops while paused, so the final
timeline can end before the reported duration.

`stop()` finalizes an open session before tearing down. Switching devices
finalizes the current session before restarting capture. Unmount also attempts
finalization, but a browser tab close or reload is not guaranteed to let the
async IndexedDB write complete.

### 9.10 Accumulator and session summary

`SessionAccumulator` (`src/lib/session.ts`) tracks:

- sample count,
- min and max RMS,
- max sample peak,
- energy sum for Leq,
- dominant-frequency mean and count,
- centroid mean and count,
- flatness mean and count,
- a 0.5 dB histogram from -100 to 0 dBFS.

`getSummary()` returns:

- `minDbfs`: minimum RMS,
- `maxDbfs`: maximum RMS,
- `peakDbfs`: maximum sample peak,
- `avgDbfs`: deliberately equal to Leq,
- `leqDbfs`: whole-session energy Leq,
- `noiseFloorDbfs`: P10 from the histogram at the lower bin edge,
- `dominantHz`: mean dominant frequency across samples with a valid dominant,
- `spectralCentroidHz`: mean centroid,
- `spectralFlatness`: mean flatness,
- `sampleCount`.

Samples before `start()` and non-finite RMS/peak values are ignored. Invalid
centroid/flatness/dominant values do not corrupt mixes that do have data.

### 9.11 Reference offset

`referenceLevelDb` is a user-trim slider from -20 to +20 dB. It is added to RMS
and peak before clamping. It is **not** calibration. It affects:

- live RMS/peak/Leq/noise floor,
- signal health,
- event detector inputs,
- session summaries,
- baselines created while the offset is active.

It does not affect spectral dB values, centroid, flatness, hum detection, or
spectrogram colors. Changing the offset after creating a baseline makes
baseline-relative comparisons inconsistent.

---

## 10. UI components

### `Waveform.tsx`

- Canvas oscilloscope with DPR-aware resizing via `ResizeObserver`.
- Reads `analyser.getFloatTimeDomainData` each animation frame.
- Displays a time window equal to `fftSize / sampleRate` (e.g. 2048 / 48000 ≈
  42.7 ms).
- Scale modes: `AUTO`, `1x`, `2x`, `5x`. `AUTO` smooths a target gain toward
  0.85/peak, capped at 12x.
- Freeze captures one time-domain frame and stops live reads; clear resets it.
- Peak display updates at most every 100 ms.
- Hover tooltip shows window offset in ms and normalized sample amplitude.
- HUD shows peak, status, and the latest event label.
- In paused state the last frame remains visible; with no analyser it draws
  zeroes.

### `SpectrumAnalyzer.tsx`

- Canvas FFT renderer, DPR-aware, independent animation loop.
- Reads `getFloatFrequencyData` while active.
- Scale: log or linear.
- Focus ranges: full (20 Hz–Nyquist cap 20 kHz), bass (20–500 Hz), mid
  (300–4000 Hz), treble (3000–20000 Hz).
- Draws acoustic region shading, frequency grid/labels, dB grid at
  `DB_TICKS = [-12, -24, -36, -48, -60, -72, -84, -96]`.
- Live bars aggregate bins into roughly `width / 4dpr` bars using mean power,
  with a gold gradient and falling white peak caps.
- Optional AVG TRACE is a running per-bin energy average (not dB average).
- SNAPSHOT stores the current float FFT frame plus FFT size/sample rate and
  draws it as a dashed blue reference overlay; CLEAR SNAPSHOT removes it.
- Top peaks from `metrics.topPeaks` are tagged on the canvas.
- Hover tooltip shows frequency, dBFS, nearest note, and cent offset.
- HUD shows dominant frequency/note/magnitude, centroid, possible hum, status,
  and snapshot time.

### `Spectrogram.tsx`

- Maintains an offscreen canvas used as scroll history.
- Adds a new column every 100 ms while active and not frozen.
- Scroll distance = `width / (historySeconds * 10 columns/sec)`.
- Window choices: 30/60/120 s; changing the window clears history so labels stay
  honest.
- Frequency scale log or linear, using the same scale helpers as the spectrum.
- Maps dBFS to a black → bronze → gold → near-white palette.
- Draws frequency grid/labels over the waterfall.
- Freeze stops new columns; clear resets both layers.
- Resizing reallocates and clears the offscreen canvas.
- Legend shows -100 dBFS to 0 dBFS.

### `SoundMeter.tsx`

- Vertical RMS fill on a -80..0 dB scale (not -100..0).
- Peak cap line and P10 noise-floor marker positioned on the same scale.
- Signal-health badge (`SILENT`, `QUIET`, `OPTIMAL`, `HOT`, `CLIPPING`).
- Readouts: RMS, sample peak, 3 s Leq, live P10 noise floor.
- Session stats row shows recording-scoped min, Leq, max only while recording.
- 30 s sparkline: appends RMS on each metrics update, caps at 600 points,
  resets when not listening.
- Reference offset slider if a change callback is provided.
- Disclaimer clarifies dBFS, sample peak, 3 s Leq, P10, and lack of SPL
  calibration.

### `AcousticPatterns.tsx`

- Four gauges: centroid, flatness with category, bandwidth, low/high ratio.
- Flatness categories: <0.15 tone-like, <0.4 mixed tonal/noise-like, <0.75
  broadband, otherwise diffuse noise-like.
- Hum banner: “POSSIBLE STEADY HUM: n Hz” or no candidate.
- Baseline section:
  - room-name input,
  - CALIBRATE button (4 s),
  - current baseline details (ambient RMS, P10 noise floor, profile drift),
  - stored baseline selector when more than one exists,
  - delete current baseline,
  - current departure in dB and centroid delta,
  - departure threshold of 6 dB for display messaging.
- Event feed:
  - manual event label + MARK EVENT,
  - live event list newest first,
  - sensitivity and cooldown sliders,
  - clear button (also clears the session event list for an active recording).
- Event rows show session-relative time when available, type badge, label, peak,
  confidence, and dominant frequency.

### `SessionManager.tsx`

- Loads all sessions and storage estimate on mount and whenever
  `roomtone:session-saved` fires.
- Name input, START RECORDING SESSION / STOP RECORDING, and raw-audio checkbox
  (disabled when unsupported or recording).
- Session list newest first with name, date, duration, Leq, event count, storage
  badge, and actions: INSPECT, CSV, JSON, AUDIO (only if stored blob), RENAME,
  DEL.
- Inspector:
  - device, sample rate, FFT size,
  - start/end time and captured duration,
  - Leq, P10 noise floor, sample count,
  - timeline scrubber at 0.25 s steps,
  - nearest timeline point readout (RMS, peak, dominant),
  - event table.
- COMPARE opens a modal with Session A and B selectors, summary cards, and a
  delta line for Leq and centroid shift.
- Rename and delete use a focus-trapped modal. Rename saves a new record under
  the same ID; delete removes the record and any blob.
- `sessionEnd` uses `endedAt` when present, otherwise
  `createdAt + durationSeconds * 1000`.
- Effective duration for inspection is the max of stored duration, last timeline
  point, and 0.1 s.

### `AnalysisSettings.tsx`

- Modal drawer with focus trap.
- FFT resolution choices: 512, 1024, 2048, 4096. The type allows 256, but the UI
  does not expose it.
- FFT smoothing: 0.00–0.95 in 0.05 steps.
- Event sensitivity: 1–10.
- Event cooldown: 200–2000 ms in 100 ms steps. The patterns panel exposes
  200–1500 ms.
- Reference offset: -20..+20 dB.
- Multi-view panel visibility checkboxes for waveform, spectrum, spectrogram,
  meter, patterns, diagnostics.
- RESET TO DEFAULTS restores `DEFAULT_SETTINGS` and all panels visible.

### `DeviceSelector.tsx`

- Device `<select>` with refresh button.
- Icon heuristic: Bluetooth/headset/AirPods/earbud/buds/WH-/WF-/hands-free
  labels get a headphone icon; everything else gets a mic icon.
- Status pill with `ACTIVE`, `PAUSED`, `CONNECTING`, `REQUESTING MIC`, `ERROR`,
  or `STANDBY`.
- Shows sample rate while active.
- Pause/resume/stop quick controls.

### `MessagesLog.tsx`

- Newest-first diagnostic stream with consecutive duplicate collapsing and a
  `×n` badge.
- Error messages and “denied” are highlighted red; “active”/“connected” get a
  highlight style.
- Error banner with RETRY CONNECTION.
- Clear button.
- Scroll position resets to top as messages change.

### `ErrorBoundary.tsx`

- Catches render errors.
- Logs error and component stack.
- Shows recovery screen with error message, RELOAD, and TRY AGAIN.

### `Icon.tsx`

- Inline 24×24 SVG path set for every UI icon.
- Avoids platform-dependent emoji glyphs.

---

## 11. Persistence, migration, and exports

`src/lib/storage.ts` is the only IndexedDB layer.

### Database

```text
Database: roomtone_acoustic_db
Version:  2
Store:    sessions   keyPath: id   index: createdAt
Store:    baselines  keyPath: id   index: createdAt
```

- `openDatabase()` creates missing stores on upgrade. Version 2 adds the
  baselines store and preserves existing sessions.
- `database.onversionchange` closes the connection and clears the cached
  promise.
- Opening can fail when blocked by another tab; the error explains that other
  RoomTone tabs must be closed.
- `withDatabase()` retries once on `InvalidStateError` / `NotFoundError` (stale
  connection recovery).
- `closeDatabase()` closes and clears the cached connection.
- `isLocalStorageAvailable()` reports whether IndexedDB opens with at least one
  object store.
- `getStorageEstimate()` uses `navigator.storage.estimate()` when available.

### Session operations

- `saveSessionToDB(session)` performs `put` (insert or replace).
- `getAllSessions()` reads all, normalizes every record through
  `normalizeSavedSession`, and sorts newest first.
- `deleteSessionFromDB(id)` removes the record, including any embedded blob.
- `saveBaselineToDB`, `getAllBaselines` (newest first), and
  `deleteBaselineFromDB`.

### Normalization and migration

`normalizeSavedSession` repairs legacy or malformed data:

- missing ID → `legacy-session-<createdAt>`,
- blank name → “Untitled session”,
- missing metrics fields → fallback to `avgDbfs` or silence,
- missing `sampleCount` → timeline length,
- invalid timeline points dropped; valid points sorted by time offset,
- invalid events repaired with legacy IDs and safe defaults,
- duration derived from `endedAt` or the last timeline point when missing,
- `hasAudioRecording` derived from a non-empty Blob,
- sample rate defaults to 48000, FFT size to 2048.

Legacy sessions from database version 1 are normalized on read. There is no
separate migration function beyond the IndexedDB store creation.

### Error mapping

`describeStorageError` explains:

- quota exceeded,
- temporarily unavailable database,
- newer database version,
- blocked/permission-denied storage,
- unknown browser failure,
- fallback error message.

### Export formats

JSON (`exportSessionAsJSON`):

- strips `audioBlob`,
- adds `exportedAt`, `audioIncluded: false`, and an `audioNote`,
- downloads `<sanitized-name>-session.json`.

CSV (`exportSessionAsCSV` / `buildSessionCSV`):

- UTF-8 BOM, CRLF rows,
- header:
  `section,time_offset_sec,timestamp,rms_dbfs,peak_dbfs,dominant_hz,spectral_centroid_hz,noise_floor_dbfs,event_type,event_label,confidence`,
- one `summary` row, then `timeline` rows, then `event` rows,
- spreadsheet-formula mitigation: string cells that begin with optional
  whitespace followed by `=`, `+`, `-`, `@`, tab, or carriage return are
  prefixed with an apostrophe,
- quotes and separators are escaped.

Audio (`exportSessionAudio`):

- only available when a non-empty blob exists,
- extension chosen from MIME: `.ogg`, `.m4a`, or `.webm` default,
- downloads `<sanitized-name>-<ISO-ish timestamp>.<ext>`.

Filenames:

- control characters replaced,
- `<>:"/\|?*` replaced with `-`,
- whitespace collapsed,
- truncated to 80 characters,
- fallback `roomtone-session`.

Raw audio is **not** included in JSON or CSV. It stays in IndexedDB until the
session is deleted or site data is cleared.

---

## 12. PWA, offline, and security

### Manifest

`public/manifest.json`:

- name “RoomTone — Acoustic Room Analyzer”, short name “RoomTone”,
- `id`, `start_url`, and `scope` all root `/`,
- `display: standalone`,
- theme/background `#070709`,
- icons 192, 512, maskable 512, and SVG.

### Service worker template

`public/sw.js` contains placeholders:

```js
const CACHE_NAME = `roomtone-shell-__BUILD_HASH__`
const PRECACHE_ASSETS = __PRECACHE_ASSETS__
```

Install:

- opens the cache,
- `addAll` of precache assets,
- calls `skipWaiting()` only when there is no active worker.

Activate:

- deletes old caches with the `roomtone-shell-` prefix,
- calls `clients.claim()`.

Message:

- `SKIP_WAITING` triggers `self.skipWaiting()`.

Fetch:

- only GET, same-origin, not `/sw.js`, no `Range` requests,
- navigations are network-first with fallback to cached request,
  `/index.html`, `/`, then a 503 offline HTML page; successful navigations are
  cached and update `/index.html`,
- other same-origin assets are cache-first with a background revalidation fetch,
- failed uncached requests return an empty 503.

The runtime cache write helper ignores non-200, non-basic, and certain
`only-if-cached` responses. Cache write failures never break online operation.

### Build-time caching

`vite.config.ts` → `serviceWorkerManifest` runs on `closeBundle`:

- reads `dist/index.html`,
- extracts hashed `/assets/*.js` and `/assets/*.css` files,
- reads static precache files from `dist/`,
- hashes index HTML, service-worker template, asset names, and static assets,
- takes the first 12 hex chars of SHA-256 as the build hash,
- replaces both SW placeholders and writes `dist/sw.js`.

Static precache list:

```text
/, /index.html, /manifest.json, /favicon.svg,
/icon-192.png, /icon-512.png, /icon-maskable-512.png, /apple-touch-icon.png
```

The build fails if no hashed JS/CSS assets are found.

### PWA hook

`usePwaStatus`:

- tracks online/offline via events,
- captures `beforeinstallprompt` and exposes `install()`,
- tracks `appinstalled` and standalone display mode,
- registers `/sw.js` only in production,
- marks update available when a waiting worker exists or a new worker installs
  while a controller exists,
- polls `registration.update()` hourly,
- on `controllerchange`, marks offline-ready and reloads only if an update was
  requested through the app,
- `applyUpdate()` posts `SKIP_WAITING` to the waiting worker, or reloads if none,
- exposes `isSupported`, `isOnline`, `isOfflineReady`, `isInstalled`,
  `canInstall`, `updateAvailable`.

The update is manual. Nothing in the UI disables the update button during an
active recording, so pressing it while recording risks a reload before the
async session finalization completes.

### Content Security Policy

The build plugin adds this meta CSP to `dist/index.html`:

```text
default-src 'self';
script-src 'self';
style-src 'self' 'unsafe-inline';
img-src 'self' data: blob:;
media-src 'self' blob:;
connect-src 'self';
font-src 'self';
manifest-src 'self';
worker-src 'self';
object-src 'none';
base-uri 'self';
form-action 'self'
```

The dev server does not receive this CSP. Inline styles are allowed because the
React UI uses inline `style` attributes. There are no remote connections in
application code.

### Privacy

- No fetch/XHR to external services in `src/`.
- No telemetry, analytics, or cloud storage.
- Microphone data is processed locally.
- IndexedDB is browser-local and evictable.
- Users should export important sessions rather than treat IndexedDB as an
  archive.

---

## 13. Styling, layout, and accessibility

### Visual system

Palette:

- obsidian base `#070709`,
- gold `#D4AF37`,
- warm bronze `#8C6F1E` / `#594411`,
- highlight `#FFF5C2`,
- muted amber text `#E2CA76`,
- red error `#FF4B4B` / `#FF7B72`,
- warning amber `#FFAA00`,
- update blue `#78B4FF` / `#C9DDFF`,
- ambient event purple `#C58BFF`.

Typography:

- UI: `Bahnschrift, system-ui, sans-serif`.
- Numeric readouts: `Consolas, monospace` with tabular figures via
  `.audio-readout`.

Global CSS (`src/index.css`):

- reset margins/padding and `box-sizing`,
- fixed 100dvh app shell,
- dark background with gold text,
- thin custom gold scrollbars in Firefox and WebKit,
- user selection disabled for buttons, selects, labels, nav, and canvas,
- selection enabled for inputs, textareas, readouts, log lines, and tooltips.

### Layout

Desktop multi-view grid:

```text
columns: minmax(0,1fr) minmax(0,1fr) minmax(240px,300px)
rows:    minmax(0,1.1fr) minmax(0,1fr) minmax(0,0.7fr)

row 1: waveform | spectrum | meter (spans rows 1-2)
row 2: spectrogram | patterns | meter
row 3: diagnostics (spans columns 1-2)
```

All panels are flex columns with internal scrolling. The page itself does not
scroll on desktop; panels and dedicated views scroll internally.

Breakpoints:

- 1440 px: third column 220–280 px.
- 1366 px: third column 210–270 px; patterns become 2 columns.
- 1280 px: third column 200–260 px; patterns 2 columns.
- 960 px: header wraps; nav moves to its own row; multi-view becomes one
  column; every cell gets min-height 240 px; patterns and sessions become one
  column.
- 700 px: header controls stack; device select full width; nav scrolls
  horizontally; action buttons wrap; cells get taller min-heights; comparison
  and sessions grids become one column.
- 390 px: tighter padding/gaps; gauges and event controls become one column;
  baseline metrics wrap.

### Dialog and focus behavior

`useDialogFocus<T>(isOpen, onClose)`:

- focuses `[data-autofocus]`, else the first focusable child, else the container,
- traps Tab/Shift+Tab within the dialog,
- closes on Escape,
- restores focus to the previously active element if it is still connected.

Used by the settings drawer, session rename/delete dialog, and comparison modal.
Overlays close on backdrop click, but clicks inside the modal are stopped.

### Accessibility features present

- semantic buttons, labels, inputs, selects, nav,
- ARIA labels on canvases and icon-only controls,
- `role="status"` and `aria-live` for status and notices,
- `role="log"` and `aria-live` on diagnostics,
- `aria-pressed` on toggles,
- visible `:focus-visible` outline,
- reduced-motion media query,
- keyboard-accessible range sliders and selects.

Known accessibility gaps:

- The UI is dense and dark; WCAG 2.2 AA is a practical aspiration but not a
  certified claim.
- Canvas tooltips are mouse-only.
- Focus is trapped but background content is not explicitly marked `inert` or
  `aria-hidden`.
- Physical screen-reader and mobile assistive-technology verification has not
  been recorded.
- Very small 8–10 px labels may be difficult on some displays.

---

## 14. Tests

### Vitest unit tests

Config: `vite.config.ts` → `test.include: ['src/**/*.test.ts']`.

Files and coverage:

- `src/lib/dsp.test.ts`:
  - dB/linear/byte conversions and clamps,
  - RMS, peak, signal health,
  - dominant frequency and parabolic interpolation,
  - top peaks and separation,
  - note conversion,
  - centroid, flatness, low/high ratio, profile drift,
  - energy Leq and percentile,
  - transient detection and cooldown,
  - sustained detection and rearm,
  - detector reset,
  - ambient change hysteresis and rearm,
  - clamp.
- `src/lib/session.test.ts`:
  - accumulator start/normalization,
  - energy Leq, peak, floor, spectral means,
  - invalid sample handling,
  - reset,
  - ID uniqueness,
  - newest-first sorting without mutation,
  - duration math,
  - legacy/corrupt session normalization,
  - valid blob preservation.
- `src/lib/storage.test.ts`:
  - legacy v1 database creation,
  - v1→v2 upgrade and normalization,
  - save/replace/sort sessions,
  - delete isolation,
  - malformed write failure,
  - baseline save/order/delete,
  - storage error messages,
  - byte formatting and audio extensions,
  - CSV formula injection and escaping.
- `src/lib/analysisBuffers.test.ts`:
  - typed buffer allocation,
  - reuse/resize behavior,
  - minimum FFT size clamp,
  - log-spaced spectral profile,
  - input immutability.

Current verified status at document time:

```text
npm test          -> 4 files, 42 tests passed
npm run lint      -> clean
npm run build     -> passed (37 modules transformed)
npm run test:e2e  -> 8 Playwright tests passed
```

### Playwright E2E

Config:

- test directory `tests/e2e`,
- one worker, not fully parallel,
- 45 s test timeout, 10 s expectation timeout,
- Chrome channel, headless,
- microphone permission granted,
- fake media stream and fake UI flags,
- web server: `npm run preview -- --host 127.0.0.1 --port 4173`,
- reuses an existing server if present.

Scenarios (`tests/e2e/app.spec.ts`):

1. start capture, pause, resume, change FFT size while active.
2. record a session, verify recording badge, stop, save, JSON export content,
   reload persistence, rename, cancel delete, confirm delete.
3. opt-in raw audio recording, audio download is non-empty, JSON excludes
   `audioBlob` and reports `audioIncluded: false`.
4. master STOP CAPTURE saves the active session.
5. simulated audio track disconnect shows ERROR and the device-disconnected
   message.
6. simulated microphone permission denial shows the actionable error.
7. service worker installs, hashed JS/CSS and `index.html` are cached, offline
   reload still shows the shell.
8. responsive overflow checks at 390, 768, 1280, and 1440 px in active state,
   plus sessions view at 390 px.

Each test also asserts no uncaught page errors.

Not covered by automation:

- real microphone accuracy,
- dB SPL calibration,
- hardware hot-swap on physical devices,
- installed-PWA lifecycle on iOS,
- screen readers,
- cache replacement across two real deployments,
- service-worker behavior during an actual update in a live recording.

---

## 15. Build and deployment

### Build pipeline

`npm run build` runs:

1. `tsc -b` (project references: app + Vite config),
2. `vite build`.

During Vite build:

- React plugin compiles TSX,
- `productionCsp` injects the CSP meta tag into `dist/index.html`,
- `serviceWorkerManifest` runs after bundling and writes the final
  `dist/sw.js` with a content-derived hash and precache list.

### Deployment assumptions

- Deploy at the domain root (`/`).
- Serve `sw.js`, `manifest.json`, icons, and hashed assets from that root.
- HTTPS is required for microphone capture and service workers outside
  localhost.
- The manifest and service worker are root-scoped; moving to a subpath requires
  reconfiguring both and `usePwaStatus` registration.
- `dist/` is gitignored.

### Offline operation

1. Load the production site online once.
2. Let the service worker install.
3. Reload once online so the controller takes over.
4. The shell and hashed assets are then available offline.
5. On a new deployment, the browser detects the changed service worker and the
   app shows UPDATE AND RELOAD.

If registration or cache installation fails, the app still works online; offline
availability depends on whatever cache already exists.

---

## 16. Sharp edges, confirmed limitations, and risks

These are behaviors to know before modifying the app.

### Measurement limitations

1. **No SPL calibration.** All levels are dBFS. The reference offset is an
   arbitrary trim, not a calibrated sensitivity.
2. **Sample peak is not true peak.** It is the maximum absolute sample in the
   current analyser buffer, not an oversampled or inter-sample peak.
3. **Live P10 vs session P10 differ.** Live noise floor uses the last 3 s; session
   summary uses a 0.5 dB histogram over the whole recording and reports the
   lower bin edge.
4. **`avgDbfs` equals Leq.** It is not an arithmetic average of dB values.
5. **Spectral metrics use FFT amplitude conventions.** Centroid, bandwidth, and
   flatness use amplitude magnitudes (`10^(dB/20)`); low/high ratio uses power
   (`10^(dB/10)`).
6. **Dominant/top-peak estimates are FFT-resolution limited.** Parabolic
   interpolation improves but does not remove bin spacing limits.
7. **Event labels are heuristics.** They must not be presented as source
   identification or fault diagnosis.
8. **OS/browser processing may alter input.** Raw DSP flags are requests, not
   guarantees. Bluetooth hands-free devices can force mono/low-rate processing.

### Baseline and settings issues

9. **Reference offset affects baselines.** Changing it after calibration makes
   ambient deltas inconsistent. Spectral baseline fields are unaffected by
   offset, so drift mixes offset-adjusted level with unshifted spectrum.
10. **Profile drift is coupled to FFT size and sample rate.** The baseline stores
    both, but comparison does not resample profiles.
11. **Settings are not persisted.** Reloading resets FFT size, smoothing,
    sensitivity, cooldown, reference offset, and panel visibility.
12. **Panel visibility and view mode are not persisted.** Reload returns to
    multi-view with all panels visible.
13. **Baseline calibration requires active capture.** It cannot run while
    paused. It samples only the analysis loop’s ~20 Hz updates, up to 120.

### Session behavior issues

14. **Paused time counts toward duration but not timeline.** Duration is
    wall-clock; timeline stops while paused. A session’s last timeline point can
    be earlier than its duration.
15. **Timeline and session event memory are unbounded.** Timeline samples at
    ~4 Hz and session events accumulate for the entire session. Very long
    recordings can grow memory and IndexedDB usage.
16. **Live events are capped at 50; session events are not.** The patterns panel
    may show only the latest 50 live events, while the saved session can contain
    more.
17. **Clearing events during a recording also clears already-collected session
    events.** `clearEvents()` resets both the live list and
    `sessionEventsRef`, but not the timeline.
18. **Failed session saves are only retryable in the current page lifetime.**
    `lastFailedSessionRef` is memory-only. Reloading loses the retry path.
19. **Tab close/reload during recording is not a guaranteed save.** Unmount
    attempts finalization, but the browser may terminate before IndexedDB
    writes complete.
20. **Stopping capture saves the session.** There is no “discard recording”
    action.
21. **Device switching finalizes the session.** Selecting a new device while
    recording saves the current session and starts a new graph; it does not
    continue the same session across devices.
22. **Raw audio recording is opt-in per session.** The checkbox resets on
    reload and is disabled when MediaRecorder is unsupported.
23. **PWA update can be applied mid-recording.** The UI does not block it.
    Reloading may interrupt the async finalize/save path.

### Technical/behavioral risks

24. **Three independent `requestAnimationFrame` loops run continuously**
    (`Waveform`, `SpectrumAnalyzer`, `Spectrogram`) even when not listening.
    They are cheap when idle but still consume frames.
25. **React state is updated at ~20 Hz with full metric objects.** This causes
    frequent React renders while active.
26. **Analyser data is read multiple times per frame by different consumers.**
    Each component requests its own data; there is no shared per-frame snapshot.
27. **`strict` TypeScript is off.** Type safety is moderate, and runtime
    normalization is relied on for persisted data.
28. **Service worker is root-scoped and assumes root deployment.** Subpath
    deployments break offline/install behavior unless reconfigured.
29. **No session import.** Exported JSON cannot be re-imported by the app.
30. **No session editing beyond rename.** Timeline/events/summary are immutable
    after save.
31. **No user accounts or sync.** Browser storage is the only persistence.
32. **No dedicated pause/resume for a session independent of capture.** Pausing
    capture pauses the recorder and analysis; session stays open.
33. **Fullscreen is best-effort.** Missing API logs a message instead of failing
    hard.
34. **Bluetooth detection is label-based.** It is a regex over device names, not
    a device-class inspection.
35. **Device enumeration before permission may return blank labels.** The app
    refreshes after capture starts.
36. **Notification toast errors persist; non-errors auto-dismiss.** This is
    intentional but can leave a fixed toast on screen.
37. **Dev StrictMode can double-invoke mount effects.** Logs may appear twice in
    development; this does not reflect production behavior.
38. **`ROOMTONE_PROJECT_AUDIT.md` and `ROOMTONE_RELEASE_REPORT.md` are referenced
    but missing.** Do not treat README’s links as valid local files.

---

## 17. Where to change what

| Goal | Primary files |
| --- | --- |
| Add a new measurement | `src/lib/dsp.ts`, `src/types/audio.ts` (`AcousticMetrics`), `useAudioAnalyzer` analysis loop, relevant display component |
| Change event heuristics | `src/lib/dsp.ts` (`SoundEventDetector`, `AmbientChangeDetector`) |
| Change FFT/analyser setup | `src/lib/audio.ts`, `useAudioAnalyzer`, `AnalysisSettings.tsx` |
| Add a view | `src/types/audio.ts` (`ViewMode`), `App.tsx` tabs and render branch, new component, CSS |
| Change session fields | `src/types/audio.ts`, `useAudioAnalyzer.finalizeSession`, `session.ts`, `storage.ts` normalization, `SessionManager.tsx` |
| Change IndexedDB schema | `src/lib/storage.ts`, normalization in `session.ts`, storage tests |
| Change exports | `src/lib/storage.ts` (`buildSessionCSV`, JSON/audio export) and tests |
| Change PWA/offline behavior | `public/sw.js`, `vite.config.ts`, `src/hooks/usePwaStatus.ts`, `public/manifest.json` |
| Change visual theme/layout | `src/App.css`, `src/index.css` |
| Change dialog behavior | `src/hooks/useDialogFocus.ts` |
| Change icons | `src/components/Icon.tsx` |
| Change test coverage | `src/lib/*.test.ts`, `tests/e2e/app.spec.ts` |

---

## 18. Data model appendix

### `AudioSettings`

```ts
{
  fftSize: 256 | 512 | 1024 | 2048 | 4096
  smoothingTimeConstant: number
  eventSensitivity: number        // 1..10
  eventCooldownMs: number
  referenceLevelDb: number        // user trim, not calibration
}
```

### `AcousticMetrics`

Contains live RMS, peak, Leq, live noise floor, session min/max/Leq, dominant
frequency info, top peaks, centroid, flatness, bandwidth, low/high ratio, stable
hum, profile drift, clipping flag, and signal health.

### `SoundEvent`

```ts
{
  id: string
  timestamp: number               // epoch ms
  timeOffsetSec?: number          // session-relative
  timestampFormatted: string
  type: 'transient' | 'sustained' | 'periodic' | 'speech-like' |
        'ambient-change' | 'manual'
  label: string
  peakDbfs: number
  durationMs: number
  confidence: number              // 0..100
  dominantHz?: number
}
```

Note: `periodic` exists in the type but is not currently emitted by the
detector.

### `RoomBaseline`

```ts
{
  id: string
  createdAt: number
  roomName: string
  ambientRmsDbfs: number
  noiseFloorDbfs: number
  spectralCentroidHz: number
  spectralProfile: number[]       // 64 byte-scaled bins, 0..255
  sampleRate?: number
  fftSize?: number
}
```

### `SavedSession`

```ts
{
  id: string
  name: string
  createdAt: number
  endedAt?: number
  durationSeconds: number
  deviceLabel: string
  sampleRate: number
  fftSize: number
  metricsSummary: SessionSummary
  timeline: SessionTimelinePoint[]
  events: SoundEvent[]
  hasAudioRecording: boolean
  audioMimeType?: string
  audioBlob?: Blob               // stored in IndexedDB, excluded from JSON/CSV
}
```

### `SessionTimelinePoint`

```ts
{
  timeOffsetSec: number
  rmsDbfs: number
  peakDbfs: number
  dominantHz: number
  spectralCentroidHz?: number
  noiseFloorDbfs?: number
}
```

### `SessionSummary`

```ts
{
  minDbfs: number
  maxDbfs: number
  peakDbfs: number
  avgDbfs: number                // equal to leqDbfs
  leqDbfs: number
  noiseFloorDbfs: number
  dominantHz: number
  spectralCentroidHz: number
  spectralFlatness: number
  sampleCount: number
}
```

---

## 19. Glossary

- **AnalyserNode**: Web Audio node providing FFT and time-domain data.
- **dBFS**: Decibels relative to digital full scale; 0 dBFS is maximum digital
  amplitude.
- **dB SPL**: Sound pressure level in air; RoomTone does not measure this.
- **FFT size**: Number of samples per analysis window; determines bin count and
  frequency resolution.
- **Bin**: One FFT frequency cell.
- **RMS**: Root mean square amplitude.
- **Peak**: Largest absolute sample in the current buffer.
- **Leq**: Energy-equivalent continuous level.
- **P10**: 10th percentile; used as a noise-floor estimate.
- **Spectral centroid**: Amplitude-weighted mean frequency; perceived brightness.
- **Spectral flatness**: Tonal-vs-noise measure.
- **Profile drift**: Mean byte-profile difference from a stored baseline.
- **Baseline**: A captured ambient snapshot used for comparison.
- **Session**: A timed recording of metrics, timeline, events, and optional raw
  audio.
- **Precache**: Assets fetched and stored by the service worker during install.
- **CSP**: Content Security Policy restricting resource loading.
- **SW**: Service worker.

---

## 20. Final orientation summary

If you only remember five things:

1. `useAudioAnalyzer.ts` is the brain; `dsp.ts` is the math; `audio.ts` is the
   hardware graph; `storage.ts` is persistence; `App.tsx` is composition.
2. Audio data is pulled independently by the hook and by each canvas component
   from one shared `AnalyserNode`.
3. All levels are relative dBFS and all event labels are heuristics.
4. Sessions are saved to IndexedDB on stop/device-switch/unmount, and raw audio
   is optional and never included in JSON/CSV.
5. The production build injects CSP and a hashed service-worker precache;
   offline/PWA behavior is only active in production builds.
