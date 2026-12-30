import { FilesetResolver, HandLandmarker } from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/vision_bundle.mjs';
import {
  AirStringAudio,
  SCALES,
  HARMONIES,
  SONGS,
  buildHarpStrings,
  getHarmonyMidis,
  mapHeightToSingleNote,
  mapStretchToNote,
  midiToNoteName,
} from './audio.js';

// Conditional polyfills for older browsers (only loaded when native support is missing)
if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
  import('https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js').catch(() => {});
}
if (!('commandForElement' in HTMLButtonElement.prototype)) {
  import('https://esm.run/invokers-polyfill').catch(() => {});
}

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm';
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const SLOT_TIMEOUT_MS = 260;
const MAX_SLOT_MATCH_DIST = 0.28;
const HANDEDNESS_PENALTY = 0.12;
const PINCH_COOLDOWN_MS = 110;
const MIN_STRETCH_PLUCK_MS = 75;
const MIN_STRUM_RETRIGGER_MS = 95;
const DEMO_DRAG_SPLIT_PX = 28;
const MAX_EVENT_LOG = 8;
const HUD_LOG_VISIBLE = 5;
const MAX_SPARKS = 60;
const CALIBRATION_DURATION_MS = 1600;
const HARP_STRING_COUNT = 8;

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

// DOM elements
const videoEl = document.getElementById('webcam');
const canvasEl = document.getElementById('stage-canvas');
const ctx = canvasEl.getContext('2d');
const srStatusEl = document.getElementById('sr-status');
const startOverlayEl = document.getElementById('start-overlay');
const httpsWarningEl = document.getElementById('https-warning');
const startStatusEl = document.getElementById('start-status');
const startBtn = document.getElementById('start-btn');
const demoBtn = document.getElementById('demo-btn');

const controlsBarEl = document.getElementById('controls-bar');
const playModeSelectEl = document.getElementById('play-mode-select');
const scaleSelectEl = document.getElementById('scale-select');
const timbreSelectEl = document.getElementById('timbre-select');
const songSelectEl = document.getElementById('song-select');
const muteBtn = document.getElementById('mute-btn');
const hudBtn = document.getElementById('hud-btn');
const tuneBtn = document.getElementById('tune-btn');
const collapseBarBtn = document.getElementById('collapse-bar-btn');
const expandBarBtn = document.getElementById('expand-bar-btn');
const stopBtn = document.getElementById('stop-btn');

const settingsPopoverEl = document.getElementById('settings-popover');
const closeSettingsBtn = document.getElementById('close-settings-btn');
const volumeSliderEl = document.getElementById('volume-slider');
const volumeValEl = document.getElementById('volume-val');
const reverbSliderEl = document.getElementById('reverb-slider');
const reverbValEl = document.getElementById('reverb-val');
const delaySliderEl = document.getElementById('delay-slider');
const delayValEl = document.getElementById('delay-val');
const harmonySelectEl = document.getElementById('harmony-select');
const octaveButtons = Array.from(document.querySelectorAll('[data-octave]'));

const pinchSliderEl = document.getElementById('pinch-slider');
const pinchValEl = document.getElementById('pinch-val');
const smoothSliderEl = document.getElementById('smooth-slider');
const smoothValEl = document.getElementById('smooth-val');
const mirrorBtn = document.getElementById('mirror-btn');
const fillCameraBtn = document.getElementById('fill-camera-btn');
const calibrateBtn = document.getElementById('calibrate-btn');
const lockAnchorBtn = document.getElementById('lock-anchor-btn');

const orientationHintEl = document.getElementById('orientation-hint');
const dismissHintBtn = document.getElementById('dismiss-hint-btn');

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const audio = new AirStringAudio();

// App runtime & configurable state
let mode = 'idle'; // 'idle' | 'camera' | 'demo'
let playMode = playModeSelectEl.value || 'stretch'; // 'stretch' | 'harp-pinch' | 'harp-strum'
let scaleKey = scaleSelectEl.value || 'pentatonic-c';
let harmonyKey = harmonySelectEl.value || 'solo';
let activeSongKey = songSelectEl.value || 'none';
let songStepIndex = 0;
let songCompleteUntilMs = 0;
let octaveShift = 0;
let pinchOn = parseFloat(pinchSliderEl.value) || 0.26;
let smoothBase = parseFloat(smoothSliderEl.value) || 0.38;
let mirrorCamera = true;
let fillCamera = false;
let lockAnchorDemo = false;
let showHud = true;
let toolbarCollapsed = false;

let handLandmarker = null;
let mediaStream = null;
let rafId = null;
let lastVideoTime = -1;
let lastDetectTs = 0;
let lastFrameMs = 0;
let fpsEma = 0;
let cvLatencyMs = 0;
let hintDismissed = false;
let lastSrAnnounceMs = 0;

// Offscreen downscaled CV canvas for fast, glitch-free MediaPipe inference
const cvCanvas = document.createElement('canvas');
const cvCtx = cvCanvas.getContext('2d', { willReadFrequently: false });

function isHarpMode() {
  return playMode === 'harp-pinch' || playMode === 'harp-strum';
}

// Calibration state
let calibrationEndMs = 0;
let calibrationMinRatio = Infinity;

// Canvas layout metrics (CSS pixels)
let canvasW = window.innerWidth;
let canvasH = window.innerHeight;
let videoTransform = { drawX: 0, drawY: 0, drawW: canvasW, drawH: canvasH };

// Tracking slots
const slots = [createSlot(0), createSlot(1)];

// Virtual stretch string state
const stringState = {
  active: false,
  p1: { x: 0, y: 0 },
  p2: { x: 0, y: 0 },
  prevMidY: null,
  tension: 0,
  freq: 261.63,
  midi: 60,
  label: 'C4',
  stepIndex: null,
  totalSteps: 11,
  cutoffHz: 1800,
  vibratoDepth: 4,
  vibAmp: 0,
  vibPhase: 0,
  lastPluckMs: 0,
};

// Air Harp strings
let harpStrings = [];

// Visual effects & telemetry log
const ripples = [];
const floatingNotes = [];
const afterglowStrings = [];
const sparks = [];
const eventLog = [];

// Demo pointer state
const activePointers = new Map();
const prevDemoPointers = new Map();
let demoHoverPos = null;
let mouseSplitAnchor = null;
let lockedAnchorPoint = null;

function createSlot(id) {
  return {
    id,
    active: false,
    lastSeenMs: 0,
    handedness: '',
    smoothed: null,
    screenPoints: null,
    prevTip: null,
    pinchRatio: 1,
    prevPinchRatio: 1,
    smoothedRatioInit: false,
    lastPinchMs: 0,
    aimedStringIndex: -1,
    isPinched: false,
    pinchMid: { x: 0, y: 0 },
    rawMidNorm: { x: 0.5, y: 0.5 },
  };
}

function resetSlot(slot) {
  slot.active = false;
  slot.lastSeenMs = 0;
  slot.handedness = '';
  slot.smoothed = null;
  slot.screenPoints = null;
  slot.prevTip = null;
  slot.pinchRatio = 1;
  slot.prevPinchRatio = 1;
  slot.smoothedRatioInit = false;
  slot.lastPinchMs = 0;
  slot.aimedStringIndex = -1;
  slot.isPinched = false;
  slot.pinchMid = { x: 0, y: 0 };
  slot.rawMidNorm = { x: 0.5, y: 0.5 };
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function getPinchOff() {
  return pinchOn + 0.09;
}

function logEvent(message, announce = false) {
  const now = new Date();
  const stamp = now.toTimeString().slice(0, 8);
  eventLog.push({ stamp, message });
  while (eventLog.length > MAX_EVENT_LOG) {
    eventLog.shift();
  }
  console.log(`[AirString] ${message}`);

  if (announce) {
    const t = performance.now();
    if (t - lastSrAnnounceMs > 380) {
      lastSrAnnounceMs = t;
      srStatusEl.textContent = message;
    }
  }
}

function setStatusMessage(text, isError = false) {
  if (!text) {
    startStatusEl.hidden = true;
    startStatusEl.textContent = '';
    startStatusEl.classList.remove('notice-error');
    return;
  }
  startStatusEl.hidden = false;
  startStatusEl.textContent = text;
  startStatusEl.classList.toggle('notice-error', isError);
}

function getSafeAreaInsets() {
  const cs = getComputedStyle(document.documentElement);
  return {
    top: parseFloat(cs.getPropertyValue('--safe-top')) || 0,
    right: parseFloat(cs.getPropertyValue('--safe-right')) || 0,
    bottom: parseFloat(cs.getPropertyValue('--safe-bottom')) || 0,
    left: parseFloat(cs.getPropertyValue('--safe-left')) || 0,
  };
}

function updateOrientationHint() {
  if (hintDismissed || mode === 'idle') {
    orientationHintEl.hidden = true;
    return;
  }
  const isPortrait = window.innerHeight > window.innerWidth;
  const isSmallOrTouch = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 700;
  orientationHintEl.hidden = !(isPortrait && isSmallOrTouch);
}

function rebuildHarpStrings() {
  const insets = getSafeAreaInsets();
  const defs = buildHarpStrings(scaleKey, HARP_STRING_COUNT, octaveShift);
  let leftX = Math.max(insets.left + 44, canvasW * 0.14);
  let rightX = Math.min(canvasW - insets.right - 44, canvasW * 0.86);
  let yTop = Math.max(insets.top + 86, canvasH * 0.14);
  let yBottom = Math.max(yTop + 120, canvasH - Math.max(insets.bottom + 84, 96));

  if (mode === 'camera' && !fillCamera && videoTransform.drawW > 0 && videoTransform.drawH > 0) {
    leftX = Math.max(insets.left + 32, videoTransform.drawX + videoTransform.drawW * 0.08);
    rightX = Math.min(canvasW - insets.right - 32, videoTransform.drawX + videoTransform.drawW * 0.92);
    yTop = Math.max(insets.top + 64, videoTransform.drawY + 32);
    yBottom = Math.max(
      yTop + 120,
      Math.min(canvasH - Math.max(insets.bottom + 84, 96), videoTransform.drawY + videoTransform.drawH - 24)
    );
  }

  harpStrings = defs.map((def, i) => {
    const frac = defs.length === 1 ? 0.5 : i / (defs.length - 1);
    const prev = harpStrings[i];
    return {
      ...def,
      x: leftX + (rightX - leftX) * frac,
      yTop,
      yBottom,
      vibAmp: prev ? prev.vibAmp : 0,
      vibPhase: prev ? prev.vibPhase : 0,
      glow: prev ? prev.glow : 0,
      lastPluckMs: prev ? prev.lastPluckMs : 0,
    };
  });
}

function resizeCanvas() {
  const rect = canvasEl.getBoundingClientRect();
  canvasW = Math.max(1, rect.width || window.innerWidth);
  canvasH = Math.max(1, rect.height || window.innerHeight);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvasEl.width = Math.floor(canvasW * dpr);
  canvasEl.height = Math.floor(canvasH * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  updateVideoTransform();
  rebuildHarpStrings();
  updateOrientationHint();
}

function updateVideoTransform() {
  const vw = videoEl.videoWidth || 640;
  const vh = videoEl.videoHeight || 480;
  const scale = fillCamera
    ? Math.max(canvasW / vw, canvasH / vh)
    : Math.min(canvasW / vw, canvasH / vh);
  const drawW = vw * scale;
  const drawH = vh * scale;
  videoTransform = {
    drawX: (canvasW - drawW) / 2,
    drawY: (canvasH - drawH) / 2,
    drawW,
    drawH,
  };
}

function landmarkToScreen(lm) {
  const xNorm = mirrorCamera ? 1 - lm.x : lm.x;
  return {
    x: videoTransform.drawX + xNorm * videoTransform.drawW,
    y: videoTransform.drawY + lm.y * videoTransform.drawH,
  };
}

function computeTension(p1, p2) {
  const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
  const activeW = mode === 'camera' ? Math.min(canvasW, videoTransform.drawW) : canvasW;
  const maxSpan = Math.max(220, Math.min(activeW * 0.72, 900));
  return clamp(dist / maxSpan, 0, 1);
}

function spawnRipple(x, y, color = '#38bdf8', maxRadius = 68) {
  ripples.push({ x, y, color, radius: 10, maxRadius, alpha: 0.95 });
}

function spawnFloatingNote(x, y, label, color = '#e0f2fe') {
  floatingNotes.push({ x, y, label, color, vy: -42, life: 0.95, maxLife: 0.95 });
}

function spawnSparks(x, y, color = '#38bdf8', count = 8) {
  if (reducedMotionQuery.matches) return;
  for (let i = 0; i < count; i += 1) {
    if (sparks.length >= MAX_SPARKS) sparks.shift();
    const angle = Math.random() * Math.PI * 2;
    const speed = 45 + Math.random() * 145;
    sparks.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 20,
      color,
      size: 1.8 + Math.random() * 2.2,
      life: 0.35 + Math.random() * 0.3,
      maxLife: 0.65,
    });
  }
}

function spawnAfterglow(p1, p2, vibAmp, tension, label) {
  afterglowStrings.push({
    p1: { x: p1.x, y: p1.y },
    p2: { x: p2.x, y: p2.y },
    vibAmp: Math.max(16, vibAmp),
    vibPhase: stringState.vibPhase,
    tension,
    label,
    life: 0.45,
    maxLife: 0.45,
  });
}

// Adaptive One-Euro-style smoothing: steady when still, snappy when moving fast
function smoothLandmarks(slot, rawLandmarks, dt) {
  if (!slot.smoothed) {
    slot.smoothed = rawLandmarks.map((pt) => ({ x: pt.x, y: pt.y, z: pt.z ?? 0 }));
    return;
  }
  const safeDt = Math.max(dt, 0.008);
  for (let i = 0; i < rawLandmarks.length; i += 1) {
    const prev = slot.smoothed[i];
    const next = rawLandmarks[i];
    const speed = Math.hypot(next.x - prev.x, next.y - prev.y) / safeDt;
    const alpha = clamp(smoothBase * 0.55 + Math.min(0.65, speed * 0.45), 0.14, 0.92);
    prev.x += alpha * (next.x - prev.x);
    prev.y += alpha * (next.y - prev.y);
    prev.z += alpha * ((next.z ?? 0) - prev.z);
  }
}

function findAimedHarpString(px, py) {
  if (harpStrings.length === 0) return -1;
  if (py < harpStrings[0].yTop - 36 || py > harpStrings[0].yBottom + 36) return -1;
  const spacing =
    harpStrings.length > 1
      ? Math.abs(harpStrings[1].x - harpStrings[0].x)
      : canvasW * 0.25;
  const maxDist = Math.max(48, spacing * 0.55);
  let bestIdx = -1;
  let bestDist = Infinity;
  for (let i = 0; i < harpStrings.length; i += 1) {
    const d = Math.abs(px - harpStrings[i].x);
    if (d < bestDist && d <= maxDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function triggerHarpString(s, crossY, velocity, nowMs) {
  if (nowMs - s.lastPluckMs < MIN_STRUM_RETRIGGER_MS) return;
  s.lastPluckMs = nowMs;

  const yNorm = clamp(1 - (crossY - s.yTop) / Math.max(1, s.yBottom - s.yTop), 0, 1);
  const tension = clamp(0.25 + yNorm * 0.65, 0, 1);
  const pan = clamp((s.x / Math.max(1, canvasW)) * 2 - 1, -0.8, 0.8);
  const midis = getHarmonyMidis(s.midi, scaleKey, harmonyKey, octaveShift);

  audio.pluckChord(midis, tension, { velocity, pan });

  const vibScale = reducedMotionQuery.matches ? 0.3 : 1;
  s.vibAmp = (14 + velocity * 14) * vibScale;
  s.glow = 1;

  const hue = 190 + (s.index / Math.max(1, harpStrings.length - 1)) * 115;
  const color = `hsl(${hue}, 95%, 72%)`;
  spawnSparks(s.x, crossY, color, 9);
  spawnRipple(s.x, crossY, color, 48);
  spawnFloatingNote(s.x, crossY - 22, s.label, color);
  logEvent(`strum -> ${s.label}`, true);

  // Advance Follow-the-Glow Song Guide if target string was played
  const song = activeSongKey !== 'none' ? SONGS[activeSongKey] : null;
  if (song && nowMs >= songCompleteUntilMs) {
    const targetStep = song.steps[songStepIndex];
    if (targetStep && s.index === targetStep[0]) {
      songStepIndex += 1;
      spawnSparks(s.x, s.yTop - 10, '#fbbf24', 12);
      if (songStepIndex >= song.steps.length) {
        songCompleteUntilMs = nowMs + 1800;
        songStepIndex = 0;
        spawnFloatingNote(canvasW * 0.5, Math.max(100, s.yTop + 40), 'Song Complete! ★', '#fde047');
        logEvent(`song complete -> ${song.name}!`, true);
      }
    }
  }
}

function checkStrumSegment(prevPt, currPt, dt, nowMs) {
  if (!prevPt || !currPt || harpStrings.length === 0) return;
  const dx = currPt.x - prevPt.x;
  if (Math.abs(dx) < 0.5) return;

  // Reject single-frame tracking teleports so hand re-entry never strums the whole harp
  const jump = Math.hypot(dx, currPt.y - prevPt.y);
  if (jump > canvasW * 0.28) return;

  const speed = jump / Math.max(dt, 0.008);
  const velocity = clamp(0.45 + speed / 1800, 0.45, 1.0);

  for (const s of harpStrings) {
    const crossedLeft = prevPt.x < s.x && currPt.x >= s.x;
    const crossedRight = prevPt.x > s.x && currPt.x <= s.x;
    if (!crossedLeft && !crossedRight) continue;

    const frac = (s.x - prevPt.x) / dx;
    const yAtCross = prevPt.y + (currPt.y - prevPt.y) * frac;
    if (yAtCross >= s.yTop - 10 && yAtCross <= s.yBottom + 10) {
      triggerHarpString(s, clamp(yAtCross, s.yTop, s.yBottom), velocity, nowMs);
    }
  }
}

function handSlotCost(rawLm, detHand, slot) {
  const w = rawLm[0];
  const s = slot.smoothed[0];
  const dist = Math.hypot(w.x - s.x, w.y - s.y);
  const handPenalty = detHand && slot.handedness && detHand !== slot.handedness ? HANDEDNESS_PENALTY : 0;
  return dist + handPenalty;
}

function assignHandsToSlots(landmarksList, handednessList, nowMs, dt) {
  const count = Math.min(landmarksList.length, 2);
  const assigned = [null, null];
  const detHands = [
    handednessList?.[0]?.[0]?.categoryName ?? '',
    handednessList?.[1]?.[0]?.categoryName ?? '',
  ];

  if (count === 1) {
    let bestSlot = -1;
    let bestCost = Infinity;
    for (let i = 0; i < 2; i += 1) {
      if (slots[i].active && slots[i].smoothed) {
        const c = handSlotCost(landmarksList[0], detHands[0], slots[i]);
        if (c < bestCost) {
          bestCost = c;
          bestSlot = i;
        }
      }
    }
    if (bestSlot !== -1 && bestCost <= MAX_SLOT_MATCH_DIST) {
      assigned[bestSlot] = 0;
    } else if (!slots[0].active) {
      assigned[0] = 0;
    } else if (!slots[1].active) {
      assigned[1] = 0;
    } else {
      const replaceIdx = slots[0].lastSeenMs <= slots[1].lastSeenMs ? 0 : 1;
      resetSlot(slots[replaceIdx]);
      assigned[replaceIdx] = 0;
    }
  } else if (count === 2) {
    if (slots[0].active && slots[1].active && slots[0].smoothed && slots[1].smoothed) {
      const straight =
        handSlotCost(landmarksList[0], detHands[0], slots[0]) +
        handSlotCost(landmarksList[1], detHands[1], slots[1]);
      const swapped =
        handSlotCost(landmarksList[0], detHands[0], slots[1]) +
        handSlotCost(landmarksList[1], detHands[1], slots[0]);
      if (straight <= swapped) {
        assigned[0] = 0;
        assigned[1] = 1;
      } else {
        assigned[0] = 1;
        assigned[1] = 0;
      }
      for (let i = 0; i < 2; i += 1) {
        const dIdx = assigned[i];
        if (handSlotCost(landmarksList[dIdx], detHands[dIdx], slots[i]) > MAX_SLOT_MATCH_DIST) {
          slots[i].smoothed = null;
          slots[i].prevTip = null;
        }
      }
    } else if (!slots[0].active && slots[1].active && slots[1].smoothed) {
      const c0 = handSlotCost(landmarksList[0], detHands[0], slots[1]);
      const c1 = handSlotCost(landmarksList[1], detHands[1], slots[1]);
      if (c1 < c0) {
        assigned[0] = 0;
        assigned[1] = 1;
      } else {
        assigned[0] = 1;
        assigned[1] = 0;
      }
      if (Math.min(c0, c1) > MAX_SLOT_MATCH_DIST) {
        slots[1].smoothed = null;
        slots[1].prevTip = null;
      }
    } else {
      assigned[0] = 0;
      assigned[1] = 1;
    }
  }

  const transitions = [];
  const aspect = (videoEl.videoWidth || 640) / (videoEl.videoHeight || 480);
  const pinchOff = getPinchOff();

  for (let i = 0; i < 2; i += 1) {
    const slot = slots[i];
    const detIdx = assigned[i];
    if (detIdx !== null) {
      const rawLm = landmarksList[detIdx];
      slot.active = true;
      slot.lastSeenMs = nowMs;
      slot.handedness = detHands[detIdx] || `H${i + 1}`;
      smoothLandmarks(slot, rawLm, dt);
      slot.screenPoints = slot.smoothed.map(landmarkToScreen);

      const currTip = slot.screenPoints[8];
      if (playMode === 'harp-strum' && slot.prevTip) {
        checkStrumSegment(slot.prevTip, currTip, dt, nowMs);
      }
      slot.prevTip = { x: currTip.x, y: currTip.y };

      const lm = slot.smoothed;
      const pinchDist = Math.hypot((lm[4].x - lm[8].x) * aspect, lm[4].y - lm[8].y);
      const palmLen = Math.hypot((lm[0].x - lm[9].x) * aspect, lm[0].y - lm[9].y);
      const palmWidth = Math.hypot((lm[5].x - lm[17].x) * aspect, lm[5].y - lm[17].y);
      const handScale = Math.max(palmLen, palmWidth * 1.15, 1e-4);
      const rawRatio = pinchDist / handScale;

      slot.prevPinchRatio = slot.pinchRatio;
      slot.pinchRatio = slot.smoothedRatioInit
        ? slot.pinchRatio + 0.55 * (rawRatio - slot.pinchRatio)
        : rawRatio;
      slot.smoothedRatioInit = true;

      if (calibrationEndMs > nowMs && slot.pinchRatio < calibrationMinRatio) {
        calibrationMinRatio = slot.pinchRatio;
      }

      slot.rawMidNorm.x = (lm[4].x + lm[8].x) * 0.5;
      slot.rawMidNorm.y = (lm[4].y + lm[8].y) * 0.5;
      slot.pinchMid.x = (slot.screenPoints[4].x + slot.screenPoints[8].x) * 0.5;
      slot.pinchMid.y = (slot.screenPoints[4].y + slot.screenPoints[8].y) * 0.5;

      if (playMode === 'harp-pinch') {
        slot.aimedStringIndex = findAimedHarpString(slot.pinchMid.x, slot.pinchMid.y);
      } else {
        slot.aimedStringIndex = -1;
      }

      const wasPinched = slot.isPinched;
      if (
        !slot.isPinched &&
        slot.pinchRatio <= pinchOn &&
        nowMs - slot.lastPinchMs >= PINCH_COOLDOWN_MS
      ) {
        slot.isPinched = true;
        slot.lastPinchMs = nowMs;
        const closingSpeed = Math.max(0, (slot.prevPinchRatio - slot.pinchRatio) / Math.max(dt, 0.016));
        const velocity = clamp(0.48 + closingSpeed * 0.16, 0.45, 1.0);
        transitions.push({ slot, type: 'pinch', velocity });
      } else if (slot.isPinched && slot.pinchRatio >= pinchOff) {
        slot.isPinched = false;
        transitions.push({ slot, type: 'release', velocity: 0.78 });
      }

      if (wasPinched && !slot.isPinched) {
        logEvent(`fingers open -> release (${slot.handedness})`);
      } else if (!wasPinched && slot.isPinched) {
        logEvent(`fingers touch -> pinch (${slot.handedness})`);
        if (playMode === 'harp-pinch' && slot.aimedStringIndex >= 0) {
          const target = harpStrings[slot.aimedStringIndex];
          if (target) {
            const vel = transitions[transitions.length - 1]?.velocity ?? 0.8;
            triggerHarpString(
              target,
              clamp(slot.pinchMid.y, target.yTop, target.yBottom),
              vel,
              nowMs
            );
          }
        }
      }
    } else if (slot.active) {
      // Clear previous fingertip immediately so re-detection never fires a phantom strum
      slot.prevTip = null;
      slot.aimedStringIndex = -1;
      if (nowMs - slot.lastSeenMs > SLOT_TIMEOUT_MS) {
        if (slot.isPinched) {
          slot.isPinched = false;
          transitions.push({ slot, type: 'release', velocity: 0.85 });
          logEvent(`hand lost -> release (${slot.handedness})`);
        }
        resetSlot(slot);
      }
    }
  }

  // Finalize calibration window
  if (calibrationEndMs > 0 && nowMs >= calibrationEndMs) {
    calibrationEndMs = 0;
    if (calibrationMinRatio < Infinity && calibrationMinRatio < 0.45) {
      pinchOn = clamp(Math.round(calibrationMinRatio * 1.28 * 100) / 100, 0.16, 0.40);
      pinchSliderEl.value = pinchOn.toFixed(2);
      pinchValEl.textContent = pinchOn.toFixed(2);
      logEvent(`calibrated pinch -> ${pinchOn.toFixed(2)}`, true);
    } else {
      logEvent('calibration cancelled (no pinch seen)', true);
    }
  }

  if (playMode === 'stretch') {
    processMusicalState(transitions, nowMs, dt);
  } else if (stringState.active) {
    audio.stopSustainedString(false);
    stringState.active = false;
    stringState.stepIndex = null;
    stringState.prevMidY = null;
  }
}

function processMusicalState(transitions, nowMs, dt) {
  const pinchedSlots = slots.filter((s) => s.active && s.isPinched);
  const wasStringActive = stringState.active;

  // Single-hand pinch pluck when fewer than 2 hands are pinched
  if (pinchedSlots.length < 2) {
    for (const tr of transitions) {
      if (tr.type === 'pinch' && pinchedSlots.length === 1) {
        const note = mapHeightToSingleNote(tr.slot.rawMidNorm.y, scaleKey, octaveShift);
        const midis = getHarmonyMidis(note.midi, scaleKey, harmonyKey, octaveShift);
        const pan = clamp((tr.slot.pinchMid.x / Math.max(1, canvasW)) * 2 - 1, -0.75, 0.75);
        audio.pluckChord(midis, 0.45, { velocity: tr.velocity ?? 0.78, pan });
        const color = tr.slot.id === 0 ? '#38bdf8' : '#c084fc';
        spawnRipple(tr.slot.pinchMid.x, tr.slot.pinchMid.y, color, 74);
        spawnSparks(tr.slot.pinchMid.x, tr.slot.pinchMid.y, color, 8);
        spawnFloatingNote(tr.slot.pinchMid.x, tr.slot.pinchMid.y - 26, note.label, color);
        logEvent(`pluck ${note.label} (1-hand)`, true);
      }
    }
  }

  if (pinchedSlots.length === 2) {
    const sA = pinchedSlots[0];
    const sB = pinchedSlots[1];
    const p1 = sA.pinchMid;
    const p2 = sB.pinchMid;
    const tension = computeTension(p1, p2);
    const scale = SCALES[scaleKey] ?? SCALES['pentatonic-c'];
    const midX = (p1.x + p2.x) * 0.5;
    const midY = (p1.y + p2.y) * 0.5;
    const pan = clamp((midX / Math.max(1, canvasW)) * 2 - 1, -0.6, 0.6);

    stringState.p1.x = p1.x;
    stringState.p1.y = p1.y;
    stringState.p2.x = p2.x;
    stringState.p2.y = p2.y;
    stringState.tension = tension;

    // Live vibrato detection from hand vertical micro-shake
    if (stringState.prevMidY !== null && dt > 0) {
      const vy = Math.abs(midY - stringState.prevMidY) / Math.max(dt, 0.012);
      const targetVib = clamp(4 + (vy / 280) * 20, 4, 26);
      stringState.vibratoDepth += 0.14 * (targetVib - stringState.vibratoDepth);
    } else {
      stringState.vibratoDepth = 4;
    }
    stringState.prevMidY = midY;

    if (!wasStringActive) {
      const note = mapStretchToNote(tension, scaleKey, null, octaveShift);
      stringState.active = true;
      stringState.freq = note.freq;
      stringState.midi = note.midi;
      stringState.label = note.label;
      stringState.stepIndex = note.stepIndex;
      stringState.totalSteps = note.totalSteps;
      stringState.cutoffHz = note.cutoffHz;
      stringState.vibAmp = reducedMotionQuery.matches ? 5 : 22;
      stringState.lastPluckMs = nowMs;

      if (scale.continuous) {
        audio.pluckString(note.freq, tension, { velocity: 0.55, duration: 0.9, pan });
        audio.startSustainedString(note.freq, tension, pan);
      } else {
        const midis = getHarmonyMidis(note.midi, scaleKey, harmonyKey, octaveShift);
        audio.pluckChord(midis, tension, { velocity: 0.85, pan });
      }

      spawnRipple(p1.x, p1.y, '#38bdf8', 62);
      spawnRipple(p2.x, p2.y, '#c084fc', 62);
      spawnSparks(midX, midY, '#7dd3fc', 12);
      logEvent(`string formed -> ${note.label}`, true);
    } else {
      const note = mapStretchToNote(tension, scaleKey, stringState.stepIndex, octaveShift);
      stringState.cutoffHz = note.cutoffHz;
      stringState.totalSteps = note.totalSteps;

      if (scale.continuous) {
        stringState.freq = note.freq;
        stringState.midi = note.midi;
        stringState.label = note.label;
        stringState.stepIndex = null;
        audio.updateSustainedString(note.freq, tension, note.cutoffHz, stringState.vibratoDepth, pan);
      } else if (
        note.stepIndex !== stringState.stepIndex &&
        nowMs - stringState.lastPluckMs >= MIN_STRETCH_PLUCK_MS
      ) {
        stringState.freq = note.freq;
        stringState.midi = note.midi;
        stringState.label = note.label;
        stringState.stepIndex = note.stepIndex;
        stringState.vibAmp = reducedMotionQuery.matches ? 4 : 18;
        stringState.lastPluckMs = nowMs;
        const midis = getHarmonyMidis(note.midi, scaleKey, harmonyKey, octaveShift);
        audio.pluckChord(midis, tension, { velocity: 0.78, pan });
        spawnSparks(midX, midY, `hsl(${195 + tension * 105}, 95%, 72%)`, 7);
        logEvent(`stretch -> ${note.label}`, true);
      }
    }
  } else if (wasStringActive) {
    const scale = SCALES[scaleKey] ?? SCALES['pentatonic-c'];
    const releaseLabel = stringState.label;
    const releaseFreq = stringState.freq;
    const releaseTension = clamp(stringState.tension + 0.15, 0, 1);

    spawnAfterglow(stringState.p1, stringState.p2, 26, stringState.tension, releaseLabel);
    const midX = (stringState.p1.x + stringState.p2.x) * 0.5;
    const midY = (stringState.p1.y + stringState.p2.y) * 0.5;
    spawnSparks(midX, midY, '#f0abfc', 12);
    spawnFloatingNote(midX, midY - 22, `${releaseLabel}!`, '#f0abfc');

    if (scale.continuous) {
      audio.stopSustainedString(true);
    } else {
      const midis = getHarmonyMidis(stringState.midi, scaleKey, harmonyKey, octaveShift);
      audio.pluckChord(midis, releaseTension, { velocity: 0.88, duration: 1.5 });
    }

    stringState.active = false;
    stringState.stepIndex = null;
    stringState.prevMidY = null;
    stringState.vibAmp = 0;
    logEvent(`string release -> ${releaseLabel}`, true);
  }
}

// Synthetic 21-point hand skeleton around a pinch point for Demo Mode
function buildSyntheticHand(px, py, sideSign = 1) {
  const wrist = { x: px + sideSign * 26, y: py + 94 };
  return [
    wrist,
    { x: px + sideSign * 30, y: py + 62 },
    { x: px + sideSign * 24, y: py + 36 },
    { x: px + sideSign * 14, y: py + 16 },
    { x: px + sideSign * 3, y: py + 2 },
    { x: px + sideSign * 10, y: py + 44 },
    { x: px + sideSign * 6, y: py + 22 },
    { x: px + sideSign * 1, y: py + 8 },
    { x: px - sideSign * 2, y: py - 2 },
    { x: px + sideSign * 26, y: py + 38 },
    { x: px + sideSign * 30, y: py + 12 },
    { x: px + sideSign * 32, y: py - 8 },
    { x: px + sideSign * 34, y: py - 24 },
    { x: px + sideSign * 42, y: py + 44 },
    { x: px + sideSign * 48, y: py + 20 },
    { x: px + sideSign * 52, y: py + 2 },
    { x: px + sideSign * 55, y: py - 12 },
    { x: px + sideSign * 56, y: py + 54 },
    { x: px + sideSign * 64, y: py + 34 },
    { x: px + sideSign * 69, y: py + 18 },
    { x: px + sideSign * 73, y: py + 6 },
  ];
}

function updateDemoHands(nowMs, dt) {
  const entries = Array.from(activePointers.entries());
  const transitions = [];

  if (playMode === 'harp-strum') {
    for (const [id, pt] of entries) {
      const prev = prevDemoPointers.get(id);
      if (prev) {
        checkStrumSegment(prev, pt, dt, nowMs);
      }
      prevDemoPointers.set(id, { x: pt.x, y: pt.y });
    }
    for (const prevId of Array.from(prevDemoPointers.keys())) {
      if (!activePointers.has(prevId)) {
        prevDemoPointers.delete(prevId);
      }
    }
  }

  const pointers = entries.map(([, pt]) => pt);
  const targets = [null, null];

  if (isHarpMode()) {
    for (let i = 0; i < Math.min(2, pointers.length); i += 1) {
      targets[i] = {
        x: pointers[i].x,
        y: pointers[i].y,
        label: i === 0 ? 'Demo-L' : 'Demo-R',
        side: i === 0 ? -1 : 1,
        pinched: playMode === 'harp-pinch',
      };
    }
    if (pointers.length === 0 && playMode === 'harp-pinch' && demoHoverPos) {
      targets[0] = {
        x: demoHoverPos.x,
        y: demoHoverPos.y,
        label: 'Aim',
        side: -1,
        pinched: false,
      };
    }
  } else if (pointers.length >= 2) {
    targets[0] = { x: pointers[0].x, y: pointers[0].y, label: 'Demo-L', side: -1, pinched: true };
    targets[1] = { x: pointers[1].x, y: pointers[1].y, label: 'Demo-R', side: 1, pinched: true };
  } else if (pointers.length === 1) {
    const p = pointers[0];
    const anchor = lockedAnchorPoint ?? mouseSplitAnchor;
    if (anchor) {
      const dist = Math.hypot(p.x - anchor.x, p.y - anchor.y);
      if (dist > DEMO_DRAG_SPLIT_PX || lockedAnchorPoint) {
        const leftIsAnchor = anchor.x <= p.x;
        targets[0] = {
          x: anchor.x,
          y: anchor.y,
          label: leftIsAnchor ? 'Demo-L' : 'Demo-R',
          side: leftIsAnchor ? -1 : 1,
          pinched: true,
        };
        targets[1] = {
          x: p.x,
          y: p.y,
          label: leftIsAnchor ? 'Demo-R' : 'Demo-L',
          side: leftIsAnchor ? 1 : -1,
          pinched: true,
        };
      } else {
        targets[0] = { x: p.x, y: p.y, label: 'Demo-1', side: -1, pinched: true };
      }
    } else {
      targets[0] = { x: p.x, y: p.y, label: 'Demo-1', side: -1, pinched: true };
    }
  } else if (lockedAnchorPoint) {
    targets[0] = {
      x: lockedAnchorPoint.x,
      y: lockedAnchorPoint.y,
      label: 'Anchor',
      side: -1,
      pinched: true,
    };
  }

  for (let i = 0; i < 2; i += 1) {
    const slot = slots[i];
    const target = targets[i];
    if (target) {
      const wasPinched = slot.isPinched;
      slot.active = true;
      slot.lastSeenMs = nowMs;
      slot.handedness = target.label;
      slot.screenPoints = buildSyntheticHand(target.x, target.y, target.side);
      slot.pinchRatio = target.pinched ? 0.08 : 0.42;
      slot.pinchMid.x = target.x;
      slot.pinchMid.y = target.y;
      slot.rawMidNorm.x = clamp(target.x / canvasW, 0, 1);
      slot.rawMidNorm.y = clamp(target.y / canvasH, 0, 1);
      slot.aimedStringIndex = playMode === 'harp-pinch' ? findAimedHarpString(target.x, target.y) : -1;
      slot.isPinched = target.pinched;
      if (!wasPinched && target.pinched) {
        transitions.push({ slot, type: 'pinch', velocity: 0.8 });
        logEvent(`fingers touch -> pinch (${slot.handedness})`);
      }
    } else if (slot.active) {
      const wasPinched = slot.isPinched;
      slot.isPinched = false;
      if (wasPinched) {
        transitions.push({ slot, type: 'release', velocity: 0.85 });
        logEvent(`fingers open -> release (${slot.handedness})`);
      }
      resetSlot(slot);
    }
  }

  if (playMode === 'stretch') {
    processMusicalState(transitions, nowMs, dt);
  }
}

// Rendering helpers
function drawRoundedRect(x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawBackground() {
  const grad = ctx.createRadialGradient(
    canvasW * 0.5,
    canvasH * 0.44,
    24,
    canvasW * 0.5,
    canvasH * 0.5,
    Math.max(canvasW, canvasH) * 0.72
  );
  grad.addColorStop(0, '#101b33');
  grad.addColorStop(0.55, '#091020');
  grad.addColorStop(1, '#050811');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvasW, canvasH);

  if (mode === 'camera' && videoEl.readyState >= 2) {
    ctx.save();
    if (mirrorCamera) {
      ctx.translate(canvasW, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(
        videoEl,
        canvasW - videoTransform.drawX - videoTransform.drawW,
        videoTransform.drawY,
        videoTransform.drawW,
        videoTransform.drawH
      );
    } else {
      ctx.drawImage(
        videoEl,
        videoTransform.drawX,
        videoTransform.drawY,
        videoTransform.drawW,
        videoTransform.drawH
      );
    }
    ctx.restore();

    ctx.fillStyle = 'rgba(8, 12, 22, 0.22)';
    ctx.fillRect(
      videoTransform.drawX,
      videoTransform.drawY,
      videoTransform.drawW,
      videoTransform.drawH
    );

    if (!fillCamera) {
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 1;
      ctx.strokeRect(
        videoTransform.drawX,
        videoTransform.drawY,
        videoTransform.drawW,
        videoTransform.drawH
      );
      ctx.restore();
    }
  } else {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.06)';
    ctx.lineWidth = 1;
    const step = 64;
    for (let x = step; x < canvasW; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvasH);
      ctx.stroke();
    }
    for (let y = step; y < canvasH; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(canvasW, y);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawHandSkeleton(slot) {
  const pts = slot.screenPoints;
  if (!pts || pts.length < 21) return;

  const isPinched = slot.isPinched;
  const isRight = slot.id === 1 || slot.handedness === 'Right' || slot.handedness === 'Demo-R';
  const baseHex = isRight ? '#c084fc' : '#38bdf8';
  const baseRgba = isRight ? '192, 132, 252' : '56, 189, 248';

  ctx.save();
  ctx.strokeStyle = isPinched ? `rgba(${baseRgba}, 0.9)` : `rgba(${baseRgba}, 0.52)`;
  ctx.lineWidth = isPinched ? 2.5 : 1.7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const [a, b] of HAND_CONNECTIONS) {
    ctx.moveTo(pts[a].x, pts[a].y);
    ctx.lineTo(pts[b].x, pts[b].y);
  }
  ctx.stroke();

  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i];
    const isTip = i === 4 || i === 8;
    ctx.beginPath();
    ctx.arc(p.x, p.y, isTip ? 5.6 : 2.9, 0, Math.PI * 2);
    ctx.fillStyle = isTip ? (isPinched ? '#f8fafc' : baseHex) : 'rgba(226, 232, 240, 0.85)';
    if (isTip) {
      ctx.shadowColor = baseHex;
      ctx.shadowBlur = isPinched ? 12 : 6;
    } else {
      ctx.shadowBlur = 0;
    }
    ctx.fill();
  }

  // Radial pinch progress ring around midpoint
  if (playMode === 'stretch' || playMode === 'harp-pinch') {
    const mx = slot.pinchMid.x;
    const my = slot.pinchMid.y;
    const closeness = clamp(1 - (slot.pinchRatio - pinchOn) / 0.52, 0, 1);
    const ringRadius = isPinched ? 14 : 26 - closeness * 10;

    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(mx, my, ringRadius, 0, Math.PI * 2);
    if (isPinched) {
      ctx.fillStyle = `rgba(${baseRgba}, 0.26)`;
      ctx.fill();
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    } else {
      ctx.strokeStyle = `rgba(${baseRgba}, 0.25)`;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(mx, my, ringRadius, -Math.PI / 2, -Math.PI / 2 + closeness * Math.PI * 2);
      ctx.strokeStyle = baseHex;
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawHarpStrings(dt, nowMs) {
  if (!isHarpMode()) return;

  const song = activeSongKey !== 'none' ? SONGS[activeSongKey] : null;
  const targetStep = song && nowMs >= songCompleteUntilMs ? song.steps[songStepIndex] : null;
  const nextStep = song && nowMs >= songCompleteUntilMs ? song.steps[songStepIndex + 1] : null;
  const targetIdx = targetStep ? targetStep[0] : -1;
  const nextIdx = nextStep ? nextStep[0] : -1;
  const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.008);

  const aimedBy = new Map();
  if (playMode === 'harp-pinch') {
    for (const slot of slots) {
      if (slot.active && slot.aimedStringIndex >= 0) {
        aimedBy.set(slot.aimedStringIndex, slot);
      }
    }
  }

  const segments = 28;
  for (let i = 0; i < harpStrings.length; i += 1) {
    const s = harpStrings[i];
    s.vibPhase += dt * (42 + i * 7);
    s.vibAmp *= Math.pow(0.08, dt);
    s.glow = Math.max(0, s.glow - dt * 2.2);

    const isTarget = i === targetIdx;
    const isNext = !isTarget && i === nextIdx;
    const aimedSlot = aimedBy.get(i);

    const hue = isTarget ? 45 : 190 + (i / Math.max(1, harpStrings.length - 1)) * 115;
    const baseAlpha = isTarget ? 0.85 + pulse * 0.15 : 0.42 + s.glow * 0.58;
    const strokeCol = `hsla(${hue}, 95%, ${isTarget ? 70 + pulse * 14 : 66 + s.glow * 24}%, ${baseAlpha})`;
    const glowCol = isTarget
      ? `hsla(45, 98%, 62%, ${0.7 + pulse * 0.3})`
      : `hsla(${hue}, 95%, 60%, ${0.55 + s.glow * 0.45})`;
    const height = s.yBottom - s.yTop;

    ctx.save();
    ctx.beginPath();
    for (let k = 0; k <= segments; k += 1) {
      const t = k / segments;
      const disp = Math.sin(Math.PI * t) * s.vibAmp * Math.sin(s.vibPhase);
      const x = s.x + disp;
      const y = s.yTop + height * t;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }

    ctx.strokeStyle = glowCol;
    ctx.lineWidth = (isTarget ? 5 + pulse * 3 : 2) + s.glow * 5;
    ctx.shadowColor = glowCol;
    ctx.shadowBlur = (isTarget ? 22 : 10) + s.glow * 20;
    ctx.stroke();

    ctx.strokeStyle = s.glow > 0.25 || isTarget ? '#fffbeb' : strokeCol;
    ctx.lineWidth = (isTarget ? 2.6 : 1.6) + s.glow * 1.4;
    ctx.shadowBlur = isTarget ? 12 : s.glow * 8;
    ctx.stroke();

    // Top & bottom anchors
    ctx.shadowBlur = 0;
    ctx.fillStyle = isTarget ? '#fde047' : strokeCol;
    ctx.beginPath();
    ctx.arc(s.x, s.yTop, isTarget ? 5.5 : 3.5, 0, Math.PI * 2);
    ctx.arc(s.x, s.yBottom, isTarget ? 5.5 : 3.5, 0, Math.PI * 2);
    ctx.fill();

    // Upcoming next-note preview halo
    if (isNext) {
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(s.x, s.yTop, 11, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Target beacon & lyric syllable above the glowing string
    if (isTarget) {
      const beaconY = s.yTop - 36 - pulse * 5;
      ctx.fillStyle = '#fbbf24';
      ctx.shadowColor = 'rgba(251, 191, 36, 0.85)';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(s.x, beaconY + 10);
      ctx.lineTo(s.x - 8, beaconY - 2);
      ctx.lineTo(s.x + 8, beaconY - 2);
      ctx.closePath();
      ctx.fill();

      ctx.shadowBlur = 0;
      ctx.font = '700 12.5px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#fef08a';
      ctx.fillText(targetStep[1], s.x, beaconY - 6);
    }

    // Aim-and-Pinch targeting reticle locked onto string
    if (aimedSlot) {
      const ry = clamp(aimedSlot.pinchMid.y, s.yTop, s.yBottom);
      const rColor = aimedSlot.id === 1 ? '#c084fc' : '#38bdf8';
      ctx.strokeStyle = aimedSlot.isPinched ? '#4ade80' : rColor;
      ctx.lineWidth = 2.4;
      ctx.shadowColor = rColor;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(s.x, ry, 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(s.x, ry, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Note badge + key number
    ctx.shadowBlur = 0;
    ctx.font = '700 12px ui-monospace, "Cascadia Code", Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = isTarget ? '#fef08a' : aimedSlot || s.glow > 0.2 ? '#ffffff' : `hsla(${hue}, 90%, 82%, 0.85)`;
    ctx.fillText(s.label, s.x, s.yTop - 10);

    ctx.font = '600 10.5px ui-monospace, "Cascadia Code", Menlo, monospace';
    ctx.textBaseline = 'top';
    ctx.fillStyle = isTarget ? '#fde047' : 'rgba(148, 163, 184, 0.72)';
    ctx.fillText(`${i + 1}`, s.x, s.yBottom + 8);
    ctx.restore();
  }
}

function drawSongBanner(nowMs) {
  if (activeSongKey === 'none' || !isHarpMode()) return;
  const song = SONGS[activeSongKey];
  if (!song) return;

  const insets = getSafeAreaInsets();
  const isComplete = nowMs < songCompleteUntilMs;
  const bw = Math.min(340, canvasW - 32);
  const bh = 54;
  const bx = Math.max(showHud ? 320 : 16, (canvasW - bw) / 2);
  const clampedBx = Math.min(bx, canvasW - bw - Math.max(12, insets.right + 12));
  const by = Math.max(12, insets.top + 12);

  if (canvasW < 680 && showHud) {
    // Tuck cleanly below top-left corner on narrow screens so it won't overlap HUD
    return;
  }

  ctx.save();
  drawRoundedRect(clampedBx, by, bw, bh, 12);
  ctx.fillStyle = 'rgba(11, 17, 32, 0.86)';
  ctx.fill();
  ctx.strokeStyle = isComplete ? 'rgba(74, 222, 128, 0.65)' : 'rgba(251, 191, 36, 0.55)';
  ctx.lineWidth = 1.3;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = '700 12px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.fillStyle = '#fde68a';
  ctx.fillText(song.name, clampedBx + bw / 2, by + 8, bw - 24);

  if (isComplete) {
    ctx.font = '700 13px ui-monospace, "Cascadia Code", Menlo, monospace';
    ctx.fillStyle = '#4ade80';
    ctx.fillText('Song Complete! ★ Play again?', clampedBx + bw / 2, by + 26, bw - 24);
  } else {
    const step = song.steps[songStepIndex];
    const targetStr = harpStrings[step[0]];
    const noteName = targetStr ? targetStr.label : '';
    const keyNum = step[0] + 1;
    ctx.font = '600 12px ui-monospace, "Cascadia Code", Menlo, monospace';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(
      `NEXT: "${step[1]}" · ${noteName} (Key ${keyNum})  [${songStepIndex + 1}/${song.steps.length}]`,
      clampedBx + bw / 2,
      by + 25,
      bw - 20
    );
  }

  const barX = clampedBx + 14;
  const barY = by + 44;
  const barW = bw - 28;
  const frac = isComplete ? 1 : songStepIndex / Math.max(1, song.steps.length);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.24)';
  ctx.fillRect(barX, barY, barW, 4);
  ctx.fillStyle = isComplete ? '#4ade80' : '#fbbf24';
  ctx.fillRect(barX, barY, barW * frac, 4);
  ctx.restore();
}

function drawVibratingString(p1, p2, vibAmp, vibPhase, tension, alpha = 1, label = null, totalSteps = 0, activeStep = null) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.max(1, Math.hypot(dx, dy));
  const nx = -dy / len;
  const ny = dx / len;
  const segments = 52;

  const hue = 195 + tension * 105;
  const coreColor = `hsla(${hue}, 96%, 78%, ${alpha})`;
  const glowColor = `hsla(${hue}, 95%, 60%, ${alpha * 0.85})`;

  const traceWave = (ampScale, overtoneScale) => {
    ctx.beginPath();
    for (let i = 0; i <= segments; i += 1) {
      const t = i / segments;
      const env = Math.sin(Math.PI * t);
      const disp =
        env *
        vibAmp *
        ampScale *
        (Math.sin(vibPhase) + overtoneScale * Math.sin(Math.PI * t * 2) * Math.sin(vibPhase * 1.9));
      const x = p1.x + dx * t + nx * disp;
      const y = p1.y + dy * t + ny * disp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  };

  ctx.save();
  ctx.lineCap = 'round';

  // Harmonic fret ticks along string for quantized scales
  if (alpha > 0.6 && totalSteps > 1) {
    ctx.strokeStyle = `rgba(226, 232, 240, ${0.26 * alpha})`;
    ctx.lineWidth = 1.2;
    for (let k = 1; k < totalSteps - 1; k += 1) {
      const t = k / (totalSteps - 1);
      const tx = p1.x + dx * t;
      const ty = p1.y + dy * t;
      const tickLen = k === activeStep ? 9 : 4.5;
      ctx.beginPath();
      ctx.moveTo(tx - nx * tickLen, ty - ny * tickLen);
      ctx.lineTo(tx + nx * tickLen, ty + ny * tickLen);
      ctx.stroke();
    }
  }

  // Outer glow pass
  traceWave(1.0, 0.25);
  ctx.strokeStyle = glowColor;
  ctx.lineWidth = 10 + tension * 6;
  ctx.shadowColor = glowColor;
  ctx.shadowBlur = 24;
  ctx.globalAlpha = 0.35 * alpha;
  ctx.stroke();

  // Secondary overtone shimmer
  traceWave(0.65, 0.55);
  ctx.globalAlpha = 0.72 * alpha;
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = `hsla(${(hue + 28) % 360}, 95%, 72%, ${alpha})`;
  ctx.stroke();

  // Crisp hot core
  traceWave(1.0, 0.2);
  ctx.globalAlpha = alpha;
  ctx.shadowBlur = 12;
  ctx.lineWidth = 2.2 + tension * 1.2;
  ctx.strokeStyle = '#f8fafc';
  ctx.stroke();

  // Endpoint halos
  for (const pt of [p1, p2]) {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 11, 0, Math.PI * 2);
    ctx.fillStyle = coreColor;
    ctx.globalAlpha = 0.35 * alpha;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = alpha;
    ctx.fill();
  }

  // Note & tension pill + scale-degree dot strip at midpoint
  if (label && alpha > 0.4) {
    const mx = (p1.x + p2.x) * 0.5;
    const my = (p1.y + p2.y) * 0.5 - 38;
    const freqText = `${Math.round(stringState.freq)} Hz`;
    const pillText = `${label} · ${freqText}`;

    ctx.shadowBlur = 0;
    ctx.font = '700 14px ui-monospace, "Cascadia Code", Menlo, monospace';
    const textW = ctx.measureText(pillText).width;
    const pw = Math.max(122, textW + 28);
    const hasDots = totalSteps > 1 && totalSteps <= 25;
    const ph = hasDots ? 46 : 34;
    const px = clamp(mx - pw / 2, 12, canvasW - pw - 12);
    const py = clamp(my - ph / 2, 12, canvasH - ph - 82);

    ctx.globalAlpha = 0.94 * alpha;
    drawRoundedRect(px, py, pw, ph, 10);
    ctx.fillStyle = 'rgba(10, 16, 30, 0.9)';
    ctx.fill();
    ctx.strokeStyle = glowColor;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, px + pw / 2, py + 13);

    // Compact tension meter bar
    const barX = px + 10;
    const barY = py + 24;
    const barW = pw - 20;
    ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.fillRect(barX, barY, barW, 4);
    ctx.fillStyle = coreColor;
    ctx.fillRect(barX, barY, barW * tension, 4);

    // Scale-degree dot strip
    if (hasDots) {
      const dotY = py + 37;
      const dotSpan = barW;
      for (let d = 0; d < totalSteps; d += 1) {
        const dxDot = totalSteps === 1 ? px + pw / 2 : barX + (d / (totalSteps - 1)) * dotSpan;
        const isActive = d === activeStep;
        ctx.beginPath();
        ctx.arc(dxDot, dotY, isActive ? 3.2 : 1.7, 0, Math.PI * 2);
        ctx.fillStyle = isActive ? '#ffffff' : 'rgba(148, 163, 184, 0.45)';
        ctx.fill();
      }
    }
  }

  ctx.restore();
}

function drawEffects(dt) {
  for (let i = ripples.length - 1; i >= 0; i -= 1) {
    const r = ripples[i];
    r.radius += (r.maxRadius - r.radius) * Math.min(1, dt * 8.5) + dt * 45;
    r.alpha -= dt * 1.9;
    if (r.alpha <= 0.02) {
      ripples.splice(i, 1);
      continue;
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
    ctx.strokeStyle = r.color;
    ctx.globalAlpha = r.alpha;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();
  }

  for (let i = sparks.length - 1; i >= 0; i -= 1) {
    const sp = sparks[i];
    sp.life -= dt;
    if (sp.life <= 0) {
      sparks.splice(i, 1);
      continue;
    }
    sp.x += sp.vx * dt;
    sp.y += sp.vy * dt;
    sp.vy += 120 * dt;
    const alpha = sp.life / sp.maxLife;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    ctx.fillStyle = sp.color;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, sp.size * alpha + 0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  for (let i = afterglowStrings.length - 1; i >= 0; i -= 1) {
    const a = afterglowStrings[i];
    a.life -= dt;
    if (a.life <= 0) {
      afterglowStrings.splice(i, 1);
      continue;
    }
    const frac = a.life / a.maxLife;
    a.vibPhase += dt * 62;
    drawVibratingString(a.p1, a.p2, a.vibAmp * frac, a.vibPhase, a.tension, frac * 0.9, null, 0, null);
  }

  for (let i = floatingNotes.length - 1; i >= 0; i -= 1) {
    const fn = floatingNotes[i];
    fn.life -= dt;
    fn.y += fn.vy * dt;
    if (fn.life <= 0) {
      floatingNotes.splice(i, 1);
      continue;
    }
    const alpha = fn.life / fn.maxLife;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = '700 18px ui-monospace, "Cascadia Code", Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = fn.color;
    ctx.shadowColor = 'rgba(0,0,0,0.85)';
    ctx.shadowBlur = 8;
    ctx.fillText(fn.label, fn.x, fn.y);
    ctx.restore();
  }
}

function drawDemoPrompt() {
  if (mode !== 'demo') return;
  const activeHands = slots.reduce((sum, s) => sum + (s.active ? 1 : 0), 0);
  if (activeHands > 0) return;

  const text =
    playMode === 'harp-pinch'
      ? 'Hover over a glowing string & click (or press keys 1–8) to play cleanly'
      : playMode === 'harp-strum'
        ? 'Swipe across the glowing strings (or press keys 1–8) to strum'
        : 'Click & drag (or use 2 fingers / keys 1–8) to pluck and stretch the air string';

  ctx.save();
  ctx.font = '500 15px system-ui, -apple-system, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const maxW = canvasW - 40;
  const y = isHarpMode() ? canvasH - 122 : canvasH * 0.54;
  ctx.fillStyle = 'rgba(203, 213, 225, 0.72)';
  ctx.fillText(text, canvasW / 2, y, maxW);
  ctx.restore();
}

function drawHud(nowMs) {
  if (!showHud || mode === 'idle') return;

  const insets = getSafeAreaInsets();
  const activeHands = slots.reduce((sum, s) => sum + (s.active ? 1 : 0), 0);
  const pointCount = activeHands * 21;
  const stringCount = isHarpMode() ? harpStrings.length : stringState.active ? 1 : 0;
  const shortPlay =
    playMode === 'harp-pinch' ? 'Harp-Pinch' : playMode === 'harp-strum' ? 'Harp-Strum' : 'Stretch';
  const modeLabel = `${mode === 'camera' ? 'Cam' : 'Demo'} · ${shortPlay}`;
  const cutoffKhz = (stringState.cutoffHz / 1000).toFixed(1);

  const linesToShow = eventLog.slice(-HUD_LOG_VISIBLE);
  const pad = 12;
  const x = Math.max(12, insets.left + 12);
  const y = Math.max(12, insets.top + 12);
  const panelW = Math.min(296, canvasW - x - Math.max(12, insets.right + 12));
  const showPinchMeters = mode === 'camera' && (playMode === 'stretch' || playMode === 'harp-pinch');
  const meterH = showPinchMeters ? 24 : 0;
  const headerH = 66 + meterH;
  const logH = Math.max(18, linesToShow.length * 15 + 10);
  const calH = calibrationEndMs > nowMs ? 20 : 0;
  const panelH = headerH + logH + calH + pad;

  ctx.save();
  drawRoundedRect(x, y, panelW, panelH, 12);
  ctx.fillStyle = 'rgba(7, 11, 20, 0.80)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Status indicator dot
  const statusColor =
    mode === 'demo' ? '#38bdf8' : activeHands > 0 ? '#4ade80' : '#fbbf24';
  ctx.fillStyle = statusColor;
  ctx.beginPath();
  ctx.arc(x + pad + 4, y + 16, 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = '600 11.5px ui-monospace, "Cascadia Code", Menlo, monospace';
  ctx.fillStyle = '#38bdf8';
  const cvText = mode === 'camera' ? `${cvLatencyMs.toFixed(1)}ms` : 'ptr';
  ctx.fillText(`FPS ${Math.round(fpsEma)} · CV ${cvText} · ${modeLabel}`, x + pad + 14, y + 10, panelW - pad * 2 - 14);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '500 11.5px ui-monospace, "Cascadia Code", Menlo, monospace';
  ctx.fillText(
    `Hands ${activeHands}/2 · Pts ${pointCount}/42 · Str ${stringCount}`,
    x + pad,
    y + 29,
    panelW - pad * 2
  );

  ctx.fillStyle = stringState.active ? '#f0abfc' : '#cbd5e1';
  const noteTxt = stringState.active ? `${stringState.label} ${Math.round(stringState.freq)}Hz` : '--';
  ctx.fillText(`Note ${noteTxt} · LPF ${cutoffKhz}k`, x + pad, y + 47, panelW - pad * 2);

  // Live pinch ratio meters with threshold tick mark (Camera Stretch mode)
  if (showPinchMeters) {
    const my = y + 66;
    const barW = (panelW - pad * 2 - 36) / 2;
    const maxScale = 0.7;
    const tickFrac = clamp(pinchOn / maxScale, 0, 1);

    for (let i = 0; i < 2; i += 1) {
      const slot = slots[i];
      const bx = x + pad + i * (barW + 36);
      ctx.fillStyle = i === 0 ? '#38bdf8' : '#c084fc';
      ctx.font = '700 10px ui-monospace, "Cascadia Code", Menlo, monospace';
      ctx.fillText(i === 0 ? 'L' : 'R', bx, my + 2);

      const trackX = bx + 12;
      const trackY = my + 5;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.24)';
      ctx.fillRect(trackX, trackY, barW, 5);

      if (slot.active) {
        const fillFrac = clamp(slot.pinchRatio / maxScale, 0, 1);
        ctx.fillStyle = slot.isPinched ? '#4ade80' : i === 0 ? '#38bdf8' : '#c084fc';
        ctx.fillRect(trackX, trackY, barW * fillFrac, 5);
      }

      // Threshold tick
      ctx.fillStyle = '#fde68a';
      ctx.fillRect(trackX + barW * tickFrac - 1, trackY - 2, 2, 9);
    }
  }

  let cursorY = y + headerH;
  if (calibrationEndMs > nowMs) {
    ctx.fillStyle = '#fde68a';
    ctx.font = '600 11px ui-monospace, "Cascadia Code", Menlo, monospace';
    ctx.fillText('Hold a light pinch to calibrate...', x + pad, cursorY, panelW - pad * 2);
    cursorY += calH;
  }

  // Separator line
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
  ctx.beginPath();
  ctx.moveTo(x + pad, cursorY);
  ctx.lineTo(x + panelW - pad, cursorY);
  ctx.stroke();

  ctx.font = '400 10.5px ui-monospace, "Cascadia Code", Menlo, monospace';
  if (linesToShow.length === 0) {
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('waiting for gesture...', x + pad, cursorY + 8);
  } else {
    for (let i = 0; i < linesToShow.length; i += 1) {
      const entry = linesToShow[linesToShow.length - 1 - i];
      ctx.fillStyle = i === 0 ? '#bae6fd' : 'rgba(148, 163, 184, 0.82)';
      const line = `${entry.stamp} ${entry.message}`;
      ctx.fillText(line, x + pad, cursorY + 8 + i * 15, panelW - pad * 2);
    }
  }

  ctx.restore();
}

function renderLoop(nowMs) {
  if (mode === 'idle') return;

  const dt = lastFrameMs > 0 ? Math.min((nowMs - lastFrameMs) / 1000, 0.1) : 1 / 60;
  lastFrameMs = nowMs;
  if (dt > 0) {
    const instFps = 1 / dt;
    fpsEma = fpsEma === 0 ? instFps : fpsEma + 0.12 * (instFps - fpsEma);
  }

  if (mode === 'camera') {
    if (handLandmarker && videoEl.readyState >= 2 && videoEl.currentTime !== lastVideoTime) {
      lastVideoTime = videoEl.currentTime;
      const vw = videoEl.videoWidth || 640;
      const vh = videoEl.videoHeight || 480;
      const targetW = Math.min(480, vw);
      const targetH = Math.max(1, Math.round((targetW * vh) / vw));
      if (cvCanvas.width !== targetW || cvCanvas.height !== targetH) {
        cvCanvas.width = targetW;
        cvCanvas.height = targetH;
      }
      cvCtx.drawImage(videoEl, 0, 0, targetW, targetH);

      const detectTs = Math.max(Math.round(nowMs), lastDetectTs + 1);
      const cvDt = lastDetectTs > 0 ? clamp((detectTs - lastDetectTs) / 1000, 0.012, 0.12) : 1 / 30;
      lastDetectTs = detectTs;

      const t0 = performance.now();
      try {
        const results = handLandmarker.detectForVideo(cvCanvas, detectTs);
        cvLatencyMs = performance.now() - t0;
        assignHandsToSlots(results.landmarks ?? [], results.handednesses ?? [], nowMs, cvDt);
      } catch (err) {
        console.warn('[AirString] CV frame skipped:', err);
      }
    } else if (calibrationEndMs > 0 && nowMs >= calibrationEndMs) {
      calibrationEndMs = 0;
      logEvent('calibration cancelled (no frames)', true);
    }
  } else if (mode === 'demo') {
    updateDemoHands(nowMs, dt);
  }

  if (stringState.active) {
    stringState.vibPhase += dt * (44 + stringState.tension * 52);
    stringState.vibAmp = Math.max(0.8, stringState.vibAmp * Math.pow(0.18, dt));
  }

  drawBackground();
  drawHarpStrings(dt, nowMs);

  for (const slot of slots) {
    if (slot.active) {
      drawHandSkeleton(slot);
    }
  }

  if (playMode === 'stretch' && stringState.active) {
    drawVibratingString(
      stringState.p1,
      stringState.p2,
      stringState.vibAmp,
      stringState.vibPhase,
      stringState.tension,
      1,
      stringState.label,
      stringState.totalSteps,
      stringState.stepIndex
    );
  }

  drawEffects(dt);
  drawSongBanner(nowMs);
  drawDemoPrompt();
  drawHud(nowMs);

  rafId = requestAnimationFrame(renderLoop);
}

async function initHandLandmarker() {
  if (handLandmarker) return handLandmarker;
  const vision = await FilesetResolver.forVisionTasks(WASM_URL);
  const baseConfig = {
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.45,
    minHandPresenceConfidence: 0.45,
    minTrackingConfidence: 0.45,
  };

  try {
    handLandmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
      ...baseConfig,
    });
    logEvent('model loaded (GPU delegate)');
  } catch (gpuErr) {
    console.warn('[AirString] GPU delegate failed, falling back to CPU:', gpuErr);
    handLandmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
      ...baseConfig,
    });
    logEvent('model loaded (CPU fallback)');
  }
  return handLandmarker;
}

function showToolbar() {
  toolbarCollapsed = false;
  controlsBarEl.hidden = false;
  controlsBarEl.removeAttribute('inert');
  expandBarBtn.hidden = true;
}

function collapseToolbar() {
  toolbarCollapsed = true;
  if (settingsPopoverEl.matches?.(':popover-open')) {
    settingsPopoverEl.hidePopover?.();
  }
  controlsBarEl.setAttribute('inert', '');
  controlsBarEl.hidden = true;
  expandBarBtn.hidden = false;
  expandBarBtn.focus();
}

async function startCameraMode() {
  audio.unlock();
  startBtn.disabled = true;
  demoBtn.disabled = true;
  setStatusMessage('Requesting camera access...');

  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Camera API unavailable in this browser or insecure context.');
    }

    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 1280, max: 1280 },
        height: { ideal: 720, max: 720 },
        aspectRatio: { ideal: 16 / 9 },
        frameRate: { ideal: 30, max: 30 },
      },
      audio: false,
    });

    const track = mediaStream.getVideoTracks()[0];
    const caps = track?.getCapabilities?.();
    if (caps?.zoom && typeof caps.zoom.min === 'number') {
      try {
        await track.applyConstraints({ advanced: [{ zoom: caps.zoom.min }] });
      } catch {
        // Ignore if camera rejects zoom constraint
      }
    }

    videoEl.srcObject = mediaStream;
    await new Promise((resolve, reject) => {
      const onLoaded = () => {
        videoEl.removeEventListener('loadedmetadata', onLoaded);
        videoEl.removeEventListener('error', onErr);
        resolve();
      };
      const onErr = (err) => {
        videoEl.removeEventListener('loadedmetadata', onLoaded);
        videoEl.removeEventListener('error', onErr);
        reject(err);
      };
      videoEl.addEventListener('loadedmetadata', onLoaded);
      videoEl.addEventListener('error', onErr);
    });
    await videoEl.play();
    updateVideoTransform();
    rebuildHarpStrings();
    logEvent(`camera ${videoEl.videoWidth}x${videoEl.videoHeight}`);

    setStatusMessage('Loading MediaPipe Hand Landmarker...');
    await initHandLandmarker();

    mode = 'camera';
    lastVideoTime = -1;
    lastFrameMs = 0;
    fpsEma = 0;
    cvLatencyMs = 0;
    startOverlayEl.hidden = true;
    showToolbar();
    setStatusMessage('');
    rebuildHarpStrings();
    updateOrientationHint();
    logEvent('ready -> tracking started', true);
    rafId = requestAnimationFrame(renderLoop);
  } catch (err) {
    console.error('[AirString] Start failed:', err);
    if (mediaStream) {
      for (const track of mediaStream.getTracks()) {
        track.stop();
      }
      mediaStream = null;
    }
    videoEl.srcObject = null;

    let msg = 'Could not start camera tracking.';
    if (err?.name === 'NotAllowedError') {
      msg = 'Camera permission denied. Allow camera access or use Demo Mode below.';
    } else if (err?.name === 'NotFoundError') {
      msg = 'No camera detected. Connect a webcam or use Demo Mode below.';
    } else if (!window.isSecureContext) {
      msg = 'Camera requires HTTPS (or localhost). Use Demo Mode below to test without a camera.';
    } else if (err?.message) {
      msg = `${err.message} You can use Demo Mode below.`;
    }
    setStatusMessage(msg, true);
  } finally {
    startBtn.disabled = false;
    demoBtn.disabled = false;
  }
}

function startDemoMode() {
  audio.unlock();
  mode = 'demo';
  lastFrameMs = 0;
  fpsEma = 0;
  cvLatencyMs = 0;
  activePointers.clear();
  prevDemoPointers.clear();
  demoHoverPos = null;
  mouseSplitAnchor = null;
  lockedAnchorPoint = null;
  resetSlot(slots[0]);
  resetSlot(slots[1]);
  startOverlayEl.hidden = true;
  showToolbar();
  setStatusMessage('');
  rebuildHarpStrings();
  updateOrientationHint();
  logEvent('ready -> demo mode started', true);
  rafId = requestAnimationFrame(renderLoop);
}

function stopSession() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
  if (mediaStream) {
    for (const track of mediaStream.getTracks()) {
      track.stop();
    }
    mediaStream = null;
  }
  videoEl.srcObject = null;
  audio.stopAll();

  if (settingsPopoverEl.matches?.(':popover-open')) {
    settingsPopoverEl.hidePopover?.();
  }

  mode = 'idle';
  calibrationEndMs = 0;
  activePointers.clear();
  prevDemoPointers.clear();
  demoHoverPos = null;
  mouseSplitAnchor = null;
  lockedAnchorPoint = null;
  resetSlot(slots[0]);
  resetSlot(slots[1]);
  stringState.active = false;
  stringState.stepIndex = null;
  stringState.prevMidY = null;
  ripples.length = 0;
  sparks.length = 0;
  floatingNotes.length = 0;
  afterglowStrings.length = 0;

  ctx.clearRect(0, 0, canvasW, canvasH);
  controlsBarEl.hidden = false;
  controlsBarEl.setAttribute('inert', '');
  expandBarBtn.hidden = true;
  startOverlayEl.hidden = false;
  orientationHintEl.hidden = true;
  logEvent('session stopped');
}

// Canvas pointer events for Demo Mode
canvasEl.addEventListener('pointerdown', (e) => {
  if (mode !== 'demo') return;
  audio.unlock();
  canvasEl.setPointerCapture(e.pointerId);
  const rect = canvasEl.getBoundingClientRect();
  const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };

  if (isHarpMode()) {
    prevDemoPointers.set(e.pointerId, pt);
    if (playMode === 'harp-pinch') {
      const idx = findAimedHarpString(pt.x, pt.y);
      if (idx >= 0) {
        const s = harpStrings[idx];
        triggerHarpString(s, clamp(pt.y, s.yTop, s.yBottom), 0.82, performance.now());
      }
    } else {
      // Direct tap near a harp string plucks it immediately in Free Strum
      for (const s of harpStrings) {
        if (Math.abs(pt.x - s.x) <= 18 && pt.y >= s.yTop - 10 && pt.y <= s.yBottom + 10) {
          triggerHarpString(s, clamp(pt.y, s.yTop, s.yBottom), 0.78, performance.now());
          break;
        }
      }
    }
  } else if (activePointers.size === 0) {
    if (lockAnchorDemo || e.shiftKey) {
      if (!lockedAnchorPoint) {
        lockedAnchorPoint = { x: pt.x, y: pt.y };
        logEvent('demo anchor locked');
      } else {
        mouseSplitAnchor = null;
      }
    } else {
      mouseSplitAnchor = { x: pt.x, y: pt.y };
    }
  } else {
    mouseSplitAnchor = null;
  }

  activePointers.set(e.pointerId, pt);
});

canvasEl.addEventListener('pointermove', (e) => {
  if (mode !== 'demo') return;
  const rect = canvasEl.getBoundingClientRect();
  const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  demoHoverPos = pt;
  if (!activePointers.has(e.pointerId)) return;
  activePointers.set(e.pointerId, pt);
});

function handlePointerEnd(e) {
  if (!activePointers.has(e.pointerId)) return;
  activePointers.delete(e.pointerId);
  prevDemoPointers.delete(e.pointerId);
  if (activePointers.size === 0) {
    mouseSplitAnchor = null;
  }
}

canvasEl.addEventListener('pointerup', handlePointerEnd);
canvasEl.addEventListener('pointercancel', handlePointerEnd);

// Keyboard playability: keys 1–8 pluck scale notes directly
window.addEventListener('keydown', (e) => {
  if (mode === 'idle' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

  const num = Number(e.key);
  if (num >= 1 && num <= 8) {
    audio.unlock();
    if (harpStrings.length === 0) rebuildHarpStrings();
    const s = harpStrings[num - 1];
    if (s) {
      const midY = (s.yTop + s.yBottom) * 0.5;
      if (isHarpMode()) {
        triggerHarpString(s, midY, 0.82, performance.now());
      } else {
        const midis = getHarmonyMidis(s.midi, scaleKey, harmonyKey, octaveShift);
        const pan = clamp(((num - 1) / 7) * 1.4 - 0.7, -0.75, 0.75);
        audio.pluckChord(midis, 0.45 + ((num - 1) / 7) * 0.45, { velocity: 0.8, pan });
        const px = canvasW * (0.18 + ((num - 1) / 7) * 0.64);
        const py = canvasH * 0.52;
        spawnRipple(px, py, '#38bdf8', 68);
        spawnSparks(px, py, '#7dd3fc', 9);
        spawnFloatingNote(px, py - 24, s.label, '#e0f2fe');
        logEvent(`key ${num} -> ${midiToNoteName(s.midi)}`, true);
      }
    }
  }
});

// Controls wiring
startBtn.addEventListener('click', startCameraMode);
demoBtn.addEventListener('click', startDemoMode);
stopBtn.addEventListener('click', stopSession);
collapseBarBtn.addEventListener('click', collapseToolbar);
expandBarBtn.addEventListener('click', () => {
  showToolbar();
  collapseBarBtn.focus();
});

playModeSelectEl.addEventListener('change', () => {
  const val = playModeSelectEl.value;
  playMode = val === 'harp-pinch' || val === 'harp-strum' ? val : 'stretch';
  if (isHarpMode() && stringState.active) {
    audio.stopSustainedString(false);
    stringState.active = false;
    stringState.stepIndex = null;
    stringState.prevMidY = null;
  }
  rebuildHarpStrings();
  const label =
    playMode === 'harp-pinch'
      ? 'Air Harp (Aim & Pinch)'
      : playMode === 'harp-strum'
        ? 'Air Harp (Free Strum)'
        : 'Stretch String';
  logEvent(`mode -> ${label}`, true);
});

songSelectEl.addEventListener('change', () => {
  activeSongKey = songSelectEl.value || 'none';
  songStepIndex = 0;
  songCompleteUntilMs = 0;
  const song = SONGS[activeSongKey];
  if (song) {
    playMode = 'harp-pinch';
    playModeSelectEl.value = 'harp-pinch';
    scaleKey = song.scaleKey;
    scaleSelectEl.value = song.scaleKey;
    octaveShift = 0;
    for (const b of octaveButtons) {
      b.setAttribute('aria-pressed', String(Number(b.dataset.octave) === 0));
    }
    audio.setTimbre(song.defaultTimbre);
    timbreSelectEl.value = song.defaultTimbre;
    if (stringState.active) {
      audio.stopSustainedString(false);
      stringState.active = false;
      stringState.stepIndex = null;
      stringState.prevMidY = null;
    }
    rebuildHarpStrings();
    logEvent(`song -> ${song.name}`, true);
  } else {
    logEvent('song guide -> off', true);
  }
});

scaleSelectEl.addEventListener('change', () => {
  scaleKey = scaleSelectEl.value;
  stringState.stepIndex = null;
  rebuildHarpStrings();
  if (stringState.active) {
    const scale = SCALES[scaleKey] ?? SCALES['pentatonic-c'];
    if (!scale.continuous) {
      audio.stopSustainedString(false);
    } else {
      audio.startSustainedString(stringState.freq, stringState.tension);
    }
  }
  logEvent(`scale -> ${SCALES[scaleKey]?.name ?? scaleKey}`);
});

timbreSelectEl.addEventListener('change', () => {
  audio.setTimbre(timbreSelectEl.value);
  logEvent(`timbre -> ${timbreSelectEl.value}`);
});

harmonySelectEl.addEventListener('change', () => {
  harmonyKey = harmonySelectEl.value;
  logEvent(`harmony -> ${HARMONIES[harmonyKey]?.name ?? harmonyKey}`);
});

for (const btn of octaveButtons) {
  btn.addEventListener('click', () => {
    octaveShift = Number(btn.dataset.octave) || 0;
    for (const b of octaveButtons) {
      b.setAttribute('aria-pressed', String(b === btn));
    }
    stringState.stepIndex = null;
    rebuildHarpStrings();
    logEvent(`octave -> ${octaveShift > 0 ? `+${octaveShift}` : octaveShift}`);
  });
}

volumeSliderEl.addEventListener('input', () => {
  const v = parseFloat(volumeSliderEl.value);
  audio.setVolume(v);
  volumeValEl.textContent = `${Math.round(v * 100)}%`;
});

reverbSliderEl.addEventListener('input', () => {
  const v = parseFloat(reverbSliderEl.value);
  audio.setReverbMix(v);
  reverbValEl.textContent = `${Math.round(v * 100)}%`;
});

delaySliderEl.addEventListener('input', () => {
  const v = parseFloat(delaySliderEl.value);
  audio.setDelayMix(v);
  delayValEl.textContent = `${Math.round(v * 100)}%`;
});

pinchSliderEl.addEventListener('input', () => {
  pinchOn = clamp(parseFloat(pinchSliderEl.value) || 0.26, 0.16, 0.40);
  pinchValEl.textContent = pinchOn.toFixed(2);
});

smoothSliderEl.addEventListener('input', () => {
  smoothBase = clamp(parseFloat(smoothSliderEl.value) || 0.38, 0.15, 0.85);
  smoothValEl.textContent = smoothBase.toFixed(2);
});

muteBtn.addEventListener('click', () => {
  const nextMuted = !audio.muted;
  audio.setMuted(nextMuted);
  muteBtn.setAttribute('aria-pressed', String(nextMuted));
  logEvent(nextMuted ? 'audio muted' : 'audio unmuted', true);
});

hudBtn.addEventListener('click', () => {
  showHud = !showHud;
  hudBtn.setAttribute('aria-pressed', String(showHud));
});

mirrorBtn.addEventListener('click', () => {
  mirrorCamera = !mirrorCamera;
  mirrorBtn.setAttribute('aria-pressed', String(mirrorCamera));
  logEvent(mirrorCamera ? 'camera mirrored' : 'camera unmirrored');
});

fillCameraBtn.addEventListener('click', () => {
  fillCamera = !fillCamera;
  fillCameraBtn.setAttribute('aria-pressed', String(fillCamera));
  updateVideoTransform();
  rebuildHarpStrings();
  logEvent(`camera framing -> ${fillCamera ? 'fill' : 'fit full view'}`);
});

calibrateBtn.addEventListener('click', () => {
  if (mode !== 'camera') {
    logEvent('calibration applies in Camera Mode', true);
    return;
  }
  calibrationEndMs = performance.now() + CALIBRATION_DURATION_MS;
  calibrationMinRatio = Infinity;
  logEvent('hold a light pinch to calibrate...', true);
});

lockAnchorBtn.addEventListener('click', () => {
  lockAnchorDemo = !lockAnchorDemo;
  lockAnchorBtn.setAttribute('aria-pressed', String(lockAnchorDemo));
  if (!lockAnchorDemo) {
    lockedAnchorPoint = null;
  }
  logEvent(lockAnchorDemo ? 'demo anchor lock ON' : 'demo anchor lock OFF');
});

dismissHintBtn.addEventListener('click', () => {
  hintDismissed = true;
  orientationHintEl.hidden = true;
});

// Sync popover aria-expanded & non-anchor positioning fallback
settingsPopoverEl.addEventListener('toggle', ({ newState }) => {
  const isOpen = newState === 'open';
  tuneBtn.setAttribute('aria-expanded', String(isOpen));
  if (isOpen && !CSS.supports('position-area', 'block-start')) {
    const t = tuneBtn.getBoundingClientRect();
    const p = settingsPopoverEl.getBoundingClientRect();
    const top = Math.max(12, t.top - p.height - 10);
    const left = Math.max(12, Math.min(t.right - p.width, window.innerWidth - p.width - 12));
    settingsPopoverEl.style.top = `${top}px`;
    settingsPopoverEl.style.left = `${left}px`;
  }
});

closeSettingsBtn.addEventListener('click', () => {
  // Return focus to trigger when closed from inside popover
  setTimeout(() => tuneBtn.focus(), 0);
});

// Roving-tabindex fallback ONLY when native focusgroup is unsupported
if (!('focusGroup' in HTMLElement.prototype)) {
  const toolbarItems = Array.from(controlsBarEl.querySelectorAll('button, select'));
  toolbarItems.forEach((el, i) => {
    el.tabIndex = i === 0 ? 0 : -1;
  });
  controlsBarEl.addEventListener('focusin', ({ target }) => {
    if (toolbarItems.includes(target)) {
      toolbarItems.forEach((el) => {
        el.tabIndex = el === target ? 0 : -1;
      });
    }
  });
  controlsBarEl.addEventListener('keydown', (e) => {
    const idx = toolbarItems.indexOf(document.activeElement);
    if (idx === -1) return;
    const rtl = getComputedStyle(controlsBarEl).direction === 'rtl';
    let next = -1;
    if (e.key === 'ArrowRight') next = (idx + (rtl ? -1 : 1) + toolbarItems.length) % toolbarItems.length;
    else if (e.key === 'ArrowLeft') next = (idx + (rtl ? 1 : -1) + toolbarItems.length) % toolbarItems.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = toolbarItems.length - 1;
    if (next !== -1) {
      e.preventDefault();
      toolbarItems[next].focus();
    }
  });
}

window.addEventListener('resize', resizeCanvas);
window.addEventListener('orientationchange', resizeCanvas);

// Initial setup
if (!window.isSecureContext) {
  httpsWarningEl.hidden = false;
}
resizeCanvas();
