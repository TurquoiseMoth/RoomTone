# RoomTone

RoomTone is a local, offline-capable acoustic room analyzer. It turns microphone input into a live oscilloscope, FFT spectrum, spectrogram, sound meter, event log, and saved acoustic sessions. All analysis runs in the browser; no audio or measurements are sent to a server.

## Requirements

- Node.js 22 or newer (verified with Node 24.18.0 and npm 11.16.0)
- A modern browser with `getUserMedia` and the Web Audio API
- A microphone, or Chromium's fake media device for automated tests

## Commands

```bash
npm install
npm run dev       # development server
npm run build     # type-check and production build
npm run preview   # serve the production build
npm run lint      # ESLint
npm test          # Vitest unit tests
npm run test:e2e  # production build + Playwright browser tests
npm run test:watch
```

`npm run test:e2e` uses the locally installed Google Chrome channel (`playwright.config.ts`) with fake microphone devices. It does not download Playwright browsers.

## What the app does

- **Live analysis:** waveform, frequency spectrum, spectrogram, RMS/peak meter, clipping indication, and a level history sparkline.
- **Measurements:** RMS, sample peak, energy Leq, P10 noise floor, dominant frequency, spectral centroid, spectral flatness, and low/high energy ratios.
- **Events and patterns:** transient, sustained, periodic, speech-like, manual, and ambient-change event heuristics; saved baseline comparison and profile drift.
- **Sessions:** timed recordings with a timeline, recording-scoped statistics, detected events, rename/delete, JSON/CSV export, optional raw WebM audio, timeline inspection, and two-session comparison.
- **Hardware handling:** input selection, rescan, pause/resume, error recovery, and unexpected track-disconnect handling.
- **PWA:** installable standalone shell, build-generated offline precache, strict production Content-Security-Policy, offline reload after one successful online load, and an explicit update-and-reload prompt that does not interrupt an active recording automatically.

## Measurement definitions and limitations

RoomTone reports **dBFS** (decibels relative to digital full scale), not calibrated **dB SPL**. There is no reference microphone calibration or acoustic sensitivity setting. Values are useful for relative comparisons on the same input chain, but they are not sound-pressure-level measurements and must not be used for legal, occupational, or hearing-safety compliance.

- **RMS** is the root mean square level of the analysed time-domain buffer.
- **Sample peak** is the largest absolute sample in that buffer. It is not true peak, inter-sample peak, or a peak hold over all time.
- **Leq** is energy-equivalent level computed from accumulated `10^(dBFS/10)` energy, not an arithmetic average of decibels.
- **P10 noise floor** is the 10th-percentile level from a session histogram, reported at the lower edge of its bin. It is an estimate, not a standards-compliant noise measurement.
- **Dominant frequency**, **spectral centroid**, **flatness**, and **low/high ratio** are derived from the current FFT frame. They are descriptive signal features, not source identification.
- The spectrum uses the analyser's byte magnitude data mapped across its configured `-100..0 dBFS` range. High-resolution frequency estimates are approximate because they are limited by FFT bin spacing.
- **Event detection is heuristic.** Transient, sustained, periodic, speech-like, and ambient-change labels are pattern indicators. They do not prove the physical cause of a sound and must not be used for electrical, mechanical, or safety diagnosis.
- Browser or operating-system audio processing (automatic gain control, noise suppression, echo cancellation) may alter the signal even when RoomTone requests raw processing. Default input routing and device labels also vary by browser and OS.

## Privacy and storage

- Microphone analysis is local. RoomTone makes no remote API, telemetry, analytics, or cloud-storage requests.
- Sessions and baselines are stored in IndexedDB under the legacy database name `roomtone_acoustic_db`. Database version 2 adds the baselines store and migrates existing sessions.
- Raw audio recording is **off by default** and must be enabled for each session. When enabled, the WebM audio blob is stored locally in IndexedDB and is included only in the audio export, not the JSON or CSV export.
- Session JSON contains measurements, timeline points, and events. CSV export prefixes spreadsheet-formula characters to reduce CSV injection risk and includes a UTF-8 BOM.
- Deleting a session removes its stored record and any stored audio blob from IndexedDB. Clearing site data removes everything.
- Session export, storage quotas, and browser eviction policies are controlled by the browser. Export important sessions rather than treating IndexedDB as a permanent archive.

## Offline installation and updates

The production service worker is assembled after each build. A Vite plugin reads the actual hashed JavaScript/CSS filenames from `dist/index.html`, injects them into `dist/sw.js`, and derives the cache name from the build content. The root-path deployment assumption (`/`) is used by the manifest and service worker.

1. Load the app online once and allow the service worker to install.
2. Use the browser install control (or RoomTone's **INSTALL** button when offered) to install it.
3. After installation, the app can be reloaded offline.

When a new production build is deployed, the browser detects the changed service worker and RoomTone shows **UPDATE AND RELOAD**. The update is not applied automatically during an active recording. If installation or update registration fails, the app continues online and logs the failure; offline availability then depends on the existing cache.

Offline troubleshooting:

- Confirm the first successful load happened over the production build or `npm run preview`, not the development server. The service worker is registered only in production.
- Reload once while online so the generated precache manifest can install.
- Check browser site settings for blocked service workers or cleared storage.
- If a deployment moved to a subpath, the root-scoped manifest and service worker must be reconfigured.

## Browser support

- Current Chromium-based browsers are the primary tested target.
- Firefox and Safari support the core Web Audio analysis, but raw audio recording (MediaRecorder) and PWA installation behavior vary.
- iOS/iPadOS standalone PWA behavior, installed-app lifetime, audio route changes, and storage eviction require real-device verification.
- Microphone capture requires a secure context (`https://` or `localhost`).
- Screen-reader announcements, touch ergonomics, and real hardware hot-swapping have not been verified on physical assistive technology or mobile devices.

## Testing

Unit tests cover DSP conversions and mappings, RMS/peak, FFT behavior, Leq and percentiles, event onset/rearming, ambient changes, recording-scoped aggregation, normalization, storage migration, CSV safety, and export helpers.

Playwright tests run against the production build with Chrome's fake microphone and cover:

- start, pause, resume, and FFT changes during active capture
- session recording, opt-in raw-audio export, master-stop saving, persistence, JSON/CSV/audio export, rename, and delete
- simulated microphone permission denial and input-track disconnect
- offline shell and hashed-asset loading after service-worker installation
- mobile, tablet, and desktop overflow checks in the active state

The fake microphone is not acoustic ground truth. Real microphone accuracy, dB SPL calibration, hardware hot-swap behavior, installed-PWA lifecycle, cache replacement across a real deployment, screen readers, and iOS PWA behavior remain outside automated coverage.

## Architecture

```text
src/
  App.tsx                     view routing, header, notices, panels
  components/
    Waveform.tsx              oscilloscope canvas
    SpectrumAnalyzer.tsx      FFT spectrum, axes, labels
    Spectrogram.tsx           scrolling waterfall canvas
    SoundMeter.tsx            RMS/peak meter and history
    AcousticPatterns.tsx      baselines, drift, manual events
    SessionManager.tsx        sessions, inspection, comparison, dialogs
    AnalysisSettings.tsx      FFT/display settings dialog
    DeviceSelector.tsx        input picker and capture controls
    MessagesLog.tsx           timestamped diagnostics
    ErrorBoundary.tsx         rendering-failure recovery
  hooks/
    useAudioAnalyzer.ts       capture/session/baseline lifecycle
    usePwaStatus.ts           install, offline, update flow
    useDialogFocus.ts         focus trap, Escape, focus restoration
  lib/
    audio.ts                  getUserMedia, audio graph, recorder, teardown
    dsp.ts                    conversions, FFT metrics, event detectors
    session.ts                aggregation, normalization, sorting
    analysisBuffers.ts        reusable FFT buffers and profiles
    storage.ts                IndexedDB, migration, JSON/CSV/audio export
    scales.ts                 frequency-axis helpers
  types/audio.ts              shared domain types
public/
  sw.js                       runtime cache/update handlers + build placeholders
  manifest.json               install metadata
  *.png, *.svg                local icons
```

Audio flows from `getUserMedia` to an `AudioContext` source and `AnalyserNode`, then into the analyser loop. The loop derives metrics, drives canvas visualizers, and optionally feeds the session accumulator, timeline, event detectors, and recorder. `teardownAudio` stops tracks, disconnects nodes, and closes the context; recording and baseline timers are finalized before teardown.

## Known limitations

- No dB SPL calibration, reference signal, or certified sound-level-meter mode.
- Event labels are heuristics and are not sound-source identification or fault diagnosis.
- Real-device microphone accuracy, hot-swap, screen-reader behavior, installed PWA behavior, and iOS PWA behavior were not verified in this environment.
- Cache replacement across two real deployments is implemented and build-hash based, but not exercised end-to-end by an automated browser test.
- The visual design remains intentionally dense and technical; WCAG 2.2 AA is a practical target, not a certified conformance claim.

See `ROOMTONE_RELEASE_REPORT.md` for the verification record and `ROOMTONE_PROJECT_AUDIT.md` for the original requirements baseline.
