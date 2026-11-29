import { PRESETS, presetDesign, makeDesign, summarize, encodeDesign, decodeDesign, diffDesign } from '../aircraft/fcsDesigns.js';
import { LAWS } from '../aircraft/FlightControl.js';
import { T, Tf, onLang, original } from '../i18n/index.js';

const DEG = 180 / Math.PI;
const pct = (v) => `${Math.round(v * 100)}%`;
const hard3 = [['hard', '硬'], ['soft', '软'], ['off', '关']];

/**
 * The parameters of each stage. [kind, path, label, …]:
 *   seg     options [[value, text]…]
 *   range   min, max, step, format, fallback (name of the fcs field a `null` resolves to)
 *   toggle
 * `when(d)` hides a row that means nothing in the current design.
 */
const STAGES = {
  shape: {
    name: '杆整形', hint: '计算机看到的不是你的手，是整形之后的杆量。键盘只有开和关，所以要把它"磨"成一根杆。',
    rows: [
      ['range', 'shape.smooth', '键盘跟手速度', 0.4, 3, 0.1, (v) => `×${v.toFixed(1)}`],
      ['range', 'shape.expo', '中心变柔 expo', 0, 0.9, 0.05, pct],
      ['range', 'shape.deadband', '死区', 0, 0.3, 0.01, pct],
    ],
  },
  command: {
    name: '杆的含义', hint: '同样拉一下杆，可以是要一个舵面角、一个角速度、一个过载，或者一个爬升角。这一格决定飞机"听懂"的是什么。',
    rows: [
      ['seg', 'pitch.mode', '俯仰', [['nz', '过载'], ['cstar', 'C*'], ['rate', '俯仰率'], ['gamma', '爬升角'], ['direct', '直连']]],
      ['seg', 'pitch.neutral', '松杆时', [['gamma', '保持航迹'], ['level', '只配平'], ['g1', '1 g']], (d) => d.pitch.mode === 'nz' || d.pitch.mode === 'cstar'],
      ['range', 'pitch.turnComp', '转弯自动带杆到', 0, 75, 1, (v) => `${v}°`, null, (d) => d.pitch.mode !== 'direct' && d.pitch.neutral !== 'g1'],
      ['range', 'pitch.speedStab', '速度稳定性 C*U', 0, 3, 0.1, (v) => (v ? v.toFixed(1) : '无'), null, (d) => d.pitch.mode === 'nz' || d.pitch.mode === 'cstar'],
      ['seg', 'roll.mode', '滚转', [['rate', '滚转率'], ['bank', '坡度'], ['direct', '直连']]],
      ['range', 'roll.pMax', '最大滚转率', 0.2, 6, 0.05, (v) => `${Math.round(v * DEG)}°/s`, 'pMax', (d) => d.roll.mode !== 'direct'],
      ['toggle', 'roll.hold', '松杆保持坡度', (d) => d.roll.mode === 'rate'],
      ['seg', 'yaw.mode', '方向舵', [['coord', '自动协调'], ['damper', '阻尼'], ['direct', '直连']]],
    ],
  },
  protect: {
    name: '保护', hint: '计算机拒绝做的事。硬 = 怎么拉都不让；软 = 杆拉到底不放，它就让你过去（后果自负）。',
    rows: [
      ['seg', 'protect.alpha', '迎角', hard3],
      ['range', 'protect.alphaMax', '迎角限制', 0.1, 0.7, 0.01, (v) => `${(v * DEG).toFixed(0)}°`, 'alphaMax', (d) => d.protect.alpha !== 'off'],
      ['seg', 'protect.g', '过载', hard3],
      ['range', 'protect.gPos', '正过载', 1.5, 12, 0.5, (v) => `${v.toFixed(1)} g`, 'gPos', (d) => d.protect.g !== 'off'],
      ['range', 'protect.gNeg', '负过载', -5, 0, 0.5, (v) => `${v.toFixed(1)} g`, 'gNeg', (d) => d.protect.g !== 'off'],
      ['toggle', 'protect.gTaper', '迎角越大过载越少', (d) => d.protect.g !== 'off'],
      ['toggle', 'protect.rollingG', '滚转时降过载限制', (d) => d.protect.g !== 'off'],
      ['seg', 'protect.bank', '坡度', hard3],
      ['range', 'protect.bankHard', '坡度硬限', 35, 120, 1, (v) => `${v}°`, null, (d) => d.protect.bank === 'hard'],
      ['toggle', 'protect.attitude', '俯仰姿态 +30° / −15°'],
      ['seg', 'protect.overspeed', '超速', hard3],
      ['toggle', 'protect.floor', '大迎角自动加满油门 α-floor'],
      ['toggle', 'protect.flare', '落地前要自己拉平'],
      ['seg', 'protect.departure', '失控时', [['recover', '自动改出'], ['degrade', '降级交还'], ['off', '不管']]],
      ['toggle', 'protect.override', '超控开关（按住空格）'],
    ],
  },
  inner: {
    name: '内环', hint: '把"要这么大的角速度"变成舵面。求逆：用飞机的模型直接算；PID：每个轴一个比例积分环，增益只在一个速度下是对的。',
    rows: [
      ['seg', 'inner.kind', '算法', [['ndi', '模型求逆'], ['pid', 'PID']]],
      ['model', null, '它信的模型', null, (d) => d.inner.kind === 'ndi'],
      ['toggle', 'inner.sched', '增益随动压调度', (d) => d.inner.kind === 'pid'],
      ['range', 'inner.ki', '积分', 0, 6, 0.1, (v) => v.toFixed(1), null, (d) => d.inner.kind === 'pid'],
      ['range', 'inner.kq', '俯仰带宽', 1, 14, 0.5, (v) => `${v.toFixed(1)} rad/s`, 'kq'],
      ['range', 'inner.kp', '滚转带宽', 1, 14, 0.5, (v) => `${v.toFixed(1)} rad/s`, 'kp'],
      ['range', 'inner.kr', '偏航带宽', 0.5, 8, 0.5, (v) => `${v.toFixed(1)} rad/s`, 'kr'],
    ],
  },
  plant: {
    name: '硬件', hint: '计算机和空气之间的硬件。把延迟拧到 150 ms 以上再去追一个目标：越修越晃，这就是驾驶员诱发振荡 (PIO)。',
    rows: [
      ['range', 'plant.delay', '计算延迟', 0, 0.4, 0.01, (v) => `${Math.round(v * 1000)} ms`],
      ['range', 'plant.rate', '舵机速度', 0.1, 1.5, 0.05, (v) => `×${v.toFixed(2)}`],
      ['toggle', 'plant.noise', '陀螺噪声'],
      ['toggle', 'plant.notch', '结构陷波滤波器'],
      ['seg', 'plant.fault', '故障', [['none', '无'], ['alpha', '迎角探头卡住'], ['pitot', '空速管结冰']]],
      ['toggle', 'plant.monitor', '双传感器比对（不一致就降级）', (d) => d.plant.fault !== 'none'],
    ],
  },
};
const ORDER = ['shape', 'command', 'protect', 'inner', 'plant'];
const MODELS = [['indi', '实测 INDI'], ['nominal', '出厂模型'], ['adaptive', '自适应'], ['oracle', '上帝视角']];
const LAW_ZH = { NORMAL: '计算机全权', SAS: '只加阻尼', DIRECT: '杆直连舵面' };
const get = (d, path) => { const [a, b] = path.split('.'); return d[a][b]; };

/**
 * The flight-control workbench: a panel docked beside the game (the game keeps running), built
 * around the signal chain. Click a stage to tune it; the bench underneath re-flies a test on a
 * clone of the aircraft every time something changes.
 */
export class FcsPanel {
  /**
   * @param cb { onDesign(design, presetId), onLaw(law), onModel(id), onGhost(presetId|null), onGhostSync(), onClose(), onBench() }
   */
  constructor(root, cb) {
    this.cb = cb;
    this.design = makeDesign();
    this.presetId = 'default';
    this.stage = 'command';
    this.custom = null;          // the player's own saved design
    this.el = document.createElement('aside');
    this.el.className = 'fcsw';
    this.el.hidden = true;
    this.el.setAttribute('aria-label', '飞控工作台');
    this.el.innerHTML = `
      <header><h2>飞控工作台</h2><span class="fcsw__for" data-for></span><button class="fcsw__x" data-close>关闭 <kbd>U</kbd></button></header>
      <div class="fcsw__laws" data-laws>${LAWS.map((l) => `<button data-law="${l}"><b>${l}</b><small>${LAW_ZH[l]}</small></button>`).join('')}</div>
      <p class="fcsw__warn" data-warn hidden></p>
      <h3>风格</h3>
      <div class="fcsw__chips" data-presets></div>
      <p class="fcsw__blurb" data-blurb></p>
      <button class="fcsw__more" data-more>展开调参 ▾</button>
      <div class="fcsw__adv" data-adv>
        <h3>信号链 <small>点一个环节来调它</small></h3>
        <div class="fcsw__chain" data-chain>${ORDER.map((k) => `<button data-stage="${k}"><b>${STAGES[k].name}</b><small data-sum="${k}"></small></button>`).join('<i>›</i>')}</div>
        <p class="fcsw__live" data-live></p>
        <p class="fcsw__hint" data-hint></p>
        <div class="fcsw__rows" data-rows></div>
        <h3>响应测试 <small data-benchfor></small></h3>
        <div class="fcsw__plots"><figure><canvas data-plot="pitch" width="360" height="150"></canvas><figcaption data-cap="pitch">俯仰</figcaption></figure><figure><canvas data-plot="roll" width="360" height="150"></canvas><figcaption data-cap="roll">滚转</figcaption></figure></div>
        <div class="fcsw__metrics" data-metrics></div>
        <ul class="fcsw__notes" data-notes></ul>
        <h3>幽灵机 <small>同一份杆量，另一套飞控，并排飞</small></h3>
        <div class="fcsw__ghost"><select data-ghost aria-label="幽灵机的飞控"><option value="">关</option>${PRESETS.map((p) => `<option value="${p.id}">${p.name}</option>`).join('')}</select><button data-sync>对齐</button><span data-sep></span></div>
        <div class="fcsw__foot"><button data-save>存为我的设计</button><button data-copy>复制代码</button><button data-paste>粘贴代码</button></div>
      </div>`;
    root.appendChild(this.el);
    const $ = (s) => this.el.querySelector(s);
    this.$ = $;
    this.el.addEventListener('click', (e) => this.onClick(e));
    this.el.addEventListener('input', (e) => this.onInput(e));
    this.el.addEventListener('change', (e) => { if (e.target.matches('[data-ghost]')) this.cb.onGhost?.(e.target.value || null); });
    // a slider that keeps keyboard focus would steal the arrow keys from the aeroplane
    this.el.addEventListener('pointerup', () => { const a = document.activeElement; if (a && this.el.contains(a) && a.tagName !== 'SELECT') a.blur(); });
    this.el.addEventListener('keydown', (e) => { if (e.code === 'Escape') { e.stopPropagation(); this.close(); } });
    this.renderPresets();
    this.setExpanded(false);
    // text assembled in code (the chain summary, the bench captions) is rebuilt when the language changes
    onLang(() => { if (!this.fcs) return; this.$('[data-live]').textContent = ''; this.refresh(); if (this._bench) this.showBench(this._bench); });
  }

  get isOpen() { return !this.el.hidden; }
  open() { this.el.hidden = false; document.body.classList.add('fcsw-open'); this.refresh(); this.cb.onBench?.(); }
  close() { if (this.el.hidden) return; this.el.hidden = true; document.body.classList.remove('fcsw-open'); this.cb.onClose?.(); }
  toggle() { if (this.isOpen) this.close(); else this.open(); }
  setExpanded(on) { this.expanded = on; this.el.classList.toggle('adv', on); this.$('[data-more]').textContent = on ? '收起调参 ▴' : '展开调参 ▾'; if (on) this.cb.onBench?.(); }

  /** Called by the game whenever the active design, law or aircraft changes. */
  sync({ design, presetId, law, model, fcs, typeName, custom, degraded, unstable }) {
    Object.assign(this, { design, presetId, law, model, fcs });
    if (custom !== undefined) this.custom = custom;
    this.typeName = typeName;
    this.degraded = degraded; this.unstable = unstable;
    if (this.isOpen) this.refresh();
  }

  refresh() {
    const d = this.design, $ = this.$;
    $('[data-for]').textContent = this.typeName ?? '';
    this.el.querySelectorAll('[data-law]').forEach((b) => b.classList.toggle('sel', b.dataset.law === this.law));
    const warn = $('[data-warn]');
    const msg = this.law !== 'NORMAL'
      ? (this.degraded ? Tf`飞控已降级（${this.degraded === 'sensor' ? '传感器不一致' : '飞出了包线'}）。下面的设计只在 NORMAL 下起作用，点 NORMAL 或按 L 回去。` : '下面的设计只在 NORMAL 下起作用。')
      : this.unstable && d.inner.kind === 'pid' ? '这架飞机是静不稳定的：没有模型的 PID 内环压不住它的抬头趋势，限制会被冲过去。换成"模型求逆"对比一下。' : '';
    warn.hidden = !msg; warn.textContent = msg;
    this.renderPresets();
    const p = PRESETS.find((x) => x.id === this.presetId);
    $('[data-blurb]').textContent = p ? p.blurb : '你自己的设计。每一项都能在下面改；"复制代码"可以发给别人。';
    const sum = summarize(d);
    for (const k of ORDER) this.el.querySelector(`[data-sum="${k}"]`).textContent = sum[k];
    this.el.querySelectorAll('[data-stage]').forEach((b) => b.classList.toggle('sel', b.dataset.stage === this.stage));
    $('[data-hint]').textContent = STAGES[this.stage].hint;
    this.renderRows();
  }

  renderPresets() {
    const box = this.$('[data-presets]');
    const items = [...PRESETS.map((p) => [p.id, p.name, p.tag]), ['custom', '我的设计', this.custom ? '已保存' : '改任何一项就是它']];
    box.innerHTML = items.map(([id, name, tag]) => `<button data-preset="${id}" class="${id === this.presetId ? 'sel' : ''}"><b>${name}</b><small>${tag}</small></button>`).join('');
  }

  renderRows() {
    const d = this.design, box = this.$('[data-rows]');
    box.innerHTML = '';
    for (const row of STAGES[this.stage].rows) {
      const [kind, path, label] = row;
      const when = row[kind === 'range' ? 8 : kind === 'toggle' ? 3 : 4];
      if (when && !when(d)) continue;
      const r = document.createElement('div');
      r.className = 'fcsw__row';
      if (kind === 'seg') {
        const v = get(d, path);
        r.innerHTML = `<label>${label}</label><div class="fcsw__seg">${row[3].map(([val, txt]) => `<button data-set="${path}" data-val="${val}" class="${val === v ? 'sel' : ''}">${txt}</button>`).join('')}</div>`;
      } else if (kind === 'model') {
        r.innerHTML = `<label>${label}</label><div class="fcsw__seg">${MODELS.map(([val, txt]) => `<button data-model="${val}" class="${val === this.model ? 'sel' : ''}">${txt}</button>`).join('')}</div>`;
      } else if (kind === 'toggle') {
        r.innerHTML = `<label>${label}</label><button class="fcsw__tog ${get(d, path) ? 'on' : ''}" data-tog="${path}" role="switch" aria-checked="${!!get(d, path)}"><i></i></button>`;
      } else {
        const [, , , min, max, step, fmt, fb] = row;
        const raw = get(d, path), own = raw === null;
        const v = own ? (this.fcs?.[fb] ?? this.fcs?.gains?.[fb] ?? min) : raw;
        r.innerHTML = `<label>${label}</label><input type="range" min="${min}" max="${max}" step="${step}" value="${Math.min(max, Math.max(min, v))}" data-range="${path}" aria-label="${label}"><output>${fmt(v)}${own ? '<em>本机</em>' : ''}</output>${fb && !own ? `<button class="fcsw__own" data-own="${path}" title="用这架飞机自己的值">↺</button>` : ''}`;
        r.dataset.fmt = STAGES[this.stage].rows.indexOf(row);
      }
      box.appendChild(r);
    }
  }

  // ---------------------------------------------------------------- editing
  edit(path, value) {
    const [a, b] = path.split('.');
    const next = makeDesign(this.design, { [a]: { [b]: value } });
    if (value === null) next[a][b] = null;
    this.cb.onDesign?.(next, 'custom');
  }

  onInput(e) {
    const t = e.target;
    if (!t.matches('[data-range]')) return;
    const row = STAGES[this.stage].rows[Number(t.closest('.fcsw__row').dataset.fmt)];
    t.nextElementSibling.textContent = row[6](Number(t.value));
    clearTimeout(this._deb);
    this._deb = setTimeout(() => this.edit(t.dataset.range, Number(t.value)), 60);
  }

  onClick(e) {
    const t = e.target.closest('button');
    if (!t) return;
    const ds = t.dataset;
    if ('close' in ds) this.close();
    else if (ds.law) this.cb.onLaw?.(ds.law);
    else if (ds.preset) {
      if (ds.preset === 'custom') { if (this.custom) this.cb.onDesign?.(this.custom, 'custom'); else this.setExpanded(true); } else this.cb.onDesign?.(presetDesign(ds.preset), ds.preset);
    } else if ('more' in ds) this.setExpanded(!this.expanded);
    else if (ds.stage) { this.stage = ds.stage; this.refresh(); }
    else if (ds.set) this.edit(ds.set, ds.val);
    else if (ds.model) this.cb.onModel?.(ds.model);
    else if (ds.tog) this.edit(ds.tog, !get(this.design, ds.tog));
    else if (ds.own) this.edit(ds.own, null);
    else if ('sync' in ds) this.cb.onGhostSync?.();
    else if ('save' in ds) { this.custom = makeDesign(this.design); this.cb.onSave?.(this.custom); this.flash(t, '已保存'); }
    else if ('copy' in ds) {
      const code = encodeDesign(this.design);
      (navigator.clipboard?.writeText(code) ?? Promise.reject()).then(() => this.flash(t, '已复制'), () => { window.prompt(T('复制这段代码'), code); });
    } else if ('paste' in ds) {
      const code = window.prompt(T('粘贴一段飞控代码（FCS1.…）'));
      if (code == null) return;
      const d = decodeDesign(code);
      if (d) this.cb.onDesign?.(d, 'custom'); else this.flash(t, '不是有效的代码');
    }
  }

  flash(btn, text) { const old = original(btn); btn.textContent = text; setTimeout(() => { btn.textContent = old; }, 1300); }

  // ---------------------------------------------------------------- live readouts (≈10 Hz)
  tick(fm, ghostSep) {
    if (!this.isOpen) return;
    const f = fm.fcs, pr = f.protect, t = fm.telemetry, c = fm.controls;
    const lit = { protect: pr.alpha || pr.g || pr.bank || pr.att || pr.spd || pr.floor, plant: Math.max(Math.abs(fm.cmd.pitch), Math.abs(fm.cmd.roll)) > 0.98 };
    this.el.querySelectorAll('[data-stage]').forEach((b) => { b.classList.toggle('lit', !!lit[b.dataset.stage]); b.classList.toggle('ovr', b.dataset.stage === 'protect' && pr.ovr); });
    const names = [pr.ovr && '超控中', pr.alpha && '迎角', pr.g && '过载', pr.bank && '坡度', pr.att && '姿态', pr.spd && '超速', pr.floor && 'α-floor'].filter(Boolean).map(T);
    this.$('[data-live]').textContent = f.active
      ? Tf`杆 ${c.pitch >= 0 ? '+' : ''}${c.pitch.toFixed(2)} → 要 ${f.nzCmd.toFixed(1)} g → 实际 ${t.g.toFixed(1)} g → 舵面 ${fm.act.pitch >= 0 ? '+' : ''}${fm.act.pitch.toFixed(2)}${names.length ? ' · ' + names.join(' ') : ''}${f.vTrim && this.design.pitch.speedStab ? Tf` · 配平 ${Math.round(f.vTrim * 3.6)} km/h (J)` : ''}`
      : Tf`杆直连舵面（${fm.telemetry.onGround ? '在地面' : f.law === 'DIRECT' ? 'DIRECT' : '速度太低'}）`;
    this.$('[data-sep]').textContent = ghostSep != null ? Tf`相距 ${ghostSep < 1000 ? Math.round(ghostSep) + ' m' : (ghostSep / 1000).toFixed(1) + ' km'}` : '';
  }

  setGhost(id) { this.$('[data-ghost]').value = id ?? ''; }

  // ---------------------------------------------------------------- bench
  benchBusy(speed) { this.$('[data-benchfor]').textContent = Tf`克隆机 · ${Math.round(speed * 3.6)} km/h · 测试中…`; }

  showBench(b) {
    const $ = this.$;
    this._bench = b;
    $('[data-benchfor]').textContent = Tf`克隆机 · ${Math.round((b.speed ?? 0) * 3.6)} km/h · 不影响你正在飞的这架`;
    this.plot($('[data-plot="pitch"]'), b.pitch);
    this.plot($('[data-plot="roll"]'), b.roll);
    $('[data-cap="pitch"]').textContent = Tf`俯仰：半杆拉 2.2 秒（${b.pitch.unit}）`;
    $('[data-cap="roll"]').textContent = Tf`滚转：半杆压 1.4 秒（${b.roll.unit}）`;
    const m = b.m, lv = b.levels ?? {};
    const chip = (label, val, level) => `<span class="lv${level ?? 0}"><small>${label}</small><b>${val}</b></span>`;
    const num = (v, f) => (v === v && v != null ? f(v) : '—');
    const grade = b.unstable ? '不稳定' : b.level >= 1 && b.level <= 3 ? Tf`${b.level} 级` : '很差';
    $('[data-metrics]').innerHTML = b.pitch.y.length < 60 ? chip('结果', '发散', 4)
      : chip('延迟', num(m.delay, (v) => `${Math.round(v * 1000)} ms`), lv.delay) + chip('阻尼 ζ', num(m.zeta, (v) => v.toFixed(2)), lv.zeta)
        + chip('CAP', num(m.cap, (v) => v.toFixed(2)), lv.cap) + chip('滚转 τ', num(m.tauRoll, (v) => `${v.toFixed(2)} s`), lv.roll)
        + chip('操纵品质', grade, b.unstable ? 4 : b.level);
    $('[data-notes]').innerHTML = b.notes.map((n) => `<li>${n}</li>`).join('');
  }

  plot(cv, s) {
    const g = cv.getContext('2d'), W = cv.width, H = cv.height, pad = 8;
    g.clearRect(0, 0, W, H);
    const n = s.y.length;
    if (!n) return;
    let lo = 0, hi = 0;
    for (let i = 0; i < n; i++) { lo = Math.min(lo, s.y[i], s.c[i]); hi = Math.max(hi, s.y[i], s.c[i]); }
    const span = Math.max(hi - lo, 1e-3), tMax = s.t[n - 1] || 1;
    const X = (t) => pad + (t / tMax) * (W - 2 * pad), Y = (v) => H - pad - ((v - lo + 0.08 * span) / (1.16 * span)) * (H - 2 * pad);
    g.lineWidth = 1; g.strokeStyle = 'rgba(255,255,255,.18)';
    g.beginPath(); g.moveTo(pad, Y(0)); g.lineTo(W - pad, Y(0)); g.stroke();
    const line = (arr, style, dash, w) => { g.strokeStyle = style; g.setLineDash(dash); g.lineWidth = w; g.beginPath(); for (let i = 0; i < n; i += 2) { const x = X(s.t[i]), y = Y(arr[i]); if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); };
    line(s.c, 'rgba(255,200,97,.9)', [5, 4], 1.5);        // what was asked for
    line(s.y, '#7fe3ff', [], 2.2);                         // what the aeroplane did
    g.setLineDash([]);
    g.fillStyle = 'rgba(255,255,255,.6)'; g.font = '11px IBM Plex Mono, monospace';
    g.fillText(`${hi.toFixed(Math.abs(hi) < 10 ? 1 : 0)}`, pad + 2, Y(hi) + 11);
  }
}

export { diffDesign };
