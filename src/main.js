import { initSayrShell } from './ui/sayr-shell.js';
import { encodeWavArrayBufferFromChannels, triggerBlobDownload } from './core/wav-encoder.js';
import {
  TAPE_DEMO_PRESETS,
  exportTapeSayrPack,
  parseTapeSayrPack,
  synthesizeDemoReelBuffer
} from './dsp/tape-demo-presets.js';
import { TapeCanvasRenderer } from './ui/tape-canvas.js';

const APP_SLUG = 'sayr-tape';
const MUSICAL_RATIOS = [-2, -1.5, -1, -0.75, -0.6667, -0.5, 0.5, 0.6667, 0.75, 1, 1.5, 2];

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((err) => {
      console.warn('[SW] Registro falhou:', err);
    });
  });
}

const state = {
  running: false,
  activeReel: 0,
  overdub: false,
  freeze: false,
  cascade: 0,
  toneHz: 14000,
  micActive: false,
  bouncing: false,
  ratioLock: false,
  saturation: 1.35,
  wear: 0.28,
  reels: [
    { lengthSec: 3.1, speed: 1.0, feedback: 0.88, gain: 0.78, drift: 1.0, pan: -0.65, muted: false, solo: false },
    { lengthSec: 5.3, speed: 1.0, feedback: 0.88, gain: 0.78, drift: 1.0, pan: -0.22, muted: false, solo: false },
    { lengthSec: 7.1, speed: 1.0, feedback: 0.88, gain: 0.78, drift: 1.0, pan: 0.22, muted: false, solo: false },
    { lengthSec: 11.3, speed: 1.0, feedback: 0.88, gain: 0.78, drift: 1.0, pan: 0.65, muted: false, solo: false }
  ],
  phases: [0, 0, 0, 0],
  levels: [0, 0, 0, 0]
};

let audioCtx = null;
let workletNode = null;
let micStream = null;
let micSource = null;
let hasAudioLoaded = false;

const elStatus = document.getElementById('status-pill');
const elVuFill = document.getElementById('vu-fill');
const btnAudio = document.getElementById('btn-audio-toggle');
const btnExport = document.getElementById('btn-export');
const btnExportStems = document.getElementById('btn-export-stems');
const btnExportPack = document.getElementById('btn-export-pack');
const inpSayrPack = document.getElementById('inp-sayrpack');
const selDemoPreset = document.getElementById('sel-demo-preset');
const selSampleWav = document.getElementById('sel-sample-wav');
const btnMute = document.getElementById('btn-mute');
const btnSolo = document.getElementById('btn-solo');
const btnReverse = document.getElementById('btn-reverse');
const btnOverdub = document.getElementById('btn-overdub');
const btnFreeze = document.getElementById('btn-freeze');
const btnSyncHeads = document.getElementById('btn-sync-heads');
const btnSeed = document.getElementById('btn-seed');
const btnMic = document.getElementById('btn-mic');
const btnResetMix = document.getElementById('btn-reset-mix');
const btnClearReel = document.getElementById('btn-clear-reel');
const btnSharePreset = document.getElementById('btn-share-preset');
const inpAudioFile = document.getElementById('inp-audio-file');
const selPrimePreset = document.getElementById('sel-prime-preset');
const selBounceMode = document.getElementById('sel-bounce-mode');
const chkRatioLock = document.getElementById('chk-ratio-lock');
const reelTabs = document.getElementById('reel-tabs');
const dropzone = document.getElementById('canvas-dropzone');

const rngLen = document.getElementById('rng-len');
const rngSpeed = document.getElementById('rng-speed');
const rngFb = document.getElementById('rng-fb');
const rngGain = document.getElementById('rng-gain');
const rngPan = document.getElementById('rng-pan');
const rngDrift = document.getElementById('rng-drift');
const rngSat = document.getElementById('rng-sat');
const rngWear = document.getElementById('rng-wear');
const rngCascade = document.getElementById('rng-cascade');
const rngTone = document.getElementById('rng-tone');

const valLen = document.getElementById('val-len');
const valSpeed = document.getElementById('val-speed');
const valFb = document.getElementById('val-fb');
const valGain = document.getElementById('val-gain');
const valPan = document.getElementById('val-pan');
const valDrift = document.getElementById('val-drift');
const valSat = document.getElementById('val-sat');
const valWear = document.getElementById('val-wear');
const valCascade = document.getElementById('val-cascade');
const valTone = document.getElementById('val-tone');

function setStatus(text) { if (elStatus) elStatus.textContent = text; }

function snapToMusicalRatio(v) {
  let best = MUSICAL_RATIOS[0];
  let bestDist = Infinity;
  for (const r of MUSICAL_RATIOS) {
    const d = Math.abs(v - r);
    if (d < bestDist) { bestDist = d; best = r; }
  }
  return best;
}

function buildReelTabs() {
  reelTabs.replaceChildren();
  for (let i = 0; i < 4; i++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = `R${i + 1}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(state.activeReel === i));
    if (state.activeReel === i) btn.classList.add('is-active');
    btn.addEventListener('click', () => selectReel(i));
    reelTabs.appendChild(btn);
  }
}

function selectReel(idx) {
  state.activeReel = idx;
  workletNode?.port.postMessage({ type: 'setGlobal', activeReel: idx });
  buildReelTabs();
  syncControlsToActiveReel();
}

function syncControlsToActiveReel() {
  const r = state.reels[state.activeReel];
  rngLen.value = String(r.lengthSec);
  valLen.textContent = r.lengthSec.toFixed(1);
  rngSpeed.value = String(r.speed);
  valSpeed.textContent = `${r.speed.toFixed(2)}x`;
  rngFb.value = String(r.feedback);
  valFb.textContent = `${Math.round(r.feedback * 100)}%`;
  rngGain.value = String(r.gain);
  valGain.textContent = `${Math.round(r.gain * 100)}%`;
  const pan = r.pan ?? 0;
  if (rngPan && valPan) {
    rngPan.value = String(pan);
    valPan.textContent = Math.abs(pan) < 0.05 ? 'C' : pan < 0 ? `L${Math.round(-pan * 100)}` : `R${Math.round(pan * 100)}`;
  }
  rngDrift.value = String(r.drift ?? 1);
  valDrift.textContent = `${(r.drift ?? 1).toFixed(2)}x`;
  rngSat.value = String(state.saturation);
  valSat.textContent = state.saturation.toFixed(2);
  rngWear.value = String(state.wear);
  valWear.textContent = `${Math.round(state.wear * 100)}%`;
  chkRatioLock.checked = state.ratioLock;

  btnMute.classList.toggle('is-active', r.muted);
  btnMute.setAttribute('aria-pressed', String(r.muted));
  btnSolo.classList.toggle('is-active', r.solo);
  btnSolo.setAttribute('aria-pressed', String(r.solo));
  btnReverse.classList.toggle('is-active', r.speed < 0);
  btnReverse.setAttribute('aria-pressed', String(r.speed < 0));
  if (btnFreeze) {
    btnFreeze.classList.toggle('is-active', state.freeze);
    btnFreeze.setAttribute('aria-pressed', String(state.freeze));
  }
  if (rngCascade && valCascade) {
    rngCascade.value = String(state.cascade);
    valCascade.textContent = `${Math.round(state.cascade * 100)}%`;
  }
  if (rngTone && valTone) {
    rngTone.value = String(state.toneHz);
    valTone.textContent = state.toneHz >= 1000 ? `${(state.toneHz / 1000).toFixed(1)} kHz` : `${state.toneHz} Hz`;
  }
}

function pushAllStateToWorklet() {
  if (!workletNode) return;
  state.reels.forEach((r, idx) => {
    workletNode.port.postMessage({ type: 'setReelParam', reel: idx, ...r });
  });
  workletNode.port.postMessage({
    type: 'setGlobal',
    activeReel: state.activeReel,
    overdub: state.overdub,
    freeze: state.freeze,
    cascade: state.cascade,
    toneHz: state.toneHz,
    saturation: state.saturation,
    wear: state.wear,
    hysteresis: 0.1 + state.wear * 0.55,
    wowDepth: 0.001 + state.wear * 0.009
  });
}

async function ensureAudio() {
  try {
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioCtx({ latencyHint: 'interactive' });
    await audioCtx.audioWorklet.addModule('./src/dsp/sayr-tape-processor.js');
    workletNode = new AudioWorkletNode(audioCtx, 'sayr-tape-processor', {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2]
    });
    workletNode.port.onmessage = (ev) => {
      const msg = ev.data;
      if (msg?.type === 'telemetry') {
        state.phases = msg.phases;
        state.levels = msg.levels;
        if (elVuFill) elVuFill.style.width = `${Math.min(100, Math.round((msg.peak || 0) * 100))}%`;
        if (state.bouncing) setStatus(`Bounce ${msg.bounceSec.toFixed(1)}s`);
      } else if (msg?.type === 'bounceComplete') {
        const ab = encodeWavArrayBufferFromChannels([msg.left, msg.right], msg.sampleRate, {
          bitDepth: 24, normalize: true, removeDcOffset: true
        });
        triggerBlobDownload(new Blob([ab], { type: 'audio/wav' }), 'sayr-tape-bounce.wav');
        state.bouncing = false;
        btnExport.textContent = 'Bounce WAV';
        btnExport.classList.remove('is-recording');
        setStatus('WAV exportado');
      } else if (msg?.type === 'stemsComplete') {
        msg.stems.forEach((stem, idx) => {
          const ab = encodeWavArrayBufferFromChannels([stem], msg.sampleRate, {
            bitDepth: 24, normalize: true, removeDcOffset: true
          });
          triggerBlobDownload(new Blob([ab], { type: 'audio/wav' }), `sayr-tape-stem-R${idx + 1}.wav`);
        });
        setStatus('4 Stems WAV exportados');
      }
    };
    workletNode.connect(audioCtx.destination);
    pushAllStateToWorklet();
  }
  if (audioCtx.state !== 'running') await audioCtx.resume();
  state.running = true;
  btnAudio.textContent = 'Pausar Áudio';
  setStatus(hasAudioLoaded ? 'Ativo' : 'Carregando fitas…');
  } catch (err) {
    console.error('[sayr-tape] Erro de áudio:', err);
    setStatus('Erro de áudio: ' + (err?.message || 'ver console'));
    throw err;
  }
}

async function applyDemoPreset(presetId) {
  const preset = TAPE_DEMO_PRESETS[presetId];
  if (!preset) return;
  await ensureAudio();
  state.saturation = preset.saturation;
  state.wear = preset.wear;
  state.reels = preset.reels.map((r) => ({ ...r }));
  syncControlsToActiveReel();
  pushAllStateToWorklet();

  const sr = audioCtx.sampleRate;
  preset.reels.forEach((r, idx) => {
    const buf = synthesizeDemoReelBuffer(r.lengthSec, preset.notes[idx], idx, sr);
    workletNode.port.postMessage({ type: 'loadBuffer', reel: idx, samples: buf }, [buf.buffer]);
  });
  hasAudioLoaded = true;
  setStatus(`Demo: ${presetId}`);
}

async function toggleAudio() {
  if (!audioCtx || audioCtx.state !== 'running') {
    await ensureAudio();
    if (!hasAudioLoaded) {
      await applyDemoPreset('polyrhythm-primes');
      if (selDemoPreset) selDemoPreset.value = 'polyrhythm-primes';
    }
  } else {
    await audioCtx.suspend();
    state.running = false;
    btnAudio.textContent = 'Retomar Áudio';
    setStatus('Pausado');
  }
}

async function toggleMic() {
  await ensureAudio();
  if (state.micActive) {
    micSource?.disconnect();
    micStream?.getTracks().forEach((t) => t.stop());
    micStream = null; micSource = null;
    state.micActive = false;
    btnMic.classList.remove('is-active');
    btnMic.setAttribute('aria-pressed', 'false');
    setStatus('Mic desligado');
    return;
  }
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false }
    });
    micSource = audioCtx.createMediaStreamSource(micStream);
    micSource.connect(workletNode);
    state.micActive = true;
    btnMic.classList.add('is-active');
    btnMic.setAttribute('aria-pressed', 'true');
    setStatus('Mic conectado');
  } catch {
    setStatus('Mic indisponível');
  }
}

async function loadBundledSample(filename, targetReel = state.activeReel) {
  await ensureAudio();
  const res = await fetch(`./assets/samples/${filename}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const decoded = await audioCtx.decodeAudioData(await res.arrayBuffer());
  const mono = new Float32Array(decoded.length);
  const chCount = decoded.numberOfChannels;
  for (let ch = 0; ch < chCount; ch++) {
    const data = decoded.getChannelData(ch);
    for (let i = 0; i < decoded.length; i++) mono[i] += data[i] / chCount;
  }
  const lenSec = Math.min(30, Math.max(0.5, decoded.duration));
  state.reels[targetReel].lengthSec = Number(lenSec.toFixed(1));
  syncControlsToActiveReel();
  hasAudioLoaded = true;
  workletNode.port.postMessage({ type: 'loadBuffer', reel: targetReel, samples: mono }, [mono.buffer]);
}

async function loadAudioFile(file) {
  if (!file) return;
  await ensureAudio();
  const ab = await file.arrayBuffer();
  const decoded = await audioCtx.decodeAudioData(ab);
  const mono = new Float32Array(decoded.length);
  const chCount = decoded.numberOfChannels;
  for (let ch = 0; ch < chCount; ch++) {
    const data = decoded.getChannelData(ch);
    for (let i = 0; i < decoded.length; i++) mono[i] += data[i] / chCount;
  }
  const lenSec = Math.min(30, Math.max(0.5, decoded.duration));
  state.reels[state.activeReel].lengthSec = Number(lenSec.toFixed(1));
  syncControlsToActiveReel();
  hasAudioLoaded = true;
  workletNode.port.postMessage({ type: 'loadBuffer', reel: state.activeReel, samples: mono }, [mono.buffer]);
  setStatus(`Carregado em R${state.activeReel + 1}`);
}

function encodePresetHash() {
  const payload = {
    s: state.saturation,
    w: state.wear,
    r: state.reels.map((x) => [x.lengthSec, x.speed, x.feedback, x.gain, x.drift])
  };
  const b64 = btoa(JSON.stringify(payload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `#s=${b64}`;
}

function loadPresetFromHash() {
  const hash = window.location.hash;
  if (!hash.startsWith('#s=')) return;
  try {
    const raw = hash.slice(3).replace(/-/g, '+').replace(/_/g, '/');
    const parsed = JSON.parse(atob(raw));
    if (typeof parsed.s === 'number') state.saturation = parsed.s;
    if (typeof parsed.w === 'number') state.wear = parsed.w;
    if (Array.isArray(parsed.r) && parsed.r.length === 4) {
      parsed.r.forEach((arr, i) => {
        state.reels[i].lengthSec = Number(arr[0]) || state.reels[i].lengthSec;
        state.reels[i].speed = Number(arr[1]) || 1;
        state.reels[i].feedback = Number(arr[2]) ?? 0.88;
        state.reels[i].gain = Number(arr[3]) ?? 0.78;
        state.reels[i].drift = Number(arr[4]) ?? 1.0;
      });
    }
  } catch { /* ignore */ }
}

btnAudio.addEventListener('click', toggleAudio);
btnMic.addEventListener('click', toggleMic);
selDemoPreset.addEventListener('change', () => {
  if (selDemoPreset.value) applyDemoPreset(selDemoPreset.value);
});

selSampleWav?.addEventListener('change', async () => {
  const val = selSampleWav.value;
  if (!val) return;
  try {
    if (val === 'all') {
      const list = ['oud-phrase-d.wav', 'harmonic-chime.wav', 'perc-pulse-78.wav'];
      for (let i = 0; i < list.length; i++) await loadBundledSample(list[i], i);
      setStatus('3 amostras .WAV carregadas (R1–R3)');
    } else {
      await loadBundledSample(val, state.activeReel);
      setStatus(`WAV carregado em R${state.activeReel + 1}`);
    }
  } catch {
    setStatus('Falha ao carregar amostra .WAV');
  }
});

btnMute.addEventListener('click', () => {
  const r = state.reels[state.activeReel];
  r.muted = !r.muted;
  workletNode?.port.postMessage({ type: 'setReelParam', reel: state.activeReel, muted: r.muted });
  syncControlsToActiveReel();
});

btnSolo.addEventListener('click', () => {
  const r = state.reels[state.activeReel];
  r.solo = !r.solo;
  workletNode?.port.postMessage({ type: 'setReelParam', reel: state.activeReel, solo: r.solo });
  syncControlsToActiveReel();
});

btnReverse.addEventListener('click', () => {
  const r = state.reels[state.activeReel];
  r.speed = r.speed === 0 ? -1 : -r.speed;
  workletNode?.port.postMessage({ type: 'setReelParam', reel: state.activeReel, speed: r.speed });
  syncControlsToActiveReel();
});

btnOverdub.addEventListener('click', async () => {
  await ensureAudio();
  state.overdub = !state.overdub;
  btnOverdub.classList.toggle('is-recording', state.overdub);
  btnOverdub.setAttribute('aria-pressed', String(state.overdub));
  workletNode.port.postMessage({ type: 'setGlobal', overdub: state.overdub });
  setStatus(state.overdub ? `Overdub R${state.activeReel + 1}` : 'Ativo');
});

btnFreeze?.addEventListener('click', async () => {
  await ensureAudio();
  state.freeze = !state.freeze;
  btnFreeze.classList.toggle('is-active', state.freeze);
  btnFreeze.setAttribute('aria-pressed', String(state.freeze));
  workletNode.port.postMessage({ type: 'setGlobal', freeze: state.freeze });
  setStatus(state.freeze ? 'Freeze ativo (buffer protegido)' : 'Ativo');
});

btnSeed?.addEventListener('click', async () => {
  await ensureAudio();
  const r = state.reels[state.activeReel];
  const seedNotes = [146.83, 220.0, 293.66, 329.63];
  const buf = synthesizeDemoReelBuffer(r.lengthSec, seedNotes[state.activeReel], state.activeReel, audioCtx.sampleRate);
  workletNode.port.postMessage({ type: 'loadBuffer', reel: state.activeReel, samples: buf }, [buf.buffer]);
  hasAudioLoaded = true;
  setStatus(`R${state.activeReel + 1} semeado`);
});

btnSyncHeads?.addEventListener('click', () => {
  workletNode?.port.postMessage({ type: 'syncHeads' });
  setStatus('4 cabeçotes alinhados em fase');
});

btnResetMix?.addEventListener('click', () => {
  const defaultPans = [-0.65, -0.22, 0.22, 0.65];
  state.reels.forEach((r, i) => { r.speed = 1.0; r.gain = 0.78; r.feedback = 0.88; r.drift = 1.0; r.pan = defaultPans[i]; r.muted = false; r.solo = false; });
  state.cascade = 0; state.toneHz = 14000; state.freeze = false;
  syncControlsToActiveReel();
  pushAllStateToWorklet();
  setStatus('Mix restaurado (buffers mantidos)');
});

btnClearReel.addEventListener('click', () => {
  workletNode?.port.postMessage({ type: 'clearReel', reel: state.activeReel });
  setStatus(`R${state.activeReel + 1} limpo`);
});

btnExport.addEventListener('click', async () => {
  await ensureAudio();
  if (!state.bouncing) {
    state.bouncing = true;
    btnExport.textContent = 'Parar & Salvar';
    btnExport.classList.add('is-recording');
    const mode = selBounceMode.value;
    const durationSec = mode === 'cycle'
      ? state.reels[state.activeReel].lengthSec / Math.max(0.25, Math.abs(state.reels[state.activeReel].speed))
      : mode === 'manual' ? 60 : Number(mode);
    workletNode.port.postMessage({ type: 'startBounce', durationSec });
  } else {
    workletNode.port.postMessage({ type: 'stopBounce' });
  }
});

btnExportStems.addEventListener('click', async () => {
  await ensureAudio();
  workletNode.port.postMessage({ type: 'exportStems' });
});

btnExportPack.addEventListener('click', () => {
  const pack = exportTapeSayrPack(state);
  triggerBlobDownload(
    new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }),
    'sayr-tape-patch.sayrpack'
  );
  setStatus('.sayrpack salvo');
});

inpSayrPack.addEventListener('change', async () => {
  const file = inpSayrPack.files?.[0];
  if (!file) return;
  try {
    const parsed = parseTapeSayrPack(JSON.parse(await file.text()));
    state.saturation = parsed.saturation;
    state.wear = parsed.wear;
    state.ratioLock = parsed.ratioLock;
    state.reels = parsed.reels;
    syncControlsToActiveReel();
    pushAllStateToWorklet();
    setStatus('.sayrpack carregado');
  } catch {
    setStatus('.sayrpack inválido');
  } finally {
    inpSayrPack.value = '';
  }
});

btnSharePreset.addEventListener('click', async () => {
  window.history.replaceState(null, '', encodePresetHash());
  try { await navigator.clipboard.writeText(window.location.href); setStatus('Preset copiado'); }
  catch { setStatus('Hash atualizado'); }
});

inpAudioFile.addEventListener('change', (ev) => {
  const file = ev.target.files?.[0];
  if (file) loadAudioFile(file);
  inpAudioFile.value = '';
});

dropzone.addEventListener('dragover', (ev) => { ev.preventDefault(); dropzone.classList.add('is-dragover'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
dropzone.addEventListener('drop', (ev) => {
  ev.preventDefault();
  dropzone.classList.remove('is-dragover');
  const file = ev.dataTransfer?.files?.[0];
  if (file) loadAudioFile(file);
});

rngLen.addEventListener('input', () => {
  const v = Number(rngLen.value);
  state.reels[state.activeReel].lengthSec = v;
  valLen.textContent = v.toFixed(1);
  workletNode?.port.postMessage({ type: 'setReelParam', reel: state.activeReel, lengthSec: v });
});

rngSpeed.addEventListener('input', () => {
  let v = Number(rngSpeed.value);
  if (state.ratioLock) v = snapToMusicalRatio(v);
  state.reels[state.activeReel].speed = v;
  rngSpeed.value = String(v);
  valSpeed.textContent = `${v.toFixed(2)}x`;
  btnReverse.classList.toggle('is-active', v < 0);
  workletNode?.port.postMessage({ type: 'setReelParam', reel: state.activeReel, speed: v });
});

rngFb.addEventListener('input', () => {
  const v = Number(rngFb.value);
  state.reels[state.activeReel].feedback = v;
  valFb.textContent = `${Math.round(v * 100)}%`;
  workletNode?.port.postMessage({ type: 'setReelParam', reel: state.activeReel, feedback: v });
});

rngGain.addEventListener('input', () => {
  const v = Number(rngGain.value);
  state.reels[state.activeReel].gain = v;
  valGain.textContent = `${Math.round(v * 100)}%`;
  workletNode?.port.postMessage({ type: 'setReelParam', reel: state.activeReel, gain: v });
});

rngPan?.addEventListener('input', () => {
  const v = Number(rngPan.value);
  state.reels[state.activeReel].pan = v;
  if (valPan) valPan.textContent = Math.abs(v) < 0.05 ? 'C' : v < 0 ? `L${Math.round(-v * 100)}` : `R${Math.round(v * 100)}`;
  workletNode?.port.postMessage({ type: 'setReelParam', reel: state.activeReel, pan: v });
});

rngCascade?.addEventListener('input', () => {
  state.cascade = Number(rngCascade.value);
  if (valCascade) valCascade.textContent = `${Math.round(state.cascade * 100)}%`;
  workletNode?.port.postMessage({ type: 'setGlobal', cascade: state.cascade });
});

rngTone?.addEventListener('input', () => {
  state.toneHz = Number(rngTone.value);
  if (valTone) valTone.textContent = state.toneHz >= 1000 ? `${(state.toneHz / 1000).toFixed(1)} kHz` : `${state.toneHz} Hz`;
  workletNode?.port.postMessage({ type: 'setGlobal', toneHz: state.toneHz });
});

rngDrift.addEventListener('input', () => {
  const v = Number(rngDrift.value);
  state.reels[state.activeReel].drift = v;
  valDrift.textContent = `${v.toFixed(2)}x`;
  workletNode?.port.postMessage({ type: 'setReelParam', reel: state.activeReel, drift: v });
});

rngSat.addEventListener('input', () => {
  state.saturation = Number(rngSat.value);
  valSat.textContent = state.saturation.toFixed(2);
  workletNode?.port.postMessage({ type: 'setGlobal', saturation: state.saturation });
});

rngWear.addEventListener('input', () => {
  state.wear = Number(rngWear.value);
  valWear.textContent = `${Math.round(state.wear * 100)}%`;
  workletNode?.port.postMessage({
    type: 'setGlobal',
    wear: state.wear,
    hysteresis: 0.1 + state.wear * 0.55,
    wowDepth: 0.001 + state.wear * 0.009
  });
});

selPrimePreset.addEventListener('change', () => {
  selPrimePreset.value.split(',').map(Number).forEach((len, idx) => {
    state.reels[idx].lengthSec = len;
    workletNode?.port.postMessage({ type: 'setReelParam', reel: idx, lengthSec: len });
  });
  syncControlsToActiveReel();
  setStatus('Razões primas aplicadas');
});

chkRatioLock.addEventListener('change', () => { state.ratioLock = chkRatioLock.checked; });

const SESSION_KEY = 'sayr-tape:session:v1';
let saveSessionTimer = null;
function scheduleSaveSession() {
  clearTimeout(saveSessionTimer);
  saveSessionTimer = setTimeout(() => {
    try {
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        saturation: state.saturation, wear: state.wear, cascade: state.cascade,
        toneHz: state.toneHz, ratioLock: state.ratioLock, reels: state.reels
      }));
    } catch { /* ignore private mode */ }
  }, 300);
}
function loadSavedSession() {
  if (window.location.hash.startsWith('#s=')) return;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return;
    const s = JSON.parse(raw);
    if (typeof s.saturation === 'number') state.saturation = s.saturation;
    if (typeof s.wear === 'number') state.wear = s.wear;
    if (typeof s.cascade === 'number') state.cascade = s.cascade;
    if (typeof s.toneHz === 'number') state.toneHz = s.toneHz;
    if (typeof s.ratioLock === 'boolean') state.ratioLock = s.ratioLock;
    if (Array.isArray(s.reels) && s.reels.length === 4) {
      state.reels = s.reels.map((r, i) => ({ ...state.reels[i], ...r }));
    }
  } catch { /* ignore */ }
}
document.getElementById('controls-panel')?.addEventListener('input', scheduleSaveSession);
document.getElementById('controls-panel')?.addEventListener('change', scheduleSaveSession);
loadSavedSession();
loadPresetFromHash();
buildReelTabs();
syncControlsToActiveReel();

window.addEventListener('keydown', (ev) => {
  if (/INPUT|SELECT|TEXTAREA|BUTTON/.test(document.activeElement?.tagName || '')) return;
  if (ev.code === 'Space') { ev.preventDefault(); toggleAudio(); }
  else if (['1', '2', '3', '4'].includes(ev.key)) selectReel(Number(ev.key) - 1);
  else if (ev.key.toLowerCase() === 'f') btnFreeze?.click();
  else if (ev.key.toLowerCase() === 'm') btnMute.click();
});

const renderer = new TapeCanvasRenderer(
  document.getElementById('primary-canvas'),
  () => state,
  (idx) => selectReel(idx),
  (idx, phase) => {
    state.phases[idx] = phase;
    workletNode?.port.postMessage({ type: 'seekReel', reel: idx, phase });
  },
  (idx) => {
    state.reels[idx].muted = !state.reels[idx].muted;
    workletNode?.port.postMessage({ type: 'setReelParam', reel: idx, muted: state.reels[idx].muted });
    syncControlsToActiveReel();
  }
);
renderer.start();

console.info(`[${APP_SLUG}] v0.9.0-rc1 standalone pronto.`);

initSayrShell();
