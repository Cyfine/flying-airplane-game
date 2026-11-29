import { LANDFORMS, REGION } from '../world/worldgen.js';
import { T, Tf, both, pick, onLang } from '../i18n/index.js';

const TEMPLATE = /* html */ `
<div class="wmap" id="wMap" hidden>
  <div class="wmap__panel">
    <div class="wmap__head">
      <h2>世界地图</h2>
      <span class="wmap__sub">点地图上任何地方，飞过去</span>
      <span class="wmap__zoom"><button id="wOut" aria-label="缩小">−</button><b id="wSpan">52 km</b><button id="wIn" aria-label="放大">+</button></span>
      <button class="wmap__close" id="wClose">关闭 <kbd>N</kbd></button>
    </div>
    <div class="wmap__body">
      <div class="wmap__view"><canvas id="wTile"></canvas><canvas id="wOver"></canvas><div class="wmap__tip" id="wTip"></div></div>
      <div class="wmap__side">
        <h3>地貌图鉴 <b id="wCount">0 / 11</b></h3>
        <ul id="wForms"></ul>
        <p class="wmap__note">世界是无限的：每一块都由同一个函数现算出来，飞多远都有。家在温带的海边——往北越来越冷，往南越来越热，地貌跟着气候走。</p>
      </div>
    </div>
  </div>
</div>`;

const SPANS = [16000, 30000, 52000, 100000, 200000];
const ICON = { volcano: '▲', horn: '▲', spire: '▲', tower: '■', crater: '◯', tiankeng: '◉', kailash: '▲', richat: '◎', bluehole: '●', caldera: '◠' };

/**
 * The world seen from above, drawn by the terrain worker from the same function as the ground itself.
 * Click anywhere to start the current aircraft there. Also the landform checklist.
 */
export class WorldMap {
  constructor(root, { terrain, settings, onTravel, onClose }) {
    root.insertAdjacentHTML('beforeend', TEMPLATE);
    const $ = (id) => document.getElementById(id);
    Object.assign(this, { terrain, settings, onTravel, onClose });
    this.el = $('wMap'); this.tile = $('wTile'); this.over = $('wOver'); this.tip = $('wTip');
    this.spanI = 2; this.cx = 0; this.cz = 0; this.req = 0; this.plane = { x: 0, z: 0, heading: 0 };
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.addEventListener('click', (e) => { if (e.target === this.el) this.close(); });
    $('wClose').addEventListener('click', () => this.close());
    $('wIn').addEventListener('click', () => this.zoom(-1));
    $('wOut').addEventListener('click', () => this.zoom(1));
    this.over.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.sign(e.deltaY)); }, { passive: false });
    this.over.addEventListener('pointermove', (e) => this.hover(e));
    this.over.addEventListener('pointerleave', () => { this.tip.style.opacity = 0; });
    this.over.addEventListener('click', (e) => {
      const [x, z] = this.toWorld(e);
      this.close();
      this.onTravel(x, z);
    });
    onLang(() => { this.side(); if (this.isOpen) this.render(); });
  }

  get isOpen() { return !this.el.hidden; }
  get span() { return SPANS[this.spanI]; }

  open(plane) {
    this.plane = plane; this.cx = plane.x; this.cz = plane.z;
    this.el.hidden = false;
    this.side();
    this.render();
  }

  close() {
    if (!this.isOpen) return;
    this.el.hidden = true;
    this.onClose?.();
  }

  zoom(dir) {
    const i = Math.max(0, Math.min(SPANS.length - 1, this.spanI + dir));
    if (i === this.spanI) return;
    this.spanI = i;
    this.render();
  }

  toWorld(e) {
    const r = this.over.getBoundingClientRect();
    return [this.cx + ((e.clientX - r.left) / r.width - 0.5) * this.span, this.cz + ((e.clientY - r.top) / r.height - 0.5) * this.span];
  }

  hover(e) {
    const [x, z] = this.toWorld(e), hf = this.terrain.heightfield;
    const reg = hf.regionAt(x, z), h = hf.height(x, z), wl = hf.waterLevel(x, z);
    const lm = this.marks?.find((m) => Math.hypot(m.x - x, m.z - z) < Math.max(m.R * 0.6, this.span * 0.015));
    const r = this.over.getBoundingClientRect();
    const where = h < wl ? (wl > 1 ? Tf`水面 海拔 ${Math.round(wl)} m` : T('水面')) : Tf`海拔 ${Math.round(h)} m`;
    const far = (Math.hypot(x - this.plane.x, z - this.plane.z) / 1000).toFixed(1);
    this.tip.innerHTML = `<b>${lm ? both(lm.zh, lm.en) : both(reg.land.zh, reg.land.en)}</b><br>${where} · ${Tf`离你 ${far} km`}`;
    this.tip.style.opacity = 1;
    this.tip.style.left = `${Math.min(r.width - 190, e.clientX - r.left + 14)}px`;
    this.tip.style.top = `${Math.max(4, e.clientY - r.top - 46)}px`;
  }

  side() {
    const found = new Set(this.settings.get('landforms').split(',').filter(Boolean));
    document.getElementById('wCount').textContent = `${found.size} / ${LANDFORMS.length}`;
    document.getElementById('wForms').innerHTML = LANDFORMS.map((l) =>
      `<li class="${found.has(l.id) ? 'got' : ''}"><i style="background: rgb(${l.map.join(',')})"></i>${pick(`${l.zh}<small>${l.en}</small>`, l.en)}<em>${found.has(l.id) ? '✓' : ''}</em></li>`).join('');
  }

  /** Coarse tile first (instant), then the sharp one. */
  async render() {
    const id = ++this.req, span = this.span;
    document.getElementById('wSpan').textContent = `${span / 1000} km`;
    this.marks = this.terrain.heightfield.landmarksNear(this.cx, this.cz, span * 0.75);
    this.overlay();
    for (const res of [96, 384]) {
      const d = await this.terrain.requestMap(this.cx, this.cz, span, res);
      if (id !== this.req || !this.isOpen) return;
      this.tile.width = this.tile.height = res;
      this.tile.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(d.rgba.buffer), res, res), 0, 0);
    }
  }

  overlay() {
    const c = this.over, S = 768, ctx = c.getContext('2d'), span = this.span;
    c.width = c.height = S;
    ctx.clearRect(0, 0, S, S);
    const X = (x) => ((x - this.cx) / span + 0.5) * S, Y = (z) => ((z - this.cz) / span + 0.5) * S;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const label = (t, x, y, font, fill) => { ctx.font = font; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(30,24,20,.75)'; ctx.strokeText(t, x, y); ctx.fillStyle = fill; ctx.fillText(t, x, y); };
    // region names at the heart of each cell
    if (span <= 100000) {
      const hf = this.terrain.heightfield, r = Math.ceil(span / 2 / REGION) + 1, ix = Math.round(this.cx / REGION), iz = Math.round(this.cz / REGION);
      for (let j = -r; j <= r; j++) {
        for (let i = -r; i <= r; i++) {
          const cell = hf.cellAt(ix + i, iz + j);
          label(pick(cell.land.zh, cell.land.en), X(cell.x), Y(cell.z) - 22, `500 ${span <= 30000 ? 18 : span <= 52000 ? 13 : 11}px Fredoka, "PingFang SC", sans-serif`, span <= 30000 ? 'rgba(255,250,243,.95)' : 'rgba(255,250,243,.7)');
        }
      }
    }
    for (const m of this.marks) {
      const x = X(m.x), y = Y(m.z);
      if (x < 8 || y < 8 || x > S - 8 || y > S - 8) continue;
      label(ICON[m.type] ?? '◆', x, y, '700 20px sans-serif', m.lava ? '#ffb347' : '#fff');
      if (span <= 30000) label(pick(m.zh, m.en), x, y + 20, '500 14px Fredoka, "PingFang SC", sans-serif', '#ffe9a8');
    }
    // home and the aircraft
    label('⌂', X(0), Y(0), '700 22px sans-serif', '#fff');
    const px = X(this.plane.x), py = Y(this.plane.z);
    ctx.save(); ctx.translate(px, py); ctx.rotate(-this.plane.heading);
    ctx.beginPath(); ctx.moveTo(0, -15); ctx.lineTo(10, 11); ctx.lineTo(0, 5); ctx.lineTo(-10, 11); ctx.closePath();
    ctx.fillStyle = '#f25346'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke(); ctx.fill(); ctx.restore();
    // scale bar
    const km = span / 5200 >= 10 ? 10 : span / 5200 >= 5 ? 5 : 2, w = (km * 1000 / span) * S;
    ctx.fillStyle = 'rgba(30,24,20,.6)'; ctx.fillRect(18, S - 34, w + 12, 22);
    ctx.fillStyle = '#fff'; ctx.fillRect(24, S - 20, w, 3);
    ctx.font = '500 13px Fredoka, sans-serif'; ctx.textAlign = 'left'; ctx.fillText(`${km} km`, 26, S - 27);
    ctx.textAlign = 'center'; label(T('北 ↑'), S - 34, 22, '500 14px Fredoka, "PingFang SC", sans-serif', '#fff');
  }
}
