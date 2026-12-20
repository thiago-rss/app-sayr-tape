/**
 * tape-canvas.js (v1.3.0) — Astrolábio Sayr Instrumentarium com N órbitas customizáveis (1–8).
 * - Clique em qualquer anel para selecionar a órbita
 * - Arraste ao longo do anel para scrub direto do cabeçote
 * - Duplo clique em um anel para alternar Mute
 */

function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  const g = (v, fb) => (cs.getPropertyValue(v) || '').trim() || fb;
  const light = document.documentElement.dataset.mode === 'light';
  return {
    accent: g('--accent', '#dfb86c'),
    accent2: g('--accent-2', '#c8a3de'),
    ink: g('--text', '#f3e5d0'),
    muted: g('--text-muted', '#bfb3a3'),
    danger: g('--danger', '#ef4444'),
    ringBase: light ? 'rgba(28, 23, 18, 0.16)' : 'rgba(243, 229, 208, 0.14)',
    ringActive: light ? 'rgba(28, 23, 18, 0.44)' : 'rgba(243, 229, 208, 0.42)',
    brassHair: light ? 'rgba(154, 91, 19, 0.28)' : 'rgba(223, 184, 108, 0.28)',
    orbitColors: [
      g('--accent', '#dfb86c'),
      '#5bc0eb',
      g('--accent-2', '#c8a3de'),
      '#5bc994',
      '#f4a261',
      '#a8dadc',
      '#e76f51',
      '#b8f2e6'
    ]
  };
}

export class TapeCanvasRenderer {
  constructor(canvas, getState, onSelectReel, onScrubReel, onToggleMute) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.getState = getState;
    this.onSelectReel = onSelectReel;
    this.onScrubReel = onScrubReel;
    this.onToggleMute = onToggleMute;
    this.rafId = null;
    this.t = 0;
    this.draggingReel = -1;
    this.bindPointer();
  }

  getGeometry(rect) {
    const state = this.getState();
    const count = Math.max(1, Math.min(8, state.activeCount || state.reels.length || 4));
    const cx = rect.width * 0.5;
    const cy = rect.height * 0.5;
    const maxR = Math.min(rect.width, rect.height) * 0.415;
    const minR = count === 1 ? maxR * 0.65 : maxR * (count >= 6 ? 0.20 : 0.27);
    const step = count > 1 ? (maxR - minR) / (count - 1) : 0;
    return { count, cx, cy, maxR, minR, step };
  }

  hitTestRing(ev) {
    const rect = this.canvas.getBoundingClientRect();
    const { count, cx, cy, minR, step } = this.getGeometry(rect);
    const dx = ev.clientX - rect.left - cx;
    const dy = ev.clientY - rect.top - cy;
    const dist = Math.hypot(dx, dy);

    let closest = 0;
    let bestErr = Infinity;
    for (let i = 0; i < count; i++) {
      const err = Math.abs(dist - (minR + i * step));
      if (err < bestErr) { bestErr = err; closest = i; }
    }
    const angle = Math.atan2(dy, dx) + Math.PI * 0.5;
    const phase = ((angle / (Math.PI * 2)) % 1 + 1) % 1;
    const hitTol = count === 1 ? 42 : Math.max(14, step * 0.62);
    return { hit: bestErr < hitTol, reel: closest, phase };
  }

  bindPointer() {
    this.canvas.addEventListener('pointerdown', (ev) => {
      const { hit, reel, phase } = this.hitTestRing(ev);
      if (!hit) return;
      this.canvas.setPointerCapture(ev.pointerId);
      this.draggingReel = reel;
      this.onSelectReel?.(reel);
      this.onScrubReel?.(reel, phase);
    });
    this.canvas.addEventListener('pointermove', (ev) => {
      if (this.draggingReel < 0 || ev.buttons === 0) return;
      const { phase } = this.hitTestRing(ev);
      this.onScrubReel?.(this.draggingReel, phase);
    });
    const end = () => { this.draggingReel = -1; };
    this.canvas.addEventListener('pointerup', end);
    this.canvas.addEventListener('pointercancel', end);
    this.canvas.addEventListener('dblclick', (ev) => {
      const { hit, reel } = this.hitTestRing(ev);
      if (hit) this.onToggleMute?.(reel);
    });
  }

  start() {
    if (this.rafId) return;
    const loop = () => {
      this.t += 0.016;
      this.draw();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  drawRosetteHub(ctx, cx, cy, r, pal, activeSpin) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(activeSpin * 0.15);
    ctx.strokeStyle = pal.brassHair;
    ctx.lineWidth = 1;
    const petals = 8;
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.35, Math.sin(a) * r * 0.35);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.56, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  draw() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || 360;
    const h = this.canvas.clientHeight || 360;
    if (this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr)) {
      this.canvas.width = Math.floor(w * dpr);
      this.canvas.height = Math.floor(h * dpr);
    }

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const pal = readPalette();
    const state = this.getState();
    const { count, cx, cy, maxR, minR, step } = this.getGeometry({ width: w, height: h });

    // Ambient breathing golden/nebula aura
    const breathe = 0.5 + 0.5 * Math.sin(this.t * 0.8);
    const bgGrad = ctx.createRadialGradient(cx, cy, minR * 0.12, cx, cy, maxR * 1.18);
    bgGrad.addColorStop(0, pal.accent);
    bgGrad.addColorStop(0.55, pal.accent2);
    bgGrad.addColorStop(1, 'transparent');
    ctx.save();
    ctx.globalAlpha = 0.055 + breathe * 0.03;
    ctx.fillStyle = bgGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 1.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Sayr Instrumentarium Astrolabe Bezel (72 vernier ticks + 12 cardinal finials)
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, maxR + 12, 0, Math.PI * 2);
    ctx.strokeStyle = pal.brassHair;
    ctx.lineWidth = 1;
    ctx.stroke();

    for (let k = 0; k < 72; k++) {
      const a = (k / 72) * Math.PI * 2 - Math.PI * 0.5;
      const isCard = k % 6 === 0;
      const inner = isCard ? maxR + 4 : maxR + 8;
      const outer = isCard ? maxR + 16 : maxR + 12;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
      ctx.strokeStyle = isCard ? pal.accent : pal.ringBase;
      ctx.globalAlpha = isCard ? 0.55 : 0.7;
      ctx.lineWidth = isCard ? 1.4 : 0.8;
      ctx.stroke();
    }
    ctx.restore();

    // Subtle harmonic cross-meridians
    ctx.save();
    ctx.strokeStyle = pal.ringBase;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 0.7;
    for (let m = 0; m < 4; m++) {
      const a = (m / 4) * Math.PI;
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(a) * maxR, cy - Math.sin(a) * maxR);
      ctx.lineTo(cx + Math.cos(a) * maxR, cy + Math.sin(a) * maxR);
      ctx.stroke();
    }
    ctx.restore();

    // Center Oud/Astrolabe Rosette
    this.drawRosetteHub(ctx, cx, cy, Math.max(20, minR * 0.55), pal, state.running ? this.t : this.t * 0.25);

    // Draw all N customizable orbits (1..8)
    for (let i = 0; i < count; i++) {
      const reel = state.reels[i];
      if (!reel) continue;
      const r = minR + i * step;
      const isActive = state.activeReel === i;
      const color = pal.orbitColors[i % pal.orbitColors.length];
      const phase = state.running ? (state.phases[i] || 0) : ((this.t * 0.032 * (i + 1)) % 1);
      const level = Math.min(1, (state.levels[i] || 0) * 3.6);
      const angle = phase * Math.PI * 2 - Math.PI * 0.5;

      // Double-rail engraved brass instrument track
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = isActive ? pal.ringActive : pal.ringBase;
      ctx.lineWidth = isActive ? 2.2 : 1.1;
      ctx.stroke();

      if (isActive) {
        ctx.beginPath();
        ctx.arc(cx, cy, r - 3.5, 0, Math.PI * 2);
        ctx.strokeStyle = pal.brassHair;
        ctx.lineWidth = 0.7;
        ctx.stroke();

        // Loop In / Loop Out brass calipers on active orbit
        const aIn = (reel.loopStart || 0) * Math.PI * 2 - Math.PI * 0.5;
        const aOut = (reel.loopEnd ?? 1) * Math.PI * 2 - Math.PI * 0.5;
        if (reel.loopStart > 0.01 || reel.loopEnd < 0.99) {
          ctx.beginPath();
          ctx.arc(cx, cy, r, aIn, aOut);
          ctx.strokeStyle = pal.accent;
          ctx.globalAlpha = 0.35;
          ctx.lineWidth = 6;
          ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }

      // Acoustic resonance halo when sounding
      if (level > 0.03 && !reel.muted) {
        ctx.beginPath();
        ctx.arc(cx, cy, r + level * 5.5, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.globalAlpha = Math.min(0.35, level * 0.45);
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // Luminous comet-tail phase ribbon
      const tailLen = (0.38 + level * 1.2) * (reel.speed < 0 ? -1 : 1);
      ctx.beginPath();
      ctx.arc(cx, cy, r, tailLen > 0 ? angle - tailLen : angle, tailLen > 0 ? angle : angle - tailLen);
      ctx.strokeStyle = reel.muted ? pal.ringBase : color;
      ctx.lineWidth = isActive ? 4.2 + level * 3.5 : 2.3 + level * 2.5;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Engraved phase jewel
      const hx = cx + Math.cos(angle) * r;
      const hy = cy + Math.sin(angle) * r;
      ctx.beginPath();
      ctx.arc(hx, hy, isActive ? 6.5 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = state.overdub && isActive ? pal.danger : reel.muted ? pal.muted : color;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(hx, hy, isActive ? 2.3 : 1.5, 0, Math.PI * 2);
      ctx.fillStyle = pal.ink;
      ctx.fill();

      // Crisp orbit telemetry label
      if (count <= 6 || isActive || i % 2 === 0) {
        ctx.fillStyle = isActive ? pal.ink : pal.muted;
        ctx.font = isActive ? '600 10px ui-monospace, monospace' : '9px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`R${i + 1} · ${reel.lengthSec.toFixed(1)}s · ${reel.speed.toFixed(2)}×${reel.muted ? ' [M]' : ''}`, cx, cy - r - 5);
      }
    }

    // Center hub status
    ctx.fillStyle = state.freeze ? pal.accent2 : state.overdub ? pal.danger : pal.ink;
    ctx.font = '700 10px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(state.freeze ? 'FREEZE' : state.overdub ? 'OVERDUB' : state.running ? `ÓRBITA ${state.activeReel + 1}/${count}` : `${count} ÓRBITAS`, cx, cy);
  }
}
