/**
 * Keyboard / mouse / wheel → normalised flight inputs + discrete actions.
 * Uses KeyboardEvent.code so it works on any keyboard layout.
 */
const ACTIONS = {
  KeyC: 'camera', KeyR: 'respawn', KeyM: 'mute', KeyP: 'perf', KeyF: 'forces',
  KeyH: 'help', KeyT: 'season', KeyL: 'assist', KeyI: 'invert', Escape: 'menu', Tab: 'instruments', KeyX: 'smoke',
  Digit1: 'plane1', Digit2: 'plane2', Digit3: 'plane3', Digit4: 'plane4', Digit5: 'plane5', Digit6: 'plane6', Digit7: 'plane7', Digit8: 'plane8', Digit9: 'plane9', Digit0: 'plane10', KeyK: 'lab', KeyG: 'chute', KeyV: 'mfd', KeyN: 'map',
};

export class Input {
  constructor(target) {
    this.down = new Set();
    this.actions = [];
    this.wheel = 0;
    this.invert = false;
    this.onDrag = null;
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

  /** Writes into FlightModel.input. S/↓ = stick back = nose up (simulator convention). */
  apply(fmInput) {
    const pitch = this.axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']);
    fmInput.pitch = this.invert ? -pitch : pitch;
    fmInput.roll = this.axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']);
    fmInput.yaw = this.axis(['KeyQ'], ['KeyE']);
    let thr = this.axis(['KeyZ', 'ControlLeft', 'Minus'], ['ShiftLeft', 'ShiftRight', 'Equal']);
    if (this.wheel) { thr -= this.wheel * 2.5; this.wheel = 0; }
    fmInput.throttleDelta = thr;
    fmInput.brake = this.down.has('KeyB') || this.down.has('Space');
  }

  takeActions() { const a = this.actions; this.actions = []; return a; }
}
