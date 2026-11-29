const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Lift coefficient: linear range, soft stall, flat-plate post-stall. */
export function liftCoefficient(alpha, cla, stall) {
  const a = Math.abs(alpha);
  if (a <= stall) return cla * alpha;
  const s = smooth(stall, stall + 0.12, a);
  return cla * stall * Math.sign(alpha) * (1 - s) + 0.95 * Math.sin(2 * alpha) * s;
}

/** How much of the flow has let go in steady conditions: 0 attached … 1 fully separated. */
export const separation = (alpha, stall) => smooth(stall, stall + 0.12, Math.abs(alpha));

/**
 * The same curve with the separation as a state of its own (Goman–Khrabrov): `sep` lags its
 * static value, so a wing pitched up quickly keeps its attached lift past the static stall
 * (the dynamic-stall overshoot), and one coming back down stays separated below it (hysteresis).
 * With sep = separation(alpha, stall) this is exactly liftCoefficient().
 */
export function liftUnsteady(alpha, cla, stall, sep) {
  const a = Math.abs(alpha);
  let att = Math.min(a, stall);
  if (a > stall) {
    const s0 = smooth(stall, stall + 0.12, a);
    if (sep < s0) att += Math.min(a - stall, 0.4 * stall) * (1 - sep / s0);      // still attached: the line carries on (for a while)
  }
  return cla * att * Math.sign(alpha) * (1 - sep) + 0.95 * Math.sin(2 * alpha) * sep;
}
