# RoomTone — Resume Prompt

Copy everything below this line into a fresh AI session to continue exactly where we left off.

---

I'm building **RoomTone**, a room-ambient-sound monitor app in `C:\Users\Adin\Desktop\RoomTone` (Vite + React 19 + TypeScript). It will analyse the environment and recreate a 3d sound visualization as the final and best version.

## Project style
- Black background `#070709`, gold accent `#D4AF37`, Bahnschrift font (set in `src/index.css`)
- Full-screen fixed layout, absolute positioning
- 4 regions: visualizer (center), sound meter (center-right), start button (bottom-center), messages log (bottom-right)
- All regions styled in `src/App.css` with gold 1px borders

## Completed so far
1. **Layout skeleton** (`App.css` + `App.tsx`): `.viz-box`, `.meter-box`, `.start-btn`, `.messages-box` all positioned
2. **Start button** (`components/AudioControls.tsx`): working START↔STOP toggle using `useState`

## Remaining steps (in order)
3. **Messages log** — `components/MessagesLog.tsx`: a system-log panel (timestamped events like "mic started", "listening", errors). User types this.
4. **Mic wiring** — `hooks/useAudioAnalyzer.ts` + `lib/audio.ts` + `types/audio.ts`: getUserMedia → AudioContext → AnalyserNode. AI types this.
5. **Visualizer** — `components/Visualizer.tsx`: canvas frequency bars driven by AnalyserNode, animated with requestAnimationFrame. User types this (AI simplifies the math).
6. **Sound meter** — `components/SoundMeter.tsx`: vertical RMS level meter. AI types this.
7. **Wire together** — connect hook to App, pass analyser down to Visualizer + SoundMeter, feed log events to MessagesLog.
8. **Test** — `npm run dev`, grant mic permission, verify everything reacts.

## Teaching style (important — user is a beginner)
- **Line-by-line coaching**: give the user one small code block at a time, explain each line in plain human words, wait for "done" before continuing
- User types most of their own code; AI types the Web Audio / canvas-heavy parts
- Test in the browser after every step
- Keep explanations short and non-jargony
- The user said: "yes, but not all the code so I learn something"

Start at Step 3 (Messages log). Ask the user if they're ready before diving in.
