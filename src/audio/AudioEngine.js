/**
 * All sound effects are synthesised with Web Audio — zero sample files except the
 * season music, which is streamed (HTMLAudioElement) instead of being
 * fully decoded to PCM like before (~100 MB RAM saved per track).
 */
export class AudioEngine {
  constructor(musicBase = 'music/') {
    this.musicBase = musicBase;
    this.ctx = null;
    this.muted = false;
    this.levels = { master: 0.8, music: 0.4, sfx: 1 };
    this.tracks = {};
    this.current = null;
  }

  /** Must be called from a user gesture. */
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.levels.master;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.gain.value = this.paused ? 0 : this.levels.sfx; this.sfx.connect(this.master);

    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = 0.98 * b + 0.02 * w; d[i] = w * 0.5 + b * 4; }

    // Engine: two detuned saws + a sub, through a throttle-tracking low-pass.
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.Q.value = 3;
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    this.osc = [['sawtooth', 1], ['sawtooth', 1.007], ['square', 0.5]].map(([type, mul]) => {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = 40;
      const g = ctx.createGain(); g.gain.value = type === 'square' ? 0.35 : 0.5;
      o.connect(g).connect(this.engFilter); o.start(); return { o, mul };
    });
    // amplitude "chug" at firing frequency
    this.chug = ctx.createOscillator(); this.chug.frequency.value = 20;
    const chugDepth = ctx.createGain(); chugDepth.gain.value = 0.25;
    this.chug.connect(chugDepth).connect(this.engGain.gain); this.chug.start();
    this.engFilter.connect(this.engGain).connect(this.sfx);

    // Wind: looped noise through a band-pass that opens with airspeed.
    const wind = ctx.createBufferSource(); wind.buffer = this.noise; wind.loop = true;
    this.windFilter = ctx.createBiquadFilter(); this.windFilter.type = 'bandpass'; this.windFilter.Q.value = 0.7;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.sfx); wind.start();

    // Jet: turbine whine + broadband roar + afterburner rumble
    const roar = ctx.createBufferSource(); roar.buffer = this.noise; roar.loop = true;
    this.jetFilter = ctx.createBiquadFilter(); this.jetFilter.type = 'bandpass'; this.jetFilter.Q.value = 0.5;
    this.jetGain = ctx.createGain(); this.jetGain.gain.value = 0;
    roar.connect(this.jetFilter).connect(this.jetGain).connect(this.sfx); roar.start();
    const rumble = ctx.createBufferSource(); rumble.buffer = this.noise; rumble.loop = true; rumble.playbackRate.value = 0.5;
    this.abFilter = ctx.createBiquadFilter(); this.abFilter.type = 'lowpass'; this.abFilter.frequency.value = 260;
    this.abGain = ctx.createGain(); this.abGain.gain.value = 0;
    rumble.connect(this.abFilter).connect(this.abGain).connect(this.sfx); rumble.start();
    this.whine = ctx.createOscillator(); this.whine.type = 'sine'; this.whine.frequency.value = 900;
    this.whineGain = ctx.createGain(); this.whineGain.gain.value = 0;
    this.whine.connect(this.whineGain).connect(this.sfx); this.whine.start();

    // Variometer: the glider pilot's beeping climb indicator
    this.vario = ctx.createOscillator(); this.vario.type = 'sine'; this.vario.frequency.value = 600;
    this.varioGain = ctx.createGain(); this.varioGain.gain.value = 0;
    this.vario.connect(this.varioGain).connect(this.sfx); this.vario.start();

    // Warnings
    this.horn = ctx.createOscillator(); this.horn.type = 'square'; this.horn.frequency.value = 520;
    this.hornGain = ctx.createGain(); this.hornGain.gain.value = 0;
    this.horn.connect(this.hornGain).connect(this.sfx); this.horn.start();
    this.gpws = ctx.createOscillator(); this.gpws.type = 'triangle'; this.gpws.frequency.value = 880;
    this.gpwsGain = ctx.createGain(); this.gpwsGain.gain.value = 0;
    this.gpws.connect(this.gpwsGain).connect(this.sfx); this.gpws.start();
  }

  /** Bus levels 0..1 (settings menu). Safe before init(): applied when the context starts. */
  setVolumes(levels) {
    Object.assign(this.levels, levels);
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.levels.master, t, 0.05);
    this.sfx.gain.setTargetAtTime(this.paused ? 0 : this.levels.sfx, t, 0.05);
    this.applyMusic(0);
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : this.levels.master, this.ctx.currentTime, 0.05);
    for (const t of Object.values(this.tracks)) t.muted = m;
  }

  update(fm, crashed, warnings, time, varioRate = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, tm = fm.telemetry;
    const kind = fm.engine.kind;
    const jet = kind === 'jet' && !crashed && fm.engineAlive;
    const spool = jet ? fm.spool : 0;
    this.jetFilter.frequency.setTargetAtTime(250 + spool * 1800, t, 0.2);
    this.jetGain.gain.setTargetAtTime(jet ? 0.05 + spool * 0.25 : 0, t, 0.2);
    this.whine.frequency.setTargetAtTime(700 + spool * 2600, t, 0.3);
    this.whineGain.gain.setTargetAtTime(jet ? 0.012 + spool * 0.02 : 0, t, 0.2);
    this.abGain.gain.setTargetAtTime(jet && tm.afterburner ? 0.55 : 0, t, 0.15);

    // vario: beep rate and pitch rise with climb; low drone in strong sink
    if (varioRate != null && !crashed) {
      const climb = varioRate;
      if (climb > 0.2) {
        const rate = 1.6 + climb * 1.4;
        const on = (time * rate) % 1 < 0.55;
        this.vario.frequency.setTargetAtTime(520 + climb * 140, t, 0.02);
        this.varioGain.gain.setTargetAtTime(on ? 0.06 : 0, t, 0.008);
      } else if (climb < -2.2) {
        this.vario.frequency.setTargetAtTime(260, t, 0.05);
        this.varioGain.gain.setTargetAtTime(0.025, t, 0.05);
      } else this.varioGain.gain.setTargetAtTime(0, t, 0.03);
    } else this.varioGain.gain.setTargetAtTime(0, t, 0.03);

    const rpm = crashed || kind !== 'prop' ? 0 : fm.rpm;
    const running = !crashed && kind === 'prop' && fm.engineRunning;
    const base = 18 + rpm / 60 * 1.1;
    for (const { o, mul } of this.osc) o.frequency.setTargetAtTime(base * mul, t, 0.08);
    this.chug.frequency.setTargetAtTime(Math.max(4, rpm / 60 * 1.5), t, 0.1);
    this.engFilter.frequency.setTargetAtTime(200 + rpm * 0.55, t, 0.1);
    this.engGain.gain.setTargetAtTime(running ? 0.05 + fm.controls.throttle * 0.11 : (crashed || kind !== 'prop' ? 0 : 0.015), t, 0.15);
    const v = crashed ? 0 : tm.airspeed;
    this.windFilter.frequency.setTargetAtTime(300 + v * 14, t, 0.2);
    this.windGain.gain.setTargetAtTime(Math.min(0.5, (v / 90) ** 2 * 0.45), t, 0.2);
    const pulse = Math.sin(time * 18) > 0 ? 1 : 0;
    this.hornGain.gain.setTargetAtTime(warnings.stall ? 0.05 * pulse : 0, t, 0.01);
    const gp = Math.sin(time * 9) > 0.2 ? 1 : 0;
    this.gpws.frequency.setTargetAtTime(gp ? 880 : 660, t, 0.005);
    this.gpwsGain.gain.setTargetAtTime(warnings.pullUp ? 0.06 : 0, t, 0.01);
  }

  /** One-shot noise burst through an envelope and a sweeping filter. */
  burst({ dur = 1, gain = 0.5, f0 = 3000, f1 = 200, type = 'lowpass', q = 0.7, delay = 0 }) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay;
    const src = c.createBufferSource(); src.buffer = this.noise;
    src.playbackRate.value = 0.6 + Math.random() * 0.5;
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.sfx);
    src.start(t, Math.random()); src.stop(t + dur + 0.1);
  }

  tone(freq, dur, gain = 0.15, type = 'sine', delay = 0, slide = 1) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + delay;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.sfx); o.start(t); o.stop(t + dur + 0.05);
  }

  explosion(s = 1) {
    this.burst({ dur: 2.8, gain: 0.9 * s, f0: 4000, f1: 60 });
    this.burst({ dur: 1.2, gain: 0.5 * s, f0: 900, f1: 80, delay: 0.05 });
    this.tone(55, 1.4, 0.7 * s, 'sine', 0, 0.5);
    this.burst({ dur: 1.5, gain: 0.25 * s, f0: 1200, f1: 300, type: 'bandpass', q: 2, delay: 0.5 });
  }
  splash(s = 1) { this.burst({ dur: 0.9 + s, gain: 0.45 * s, f0: 5000, f1: 500, type: 'highpass' }); }
  thud(s = 1) { this.tone(70, 0.25, 0.4 * s, 'sine', 0, 0.6); this.burst({ dur: 0.2, gain: 0.25 * s, f0: 800, f1: 100 }); }
  crunch() { this.burst({ dur: 0.45, gain: 0.5, f0: 2500, f1: 300, type: 'bandpass', q: 1.2 }); this.burst({ dur: 0.25, gain: 0.35, f0: 6000, f1: 1500, type: 'highpass', delay: 0.05 }); }
  /** Metal under stress: a resonant groan, louder near ultimate load. */
  creak(s = 1) {
    this.burst({ dur: 0.35, gain: 0.22 * s, f0: 240 + Math.random() * 120, f1: 90, type: 'bandpass', q: 9 });
    this.tone(55 + Math.random() * 20, 0.25, 0.05 * s, 'sawtooth', 0, 0.4);
  }

  /** Flutter: a hard buzz at the oscillation frequency. */
  buzz(s = 1) { this.tone(28 + s * 14, 0.18, 0.12 * Math.min(1, s), 'square', 0, 0.2); }

  chime() { [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.35, 0.09, 'sine', i * 0.06)); }

  /**
   * Crossfade to a season track (streamed). Music is plain <audio> with element.volume, NOT routed
   * through Web Audio: WebKit can bypass a MediaElementSource graph and play the element directly,
   * which made the music slider do nothing there. element.volume works everywhere on desktop.
   */
  playMusic(name) {
    if (!this.ctx) return;   // wait for the user gesture that created the context
    if (this.current === name) return;
    let el = this.tracks[name];
    if (!el) {
      el = new Audio(`${this.musicBase}${name}.mp3`);
      el.loop = true;
      el.preload = 'auto';
      el.volume = 0;
      el._fade = 0;
      this.tracks[name] = el;
    }
    for (const t of Object.values(this.tracks)) t._target = t === el ? 1 : 0;
    el.muted = this.muted;
    el.currentTime = 0;
    el.play().catch(() => {});
    this.current = name;
    this._fader ??= setInterval(() => {
      const now = performance.now();
      this.applyMusic(Math.min(0.5, (now - (this._fadeT ?? now)) / 1000));   // real elapsed time: timers stall when frames are slow
      this._fadeT = now;
    }, 50);
  }

  /** Per-track crossfade (τ ≈ 1.1 s) × music level × master; pause ducks the music to half. */
  applyMusic(dt) {
    const k = 1 - Math.exp(-dt / 1.1);
    const level = this.levels.master * this.levels.music * 0.8 * (this.paused ? 0.5 : 1);
    for (const el of Object.values(this.tracks)) {
      el._fade += (el._target - el._fade) * k;
      if (el._target === 0 && el._fade < 0.005 && !el.paused) { el.pause(); el._fade = 0; }
      el.volume = Math.max(0, Math.min(1, el._fade * level));
    }
  }

  /** Pause menu: silence the aeroplane (engine, wind, warnings), keep the music, quieter. */
  setPaused(p) {
    this.paused = p;
    if (!this.ctx) return;
    this.sfx.gain.setTargetAtTime(p ? 0 : this.levels.sfx, this.ctx.currentTime, 0.06);
    this.applyMusic(0);
  }
}
