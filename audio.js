const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const SCALES = {
  'pentatonic-c': {
    name: 'C Major Pentatonic',
    intervals: [0, 2, 4, 7, 9],
    rootMidi: 60, // C4
  },
  'pentatonic-am': {
    name: 'A Minor Pentatonic',
    intervals: [0, 3, 5, 7, 10],
    rootMidi: 57, // A3
  },
  'major-c': {
    name: 'C Major',
    intervals: [0, 2, 4, 5, 7, 9, 11],
    rootMidi: 60, // C4
  },
  'dorian-d': {
    name: 'D Dorian',
    intervals: [0, 2, 3, 5, 7, 9, 10],
    rootMidi: 62, // D4
  },
  'lydian-f': {
    name: 'F Lydian (Dreamy)',
    intervals: [0, 2, 4, 6, 7, 9, 11],
    rootMidi: 65, // F4
  },
  'hirajoshi-e': {
    name: 'E Hirajoshi (Koto)',
    intervals: [0, 2, 3, 7, 8],
    rootMidi: 64, // E4
  },
  chromatic: {
    name: 'Chromatic',
    intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    rootMidi: 60, // C4
  },
  continuous: {
    name: 'Continuous (Fretless)',
    continuous: true,
    rootMidi: 60, // C4
  },
};

export const HARMONIES = {
  solo: { name: 'Solo', degreeOffsets: [0] },
  fifth: { name: 'Fifth (+5th)', degreeOffsets: [0, 7], semitoneMode: true },
  octave: { name: 'Octave (+8va)', degreeOffsets: [0, 12], semitoneMode: true },
  triad: { name: 'Scale Triad', degreeOffsets: [0, 2, 4], semitoneMode: false },
};

export const TIMBRES = ['harp', 'karplus', 'bell', 'pad'];

export const SONGS = {
  'merry-christmas': {
    name: 'We Wish You a Merry Christmas',
    scaleKey: 'lydian-f',
    defaultTimbre: 'bell',
    // Strings 0..7 in F Lydian = F4 G4 A4 B4 C5 D5 E5 F5
    steps: [
      [1, 'We'], [4, 'wish'], [4, 'you'], [5, 'a'], [4, 'Mer-'], [3, 'ry'], [2, 'Christ-'], [2, 'mas'],
      [2, 'We'], [5, 'wish'], [5, 'you'], [6, 'a'], [5, 'Mer-'], [4, 'ry'], [3, 'Christ-'], [1, 'mas'],
      [1, 'We'], [6, 'wish'], [6, 'you'], [7, 'a'], [6, 'Mer-'], [5, 'ry'], [4, 'Christ-'], [2, 'mas'],
      [1, 'And'], [1, 'a'], [2, 'Hap-'], [5, 'py'], [3, 'New'], [4, 'Year!'],
    ],
  },
  'jingle-bells': {
    name: 'Jingle Bells',
    scaleKey: 'major-c',
    defaultTimbre: 'bell',
    // Strings 0..7 in C Major = C4 D4 E4 F4 G4 A4 B4 C5
    steps: [
      [2, 'Jin-'], [2, 'gle'], [2, 'bells,'], [2, 'jin-'], [2, 'gle'], [2, 'bells,'],
      [2, 'jin-'], [4, 'gle'], [0, 'all'], [1, 'the'], [2, 'way!'],
      [3, 'Oh'], [3, 'what'], [3, 'fun'], [3, 'it'], [3, 'is'],
      [2, 'to'], [2, 'ride'], [2, 'in'], [2, 'a'],
      [1, 'one-'], [1, 'horse'], [2, 'o-'], [1, 'pen'], [4, 'sleigh!'],
    ],
  },
  twinkle: {
    name: 'Twinkle Twinkle',
    scaleKey: 'major-c',
    defaultTimbre: 'harp',
    steps: [
      [0, 'Twin-'], [0, 'kle'], [4, 'twin-'], [4, 'kle'], [5, 'lit-'], [5, 'tle'], [4, 'star,'],
      [3, 'how'], [3, 'I'], [2, 'won-'], [2, 'der'], [1, 'what'], [1, 'you'], [0, 'are!'],
    ],
  },
  'ode-to-joy': {
    name: 'Ode to Joy',
    scaleKey: 'major-c',
    defaultTimbre: 'harp',
    steps: [
      [2, 'E'], [2, 'E'], [3, 'F'], [4, 'G'], [4, 'G'], [3, 'F'], [2, 'E'], [1, 'D'],
      [0, 'C'], [0, 'C'], [1, 'D'], [2, 'E'], [2, 'E'], [1, 'D'], [1, 'D'],
    ],
  },
};

const STEP_HYSTERESIS = 0.18;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freq) {
  return 69 + 12 * Math.log2(freq / 440);
}

export function midiToNoteName(midi) {
  const rounded = Math.round(midi);
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;
  return `${name}${octave}`;
}

export function buildScaleNotes(scaleKey, octaves = 2, octaveShift = 0) {
  const scale = SCALES[scaleKey] ?? SCALES['pentatonic-c'];
  const intervals = scale.intervals ?? [0, 2, 4, 7, 9];
  const shift = clamp(Math.round(octaveShift), -1, 1) * 12;
  const root = scale.rootMidi + shift;
  const notes = [];
  for (let oct = 0; oct < octaves; oct += 1) {
    for (const semitone of intervals) {
      notes.push(root + oct * 12 + semitone);
    }
  }
  notes.push(root + octaves * 12);
  return notes;
}

export function mapHeightToSingleNote(normY, scaleKey = 'pentatonic-c', octaveShift = 0) {
  const u = clamp(1 - normY, 0, 1);
  const scale = SCALES[scaleKey] ?? SCALES['pentatonic-c'];
  const shift = clamp(Math.round(octaveShift), -1, 1) * 12;

  if (scale.continuous) {
    const midi = scale.rootMidi + shift + u * 12;
    const rounded = Math.round(midi);
    const cents = Math.round((midi - rounded) * 100);
    const sign = cents >= 0 ? '+' : '';
    return {
      midi,
      freq: midiToFreq(midi),
      label: cents === 0 ? midiToNoteName(rounded) : `${midiToNoteName(rounded)} ${sign}${cents}¢`,
      stepIndex: rounded - (scale.rootMidi + shift),
    };
  }

  const notes = buildScaleNotes(scaleKey, 1, octaveShift);
  const stepIndex = Math.round(u * (notes.length - 1));
  const midi = notes[stepIndex];
  return {
    midi,
    freq: midiToFreq(midi),
    label: midiToNoteName(midi),
    stepIndex,
  };
}

export function mapStretchToNote(tension, scaleKey = 'pentatonic-c', prevStepIndex = null, octaveShift = 0) {
  const t = clamp(tension, 0, 1);
  const scale = SCALES[scaleKey] ?? SCALES['pentatonic-c'];
  const shift = clamp(Math.round(octaveShift), -1, 1) * 12;
  const cutoffHz = Math.round(600 + Math.pow(t, 1.3) * 5900);

  if (scale.continuous) {
    const midi = scale.rootMidi + shift + t * 24;
    const rounded = Math.round(midi);
    const cents = Math.round((midi - rounded) * 100);
    const sign = cents >= 0 ? '+' : '';
    return {
      midi,
      freq: midiToFreq(midi),
      label: cents === 0 ? midiToNoteName(rounded) : `${midiToNoteName(rounded)} ${sign}${cents}¢`,
      stepIndex: null,
      totalSteps: 0,
      cutoffHz,
    };
  }

  const notes = buildScaleNotes(scaleKey, 2, octaveShift);
  const maxIdx = notes.length - 1;
  const pos = t * maxIdx;

  let stepIndex = Math.round(pos);
  if (
    typeof prevStepIndex === 'number' &&
    prevStepIndex >= 0 &&
    prevStepIndex <= maxIdx
  ) {
    if (pos > prevStepIndex) {
      if (pos < prevStepIndex + 0.5 + STEP_HYSTERESIS) {
        stepIndex = prevStepIndex;
      }
    } else if (pos < prevStepIndex) {
      if (pos > prevStepIndex - 0.5 - STEP_HYSTERESIS) {
        stepIndex = prevStepIndex;
      }
    } else {
      stepIndex = prevStepIndex;
    }
  }

  stepIndex = clamp(stepIndex, 0, maxIdx);
  const midi = notes[stepIndex];

  return {
    midi,
    freq: midiToFreq(midi),
    label: midiToNoteName(midi),
    stepIndex,
    totalSteps: notes.length,
    cutoffHz,
  };
}

export function buildHarpStrings(scaleKey = 'pentatonic-c', count = 8, octaveShift = 0) {
  const effectiveKey = SCALES[scaleKey]?.continuous ? 'pentatonic-c' : scaleKey;
  const pool = buildScaleNotes(effectiveKey, 3, octaveShift);
  const safeCount = Math.max(1, Math.min(count, pool.length));
  const result = [];
  for (let i = 0; i < safeCount; i += 1) {
    const midi = pool[i];
    result.push({
      index: i,
      midi,
      freq: midiToFreq(midi),
      label: midiToNoteName(midi),
    });
  }
  return result;
}

export function getHarmonyMidis(baseMidi, scaleKey = 'pentatonic-c', harmonyKey = 'solo', octaveShift = 0) {
  const harmony = HARMONIES[harmonyKey] ?? HARMONIES.solo;
  if (harmonyKey === 'solo' || harmony.degreeOffsets.length === 1) {
    return [baseMidi];
  }

  if (harmony.semitoneMode) {
    return harmony.degreeOffsets.map((offset) => baseMidi + offset);
  }

  // Scale Triad mode
  if (SCALES[scaleKey]?.continuous) {
    return [baseMidi, baseMidi + 4, baseMidi + 7];
  }

  const pool = buildScaleNotes(scaleKey, 3, octaveShift);
  let idx = pool.findIndex((n) => n === Math.round(baseMidi));
  if (idx === -1) {
    // Fallback to closest note in pool
    let bestDist = Infinity;
    for (let i = 0; i < pool.length; i += 1) {
      const d = Math.abs(pool[i] - baseMidi);
      if (d < bestDist) {
        bestDist = d;
        idx = i;
      }
    }
  }

  return harmony.degreeOffsets.map((offset) => {
    const targetIdx = idx + offset;
    if (targetIdx >= 0 && targetIdx < pool.length) {
      return pool[targetIdx];
    }
    // Extrapolate upward by octave if past the top of the 3-octave pool
    const wrapped = pool[targetIdx % pool.length];
    return wrapped + 12 * Math.floor(targetIdx / pool.length);
  });
}

function createReverbImpulse(ctx, duration = 1.8, decay = 2.5) {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * duration);
  const impulse = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch += 1) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i += 1) {
      const t = i / length;
      const env = Math.pow(1 - t, decay) * (1 - Math.exp(-i / (sampleRate * 0.012)));
      const white = Math.random() * 2 - 1;
      lp = lp * (0.68 + ch * 0.04) + white * (0.32 - ch * 0.04);
      data[i] = lp * env * 0.92;
    }
  }
  return impulse;
}

function createNoiseBuffer(ctx, durationSec = 0.03) {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export class AirStringAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.voiceBus = null;
    this.compressor = null;
    this.delayL = null;
    this.delayR = null;
    this.delayWetGain = null;
    this.reverbNode = null;
    this.reverbWetGain = null;
    this.noiseBuffer = null;
    this.volume = 0.8;
    this.reverbMix = 0.24;
    this.delayMix = 0.24;
    this.muted = false;
    this.timbre = 'harp';
    this.sustainedVoice = null;
    this.activeNodes = new Set();
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        return false;
      }
      this.ctx = new AudioCtx();
      this._buildGraph();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    // Silent 1-sample buffer guarantees hardware unlock on iOS Safari
    try {
      const silent = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      const src = this.ctx.createBufferSource();
      src.buffer = silent;
      src.connect(this.ctx.destination);
      src.start(0);
    } catch {
      // Ignore if context is closing
    }

    return true;
  }

  _buildGraph() {
    const ctx = this.ctx;
    this.voiceBus = ctx.createGain();
    this.voiceBus.gain.value = 1;

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -16;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.005;
    this.compressor.release.value = 0.16;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volume;

    // Dry path
    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.82;
    this.voiceBus.connect(dryGain);
    dryGain.connect(this.compressor);

    // Stereo dual-tap ping-pong filtered delay
    this.delayL = ctx.createDelay(1.0);
    this.delayL.delayTime.value = 0.22;

    this.delayR = ctx.createDelay(1.0);
    this.delayR.delayTime.value = 0.31;

    const filterL = ctx.createBiquadFilter();
    filterL.type = 'lowpass';
    filterL.frequency.value = 2400;

    const filterR = ctx.createBiquadFilter();
    filterR.type = 'lowpass';
    filterR.frequency.value = 2200;

    const fbLR = ctx.createGain();
    fbLR.gain.value = 0.28;

    const fbRL = ctx.createGain();
    fbRL.gain.value = 0.28;

    this.delayWetGain = ctx.createGain();
    this.delayWetGain.gain.value = this.delayMix;

    this.voiceBus.connect(this.delayL);
    this.delayL.connect(filterL);
    filterL.connect(fbLR);
    fbLR.connect(this.delayR);
    this.delayR.connect(filterR);
    filterR.connect(fbRL);
    fbRL.connect(this.delayL);

    const hasPanner = typeof ctx.createStereoPanner === 'function';
    if (hasPanner) {
      const panL = ctx.createStereoPanner();
      panL.pan.value = -0.55;
      const panR = ctx.createStereoPanner();
      panR.pan.value = 0.55;
      filterL.connect(panL);
      filterR.connect(panR);
      panL.connect(this.delayWetGain);
      panR.connect(this.delayWetGain);
    } else {
      filterL.connect(this.delayWetGain);
      filterR.connect(this.delayWetGain);
    }
    this.delayWetGain.connect(this.compressor);

    // Procedural stereo room reverb send
    this.reverbNode = ctx.createConvolver();
    this.reverbNode.buffer = createReverbImpulse(ctx, 1.8, 2.5);

    this.reverbWetGain = ctx.createGain();
    this.reverbWetGain.gain.value = this.reverbMix;

    this.voiceBus.connect(this.reverbNode);
    this.reverbNode.connect(this.reverbWetGain);
    this.reverbWetGain.connect(this.compressor);

    this.compressor.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    this.noiseBuffer = createNoiseBuffer(ctx, 0.03);
  }

  _createPanNode(pan = 0) {
    if (!this.ctx || typeof this.ctx.createStereoPanner !== 'function') {
      return null;
    }
    const p = this.ctx.createStereoPanner();
    p.pan.value = clamp(pan, -0.85, 0.85);
    p.connect(this.voiceBus);
    return p;
  }

  setVolume(val) {
    this.volume = clamp(Number(val) || 0, 0, 1);
    if (this.masterGain && this.ctx) {
      const target = this.muted ? 0 : this.volume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.02);
    }
  }

  setReverbMix(val) {
    this.reverbMix = clamp(Number(val) || 0, 0, 1);
    if (this.reverbWetGain && this.ctx) {
      this.reverbWetGain.gain.setTargetAtTime(this.reverbMix, this.ctx.currentTime, 0.03);
    }
  }

  setDelayMix(val) {
    this.delayMix = clamp(Number(val) || 0, 0, 1);
    if (this.delayWetGain && this.ctx) {
      this.delayWetGain.gain.setTargetAtTime(this.delayMix, this.ctx.currentTime, 0.03);
    }
  }

  setMuted(bool) {
    this.muted = Boolean(bool);
    if (this.masterGain && this.ctx) {
      const target = this.muted ? 0 : this.volume;
      this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.02);
    }
    if (this.muted) {
      this.stopSustainedString(false);
    }
  }

  setTimbre(timbre) {
    this.timbre = TIMBRES.includes(timbre) ? timbre : 'harp';
  }

  _trackNode(node) {
    this.activeNodes.add(node);
    return () => {
      this.activeNodes.delete(node);
      try {
        node.disconnect();
      } catch {
        // Already disconnected
      }
    };
  }

  pluckChord(midis, tension = 0.5, options = {}) {
    if (!Array.isArray(midis) || midis.length === 0) return;
    const baseVel = clamp(options.velocity ?? 0.78, 0.2, 1.0);
    const basePan = clamp(options.pan ?? 0, -0.7, 0.7);
    const duration = options.duration;

    for (let k = 0; k < midis.length; k += 1) {
      const freq = midiToFreq(midis[k]);
      const vel = k === 0 ? baseVel : baseVel * (k === 1 ? 0.56 : 0.44);
      const panSpread = k === 0 ? basePan : clamp(basePan + (k % 2 === 1 ? 0.22 : -0.22), -0.85, 0.85);
      this.pluckString(freq, tension, {
        velocity: vel,
        duration,
        pan: panSpread,
        delaySec: k * 0.018,
      });
    }
  }

  pluckString(freq, tension = 0.5, options = {}) {
    if (!this.ctx || !this.voiceBus || this.muted) {
      return;
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const clampedFreq = clamp(freq, 65, 2400);
    const t = clamp(tension + (options.brightnessBoost ?? 0), 0, 1);
    const velocity = clamp(options.velocity ?? 0.75, 0.2, 1.0);
    const duration = clamp(options.duration ?? (1.15 + t * 0.75), 0.85, 2.8);
    const pan = clamp(options.pan ?? 0, -0.85, 0.85);
    const startTime = this.ctx.currentTime + Math.max(0, options.delaySec ?? 0);

    if (this.timbre === 'karplus') {
      this._pluckKarplus(clampedFreq, t, velocity, duration, pan, startTime);
    } else if (this.timbre === 'bell') {
      this._pluckBell(clampedFreq, t, velocity, duration, pan, startTime);
    } else if (this.timbre === 'pad') {
      this._pluckPad(clampedFreq, t, velocity, duration, pan, startTime);
    } else {
      this._pluckHarp(clampedFreq, t, velocity, duration, pan, startTime);
    }
  }

  _pluckHarp(freq, tension, velocity, duration, pan, startTime) {
    const ctx = this.ctx;
    const now = startTime;
    const panNode = this._createPanNode(pan);
    const dest = panNode ?? this.voiceBus;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.7 + tension * 2.3;
    const peakCutoff = Math.min(freq * (4.2 + tension * 7.2), 9500);
    const endCutoff = Math.max(freq * 1.4, 360);
    filter.frequency.setValueAtTime(peakCutoff, now);
    filter.frequency.exponentialRampToValueAtTime(endCutoff, now + 0.34);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(0.42 * velocity, now + 0.003);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const startFreq = freq * Math.pow(2, 9 / 1200);
    const oscTri = ctx.createOscillator();
    oscTri.type = 'triangle';
    oscTri.frequency.setValueAtTime(startFreq, now);
    oscTri.frequency.exponentialRampToValueAtTime(freq, now + 0.028);

    const triGain = ctx.createGain();
    triGain.gain.value = 0.72;

    const oscSaw = ctx.createOscillator();
    oscSaw.type = 'sawtooth';
    oscSaw.detune.value = 3.5;
    oscSaw.frequency.setValueAtTime(startFreq, now);
    oscSaw.frequency.exponentialRampToValueAtTime(freq, now + 0.028);

    const sawGain = ctx.createGain();
    sawGain.gain.value = 0.16 + tension * 0.24;

    // Warm sub-octave body harmonic
    const oscSub = ctx.createOscillator();
    oscSub.type = 'sine';
    oscSub.frequency.setValueAtTime(freq * 0.5, now);
    const subGain = ctx.createGain();
    subGain.gain.value = 0.13;

    oscTri.connect(triGain);
    triGain.connect(filter);
    oscSaw.connect(sawGain);
    sawGain.connect(filter);
    oscSub.connect(subGain);
    subGain.connect(filter);

    // Crisp transient pick burst
    let noise = null;
    let noiseBp = null;
    let noiseGain = null;
    if (this.noiseBuffer) {
      noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      noiseBp = ctx.createBiquadFilter();
      noiseBp.type = 'bandpass';
      noiseBp.frequency.value = Math.min(freq * 3, 6000);
      noiseBp.Q.value = 2.4;

      noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.22 * velocity, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.012);

      noise.connect(noiseBp);
      noiseBp.connect(noiseGain);
      noiseGain.connect(filter);
    }

    filter.connect(amp);
    amp.connect(dest);

    const releaseTri = this._trackNode(oscTri);
    const releaseSaw = this._trackNode(oscSaw);
    const releaseSub = this._trackNode(oscSub);
    const releaseAmp = this._trackNode(amp);

    const stopAt = now + duration + 0.05;
    oscTri.start(now);
    oscSaw.start(now);
    oscSub.start(now);
    oscTri.stop(stopAt);
    oscSaw.stop(stopAt);
    oscSub.stop(stopAt);
    if (noise) {
      noise.start(now);
      noise.stop(now + 0.02);
    }

    oscTri.onended = () => {
      releaseTri();
      releaseSaw();
      releaseSub();
      releaseAmp();
      try {
        triGain.disconnect();
        sawGain.disconnect();
        subGain.disconnect();
        filter.disconnect();
        if (panNode) panNode.disconnect();
        if (noise) noise.disconnect();
        if (noiseBp) noiseBp.disconnect();
        if (noiseGain) noiseGain.disconnect();
      } catch {
        // Ignore teardown errors
      }
    };
  }

  _pluckKarplus(freq, tension, velocity, duration, pan, startTime) {
    const ctx = this.ctx;
    const now = startTime;
    const sr = ctx.sampleRate;
    const ksDuration = Math.min(Math.max(duration, 1.25), 1.95);
    const totalSamples = Math.floor(sr * ksDuration);
    const period = sr / freq;
    const intDelay = Math.max(2, Math.floor(period));
    const frac = period - intDelay;

    const buffer = ctx.createBuffer(1, totalSamples, sr);
    const out = buffer.getChannelData(0);

    // Seed with smoothed noise + pick-position comb filter for natural string pluck
    const seedLen = intDelay + 2;
    const rawSeed = new Float32Array(seedLen);
    let smooth = 0;
    const seedAlpha = 0.35 + tension * 0.55;
    for (let i = 0; i < seedLen; i += 1) {
      const r = Math.random() * 2 - 1;
      smooth = smooth + seedAlpha * (r - smooth);
      rawSeed[i] = smooth;
    }

    const pickPos = 0.14 + tension * 0.34;
    const pickDelay = clamp(Math.floor(intDelay * pickPos), 1, Math.max(1, intDelay - 1));
    const ring = new Float32Array(seedLen);
    let seedSum = 0;
    for (let i = 0; i < seedLen; i += 1) {
      const delayed = i >= pickDelay ? rawSeed[i - pickDelay] : 0;
      const comb = rawSeed[i] - 0.65 * delayed;
      ring[i] = comb;
      seedSum += comb;
    }
    const dcOffset = seedSum / seedLen;
    let peak = 0;
    for (let i = 0; i < seedLen; i += 1) {
      ring[i] -= dcOffset;
      const absVal = Math.abs(ring[i]);
      if (absVal > peak) peak = absVal;
    }
    const norm = peak > 1e-5 ? 0.9 / peak : 1;
    for (let i = 0; i < seedLen; i += 1) {
      ring[i] *= norm;
    }

    const damping = 0.992 + tension * 0.0055;
    const lpAlpha = 0.45 + tension * 0.45;
    let prevOut = 0;
    let writeIdx = 0;

    for (let i = 0; i < totalSamples; i += 1) {
      const readIdxA = (writeIdx + seedLen - intDelay) % seedLen;
      const readIdxB = (readIdxA + seedLen - 1) % seedLen;
      const delayed = ring[readIdxA] * (1 - frac) + ring[readIdxB] * frac;
      const filtered = prevOut + lpAlpha * (delayed - prevOut);
      prevOut = filtered;
      const sample = filtered * damping;
      ring[writeIdx] = sample;
      out[i] = sample;
      writeIdx = (writeIdx + 1) % seedLen;
    }

    const panNode = this._createPanNode(pan);
    const dest = panNode ?? this.voiceBus;

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = Math.min(2200 + tension * 6400, 9600);
    filter.Q.value = 0.85;

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(0.62 * velocity, now + 0.003);
    amp.gain.setValueAtTime(0.62 * velocity, now + ksDuration * 0.65);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + ksDuration);

    src.connect(filter);
    filter.connect(amp);
    amp.connect(dest);

    const releaseSrc = this._trackNode(src);
    const releaseAmp = this._trackNode(amp);

    src.start(now);
    src.onended = () => {
      releaseSrc();
      releaseAmp();
      try {
        filter.disconnect();
        if (panNode) panNode.disconnect();
      } catch {
        // Ignore teardown errors
      }
    };
  }

  _pluckBell(freq, tension, velocity, duration, pan, startTime) {
    const ctx = this.ctx;
    const now = startTime;
    const bellDuration = Math.min(Math.max(duration * 1.25, 1.4), 2.8);
    const panNode = this._createPanNode(pan);
    const dest = panNode ?? this.voiceBus;

    // FM Glass Bell / Celesta synthesis
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(freq, now);

    const mod = ctx.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(freq * 2.0, now);

    const modGain = ctx.createGain();
    const indexPeak = 80 + tension * 260;
    modGain.gain.setValueAtTime(indexPeak, now);
    modGain.gain.exponentialRampToValueAtTime(1, now + 0.28);

    // Subtle metallic shimmer partial at 3.01x fundamental
    const shimmer = ctx.createOscillator();
    shimmer.type = 'sine';
    shimmer.frequency.setValueAtTime(freq * 3.01, now);
    const shimmerGain = ctx.createGain();
    shimmerGain.gain.setValueAtTime(0.14 * velocity, now);
    shimmerGain.gain.exponentialRampToValueAtTime(0.0001, now + bellDuration * 0.45);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(0.36 * velocity, now + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + bellDuration);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(amp);
    shimmer.connect(shimmerGain);
    shimmerGain.connect(dest);
    amp.connect(dest);

    const releaseCarrier = this._trackNode(carrier);
    const releaseMod = this._trackNode(mod);
    const releaseShimmer = this._trackNode(shimmer);
    const releaseAmp = this._trackNode(amp);

    const stopAt = now + bellDuration + 0.06;
    carrier.start(now);
    mod.start(now);
    shimmer.start(now);
    carrier.stop(stopAt);
    mod.stop(stopAt);
    shimmer.stop(stopAt);

    carrier.onended = () => {
      releaseCarrier();
      releaseMod();
      releaseShimmer();
      releaseAmp();
      try {
        modGain.disconnect();
        shimmerGain.disconnect();
        if (panNode) panNode.disconnect();
      } catch {
        // Ignore teardown errors
      }
    };
  }

  _pluckPad(freq, tension, velocity, duration, pan, startTime) {
    const ctx = this.ctx;
    const now = startTime;
    const padDuration = Math.min(Math.max(duration * 1.35, 1.5), 2.8);
    const panNode = this._createPanNode(pan);
    const dest = panNode ?? this.voiceBus;

    const oscTri = ctx.createOscillator();
    oscTri.type = 'triangle';
    oscTri.frequency.setValueAtTime(freq, now);

    const oscSawA = ctx.createOscillator();
    oscSawA.type = 'sawtooth';
    oscSawA.detune.value = -5;
    oscSawA.frequency.setValueAtTime(freq, now);

    const oscSawB = ctx.createOscillator();
    oscSawB.type = 'sawtooth';
    oscSawB.detune.value = 5;
    oscSawB.frequency.setValueAtTime(freq, now);

    const mixTri = ctx.createGain();
    mixTri.gain.value = 0.55;
    const mixSaw = ctx.createGain();
    mixSaw.gain.value = 0.16 + tension * 0.12;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.6;
    const lowCut = Math.max(freq * 1.1, 320);
    const highCut = Math.min(freq * (3.2 + tension * 5.0), 6800);
    filter.frequency.setValueAtTime(lowCut, now);
    filter.frequency.linearRampToValueAtTime(highCut, now + 0.18);
    filter.frequency.exponentialRampToValueAtTime(lowCut, now + padDuration);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(0.32 * velocity, now + 0.035);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + padDuration);

    oscTri.connect(mixTri);
    mixTri.connect(filter);
    oscSawA.connect(mixSaw);
    oscSawB.connect(mixSaw);
    mixSaw.connect(filter);
    filter.connect(amp);
    amp.connect(dest);

    const releaseTri = this._trackNode(oscTri);
    const releaseSawA = this._trackNode(oscSawA);
    const releaseSawB = this._trackNode(oscSawB);
    const releaseAmp = this._trackNode(amp);

    const stopAt = now + padDuration + 0.08;
    oscTri.start(now);
    oscSawA.start(now);
    oscSawB.start(now);
    oscTri.stop(stopAt);
    oscSawA.stop(stopAt);
    oscSawB.stop(stopAt);

    oscTri.onended = () => {
      releaseTri();
      releaseSawA();
      releaseSawB();
      releaseAmp();
      try {
        mixTri.disconnect();
        mixSaw.disconnect();
        filter.disconnect();
        if (panNode) panNode.disconnect();
      } catch {
        // Ignore teardown errors
      }
    };
  }

  startSustainedString(freq, tension = 0.5, pan = 0) {
    if (!this.ctx || !this.voiceBus || this.muted) {
      return;
    }
    this.stopSustainedString(false);

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const clampedFreq = clamp(freq, 65, 2400);
    const t = clamp(tension, 0, 1);

    const oscTri = ctx.createOscillator();
    oscTri.type = 'triangle';
    oscTri.frequency.setValueAtTime(clampedFreq, now);

    const oscSaw = ctx.createOscillator();
    oscSaw.type = 'sawtooth';
    oscSaw.detune.value = 4;
    oscSaw.frequency.setValueAtTime(clampedFreq, now);

    const sawGain = ctx.createGain();
    sawGain.gain.value = 0.22 + t * 0.22;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 5.4;

    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 4;

    lfo.connect(lfoGain);
    lfoGain.connect(oscTri.detune);
    lfoGain.connect(oscSaw.detune);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2.0 + t * 2.0;
    filter.frequency.setValueAtTime(600 + Math.pow(t, 1.3) * 5900, now);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(0.28, now + 0.04);

    const panNode = this._createPanNode(pan);
    const dest = panNode ?? this.voiceBus;

    oscTri.connect(filter);
    oscSaw.connect(sawGain);
    sawGain.connect(filter);
    filter.connect(amp);
    amp.connect(dest);

    oscTri.start(now);
    oscSaw.start(now);
    lfo.start(now);

    this.sustainedVoice = {
      oscTri,
      oscSaw,
      sawGain,
      lfo,
      lfoGain,
      filter,
      amp,
      panNode,
      freq: clampedFreq,
      tension: t,
    };
  }

  updateSustainedString(freq, tension = 0.5, cutoffHz = null, vibratoDepthCents = 4, pan = 0) {
    const voice = this.sustainedVoice;
    if (!voice || !this.ctx || this.muted) {
      return;
    }
    const now = this.ctx.currentTime;
    const clampedFreq = clamp(freq, 65, 2400);
    const t = clamp(tension, 0, 1);
    const cutoff = cutoffHz ?? 600 + Math.pow(t, 1.3) * 5900;
    const vibDepth = clamp(vibratoDepthCents, 2, 28);

    voice.freq = clampedFreq;
    voice.tension = t;
    voice.oscTri.frequency.setTargetAtTime(clampedFreq, now, 0.03);
    voice.oscSaw.frequency.setTargetAtTime(clampedFreq, now, 0.03);
    voice.sawGain.gain.setTargetAtTime(0.20 + t * 0.24, now, 0.03);
    voice.filter.frequency.setTargetAtTime(cutoff, now, 0.03);
    voice.filter.Q.setTargetAtTime(2.0 + t * 2.2, now, 0.03);
    voice.lfoGain.gain.setTargetAtTime(vibDepth, now, 0.05);
    if (voice.panNode) {
      voice.panNode.pan.setTargetAtTime(clamp(pan, -0.85, 0.85), now, 0.04);
    }
  }

  stopSustainedString(releasePluck = true) {
    const voice = this.sustainedVoice;
    if (!voice) {
      return;
    }
    this.sustainedVoice = null;

    const { freq, tension, oscTri, oscSaw, sawGain, lfo, lfoGain, filter, amp, panNode } = voice;
    if (this.ctx) {
      const now = this.ctx.currentTime;
      try {
        amp.gain.cancelScheduledValues(now);
        amp.gain.setTargetAtTime(0.0001, now, 0.035);
        const stopAt = now + 0.2;
        oscTri.stop(stopAt);
        oscSaw.stop(stopAt);
        lfo.stop(stopAt);
      } catch {
        // Ignore already-stopped nodes
      }
      setTimeout(() => {
        try {
          oscTri.disconnect();
          oscSaw.disconnect();
          sawGain.disconnect();
          lfo.disconnect();
          lfoGain.disconnect();
          filter.disconnect();
          amp.disconnect();
          if (panNode) panNode.disconnect();
        } catch {
          // Ignore teardown errors
        }
      }, 260);
    }

    if (releasePluck && !this.muted) {
      this.pluckString(freq, clamp(tension + 0.12, 0, 1), { velocity: 0.85, duration: 1.4 });
    }
  }

  stopAll() {
    this.stopSustainedString(false);
    for (const node of Array.from(this.activeNodes)) {
      try {
        if (typeof node.stop === 'function') {
          node.stop();
        }
        node.disconnect();
      } catch {
        // Ignore nodes already stopped
      }
      this.activeNodes.delete(node);
    }
  }
}
