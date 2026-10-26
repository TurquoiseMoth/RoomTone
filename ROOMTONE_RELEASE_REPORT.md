# RoomTone Release Report

Date: 2026-10-26  
Workspace: `C:\Users\Adin\Desktop\RoomTone`  
Baseline: `ROOMTONE_PROJECT_AUDIT.md` and `note.txt`

## Release status

The seven-priority audit implementation is complete in the working tree. TypeScript, ESLint, unit tests, the production build, and eight Playwright browser tests pass. The production service worker contains its generated asset manifest and content-derived cache name, with no build placeholders remaining.

Physical microphones, dB SPL calibration, screen readers, installed-app lifecycle, iOS, Firefox, Safari, and cache replacement across two real deployments were not available in this environment. Those items remain unverified rather than claimed as passing.

No Git commit was created.

## Implemented work

### Priority 1 — data integrity and audio lifecycle

- Corrected session start/end/duration timestamps and recording-scoped timing.
- Made pause/resume, master stop, navigation, and unmount path idempotent, with recording timers and pending persistence finalized before audio teardown.
- Added safe initialization failure recovery, stale-request guards, track `ended` handling, and deterministic node/context cleanup.
- Validated FFT and display settings before applying them and guarded analyser calls against invalid values.

### Priority 2 — measurement correctness

- Replaced the incorrect frequency-magnitude mapping with dBFS-to-byte conversion and consistent spectrum labels.
- Unified RMS and sample-peak calculations and clearly labelled sample peak as non-true-peak.
- Corrected energy Leq, percentiles, recording-scoped statistics, and session comparison data.
- Fixed event onset/rearm behavior, sustained/periodic timing, and ambient-change detection against a saved baseline.
- Preserved the product constraints: dBFS only, no false dB SPL calibration, and heuristic event labels rather than physical diagnosis.

### Priority 3 — visualizations

- Added device-pixel-ratio-aware canvas sizing and resize handling for waveform, spectrum, spectrogram, and history views.
- Corrected frequency axes, time scrolling, spectrum range labels, peak/clipping states, and recording overlays.
- Kept rendering work bounded and avoided unbounded per-frame allocations where practical.

### Priority 4 — storage, sessions, and diagnostics

- Added IndexedDB schema version 2 with a baselines store while preserving the legacy database name `roomtone_acoustic_db` for migration safety.
- Added persisted settings, baselines, saved sessions, optional raw audio, timeline inspection, two-session comparison, session summaries, and normalized legacy records.
- Added accessible in-app rename/delete dialogs with focus trapping, Escape, focus restoration, and an explicit keyboard-accessible `INSPECT` action.
- Added a persistent header recording badge and clear master-stop behavior.
- Added timestamped diagnostic messages, error boundary recovery, and export of JSON, CSV, and optional raw audio.
- CSV cells that begin with spreadsheet-formula characters are prefixed, and exported CSV includes a UTF-8 BOM.

### Priority 5 — offline and PWA behavior

- Added a complete local manifest, black/gold app icons, an SVG favicon matching the app identity, theme metadata, install flow, and update-and-reload flow.
- `vite.config.ts` now reads the real hashed JS/CSS from `dist/index.html` after each build, injects them into `dist/sw.js`, and derives `CACHE_NAME` from build content.
- Added a production-only Content-Security-Policy meta tag that restricts scripts, connections, workers, frames, objects, and form targets to same-origin/local resources as appropriate.
- Fixed offline navigation and static-asset failures caused by cache `Vary` matching by using `ignoreVary` for service-worker cache lookups.
- Preserved the active recording when an update is detected; updates are applied only through the explicit flow.
- Kept all runtime behavior local: no remote APIs, telemetry, analytics, or cloud storage.

### Priority 6 — responsive layout and accessibility

- Reworked dense panels and active controls for 390, 768, 1280, and 1440 px widths without horizontal overflow.
- Added semantic labels, visible focus treatment, reduced-motion handling, ARIA state, live status/notices, dialog semantics, and keyboard operation.
- Replaced native session prompts with custom dialogs.
- Changed the recording pulse from a scaling animation to a non-transform glow, eliminating a moving-target click failure in browser tests.

### Priority 7 — verification and documentation

- Added Vitest coverage for DSP conversions, RMS/peak, FFT behavior, Leq/percentiles, event detection, normalization, storage migration, CSV safety, and summaries.
- Added Playwright production-build tests using installed Google Chrome and fake media devices.
- Rewrote `README.md` and `RESUME_PROMPT.md` for the released state.
- Added this verification record.

## Security review

- `npm audit`: **0 vulnerabilities**.
- `npm audit --omit=dev`: **0 vulnerabilities**.
- No committed `.env`, private key, certificate, token, or credential files found.
- No `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `new Function`, or `document.write` usage found in application source.
- No remote production requests, analytics, telemetry, or cloud storage found.
- User-controlled text is rendered through React escaping. Session filenames are sanitized for controls and reserved characters. CSV formula injection is mitigated.
- Raw audio is opt-in per session and stays in local IndexedDB. JSON/CSV exports intentionally omit the audio blob.
- Production CSP limits scripts to same-origin assets, blocks objects and remote connections, and constrains images/media to local or blob sources. `style-src` permits inline styles because the UI and canvas layout use them; stylesheet content itself is bundled locally.
- The service worker only caches same-origin GET responses and excludes `/sw.js` from runtime caching.
- Unused default template icons were removed; the remaining PNG icons were inspected and use the RoomTone black/gold palette.

Residual security notes: this is a static client-side app with no server security headers, authentication, or encrypted-at-rest database. Anyone with access to the browser profile/site storage can inspect saved sessions. Treat IndexedDB as local convenience storage, not a secure archive.

## Verification performed

| Check | Result |
| --- | --- |
| `npx tsc -b --pretty false` | Pass |
| `npm run lint` | Pass |
| `npm test` | Pass — 4 files, 42 tests |
| `npm run build` | Pass — production bundle built |
| `npx playwright test --reporter=list` | Pass — 8/8 tests |
| `npm audit` | Pass — 0 vulnerabilities |
| `npm audit --omit=dev` | Pass — 0 vulnerabilities |
| Service-worker placeholders in `dist/sw.js` | None remain |
| Production CSP present in `dist/index.html` | Confirmed |
| PWA icon palette inspection | Black/gold; template favicon replaced |

Playwright coverage includes capture start/pause/resume and FFT changes; session recording, opt-in raw-audio export without JSON embedding, persistence, JSON/CSV export, rename, and delete; master-stop session saving; simulated permission denial and track disconnect; offline reload with hashed assets; and active-state overflow checks at 390/768/1280/1440 px.

Service-worker build versioning was also probed manually during implementation: a temporary source change altered the generated hash, and restoring the source restored the original hash (`changesOnBuild: true`, `restores: true`). This verifies build-time derivation, not a two-deployment browser cache replacement.

## Known limitations

- No calibrated dB SPL mode; measurements are dBFS and are relative to the digital input chain.
- Sample peak is not true peak. Event labels are heuristics and are not source identification or fault diagnosis.
- Real microphone accuracy, device gain/processing, physical hot-swap, installed-PWA lifecycle, and cache replacement across two real deployments are not verified.
- Screen-reader behavior, touch ergonomics, and iOS/iPadOS PWA behavior are not verified on physical assistive technology or devices.
- Firefox and Safari runtime behavior is not verified.
- WCAG 2.2 AA is a practical design target, not a certified conformance claim.
- Root-path deployment (`/`) is assumed by the manifest, service worker, and precache paths.

## Key deliverables

- `README.md` — setup, features, measurement definitions, privacy, PWA behavior, testing, architecture, limitations.
- `RESUME_PROMPT.md` — continuation context and constraints.
- `ROOMTONE_PROJECT_AUDIT.md` — original requirements baseline.
- `vite.config.ts` — unit-test scope, build-time service-worker manifest/hash, production CSP.
- `public/sw.js`, `public/manifest.json`, `public/favicon.svg`, `public/*.png` — offline shell and local identity.
- `src/hooks/useAudioAnalyzer.ts`, `src/lib/audio.ts`, `src/lib/dsp.ts`, `src/lib/session.ts`, `src/lib/storage.ts` — core measurement, session, and persistence logic.
- `src/components/SessionManager.tsx`, `src/hooks/useDialogFocus.ts` — sessions, comparison, exports, accessible dialogs.
- `playwright.config.ts`, `tests/e2e/app.spec.ts` — production-build browser verification.
