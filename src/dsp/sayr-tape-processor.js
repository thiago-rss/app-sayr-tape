/**
 * sayr-tape-processor.js — 4 rolos assíncronos independentes em AudioWorklet.
 */

const MAX_SECONDS = 30;
const NUM_REELS = 4;

function hermite4(xm1, x0, x1, x2, t) {
  const c0 = x0;
  const c1 = 0.5 * (x1 - xm1);
  const c2 = xm1 - 2.5 * x0 + 2.0 * x1 - 0.5 * x2;
  const c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
  return ((c3 * t + c2) * t + c1) * t + c0;
}

function softClipTanh(x, drive) {
  const v = x * drive;
  if (v > 4) return 1;
  if (v < -4) return -1;
  return Math.tanh(v);
}

class SayrTapeProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.maxSamples = Math.floor(sampleRate * MAX_SECONDS);
    this.reels = [];
    const defaultLens = [3.1, 5.3, 7.1, 11.3];
    const defaultPans = [-0.65, -0.22, 0.22, 0.65];
    const wowRates = [0.23, 0.31, 0.19, 0.29];

    for (let i = 0; i < NUM_REELS; i++) {
      this.reels.push({
        buffer: new Float32Array(this.maxSamples),
        lengthSamples: Math.min(this.maxSamples, Math.floor(defaultLens[i] * sampleRate)),
        playhead: 0,
        speed: 1.0,
        gain: 0.78,
        feedback: 0.88,
        pan: defaultPans[i],
        muted: false,
        lpState: 0,
        wowPhase: i * 1.47,
        wowRate: wowRates[i],
        flutterPhase: i * 2.13,
        rmsAcc: 0
      });
    }

    this.activeReel = 0;
    this.overdub = false;
    this.saturation = 1.35;
    this.wear = 0.28;
    this.wowDepth = 0.0025;
    this.inputMonitor = 0.35;

    this.isBouncing = false;
    this.bounceMaxFrames = Math.floor(sampleRate * 60);
    this.bounceL = [];
    this.bounceR = [];
    this.bounceFrames = 0;

    this.telemetryCounter = 0;
    this.telemetryInterval = Math.max(1, Math.floor(sampleRate / 30 / 128));

    this.port.onmessage = (event) => this.handleMessage(event.data);
  }

  handleMessage(msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'ping':
        this.port.postMessage({ type: 'pong', sampleRate });
        break;
      case 'setReelParam': {
        const reel = this.reels[msg.reel];
        if (!reel) break;
        if (typeof msg.lengthSec === 'number') {
          const clamped = Math.max(0.25, Math.min(MAX_SECONDS, msg.lengthSec));
          reel.lengthSamples = Math.min(this.maxSamples, Math.floor(clamped * sampleRate));
          reel.playhead = reel.playhead % reel.lengthSamples;
        }
        if (typeof msg.speed === 'number') reel.speed = Math.max(-2, Math.min(2, msg.speed));
        if (typeof msg.gain === 'number') reel.gain = Math.max(0, Math.min(1.2, msg.gain));
        if (typeof msg.feedback === 'number') reel.feedback = Math.max(0, Math.min(0.99, msg.feedback));
        if (typeof msg.pan === 'number') reel.pan = Math.max(-1, Math.min(1, msg.pan));
        if (typeof msg.muted === 'boolean') reel.muted = msg.muted;
        break;
      }
      case 'setGlobal':
        if (typeof msg.activeReel === 'number') {
          this.activeReel = Math.max(0, Math.min(NUM_REELS - 1, msg.activeReel));
        }
        if (typeof msg.overdub === 'boolean') this.overdub = msg.overdub;
        if (typeof msg.saturation === 'number') this.saturation = Math.max(0.5, Math.min(4.0, msg.saturation));
        if (typeof msg.wear === 'number') this.wear = Math.max(0, Math.min(0.95, msg.wear));
        if (typeof msg.wowDepth === 'number') this.wowDepth = Math.max(0, Math.min(0.02, msg.wowDepth));
        if (typeof msg.inputMonitor === 'number') this.inputMonitor = Math.max(0, Math.min(1, msg.inputMonitor));
        break;
      case 'clearReel': {
        const reel = this.reels[msg.reel ?? this.activeReel];
        if (reel) {
          reel.buffer.fill(0);
          reel.lpState = 0;
        }
        break;
      }
      case 'clearAll':
        for (const r of this.reels) {
          r.buffer.fill(0);
          r.lpState = 0;
        }
        break;
      case 'loadBuffer': {
        const reel = this.reels[msg.reel ?? this.activeReel];
        if (reel && msg.samples instanceof Float32Array) {
          reel.buffer.fill(0);
          const count = Math.min(this.maxSamples, msg.samples.length);
          reel.buffer.set(msg.samples.subarray(0, count), 0);
          reel.lengthSamples = Math.max(Math.floor(0.25 * sampleRate), count);
          reel.playhead = 0;
          reel.lpState = 0;
        }
        break;
      }
      case 'startBounce':
        this.isBouncing = true;
        this.bounceL = [];
        this.bounceR = [];
        this.bounceFrames = 0;
        break;
      case 'stopBounce':
        this.finishBounce();
        break;
      default:
        break;
    }
  }

  finishBounce() {
    if (!this.isBouncing) return;
    this.isBouncing = false;
    const total = this.bounceFrames;
    const outL = new Float32Array(total);
    const outR = new Float32Array(total);
    let offset = 0;
    for (let i = 0; i < this.bounceL.length; i++) {
      outL.set(this.bounceL[i], offset);
      outR.set(this.bounceR[i], offset);
      offset += this.bounceL[i].length;
    }
    this.bounceL = [];
    this.bounceR = [];
    this.bounceFrames = 0;
    this.port.postMessage(
      { type: 'bounceComplete', sampleRate, left: outL, right: outR },
      [outL.buffer, outR.buffer]
    );
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const outL = output[0];
    const outR = output[1] || outL;
    const blockLen = outL.length;
    const inL = input?.[0];
    const inR = input?.[1] || inL;

    const lpAlpha = 0.08 + (1 - this.wear) * 0.85;
    const twoPiOverSr = (2 * Math.PI) / sampleRate;

    for (let i = 0; i < blockLen; i++) {
      const dry = inL ? 0.5 * (inL[i] + (inR ? inR[i] : inL[i])) : 0;
      let mixL = dry * this.inputMonitor;
      let mixR = dry * this.inputMonitor;

      for (let rIdx = 0; rIdx < NUM_REELS; rIdx++) {
        const reel = this.reels[rIdx];
        const len = reel.lengthSamples;
        const buf = reel.buffer;

        reel.wowPhase += reel.wowRate * twoPiOverSr;
        if (reel.wowPhase > 6.28318530718) reel.wowPhase -= 6.28318530718;
        reel.flutterPhase += 6.7 * twoPiOverSr;
        if (reel.flutterPhase > 6.28318530718) reel.flutterPhase -= 6.28318530718;

        const mod = 1 + this.wowDepth * (Math.sin(reel.wowPhase) + 0.25 * Math.sin(reel.flutterPhase));
        const pos = reel.playhead;
        const i0 = Math.floor(pos);
        const frac = pos - i0;
        const im1 = (i0 - 1 + len) % len;
        const i1 = (i0 + 1) % len;
        const i2 = (i0 + 2) % len;

        const readSample = hermite4(buf[im1], buf[i0], buf[i1], buf[i2], frac);

        if (this.overdub && rIdx === this.activeReel) {
          reel.lpState += lpAlpha * (readSample - reel.lpState);
          buf[i0] = softClipTanh(reel.lpState * reel.feedback + dry, this.saturation);
        }

        const outSample = reel.muted ? 0 : softClipTanh(readSample, this.saturation) * reel.gain;
        reel.rmsAcc += outSample * outSample;

        const panAngle = (reel.pan * 0.5 + 0.5) * 1.57079632679;
        mixL += outSample * Math.cos(panAngle);
        mixR += outSample * Math.sin(panAngle);

        let nextPos = pos + reel.speed * mod;
        if (nextPos >= len) nextPos -= len;
        else if (nextPos < 0) nextPos += len;
        reel.playhead = nextPos;
      }

      outL[i] = softClipTanh(mixL, 1.0);
      outR[i] = softClipTanh(mixR, 1.0);
    }

    if (this.isBouncing) {
      this.bounceL.push(new Float32Array(outL));
      this.bounceR.push(new Float32Array(outR));
      this.bounceFrames += blockLen;
      if (this.bounceFrames >= this.bounceMaxFrames) {
        this.finishBounce();
      }
    }

    this.telemetryCounter += 1;
    if (this.telemetryCounter >= this.telemetryInterval) {
      this.telemetryCounter = 0;
      const denom = blockLen * this.telemetryInterval;
      const phases = [];
      const levels = [];
      for (let r = 0; r < NUM_REELS; r++) {
        const reel = this.reels[r];
        phases.push(reel.playhead / reel.lengthSamples);
        levels.push(Math.sqrt(reel.rmsAcc / denom));
        reel.rmsAcc = 0;
      }
      this.port.postMessage({
        type: 'telemetry',
        phases,
        levels,
        bounceSec: this.isBouncing ? this.bounceFrames / sampleRate : 0
      });
    }

    return true;
  }
}

registerProcessor('sayr-tape-processor', SayrTapeProcessor);
