import { renderPlaneCards, markSelected } from './planeCards.js';

/** Pause menu (Esc): resume · aircraft · settings · controls · respawn. Toy-layer styling. */
const TEMPLATE = /* html */ `
<div class="menu" id="menu" hidden role="dialog" aria-modal="true" aria-labelledby="mTitle">
  <div class="sheet">
    <section data-view="main">
      <h2 id="mTitle">暂停</h2>
      <div class="stack">
        <button class="btn primary" data-act="resume">继续飞</button>
        <button class="btn" data-go="aircraft">换飞机</button>
        <button class="btn" data-go="settings">设置</button>
        <button class="btn" data-go="controls">按键</button>
        <button class="btn quiet" data-act="respawn">重新起飞</button>
      </div>
      <p class="esc"><kbd>Esc</kbd> 继续</p>
    </section>

    <section data-view="aircraft">
      <h2>换飞机</h2>
      <div class="toycards small" id="mPlanes"></div>
      <div class="bar"><button class="btn quiet" data-back>返回</button></div>
    </section>

    <section data-view="settings">
      <h2>设置</h2>
      <div class="grid">
        <div class="grp"><h3>画面</h3>
          <div class="set"><label>画质</label><div class="seg" data-key="quality"><button data-v="low">低</button><button data-v="medium">中</button><button data-v="high">高</button></div></div>
          <div class="set"><label for="sFov">视野</label><input type="range" id="sFov" data-key="fov" min="50" max="76" step="1"><output data-for="fov"></output></div>
          <div class="set"><label for="sShake">镜头抖动</label><input type="checkbox" class="sw" id="sShake" data-key="shake"></div></div>
        <div class="grp"><h3>声音</h3>
          <div class="set"><label for="sMaster">总音量</label><input type="range" id="sMaster" data-key="master" min="0" max="1" step="0.05"><output data-for="master"></output></div>
          <div class="set"><label for="sMusic">音乐</label><input type="range" id="sMusic" data-key="music" min="0" max="1" step="0.05"><output data-for="music"></output></div>
          <div class="set"><label for="sSfx">音效</label><input type="range" id="sSfx" data-key="sfx" min="0" max="1" step="0.05"><output data-for="sfx"></output></div></div>
        <div class="grp"><h3>操作</h3>
          <div class="set"><label for="sInv">反转俯仰<small>打开后 W 抬头、S 低头</small></label><input type="checkbox" class="sw" id="sInv" data-key="invertPitch"></div>
          <div class="set"><label>结构损伤<small>过载会弯、会断；太快会颤振。嫌太脆就关掉</small></label><div class="seg" data-key="structure"><button data-v="off">关</button><button data-v="real">真实</button><button data-v="fatigue">+疲劳</button></div></div>
          <div class="set"><label for="sAel">气动弹性<small>机翼会弯会扭：反效、发散、真颤振。可以关</small></label><input type="checkbox" class="sw" id="sAel" data-key="aeroelastic"></div>
          <div class="set"><label for="sTurb">湍流<small>阵风推着飞机晃；山后和热气流里更强。可以关</small></label><input type="checkbox" class="sw" id="sTurb" data-key="turbulence"></div></div>
        <div class="grp"><h3>界面</h3>
          <div class="set"><label>语言 Language</label><div class="seg" data-key="lang"><button data-v="en" lang="en">English</button><button data-v="zh" lang="zh-CN">中文</button></div></div>
          <div class="set"><label>仪表</label><div class="seg" data-key="hud"><button data-v="simple">简单</button><button data-v="pro">完整仪表</button></div></div>
          <div class="set"><label for="sCards">知识卡<small>完整仪表下，遇到相关情况时讲原理</small></label><input type="checkbox" class="sw" id="sCards" data-key="cards"></div>
          <div class="set"><label>撞击痕迹<small>坑、犁沟和雪崩留在世界里，下次来还在</small></label><button class="btn small" data-act="smooth">抹平</button></div></div>
      </div>
      <div class="bar"><button class="btn quiet" data-reset>恢复默认</button><button class="btn" data-back>返回</button></div>
    </section>

    <section data-view="controls">
      <h2>按键</h2>
      <div class="keys2">
        <div><h3>飞行</h3>
          <p><kbd>S</kbd><kbd>W</kbd> 抬头 / 低头</p>
          <p><kbd>A</kbd><kbd>D</kbd> 左右滚转</p>
          <p><kbd>Q</kbd><kbd>E</kbd> 方向舵</p>
          <p><kbd>Shift</kbd><kbd>Z</kbd> 油门（或滚轮）</p>
          <p><kbd>B</kbd> 刹车</p></div>
        <div><h3>看看</h3>
          <p><kbd>C</kbd> 换镜头</p>
          <p>拖动鼠标 环顾</p>
          <p><kbd>T</kbd> 换季节</p>
          <p><kbd>X</kbd> 拉烟</p>
          <p><kbd>1</kbd>–<kbd>6</kbd> 换飞机</p></div>
        <div><h3>游戏</h3>
          <p><kbd>Esc</kbd> 暂停</p>
          <p><kbd>R</kbd> 重新起飞</p>
          <p><kbd>M</kbd> 静音</p>
          <p><kbd>Tab</kbd> 完整仪表</p></div>
        <div class="deep" id="mDeepKeys"><h3>仪表模式里</h3>
          <p><kbd>L</kbd> 飞控法则</p>
          <p><kbd>N</kbd> 世界地图（点一下飞过去）</p>
          <p><kbd>K</kbd> 稳定性实验室</p>
          <p><kbd>U</kbd> 飞控工作台（换风格、调参、幽灵机）</p>
          <p><kbd>空格</kbd> 按住：超控限制器 · <kbd>J</kbd> 配平（Boeing 风格）</p>
          <p>手柄：左杆俯仰/滚转，右杆方向舵，扳机油门，RB 超控</p>
          <p><kbd>V</kbd> 多功能显示器换页（机体 · 结构 · 飞控）</p>
          <p><kbd>F</kbd> 受力箭头</p>
          <p><kbd>G</kbd> 反尾旋伞 (X-29)</p>
          <p><kbd>P</kbd> 性能数据</p></div>
      </div>
      <div class="bar"><button class="btn" data-back>返回</button></div>
    </section>
  </div>
</div>`;

const pct = (v) => `${Math.round(v * 100)}`;

export class Menu {
  constructor(root, settings, { types, onRespawn, onAircraft, currentType, onSmooth }) {
    root.insertAdjacentHTML('beforeend', TEMPLATE);
    this.el = document.getElementById('menu');
    this.settings = settings;
    this.types = types;
    this.onAircraft = onAircraft;
    this.currentType = currentType;
    this.view = 'main';
    this.standalone = false;   // opened from the start screen: no "main" page to go back to
    this.onClose = null;

    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (e.target === this.el) { this.close(); return; }   // click outside the sheet
      if (!b) return;
      if (b.dataset.go) this.show(b.dataset.go);
      else if ('back' in b.dataset) this.standalone ? this.close() : this.show('main');
      else if ('reset' in b.dataset) settings.reset();
      else if (b.dataset.act === 'resume') this.close();
      else if (b.dataset.act === 'respawn') { this.close(); onRespawn(); }
      else if (b.dataset.act === 'smooth') onSmooth?.(b);
    });
    // settings widgets → settings
    this.el.querySelectorAll('.seg').forEach((seg) => seg.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (b) settings.set(seg.dataset.key, b.dataset.v);
    }));
    this.el.querySelectorAll('input[data-key]').forEach((inp) => inp.addEventListener('input', () => {
      settings.set(inp.dataset.key, inp.type === 'checkbox' ? inp.checked : Number(inp.value));
    }));
    // ... and back: keep widgets in sync with whatever changed the setting (Tab key, reset)
    settings.subscribe((k, v) => {
      this.el.querySelectorAll(`.seg[data-key="${k}"] button`).forEach((b) => b.classList.toggle('sel', b.dataset.v === v));
      const inp = this.el.querySelector(`input[data-key="${k}"]`);
      if (inp) {
        if (inp.type === 'checkbox') inp.checked = v;
        else { inp.value = v; inp.style.setProperty('--p', `${((v - inp.min) / (inp.max - inp.min)) * 100}%`); }
      }
      const out = this.el.querySelector(`output[data-for="${k}"]`);
      if (out) out.textContent = k === 'fov' ? `${v}°` : pct(v);
    });
    // keyboard inside the menu must not fly the aeroplane
    this.el.addEventListener('keydown', (e) => { if (e.code !== 'Escape') e.stopPropagation(); });
  }

  get isOpen() { return !this.el.hidden; }

  open(view = 'main', { standalone = false } = {}) {
    this.standalone = standalone;
    this.el.hidden = false;
    document.body.classList.add('menu-open');
    this.show(view);
  }

  show(view) {
    this.view = view;
    this.el.querySelectorAll('section').forEach((s) => { s.hidden = s.dataset.view !== view; });
    if (view === 'aircraft') {
      renderPlaneCards(this.el.querySelector('#mPlanes'), this.types, this.currentType(), this.settings, (id) => {
        this.onAircraft(id);
        markSelected(this.el.querySelector('#mPlanes'), id);
        this.close();
      });
    }
    this.el.querySelector('#mDeepKeys').hidden = !this.settings.get('discovered');
    // focus the first control so keyboard users land inside the dialog
    this.el.querySelector(`section[data-view="${view}"] button, section[data-view="${view}"] input`)?.focus({ preventScroll: true });
  }

  close() {
    if (this.el.hidden) return;
    this.el.hidden = true;
    document.body.classList.remove('menu-open');
    this.onClose?.();
  }
}
