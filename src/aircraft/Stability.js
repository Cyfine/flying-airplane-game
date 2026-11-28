/**
 * Short-period approximation, linearised at the current flight condition (stick fixed):
 *
 *   [ α̇ ]   [ −L_α/(mV)   1      ] [ α ]
 *   [ q̇ ] = [  M_α/I_yy   M_q/I_yy ] [ q ]
 *
 * L_α, M_α, M_q come from finite differences of the same strip-aero model the simulator flies.
 * Eigenvalues tell the story: a complex pair in the left half-plane = a damped "bob";
 * a real root in the right half-plane = divergence, doubling every ln2/λ seconds.
 * Static margin = −M_α / L_α : distance (m) from CG to neutral point (positive = stable).
 */
export function analyzeShortPeriod(fm) {
  const t = fm.telemetry;
  const V = Math.max(t.airspeed, Math.min(20, 0.6 * fm.type.trimSpeed));   // slow aircraft must be linearised at their own speeds
  const a = Math.max(-0.15, Math.min(0.35, t.aoa));
  const act = { pitch: fm.act.pitch, roll: 0, yaw: 0 };
  const d = 0.01, dq = 0.05;
  const up = fm.evalCanonical(a + d, V, 0, act), dn = fm.evalCanonical(a - d, V, 0, act);
  const q1 = fm.evalCanonical(a, V, dq, act), q0 = fm.evalCanonical(a, V, -dq, act);
  const La = (up.lift - dn.lift) / (2 * d);
  const Ma = (up.moment - dn.moment) / (2 * d);
  const Mq = (q1.moment - q0.moment) / (2 * dq);
  const m = fm.mass, Iyy = fm.inertia.elements[0];
  const a11 = -La / (m * V), a12 = 1, a21 = Ma / Iyy, a22 = Mq / Iyy;
  const tr = a11 + a22, det = a11 * a22 - a12 * a21;
  const disc = (tr * tr) / 4 - det;
  let roots;
  if (disc >= 0) {
    const s = Math.sqrt(disc);
    roots = [{ re: tr / 2 + s, im: 0 }, { re: tr / 2 - s, im: 0 }];
  } else {
    const s = Math.sqrt(-disc);
    roots = [{ re: tr / 2, im: s }, { re: tr / 2, im: -s }];
  }
  const maxRe = Math.max(roots[0].re, roots[1].re);
  const margin = La !== 0 ? -Ma / La : 0;
  const wn = det > 0 ? Math.sqrt(det) : null;
  return {
    roots, margin, marginMac: margin / (fm.type.mac ?? 2),
    unstable: maxRe > 0,
    t2: maxRe > 0 ? Math.LN2 / maxRe : null,
    tHalf: maxRe < 0 ? Math.LN2 / -maxRe : null,
    wn, zeta: wn ? -tr / (2 * wn) : null,
    La, Ma, Mq, V,
  };
}
