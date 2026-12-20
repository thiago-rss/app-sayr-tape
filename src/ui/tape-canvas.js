/**
 * tape-canvas.js — Visualização escultural abstrata dos 4 rolos assíncronos.
 */

const REEL_COLORS = ['#e5a93c', '#5bc0be', '#d972ff', '#7bd389'];

export class TapeCanvasRenderer {
  constructor(canvas, getState, onSelectReel) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.getState = getState;
    this.onSelectReel = onSelectReel;
    this.rafId = null;
    this.t = 0;
    this.bindPointer();
  }

  bindPointer() {
    this.canvas.addEventListener('pointerdown', (ev) => {
      const rect = this.canvas.getBoundingClientRect();
      const cx = rect.width * 0.5;
      const cy = rect.height * 0.5;
      const dist = Math.hypot(ev.clientX - rect.left - cx, ev.clientY - rect.top - cy);
      const maxR = Math.min(rect.width, rect.height) * 0.42;
      const minR = maxR * 0.28;
      const step = (maxR - minR) / 3;

      let closest = 0;
      let bestErr = Infinity;
      for (let i = 0; i < 4; i++) {
        const err = Math.abs(dist - (minR + i * step));
        if (err < bestErr) {
          bestErr = err;
          closest = i;
        }
      }
      if (bestErr < step * 0.65) this.onSelectReel?.(closest);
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

    const state = this.getState();
    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = Math.min(w, h) * 0.42;
    const minR = maxR * 0.28;
    const step = (maxR - minR) / 3;

    const breathe = 0.5 + 0.5 * Math.sin(this.t * 0.9);
    const bgGrad = ctx.createRadialGradient(cx, cy, minR * 0.2, cx, cy, maxR * 1.25);
    bgGrad.addColorStop(0, `rgba(229, 169, 60, ${0.06 + breathe * 0.04})`);
    bgGrad.addColorStop(0.6, 'rgba(20, 24, 34, 0.25)');
    bgGrad.addColorStop(1, 'rgba(11, 13, 18, 0)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 4; i++) {
      const reel = state.reels[i];
      const r = minR + i * step;
      const isActive = state.activeReel === i;
      const color = REEL_COLORS[i];
      const phase = state.running ? (state.phases[i] || 0) : ((this.t * 0.04 * (i + 1)) % 1);
      const level = Math.min(1, (state.levels[i] || 0) * 3.5);
      const angle = phase * Math.PI * 2 - Math.PI * 0.5;

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = isActive ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.1)';
      ctx.lineWidth = isActive ? 2.5 : 1.25;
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

      const tailLen = (0.35 + level * 1.1) * (reel.speed < 0 ? -1 : 1);
      ctx.beginPath();
      ctx.arc(cx, cy, r, tailLen > 0 ? angle - tailLen : angle, tailLen > 0 ? angle : angle - tailLen);
      ctx.strokeStyle = reel.muted ? 'rgba(154,163,178,0.25)' : color;
      ctx.lineWidth = isActive ? 4.5 + level * 4 : 2.5 + level * 3;
      ctx.lineCap = 'round';
      ctx.stroke();

      const hx = cx + Math.cos(angle) * r;
      const hy = cy + Math.sin(angle) * r;
      ctx.beginPath();
      ctx.arc(hx, hy, isActive ? 6.5 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = state.overdub && isActive ? '#ff5f6d' : color;
      ctx.fill();

      ctx.fillStyle = isActive ? '#eef1f7' : 'rgba(154,163,178,0.75)';
      ctx.font = '11px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`R${i + 1} · ${reel.lengthSec.toFixed(1)}s`, cx, cy - r - 6);
    }

    ctx.fillStyle = state.freeze ? '#5bc0be' : state.overdub ? '#ff5f6d' : 'rgba(238,241,247,0.8)';
    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(state.freeze ? 'FREEZE' : state.overdub ? 'OVERDUB' : state.running ? `ROLO ${state.activeReel + 1}` : 'STANDBY', cx, cy);
  }
}
