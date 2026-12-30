# Air String Synthesizer

A browser-based, webcam-tracked musical instrument (**virtual harp & gesture-controlled string synthesizer**) built with **MediaPipe Hand Landmarker** (`@mediapipe/tasks-vision`) and the **Web Audio API**.

**Live Demo:** [https://wigibles.github.io/air-string-synthesizer/](https://wigibles.github.io/air-string-synthesizer/)  
*(HTTPS enables webcam access on both mobile and desktop browsers.)*

## Features

- **Stretch String Mode**
  - Pinch thumb and index finger with one hand to pluck a note (`C4`–`C5`).
  - Pinch with both hands to span a glowing virtual string—stretch distance maps to pitch (quantized or continuous fretless), low-pass filter cutoff, and live hand vibrato.
- **Air Harp Modes**
  - **Aim & Pinch:** Hover your hand over one of 8 floating strings to lock the targeting reticle, then pinch to pluck cleanly without accidental neighbor strums.
  - **Free Strum:** Swipe across the strings for expressive glissandos with velocity response and stereo panning.
- **Follow-the-Glow Song Guide**
  - Built-in guided songs light up the next string in pulsing gold with lyric syllables and progress tracking:
    - *We Wish You a Merry Christmas*
    - *Jingle Bells*
    - *Twinkle Twinkle*
    - *Ode to Joy*
- **Web Audio Synthesis Engine**
  - **4 Timbres:** *Synth Harp*, *Karplus-Strong* (fractional-delay physical model), *Glass Bell* (FM), and *Bowed Pad*.
  - **8 Scales:** *C Major Pentatonic*, *A Minor Pentatonic*, *C Major*, *D Dorian*, *F Lydian*, *E Hirajoshi*, *Chromatic*, and *Continuous (Fretless)*.
  - **Harmonies & FX:** *Solo*, *Fifth*, *Octave*, *Scale Triad* (rolled chords), `-1 / 0 / +1` octave shift, stereo ping-pong delay, and procedural stereo room reverb.
- **Demo Mode & Keyboard Playability**
  - Play without a camera using mouse/multi-touch (hold `Shift` or enable **Lock Anchor** to pin Hand 1 in Stretch mode) or tap keys `1`–`8`.
- **Stabilized Hand Tracking & Live HUD**
  - Downscaled CV inference (`≤480px`), adaptive One-Euro-style smoothing, anti-teleport slot matching, perspective-invariant pinch ratio with live L/R threshold bars, 1-click pinch calibration, and full-FOV uncropped camera framing (with optional **Fill Screen** toggle).

## Run Locally

No build step or bundler is required—just serve the static files over HTTP:

```bash
python -m http.server 8765
```

Then open [http://127.0.0.1:8765/](http://127.0.0.1:8765/) in a modern browser.

*(For mobile webcam testing locally, use an HTTPS tunnel such as Cloudflare Tunnel or ngrok, or open the hosted GitHub Pages URL above.)*

## Files

```text
├── index.html                      # App shell, toolbar, Tune popover & inline SVG favicon
├── styles.css                      # Responsive dark studio styling & safe-area layout
├── audio.js                        # Scales, songs, harmonies & Web Audio synthesis engine
├── app.js                          # MediaPipe tracking, gesture state machine, canvas & HUD
└── air_string_synthesizer_spec.md  # Original architecture spec
```
