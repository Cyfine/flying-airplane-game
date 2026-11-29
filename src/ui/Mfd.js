/**
 * Multi-function display pages for the avionics layer. One page at a time (V cycles):
 *   airframe — V-n diagram: where you are inside the flight envelope, and how much pull is left
 *   struct   — top view coloured by load (fraction of what each part can take right now)
 *   fctl     — flight-control synoptic: surface deflections on the planform, stick vs surface
 * Colour convention (Boeing/Airbus): magenta = commanded/target, green = actual,
 * amber = caution, red = limit. A quiet page is a good page.
 */
import { T } from '../i18n/index.js';
const DEG = 180 / Math.PI;
export const MFD_COLORS = {
  ink: 'rgba(255,255,255,0.92)', dim: 'rgba(255,255,255,0.5)', faint: 'rgba(255,255,255,0.16)',
  green: '#7dffb0', amber: '#ffc861', red: '#ff5d4d', magenta: '#ff73e3', white: '#ffffff',
};
const C = MFD_COLORS;
export const PAGES = [
  { id: 'airframe', name: '机体', en: 'V-n' },
  { id: 'struct', name: '结构', en: 'LOADS' },
  { id: 'fctl', name: '飞控', en: 'F/CTL' },
];

function text(ctx, s, x, y, color = C.dim, align = 'left', font = '10px "IBM Plex Mono", monospace') {
  ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillText(s, x, y);
}

export function prepCanvas(canvas) {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const W = canvas.clientWidth, H = canvas.clientHeight;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  return { ctx, W, H };
}

// ------------------------------------------------------------------ V-n diagram
/**
 * d: { eas, nz, nzCmd|null, vs1 (1 g stall EAS), maxG, minG, vlim (EAS) } — speeds in m/s.
 * Returns the margin numbers so the caption can say them in words.
 */
export function drawVn(ctx, W, H, d) {
  const pad = { l: 40, r: 8, t: 10, b: 16 };
  const vMax = Math.max(d.vlim * 1.12, d.eas * 1.05), nTop = d.maxG + 1, nBot = Math.min(-1, d.minG - 0.6);
  const X = (v) => pad.l + (v / vMax) * (W - pad.l - pad.r);
  const Y = (n) => pad.t + ((nTop - n) / (nTop - nBot)) * (H - pad.t - pad.b);
  const vsNeg = d.vs1 * Math.SQRT2;                    // negative C_Lmax ≈ half the positive one
  const vA = d.vs1 * Math.sqrt(d.maxG), vAn = vsNeg * Math.sqrt(-d.minG);
  // envelope outline
  const env = [];
  for (let i = 0; i <= 24; i++) { const v = (vA * i) / 24; env.push([v, (v / d.vs1) ** 2]); }
  env.push([d.vlim, d.maxG], [d.vlim, d.minG], [Math.min(vAn, d.vlim), d.minG]);
  for (let i = 24; i >= 0; i--) { const v = (Math.min(vAn, d.vlim) * i) / 24; env.push([v, -((v / vsNeg) ** 2)]); }
  ctx.beginPath(); env.forEach(([v, n], i) => (i ? ctx.lineTo(X(v), Y(n)) : ctx.moveTo(X(v), Y(n)))); ctx.closePath();
  ctx.fillStyle = 'rgba(125,255,176,0.07)'; ctx.fill();
  // gridlines: 1 g and 0 g
  ctx.strokeStyle = C.faint; ctx.lineWidth = 1;
  for (const n of [0, 1]) { ctx.beginPath(); ctx.moveTo(pad.l, Y(n)); ctx.lineTo(W - pad.r, Y(n)); ctx.stroke(); }
  // boundaries: stall curves amber (aerodynamic limit: the wing quits), G and speed limits red (structural)
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = C.amber; ctx.beginPath();
  for (let i = 0; i <= 24; i++) { const v = (vA * i) / 24; i ? ctx.lineTo(X(v), Y((v / d.vs1) ** 2)) : ctx.moveTo(X(v), Y(0)); }
  ctx.stroke(); ctx.beginPath();
  for (let i = 0; i <= 24; i++) { const v = (Math.min(vAn, d.vlim) * i) / 24; i ? ctx.lineTo(X(v), Y(-((v / vsNeg) ** 2))) : ctx.moveTo(X(v), Y(0)); }
  ctx.stroke();
  ctx.strokeStyle = C.red; ctx.beginPath();
  ctx.moveTo(X(vA), Y(d.maxG)); ctx.lineTo(X(d.vlim), Y(d.maxG)); ctx.lineTo(X(d.vlim), Y(d.minG)); ctx.lineTo(X(Math.min(vAn, d.vlim)), Y(d.minG)); ctx.stroke();
  // labels
  text(ctx, `+${d.maxG}g`, pad.l - 4, Y(d.maxG), C.dim, 'right');
  text(ctx, '1g', pad.l - 4, Y(1), C.dim, 'right');
  text(ctx, `${d.minG.toFixed(1)}g`, pad.l - 4, Y(d.minG), C.dim, 'right');
  text(ctx, 'VNE', X(d.vlim) - 2, pad.t + 2, C.red, 'right');
  text(ctx, `Vs ${Math.round(d.vs1 * 3.6)}`, X(d.vs1), Y(0) + 9, C.amber, 'center');
  text(ctx, 'EAS km/h →', W - pad.r, H - 5, C.dim, 'right');
  // where we are
  const stallN = (d.eas / d.vs1) ** 2, posLim = Math.min(d.maxG, stallN);
  const margin = posLim - d.nz;
  const outside = d.nz > posLim + 0.05 || d.nz < Math.max(d.minG, -((d.eas / vsNeg) ** 2)) - 0.05 || d.eas > d.vlim;
  const px = X(Math.min(d.eas, vMax)), py = Y(Math.max(nBot, Math.min(nTop, d.nz)));
  if (d.nzCmd != null) {                                // magenta = what the computer is asking for
    const cy = Y(Math.max(nBot, Math.min(nTop, d.nzCmd)));
    ctx.strokeStyle = C.magenta; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(px - 9, cy); ctx.lineTo(px + 9, cy); ctx.stroke();
  }
  // margin bracket: from here up to the nearer of stall / G limit
  if (!outside && margin > 0.05) {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.setLineDash([2, 3]); ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, Y(posLim)); ctx.stroke(); ctx.setLineDash([]);
  }
  ctx.fillStyle = outside ? C.red : margin < 0.15 * d.maxG ? C.amber : C.green;
  ctx.beginPath(); ctx.arc(px, py, 4.5, 0, Math.PI * 2); ctx.fill();
  return { margin, stallLimited: stallN < d.maxG, outside, overspeed: d.eas > d.vlim, vA };
}

// ------------------------------------------------------------------ planform (top view)
/** Part boxes seen from above, nose up. Gear and floats left out. */
export function planform(fm) {
  const boxes = [];
  for (const p of Object.values(fm.parts)) {
    if (/^gear|^float|^pilot/.test(p.name)) continue;
    boxes.push({ name: p.name, x0: p.center.x - p.half.x, x1: p.center.x + p.half.x, z0: p.center.z - p.half.z, z1: p.center.z + p.half.z, part: p });
  }
  let xm = 1, z0 = Infinity, z1 = -Infinity;
  for (const b of boxes) { xm = Math.max(xm, Math.abs(b.x0), Math.abs(b.x1)); z0 = Math.min(z0, b.z0); z1 = Math.max(z1, b.z1); }
  for (const s of fm.surfaces) { xm = Math.max(xm, Math.abs(s.pos.x) + 0.5); z0 = Math.min(z0, s.pos.z - 0.5); z1 = Math.max(z1, s.pos.z + 0.5); }
  return { boxes, xm, z0, z1 };
}

function fitPlanform(geo, x, y, w, h) {
  const k = Math.min(w / (2 * geo.xm), h / (geo.z1 - geo.z0));
  const cx = x + w / 2, top = y + (h - k * (geo.z1 - geo.z0)) / 2;
  return { k, X: (bx) => cx + bx * k, Y: (bz) => top + (bz - geo.z0) * k };
}

function drawBoxes(ctx, geo, f, fill) {
  for (const b of geo.boxes) {
    const x = f.X(b.x0), y = f.Y(b.z0), w = (b.x1 - b.x0) * f.k, h = (b.z1 - b.z0) * f.k;
    if (!b.part.attached) {
      ctx.setLineDash([3, 3]); ctx.strokeStyle = C.red; ctx.lineWidth = 1; ctx.strokeRect(x, y, w, h); ctx.setLineDash([]);
      ctx.strokeStyle = C.red; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y + h); ctx.moveTo(x + w, y); ctx.lineTo(x, y + h); ctx.stroke();
      continue;
    }
    ctx.fillStyle = fill(b); ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }
}

const loadColor = (r) => (r >= 1 ? 'rgba(255,93,77,0.85)' : r >= 0.8 ? 'rgba(255,200,97,0.75)' : `rgba(125,255,176,${0.12 + 0.45 * Math.min(1, r / 0.8)})`);

// ------------------------------------------------------------------ structure page
export function drawStruct(ctx, W, H, fm, geo) {
  const byPart = {};
  for (const s of fm.surfaces) byPart[s.part] = Math.max(byPart[s.part] ?? 0, s.load ?? 0);
  const f = fitPlanform(geo, 6, 6, W - 70, H - 12);
  drawBoxes(ctx, geo, f, (b) => (byPart[b.name] != null ? loadColor(byPart[b.name]) : 'rgba(255,255,255,0.08)'));
  // yielded surfaces: permanent set, marked where they are
  for (const s of fm.surfaces) {
    if (!(s.yield > 0) || !fm.parts[s.part].attached) continue;
    text(ctx, `${(Math.abs(s.twist) * DEG).toFixed(1)}°`, f.X(s.pos.x), f.Y(s.pos.z), C.red, 'center', '600 10px "IBM Plex Mono", monospace');
  }
  // scale: 0 / 80 % (caution) / 100 % (yield) / 150 % (break)
  const sx = W - 46, sy = 10, sh = H - 30;
  const Ys = (r) => sy + sh - (Math.min(1.5, r) / 1.5) * sh;
  for (let i = 0; i < sh; i++) { const r = (1 - i / sh) * 1.5; ctx.fillStyle = r >= 1 ? 'rgba(255,93,77,0.6)' : r >= 0.8 ? 'rgba(255,200,97,0.55)' : 'rgba(125,255,176,0.35)'; ctx.fillRect(sx, sy + i, 8, 1); }
  for (const [r, t] of [[1.5, T('断')], [1, T('屈服')], [0.8, '80%'], [0, '0']]) text(ctx, t, sx + 12, Ys(r), C.dim);
  const worst = fm.structure.worst.r;
  ctx.fillStyle = worst >= 1 ? C.red : worst >= 0.8 ? C.amber : C.white;
  ctx.beginPath(); ctx.moveTo(sx - 2, Ys(worst)); ctx.lineTo(sx - 8, Ys(worst) - 4); ctx.lineTo(sx - 8, Ys(worst) + 4); ctx.closePath(); ctx.fill();
}

// ------------------------------------------------------------------ flight-control synoptic
export function drawFctl(ctx, W, H, fm, geo) {
  const f = fitPlanform(geo, 6, 6, W - 96, H - 12);
  drawBoxes(ctx, geo, f, () => 'rgba(255,255,255,0.07)');
  // each moving surface: a bar at its trailing edge, length ∝ deflection (up = trailing edge up)
  for (const s of fm.surfaces) {
    const m = s.mix ?? {}, sum = Math.abs(m.pitch ?? 0) + Math.abs(m.roll ?? 0) + Math.abs(m.yaw ?? 0);
    if (!sum || !fm.parts[s.part].attached) continue;
    const d = Math.max(-1, Math.min(1, fm.deflection(s) / sum));
    const vertical = Math.abs(s.normal.x) > 0.7;                      // fin / rudder: deflects sideways
    const x = f.X(s.pos.x), y = f.Y(s.pos.z) + 3;
    ctx.strokeStyle = Math.abs(d) > 0.95 ? C.amber : C.green; ctx.lineWidth = 3; ctx.lineCap = 'round';
    ctx.beginPath();
    if (vertical) { ctx.moveTo(x, y + 6); ctx.lineTo(x + d * 14, y + 6); } else { ctx.moveTo(x, y); ctx.lineTo(x, y - d * 14); }
    ctx.stroke(); ctx.lineCap = 'butt';
    ctx.fillStyle = C.white; ctx.beginPath(); ctx.arc(x, vertical ? y + 6 : y, 1.8, 0, Math.PI * 2); ctx.fill();
  }
  // stick box: magenta = your stick, green = what the surfaces are actually doing
  const bx = W - 82, by = 10, bs = 70;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; ctx.strokeRect(bx + 0.5, by + 0.5, bs, bs);
  ctx.strokeStyle = C.faint; ctx.beginPath(); ctx.moveTo(bx + bs / 2, by); ctx.lineTo(bx + bs / 2, by + bs); ctx.moveTo(bx, by + bs / 2); ctx.lineTo(bx + bs, by + bs / 2); ctx.stroke();
  const P = (r, p) => [bx + bs / 2 + r * (bs / 2 - 4), by + bs / 2 + p * (bs / 2 - 4)];
  const [ax, ay] = P(fm.act.roll, fm.act.pitch);
  ctx.fillStyle = C.green; ctx.beginPath(); ctx.arc(ax, ay, 4, 0, Math.PI * 2); ctx.fill();
  const [sxp, syp] = P(fm.controls.roll, fm.controls.pitch);
  ctx.strokeStyle = C.magenta; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(sxp - 6, syp); ctx.lineTo(sxp + 6, syp); ctx.moveTo(sxp, syp - 6); ctx.lineTo(sxp, syp + 6); ctx.stroke();
  text(ctx, T('杆 / 舵面'), bx + bs / 2, by + bs + 9, C.dim, 'center');
  // pedals
  const py = by + bs + 22;
  ctx.fillStyle = 'rgba(255,255,255,0.1)'; ctx.fillRect(bx, py, bs, 6);
  ctx.fillStyle = C.green; ctx.fillRect(bx + bs / 2 + Math.min(0, fm.act.yaw) * bs / 2, py, Math.abs(fm.act.yaw) * bs / 2, 6);
  ctx.fillStyle = C.magenta; ctx.fillRect(bx + bs / 2 + fm.controls.yaw * (bs / 2 - 1) - 1, py - 2, 2, 10);
  text(ctx, T('脚蹬'), bx + bs / 2, py + 15, C.dim, 'center');
}
