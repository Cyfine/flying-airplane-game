/**
 * What has been done to the ground: craters, gouges, tracks, slides. A list of analytic "stamps"
 * laid over the terrain — the height the physics stands on and the mesh the eye sees are both
 * the untouched terrain plus the sum of these. Pure numbers: no rendering, no terrain data.
 *
 *   bowl    a crater: paraboloid below the old surface, raised rim and ejecta blanket thinning as r^−3 outside it; optionally flat-floored and elongated
 *   groove  a furrow or track along a segment, with the displaced material in berms at the sides
 *   bump    a smooth mound (+) or hollow (−): avalanche deposits and the slab they left
 *
 * Stamps are indexed by terrain cell, so a height query costs one map lookup where the ground is untouched.
 */
import { BLANKET_END, blanketWindow, blanketShape } from '../physics/Impact.js';

const lin = (hex) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((v) => ((v / 255 + 0.055) / 1.055) ** 2.4);
/** Ground kinds by index, and the colour each shows when it is laid bare. */
export const KINDS = ['soil', 'sand', 'rock', 'snow'];
const BARE = [lin(0x5b4130), lin(0xb0915e), lin(0x9a948b), lin(0xc4d2e0)];
const SCORCH = lin(0x1c1815);
const END2 = BLANKET_END * BLANKET_END;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const hash = (i, j) => { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
/** Value noise in [−1, 1]: the lumps of an avalanche deposit. */
function lumps(x, z) {
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

const out4 = { h: 0, r: 0, g: 0, b: 0, a: 0 };
const paint = (o, c, a) => { if (a <= 0) return; o.r += (c[0] - o.r) * a; o.g += (c[1] - o.g) * a; o.b += (c[2] - o.b) * a; o.a = 1 - (1 - o.a) * (1 - a); };

/** Add every stamp in `list` at (x, z) into o = { h, r, g, b, a }. `tint` false skips the colour. */
function evaluate(list, x, z, o, tint) {
  let sum = 0, cut = 0, berm = 0;
  for (let n = 0; n < list.length; n++) {
    const s = list[n];
    if (s.k === 'b') {
      const dx = x - s.x, dz = z - s.z;
      const u = (dx * s.ax + dz * s.az) / (s.R * s.s), w = (dz * s.ax - dx * s.az) / s.R;
      const q2 = u * u + w * w;
      if (q2 >= END2) continue;
      const q = Math.sqrt(q2), A = 1 + s.lean * (q > 1e-6 ? u / q : 0);
      if (q < 1) {
        sum += Math.max(-s.d0 * (1 - q2), -s.d);
        if (tint) { paint(o, BARE[s.g], s.g === 3 ? 0.55 : 0.92); if (s.sc > 0) paint(o, SCORCH, s.sc * (1 - smooth(0.25, 1, q))); }
      } else {
        const win = blanketWindow(q);
        sum += s.rim * A * blanketShape(q);
        if (tint && s.g !== 3) { paint(o, BARE[s.g], 0.85 * win * A / q2); if (s.sc > 0) paint(o, SCORCH, s.sc * 0.5 * (1 - smooth(1, 1.5, q))); }
      }
    } else if (s.k === 'g') {
      const ex = s.x1 - s.x, ez = s.z1 - s.z, L2 = ex * ex + ez * ez;
      const t = L2 > 1e-9 ? Math.min(1, Math.max(0, ((x - s.x) * ex + (z - s.z) * ez) / L2)) : 0;
      const rho = Math.hypot(x - s.x - ex * t, z - s.z - ez * t) / s.w;
      if (rho >= 1.7) continue;
      const d = s.d + (s.d1 - s.d) * t;
      if (rho < 1) { cut = Math.min(cut, -d * (1 - rho * rho)); if (tint) paint(o, BARE[s.g], (s.g === 3 ? 0.45 : 0.85) * Math.min(1, d / 0.05)); }
      else { const tau = (rho - 1) / 0.7; berm = Math.max(berm, s.berm * d * 4 * tau * (1 - tau)); if (tint && s.g !== 3) paint(o, BARE[s.g], 0.4 * Math.min(1, d / 0.05) * (1 - tau)); }
    } else {
      const q2 = ((x - s.x) * (x - s.x) + (z - s.z) * (z - s.z)) / (s.R * s.R);
      if (q2 >= 1) continue;
      const f = (1 - q2) * (1 - q2);
      sum += s.H * f * (1 + s.rough * lumps(x * 0.45, z * 0.45));
      if (tint && s.tint > 0) paint(o, BARE[s.g], s.tint * f);
    }
  }
  o.h += sum + (cut < 0 ? cut : berm);
}

export class ScarField {
  /** @param size chunk edge (m)  @param seg cells per chunk edge */
  constructor(size, seg) {
    this.size = size; this.seg = seg; this.cell = size / seg;
    this.stamps = [];
    /** chunk key → Map(cell index → stamps touching that cell) */
    this.chunks = new Map();
    /** chunk key → Set(cell index) whose mesh is out of date */
    this.dirty = new Map();
    /** trees that are gone for good, by position */
    this.trees = new Set();
    this.max = 1000;
    this.event = 1;
    this.version = 0;
  }

  get count() { return this.stamps.length; }
  nextEvent() { return ++this.event; }

  /** Cells a stamp reaches: [gi0, gj0, gi1, gj1] in global cell indices. */
  reach(s) {
    let x0, x1, z0, z1;
    if (s.k === 'g') { const r = 1.7 * s.w; x0 = Math.min(s.x, s.x1) - r; x1 = Math.max(s.x, s.x1) + r; z0 = Math.min(s.z, s.z1) - r; z1 = Math.max(s.z, s.z1) + r; }
    else { const r = s.k === 'b' ? BLANKET_END * s.R * s.s : s.R; x0 = s.x - r; x1 = s.x + r; z0 = s.z - r; z1 = s.z + r; }
    const c = this.cell;
    return [Math.floor(x0 / c), Math.floor(z0 / c), Math.floor(x1 / c), Math.floor(z1 / c)];
  }

  eachCell(s, fn) {
    const [i0, j0, i1, j1] = this.reach(s), seg = this.seg;
    for (let gj = j0; gj <= j1; gj++) {
      for (let gi = i0; gi <= i1; gi++) {
        const cx = Math.floor(gi / seg), cz = Math.floor(gj / seg);
        fn(`${cx},${cz}`, (gj - cz * seg) * seg + gi - cx * seg);
      }
    }
  }

  mark(key, idx) { let d = this.dirty.get(key); if (!d) this.dirty.set(key, d = new Set()); d.add(idx); }

  add(s) {
    s.ev ??= this.event;
    this.stamps.push(s);
    this.eachCell(s, (key, idx) => {
      let m = this.chunks.get(key);
      if (!m) this.chunks.set(key, m = new Map());
      const list = m.get(idx);
      if (list) list.push(s); else m.set(idx, [s]);
      this.mark(key, idx);
    });
    this.version++;
    if (this.stamps.length > this.max) {
      // the oldest event goes; if everything is one event, its oldest marks do
      const old = this.stamps[0].ev;
      if (old !== s.ev) this.removeWhere((x) => x.ev === old);
      else { const cut = new Set(this.stamps.slice(0, 40)); cut.delete(s); this.removeWhere((x) => cut.has(x)); }
    }
    return s;
  }

  /** A stamp that grew or moved: take it out of the index, change it, put it back. */
  update(s, change) {
    this.unindex(s);
    change(s);
    const i = this.stamps.indexOf(s);
    if (i >= 0) this.stamps.splice(i, 1);
    return this.add(s);
  }

  unindex(s) {
    this.eachCell(s, (key, idx) => {
      const m = this.chunks.get(key), list = m?.get(idx);
      if (!list) return;
      const i = list.indexOf(s);
      if (i >= 0) list.splice(i, 1);
      if (!list.length) m.delete(idx);
      if (!m.size) this.chunks.delete(key);
      this.mark(key, idx);
    });
  }

  removeWhere(pred) {
    const gone = new Set(this.stamps.filter(pred));
    if (!gone.size) return 0;
    for (const s of gone) this.unindex(s);
    this.stamps = this.stamps.filter((s) => !gone.has(s));
    this.version++;
    return gone.size;
  }

  clear() { this.removeWhere(() => true); this.trees.clear(); this.version++; }

  /** Change in ground height at (x, z). */
  height(x, z) {
    if (!this.stamps.length) return 0;
    const c = this.cell, seg = this.seg, gi = Math.floor(x / c), gj = Math.floor(z / c);
    const cx = Math.floor(gi / seg), cz = Math.floor(gj / seg);
    return this.heightIn(this.chunks.get(`${cx},${cz}`), (gj - cz * seg) * seg + gi - cx * seg, x, z);
  }

  /** The same, when the caller already knows the chunk's cell map and the cell. */
  heightIn(cells, idx, x, z) {
    const list = cells?.get(idx);
    if (!list) return 0;
    out4.h = 0;
    evaluate(list, x, z, out4, false);
    return out4.h;
  }

  /** Height change and colour (r, g, b over the terrain's own with alpha a) for one cell's stamps. */
  sampleIn(list, x, z, o) {
    o.h = 0; o.r = 0; o.g = 0; o.b = 0; o.a = 0;
    if (list) evaluate(list, x, z, o, true);
    return o;
  }

  treeKey(x, z) { return `${Math.round(x * 4)},${Math.round(z * 4)}`; }
  killTree(x, z) { this.trees.add(this.treeKey(x, z)); this.version++; }
  treeGone(x, z) { return this.trees.size > 0 && this.trees.has(this.treeKey(x, z)); }

  // ---------------------------------------------------------------- persistence
  static FIELDS = {
    b: ['x', 'z', 'R', 's', 'ax', 'az', 'd', 'd0', 'rim', 'lean', 'g', 'sc', 'snow', 'ev'],
    g: ['x', 'z', 'x1', 'z1', 'w', 'd', 'd1', 'berm', 'g', 'snow', 'ev'],
    m: ['x', 'z', 'R', 'H', 'rough', 'tint', 'g', 'snow', 'ev'],
  };

  serialize() {
    const r3 = (v) => Math.round(v * 1000) / 1000;
    return { v: 1, stamps: this.stamps.map((s) => [s.k, ...ScarField.FIELDS[s.k].map((f) => r3(+s[f] || 0))]), trees: [...this.trees] };
  }

  load(data) {
    if (!data || data.v !== 1 || !Array.isArray(data.stamps)) return false;
    for (const row of data.stamps) {
      const f = ScarField.FIELDS[row[0]];
      if (!f || row.length !== f.length + 1 || row.slice(1).some((v) => !Number.isFinite(v))) continue;
      const s = { k: row[0] };
      f.forEach((name, i) => { s[name] = row[i + 1]; });
      if (s.k === 'b' && !(s.R > 0 && s.s >= 1)) continue;
      if (s.k === 'g' && !(s.w > 0)) continue;
      if (s.k === 'm' && !(s.R > 0)) continue;
      this.event = Math.max(this.event, s.ev);
      this.add(s);
    }
    for (const t of data.trees ?? []) if (typeof t === 'string') this.trees.add(t);
    return true;
  }
}

/** Convenience constructors (fill in the defaults a stamp needs). */
export const bowl = (o) => ({ k: 'b', s: 1, ax: 1, az: 0, lean: 0, g: 0, sc: 0, snow: 0, d0: o.d, ...o });
export const groove = (o) => ({ k: 'g', d1: o.d, berm: 0.8, g: 0, snow: 0, ...o });
export const bump = (o) => ({ k: 'm', rough: 0, tint: 0, g: 0, snow: 0, ...o });
