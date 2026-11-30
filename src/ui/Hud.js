import { Vector3 } from 'three';
import { Instruments, drawSPlane } from './Instruments.js';
import { Cards } from './Cards.js';
import { PAGES, prepCanvas, drawVn, drawStruct, drawFctl, planform } from './Mfd.js';
import { renderPlaneCards, markSelected } from './planeCards.js';
import { T, Tf } from '../i18n/index.js';

const _p = new Vector3();
const DEG = 180 / Math.PI;

const LAW_TEXT = {
  NORMAL: '杆 = 指令：前后 → 过载 Nz，左右 → 滚转率 p。计算机闭环。',
  SAS: '杆 = 舵面 + 角速度阻尼器。不修正静不稳定。',
  DIRECT: '杆 = 舵面。没有计算机，只有机体本身。',
  RECOVERY: '失控改出 (departure recovery)：杆不起作用。① 消除旋转 ② 机头对准来流 (α→0, β→0) ③ 改平拉起。',
  ROCKING: '深失速 (deep stall)：舵面静态力矩不够。计算机顺着俯仰运动摇杆 (pitch rocking, 即 F-16 的 MPO)，像荡秋千一样泵出来。',
};

const TEMPLATE = /* html */ `
<canvas id="hudc"></canvas>
<div class="header compact" id="header">
  <h1><span>the</span>Flying airplane</h1>
  <h2>四季 · 群岛 · 一架小红飞机</h2>
  <div class="score">
    <div class="score__content"><div class="score__label">score</div><div class="score__value score__value--dist" id="hScore">000</div></div>
    <div class="score__content"><div class="score__label" id="hFuelLbl">fuel</div><div class="score__value score__value--energy"><div class="energy-bar" id="hFuel"></div></div></div>
    <div class="score__content"><div class="score__label" id="hSeasonLbl">season</div><div class="season" id="hSeason"><i id="hSeasonBar"></i></div></div>
  </div>
</div>
<div class="fpm" id="hFpm"><i></i></div>
<div class="warn" id="hWarn"></div>
<div class="toasts" id="hToasts"></div>
<div class="impact" id="hImpact" hidden></div>
<div class="card" id="hCard"></div>

<div class="fma" id="pFma" aria-live="polite"><b id="fmaLaw" class="law normal">NORMAL</b><span id="fmaAct"></span></div>

<div class="pnl eng" id="pEng">
  <div class="ph"><span>ENG 发动机</span><b id="eKind">—</b></div>
  <div id="eRows">
    <div class="erow"><label id="eL1">杆位 lever</label><div class="etrk"><i class="cmd" id="eLev"></i></div><b id="eLevV">—</b></div>
    <div class="erow"><label id="eL2">N1</label><div class="etrk"><u id="eAbZ"></u><i class="act" id="eN1"></i><em id="eN1c"></em></div><b id="eN1V">—</b></div>
    <div class="erow"><label>推力 thrust</label><div class="etrk"><i class="thr" id="eThr"></i></div><b id="eThrV">—</b></div>
  </div>
  <div class="erow"><label id="eFuelL">燃油 fuel</label><div class="etrk"><i class="fuel" id="eFuel"></i></div><b id="eFuelV">—</b></div>
  <div class="enote" id="eNote"></div>
</div>

<div class="pnl mfd" id="pMfd">
  <div class="mtabs" id="mTabs"></div>
  <canvas id="mfdC"></canvas>
  <div class="mcap" id="mCap"></div>
  <div class="foot"><kbd>V</kbd> 换页 · <kbd>L</kbd> 控制律 · <kbd>K</kbd> 实验室 · <kbd>F</kbd> 力矢量<span id="fGkey"> · <kbd>G</kbd> 伞</span></div>
</div>

<div class="lab" id="lab" hidden>
  <div class="ph"><span>STABILITY LAB 稳定性实验室</span><b>K</b></div>
  <canvas id="labPlot"></canvas>
  <div class="legend2">✕ open-loop short-period poles 开环短周期极点 · ◯ FBW target 闭环目标</div>
  <div class="row"><label>CG 重心 (aft +)</label><input type="range" id="labCg" min="-1" max="1.2" step="0.02" value="0"><b id="labCgV">0 cm</b></div>
  <div class="laws" id="labLaws"><button data-law="NORMAL">NORMAL</button><button data-law="SAS">SAS</button><button data-law="DIRECT">DIRECT</button></div>
  <div class="legend2">飞控相信的模型 · what the computer believes</div>
  <div class="laws" id="labModels"><button data-m="oracle">上帝视角</button><button data-m="nominal">A 名义</button><button data-m="adaptive">B 自适应</button><button data-m="indi">C INDI</button></div>
  <div class="legend2">传感器与结构 · sensors &amp; structure</div>
  <div class="laws" id="labSens"><button data-s="noise">陀螺噪声</button><button data-s="notch">陷波滤波</button><button data-s="tailor">复合材料剪裁</button><button data-s="ael">气动弹性</button></div>
  <div class="mono" id="labEl"></div>
  <div class="legend2">损伤实验 · shoot something off</div>
  <div class="laws" id="labDmg"><button data-d="wingtip">左翼 −40%</button><button data-d="pitch">俯仰面 −50%</button><button data-d="yaw">垂尾 −70%</button><button data-d="repair">修复</button></div>
  <div class="explain" id="labTxt"></div>
  <div class="mono" id="labNums"></div>
</div>

<div class="perf" id="hPerf" hidden></div>

<div class="overlay" id="hStart">
  <div class="start">
    <h1 class="brand"><span>the</span>Flying airplane</h1>
    <p class="tag">一架小飞机，一片会换季节的天空。</p>
    <div class="toycards" id="hPlanes"></div>
    <button id="hGo" class="btn primary big">正在生成地形…</button>
    <p class="three"><span><kbd>S</kbd><kbd>W</kbd> 抬头 / 低头</span><span><kbd>A</kbd><kbd>D</kbd> 转弯</span><span><kbd>Shift</kbd> 加油门</span></p>
    <p class="links"><button class="link" id="hSettings">设置</button><button class="link" id="hKeys">全部按键</button><button class="link" id="hLang" lang="zh-CN">中文</button></p>
  </div>
</div>

<div class="pill" id="tPill" aria-hidden="true">
  <span class="v"><b id="tSpd">0</b><small>km/h</small></span>
  <span class="v"><b id="tAlt">0</b><small>m 离地</small></span>
  <span class="thr"><small id="tThrL">油门</small><span class="trk2"><i class="g" id="tThrG"></i><i id="tThr"></i></span></span>
</div>
<div class="corner">
  <button class="round" id="bFcs">飞控 <kbd>U</kbd></button>
  <button class="round" id="bMap">地图 <kbd>N</kbd></button>
  <button class="round" id="bInst"><span id="bInstTxt">仪表</span> <kbd>Tab</kbd></button>
  <button class="round" id="bMenu">暂停 <kbd>Esc</kbd></button>
</div>
<div class="bubble" id="tBubble" role="status" aria-live="polite"></div>
<div class="scan" id="tScan" aria-hidden="true"></div>`;

export class Hud {
  constructor(root) {
    root.insertAdjacentHTML('beforeend', TEMPLATE);
    const $ = (id) => document.getElementById(id);
    this.$ = $;
    this.el = {
      score: $('hScore'), fuel: $('hFuel'), fuelLbl: $('hFuelLbl'), season: $('hSeasonBar'), seasonLbl: $('hSeasonLbl'),
      fpm: $('hFpm'), warn: $('hWarn'), toasts: $('hToasts'), impact: $('hImpact'), perf: $('hPerf'), start: $('hStart'), go: $('hGo'),
      header: $('header'), planes: $('hPlanes'), lab: $('lab'), labPlot: $('labPlot'),
      bubble: $('tBubble'), spd: $('tSpd'), alt: $('tAlt'), thr: $('tThr'), thrG: $('tThrG'), mfd: $('mfdC'),
    };
    this.instruments = new Instruments($('hudc'));
    this.cards = new Cards($('hCard'));
    this.shakeFn = null;
    this.lastScore = -1;
    this.tick = 0;
    this.labTrail = [];
    this.speedPrev = null;
    this.accel = 0;
    this.mode = 'simple';
    this.hintText = ''; this.hintUntil = 0;
    this.page = 0;
    this.geo = null; this.geoKey = '';
    const tabs = $('mTabs');
    tabs.innerHTML = PAGES.map((p, i) => `<button data-i="${i}">${p.name} <small>${p.en}</small></button>`).join('');
    tabs.querySelectorAll('button').forEach((b) => b.addEventListener('click', (ev) => { ev.stopPropagation(); this.setPage(Number(b.dataset.i)); }));
    tabs.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    this.setPage(Number(localStorage.getItem('flying-airplane.mfd') ?? 0) || 0);
    window.addEventListener('resize', () => this.instruments.resize());
    this.instruments.resize();
  }

  // ---------------------------------------------------------------- start screen
  buildPicker(types, selectedId, settings, onSelect) {
    this.types = types; this.settings = settings; this.onPick = onSelect;
    renderPlaneCards(this.el.planes, types, selectedId, settings, onSelect);
  }

  refreshPicker(selectedId) { if (this.types) renderPlaneCards(this.el.planes, this.types, selectedId, this.settings, this.onPick); }

  select(type) { markSelected(this.el.planes, type.id); }

  setLoading(fraction) {
    const b = this.el.go;
    if (fraction < 1) { b.textContent = Tf`正在生成地形… ${Math.round(fraction * 100)}%`; b.disabled = true; }
    else { b.textContent = '起飞'; b.disabled = false; }
  }

  // ---------------------------------------------------------------- toy layer / instrument layer
  /** 'simple' = the toy; 'pro' = the instruments underneath. reveal = the first-ever opening. */
  setMode(mode, { reveal = false } = {}) {
    this.mode = mode;
    document.body.classList.toggle('hud-pro', mode === 'pro');
    this.$('bInstTxt').textContent = mode === 'pro' ? '简单' : '仪表';
    if (reveal) {
      document.body.classList.remove('revealing'); void document.body.offsetWidth;
      document.body.classList.add('revealing');
      clearTimeout(this._revealT);
      this._revealT = setTimeout(() => document.body.classList.remove('revealing'), 2400);
    }
  }

  /** Friendly speech bubble (toy layer). Warnings win over hints. */
  bubble(text, kind = '') {
    const b = this.el.bubble;
    if (b.textContent === text && b.dataset.kind === kind) return;
    b.textContent = text;
    b.dataset.kind = kind;
    b.classList.toggle('on', !!text);
  }

  setPage(i) {
    this.page = ((i % PAGES.length) + PAGES.length) % PAGES.length;
    this.$('mTabs').querySelectorAll('button').forEach((b, j) => b.classList.toggle('sel', j === this.page));
    try { localStorage.setItem('flying-airplane.mfd', String(this.page)); } catch { /* private mode */ }
  }

  nextPage() { this.setPage(this.page + 1); }

  hint(text, ms = 5000) { this.hintText = text; this.hintUntil = performance.now() + ms; }

  hideStart() { this.el.start.classList.add('gone'); document.body.classList.add('flying'); }
  togglePerf() { this.el.perf.hidden = !this.el.perf.hidden; }
  shake(a) { this.shakeFn?.(a); }

  toast(text, kind = 'good') {
    const t = document.createElement('div');
    t.className = `toast t-${kind}`;   // prefixed: bare .season / .warn are other elements' classes
    t.textContent = text;
    this.el.toasts.appendChild(t);
    setTimeout(() => t.classList.add('out'), 2600);
    setTimeout(() => t.remove(), 3300);
  }

  /**
   * What the crash did to the ground, in numbers: one friendly line with the toy instruments, the full account with the real ones.
   * Redrawn only when something in it changes (the wreckage is still sliding, the avalanche still running).
   */
  updateImpact(plane) {
    const el = this.el.impact, r = plane.crashed ? plane.impact : null;
    if (!r || r.ground === 'air') { if (!el.hidden) { el.hidden = true; el.textContent = ''; this._impactKey = ''; } return; }
    const s = r.slide;
    const key = [this.mode, r.ev, Math.round(r.trail), r.pieces, s ? Math.round(s.run ?? 0) + (s.done ? 'd' : '') : '', document.documentElement.lang].join('|');
    if (key === this._impactKey) return;
    this._impactKey = key;
    const n = (v) => (v < 9.95 ? v.toFixed(1) : String(Math.round(v)));
    const tnt = r.tnt >= 1 ? `${n(r.tnt)} kg` : `${Math.max(1, Math.round(r.tnt * 1000))} g`;
    const energy = r.energy >= 1e5 ? `${n(r.energy / 1e6)} MJ` : `${n(r.energy / 1e3)} kJ`;
    const GROUND = { soil: '土', sand: '沙', rock: '岩石', snow: '雪', water: '水', lava: '熔岩' };
    const c = r.crater, rows = [];
    const hint = document.body.classList.contains('touch') ? '拖动环视 · 点“视角”换镜头' : '拖动环视 · 滚轮缩放 · C 换镜头';
    el.textContent = '';
    if (this.mode !== 'pro') {
      const line = c ? Tf`砸出一个 ${n(c.width)} m 宽、${n(c.depth)} m 深的坑，相当于 ${tnt} TNT` : r.water ? Tf`入水：这一下相当于 ${tnt} TNT` : Tf`这一下相当于 ${tnt} TNT，可地面比飞机硬，没砸出坑`;
      el.append(Object.assign(document.createElement('div'), { textContent: line }));
      if (s) el.append(Object.assign(document.createElement('div'), { textContent: s.done ? Tf`还引发了一场雪崩：${Math.round(s.mass / 1000)} 吨雪滑了 ${Math.round(s.run)} m` : Tf`还引发了一场雪崩：${Math.round(s.mass / 1000)} 吨雪正在往下滑` }));
      el.append(Object.assign(document.createElement('div'), { className: 'how', textContent: hint }));
      el.hidden = false;
      return;
    }
    rows.push(['能量', `${energy} ≈ ${tnt} TNT`]);
    rows.push(['速度 · 角度', `${Math.round(r.speed * 3.6)} km/h · ${Math.round(r.angle * 57.3)}°`]);
    rows.push(['地面', r.ground === 'snow' ? Tf`雪 ${n(r.snowDepth)} m，下面是${T(GROUND[r.under] ?? '土')}` : T(GROUND[r.ground] ?? r.ground)]);
    if (r.water) rows.push(['水中空腔', Tf`半径 ${n(r.cavity.R)} m`]);
    else if (c) { rows.push(['坑', Tf`宽 ${n(c.width)} × 长 ${n(c.length)} × 深 ${n(c.depth)} m`]); rows.push(['挖走', Tf`${n(c.volume)} m³ · ${n(r.moved / 1000)} 吨`]); }
    else if (r.ground !== 'lava') rows.push(['坑', '没砸出坑：机身比地面软']);
    if (!r.water && r.ground !== 'lava') rows.push(['扎进地面的', Tf`${Math.round(r.coupled * 100)}% 的质量`]);
    if (r.pieces) rows.push(['残骸', Tf`${r.pieces} 块，最远 ${Math.round(r.trail)} m`]);
    if (r.trees) rows.push(['树', Tf`倒了 ${r.trees} 棵`]);
    if (r.rocks) rows.push(['落石', Tf`${r.rocks} 块`]);
    if (s) rows.push(['雪崩', s.done ? Tf`${Math.round(s.mass / 1000)} 吨雪，跑了 ${Math.round(s.run)} m，最快 ${Math.round(s.vmax * 3.6)} km/h` : Tf`${Math.round(s.mass / 1000)} 吨雪，还在滑……`]);
    el.append(Object.assign(document.createElement('h4'), { textContent: '撞击报告' }));
    for (const [k, v] of rows) {
      const row = Object.assign(document.createElement('div'), { className: 'r' });
      row.append(Object.assign(document.createElement('span'), { textContent: k }), Object.assign(document.createElement('span'), { textContent: v }));
      el.append(row);
    }
    el.append(Object.assign(document.createElement('div'), { className: 'how', textContent: hint }));
    el.hidden = false;
  }

  // ---------------------------------------------------------------- stability lab
  bindLab({ onCg, onLaw, onModel, onDamage, onSensor }) {
    this.$('labSens').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => onSensor(b.dataset.s)));
    this.$('labModels').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => onModel(b.dataset.m)));
    this.$('labDmg').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => onDamage(b.dataset.d)));
    const slider = this.$('labCg');
    slider.addEventListener('input', () => { onCg(Number(slider.value)); this.labTrail.length = 0; });
    this.$('labLaws').querySelectorAll('button').forEach((b) => b.addEventListener('click', () => onLaw(b.dataset.law)));
    this.el.lab.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.lab.addEventListener('keydown', (e) => e.stopPropagation());
  }

  toggleLab() {
    this.el.lab.hidden = !this.el.lab.hidden;
    if (!this.el.lab.hidden) this.cards.trigger('lab');
    return !this.el.lab.hidden;
  }

  resetLabSlider() { this.$('labCg').value = 0; this.labTrail.length = 0; }

  updateLab(fm) {
    if (this.el.lab.hidden) return;
    const st = fm.stability;
    if (st) { this.labTrail.push(...st.roots.map((r) => ({ re: r.re, im: r.im }))); if (this.labTrail.length > 400) this.labTrail.splice(0, 40); }
    const fcs = fm.fcs;
    drawSPlane(this.el.labPlot, st, this.labTrail, fcs.law === 'NORMAL' ? fcs.gains.kq : null);
    this.$('labCgV').textContent = `${Math.round(fm.cgShift * 100)} cm`;
    this.$('labLaws').querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b.dataset.law === fcs.law));
    this.$('labModels').querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b.dataset.m === fcs.model));
    const el = fm.elastic, on = { noise: fcs.sensor.noise, notch: fcs.sensor.notch, tailor: el.kappa === el.kappa0 && el.kappa0 < 0.6, ael: el.on };
    this.$('labSens').querySelectorAll('button').forEach((b) => b.classList.toggle('sel', !!on[b.dataset.s]));
    const qN = 0.5 * fm.telemetry.rho * fm.telemetry.airspeed ** 2;
    this.$('labEl').textContent = el.on
      ? `bending ${el.fh} Hz · torsion ${el.ft.toFixed(1)} Hz · tip h ${(el.tip.h * 100).toFixed(1)} cm θ ${(el.tip.th * DEG).toFixed(2)}° · q/q_D ${(qN / el.qD * 100).toFixed(0)}%${el.kappa0 < 0.6 ? ' · sweep ' + (fm.surfaces.find((s) => s.el)?.el.sweep * DEG).toFixed(0) + '°' : ''}`
      : T('气动弹性关：机翼是刚体 (settings → 气动弹性)');
    if (!st) return;
    const sm = `${(st.margin * 100).toFixed(0)} cm (${(st.marginMac * 100).toFixed(0)}% MAC)`;
    let txt;
    if (st.unstable) {
      txt = Tf`开环<b class="bad">不稳定</b>：一个实根在右半平面 (RHP)，扰动每 <b>${st.t2.toFixed(2)} s</b> 翻倍。NASA 试飞得出人类可控极限约 0.33 s。` +
        (fcs.law === 'NORMAL' ? T(' 计算机把闭环极点放到左半平面（◯），所以你感觉不到。') : Tf` <b class="bad">${fcs.law} 下没有人能长时间飞住它。</b>`);
    } else if (st.roots[0].im !== 0) {
      txt = Tf`开环稳定：一对共轭复根 = 阻尼振荡。ζ = ${st.zeta.toFixed(2)}（越接近 1 越不晃），ωn = ${st.wn.toFixed(2)} rad/s（越大响应越快）。重心后移会让两根靠拢、合并到实轴，再有一个越过虚轴。`;
    } else {
      txt = T('开环稳定但过阻尼：两个负实根。重心再后移，其中一个会越过虚轴进入右半平面。');
    }
    this.$('labTxt').innerHTML = Tf`静稳定裕度 static margin <b>${sm}</b><br>${txt}`;
    const res = fcs.model === 'indi' ? fcs.resid : fcs.model === 'adaptive' ? { x: fcs.theta[0][0], y: fcs.theta[1][0], z: fcs.theta[2][0] } : null;
    const resTxt = res ? `  ·  ${fcs.model === 'indi' ? 'τ residual' : 'RLS bias'} [${(res.x / 1000).toFixed(1)}, ${(-res.z / 1000).toFixed(1)}, ${(-res.y / 1000).toFixed(1)}] kNm (pitch, roll, yaw)` : '';
    this.$('labNums').textContent = resTxt + `  L_α=${(st.La / 1000).toFixed(0)} kN/rad  M_α=${(st.Ma / 1000).toFixed(1)} kNm/rad  M_q=${(st.Mq / 1000).toFixed(1)} kNm·s  V=${(st.V * 3.6).toFixed(0)} km/h`;
  }

  // ---------------------------------------------------------------- per-frame
  update({ plane, camera, seasons, warnings, camName, dt }) {
    const e = this.el, fm = plane.fm, t = fm.telemetry, crashed = plane.crashed;
    if (crashed !== this._crashed) { this._crashed = crashed; document.body.classList.toggle('crashed', crashed); }   // the layout makes room for the crash camera
    // instruments (canvas) every frame
    if (this.speedPrev != null && dt > 0) this.accel = this.accel * 0.9 + ((t.airspeed - this.speedPrev) / dt) * 0.1;
    this.speedPrev = t.airspeed;
    const sp1 = fm.speeds(1), spn = fm.speeds(Math.max(1, t.g));
    const ground = plane.world.groundHeight(fm.pos.x, fm.pos.z), water = plane.world.waterHeight(fm.pos.x, fm.pos.z);
    const wingAlpha = Math.min(...fm.surfaces.filter((s) => s.isWing).map((s) => s.stall - s.incidence));
    const sig = Math.sqrt(Math.max(0.01, t.rho / 1.225));   // TAS → EAS (≈ IAS): what the wing and the pitot feel
    this.instruments.draw({
      hidden: !document.body.classList.contains('flying') || this.mode !== 'pro',
      crashed, ias: t.airspeed * sig, tas: t.airspeed, gs: t.groundspeed, mach: t.mach, trimSpeed: fm.type.trimSpeed,
      vs: spn.vs * sig, vs1: sp1.vs * sig, vmd: sp1.vmd * sig, nz: t.g, accel: this.accel * sig, glider: fm.engine.kind === 'none',
      alt: fm.pos.y, agl: t.agl, terrain: Math.max(ground, water), overWater: water > ground, vsi: t.vs, airmass: t.airmass, onGround: t.onGround,
      pitch: t.pitch, bank: t.bank, aoa: t.aoa, slip: t.slip,
      alphaStall: wingAlpha, alphaLimit: fm.fcs.alphaMax, fbwActive: fm.fcs.law === 'NORMAL' && fm.fcs.active,
      maxG: fm.type.maxG, nzCmd: fm.fcs.nzCmd,
      vmax: Math.min(fm.structure.vne, (fm.type.mmo ?? 9) * sig * t.airspeed / Math.max(0.01, t.mach)),
    });

    // flight-path marker in the 3D view
    if (!crashed && t.airspeed > 5 && camName !== 'Cinematic') {
      _p.copy(fm.vel).normalize().multiplyScalar(200).add(plane.renderPos);
      const me = camera.matrixWorldInverse.elements;
      const ahead = me[2] * _p.x + me[6] * _p.y + me[10] * _p.z + me[14] < 0;      // in front of the camera (view −z)
      _p.project(camera);
      const vis = ahead && Math.abs(_p.x) < 1 && Math.abs(_p.y) < 1;
      e.fpm.style.opacity = vis ? 1 : 0;
      e.fpm.style.transform = `translate(${(_p.x * 0.5 + 0.5) * innerWidth}px, ${(-_p.y * 0.5 + 0.5) * innerHeight}px)`;
    } else e.fpm.style.opacity = 0;

    let w = '';
    if (!crashed && warnings.pullUp) w = 'PULL UP';
    else if (!crashed && warnings.stall) w = 'STALL';
    else if (!crashed && warnings.departure) w = 'DEPARTURE';
    else if (!crashed && warnings.overspeed) w = 'OVERSPEED';
    else if (!crashed && warnings.overstress) w = 'OVERSTRESS';
    e.warn.textContent = w;
    e.warn.className = 'warn' + (w ? ' on' : '');
    this.updateImpact(plane);
    if (this.mode !== 'pro') {
      const engineless = fm.engine.kind === 'none';
      let txt = '', kind = '';
      if (crashed) { txt = plane.structHit ? '散架了！按 R 重来 · 嫌太脆？Esc → 设置里可以关掉结构损伤' : '哎呀！按 R 重新起飞'; kind = 'bad'; }
      else if (warnings.pullUp) { txt = '要撞上了！快拉起来（S）'; kind = 'bad'; }
      else if (warnings.overspeed) { txt = '太快了！飞机在抖，收油门、拉起来'; kind = 'bad'; }
      else if (warnings.overstress) { txt = '咯吱……机翼受不了了，松一点杆'; kind = 'warn'; }
      else if (warnings.stall) { txt = engineless ? '失速了！推一点杆（W），让它重新攒速度' : '失速了！推一点杆（W），加油门'; kind = 'warn'; }
      else if (!engineless && fm.fuel < 15 && !t.onGround) { txt = fm.fuel <= 0 ? '没油了，滑翔找地方降落' : '油快没了，去撞那些发光的球'; kind = 'warn'; }
      else if (performance.now() < this.hintUntil) txt = this.hintText;
      this.bubble(T(txt), kind);
    } else this.bubble('');

    // DOM panels at ~15 Hz
    if ((this.tick++ % 4) !== 0) return;
    const score = Math.floor(plane.score + plane.distance / 10);
    if (score !== this.lastScore) { e.score.textContent = String(score).padStart(3, '0'); this.lastScore = score; }
    const engineless = fm.engine.kind === 'none';
    e.fuel.style.right = engineless ? '0%' : `${100 - fm.fuel}%`;
    e.fuel.style.backgroundColor = engineless ? 'rgba(255,255,255,.35)' : fm.fuel < 25 ? '#f25346' : '#68c3c0';
    e.fuelLbl.textContent = engineless ? 'no engine' : fm.engine.kind === 'human' ? 'stamina' : 'fuel';
    e.season.style.width = `${seasons.progress * 100}%`;
    e.seasonLbl.textContent = seasons.current.name;

    if (this.mode !== 'pro') {
      e.spd.textContent = Math.round(t.airspeed * 3.6);
      const agl = Math.max(0, t.agl);
      e.alt.textContent = agl < 100 ? Math.round(agl) : Math.round(agl / 10) * 10;
      e.thr.style.width = `${Math.round(this.engineFraction(fm) * 100)}%`;   // what the engine is actually giving…
      e.thrG.style.left = `calc(${Math.round(fm.controls.throttle * 100)}% - 1.5px)`;   // …and where you put the lever
      e.thr.classList.toggle('ab', !!t.afterburner);
      this.$('tThrL').textContent = fm.engine.kind === 'human' ? Tf`踏板 · 体力 ${Math.round(fm.fuel)}%` : T('油门');
      e.thr.parentElement.parentElement.style.visibility = engineless ? 'hidden' : '';
      return;   // the instrument panels below are hidden: don't spend time on them
    }
    this.updateFma(fm, engineless, crashed);
    this.updateEngine(fm, t, engineless, crashed);
    this.updateMfd(fm, t, crashed);
    this.updateLab(fm);
  }

  /** 0..1 on the lever's own scale: how far the engine has actually got (spool / rpm / pedal power). */
  engineFraction(fm) {
    const e = fm.engine;
    if (e.kind === 'jet') return fm.spool;
    if (e.kind === 'prop') return Math.max(0, Math.min(1, (fm.rpm - e.idleRpm) / (e.maxRpm - e.idleRpm)));
    if (e.kind === 'human') return Math.min(1, (fm.telemetry.thrust * Math.max(1, fm.telemetry.airspeed)) / (e.eta * e.power));
    return 0;
  }

  // ---------------------------------------------------------------- avionics: FMA
  /** Flight-mode annunciator: the law always; everything else only while it is happening. */
  updateFma(fm, engineless, crashed) {
    const fcs = fm.fcs, law = this.$('fmaLaw');
    const mode = fcs.recovering ? (fcs.rocking ? 'ROCKING' : 'RECOVERY') : fcs.law;
    law.textContent = mode;
    law.className = 'law ' + (fcs.recovering ? 'recovery' : fcs.law.toLowerCase());
    const a = [];
    if (!crashed) {
      if (fcs.law !== 'DIRECT' && !fcs.active && !fcs.recovering) a.push(['dim', fcs.groundMode ? 'GND θ' : T('直通 PASS')]);
      if (fcs.protect.alpha) a.push(['amb', 'α-LIM']);
      if (fcs.protect.g) a.push(['amb', 'G-LIM']);
      if (fcs.protect.bank) a.push(['amb', 'BANK']);
      const tl = fm.telemetry;
      if (tl.authority < 0.75) a.push(['amb', `STIFF ${Math.round(tl.authority * 100)}%`]);     // hinge moments: not all the travel is available
      if (tl.gust > 1.5) a.push(['amb', 'TURB']);
      const cs = fm.chute.state;
      if (cs === 'deployed') a.push(['amb', 'CHUTE']); else if (cs === 'torn') a.push(['red', 'CHUTE ✕']);
      if (!engineless && (!fm.engineRunning || (fm.parts.engine && !fm.parts.engine.attached))) a.push(['red', 'ENG OUT']);
      else if (!engineless && fm.fuel <= 0) a.push(['red', fm.engine.kind === 'human' ? T('没力气了') : 'FUEL 0']);
      const lost = Object.values(fm.parts).filter((p) => !p.attached).length;
      if (lost) a.push(['red', Tf`部件 ✕${lost}`]);
    }
    const html = a.map(([k, txt]) => `<i class="${k}">${txt}</i>`).join('');
    if (html !== this._fmaHtml) { this.$('fmaAct').innerHTML = html; this._fmaHtml = html; }
  }

  // ---------------------------------------------------------------- avionics: engine strip
  /** lever (magenta: what you asked for) → spool / rpm (green, chasing it) → thrust (what you get). */
  updateEngine(fm, t, engineless, crashed) {
    const $ = this.$, e = fm.engine, thr = fm.controls.throttle;
    const pct = (el, f) => { el.style.width = `${Math.max(0, Math.min(1, f)) * 100}%`; };
    $('eRows').style.display = engineless ? 'none' : '';
    $('eFuelL').parentElement.style.display = engineless ? 'none' : '';
    const eng = fm.parts.engine ? (fm.parts.engine.attached ? Math.round(100 * fm.parts.engine.health / fm.parts.engine.maxHealth) : 0) : 100;
    let note = '';
    if (engineless) {
      $('eKind').textContent = T('无动力 glider');
      const sink = -t.vs;
      note = crashed ? '' : sink > 0.15 ? Tf`滑翔比 glide ≈ ${Math.round(t.airspeed / sink)} : 1` : t.vs > 0.3 ? Tf`在上升气流里 · climbing +${t.vs.toFixed(1)} m/s` : '';
    } else {
      $('eKind').textContent = T(e.kind === 'jet' ? '涡扇 jet' : e.kind === 'prop' ? '活塞 prop' : '人力 human') + (eng < 100 ? ` · ${eng}%` : '');
      let act, cmd, maxT, l1, l2, v2;
      if (e.kind === 'jet') {
        const ab = !e.noAb, tgt = fm.engineRunning ? Math.max(e.idle, thr) : 0;
        act = ab ? Math.min(fm.spool, 0.85) / 0.85 : fm.spool; cmd = ab ? Math.min(tgt, 0.85) / 0.85 : tgt;
        maxT = ab ? e.abThrust : e.dryThrust; l1 = '杆位 lever'; l2 = 'N1 转速';
        v2 = `${Math.round(act * 100)}%${t.afterburner ? ' AB' : ''}`;
      } else if (e.kind === 'prop') {
        act = fm.rpm / e.maxRpm; cmd = fm.engineRunning ? (e.idleRpm + thr * (e.maxRpm - e.idleRpm)) / e.maxRpm : 0;
        maxT = e.maxThrust ?? fm.propThrust(1, 0, 1.225); l1 = '油门 throttle'; l2 = 'RPM 转速'; v2 = `${Math.round(fm.rpm)}`;
      } else {
        const P = t.thrust * Math.max(1, t.airspeed);
        act = P / e.power; cmd = thr * e.eta; maxT = e.staticThrust; l1 = '踏板 effort'; l2 = '功率 power'; v2 = `${Math.round(P)} W`;
      }
      $('eL1').textContent = T(l1); $('eL2').textContent = T(l2);
      const abGate = e.kind === 'jet' && !e.noAb;       // lever drawn on the N1 scale: MIL power = 100 %, then the reheat gate
      pct($('eLev'), abGate ? Math.min(thr, 0.85) / 0.85 : thr);
      $('eLevV').textContent = abGate && thr > 0.85 ? `AB ${Math.round(((thr - 0.85) / 0.15) * 100)}%` : `${Math.round((abGate ? thr / 0.85 : thr) * 100)}%`;
      $('eLev').classList.toggle('ab', abGate && thr > 0.85);
      pct($('eN1'), act); $('eN1c').style.left = `calc(${Math.max(0, Math.min(1, cmd)) * 100}% - 1px)`; $('eN1V').textContent = v2;
      const th = $('eThr'); pct(th, t.thrust / maxT); th.classList.toggle('ab', !!t.afterburner);
      $('eThrV').textContent = t.thrust >= 10000 ? `${(t.thrust / 1000).toFixed(0)} kN` : t.thrust >= 1000 ? `${(t.thrust / 1000).toFixed(1)} kN` : `${Math.round(t.thrust)} N`;
      const fu = $('eFuel'); pct(fu, fm.fuel / 100); fu.classList.toggle('low', fm.fuel < 20);
      $('eFuelV').textContent = `${Math.round(fm.fuel)}%`;
      if (!crashed && fm.engineRunning && cmd - act > 0.08) note = '↑ 转速在追 · spooling up';
      else if (!crashed && fm.engineRunning && act - cmd > 0.08) note = '↓ 转速在降 · spooling down';
      else if (!crashed && fm.prop && t.propwash > 1) note = Tf`滑流 slipstream +${Math.round(t.propwash)} m/s · 扭矩 torque ${Math.round(Math.abs(t.torque))} N·m`;
    }
    $('eNote').textContent = T(note);
  }

  // ---------------------------------------------------------------- avionics: MFD
  updateMfd(fm, t, crashed) {
    const $ = this.$, fcs = fm.fcs;
    if (this.geoKey !== fm.type.id) { this.geo = planform(fm); this.geoKey = fm.type.id; }
    $('fGkey').style.display = fm.type.spinChute ? '' : 'none';
    const { ctx, W, H } = prepCanvas(this.el.mfd);
    const page = PAGES[this.page].id;
    let cap = '';
    if (page === 'airframe') {
      const sig = Math.sqrt(Math.max(0.01, t.rho / 1.225)), eas = t.airspeed * sig;
      const vlim = Math.min(fm.structure.vne, (fm.type.mmo ?? 9) * sig * t.airspeed / Math.max(0.01, t.mach));
      const maxG = fm.type.maxG, minG = fm.type.minG ?? -Math.round(4 * maxG) / 10;
      const r = drawVn(ctx, W, H, { eas, nz: crashed ? 1 : t.g, nzCmd: fcs.law === 'NORMAL' && fcs.active && !crashed ? fcs.nzCmd : null, vs1: fm.speeds(1).vs * sig, maxG, minG, vlim });
      const ps = crashed ? 0 : t.ps;
      cap = crashed ? '—'
        : r.overspeed ? `<b class="m-bad">${T('超速 overspeed')}</b> +${Math.round((eas - vlim) * 3.6)} km/h`
        : r.outside ? `<b class="m-bad">${T('出包线 outside the envelope')}</b>`
        : Tf`还能拉 <b class="${r.margin < 0.15 * maxG ? 'm-warn' : 'm-ok'}">+${r.margin.toFixed(1)} g</b> · ${r.stallLimited ? '先失速 stall first' : '先到结构极限 G-limit first'}`;
      if (!crashed) cap += `<br>${T('剩余功率 Ps')} <b class="${ps >= 0 ? 'm-ok' : 'm-warn'}">${ps >= 0 ? '+' : ''}${ps.toFixed(0)} m/s</b> · ${T(ps >= 0 ? '能量在增加' : '在消耗能量')}`;
    } else if (page === 'struct') {
      drawStruct(ctx, W, H, fm, this.geo);
      const st = fm.structure, w = st.worst;
      const bits = [st.mode === 'off' ? T('损伤关：只显示载荷') : Tf`最吃力 <b class="${w.r >= 1 ? 'm-bad' : w.r >= 0.8 ? 'm-warn' : 'm-ok'}">${w.name || '—'} ${Math.round(w.r * 100)}%</b>`];
      if (st.mode === 'off') bits.push(Tf`最吃力 ${w.name || '—'} ${Math.round(w.r * 100)}%`);
      if (st.mode === 'fatigue') bits.push(Tf`疲劳 fatigue <b class="${st.maxFatigue > 0.6 ? 'm-bad' : st.maxFatigue > 0.3 ? 'm-warn' : 'm-ok'}">${Math.round(st.maxFatigue * 100)}%</b>`);
      const lost = Object.values(fm.parts).filter((p) => !p.attached).map((p) => p.name);
      if (lost.length && !crashed) bits.push(`<b class="m-bad">${lost.join(' ')} ✕</b>`);
      cap = bits.join(' · ');
    } else {
      drawFctl(ctx, W, H, fm, this.geo);
      const mode = fcs.recovering ? (fcs.rocking ? 'ROCKING' : 'RECOVERY') : fcs.law;
      const model = { oracle: '上帝视角', nominal: 'A 名义', adaptive: 'B 自适应', indi: 'C INDI' }[fcs.model] ?? fcs.model;
      cap = T(LAW_TEXT[mode]) + (fcs.law === 'NORMAL' ? Tf` · 模型 ${model}` : '');
    }
    if (cap !== this._cap) { $('mCap').innerHTML = cap; this._cap = cap; }
  }

  updatePerf(s) {
    if (this.el.perf.hidden) return;
    this.el.perf.innerHTML = Object.entries(s).map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  }
}
