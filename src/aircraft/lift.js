const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Lift coefficient: linear range, soft stall, flat-plate post-stall. */
export function liftCoefficient(alpha, cla, stall) {
  const a = Math.abs(alpha);
  if (a <= stall) return cla * alpha;
  const s = smooth(stall, stall + 0.12, a);
  return cla * stall * Math.sign(alpha) * (1 - s) + 0.95 * Math.sin(2 * alpha) * s;
}
