/**
 * tape-canvas.js (v1.4.0) — Astrolábio Monumental Sayr Instrumentarium (1–8 Órbitas)
 * - Bisel triplo gravado em latão (144 micro-dentes, 24 divisões 24-TET, anel contra-rotativo)
 * - Canaletas metálicas com micro-entalhes rítmicos na velocidade real de cada órbita
 * - Onda radial viva modulada pelo nível de áudio + constelações harmônicas entre cabeçotes
 * - Calipers de diamante para Loop In/Out + joias facetadas com cauda de cometa dupla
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
    light,
    ringBase: light ? 'rgba(28, 23, 18, 0.22)' : 'rgba(243, 229, 208, 0.16)',
    ringActive: light ? 'rgba(28, 23, 18, 0.56)' : 'rgba(243, 229, 208, 0.54)',
    brassHair: light ? 'rgba(154, 91, 19, 0.42)' : 'rgba(223, 184, 108, 0.42)',
    grooveFill: light ? 'rgba(28, 23, 18, 0.055)' : 'rgba(0, 0, 0, 0.28)',
    orbitColors: [
      g('--accent', '#dfb86c'),
      '#4cc9f0',
      g('--accent-2', '#c8a3de'),
      '#34d399',
      '#f97316',
      '#38bdf8',
      '#fb7185',
      '#a3e635'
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
    const maxR = Math.min(rect.width, rect.height) * 0.405;
    const minR = count === 1 ? maxR * 0.64 : maxR * (count >= 6 ? 0.22 : 0.28);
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
    const hitTol = count === 1 ? 44 : Math.max(14, step * 0.62);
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

  drawDiamond(ctx, x, y, r, rot = 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.72, 0);
    ctx.lineTo(0, r);
    ctx.lineTo(-r * 0.72, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawMonumentalRosette(ctx, cx, cy, r, pal, spin, totalEnergy) {
    ctx.save();
    ctx.translate(cx, cy);

    // Outer engraved rosette ring
    const glow = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, r * (1.35 + totalEnergy * 0.35));
    glow.addColorStop(0, `${pal.accent}55`);
    glow.addColorStop(0.6, `${pal.accent2}22`);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.35 + totalEnergy * 0.35), 0, Math.PI * 2);
    ctx.fill();

    // 16-point Sayr Oud Rosette Star
    ctx.save();
    ctx.rotate(spin * 0.18);
    ctx.strokeStyle = pal.accent;
    ctx.globalAlpha = 0.52 + totalEnergy * 0.3;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let i = 0; i <= 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      const rad = i % 2 === 0 ? r * 0.96 : r * 0.56;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    // Counter-rotating inner filigree ring
    ctx.save();
    ctx.rotate(-spin * 0.28);
    ctx.setLineDash([3, 4]);
    ctx.strokeStyle = pal.accent2;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.74, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    // Solid metallic hub bezel
    ctx.strokeStyle = pal.brassHair;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = pal.light ? 'rgba(252,247,238,0.82)' : 'rgba(13,9,7,0.78)';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = pal.accent;
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 1;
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

    let totalEnergy = 0;
    for (let i = 0; i < count; i++) {
      if (!state.reels[i]?.muted) totalEnergy += Math.min(1, (state.levels[i] || 0) * 3.2);
    }
    totalEnergy = Math.min(1, totalEnergy / Math.max(1, count));

    // 1. Deep Celestial & Metallic Disc Backdrop
    const breathe = 0.5 + 0.5 * Math.sin(this.t * 0.9);
    const bgGrad = ctx.createRadialGradient(cx, cy, minR * 0.12, cx, cy, maxR * 1.24);
    bgGrad.addColorStop(0, `${pal.accent}24`);
    bgGrad.addColorStop(0.52, `${pal.accent2}12`);
    bgGrad.addColorStop(1, 'transparent');
    ctx.fillStyle = bgGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 1.24, 0, Math.PI * 2);
    ctx.fill();

    // 2. Monumental Triple-Bezel Sayr Astrolabe Rim (144 micro-teeth + 24 quarter-tone markers)
    ctx.save();
    ctx.strokeStyle = pal.brassHair;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR + 16, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = pal.ringBase;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR + 7, 0, Math.PI * 2);
    ctx.stroke();

    // Counter-rotating celestial degree ring
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-this.t * 0.04);
    ctx.setLineDash([6, 10]);
    ctx.strokeStyle = pal.accent;
    ctx.globalAlpha = 0.22 + breathe * 0.08;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, maxR + 21, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    for (let k = 0; k < 144; k++) {
      const a = (k / 144) * Math.PI * 2 - Math.PI * 0.5;
      const isCard = k % 12 === 0;
      const isQuarter = k % 6 === 0;
      const inner = isCard ? maxR + 4 : isQuarter ? maxR + 7 : maxR + 10;
      const outer = isCard ? maxR + 18 : isQuarter ? maxR + 15 : maxR + 13;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
      ctx.strokeStyle = isCard ? pal.accent : isQuarter ? pal.accent2 : pal.ringBase;
      ctx.globalAlpha = isCard ? 0.78 : isQuarter ? 0.45 : 0.35;
      ctx.lineWidth = isCard ? 1.6 : isQuarter ? 1.0 : 0.6;
      ctx.stroke();

      if (isCard) {
        ctx.fillStyle = pal.accent;
        ctx.globalAlpha = 0.85;
        this.drawDiamond(ctx, cx + Math.cos(a) * (maxR + 22), cy + Math.sin(a) * (maxR + 22), 3.1, a + Math.PI * 0.5);
      }
    }
    ctx.restore();

    // 3. Harmonic Meridian Filigree
    ctx.save();
    ctx.strokeStyle = pal.ringBase;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 0.75;
    for (let m = 0; m < 6; m++) {
      const a = (m / 6) * Math.PI;
      ctx.beginPath();
      ctx.moveTo(cx - Math.cos(a) * maxR, cy - Math.sin(a) * maxR);
      ctx.lineTo(cx + Math.cos(a) * maxR, cy + Math.sin(a) * maxR);
      ctx.stroke();
    }
    ctx.restore();

    // Precompute head positions for harmonic constellation chords
    const activeHeads = [];

    // 4. Sculpted High-Craft Orbits (1..8)
    const grooveW = count >= 6 ? Math.max(8, step * 0.56) : Math.max(11, Math.min(20, step * 0.48));
    for (let i = 0; i < count; i++) {
      const reel = state.reels[i];
      if (!reel) continue;
      const r = minR + i * step;
      const isActive = state.activeReel === i;
      const color = pal.orbitColors[i % pal.orbitColors.length];
      const phase = state.running ? (state.phases[i] || 0) : ((this.t * 0.032 * (i + 1)) % 1);
      const level = Math.min(1, (state.levels[i] || 0) * 3.8);
      const angle = phase * Math.PI * 2 - Math.PI * 0.5;
      const hx = cx + Math.cos(angle) * r;
      const hy = cy + Math.sin(angle) * r;

      if (!reel.muted && (level > 0.04 || state.running)) {
        activeHeads.push({ x: hx, y: hy, color, level: Math.max(0.2, level) });
      }

      // Recessed magnetic tape groove channel
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = pal.grooveFill;
      ctx.lineWidth = grooveW;
      ctx.stroke();

      // Outer & inner metallic rails of the orbit channel
      ctx.beginPath();
      ctx.arc(cx, cy, r + grooveW * 0.48, 0, Math.PI * 2);
      ctx.strokeStyle = isActive ? color : pal.ringBase;
      ctx.globalAlpha = isActive ? 0.55 : 0.42;
      ctx.lineWidth = isActive ? 1.4 : 0.85;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, r - grooveW * 0.48, 0, Math.PI * 2);
      ctx.strokeStyle = isActive ? pal.brassHair : pal.ringBase;
      ctx.globalAlpha = isActive ? 0.65 : 0.30;
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // Rotating rhythmic division ticks spinning at the reel's actual speed
      const tickCount = Math.max(12, Math.min(36, Math.round(reel.lengthSec * 4)));
      const spinOff = this.t * reel.speed * 0.35;
      ctx.strokeStyle = reel.muted ? pal.ringBase : color;
      ctx.globalAlpha = isActive ? 0.42 : 0.22;
      ctx.lineWidth = 0.9;
      for (let tk = 0; tk < tickCount; tk++) {
        const ta = (tk / tickCount) * Math.PI * 2 + spinOff;
        const rIn = r - grooveW * 0.28;
        const rOut = r + grooveW * 0.28;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ta) * rIn, cy + Math.sin(ta) * rIn);
        ctx.lineTo(cx + Math.cos(ta) * rOut, cy + Math.sin(ta) * rOut);
        ctx.stroke();
      }
      ctx.restore();

      // Loop In / Loop Out luminous span + brass diamond calipers
      const loopStart = reel.loopStart || 0;
      const loopEnd = reel.loopEnd ?? 1;
      if (loopStart > 0.01 || loopEnd < 0.99) {
        const aIn = loopStart * Math.PI * 2 - Math.PI * 0.5;
        const aOut = loopEnd * Math.PI * 2 - Math.PI * 0.5;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, r, aIn, aOut);
        ctx.strokeStyle = color;
        ctx.globalAlpha = isActive ? 0.30 : 0.16;
        ctx.lineWidth = grooveW * 0.86;
        ctx.stroke();

        ctx.fillStyle = pal.accent;
        ctx.globalAlpha = isActive ? 0.95 : 0.65;
        this.drawDiamond(ctx, cx + Math.cos(aIn) * r, cy + Math.sin(aIn) * r, isActive ? 4.4 : 3.2, aIn);
        this.drawDiamond(ctx, cx + Math.cos(aOut) * r, cy + Math.sin(aOut) * r, isActive ? 4.4 : 3.2, aOut);
        ctx.restore();
      }

      // Live audio-reactive radial harmonic waveform ribbon along the orbit
      if (!reel.muted && (level > 0.02 || isActive)) {
        const waveAmp = (isActive ? 2.0 : 1.0) + level * (grooveW * 0.65 + 4.5);
        const harm = 6 + (i % 5) * 3;
        ctx.save();
        ctx.beginPath();
        const segs = 72;
        for (let s = 0; s <= segs; s++) {
          const a = (s / segs) * Math.PI * 2;
          const mod = Math.sin(a * harm - this.t * (3.2 + i * 0.6)) * waveAmp * (0.4 + 0.6 * Math.cos(a - angle));
          const rr = r + mod;
          const wx = cx + Math.cos(a) * rr;
          const wy = cy + Math.sin(a) * rr;
          if (s === 0) ctx.moveTo(wx, wy);
          else ctx.lineTo(wx, wy);
        }
        ctx.closePath();
        ctx.strokeStyle = color;
        ctx.globalAlpha = isActive ? 0.36 + level * 0.42 : 0.18 + level * 0.32;
        ctx.lineWidth = isActive ? 1.5 : 1.0;
        ctx.stroke();
        ctx.restore();
      }

      // Double-pass luminous comet-tail phase ribbon
      const tailLen = (0.42 + level * 1.35) * (reel.speed < 0 ? -1 : 1);
      const a0 = tailLen > 0 ? angle - tailLen : angle;
      const a1 = tailLen > 0 ? angle : angle - tailLen;

      ctx.save();
      ctx.lineCap = 'round';
      // Outer bloom tail
      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a1);
      ctx.strokeStyle = reel.muted ? pal.ringBase : color;
      ctx.globalAlpha = reel.muted ? 0.25 : 0.36;
      ctx.lineWidth = (isActive ? 9.5 : 6.2) + level * 5;
      ctx.shadowColor = color;
      ctx.shadowBlur = reel.muted ? 0 : 16;
      ctx.stroke();

      // Inner incandescent filament
      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a1);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = reel.muted ? pal.muted : color;
      ctx.globalAlpha = reel.muted ? 0.4 : 0.95;
      ctx.lineWidth = (isActive ? 3.8 : 2.3) + level * 2.4;
      ctx.stroke();
      ctx.restore();

      // Faceted Orbital Jewel Head
      ctx.save();
      const headR = isActive ? 8.2 : 5.6;
      const headCol = state.overdub && isActive ? pal.danger : reel.muted ? pal.muted : color;

      // Pulsing jewel aura
      const auraGrad = ctx.createRadialGradient(hx, hy, 1, hx, hy, headR * 2.5);
      auraGrad.addColorStop(0, headCol);
      auraGrad.addColorStop(1, 'transparent');
      ctx.globalAlpha = reel.muted ? 0.15 : 0.55 + level * 0.35;
      ctx.fillStyle = auraGrad;
      ctx.beginPath();
      ctx.arc(hx, hy, headR * 2.5, 0, Math.PI * 2);
      ctx.fill();

      // Outer bezel ring
      ctx.globalAlpha = 1;
      ctx.fillStyle = headCol;
      this.drawDiamond(ctx, hx, hy, headR * 1.18, angle + this.t * 0.6);

      // Incandescent core
      ctx.fillStyle = pal.ink;
      ctx.beginPath();
      ctx.arc(hx, hy, headR * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Crisp engraved telemetry label
      if (count <= 6 || isActive || i % 2 === 0) {
        ctx.fillStyle = isActive ? pal.ink : pal.muted;
        ctx.font = isActive ? '600 10px ui-monospace, monospace' : '9px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`R${i + 1} · ${reel.lengthSec.toFixed(1)}s · ${reel.speed.toFixed(2)}×${reel.muted ? ' [M]' : ''}`, cx, cy - r - grooveW * 0.45 - 4);
      }
    }

    // 5. Harmonic Constellation Chords linking sounding orbit heads
    if (activeHeads.length >= 2) {
      ctx.save();
      for (let a = 0; a < activeHeads.length; a++) {
        const b = (a + 1) % activeHeads.length;
        const hA = activeHeads[a];
        const hB = activeHeads[b];
        const g = ctx.createLinearGradient(hA.x, hA.y, hB.x, hB.y);
        g.addColorStop(0, hA.color);
        g.addColorStop(1, hB.color);
        ctx.strokeStyle = g;
        ctx.globalAlpha = Math.min(0.32, (hA.level + hB.level) * 0.16);
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(hA.x, hA.y);
        ctx.lineTo(hB.x, hB.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 6. Monumental Center Rosette Hub & Status
    this.drawMonumentalRosette(ctx, cx, cy, Math.max(24, minR * 0.56), pal, state.running ? this.t : this.t * 0.25, totalEnergy);

    ctx.fillStyle = state.freeze ? pal.accent2 : state.overdub ? pal.danger : pal.ink;
    ctx.font = '700 9.5px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(state.freeze ? 'FREEZE' : state.overdub ? 'OVERDUB' : state.running ? `R${state.activeReel + 1}/${count}` : `${count} ÓRBITAS`, cx, cy);
  }
}
