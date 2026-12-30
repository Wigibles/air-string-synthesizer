# Air String Synthesizer (Web / Mobile)

## What is this called?
Depending on the angle, engineers and creative coders usually call this one of the following:
* **Webcam-Tracked Air Instrument / Virtual Harp**
* **Gesture-Controlled String Synthesizer**
* **Computer Vision (CV) Musical Interface / AR Instrument**
* **Digital Musical Instrument (DMI)** using hand-landmark tracking

---

## Core Architecture
The app runs **three real-time loops** in the browser:

1. **Computer Vision (Hand Tracking)**
   * Uses `getUserMedia` with the front camera (`facingMode: 'user'`).
   * Runs **MediaPipe Hand Landmarker** (`@mediapipe/tasks-vision`) via WASM/WebGL to detect up to 2 hands (21 landmarks each, 42 points total).
   * Target performance on mobile: **25–30 fps** at `640x480` capture resolution.

2. **Gesture State Machine**
   * **Pinch Detection:** Computes Euclidean distance between thumb tip (landmark `4`) and index tip (landmark `8`), normalized by hand scale (wrist `0` to middle MCP `9`).
   * **Hysteresis:** Uses separate `PINCH_ON` (e.g. `0.22`) and `PINCH_OFF` (e.g. `0.30`) thresholds so noisy coordinates don't rapidly re-trigger notes.
   * **String Stretch & Tension:** When both hands pinch, a virtual string spans between the two pinch midpoints. Distance/stretch maps to pitch (e.g., quantized to a pentatonic scale or continuous pitch bend) and filter cutoff.
   * **Smoothing:** Apply a simple Exponential Moving Average (EMA) to landmark coordinates to reduce jitter.

3. **Audio Synthesis & HUD Rendering**
   * **Audio Engine:** **Web Audio API** (or **Tone.js**) using a plucked-string patch (triangle/sawtooth oscillator + low-pass filter envelope + light delay/reverb, or Karplus-Strong synthesis).
   * **Canvas Overlay:** A single full-screen HTML5 `<canvas>` that:
     * Mirrors the selfie video (`ctx.scale(-1, 1)`).
     * Draws the 21-point hand skeletons.
     * Renders the glowing string segment and current note label (e.g., `C5`).
     * Displays a compact **live tracking HUD** (FPS, hand count, point count, string count, and a rolling event log like `fingers touch -> pinch`).

---

## Mobile Web Requirements & Gotchas
* **HTTPS Required:** Mobile Safari and Chrome block camera access on plain `http://`. Test locally via a tunnel (Cloudflare Tunnel / ngrok) or deploy to Vercel / Netlify / GitHub Pages.
* **Audio Unlock Gesture:** Browsers mute Web Audio until a user gesture occurs. Provide a **"Start Camera & Audio"** button that calls `audioCtx.resume()` and initializes the camera together.
* **Inline Video:** Always add `playsinline muted autoplay` to the `<video>` element so iOS doesn't force fullscreen playback.
* **Orientation:** Landscape mode gives much more horizontal room to pull a virtual string between two hands.

---

## Suggested File Structure
```text
air-string-synth/
├── index.html      # Hidden <video>, full-viewport <canvas>, Start button
├── audio.js        # AudioContext, pluckString(freq, tension), scale quantization
└── app.js          # MediaPipe loop, pinch state machine, canvas drawing & HUD
```

---

## Build Milestones
1. [ ] Camera feed + mirrored canvas + 21-point MediaPipe hand skeleton rendering.
2. [ ] Pinch / release state machine with hysteresis logging to console.
3. [ ] Audio unlock button + single plucked note (`C4`–`C5`) triggered on pinch/release.
4. [ ] Two-hand string rendering between pinch points + stretch-to-pitch/filter mapping.
5. [ ] Live telemetry HUD overlay (FPS, latency, rolling gesture log).