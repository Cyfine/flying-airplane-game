/**
 * On-screen sticks for touch screens.
 *   right pad  pitch + roll, springs back to centre (pull down = stick back = nose up)
 *   left pad   throttle up/down (stays where you leave it) + rudder left/right (springs back)
 *   buttons    重来 · 视角 · 超控 (hold)
 * Writes into Input.touch; Input merges it with keyboard and gamepad.
 */
export class TouchControls {
  static wanted() {
    try { if (new URLSearchParams(location.search).has('touch')) return true; } catch { /* no location */ }
    return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  }

  constructor(root, input) {
    this.t = input.touch;
    this.input = input;
    const el = this.el = document.createElement('div');
    el.className = 'tch';
    el.innerHTML = `
      <div class="tch__pad tch__l" data-pad="l" aria-label="油门和方向舵"><i class="tch__fill"></i><b></b><small>油门 ↕ · 舵 ↔</small></div>
      <div class="tch__btns"><button data-act="respawn">重来</button><button data-act="camera">视角</button><button data-hold="override">超控</button></div>
      <div class="tch__pad tch__r" data-pad="r" aria-label="驾驶杆"><b></b><small>杆</small></div>`;
    root.appendChild(el);
    document.body.classList.add('touch');
    this.l = el.querySelector('.tch__l'); this.r = el.querySelector('.tch__r');
    this.bind(this.r, (x, y) => { this.t.roll = x; this.t.pitch = y; this.t.active = true; this.knob(this.r, x, y); }, () => { this.t.roll = this.t.pitch = 0; this.knob(this.r, 0, 0); });
    this.bind(this.l, (x, y) => { this.t.yaw = Math.abs(x) > 0.25 ? x : 0; this.t.throttle = Math.min(1, Math.max(0, 0.5 - y * 0.5)); this.t.active = true; this.dragL = true; }, () => { this.t.yaw = 0; this.dragL = false; });
    for (const b of el.querySelectorAll('[data-act]')) b.addEventListener('click', (e) => { e.stopPropagation(); input.actions.push(b.dataset.act); });
    const hold = el.querySelector('[data-hold]');
    const set = (on) => (e) => { e.preventDefault(); this.t.override = on; hold.classList.toggle('on', on); };
    hold.addEventListener('pointerdown', set(true)); hold.addEventListener('pointerup', set(false)); hold.addEventListener('pointercancel', set(false)); hold.addEventListener('pointerleave', set(false));
  }

  /** move(x, y) gets the pointer in −1…1 relative to the pad centre (clamped to the unit square). */
  bind(pad, move, end) {
    let id = null;
    const at = (e) => {
      const r = pad.getBoundingClientRect(), h = r.width / 2 - 22;
      move(Math.max(-1, Math.min(1, (e.clientX - r.left - r.width / 2) / h)), Math.max(-1, Math.min(1, (e.clientY - r.top - r.height / 2) / h)));
    };
    pad.addEventListener('pointerdown', (e) => { e.preventDefault(); id = e.pointerId; try { pad.setPointerCapture?.(id); } catch { /* synthetic pointer */ } pad.classList.add('on'); at(e); });
    pad.addEventListener('pointermove', (e) => { if (e.pointerId === id) at(e); });
    const up = (e) => { if (e.pointerId !== id) return; id = null; pad.classList.remove('on'); end(); };
    pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
  }

  knob(pad, x, y) { const h = pad.clientWidth / 2 - 22; pad.querySelector('b').style.transform = `translate(${x * h}px, ${y * h}px)`; }

  /** Keep the throttle knob where the engine actually is (keyboard and α-floor move it too). */
  update(throttle) {
    if (!this.dragL && this.t.throttle != null && Math.abs(this.t.throttle - throttle) > 0.02) this.t.throttle = null;
    this.l.querySelector('.tch__fill').style.height = `${throttle * 100}%`;
    this.knob(this.l, this.t.yaw, 1 - 2 * throttle);
  }
}
