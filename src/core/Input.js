/**
 * Keyboard / mouse / wheel / gamepad / touch → normalised flight inputs + discrete actions.
 * Uses KeyboardEvent.code so it works on any keyboard layout.
 */
const ACTIONS = {
  KeyC: 'camera', KeyR: 'respawn', KeyM: 'mute', KeyP: 'perf', KeyF: 'forces',
  KeyH: 'help', KeyT: 'season', KeyL: 'assist', KeyI: 'invert', Escape: 'menu', Tab: 'instruments', KeyX: 'smoke',
  Digit1: 'plane1', Digit2: 'plane2', Digit3: 'plane3', Digit4: 'plane4', Digit5: 'plane5', Digit6: 'plane6', Digit7: 'plane7', Digit8: 'plane8', Digit9: 'plane9', Digit0: 'plane10', KeyK: 'lab', KeyG: 'chute', KeyV: 'mfd', KeyN: 'map', KeyU: 'bench', KeyJ: 'trim',
};
// Standard-mapping gamepad buttons → the same actions (edge-triggered)
const PAD_ACTIONS = { 0: 'respawn', 3: 'camera', 4: 'trim', 8: 'instruments', 9: 'menu', 12: 'bench', 13: 'map' };
const dz = (v, d = 0.12) => (Math.abs(v) < d ? 0 : (Math.sign(v) * (Math.abs(v) - d)) / (1 - d));

export class Input {
  constructor(target) {
    this.down = new Set();
    this.actions = [];
    this.wheel = 0;
    this.invert = false;
    this.onDrag = null;
    /** Written by the on-screen sticks (ui/Touch.js). throttle: null = leave the throttle alone. */
    this.touch = { pitch: 0, roll: 0, yaw: 0, throttle: null, override: false, active: false };
    this.pad = { pitch: 0, roll: 0, yaw: 0, thr: 0, override: false, brake: false, on: false };
    this._padBtn = [];
    const block = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);
    window.addEventListener('keydown', (e) => {
      if (block.has(e.code)) e.preventDefault();
      // Tab is the instruments key while flying; inside a dialog it keeps moving focus.
      if (e.code === 'Tab') { if (document.body.classList.contains('menu-open') || !document.body.classList.contains('flying')) return; e.preventDefault(); }
      if (!e.repeat && ACTIONS[e.code]) this.actions.push(ACTIONS[e.code]);
      this.down.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
    window.addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });

    let last = null;
    target.addEventListener('pointerdown', (e) => { last = [e.clientX, e.clientY]; this.dragging = true; target.setPointerCapture?.(e.pointerId); });
    target.addEventListener('pointermove', (e) => {
      if (!last) return;
      this.onDrag?.(e.clientX - last[0], e.clientY - last[1]);
      last = [e.clientX, e.clientY];
    });
    const end = () => { last = null; this.dragging = false; };
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  }

  axis(neg, pos) {
    let v = 0;
    for (const k of neg) if (this.down.has(k)) v -= 1;
    for (const k of pos) if (this.down.has(k)) v += 1;
    return Math.max(-1, Math.min(1, v));
  }

  /**
   * Gamepad (standard mapping): left stick = pitch/roll, right stick X = rudder, triggers = throttle
   * down/up, RB held = limiter override, B = brake; A restart, Y camera, LB trim, Start menu.
   */
  pollPad() {
    const p = this.pad;
    p.pitch = p.roll = p.yaw = p.thr = 0; p.override = p.brake = p.on = false;
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    for (const g of pads) {
      if (!g || !g.connected || g.axes.length < 2) continue;
      p.on = true;
      p.roll = dz(g.axes[0]); p.pitch = dz(g.axes[1]); p.yaw = dz(g.axes[2] ?? 0);
      const b = (i) => g.buttons[i]?.value ?? 0;
      p.thr = b(7) - b(6); p.override = b(5) > 0.5; p.brake = b(1) > 0.5;
      for (const [i, act] of Object.entries(PAD_ACTIONS)) {
        const now = b(Number(i)) > 0.5;
        if (now && !this._padBtn[i]) this.actions.push(act);
        this._padBtn[i] = now;
      }
      break;
    }
    return p;
  }

  /** Writes into FlightModel.input. S/↓ = stick back = nose up (simulator convention). */
  apply(fmInput) {
    const p = this.pad, t = this.touch, c1 = (v) => Math.max(-1, Math.min(1, v));
    const kp = this.axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']), kr = this.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    const pitch = c1(kp + p.pitch + t.pitch);
    fmInput.pitch = this.invert ? -pitch : pitch;
    fmInput.roll = c1(kr + p.roll + t.roll);
    fmInput.yaw = c1(this.axis(['KeyQ'], ['KeyE']) + p.yaw + t.yaw);
    // an analogue stick is already a stick: no keyboard ramp on top of it
    fmInput.analog = !kp && !kr && (Math.abs(p.pitch) + Math.abs(p.roll) + Math.abs(t.pitch) + Math.abs(t.roll) > 0);
    let thr = this.axis(['KeyZ', 'ControlLeft', 'Minus'], ['ShiftLeft', 'ShiftRight', 'Equal']) + p.thr;
    if (this.wheel) { thr -= this.wheel * 2.5; this.wheel = 0; }
    if (thr) t.throttle = null;
    fmInput.throttleDelta = thr;
    fmInput.throttleSet = t.throttle;
    fmInput.brake = this.down.has('KeyB') || this.down.has('Space') || p.brake;
    fmInput.override = this.down.has('Space') || this.down.has('KeyO') || p.override || t.override;
  }

  takeActions() { const a = this.actions; this.actions = []; return a; }
}
