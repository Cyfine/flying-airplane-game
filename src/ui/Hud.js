import { Vector3 } from 'three';
import { Instruments, drawSPlane } from './Instruments.js';
import { Cards } from './Cards.js';
import { renderPlaneCards, markSelected } from './planeCards.js';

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
<div class="card" id="hCard"></div>

<div class="pnl fcs" id="pFcs">
  <div class="ph"><span>FLIGHT CONTROL 飞控</span><b id="fLaw" class="law">NORMAL</b></div>
  <div class="fdesc" id="fDesc"></div>
  <div class="chips"><i id="fA">α-LIM</i><i id="fG">G-LIM</i><i id="fB">BANK</i><i id="fC">COMPUTER</i><i id="fR">RECOVERY</i><i id="fP">CHUTE</i></div>
  <div class="axis"><label>pitch 俯仰</label><div class="trk"><i class="s" id="fSp"></i><i class="a" id="fAp"></i></div></div>
  <div class="axis"><label>roll 滚转</label><div class="trk"><i class="s" id="fSr"></i><i class="a" id="fAr"></i></div></div>
  <div class="axis"><label>yaw 偏航</label><div class="trk"><i class="s" id="fSy"></i><i class="a" id="fAy"></i></div></div>
  <div class="legend"><span><i class="s"></i>stick 杆</span><span><i class="a"></i>surface 舵面</span></div>
  <div class="foot"><kbd>L</kbd> law · <kbd>K</kbd> lab · <kbd>F</kbd> forces<span id="fGkey"> · <kbd>G</kbd> chute</span></div>
</div>

<div class="pnl air" id="pAir">
  <div class="ph"><span>AIRFRAME 机体</span><b id="aType">—</b></div>
  <div class="row"><label>static margin 静稳定裕度</label><b id="aSm">—</b></div>
  <div class="row"><label id="aSpL">short period 短周期</label><b id="aSp">—</b></div>
  <div class="row"><label>Ps 剩余功率</label><b id="aPs">—</b></div>
  <div class="ps"><i id="aPsBar"></i><em></em></div>
  <div class="row"><label>structure 结构载荷</label><b id="aLd">—</b></div>
  <div class="ps"><i id="aLdBar"></i><em style="left:66.7%"></em></div>
  <div class="row" id="aFtR"><label>fatigue 疲劳 (Miner D)</label><b id="aFt">—</b></div>
  <div class="row"><label>Mach · ρ 密度</label><b id="aM">—</b></div>
  <div class="row"><label>downwash ε 下洗</label><b id="aEps">—</b></div>
  <div class="row"><label id="aEngL">thrust 推力</label><b id="aEng">—</b></div>
  <div class="row dmg" id="aDmg"></div>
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
    <p class="links"><button class="link" id="hSettings">设置</button><button class="link" id="hKeys">全部按键</button></p>
  </div>
</div>

<div class="pill" id="tPill" aria-hidden="true">
  <span class="v"><b id="tSpd">0</b><small>km/h</small></span>
  <span class="v"><b id="tAlt">0</b><small>m 离地</small></span>
  <span class="thr"><small id="tThrL">油门</small><span class="trk2"><i id="tThr"></i></span></span>
</div>
<div class="corner">
  <button class="round" id="bInst"><span id="bInstTxt">仪表</span> <kbd>Tab</kbd></button>
  <button class="round" id="bMenu">暂停 <kbd>Esc</kbd></button>
</div>
<div class="bubble" id="tBubble" role="status" aria-live="polite"></div>
<div class="scan" id="tScan" aria-hidden="true"></div>`;

const bar = (el, v) => {
  const c = Math.max(-1, Math.min(1, v));
  el.style.left = `${50 + Math.min(0, c) * 50}%`;
  el.style.width = `${Math.abs(c) * 50}%`;
};

export class Hud {
  constructor(root) {
    root.insertAdjacentHTML('beforeend', TEMPLATE);
    const $ = (id) => document.getElementById(id);
    this.$ = $;
    this.el = {
      score: $('hScore'), fuel: $('hFuel'), fuelLbl: $('hFuelLbl'), season: $('hSeasonBar'), seasonLbl: $('hSeasonLbl'),
      fpm: $('hFpm'), warn: $('hWarn'), toasts: $('hToasts'), perf: $('hPerf'), start: $('hStart'), go: $('hGo'),
      header: $('header'), planes: $('hPlanes'), lab: $('lab'), labPlot: $('labPlot'),
      bubble: $('tBubble'), spd: $('tSpd'), alt: $('tAlt'), thr: $('tThr'),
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
    if (fraction < 1) { b.textContent = `正在生成地形… ${Math.round(fraction * 100)}%`; b.disabled = true; }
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
      : '气动弹性关：机翼是刚体 (settings → 气动弹性)';
    if (!st) return;
    const sm = `${(st.margin * 100).toFixed(0)} cm (${(st.marginMac * 100).toFixed(0)}% MAC)`;
    let txt;
    if (st.unstable) {
      txt = `开环<b class="bad">不稳定</b>：一个实根在右半平面 (RHP)，扰动每 <b>${st.t2.toFixed(2)} s</b> 翻倍。NASA 试飞得出人类可控极限约 0.33 s。` +
        (fcs.law === 'NORMAL' ? ' 计算机把闭环极点放到左半平面（◯），所以你感觉不到。' : ` <b class="bad">${fcs.law} 下没有人能长时间飞住它。</b>`);
    } else if (st.roots[0].im !== 0) {
      txt = `开环稳定：一对共轭复根 = 阻尼振荡。ζ = ${st.zeta.toFixed(2)}（越接近 1 越不晃），ωn = ${st.wn.toFixed(2)} rad/s（越大响应越快）。重心后移会让两根靠拢、合并到实轴，再有一个越过虚轴。`;
    } else {
      txt = `开环稳定但过阻尼：两个负实根。重心再后移，其中一个会越过虚轴进入右半平面。`;
    }
    this.$('labTxt').innerHTML = `静稳定裕度 static margin <b>${sm}</b><br>${txt}`;
    const res = fcs.model === 'indi' ? fcs.resid : fcs.model === 'adaptive' ? { x: fcs.theta[0][0], y: fcs.theta[1][0], z: fcs.theta[2][0] } : null;
    const resTxt = res ? `  ·  ${fcs.model === 'indi' ? 'τ residual' : 'RLS bias'} [${(res.x / 1000).toFixed(1)}, ${(-res.z / 1000).toFixed(1)}, ${(-res.y / 1000).toFixed(1)}] kNm (pitch, roll, yaw)` : '';
    this.$('labNums').textContent = resTxt + `  L_α=${(st.La / 1000).toFixed(0)} kN/rad  M_α=${(st.Ma / 1000).toFixed(1)} kNm/rad  M_q=${(st.Mq / 1000).toFixed(1)} kNm·s  V=${(st.V * 3.6).toFixed(0)} km/h`;
  }

  // ---------------------------------------------------------------- per-frame
  update({ plane, camera, seasons, warnings, camName, dt }) {
    const e = this.el, fm = plane.fm, t = fm.telemetry, crashed = plane.crashed;
    // instruments (canvas) every frame
    if (this.speedPrev != null && dt > 0) this.accel = this.accel * 0.9 + ((t.airspeed - this.speedPrev) / dt) * 0.1;
    this.speedPrev = t.airspeed;
    const sp1 = fm.speeds(1), spn = fm.speeds(Math.max(1, t.g));
    const ground = plane.world.groundHeight(fm.pos.x, fm.pos.z), water = plane.world.waterHeight(fm.pos.x, fm.pos.z);
    const wingAlpha = Math.min(...fm.surfaces.filter((s) => s.isWing).map((s) => s.stall - s.incidence));
    this.instruments.draw({
      hidden: !document.body.classList.contains('flying') || this.mode !== 'pro',
      crashed, ias: t.airspeed, gs: t.groundspeed, mach: t.mach, trimSpeed: fm.type.trimSpeed,
      vs: spn.vs, vs1: sp1.vs, vmd: sp1.vmd, nz: t.g, accel: this.accel, glider: fm.engine.kind === 'none',
      alt: fm.pos.y, agl: t.agl, terrain: Math.max(ground, water), overWater: water > ground, vsi: t.vs, airmass: t.airmass, onGround: t.onGround,
      pitch: t.pitch, bank: t.bank, aoa: t.aoa, slip: t.slip,
      alphaStall: wingAlpha, alphaLimit: fm.fcs.alphaMax, fbwActive: fm.fcs.law === 'NORMAL' && fm.fcs.active,
      maxG: fm.type.maxG, nzCmd: fm.fcs.nzCmd,
      vmax: Math.min(fm.structure.vne / Math.sqrt(Math.max(0.05, t.rho / 1.225)), (fm.type.mmo ?? 9) * t.airspeed / Math.max(0.01, t.mach)),
    });

    // flight-path marker in the 3D view
    if (!crashed && t.airspeed > 5 && camName !== 'Cinematic') {
      _p.copy(fm.vel).normalize().multiplyScalar(200).add(plane.renderPos).project(camera);
      const vis = _p.z < 1 && Math.abs(_p.x) < 1 && Math.abs(_p.y) < 1;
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
    if (this.mode !== 'pro') {
      const engineless = fm.engine.kind === 'none';
      let txt = '', kind = '';
      if (crashed) { txt = '哎呀！按 R 重新起飞'; kind = 'bad'; }
      else if (warnings.pullUp) { txt = '要撞上了！快拉起来（S）'; kind = 'bad'; }
      else if (warnings.overspeed) { txt = '太快了！飞机在抖，收油门、拉起来'; kind = 'bad'; }
      else if (warnings.overstress) { txt = '咯吱……机翼受不了了，松一点杆'; kind = 'warn'; }
      else if (warnings.stall) { txt = engineless ? '失速了！推一点杆（W），让它重新攒速度' : '失速了！推一点杆（W），加油门'; kind = 'warn'; }
      else if (!engineless && fm.fuel < 15 && !t.onGround) { txt = fm.fuel <= 0 ? '没油了，滑翔找地方降落' : '油快没了，去撞那些发光的球'; kind = 'warn'; }
      else if (performance.now() < this.hintUntil) txt = this.hintText;
      this.bubble(txt, kind);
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
      e.thr.style.width = `${Math.round(fm.controls.throttle * 100)}%`;
      e.thr.classList.toggle('ab', !!t.afterburner);
      this.$('tThrL').textContent = fm.engine.kind === 'human' ? `踏板 · 体力 ${Math.round(fm.fuel)}%` : '油门';
      e.thr.parentElement.parentElement.style.visibility = engineless ? 'hidden' : '';
      return;   // the instrument panels below are hidden: don't spend time on them
    }
    const $ = this.$, fcs = fm.fcs;
    const law = $('fLaw');
    const mode = fcs.recovering ? (fcs.rocking ? 'ROCKING' : 'RECOVERY') : fcs.law;
    law.textContent = mode;
    law.className = 'law ' + (fcs.recovering ? 'recovery' : fcs.law.toLowerCase());
    $('fDesc').textContent = LAW_TEXT[mode] + (fcs.groundMode ? '（地面：杆 → 俯仰姿态 θ）' : fcs.law !== 'DIRECT' && !fcs.active ? '（地面/低速：直通）' : '');
    $('fR').classList.toggle('on', fcs.recovering);
    const hasChute = !!fm.type.spinChute, cs = fm.chute.state, fp = $('fP');
    fp.style.display = $('fGkey').style.display = hasChute ? '' : 'none';
    fp.classList.toggle('on', cs === 'deployed');
    fp.textContent = cs === 'deployed' ? 'CHUTE ▼' : cs === 'torn' ? 'CHUTE ✕ torn' : cs === 'jettisoned' ? 'CHUTE —' : 'CHUTE';
    $('fA').classList.toggle('on', fcs.protect.alpha);
    $('fG').classList.toggle('on', fcs.protect.g);
    $('fB').classList.toggle('on', fcs.protect.bank);
    $('fC').classList.toggle('on', fcs.active);
    bar($('fSp'), fm.controls.pitch); bar($('fAp'), fm.act.pitch);
    bar($('fSr'), fm.controls.roll); bar($('fAr'), fm.act.roll);
    bar($('fSy'), fm.controls.yaw); bar($('fAy'), fm.act.yaw);

    $('aType').textContent = fm.type.name;
    const st = fm.stability;
    if (st) {
      const sm = $('aSm');
      sm.textContent = `${(st.margin * 100).toFixed(0)} cm · ${(st.marginMac * 100).toFixed(0)}%`;
      sm.className = st.margin < 0 ? 'bad' : st.marginMac < 0.05 ? 'warn' : 'ok';
      const sp = $('aSp');
      if (st.unstable) { $('aSpL').textContent = 'time to double 倍幅时间'; sp.textContent = `T₂ ${st.t2.toFixed(2)} s`; sp.className = 'bad'; }
      else if (st.zeta != null && st.roots[0].im !== 0) { $('aSpL').textContent = 'short period 短周期'; sp.textContent = `ζ ${st.zeta.toFixed(2)} · ωn ${st.wn.toFixed(1)}`; sp.className = st.zeta < 0.35 ? 'warn' : 'ok'; }
      else { $('aSpL').textContent = 'short period 短周期'; sp.textContent = 'overdamped 过阻尼'; sp.className = 'ok'; }
    }
    const ps = crashed ? 0 : t.ps;
    $('aPs').textContent = `${ps >= 0 ? '+' : ''}${ps.toFixed(1)} m/s`;
    $('aPs').className = ps >= 0 ? 'ok' : 'warn';
    const psBar = $('aPsBar');
    bar(psBar, ps / 25);
    psBar.style.background = ps >= 0 ? '#7dffb0' : '#ffc861';
    const sw = fm.structure.worst, ld = $('aLd');
    ld.textContent = `${Math.round(sw.r * 100)}% · ${sw.name || '—'}${fm.structure.mode === 'off' ? ' (损伤关)' : ''}`;
    ld.className = sw.r > 1 ? 'bad' : sw.r > 0.8 ? 'warn' : 'ok';
    const lb = $('aLdBar');
    lb.style.left = '0'; lb.style.width = `${Math.min(100, (sw.r / 1.5) * 100)}%`;
    lb.style.background = sw.r > 1 ? '#ff6b5b' : sw.r > 0.8 ? '#ffc861' : '#7dffb0';
    $('aFtR').style.display = fm.structure.mode === 'fatigue' ? '' : 'none';
    $('aFt').textContent = `${Math.round(fm.structure.maxFatigue * 100)}%`;
    $('aFt').className = fm.structure.maxFatigue > 0.6 ? 'bad' : fm.structure.maxFatigue > 0.3 ? 'warn' : 'ok';
    $('aM').textContent = `M ${t.mach.toFixed(2)} · ${t.rho.toFixed(2)} kg/m³`;
    $('aEps').textContent = `${(t.downwash * DEG).toFixed(1)}°`;
    $('aEngL').textContent = fm.engine.kind === 'jet' ? 'thrust · N1 推力' : fm.engine.kind === 'prop' ? 'thrust · rpm 推力' : 'thrust 推力';
    $('aEng').textContent = engineless ? '— glider 滑翔' : `${(t.thrust / 1000).toFixed(1)} kN · ${Math.round(fm.rpm)}${fm.engine.kind === 'jet' ? '%' : ''}${t.afterburner ? ' AB' : ''}`;
    const lost = Object.values(fm.parts).filter((p) => !p.attached && !crashed).map((p) => p.name);
    const eng = fm.parts.engine ? (fm.parts.engine.attached ? Math.round(100 * fm.parts.engine.health / fm.parts.engine.maxHealth) : 0) : 100;
    const bent = fm.surfaces.filter((s) => s.yield > 0 && fm.parts[s.part].attached).map((s) => `${s.name} bent ${(Math.abs(s.twist) * DEG).toFixed(1)}°`);
    const shot = fm.surfaces.filter((s) => s.loss > 0).map((s) => `${s.name} −${Math.round(s.loss * 100)}%`);
    $('aDmg').textContent = crashed ? '' : [eng < 100 ? `engine ${eng}%` : '', !engineless && fm.fuel <= 0 ? 'out of fuel — glide!' : '', ...lost.map((n) => `${n} ✕`), ...bent, ...shot].filter(Boolean).join(' · ');
    this.updateLab(fm);
  }

  updatePerf(s) {
    if (this.el.perf.hidden) return;
    this.el.perf.innerHTML = Object.entries(s).map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
  }
}
