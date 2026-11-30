import { T, Tf } from '../i18n/index.js';
/**
 * A flight-control DESIGN: everything the NORMAL law does, as data. The computer is a chain of
 * five stages, each replaceable on its own:
 *
 *   shape    what happens to the raw stick before anyone interprets it
 *   pitch / roll / yaw   what the stick MEANS on each axis (a surface angle, a rate, a load factor…)
 *   protect  what the computer refuses to do, and whether the pilot can overrule it
 *   inner    how a wanted rotation becomes surface deflections
 *   plant    the hardware between the computer and the air: delay, actuator speed, sensors
 *
 * `null` means "take the aeroplane's own number" (its G limit, its stall angle, its roll rate).
 * DEFAULT is exactly the law this game has always flown; presets are diffs against it.
 */
export const DEFAULT_DESIGN = Object.freeze({
  shape: { deadband: 0, expo: 0, smooth: 1 },
  pitch: {
    mode: 'nz',          // nz | cstar | rate | gamma | direct
    neutral: 'gamma',    // gamma: hold the flight path · level: 1 g trim, no hold · g1: a literal 1 g
    turnComp: 60,        // ° of bank up to which the computer pulls for you in a turn
    vco: 120,            // C* crossover speed (m/s): slower than this the stick feels like pitch rate
    speedStab: 0,        // C*U: g per 100 % speed error from the trimmed speed (0 = neutral speed stability)
    qMax: 0.6,           // rad/s at full stick (rate mode)
    gammaMax: 25,        // ° at full stick (gamma mode)
  },
  roll: { mode: 'rate', pMax: null, hold: true, phiMax: 60, damp: 2 },      // rate | bank | direct
  yaw: { mode: 'coord', damp: 2 },                                         // coord | damper | direct
  protect: {
    alpha: 'hard',       // hard | soft | off
    alphaMax: null,      // rad
    g: 'hard',           // hard | soft | off
    gPos: null, gNeg: null,
    bank: 'hard',        // hard (return to bankSoft, stop at bankHard) | soft (return only) | off
    bankSoft: 33, bankHard: 67,
    attitude: false,     // pitch attitude kept within −15°…+30°
    overspeed: 'off',    // hard | soft | off: nose-up demand past 0.9 V_NE (equivalent airspeed) or past the Mach limit
    floor: false,        // α-floor: full thrust by itself near the α limit
    flare: false,        // nose-down bias in the last 15 m so a landing has to be flared
    rollingG: true,      // lower G limit while rolling
    gTaper: false,       // G available falls from full at 60 % of the α limit to 1 g at the limit (F-16 CAT I: 15° → 25°)
    departure: 'recover', // recover (fly it out) | degrade (hand it back) | off
    override: false,     // a paddle switch that takes the limiter out while held
  },
  inner: { kind: 'ndi', sched: true, kp: null, kq: null, kr: null, ki: 1.5 },   // ndi | pid
  plant: { delay: 0, rate: 1, noise: false, notch: true, fault: 'none', monitor: true },   // fault: none | alpha | pitot
});

/**
 * Styles of well-known flight-control philosophies. They reproduce BEHAVIOUR that is publicly
 * documented (what the stick means, which limits exist, who has the last word); the real gains
 * are proprietary and are not what is being imitated here.
 */
export const PRESETS = [
  {
    id: 'default', name: '本机默认', en: 'House NDI', tag: 'F-35 一类的做法',
    blurb: '杆 = 过载；松杆保持航迹；出不了包线；失控了它自己改出。内环对气动模型求逆 (NDI)。',
    d: {},
  },
  {
    id: 'airbus', name: 'Airbus 风格', en: 'Airbus style', tag: 'A320 normal law',
    blurb: '硬保护：+2.5 / −1 g、坡度 67°、俯仰 +30° / −15°，怎么拉都出不去。滚转只有 15°/s。迎角太大它自己加满油门。出了包线就降级还给你。',
    d: {
      pitch: { mode: 'cstar', neutral: 'gamma', turnComp: 33 },
      roll: { pMax: 0.262 },
      protect: { gPos: 2.5, gNeg: -1, attitude: true, overspeed: 'hard', floor: true, flare: true, rollingG: false, departure: 'degrade' },
      inner: { kind: 'pid', sched: true },
    },
  },
  {
    id: 'boeing', name: 'Boeing 风格', en: 'Boeing style', tag: '777 C*U',
    blurb: '有速度稳定性：偏离配平速度它会低头或抬头，要顶着杆或按 J 重新配平。保护是软的——把杆拉到底不放，它就让你过去。',
    d: {
      pitch: { mode: 'cstar', neutral: 'level', turnComp: 30, speedStab: 1.6 },
      roll: { mode: 'direct', damp: 2.5 },
      protect: { alpha: 'soft', g: 'soft', gPos: 2.5, gNeg: -1, bank: 'soft', bankSoft: 35, overspeed: 'soft', rollingG: false, departure: 'degrade' },
      inner: { kind: 'pid', sched: true },
    },
  },
  {
    id: 'f16', name: 'F-16 风格', en: 'F-16 style', tag: 'CAT I 限制器',
    blurb: '杆 = 过载，松杆就是 1 g，转弯要自己带杆。迎角越大能拉的过载越少（真机是 15° 开始扣，25° 只剩 1 g；这里按本机的迎角限制等比例）。滚转 324°/s。失控不自动改出：按住空格（MPO）自己摇出来。',
    d: {
      pitch: { mode: 'nz', neutral: 'g1', turnComp: 0 },
      roll: { pMax: 5.65 },
      protect: { gTaper: true, bank: 'off', departure: 'off', override: true },
    },
  },
  {
    id: 'su27', name: 'Su-27 风格', en: 'Su-27 style', tag: '只有俯仰是电传',
    blurb: '只有俯仰通道过计算机，滚转和方向舵是直连加阻尼。限制器是软的，用力能拉过；按住空格切到直接链接——眼镜蛇机动就是这么做的（400 km/h 上下试）。',
    d: {
      pitch: { mode: 'nz', neutral: 'level', turnComp: 0 },
      roll: { mode: 'direct', damp: 3 },
      yaw: { mode: 'damper', damp: 2.5 },
      protect: { alpha: 'soft', g: 'soft', bank: 'off', departure: 'off', override: true },
    },
  },
  {
    id: 'easy', name: '姿态模式', en: 'Attitude mode', tag: '最好飞 · 手机推荐',
    blurb: '杆 = 你要的坡度和爬升角，松手自动改平。像无人机的姿态模式，飞不出花样，也摔不了。',
    d: {
      pitch: { mode: 'gamma', gammaMax: 22, turnComp: 60 },
      roll: { mode: 'bank', phiMax: 50 },
      protect: { gPos: 3, gNeg: -0.5, bank: 'off', attitude: true, floor: true },
    },
  },
];

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** DEFAULT ⊕ overrides, one level deep per stage; unknown keys and wrong types are dropped. */
export function makeDesign(...layers) {
  const out = {};
  for (const [stage, def] of Object.entries(DEFAULT_DESIGN)) {
    out[stage] = { ...def };
    for (const l of layers) {
      if (!isObj(l?.[stage])) continue;
      for (const [k, v] of Object.entries(l[stage])) {
        if (!(k in def)) continue;
        const d = def[k];
        if (v === null ? d === null || typeof d === 'number' : typeof v === typeof d || (d === null && typeof v === 'number')) out[stage][k] = v;
      }
    }
  }
  return out;
}

export const presetById = (id) => PRESETS.find((p) => p.id === id) ?? PRESETS[0];
export const presetDesign = (id) => makeDesign(presetById(id).d);

/** What differs from DEFAULT, as a compact object (for saving and for share codes). */
export function diffDesign(design) {
  const out = {};
  for (const [stage, def] of Object.entries(DEFAULT_DESIGN)) {
    for (const [k, v] of Object.entries(design[stage] ?? {})) {
      if (k in def && v !== def[k]) (out[stage] ??= {})[k] = v;
    }
  }
  return out;
}

/** Share code: "FCS1." + base64url(JSON diff). Short enough to paste into a chat. */
export function encodeDesign(design) {
  const json = JSON.stringify(diffDesign(design));
  const b64 = typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(json))) : Buffer.from(json, 'utf8').toString('base64');
  return 'FCS1.' + b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Returns a full design, or null if the code is not one of ours. Never throws. */
export function decodeDesign(code) {
  try {
    const m = /^FCS1\.([A-Za-z0-9_-]+)$/.exec(String(code).trim());
    if (!m) return null;
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = typeof atob === 'function' ? decodeURIComponent(escape(atob(b64))) : Buffer.from(b64, 'base64').toString('utf8');
    const obj = JSON.parse(json);
    return isObj(obj) ? makeDesign(obj) : null;
  } catch { return null; }
}

/** One short phrase per stage, for the signal-chain tiles (in the current language). */
export function summarize(design) {
  const p = design.pitch, r = design.roll, pr = design.protect, i = design.inner, pl = design.plant;
  const pitch = { nz: '过载 G', cstar: p.speedStab ? 'C*U' : 'C*', rate: '俯仰率', gamma: '爬升角', direct: '直连' }[p.mode];
  const roll = { rate: '滚转率', bank: '坡度', direct: '直连' }[r.mode];
  const kinds = [pr.alpha, pr.g].filter((k) => k !== 'off');
  const prot = !kinds.length ? '无' : kinds.every((k) => k === 'hard') ? '硬' : kinds.every((k) => k === 'soft') ? '软' : '混合';
  return {
    shape: T(design.shape.expo > 0.05 || design.shape.deadband > 0.01 ? '有曲线' : '线性'),
    command: `${T(pitch)} · ${T(roll)}`,
    protect: T(prot) + (pr.override ? T(' · 可超控') : ''),
    inner: T(i.kind === 'pid' ? (i.sched ? 'PID 调度' : 'PID 固定') : '求逆 NDI'),
    plant: pl.fault !== 'none' ? T('传感器故障') : pl.delay > 0.005 ? Tf`延迟 ${Math.round(pl.delay * 1000)} ms` : T(pl.rate < 0.95 ? '舵机慢' : '理想'),
  };
}
