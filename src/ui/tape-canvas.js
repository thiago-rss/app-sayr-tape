/**
 * tape-canvas.js — Visualização escultural Sayr Instrumentarium dos 4 rolos assíncronos.
 * - Clique em um anel para selecionar o rolo
 * - Arraste ao longo do anel para fazer scrub direto do cabeçote
 * - Duplo clique em um anel para alternar Mute
 */

function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  const g = (v, fb) => (cs.getPropertyValue(v) || '').trim() || fb;
  const light = document.documentElement.getAttribute('data-color-scheme') === 'light';
  return {
    gold: g('--accent-gold', '#dfb86c'),
    compare: g('--accent-compare', '#7bb8de'),
    micro: g('--accent-micro', '#c8a3de'),
    ok: g('--status-ok', '#5bc994'),
    danger: g('--status-danger', '#e07575'),
    ink: g('--text-primary', '#f2eadf'),
    muted: g('--text-muted', '#bfb3a3'),
    ringBase: light ? 'rgba(28, 23, 18, 0.14)' : 'rgba(242, 234, 223, 0.12)',
    ringActive: light ? 'rgba(28, 23, 18, 0.36)' : 'rgba(242, 234, 223, 0.34)'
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

  hitTestRing(ev) {
    const rect = this.canvas.getBoundingClientRect();
    const cx = rect.width * 0.5;
    const cy = rect.height * 0.5;
    const dx = ev.clientX - rect.left - cx;
    const dy = ev.clientY - rect.top - cy;
    const dist = Math.hypot(dx, dy);
    const maxR = Math.min(rect.width, rect.height) * 0.41;
    const minR = maxR * 0.28;
    const step = (maxR - minR) / 3;

    let closest = 0;
    let bestErr = Infinity;
    for (let i = 0; i < 4; i++) {
      const err = Math.abs(dist - (minR + i * step));
      if (err < bestErr) { bestErr = err; closest = i; }
    }
    const angle = Math.atan2(dy, dx) + Math.PI * 0.5;
    const phase = ((angle / (Math.PI * 2)) % 1 + 1) % 1;
    return { hit: bestErr < step * 0.65, reel: closest, phase };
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

  draw() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth || 360;
    const h = this.canvas.clientHeight || 280;
    if (this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr)) {
      this.canvas.width = Math.floor(w * dpr);
      this.canvas.height = Math.floor(h * dpr);
    }

    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const pal = readPalette();
    const reelColors = [pal.gold, pal.compare, pal.micro, pal.ok];
    const state = this.getState();
    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = Math.min(w, h) * 0.41;
    const minR = maxR * 0.28;
    const step = (maxR - minR) / 3;

    // Astrolabe radial degree marks (subtle sculptural geometry)
    ctx.save();
    ctx.strokeStyle = pal.ringBase;
    ctx.lineWidth = 1;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const inner = k % 6 === 0 ? maxR + 6 : maxR + 10;
      const outer = maxR + 15;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
      ctx.stroke();
    }
    ctx.restore();

    const breathe = 0.5 + 0.5 * Math.sin(this.t * 0.9);
    const bgGrad = ctx.createRadialGradient(cx, cy, minR * 0.15, cx, cy, maxR * 1.15);
    bgGrad.addColorStop(0, pal.gold);
    bgGrad.addColorStop(1, 'transparent');
    ctx.save();
    ctx.globalAlpha = 0.06 + breathe * 0.04;
    ctx.fillStyle = bgGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 1.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    for (let i = 0; i < 4; i++) {
      const reel = state.reels[i];
      const r = minR + i * step;
      const isActive = state.activeReel === i;
      const color = reelColors[i];
      const phase = state.running ? (state.phases[i] || 0) : ((this.t * 0.035 * (i + 1)) % 1);
      const level = Math.min(1, (state.levels[i] || 0) * 3.5);
      const angle = phase * Math.PI * 2 - Math.PI * 0.5;

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = isActive ? pal.ringActive : pal.ringBase;
      ctx.lineWidth = isActive ? 2.4 : 1.2;
      ctx.stroke();

      if (level > 0.03 && !reel.muted) {
        ctx.beginPath();
        ctx.arc(cx, cy, r + level * 6, 0, Math.PI * 2);
        ctx.strokeStyle = color;
        ctx.globalAlpha = Math.min(0.32, level * 0.45);
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      const tailLen = (0.35 + level * 1.15) * (reel.speed < 0 ? -1 : 1);
      ctx.beginPath();
      ctx.arc(cx, cy, r, tailLen > 0 ? angle - tailLen : angle, tailLen > 0 ? angle : angle - tailLen);
      ctx.strokeStyle = reel.muted ? pal.ringBase : color;
      ctx.lineWidth = isActive ? 4.5 + level * 4 : 2.5 + level * 3;
      ctx.lineCap = 'round';
      ctx.stroke();

      const hx = cx + Math.cos(angle) * r;
      const hy = cy + Math.sin(angle) * r;
      ctx.beginPath();
      ctx.arc(hx, hy, isActive ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = state.overdub && isActive ? pal.danger : reel.muted ? pal.muted : color;
      ctx.fill();

      ctx.fillStyle = isActive ? pal.ink : pal.muted;
      ctx.font = isActive ? '600 11px system-ui, -apple-system, sans-serif' : '11px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`R${i + 1} · ${reel.lengthSec.toFixed(1)}s ${reel.speed.toFixed(2)}x${reel.muted ? ' [M]' : ''}`, cx, cy - r - 6);
    }

    ctx.fillStyle = state.freeze ? pal.compare : state.overdub ? pal.danger : pal.ink;
    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(state.freeze ? 'FREEZE' : state.overdub ? 'OVERDUB' : state.running ? `ROLO ${state.activeReel + 1}` : 'STANDBY', cx, cy);
  }
}
