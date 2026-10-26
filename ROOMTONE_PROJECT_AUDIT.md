# ROOMTONE — FINAL RELEASE IMPLEMENTATION

## Role

Act as a senior software engineer responsible for taking the existing RoomTone codebase from a working prototype to a reliable, polished, offline-capable environmental audio analysis application.

You are authorized to inspect and modify the project source code, styles, configuration, tests, and documentation as required.

**Your task is to implement the improvements, not merely analyze the repository, write a plan, or generate example code.** Work through the implementation, verify it, fix regressions, and finish with a production build and an honest release report.

The current repository contains an existing, feature-rich application. Preserve useful functionality and improve it in place. Do not replace it with a smaller demo or rewrite functioning systems without a clear technical reason.

## 1. Inspect before changing anything

Begin by inspecting:

- `ROOMTONE_PROJECT_AUDIT.md`, if present.
- `note.txt`, if present, for the original product requirements.
- `package.json` and the lockfile.
- The entire `src/` directory, including components, hooks, libraries, types, and CSS.
- `public/`, including the manifest, service worker, and icons.
- `vite.config.ts`, TypeScript and ESLint configurations, `index.html`, `README.md`, and `RESUME_PROMPT.md`.
- Any existing tests, scripts, and deployment configuration.

The audit describes commit `778bdc4`, but the working tree may have changed since then. Verify every important finding against the current code before applying a fix.

Check `git status` and the current branch before editing. Preserve existing user modifications, uncommitted work, configuration, and unrelated files. Do not reset, clean, or overwrite changes destructively. Do not create a Git commit unless explicitly requested.

Run the current lint, type-check, and production build where possible. Record any existing failures so you can distinguish regressions from pre-existing problems.

## 2. Product definition and non-negotiable constraints

RoomTone is a local environmental audio analyzer. It should help users understand the sound around them, rather than simply animate a waveform.

Its final core capabilities should include:

- Real-time microphone capture and analysis.
- A responsive waveform, frequency spectrum, and spectrogram.
- RMS and sample-peak measurements.
- Dominant-frequency and frequency-band analysis.
- Sound-event detection with meaningful timestamps.
- Environmental baseline calibration and change detection.
- Session recording, saved history, inspection, comparison, and export.
- Clear capture states, diagnostic information, and error recovery.
- Local data persistence and dependable offline application access.
- Accessible, responsive controls and a cohesive interface.

### Technical constraints

Preserve the existing architecture wherever practical:

- React 19, TypeScript, and Vite.
- Plain CSS; **do not introduce Tailwind CSS**.
- Web Audio API for microphone access and signal analysis.
- Canvas for the visualizations where appropriate.
- IndexedDB for persistent sessions and, where appropriate, calibration profiles.
- PWA functionality for installation and offline application access.
- No backend, cloud account, remote audio processing, or analytics requirement.

Core audio analysis must run locally without an internet connection once the application is available. All recording, analysis, and session data should remain on the user's device unless the user explicitly exports it.

Keep new dependencies to a minimum. Inspect the existing package setup and available tooling before adding anything. Do not download large libraries or introduce machine-learning models simply to make the application appear more sophisticated.

### Product decisions to use as defaults

Do not block implementation waiting for clarification. Make these decisions:

1. RoomTone is a relative audio-analysis instrument, not a certified sound-level meter. Show dBFS accurately and do not claim calibrated dB SPL.
2. Use the term **event detection**, not reliable sound identification. Do not add speculative AI classification.
3. Raw audio recording is optional and disabled by default.
4. Session summaries and comparisons must be derived from the data actually collected during each session.
5. Session playback is not a release requirement. Either implement it correctly if it fits naturally into the existing architecture or clearly omit it; do not add a broken playback feature.
6. Treat reliable offline operation, responsive layouts, and basic accessibility as release requirements.
7. Preserve a modern Chromium-first experience while handling unsupported browser features gracefully. Do not claim cross-browser compatibility without testing it.
8. Preserve the existing black-and-gold RoomTone identity. Improve layout, readability, and hierarchy without replacing the app's visual character.

## 3. Preserve and improve the visual identity

The current visual design is one of RoomTone's strengths.

Preserve its near-black background, restrained gold and amber accents, cream instrumentation text, thin borders, subtle glow effects, technical typography, and dense scientific-instrument aesthetic.

Preserve the existing navigation and analysis views, including Multi-View, Spectrum, Waveform, Spectrogram, Patterns, Sessions, settings, and diagnostics.

Do not turn the app into a generic dashboard, a collection of oversized cards, a neon gaming interface, or a conventional business SaaS layout. Avoid excessive rounded cards, gradients, animations, decorative graphs, and unnecessary redesign.

Improve the information hierarchy:

- Make capture state, elapsed time, RMS, and sample peak easy to identify.
- Give the waveform and spectrum sufficient space to be useful.
- Keep dominant frequency and other spectral metrics secondary to the main level readings.
- Present environmental changes, recent events, and baseline information clearly.
- Keep diagnostics and session management organized without covering or obscuring the live analysis.
- Keep controls compact but readable.

Fix the known header and panel-toolbar overflow. Active capture controls, settings, fullscreen, and stop actions must remain accessible on smaller screens.

Use responsive wrapping, compact layouts, or well-designed overflow controls where appropriate. Do not solve clipping by hiding necessary controls.

The interface should feel like a coherent, finished instrument rather than a series of unrelated components.

## 4. Priority One: Fix data integrity and audio lifecycle safety

These are release blockers.

### 4.1 Correct session timestamps

Fix the `createdAt: 0` defect in session creation.

Capture the actual session start timestamp before resetting its reference. Ensure session dates, chronological sorting, session details, and comparison labels display the correct date and time.

Use reliable identifiers, preferably `crypto.randomUUID()` where supported, with an appropriate fallback if needed.

### 4.2 Make session recording safe

The current master stop path can stop and discard a session recording without saving it.

Separate the audio-capture lifecycle from the session-recording lifecycle sufficiently to handle each state correctly.

Implement a consistent, reliable finalization process:

- Finalize the recording timeline and accumulated measurements.
- Stop optional raw-audio recording and wait for its final data event when applicable.
- Save the session and available audio data.
- Wait for persistence to complete before reporting a successful save.
- Display a success, warning, or failure message that reflects the actual result.

Stopping microphone capture while a session is being recorded must never silently discard the session. By default, automatically save the partial session and clearly notify the user. An explicit discard action may remain available as a separate operation.

Handle stop, pause, resume, component unmount, microphone failure, device switch, device disconnection, and AudioContext interruption without leaving contradictory recording states.

Never leave the UI showing that a recording is active after its underlying recorder has stopped.

### 4.3 Handle failed initialization and cleanup

If microphone setup fails partway through, stop any acquired media tracks, disconnect partially created nodes, and close any partially created AudioContext where appropriate.

Avoid resource leaks involving microphone streams, recorders, animation frames, timers, event listeners, and database connections.

Handle unsupported APIs, permission denial, device loss, quota errors, and interrupted audio contexts with useful recovery instructions.

### 4.4 Make FFT settings safe

Centralize management of analysis buffer lengths.

Whenever `analyser.fftSize` changes:

- Reallocate every dependent frequency and time-domain buffer.
- Update the analysis hook and all visualizations consistently.
- Clear or invalidate incompatible peak-hold data, reference snapshots, and derived values.
- Recalculate frequency-bin mapping and related labels.
- Avoid stale values, partial buffers, `NaN`, undefined reads, and out-of-range indexing.

Test FFT changes during active capture, not only before recording starts.

## 5. Priority Two: Make the measurements trustworthy

Use the Web Audio API correctly. A technically styled display is not useful if its values are wrong.

### 5.1 Fix frequency magnitude conversion

The current code incorrectly interprets byte frequency data as linear amplitude.

The existing `AnalyserNode` uses a decibel range of approximately -100 to 0 dBFS.

If using `getByteFrequencyData()` for display, its byte mapping is:

`dB = minDecibels + (byteValue / 255) * (maxDecibels - minDecibels)`

Prefer `getFloatFrequencyData()` for measurements whenever appropriate. Those float values are already expressed in decibels; do not apply another amplitude-to-decibel conversion.

Fix dominant-frequency magnitude, top-peak readouts, related event calculations, and any other affected metrics.

Do not confuse the byte representation used for drawing with a linear audio amplitude.

### 5.2 Unify spectrum calculations and labels

Use one consistent frequency and decibel mapping for:

- Spectrum bars.
- Axis labels and grid lines.
- Hover readouts.
- Dominant-frequency measurements.
- Top-peak labels.
- Reference snapshots and peak-hold rendering.

The displayed scale, the measurement, and the hover result must agree.

Keep the existing bass, midrange, and treble focus controls. Ensure the frequency ranges correspond to their actual displayed bins.

### 5.3 RMS and sample peak

Verify RMS and peak calculation against known signals.

Use accurately named metrics:

- **RMS:** Root-mean-square amplitude represented in dBFS.
- **Sample peak:** Maximum absolute sample amplitude represented in dBFS.
- **Clipping indicator:** A documented threshold applied to the sample data, not an unsupported promise of perfect clipping detection.

The current peak calculation is not true-peak measurement because it does not oversample or reconstruct inter-sample peaks. Rename “TRUE PEAK” to “SAMPLE PEAK” unless a documented and tested true-peak implementation is justified.

Do not imply that a relative dBFS value represents calibrated room loudness.

### 5.4 Correct Leq and environmental statistics

The current arithmetic mean of decibel values is not an energy-equivalent average.

For level values representing consistent power-relative measurements, calculate energy Leq over a defined window using:

`Leq = 10 * log10(mean(10 ** (L_i / 10)))`

Alternatively, calculate the equivalent level from accumulated mean-square sample energy.

Handle silence and zero-energy windows safely without generating infinities or `NaN`.

Define and document the observation window for every averaged statistic.

The current short-window low percentile should not be presented as an absolute room noise floor. Either retain it with an honest label such as “Recent low-level estimate” and a defined time window, or implement a more defensible estimator.

Clarify the meaning of any reference offset. It may adjust a displayed relative reading, but it does not calibrate a microphone or establish dB SPL.

Make health and clipping indicators reset or become explicitly inactive when capture stops. Do not leave stale active measurements presented as live data.

### 5.5 Recording-scoped statistics

Keep capture statistics separate from session-recording statistics.

When a session begins, initialize all relevant accumulators. Compute session min, average, maximum, dominant-frequency statistics, and other saved summaries only from that recording's data.

Do not mix pre-recording listening with recorded measurements or silently truncate summaries because a fixed-size history buffer filled up.

Persist the actual recording start time, end time, duration, device information, timeline, events, and accurately derived summary values.

Use a consistent sampling strategy. Any aggregation that reduces stored data must be documented and must not silently change the meaning of the displayed metrics.

### 5.6 Fix sound-event detection

Preserve the existing transient and sustained event detector, but correct its behavior.

A continuous sustained condition must not repeatedly generate events indefinitely.

Use an appropriate onset threshold, release threshold, cooldown, and rearming behavior. Test continuous tones, isolated impulses, intermittent bursts, and silence.

Use meaningful event timestamps and avoid duplicate or obviously stale events.

Treat confidence values and event categories honestly. If the algorithm only detects changes in amplitude or spectral shape, describe it as heuristic event detection. Do not claim that it reliably recognizes speech, claps, knocks, engines, or other semantic sound categories without validated classification.

### 5.7 Improve ambient-change detection

Preserve the existing baseline workflow and make it genuinely useful.

Define the calibration sampling window, the measurements retained, the thresholds used for change detection, and any hysteresis required to prevent noisy repeated alerts.

Use the baseline profile to compare current measurements and produce meaningful environmental-change deltas or events.

Persist baseline profiles locally, allow recalibration and deletion, and restore them after reload.

Do not present a profile based on a short calibration sample as calibrated acoustic truth. Describe it as a reference for comparison.

## 6. Priority Three: Make the visualizations accurate

### Waveform

- Keep the live waveform responsive and readable.
- Correct freeze, unfreeze, and clear behavior.
- Make control labels reflect the action and state.
- Ensure status indicators distinguish live, paused, frozen, stopped, and disconnected.
- Avoid unnecessary React state updates every animation frame.

### Spectrum analyzer

- Correct the measurement mapping, grid, hover values, and peak labels.
- Keep peak-hold behavior predictable.
- Invalidate incompatible snapshots after FFT changes.
- Ensure labels and bars still work when the display resizes or changes device-pixel ratio.

### Spectrogram

Use one defined frequency mapping for drawing the spectrogram and placing its frequency guides. Prefer a logarithmic mapping where appropriate, with labels calculated from the same transformation used for the image.

Make the history time-based rather than frame-count-based. Advance the display using elapsed time and a consistent pixel coordinate system.

Handle resize, device-pixel ratio, paused capture, and background-tab throttling without corrupting the history or silently changing the displayed time window.

### Sound meter and history sparkline

Ensure the sparkline's displayed duration matches the data actually retained.

Handle high-DPI rendering correctly. Keep peak and level history separate from recording-scoped session statistics.

### Rendering performance

Profile before making large architectural changes.

Fix avoidable per-frame React updates, unnecessary repeated analyser reads, and excessive Canvas work. Reuse buffers and animation loops where appropriate, while keeping the code understandable and stable.

Clean up animation frames on unmount and visibility changes. Ensure performance optimizations do not reduce measurement correctness.

## 7. Priority Four: Finish session storage and diagnostics

### IndexedDB

Make persistence reliable.

- Handle schema upgrades without destroying existing user data.
- If adding a baseline object store, implement an appropriate database-version migration.
- Resolve write operations on transaction completion rather than merely on request success.
- Handle storage quota failures and blocked or unavailable IndexedDB.
- Close or reuse database connections deliberately.
- Surface save failures and offer an appropriate recovery path.

Avoid silently claiming a save succeeded when it did not.

### Session management

Ensure the existing session workflow works end to end:

- Create and save sessions.
- Display correct date, time, duration, and device information.
- Inspect session details.
- Compare sessions.
- Rename sessions.
- Delete sessions with an accessible confirmation.
- Export session data in JSON and CSV.
- Export raw audio when the user enabled it and recording was supported.

Make saved summary statistics consistent with the actual saved timeline.

Detect supported `MediaRecorder` formats rather than assuming a particular MIME type or file extension. Warn users when raw-audio recording is unavailable, and make failures visible.

Keep raw-audio recording opt-in. Do not silently begin or retain raw recordings.

### Diagnostics

Replace misleading or unconditional status messages with messages tied to actual application state.

For example, distinguish successful service-worker registration from a verified offline application state.

Give significant messages timestamps and severity where useful. Deduplicate repeated messages within a sensible time window rather than only collapsing consecutive duplicates.

Show actionable messages for microphone permission errors, missing devices, failed capture initialization, failed saves, storage quota issues, recording limitations, and recoverable interruptions.

Do not expose fake progress or success states.

## 8. Priority Five: Make offline operation and PWA updates reliable

The PWA is an important part of RoomTone's intended use. Improve the existing implementation rather than adding an unnecessary abstraction.

The production application must be able to load its shell, JavaScript, CSS, and required assets offline after one successful online load.

### Service worker and caching

Generate the precache manifest from the actual production build so hashed JavaScript and CSS assets are included. Do not maintain a fragile list of hashed asset filenames by hand.

Use a reliable cache-versioning strategy. Ensure a new build can replace outdated cached assets without requiring the user to clear browser storage manually.

Keep navigation fallback behavior separate from non-navigation asset requests. Every fetch handler must return a valid response or fail explicitly; do not return `undefined` from a response handler.

Provide clear update-available behavior where appropriate. Do not abruptly interrupt an active recording to reload the application.

Handle service-worker registration and update failures visibly when they affect functionality.

Use paths and scopes consistently with the actual deployment configuration. Unless the existing project clearly requires subpath deployment, retain a straightforward root-path deployment and document that assumption.

### Installed application identity

Replace default Vite branding with RoomTone branding.

Provide appropriate application icons in practical formats and sizes, including standard and maskable icons when required by the chosen target browsers. Use a simple, locally defined SVG-based visual identity where appropriate rather than introducing a large asset dependency.

Align the manifest, document theme color, background color, favicon, and installation metadata with the existing black-and-gold aesthetic.

### Offline privacy

All core analysis must be local. Do not introduce remote APIs, telemetry, cloud storage, or network-dependent analysis.

Test offline behavior properly. A successful reload with a previously warm HTTP cache is not sufficient proof of dependable offline operation.

## 9. Priority Six: Responsive layout and accessibility

Keep the interface dense and technical without making it difficult to use.

### Responsive behavior

Fix the confirmed header and panel-toolbar overflow. Controls must remain reachable at:

- 390 px mobile width.
- 768 px tablet width.
- 1280 px desktop width.
- 1440 px desktop width.

Test the actual active-capture state, not only the idle screen.

Use flexible layouts, wrapping toolbars, compact control groups, or deliberate overflow menus. Remove the causes of unreachable controls instead of masking them with `overflow: hidden`.

Prevent unintended horizontal body scrolling. Handle mobile viewport height and safe areas where relevant.

### Accessibility

Target WCAG 2.2 AA as a practical goal where applicable.

- Allow browser zoom.
- Improve critical text readability and contrast.
- Provide visible keyboard focus states.
- Give icon-only buttons programmatic accessible names.
- Associate labels with their inputs and controls.
- Ensure practical touch targets, preferably at least 44 × 44 CSS pixels for primary actions.
- Implement proper dialog semantics, initial focus, focus trapping, Escape handling where appropriate, and focus restoration.
- Replace native browser `alert`, `confirm`, and `prompt` workflows used for core session management with accessible in-app controls.
- Announce important recording-state changes, event updates, and diagnostic messages without overwhelming screen readers.
- Provide text summaries or alternative representations for Canvas visualizations.
- Do not rely on mouse hover as the only means to access important information.
- Respect `prefers-reduced-motion`.
- Ensure stopped, paused, and live states are distinguishable without depending solely on color.

Add an error boundary or equivalent recovery mechanism so an isolated rendering failure does not have to become an unexplained blank application.

## 10. Priority Seven: Testing and release verification

Add real verification, not superficial tests that only confirm components render.

First inspect the currently installed packages and available tooling. Reuse existing tools when possible. Add the smallest practical testing setup justified by the project. If new dependencies cannot be obtained in the available environment, do not pretend they were installed or tested; implement what can be verified locally and document the exact limitation.

### Unit tests

Cover at least:

- dBFS conversion and analyser byte mapping.
- RMS and sample-peak calculations.
- Frequency-bin-to-hertz calculations.
- Energy-based Leq.
- Silence and invalid-value handling.
- Event detector onset, release, and rearming.
- FFT buffer resizing and snapshot invalidation.
- Session timestamp creation and chronological sorting.
- Recording-scoped aggregation.
- Session summary calculations.
- Storage migration and failure handling where practical.

Use deterministic test signals. For example, test a sine wave with a known frequency and amplitude, silence, and a continuous signal that remains above a sustained-event threshold.

Do not use the fake microphone's output as unquestioned ground truth.

### Integration and end-to-end tests

Where the installed test tooling permits, test:

- Microphone permission success and failure paths.
- Start, pause, resume, and stop.
- Session recording and saving.
- Stopping capture during a recording.
- Device disconnect or switching while a recording is active.
- Changing FFT size while capture is active.
- Session reload and persistence.
- Export workflows.
- Responsive layouts at mobile and desktop widths.
- Offline loading after the service worker has installed and cached the required assets.
- Cache updates after a new production build.

Use fake media or suitable mocks for automated tests. Clearly distinguish simulated test results from real hardware results.

### Required checks

Run the project's appropriate commands for:

- Lint.
- Type-check.
- Unit tests.
- Production build.
- Available automated browser tests.

Fix regressions caused by the implementation.

Do not disable lint rules, weaken TypeScript settings, or make tests meaningless merely to obtain a green result.

If a check fails for an environmental reason, state exactly what failed and why. Never report an unexecuted check as passing.

## 11. Documentation and final handoff

Update the outdated README with practical project information:

- What RoomTone does.
- Requirements and setup.
- Development and build commands.
- Supported browser capabilities and limitations.
- Audio measurement definitions and limitations.
- What dBFS means and why it is not calibrated dB SPL.
- Event detection limitations.
- Local storage and raw-audio privacy.
- Offline installation, cache updates, and troubleshooting.
- Test commands and known limitations.

Replace or update `RESUME_PROMPT.md` so it reflects the final architecture rather than obsolete components.

Preserve the original audit as a historical baseline where practical. Create `ROOMTONE_RELEASE_REPORT.md` documenting what was actually changed, which acceptance criteria were met, which tests were executed, and any remaining issues.

Do not claim to have tested a real microphone, installed PWA, mobile device, screen reader, calibrated reference, or browser that you did not actually test.

## 12. Completion criteria

RoomTone is ready for its first dependable release only when the following are satisfied.

### Data integrity and measurement

- Session timestamps and sorting work correctly.
- No recording is silently discarded on master stop.
- Recording statistics reflect only their own session.
- FFT changes do not leave stale buffers or invalid values.
- Frequency magnitudes and spectrum labels use consistent, defensible calculations.
- Peak, RMS, Leq, noise estimates, and calibration limitations are described accurately.
- Sustained events do not endlessly retrigger.
- Baseline and ambient-change behavior is consistent and testable.

### Functionality and recovery

- Capture start, pause, resume, stop, and retry work consistently.
- Microphone setup failures clean up resources.
- Disconnects and interrupted contexts produce truthful, recoverable states.
- Sessions can be saved, inspected, compared, renamed, deleted, and exported.
- Storage and recording failures are communicated to the user.

### Interface

- The existing RoomTone visual identity is preserved.
- The active desktop header does not overflow.
- Important controls remain reachable at all specified viewport widths.
- Status labels are truthful.
- Keyboard navigation and dialogs work.
- Critical text is readable and browser zoom remains available.
- No visual redesign has broken the underlying analysis workflows.

### Offline and quality

- Production assets are precached correctly.
- Offline loading works after a successful initial online load.
- Updates do not leave the app trapped on an outdated shell.
- Branding and install metadata are consistent.
- Lint, type-check, build, and implemented tests pass in the available environment.
- Documentation matches the actual implementation.
- No known Critical or High severity defect from the audit remains unresolved without an explicit explanation.

## 13. Execution instructions

Implement these priorities in order, keeping the code buildable as you proceed:

1. Inspect the working tree and establish a baseline.
2. Fix data integrity, recording safety, and audio lifecycle defects.
3. Correct DSP formulas and measurement semantics.
4. Correct visualization scales, timing, and state behavior.
5. Complete session persistence, baselines, and diagnostics.
6. Fix offline/PWA behavior and application branding.
7. Resolve responsive layout and accessibility defects.
8. Add and run tests, update documentation, and perform final verification.

This sequence defines priorities, not separate tasks that require another approval before continuing. Finish the implementation in this task to the extent possible in the available environment.

Avoid unnecessary rewrites. Do not remove useful existing features just to simplify the implementation. If a specific feature is too risky to repair safely, preserve it in a truthful degraded state and document the limitation rather than pretending it works.

Use reasonable engineering judgment. Do not ask me to choose between implementation details when the product requirements and the defaults above already establish a sensible decision.

**Final instruction:** Deliver the actual code changes, not another plan. At the end, report the major files changed, important defects fixed, tests and commands actually run, production-build status, remaining limitations, and the location of `ROOMTONE_RELEASE_REPORT.md`.