/**
 * Canvas-drawn flight instruments. Everything is drawn from telemetry each frame:
 *   speed tape   (left)   — stall band at the CURRENT load factor, Vmd marker, 10 s trend
 *   altitude tape(right)  — terrain shown as a ground band, vertical-speed bar
 *   PFD          (bottom) — horizon + pitch ladder, waterline W vs flight-path marker (their gap IS α),
 *                           bank scale, AoA indexer (stall + protection marks), G meter
 */
import { T } from '../i18n/index.js';
const DEG = 180 / Math.PI;
const C = {
  ink: 'rgba(255,255,255,0.92)', dim: 'rgba(255,255,255,0.55)', faint: 'rgba(255,255,255,0.22)',
  glass: 'rgba(14,18,32,0.42)', green: '#7dffb0', amber: '#ffc861', red: '#ff5d4d', cyan: '#7fe3ff',
  sky: 'rgba(70,130,220,0.38)', ground: 'rgba(150,100,55,0.42)',
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export class Instruments {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.speedHist = [];
  }

  resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = innerWidth * dpr;
    this.canvas.height = innerHeight * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  draw(s) {
    const ctx = this.ctx, W = innerWidth, H = innerHeight;
    ctx.clearRect(0, 0, W, H);
    if (!s || s.hidden) return;
    ctx.font = '12px "IBM Plex Mono", monospace';
    ctx.textBaseline = 'middle';
    const compact = W < 900;
    this.speedTape(ctx, compact ? 46 : 70, H * 0.42, s);
    this.altTape(ctx, W - (compact ? 46 : 70), H * 0.42, s);
    if (!compact) this.pfd(ctx, W / 2, H - 120, s);
  }

  label(ctx, text, x, y, color = C.dim, align = 'left', font = '10px "IBM Plex Mono", monospace') {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(text, x, y);
  }

  // ------------------------------------------------------------------ speed tape
  speedTape(ctx, cx, cy, s) {
    const w = 78, h = 250, x = cx - w / 2, y = cy - h / 2;
    const v = s.ias * 3.6;
    const range = Math.max(70, s.trimSpeed * 3.6 * 0.55);
    const k = h / (2 * range);                        // px per km/h
    const Y = (val) => cy - (val - v) * k;
    ctx.save();
    roundRect(ctx, x, y, w, h, 10); ctx.fillStyle = C.glass; ctx.fill();
    ctx.clip();
    // stall band (at current load factor), protection band
    const vs = s.vs * 3.6;
    ctx.fillStyle = 'rgba(255,93,77,0.55)';
    ctx.fillRect(x + w - 10, Y(vs), 10, h);
    if (s.vs1 * 3.6 < vs - 1) { ctx.fillStyle = 'rgba(255,93,77,0.25)'; ctx.fillRect(x + w - 10, Y(s.vs1 * 3.6), 10, Y(vs) - Y(s.vs1 * 3.6)); }
    // high-speed limit: V_NE or the Mach limit, whichever is lower — barber pole from there up.
    // At altitude the stall band rises and this one falls: the coffin corner.
    if (s.vmax) {
      const vm = s.vmax * 3.6, top = Y(vm);
      for (let yy = top - 8; yy > y - 12; yy -= 12) { ctx.fillStyle = 'rgba(255,93,77,0.75)'; ctx.fillRect(x + w - 10, yy, 10, 6); ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(x + w - 10, yy + 6, 10, 6); }
      ctx.fillStyle = 'rgba(255,93,77,0.75)'; ctx.fillRect(x + w - 10, top - 2, 10, 2);
    }
    // ticks
    const step = range > 150 ? 20 : 10;
    ctx.strokeStyle = C.dim; ctx.lineWidth = 1;
    for (let t = Math.floor((v - range) / step) * step; t < v + range; t += step) {
      if (t < 0) continue;
      const yy = Y(t);
      const major = t % (step * 5) === 0;
      ctx.beginPath(); ctx.moveTo(x + w - 10 - (major ? 12 : 6), yy); ctx.lineTo(x + w - 10, yy); ctx.stroke();
      if (major) this.label(ctx, String(t), x + w - 26, yy, C.dim, 'right', '11px "IBM Plex Mono", monospace');
    }
    // Vmd marker
    const vmd = s.vmd * 3.6;
    ctx.fillStyle = C.amber;
    ctx.beginPath(); ctx.moveTo(x + w - 10, Y(vmd)); ctx.lineTo(x + w - 20, Y(vmd) - 5); ctx.lineTo(x + w - 20, Y(vmd) + 5); ctx.closePath(); ctx.fill();
    this.label(ctx, s.glider ? 'best L/D' : 'Vmd', x + 6, Y(vmd), C.amber);
    // trend: where speed will be in 10 s
    const trend = s.accel * 3.6 * 10;
    if (Math.abs(trend) > 2) {
      ctx.strokeStyle = trend > 0 ? C.green : C.amber; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(x + w - 4, cy); ctx.lineTo(x + w - 4, Y(v + trend)); ctx.stroke();
    }
    ctx.restore();
    // readout box
    roundRect(ctx, x - 4, cy - 17, w - 6, 34, 7);
    ctx.fillStyle = 'rgba(10,12,22,0.85)'; ctx.fill();
    ctx.strokeStyle = v < vs * 1.1 ? C.red : C.ink; ctx.lineWidth = 1; ctx.stroke();
    this.label(ctx, s.crashed ? '—' : Math.round(v).toString(), x + w / 2 - 6, cy, v < vs * 1.1 ? C.red : C.ink, 'center', '600 20px "IBM Plex Mono", monospace');
    this.label(ctx, T('IAS km/h 空速'), x, y - 12, C.dim);
    this.label(ctx, `TAS ${Math.round(s.tas * 3.6)}  M ${s.mach.toFixed(2)}`, x, y + h + 12, C.dim);
    this.label(ctx, `Vs ${Math.round(vs)} @${s.nz.toFixed(1)}g`, x, y + h + 26, C.red);
  }

  // ------------------------------------------------------------------ altitude tape
  altTape(ctx, cx, cy, s) {
    const w = 78, h = 250, x = cx - w / 2, y = cy - h / 2;
    const alt = s.alt, range = 160, k = h / (2 * range);
    const Y = (val) => cy - (val - alt) * k;
    ctx.save();
    roundRect(ctx, x, y, w, h, 10); ctx.fillStyle = C.glass; ctx.fill(); ctx.clip();
    // terrain / water below
    const gy = Y(s.terrain);
    if (gy < y + h) {
      ctx.fillStyle = s.overWater ? 'rgba(60,140,220,0.45)' : 'rgba(150,100,55,0.55)';
      ctx.fillRect(x, gy, w, y + h - gy);
      ctx.strokeStyle = s.overWater ? C.cyan : C.amber; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + w, gy); ctx.stroke();
    }
    ctx.strokeStyle = C.dim; ctx.lineWidth = 1;
    for (let t = Math.floor((alt - range) / 20) * 20; t < alt + range; t += 20) {
      const yy = Y(t), major = t % 100 === 0;
      ctx.beginPath(); ctx.moveTo(x + 10, yy); ctx.lineTo(x + 10 + (major ? 12 : 6), yy); ctx.stroke();
      if (major) this.label(ctx, String(t), x + 26, yy, C.dim, 'left', '11px "IBM Plex Mono", monospace');
    }
    // vertical speed bar (±15 m/s)
    const vsPx = Math.max(-1, Math.min(1, s.vsi / 15)) * (h / 2 - 10);
    ctx.fillStyle = s.vsi >= 0 ? C.green : C.amber;
    ctx.fillRect(x + 2, cy - Math.max(0, vsPx), 5, Math.abs(vsPx));
    ctx.restore();
    roundRect(ctx, x + 6, cy - 17, w - 6, 34, 7);
    ctx.fillStyle = 'rgba(10,12,22,0.85)'; ctx.fill();
    ctx.strokeStyle = s.agl < 30 && !s.onGround ? C.amber : C.ink; ctx.stroke();
    this.label(ctx, s.crashed ? '—' : Math.round(alt).toString(), x + w / 2 + 6, cy, C.ink, 'center', '600 20px "IBM Plex Mono", monospace');
    this.label(ctx, T('ALT m 高度'), x + w, y - 12, C.dim, 'right');
    this.label(ctx, `AGL ${Math.round(s.agl)}`, x + w, y + h + 12, s.agl < 30 ? C.amber : C.dim, 'right');
    this.label(ctx, `${s.vsi >= 0 ? '▲' : '▼'} ${Math.abs(s.vsi).toFixed(1)} m/s`, x + w, y + h + 26, s.vsi >= 0 ? C.green : C.amber, 'right');
    if (Math.abs(s.airmass) > 0.3) this.label(ctx, `${s.airmass > 0 ? 'lift +' : 'sink '}${s.airmass.toFixed(1)}`, x + w, y + h + 40, s.airmass > 0 ? C.green : C.red, 'right');
  }

  // ------------------------------------------------------------------ primary flight display
  pfd(ctx, cx, cy, s) {
    const w = 300, h = 168, ppd = 4.2;           // pixels per degree
    const x = cx - w / 2, y = cy - h / 2;
    ctx.save();
    roundRect(ctx, x, y, w, h, 14); ctx.fillStyle = 'rgba(10,12,22,0.35)'; ctx.fill(); ctx.clip();
    // horizon + ladder (rotated by bank, shifted by pitch)
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-s.bank);
    ctx.translate(0, s.pitch * DEG * ppd);
    ctx.fillStyle = C.sky; ctx.fillRect(-400, -800, 800, 800);
    ctx.fillStyle = C.ground; ctx.fillRect(-400, 0, 800, 800);
    ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-400, 0); ctx.lineTo(400, 0); ctx.stroke();
    ctx.lineWidth = 1;
    for (let p = -90; p <= 90; p += 5) {
      if (p === 0) continue;
      const yy = -p * ppd, half = p % 10 === 0 ? 34 : 16;
      ctx.strokeStyle = C.dim;
      ctx.setLineDash(p < 0 ? [5, 4] : []);
      ctx.beginPath(); ctx.moveTo(-half, yy); ctx.lineTo(half, yy); ctx.stroke();
      if (p % 10 === 0) { this.label(ctx, String(p), half + 5, yy, C.dim); this.label(ctx, String(p), -half - 5, yy, C.dim, 'right'); }
    }
    ctx.setLineDash([]);
    ctx.restore();

    // bank scale
    ctx.strokeStyle = C.dim;
    for (const b of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
      const a = (b - 90) / DEG, r1 = 74, r2 = b % 30 === 0 ? 84 : 79;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r1, cy - 8 + Math.sin(a) * r1); ctx.lineTo(cx + Math.cos(a) * r2, cy - 8 + Math.sin(a) * r2); ctx.stroke();
    }
    const ba = -s.bank - Math.PI / 2;
    ctx.fillStyle = Math.abs(s.bank * DEG) > 67 ? C.red : C.ink;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ba) * 72, cy - 8 + Math.sin(ba) * 72);
    ctx.lineTo(cx + Math.cos(ba + 0.06) * 63, cy - 8 + Math.sin(ba + 0.06) * 63);
    ctx.lineTo(cx + Math.cos(ba - 0.06) * 63, cy - 8 + Math.sin(ba - 0.06) * 63);
    ctx.closePath(); ctx.fill();

    // waterline (where the nose points) — fixed
    ctx.strokeStyle = C.amber; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(cx - 26, cy); ctx.lineTo(cx - 10, cy); ctx.lineTo(cx - 5, cy + 7); ctx.lineTo(cx, cy); ctx.lineTo(cx + 5, cy + 7); ctx.lineTo(cx + 10, cy); ctx.lineTo(cx + 26, cy); ctx.stroke();
    // flight-path marker (where the aircraft actually goes), body-referenced: α below, β sideways
    if (!s.crashed && s.ias > 5) {
      const fx = cx + Math.max(-130, Math.min(130, s.slip * DEG * ppd)), fy = cy + Math.max(-70, Math.min(70, s.aoa * DEG * ppd));
      ctx.strokeStyle = C.green; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(fx, fy, 6, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(fx - 16, fy); ctx.lineTo(fx - 6, fy); ctx.moveTo(fx + 6, fy); ctx.lineTo(fx + 16, fy); ctx.moveTo(fx, fy - 6); ctx.lineTo(fx, fy - 12); ctx.stroke();
      // the gap between nose and path IS the angle of attack
      if (Math.abs(fy - cy) > 10) {
        ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.setLineDash([3, 3]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(cx + 34, cy); ctx.lineTo(cx + 34, fy); ctx.stroke(); ctx.setLineDash([]);
        this.label(ctx, `α ${(s.aoa * DEG).toFixed(1)}°`, cx + 39, (cy + fy) / 2, C.ink);
      }
    }
    ctx.restore();

    // AoA indexer (left of PFD)
    this.verticalGauge(ctx, x - 34, y, h, {
      title: T('AoA 迎角'), min: -5, max: 30, value: s.aoa * DEG, unit: '°',
      marks: [{ v: s.alphaStall * DEG, c: C.red, t: 'stall' }, ...(s.fbwActive ? [{ v: s.alphaLimit * DEG, c: C.amber, t: 'lim' }] : [])],
      color: s.aoa > s.alphaStall ? C.red : s.aoa > s.alphaLimit - 0.02 && s.fbwActive ? C.amber : C.green,
    });
    // G meter (right of PFD)
    this.verticalGauge(ctx, x + w + 14, y, h, {
      title: T('G 过载'), min: -3, max: Math.max(9, s.maxG + 1), value: s.nz, unit: 'g',
      marks: [{ v: s.maxG, c: C.amber, t: 'max' }, { v: 1, c: C.dim, t: '1' }],
      color: s.nz > s.maxG ? C.red : s.nz > s.maxG * 0.8 ? C.amber : C.green, ref: s.fbwActive ? s.nzCmd : null,
    });
    this.label(ctx, T('W = nose 机头   ◯ = flight path 航迹'), cx, y + h + 12, C.dim, 'center');
  }

  verticalGauge(ctx, x, y, h, o) {
    const w = 20, k = h / (o.max - o.min);
    const Y = (v) => y + h - (Math.max(o.min, Math.min(o.max, v)) - o.min) * k;
    roundRect(ctx, x, y, w, h, 6); ctx.fillStyle = C.glass; ctx.fill();
    ctx.fillStyle = o.color;
    const y0 = Y(Math.max(o.min, 0)), y1 = Y(o.value);
    ctx.fillRect(x + 4, Math.min(y0, y1), w - 8, Math.abs(y1 - y0));
    for (const m of o.marks) {
      ctx.strokeStyle = m.c; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x - 3, Y(m.v)); ctx.lineTo(x + w + 3, Y(m.v)); ctx.stroke();
    }
    if (o.ref != null) {
      ctx.fillStyle = '#ff73e3';   // magenta = commanded (Boeing/Airbus convention)
      ctx.beginPath(); ctx.moveTo(x + w + 1, Y(o.ref)); ctx.lineTo(x + w + 8, Y(o.ref) - 4); ctx.lineTo(x + w + 8, Y(o.ref) + 4); ctx.closePath(); ctx.fill();
    }
    this.label(ctx, o.title, x + w / 2, y - 10, C.dim, 'center');
    this.label(ctx, `${o.value.toFixed(o.unit === 'g' ? 1 : 0)}${o.unit}`, x + w / 2, y + h + 12, o.color, 'center', '600 11px "IBM Plex Mono", monospace');
  }
}

/** s-plane plot for the stability lab. */
export function drawSPlane(canvas, st, trail, fbwPole) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (canvas.width !== W * dpr) { canvas.width = W * dpr; canvas.height = H * dpr; }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const cx = W * 0.62, cy = H / 2, k = Math.min(W, H) / 12;   // px per (1/s)
  ctx.fillStyle = 'rgba(255,93,77,0.12)'; ctx.fillRect(cx, 0, W - cx, H);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(W, cy); ctx.moveTo(cx, 0); ctx.lineTo(cx, H); ctx.stroke();
  ctx.font = '10px "IBM Plex Mono", monospace'; ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.textAlign = 'left'; ctx.fillText('Re (1/s)', W - 58, cy - 8); ctx.fillText('Im', cx + 6, 12);
  ctx.fillStyle = '#ff8d80'; ctx.fillText(T('unstable 不稳定'), cx + 8, H - 10);
  ctx.fillStyle = '#7dffb0'; ctx.textAlign = 'right'; ctx.fillText(T('stable 稳定'), cx - 8, H - 10);
  for (let i = -6; i <= 4; i += 2) { ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.textAlign = 'center'; if (i) ctx.fillText(String(i), cx + i * k, cy + 12); }
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  for (const p of trail) { ctx.beginPath(); ctx.arc(cx + p.re * k, cy - p.im * k, 1.5, 0, 7); ctx.fill(); }
  if (fbwPole != null) {
    ctx.strokeStyle = '#7fe3ff'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(cx - fbwPole * k, cy, 7, 0, 7); ctx.stroke();
    ctx.fillStyle = '#7fe3ff'; ctx.textAlign = 'center'; ctx.fillText('FBW target', cx - fbwPole * k, cy - 14);
  }
  if (!st) return;
  for (const r of st.roots) {
    const x = cx + Math.max(-6, Math.min(5, r.re)) * k, y = cy - Math.max(-5, Math.min(5, r.im)) * k;
    ctx.strokeStyle = r.re > 0 ? '#ff5d4d' : '#7dffb0'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(x - 6, y - 6); ctx.lineTo(x + 6, y + 6); ctx.moveTo(x + 6, y - 6); ctx.lineTo(x - 6, y + 6); ctx.stroke();
  }
}
