/**
 * tape-demo-presets.js — Presets de demonstração com síntese imediata de buffers
 * para audição rápida das propriedades de fita (polirritmia prima, varispeed, histerese).
 */

export const TAPE_DEMO_PRESETS = {
  'polyrhythm-primes': {
    id: 'polyrhythm-primes',
    label: 'Demo: Polirritmia Prima (Fitas Sintéticas)',
    saturation: 1.35,
    wear: 0.24,
    reels: [
      { lengthSec: 3.1, speed: 1.0, feedback: 0.90, gain: 0.80, drift: 0.8, pan: -0.65, muted: false, solo: false },
      { lengthSec: 5.3, speed: 1.0, feedback: 0.90, gain: 0.76, drift: 1.0, pan: -0.22, muted: false, solo: false },
      { lengthSec: 7.1, speed: 1.0, feedback: 0.92, gain: 0.74, drift: 1.1, pan: 0.22, muted: false, solo: false },
      { lengthSec: 11.3, speed: 1.0, feedback: 0.94, gain: 0.72, drift: 1.2, pan: 0.65, muted: false, solo: false }
    ],
    notes: [220, 329.63, 440, 293.66]
  },
  'harmonic-varispeed': {
    id: 'harmonic-varispeed',
    label: 'Demo: Oitavas & Reverso (Varispeed)',
    saturation: 1.55,
    wear: 0.32,
    reels: [
      { lengthSec: 3.7, speed: 0.5, feedback: 0.92, gain: 0.82, drift: 0.7, pan: -0.60, muted: false, solo: false },
      { lengthSec: 5.9, speed: 1.0, feedback: 0.88, gain: 0.75, drift: 0.9, pan: -0.20, muted: false, solo: false },
      { lengthSec: 7.3, speed: 1.5, feedback: 0.88, gain: 0.66, drift: 1.0, pan: 0.25, muted: false, solo: false },
      { lengthSec: 8.9, speed: -0.75, feedback: 0.90, gain: 0.72, drift: 1.2, pan: 0.65, muted: false, solo: false }
    ],
    notes: [164.81, 246.94, 329.63, 493.88]
  },
  'lofi-drift': {
    id: 'lofi-drift',
    label: 'Demo: Fita Desgastada (Histerese & Drift)',
    saturation: 2.45,
    wear: 0.68,
    reels: [
      { lengthSec: 2.3, speed: 0.75, feedback: 0.94, gain: 0.78, drift: 1.7, pan: -0.55, muted: false, solo: false },
      { lengthSec: 4.1, speed: -1.0, feedback: 0.92, gain: 0.74, drift: 1.9, pan: -0.15, muted: false, solo: false },
      { lengthSec: 6.7, speed: 0.5, feedback: 0.95, gain: 0.82, drift: 1.6, pan: 0.25, muted: false, solo: false },
      { lengthSec: 9.7, speed: 1.0, feedback: 0.90, gain: 0.68, drift: 2.0, pan: 0.60, muted: false, solo: false }
    ],
    notes: [146.83, 220, 261.63, 392.0]
  }
};

export function synthesizeDemoReelBuffer(lengthSec, baseFreq, reelIndex, sampleRate = 48000) {
  const n = Math.max(1024, Math.floor(lengthSec * sampleRate));
  const out = new Float32Array(n);
  const twoPi = 2 * Math.PI;
  const hitCount = reelIndex === 3 ? 2 : 3;

  for (let h = 0; h < hitCount; h++) {
    const startIdx = Math.floor(((h + 0.12 * reelIndex) / hitCount) * n) % n;
    const freq = baseFreq * (h === 1 ? 1.5 : h === 2 ? 1.25 : 1.0);
    const decaySec = Math.min(lengthSec * 0.42, 0.9 + reelIndex * 0.45);
    const decayFrames = Math.floor(decaySec * sampleRate);

    for (let i = 0; i < decayFrames; i++) {
      const idx = (startIdx + i) % n;
      const t = i / sampleRate;
      const attack = Math.min(1, i / (0.012 * sampleRate));
      const env = attack * Math.exp(-t / (decaySec * 0.36));
      const s =
        0.62 * Math.sin(twoPi * freq * t) +
        0.24 * Math.sin(twoPi * freq * 2 * t + 0.4) * Math.exp(-t * 4) +
        0.10 * Math.sin(twoPi * freq * 3 * t) * Math.exp(-t * 7);
      out[idx] += s * env * 0.45;
    }
  }

  // Soft pad undertone on reel 3 & 4 for continuous tape texture
  if (reelIndex >= 2) {
    const droneF = baseFreq * 0.5;
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const lfo = 0.5 + 0.5 * Math.sin((twoPi * i) / n);
      out[i] += 0.14 * lfo * Math.sin(twoPi * droneF * t);
    }
  }

  // Smooth splice edges (15 ms)
  const fade = Math.min(Math.floor(sampleRate * 0.015), Math.floor(n * 0.1));
  for (let i = 0; i < fade; i++) {
    const w = 0.5 * (1 - Math.cos((Math.PI * i) / fade));
    out[i] *= w;
    out[n - 1 - i] *= w;
  }

  return out;
}

export function exportTapeSayrPack(state) {
  return {
    schema: 'sayrpack/v3',
    app: 'sayr-tape',
    version: '0.3.0-beta',
    exportedAt: new Date().toISOString(),
    global: {
      saturation: state.saturation,
      wear: state.wear,
      ratioLock: state.ratioLock
    },
    reels: state.reels.map((r) => ({ ...r }))
  };
}

export function parseTapeSayrPack(obj) {
  if (!obj || obj.app !== 'sayr-tape' || !Array.isArray(obj.reels) || obj.reels.length !== 4) {
    throw new Error('Arquivo .sayrpack inválido para sayr-tape.');
  }
  return {
    saturation: Number(obj.global?.saturation ?? 1.35),
    wear: Number(obj.global?.wear ?? 0.28),
    ratioLock: Boolean(obj.global?.ratioLock),
    reels: obj.reels.map((r, i) => ({
      lengthSec: Math.max(0.5, Math.min(30, Number(r.lengthSec) || 3.1)),
      speed: Math.max(-2, Math.min(2, Number(r.speed) || 1)),
      feedback: Math.max(0, Math.min(0.98, Number(r.feedback) ?? 0.88)),
      gain: Math.max(0, Math.min(1.2, Number(r.gain) ?? 0.78)),
      drift: Math.max(0, Math.min(2, Number(r.drift) ?? 1.0)),
      pan: Number(r.pan ?? [-0.65, -0.22, 0.22, 0.65][i]),
      muted: Boolean(r.muted),
      solo: Boolean(r.solo)
    }))
  };
}
