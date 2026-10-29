# RoomTone — Final Codebase Audit, Product Improvements and Release Verification

## Objective

Complete the existing RoomTone application so it is accurate, dependable, easy to use, secure, and fully usable offline after installation and caching.

RoomTone is a local-first acoustic analyzer built with React, TypeScript, Vite, the Web Audio API, Canvas 2D, IndexedDB, and plain CSS. It includes live waveform, spectrum and spectrogram visualizations, sound-level measurements, acoustic metrics, heuristic event detection, room baselines, recording sessions, comparison tools, exports, and PWA support.

Work directly in the existing repository. Inspect the implementation, fix confirmed defects, complete genuinely useful missing functionality, refine the interface, and verify the production build.

**This is an implementation task, not a request for another plan or a report describing hypothetical improvements.**

## 1. Inspect before editing

Read `ProjectDesc.md`, the README, package scripts, TypeScript configuration, relevant source files, existing tests, and any audit or release documents that actually exist.

Inspect `git status` first. Preserve existing user changes and stored-data compatibility.

Use the documentation as a map, not as proof that the current code behaves exactly as described. Reproduce reported problems where possible and check their current implementations before modifying them.

Pay particular attention to:

- `src/hooks/useAudioAnalyzer.ts` — capture lifecycle, analysis loop, sessions, events and baselines.
- `src/lib/audio.ts` — microphone access, audio graph and recorder.
- `src/lib/dsp.ts` — signal-processing calculations and event detectors.
- `src/lib/analysisBuffers.ts` — reusable analysis buffers.
- `src/lib/session.ts` — session accumulation and normalization.
- `src/lib/storage.ts` — IndexedDB, migrations and exports.
- `src/hooks/usePwaStatus.ts` — installation and update lifecycle.
- `public/sw.js`, `public/manifest.json` and `vite.config.ts` — offline behavior, caching and production security policy.
- `src/App.tsx`, `src/App.css`, `src/index.css` and `src/components/` — interface and interactions.
- Existing Vitest and Playwright tests.

Establish the current build and test status before making changes. Keep a clear distinction between pre-existing failures and regressions introduced during implementation.

Do not replace the architecture wholesale or add dependencies without a concrete technical justification.

## 2. Fix defects in the audio engine and DSP

Audit the full lifecycle from microphone startup through live analysis, recording, persistence and shutdown.

Test repeated start/stop operations, pause/resume, device changes, permission denial, missing devices, track disconnection, suspended audio contexts, failed recorder initialization, overlapping asynchronous requests, and component unmounting.

Ensure that abandoned streams are stopped, nodes are disconnected, contexts are closed appropriately, listeners and timers are cleaned up, and stale asynchronous operations cannot overwrite newer state.

Check numerical routines against silence, empty buffers, invalid inputs, NaN, Infinity, FFT boundaries, low sample rates and missing frequency peaks. Verify the calculations for RMS, peak, Leq, noise-floor estimates, dominant frequency, spectral centroid, flatness, bandwidth, hum detection and profile drift.

### Baselines and measurement consistency

Correct any remaining inconsistencies involving:

- Spectral comparisons across different FFT sizes or sample rates.
- Reference-level adjustments and baseline-relative measurements.
- The distinction between live and whole-session noise-floor estimates.
- Session duration versus timeline coverage during pauses.
- Event thresholds, cooldowns and detector resets.

Baseline comparisons must use compatible frequency representations or clearly identify when the comparison is approximate or unsupported. Store sufficient measurement metadata to explain differences between input devices, sample rates and recording configurations.

Keep the reference-level adjustment's meaning consistent throughout calculations, settings and documentation. It must not be described as physical microphone calibration.

If existing records need a schema change, implement a safe migration that preserves their original meaning. Add regression tests for the corrected calculations and edge cases.

RoomTone reports dBFS, not calibrated dB SPL. Its current event categories are heuristic descriptions, not verified sound-source identification. Preserve those limitations in the interface and exports.

### Recording and event integrity

Verify concurrent finalization, device switching during recording, recorder failures, empty blobs, storage errors and repeated stop requests.

Clearing the live event feed must not accidentally erase events already collected in a recording. Make the scope of event clearing, session deletion and other destructive actions explicit.

Ensure each saved session has consistent timestamps, duration, metrics, timeline and event data. Correct defects rather than masking inconsistent values with display-only fixes.

## 3. Protect sessions, baselines and preferences

IndexedDB remains the primary local storage system.

Review connection recovery, transaction handling, migrations, malformed records, storage quotas and failures involving other open tabs.

Add or improve recovery for interrupted recordings where browser capabilities support it. Consider periodic local draft checkpoints, but avoid excessive database writes and large repeated copies of growing sessions. Recovered sessions must be identified as incomplete rather than presented as successfully finalized recordings.

Provide a retry or recovery route for failed saves that does not depend solely on in-memory state surviving a reload. Explain limitations that browser APIs cannot eliminate, including storage eviction and abrupt process termination.

Control memory growth during long sessions. If timeline downsampling or event retention limits are needed, preserve accurate session summaries and communicate any loss of detail.

Persist relevant user preferences across reloads, including FFT size, smoothing, sensitivity, cooldown, reference-level preference, panel visibility and preferred view. Validate saved settings and fall back safely when they are invalid. Resetting preferences must not delete measurement data.

### Data portability

Review the completeness of existing exports and implement safe restoration if import is missing or incomplete.

The local backup workflow should support versioned, validated session and baseline data, with clear handling of duplicate IDs, malformed input and incompatible versions. Never execute imported data as code or silently overwrite existing records.

Preserve the distinction between session metadata exports and raw-audio exports. JSON and CSV must continue to exclude raw-audio blobs.

Make it straightforward to back up important records, inspect local storage usage where supported, and delete selected sessions or baselines without affecting unrelated data.

## 4. Security and privacy

RoomTone must remain local-first. Do not introduce accounts, a backend, analytics, telemetry, cloud synchronization, remote audio processing or unrelated external services.

Inspect the repository for unexpected network requests, remote resources, exposed secrets, unsafe HTML rendering, and unnecessary dependencies.

Validate imported files, persisted records, user-provided labels, filenames and exported strings at runtime. Preserve CSV formula-injection protection. Test malformed input, unusual Unicode, control characters and oversized payloads.

Review object-URL cleanup, blob handling and download filenames. Keep raw audio in local storage unless the user explicitly exports it.

Review the production Content Security Policy against the actual application. Restrict resource loading appropriately without breaking Web Audio, blob URLs, workers, or PWA functionality. Distinguish HTML meta policies from HTTP headers that must be configured by the hosting environment.

Inspect dependency security using the available tooling and package metadata. Report what was actually checked. Do not claim that all vulnerabilities have been eliminated or that a comprehensive scan passed without supporting evidence.

## 5. Complete useful missing workflows

Inspect the existing application before adding features. Do not build a second version of something that already works.

Implement the following only where a real gap exists.

**Guided acoustic scan:** Give users a simple route from device selection to a timed measurement and a summary based on the samples actually collected. Include progress, cancellation, save, and comparison options. Explain important limitations without overwhelming the user with DSP terminology.

**Room comparison:** Improve the presentation of comparable baseline and session measurements. Show meaningful level differences and spectral changes where the data supports them, and flag incompatible recording conditions.

**Backup and restoration:** Allow users to export and restore their local data safely, with validation and clear import results.

**Storage management:** Make stored sessions, baselines, optional raw audio, export, deletion and storage limitations understandable.

Do not add an AI chatbot, generic recommendation engine, fabricated acoustic diagnosis, or features unrelated to the application's purpose. Do not invent data to fill empty states or missing measurements.

## 6. Refine the existing interface

Keep RoomTone's dark background, gold/amber accents and technical identity. Improve the interface that exists rather than replacing it with an unrelated dashboard template.

The main usability issue to address is information density. Users should be able to identify the microphone state, understand important live readings, operate the analysis controls, and reach detailed data without having to interpret every panel simultaneously.

Establish a consistent hierarchy around:

1. Input device and capture state.
2. Primary controls and live measurements.
3. Waveform, spectrum and spectrogram.
4. Acoustic patterns, events and baseline comparison.
5. Session management, settings and diagnostics.

Retain the detailed analysis views. Make their labels, scales, legends, tooltips and interaction states easier to understand.

### Design requirements

Refine spacing, alignment, typography, numerical readouts, contrast, panel boundaries, buttons, sliders, dialogs and error states. Use the existing accent colors consistently and reserve warning and error colors for meaningful states.

Avoid common generated-interface habits: oversized headings, generic marketing copy, unnecessary dashboard cards, gratuitous gradients, glassmorphism, glowing borders, excessive rounded containers, decorative charts, and animations that add no information.

Do not replace useful technical labels with vague terms such as “smart insights” or “acoustic intelligence.” Use precise names for measurements and ordinary language for explanations.

Make live data visually distinct from frozen frames, average traces and reference snapshots. Maintain accurate visual scales; do not alter plots to exaggerate small differences or conceal variation.

Design meaningful empty, paused, disconnected, recording, saved, error and offline states. The interface should remain useful when the microphone is unavailable or no data has been saved.

### Responsive behavior and accessibility

Test the application at widths around 360–390, 430, 768, 1024, 1280 and 1440 pixels.

Correct horizontal overflow, clipped controls, cramped tables, overlapping dialogs and unusable nested scrolling. On small screens, prioritize essential controls and live readings, then arrange detailed visualizations and secondary tools sensibly.

Support keyboard navigation, visible focus indicators, labelled controls, reliable dialog focus management, adequate contrast, reduced motion and touch interaction. Important canvas information must have a textual alternative, and essential controls must not depend on mouse hover.

Treat WCAG 2.2 AA as a practical design target, not a certification claim.

Continue using plain CSS and the existing component architecture unless a specific problem warrants a change.

## 7. Performance and maintainability

Review the approximately 20 Hz analysis loop, buffer allocation, canvas animation frames, React renders, storage writes and long-session memory use.

Reuse typed arrays where appropriate. Avoid repeated expensive work and unnecessary state updates. Stop visualization work when it is no longer needed, including when a component is unmounted or its view is inactive.

Share analysis snapshots if doing so materially reduces duplicate data reads without making visualizers stale or introducing an unnecessarily complex architecture.

Strengthen TypeScript safety where practical. Use runtime validation at data boundaries, small testable functions, consistent metric definitions and clear resource ownership. Avoid blanket suppressions and sweeping rewrites.

Preserve working code and user data. Update the documentation whenever measurement semantics, data formats, settings, recovery or deployment behavior changes.

## 8. Make offline PWA behavior verifiably reliable

Inspect the production manifest, service worker, precache generation, runtime caching, navigation fallback, cache cleanup and update lifecycle.

Verify that:

- The manifest and referenced icons are valid.
- Every precached asset exists in the actual production build.
- The generated cache version changes with the relevant build contents.
- A failed optional cache write does not break normal operation.
- The cached application shell can load and reload without a network.
- Essential assets do not depend on remote services.
- Registration and cache failures are handled cleanly.
- Updating does not silently discard active recording data.

Offline use must work after an initial successful online load and service-worker installation. Verify local analysis, session saving, existing records, baselines, preferences and export with network access disabled.

Do not treat `navigator.onLine` or successful service-worker registration as proof that all required assets have been cached.

During an active recording or session finalization, defer applying a waiting service-worker update until it is safe to reload. Check the actual recording and persistence state rather than relying on a decorative status flag. Handle waiting workers, controller changes and multiple tabs without reload loops.

Microphone capture still depends on browser support, permissions and secure-context requirements. State those requirements accurately.

Verify the root-path deployment assumption and configure a base path only if the deployment requirements justify supporting it.

## 9. Tests and release verification

Extend the existing Vitest and Playwright suites with regression tests for the changes made. Cover numerical edge cases, baseline compatibility, audio lifecycle, event integrity, persistence failures, migrations, backup validation, settings, exports, responsive behavior and PWA updates.

Use the existing fake-microphone setup for automated capture scenarios where appropriate. Test the production build for offline behavior; mocked online/offline flags are insufficient.

Run the available package scripts:

```bash
npm test
npm run lint
npm run build
npm run test:e2e
```

Investigate failures, correct regressions and repeat relevant checks after the final edits. If a command is unavailable or a failure cannot be resolved safely, report the exact limitation rather than implying that it passed.

Do not claim physical-device microphone accuracy, installed-PWA compatibility on every browser, accessibility certification or other untested behavior.

## 10. Release documentation

After implementation and verification, create or update:

- `ROOMTONE_FINAL_AUDIT.md` — confirmed defects, fixes, relevant files and remaining risks.
- `ROOMTONE_FINAL_RELEASE_REPORT.md` — implemented improvements, test outcomes, offline verification and known limitations.

Keep both documents factual. Separate implemented changes from proposed follow-up work, and include actual test results.

## Execution order

1. Inspect the codebase and establish a baseline.
2. Correct verified measurement, lifecycle and data-integrity bugs.
3. Fix persistence, security and recovery problems.
4. Complete missing product workflows that materially improve RoomTone.
5. Refine the interface and responsive behavior.
6. Verify the production PWA and offline workflow.
7. Run tests, lint and build; correct regressions.
8. Update documentation and summarize the verified result.

Work through these stages without waiting for approval. Preserve unrelated changes, avoid destructive Git operations, and keep the project buildable as you work.

**The result should be a well-finished acoustic analyzer whose measurements, saved data, interface and offline behavior are dependable. Make changes only when the code or testing establishes a reason for them.**