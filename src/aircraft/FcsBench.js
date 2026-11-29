import { Vector3 } from 'three';
import { FlightModel } from './FlightModel.js';

/**
 * A test rig for control laws: a throw-away copy of the aeroplane in still air, flown through a
 * pitch step and a roll step by a robot hand. Nothing here touches the aircraft being flown.
 *
 * The numbers it reports are the ones flying-qualities specifications are written in
 * (MIL-STD-1797 lineage), simplified:
 *   delay   time until the aeroplane starts to answer (equivalent time delay): ≤0.10 s Level 1, ≤0.20 s Level 2
 *   ζ       short-period damping, read off the overshoot: 0.35…1.3 Level 1, 0.25…2 Level 2
 *   CAP     control anticipation parameter = initial pitch acceleration / steady g: 0.28…3.6 Level 1, 0.16…10 Level 2
 *   τ_roll  roll-mode time constant (63 % of the steady roll rate): ≤1.0 s Level 1, ≤1.4 s Level 2
 * Level 1 = fine, 2 = flyable with effort, 3 = barely; anything that diverges is "unstable".
 */
const STILL = {
  iceFactor: 0, groundHeight: () => 0, waterHeight: () => 0, groundNormal: (x, z, o) => o.set(0, 1, 0),
  forEachTreeNear() {}, windAt: (x, y, z, o) => o.set(0, 0, 0),
};
const HZ = 120, DT = 1 / HZ;
const PHASES = [['settle', 1.0], ['pitch', 2.2], ['rest', 0.8], ['roll', 1.4]];
export const BENCH_STEPS = Math.round(PHASES.reduce((a, p) => a + p[1], 0) * HZ);

const levelOf = (x, l1, l2, l3) => (x >= l1[0] && x <= l1[1] ? 1 : x >= l2[0] && x <= l2[1] ? 2 : x >= l3[0] && x <= l3[1] ? 3 : 4);

/**
 * Generator: yields every `chunk` steps so a UI can spread the run over frames; the return value
 * is the report. `drain()` below runs it in one go.
 * @param opts { speed (m/s), alt (m), model, cgShift, elastic, amplitude }
 */
export function* benchRun(type, design, opts = {}, chunk = 60) {
  const fm = new FlightModel(STILL, {}, type);
  if (opts.cgShift) fm.setCgShift(opts.cgShift);
  fm.structure.mode = 'off';
  fm.elastic.on = !!opts.elastic;
  const speed = Math.max(opts.speed ?? 0, 0.9 * type.trimSpeed);
  fm.reset(new Vector3(0, Math.max(300, opts.alt ?? 1500), 0), 0, speed, type.start?.throttle ?? 0.6);
  fm.fcs.setModel(opts.model ?? 'indi');
  fm.fcs.setLaw('NORMAL');
  fm.fcs.setDesign(design);
  fm.input.instant = true;
  const amp = opts.amplitude ?? 0.5;
  // what the stick commands decides what is plotted: a load factor, a pitch rate, a climb angle; a roll rate or a bank angle
  const pm = fm.fcs.design.pitch.mode, rm = fm.fcs.design.roll.mode;
  const P = { t: [], y: [], c: [], q: [], unit: pm === 'rate' ? '°/s' : pm === 'gamma' ? '°' : 'g', kind: pm === 'rate' ? 'q' : pm === 'gamma' ? 'gamma' : 'g' };
  const R = { t: [], y: [], c: [], unit: rm === 'bank' ? '°' : '°/s', kind: rm === 'bank' ? 'bank' : 'p' };
  const DEG = 180 / Math.PI;
  let n = 0, broke = false, g0 = 1, gSum = 0, gN = 0, th0 = 0;
  for (const [name, dur] of PHASES) {
    const steps = Math.round(dur * HZ);
    for (let i = 0; i < steps; i++) {
      fm.input.pitch = name === 'pitch' ? amp : 0;
      fm.input.roll = name === 'roll' ? amp : 0;
      fm.step(DT);
      const tl = fm.telemetry;
      if (fm.state === 'crashed' || !(tl.g === tl.g) || Math.abs(tl.g) > 40) { broke = true; break; }
      if (name === 'settle' && i > steps - 30) { gSum += tl.g; gN++; }
      if (name === 'pitch') {
        if (i === 0) { g0 = gN ? gSum / gN : 1; th0 = tl.gamma; }
        P.t.push(i * DT); P.q.push(tl.q);
        if (P.kind === 'q') { P.y.push(tl.q * DEG); P.c.push(amp * fm.fcs.design.pitch.qMax * DEG); }
        else if (P.kind === 'gamma') { P.y.push((tl.gamma - th0) * DEG); P.c.push(amp * fm.fcs.design.pitch.gammaMax - th0 * DEG); }
        else { P.y.push(tl.g - g0); P.c.push(fm.fcs.nzCmd - g0); }
      }
      if (name === 'roll') {
        R.t.push(i * DT);
        if (R.kind === 'bank') { R.y.push(tl.bank * DEG); R.c.push(amp * fm.fcs.design.roll.phiMax); }
        else { R.y.push(tl.p * DEG); R.c.push(fm.fcs.cmdRates.p * DEG); }
      }
      if (++n % chunk === 0) yield n;
    }
    if (broke) break;
  }
  return report(P, R, broke, fm);
}

export function drain(gen) { let r = gen.next(); while (!r.done) r = gen.next(); return r.value; }
export const benchSync = (type, design, opts) => drain(benchRun(type, design, opts, 1e9));

function report(P, R, broke, fm) {
  const out = { pitch: P, roll: R, unstable: broke, level: 4, notes: [], m: {} };
  const n = P.y.length;
  if (broke || n < 60) { out.notes.push('发散：这套参数下飞机撑不过测试'); return out; }
  const tail = (a, k) => a.slice(-k).reduce((s, v) => s + v, 0) / k;
  const small = P.kind === 'g' ? 0.05 : 0.5;          // "no response" threshold in the plotted unit
  const yf = tail(P.y, 36);
  const peak = P.y.reduce((m, v) => (Math.abs(v) > Math.abs(m) ? v : m), 0);
  const m = out.m;
  m.dnz = yf;
  // growing oscillation: take out the trend, then see whether the wiggle that is left gets wider
  const a0 = Math.floor(n * 0.3), mid0 = Math.floor(n * 0.65);
  let sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (let i = a0; i < n; i++) { sx += i; sy += P.y[i]; sxx += i * i; sxy += i * P.y[i]; }
  const N = n - a0, slope = (N * sxy - sx * sy) / (N * sxx - sx * sx), icpt = (sy - slope * sx) / N;
  const swing = (a, b) => { let lo = Infinity, hi = -Infinity; for (let i = a; i < b; i++) { const v = P.y[i] - (icpt + slope * i); lo = Math.min(lo, v); hi = Math.max(hi, v); } return hi - lo; };
  const late = swing(mid0, n), mid = swing(a0, mid0);
  if (late > 4 * small && late > 1.25 * mid) { out.unstable = true; out.notes.push('振荡越来越大：增益过高，或者延迟吃掉了相位裕度'); }
  if (Math.abs(yf) < small && Math.abs(peak) < 2 * small) { out.notes.push('拉杆几乎没有过载响应（被保护压住了，或这一轴是直连且舵效很低）'); }
  // equivalent delay: when pitch rate first reaches 10 % of its peak
  const qPeak = P.q.reduce((mx, v) => Math.max(mx, Math.abs(v - P.q[0])), 0);
  let iD = P.q.findIndex((v) => Math.abs(v - P.q[0]) > 0.1 * qPeak);
  if (iD < 0) iD = n - 1;
  m.delay = P.t[iD];
  // overshoot → damping ratio
  const ref = Math.abs(yf) > small ? yf : peak;
  const os = Math.max(0, (Math.sign(ref) * peak - Math.abs(ref)) / Math.max(small, Math.abs(ref)));
  m.overshoot = os;
  m.zeta = os > 0.005 ? -Math.log(os) / Math.hypot(Math.PI, Math.log(os)) : 1.1;
  const i10 = P.y.findIndex((v) => v * Math.sign(ref) > 0.1 * Math.abs(ref)), i90 = P.y.findIndex((v) => v * Math.sign(ref) > 0.9 * Math.abs(ref));
  m.rise = i10 >= 0 && i90 > i10 ? P.t[i90] - P.t[i10] : NaN;
  // CAP: initial pitch acceleration per steady g
  let qdd = 0;
  for (let i = 1; i < Math.min(n, 40); i++) qdd = Math.max(qdd, Math.abs(P.q[i] - P.q[i - 1]) * HZ);
  m.cap = P.kind === 'g' && Math.abs(ref) > small ? qdd / Math.abs(ref) : NaN;      // defined for load-factor laws only
  // roll: steady rate and time constant
  const pf = R.y.length > 40 ? tail(R.y, 24) : 0;
  const pPk = R.y.reduce((mx, v) => (Math.abs(v) > Math.abs(mx) ? v : mx), 0);
  const pRef = Math.abs(pf) > 0.3 * Math.abs(pPk) ? pf : pPk;
  m.rollRate = pRef;
  const i63 = R.y.findIndex((v) => v * Math.sign(pRef) > 0.63 * Math.abs(pRef));
  m.tauRoll = i63 >= 0 && Math.abs(pRef) > 1 ? R.t[i63] : NaN;

  const lv = out.levels = {
    delay: levelOf(m.delay, [0, 0.1], [0, 0.2], [0, 0.25]),
    zeta: levelOf(m.zeta, [0.35, 1.3], [0.25, 2], [0.15, 9]),
    cap: m.cap === m.cap ? levelOf(m.cap, [0.28, 3.6], [0.16, 10], [0.05, 30]) : P.kind === 'g' ? 3 : 1,
    roll: m.tauRoll === m.tauRoll ? levelOf(m.tauRoll, [0, R.kind === 'bank' ? 1.6 : 1.0], [0, R.kind === 'bank' ? 2.4 : 1.4], [0, 10]) : 3,
  };
  out.level = out.unstable ? 4 : Math.max(lv.delay, lv.zeta, lv.cap, lv.roll);
  if (lv.delay > 1) out.notes.push('响应来得慢：延迟大的飞机最容易被飞出驾驶员诱发振荡 (PIO)');
  if (lv.zeta > 1) out.notes.push(m.zeta < 0.35 ? '阻尼不足：拉一下会点头好几次' : '阻尼过大：反应发肉');
  if (lv.cap > 1 && m.cap === m.cap) out.notes.push(m.cap < 0.28 ? '起始反应太钝：拉了杆，机头迟迟不动' : '起始反应太冲：一碰杆就点头');
  if (lv.roll > 1) out.notes.push('滚转跟得慢');
  out.speed = fm.telemetry.airspeed;
  return out;
}
