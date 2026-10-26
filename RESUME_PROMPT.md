# RoomTone — Resume Prompt

Copy everything below this line into a fresh session to continue from the verified release state.

---

I am finishing **RoomTone**, a local acoustic room analyzer in `C:\Users\Adin\Desktop\RoomTone` (React 19 + TypeScript + Vite, pure CSS).

## Current state

The seven-priority implementation from `ROOMTONE_PROJECT_AUDIT.md` is implemented. Read `ROOMTONE_RELEASE_REPORT.md` first for the verification record, then `README.md` for product and measurement definitions.

Key architecture:

- `src/App.tsx` owns view routing, header/nav, status notices, and panel composition.
- `src/hooks/useAudioAnalyzer.ts` owns capture, sessions, baselines, event detection, device loss, cleanup, and persistence lifecycle.
- `src/lib/audio.ts` owns `getUserMedia`, the `AudioContext`/`AnalyserNode` graph, the optional WebM `MediaRecorder`, and teardown.
- `src/lib/dsp.ts` owns dBFS/byte mapping, RMS/sample peak, FFT metrics, energy Leq, event detection, and ambient-change detection.
- `src/lib/session.ts` owns recording-scoped aggregation, timeline normalization, summary normalization, and sorting.
- `src/lib/storage.ts` owns IndexedDB `roomtone_acoustic_db` v2, legacy migration, session/baseline CRUD, and JSON/CSV/audio export.
- `src/components/SessionManager.tsx` owns saved-session inspection, comparison, accessible rename/delete dialogs, and exports.
- `public/sw.js` is a template; `vite.config.ts` injects the real hashed build assets and a content-derived cache name after each production build.
- `src/hooks/usePwaStatus.ts` owns install, offline, update detection, and update application.
- `src/hooks/useDialogFocus.ts` owns dialog focus trapping, Escape, initial focus, and restoration.

Visual identity is preserved: black `#070709`, gold `#D4AF37`, Bahnschrift, dense technical panels, pure CSS. Production builds also receive a generated strict Content-Security-Policy meta tag.

## Verification already run

- `npx tsc -b --pretty false` — pass.
- `npm run lint` — pass.
- `npm test` — 4 files, 42 tests pass.
- `npm run build` — pass; build-generated `dist/sw.js` contains the hashed JS/CSS precache manifest.
- `npm run test:e2e` / `npx playwright test` — 8 tests pass with installed Google Chrome and fake media devices.
- Browser coverage includes capture controls, FFT changes while active, session save/persistence/export/rename/delete, opt-in raw-audio export without JSON embedding, master-stop session saving, simulated permission denial and input disconnect, offline reload with hashed assets, and 390/768/1280/1440 px overflow checks in the active state.

## Important constraints

- Do not weaken TypeScript or ESLint, disable checks, or claim unexecuted checks passed.
- Do not add Tailwind or redesign the black-and-gold identity.
- Do not commit unless explicitly requested.
- Keep core analysis local; no remote APIs, telemetry, or cloud storage.
- Keep the root-path deployment assumption unless deployment requirements change.
- Preserve the legacy IndexedDB name so existing saved sessions survive.
- Measurement values are dBFS, not calibrated dB SPL. Sample peak is not true peak. Event labels are heuristics, not physical diagnosis.

## Remaining real-world verification

These were not tested here and must not be claimed as verified:

- real microphone accuracy and device-specific gain/processing
- dB SPL calibration
- physical device disconnect/hot-swap (automated test dispatches a synthetic `ended` event)
- screen-reader use
- installed PWA lifecycle
- iOS/iPadOS PWA behavior
- cache replacement across two real deployments (build-hash behavior is implemented and inspected, not browser-tested end-to-end)
- Firefox and Safari runtime behavior

## Next steps if continuing

1. Run the required checks again after any edit: `npx tsc -b --pretty false`, `npm run lint`, `npm test`, `npm run build`, `npm run test:e2e`.
2. If changing the service worker, keep build-time asset injection and content-derived cache versioning intact; verify `dist/sw.js` contains no `__BUILD_HASH__` or `__PRECACHE_ASSETS__` placeholders.
3. If changing session export, preserve CSV formula-injection protection and the BOM.
4. If changing session controls, preserve accessible in-app rename/delete dialogs and the persistent recording badge.
5. Do not describe simulated fake-microphone tests as real hardware validation.
