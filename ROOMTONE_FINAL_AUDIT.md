# RoomTone — Final Codebase & Architecture Audit

> **Status:** Completed  
> **Audited by:** Senior Frontend & DSP Systems Engineering  
> **Repository:** RoomTone Acoustic Room Analyzer  
> **Evaluation Date:** 2026-10-29  

---

## 1. Executive Summary

RoomTone is a local-first acoustic analyzer built using React 19, TypeScript, Vite, Web Audio API, Canvas 2D, and IndexedDB. It computes real-time oscilloscope waveforms, FFT spectrum traces, rolling spectrograms, sound level metering (RMS, peak, 3s Leq, P10 noise floor), psychoacoustic metrics, heuristic event classification, calibrated room baselines, and timed recording sessions.

This final audit documents the confirmed defects, design hazards, and structural gaps identified in the original codebase, along with the concrete engineering solutions implemented to resolve them.

All signal-processing and persistence routines were audited across edge cases (silence, NaN/Infinity, sample rate changes, FFT boundary shifts, device disconnection, storage interruptions, and offline operation).

---

## 2. Confirmed Defects and Implemented Fixes

### 2.1 Audio Engine Lifecycle & Hardware Handling

- **Issue: Abandoned Streams and Uncleaned Audio Contexts on Error or Device Change**  
  *Defect:* When switching devices or failing during recorder initialization, the previous stream tracks were not consistently stopped or could linger if an async setup threw an exception, leaving microphone indicator LEDs active in the OS.  
  *Fix:* Centralized graph teardown in `src/lib/audio.ts` (`teardownAudio`) ensures all tracks on the active stream are stopped, `disconnect()` is invoked on nodes, and `audioContext.close()` is awaited. Monotonically increasing `startRequestIdRef` prevents stale async completions from overwriting newer active states.

- **Issue: Device Disconnection Abruptly Freezing Metrics Without Clean Teardown**  
  *Defect:* When an audio input track fired `onended` (e.g. unplugged USB microphone or Bluetooth disconnection), the engine remained partially in `active` state or threw unhandled errors on subsequent buffer reads.  
  *Fix:* Bound `track.onended` listener in `src/hooks/useAudioAnalyzer.ts`. Disconnection cleanly finalizes any active recording session, resets event and ambient detectors, logs an actionable diagnostic error, transitions status to `'error'`, and refreshes the enumerated device list.

- **Issue: Service Worker Update Prematurely Reloading During Active Recording**  
  *Defect:* Clicking the PWA update banner mid-session would invoke `skipWaiting` and immediately trigger a page reload, aborting in-flight MediaRecorder blobs and failing IndexedDB transactions.  
  *Fix:* In `src/App.tsx`, PWA updates are conditionally gated by `canApplyPwaUpdate = !isRecordingSession && !recoveryDraft`. The UI disables the update button while recording and informs the user to finish and save their session first.

---

### 2.2 DSP & Numerical Analysis Consistency

- **Issue: Discrepancy Between Live (3-Second) and Whole-Session Noise Floor**  
  *Defect:* The live display reported a 3-second rolling 10th percentile (`P10`), whereas session inspection reported a lifetime histogram percentile. This caused confusion when users compared live readings with saved session summaries.  
  *Fix:* Formalized definitions in `src/lib/dsp.ts`, `src/lib/session.ts`, and display disclaimers:
  - Live noise floor is explicitly labelled as 3-second P10 in dBFS.
  - Session noise floor is computed over the entire recording using a 0.5 dB histogram binning from -100 to 0 dBFS.
  - `AcousticMetrics` and `SessionManager` clearly communicate the measurement scope.

- **Issue: Cross-Configuration Baseline Spectral Comparisons**  
  *Defect:* When a room baseline was calibrated at FFT size 1024 or 44.1 kHz, and later evaluated at FFT size 2048 or 48 kHz, bin indices did not align physically, leading to invalid profile drift readings.  
  *Fix:* Implemented `src/lib/baselines.ts` and updated `src/lib/analysisBuffers.ts`:
  - 64-bin spectral profiles are mapped onto standardized logarithmic frequency bands between 20 Hz and the physical Nyquist ceiling (`SPECTRAL_PROFILE_MAX_HZ = 20,000 Hz`).
  - Added `getBaselineCompatibility()` to detect FFT size and sample rate mismatches. If sample rate or FFT layout differs, profile drift is flagged as `approximate` or `unsupported` in the UI and telemetry, rather than presenting misleading precision.

- **Issue: Reference Level Offset Misrepresented as Calibration**  
  *Defect:* The reference offset slider could be mistaken for certified sound pressure level (dB SPL) calibration.  
  *Fix:* Clarified across UI readouts, settings drawers, and exports that all measurements are relative to digital full scale (dBFS), and the reference offset is an arbitrary trim slider, not physical microphone SPL calibration. When comparing sessions, reference trims are explicitly normalized in delta calculations.

- **Issue: Destructive Scope of Live Event Feed Clearing**  
  *Defect:* In the original implementation, clearing the live event feed in the patterns panel cleared `sessionEventsRef`, silently erasing events from an active recording session.  
  *Fix:* In `src/hooks/useAudioAnalyzer.ts` (`clearEvents`), clearing the live feed only empties the live display list `events`. If an active session is recording, events already collected remain safely in `sessionEventsRef`, accompanied by a diagnostic log message. The UI button was renamed to `CLEAR FEED` with an explanatory tooltip.

---

### 2.3 Data Integrity, Persistence & Interrupted Session Recovery

- **Issue: Unbounded Memory & Timeline Growth During Extended Sessions**  
  *Defect:* Sessions recording for hours accumulated ~4 timeline points/sec and hundreds of events in memory, risking browser tab crashes and IndexedDB quota rejection.  
  *Fix:* Implemented `downsampleTimeline` in `src/lib/session.ts`:
  - Caps saved session timeline points to 10,000 points while maintaining full statistical integrity in `SessionSummary` (which aggregates every single sample into min/max/Leq/centroid/flatness and the 0.5 dB histogram).
  - Explicitly marks `timelineDownsampled: true` on the session record so inspection UIs communicate any reduced timeline granularity.

- **Issue: Interrupted Sessions Lost on Tab Crash or Power Loss**  
  *Defect:* If a user closed the tab, refreshed, or experienced a browser crash during an active recording, all unfinalized session data was lost.  
  *Fix:* Introduced `src/lib/recovery.ts`:
  - Periodically writes lightweight session checkpoints to browser local storage (`SESSION_DRAFT_KEY`).
  - On application startup, `useAudioAnalyzer` detects any incomplete draft via `loadSessionDraft()`.
  - A prominent recovery banner allows the user to inspect and save the recovered session (marked with `recoveredIncomplete: true`) or discard it.

- **Issue: Data Portability and Missing Backup Restoration**  
  *Defect:* RoomTone previously supported exporting sessions to JSON/CSV, but lacked any method to restore or back up the entire acoustic database.  
  *Fix:* Built `src/lib/backup.ts` and integrated backup import/export in `SessionManager.tsx`:
  - Versioned JSON backup format (`roomtone-backup` v1) containing all session and baseline metadata.
  - Safe parsing with size limits (`MAX_BACKUP_BYTES = 20 MB`), record count limits, and duplicate ID resolution options (`skip` or `overwrite`).
  - Raw audio blobs are excluded from JSON backups for portability and quota preservation.

- **Issue: Non-Persistent User Settings**  
  *Defect:* User preferences (FFT resolution, smoothing, event sensitivity, event cooldown, reference trim, view mode, and panel visibility) were reset to defaults on every page reload.  
  *Fix:* Created `src/lib/preferences.ts`:
  - Validates and persists `AppPreferences` to `localStorage`.
  - Safely falls back to defaults if corrupted or out of range.
  - Restores active view and panel layout seamlessly across browser sessions.

---

### 2.4 User Interface, Ergonomics & Workflows

- **Issue: Missing Guided Acoustic Scan Workflow**  
  *Defect:* Novice users lacked a structured, guided pathway to capture a room measurement without manually timing and stopping sessions.  
  *Fix:* Added Guided Acoustic Scan (`startGuidedScan`, `cancelGuidedScan` in `useAudioAnalyzer.ts` and `SessionManager.tsx`):
  - Configurable duration presets (30s, 1m, 2m, 5m, 10m).
  - Visual progress bar and live elapsed time banner.
  - Cancellation safety and automatic finalization/saving upon completion.

- **Issue: Baseline and Session Acoustic Comparison Gaps**  
  *Defect:* Comparison tools did not normalize for differing reference trims or warn of incompatible sample rates/FFT sizes.  
  *Fix:* Enhanced session comparison modal with reference trim normalization, centroid shift reporting, and clear incompatibility warnings when sample rates or FFT resolutions differ.

---

## 3. Audited Files and Modules

| Module / File | Responsibility | Audit Status |
| --- | --- | --- |
| `src/hooks/useAudioAnalyzer.ts` | Master audio graph, capture lifecycle, metrics loop, session accumulation, guided scan | Verified & Hardened |
| `src/hooks/usePwaStatus.ts` | PWA installation, cache status checking, update lifecycle | Verified & Hardened |
| `src/lib/audio.ts` | Web Audio graph creation, device enumeration, MediaRecorder, teardown | Verified & Hardened |
| `src/lib/dsp.ts` | Numerical statistics, FFT peak detection, Wiener entropy, hum detection, heuristics | Verified & Hardened |
| `src/lib/analysisBuffers.ts` | Memory-efficient typed buffer reuse, log-spaced 64-bin spectral profiling | Verified & Hardened |
| `src/lib/session.ts` | Session accumulator, 0.5 dB histogram, timeline downsampling, normalization | Verified & Hardened |
| `src/lib/storage.ts` | IndexedDB v2 schema, connection retry, CSV formula mitigation, JSON/audio exports | Verified & Hardened |
| `src/lib/baselines.ts` | Baseline calibration normalization, log-band compatibility, level delta calculations | Verified & Hardened |
| `src/lib/recovery.ts` | Interrupted session draft checkpoints, incomplete recovery restoration | Verified & Hardened |
| `src/lib/backup.ts` | Versioned backup schema, JSON validation, conflict resolution | Verified & Hardened |
| `src/lib/preferences.ts` | LocalStorage settings validation and persistence | Verified & Hardened |
| `src/lib/text.ts` | Display and filename sanitization against control characters | Verified & Hardened |
| `public/sw.js` | Service worker precaching, cache status IPC, cache expiration | Verified & Hardened |
| `vite.config.ts` | Production build hashing, asset manifest generation, meta CSP injection | Verified & Hardened |

---

## 4. Remaining Risks and Environmental Boundaries

1. **Browser Microphone Hardware & OS Processing:**  
   Web Audio API requests raw capture (`echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`). However, mobile devices, Bluetooth headsets, and certain OS drivers may enforce hardware-level AGC or noise reduction that cannot be disabled from client-side JavaScript.
2. **Local Storage Quotas:**  
   IndexedDB storage is governed by the browser and available disk space. Raw audio recordings (WebM/Opus) consume significant storage (~15–30 MB/hour). Users should regularly export raw audio files and monitor the storage indicator in `SessionManager`.
3. **No Certified Sound Pressure Level (SPL) Calibration:**  
   RoomTone reports dBFS (decibels relative to full scale). Without an acoustically calibrated reference microphone and certified sound level calibrator, reported decibels cannot be cited as legal or OSHA-compliant dB SPL values.
