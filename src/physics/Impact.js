/**
 * What an impact does to the ground. Pure numbers, no rendering.
 *
 * Crater size comes from the π-group scaling of impact cratering (Holsapple 1993, "The scaling of
 * impact processes in planetary sciences"), in the form and with the constants tabulated in
 * Singer et al. 2020 (arXiv:2008.10132, table S1):
 *
 *   π_V = K1 { π2 (ρ/δ)^((6ν−2−μ)/3μ) + [ K2 π3 (ρ/δ)^((6ν−2)/3μ) ]^((2+μ)/2) }^(−3μ/(2+μ))
 *   π_V = ρV/m     π2 = g a / U²     π3 = Y / (ρ U²)
 *
 * ρ, Y: density and strength of the ground; m, δ, a: mass, density and radius of what hits it;
 * U: the speed INTO the ground (the normal component — an oblique impact digs with U·sin θ).
 * The first term is gravity (lifting the material out), the second is strength (breaking it).
 *
 * Those laws were measured at kilometres per second, where anything is a point source. An airframe
 * at 50 m/s is not: thin aluminium crumples on firm ground without marking it, while the engine
 * buries itself. So each part couples to the ground only as far as the pressure it can exert —
 * its own crush strength plus its momentum flux δU² — exceeds the ground's strength. That
 * coupling, the densities and crush strengths of the parts, and everything about snow are
 * estimates of ours, not measurements.
 */
export const TNT = 4.184e6;   // J per kg of TNT

/**
 * rho, Y, K1, K2, mu, nu: the scaling constants.  aspect: depth / diameter of the bowl.
 * keep: how much of the excavated volume comes down again as rim and blanket (the rest is compacted or carried off).
 * grip, bounce: multipliers on a wreck's friction and restitution.  bearing: Pa a sliding wreck can rest on before it sinks in.
 */
export const GROUND = {
  soil: { rho: 2100, Y: 0.6e6, K1: 0.095, K2: 0.35, mu: 0.55, nu: 0.33, aspect: 0.2, keep: 0.75, grip: 1, bounce: 0.6, bearing: 6e5 },
  sand: { rho: 1700, Y: 0, K1: 0.132, K2: 0, mu: 0.41, nu: 0.33, aspect: 0.16, keep: 0.9, grip: 0.95, bounce: 0.15, bearing: 8e4 },
  rock: { rho: 3200, Y: 10e6, K1: 0.095, K2: 0.257, mu: 0.55, nu: 0.33, aspect: 0.14, keep: 1, grip: 1.1, bounce: 1.2, bearing: 1e7 },
  snow: { rho: 300, Y: 0.03e6, K1: 0.132, K2: 0.26, mu: 0.41, nu: 0.33, aspect: 0.25, keep: 0.25, grip: 0.45, bounce: 0.1, bearing: 3e4 },
  water: { rho: 1000, Y: 0, K1: 0.98, K2: 0, mu: 0.55, nu: 0.33, aspect: 0.35, keep: 0, grip: 0, bounce: 0, bearing: 0 },
};

/** What is doing the hitting: bulk density once crushed (kg/m³) and crush strength (Pa). */
export const IMPACTOR = {
  engine: { delta: 1500, crush: 60e6 },
  gear: { delta: 600, crush: 20e6 },
  frame: { delta: 250, crush: 0.15e6 },
  rock: { delta: 2700, crush: 100e6 },
  tree: { delta: 600, crush: 5e6 },
};
export const impactorOf = (kind = '') => (kind === 'engine' ? IMPACTOR.engine : kind.startsWith('gear') ? IMPACTOR.gear : IMPACTOR[kind] ?? IMPACTOR.frame);

/** How much of the scaling law applies: 0 when the thing crumples on the surface, → 1 when it goes in like a projectile. */
export const coupling = (U, imp, G) => (G.Y > 0 ? Math.max(0, 1 - G.Y / (imp.crush + imp.delta * U * U)) : 1);

/** Crater volume (m³) for mass m (kg) arriving at normal speed U (m/s). */
export function craterVolume(m, U, imp, G, g = 9.81) {
  if (!(U > 0.5) || !(m > 0)) return 0;
  const a = Math.cbrt(3 * m / (4 * Math.PI * imp.delta));
  const dr = G.rho / imp.delta, { mu, nu } = G;
  const p2 = (g * a / (U * U)) * dr ** ((6 * nu - 2 - mu) / (3 * mu));
  const p3 = G.K2 * (G.Y / (G.rho * U * U)) * dr ** ((6 * nu - 2) / (3 * mu));
  const piV = G.K1 * (p2 + p3 ** ((2 + mu) / 2)) ** (-3 * mu / (2 + mu));
  return coupling(U, imp, G) * piV * m / G.rho;
}

/** A paraboloid bowl of volume V: V = ½πR²d with d = 2·aspect·R. */
export const bowlRadius = (V, aspect = 0.2) => Math.cbrt(V / (Math.PI * aspect));
export const bowlVolume = (R, aspect = 0.2) => Math.PI * aspect * R * R * R;

/**
 * Outside the bowl the ground rises to the rim crest within a few per cent of the radius, then the
 * blanket thins as (r/R)^−3 (McGetchin et al. 1973) and is cut off at BLANKET_END radii.
 * blanketShape(q) is that profile for unit rim height; BLANKET_F = ∫ shape·q dq, so that the
 * blanket's volume is 2π·h·R²·BLANKET_F for rim height h.
 */
export const BLANKET_END = 2.6;
export const blanketWindow = (q) => { const t = Math.min(1, Math.max(0, (BLANKET_END - q) / 0.9)); return t * t * (3 - 2 * t); };
export const blanketShape = (q) => (1 - Math.exp(-(q - 1) / 0.07)) * blanketWindow(q) / (q * q * q);
export const BLANKET_F = (() => { let s = 0; const n = 800, dq = (BLANKET_END - 1) / n; for (let i = 0; i < n; i++) { const q = 1 + (i + 0.5) * dq; s += blanketShape(q) * q * dq; } return s; })();
/** Rim height that puts `keep` of the bowl's volume back down around it. */
export const rimHeight = (V, R, keep) => keep * V / (2 * Math.PI * R * R * BLANKET_F);

/** Long and narrow when it comes in flat: major/minor axis of the bowl from the speeds along and into the ground. */
export const elongation = (vt, vn) => Math.min(4, 1 + 0.5 * vt / Math.max(vn, 0.5));

/**
 * Snow lies on something. Whatever arrives first shoves the snow column under its own footprint
 * out of the way (momentum is shared with it), then meets the ground below at what speed is left.
 */
export function throughSnow(m, U, imp, depth) {
  const a = Math.cbrt(3 * m / (4 * Math.PI * imp.delta));
  return U * m / (m + GROUND.snow.rho * Math.PI * a * a * depth);
}

/**
 * One event: several parts of one aircraft arriving together.
 * @param parts [{ kind, mass }]   @param vn speed into the ground   @param vt speed along it
 * @param ground { kind: 'soil'|'sand'|'rock'|'snow', under?: kind below the snow, snowDepth? }
 * @returns { energy, energyNormal, tnt, angle, bowls: [{ ground, V, R (minor radius), d, d0 (depth of the uncut parabola), rim, s }], moved (kg), work (J), coupled }
 */
export function impact(parts, vn, vt, ground) {
  const mass = parts.reduce((a, p) => a + p.mass, 0);
  const speed = Math.hypot(vn, vt);
  const out = { mass, speed, energy: 0.5 * mass * speed * speed, energyNormal: 0.5 * mass * vn * vn, angle: Math.atan2(vn, Math.max(vt, 1e-6)), bowls: [], moved: 0, work: 0, coupled: 0 };
  out.tnt = out.energy / TNT;
  const s = elongation(vt, vn);
  // R is the radius of the round bowl of the same area; the stamp is s times longer than wide
  const push = (kind, V, R, d, d0 = d) => {
    const G = GROUND[kind];
    out.bowls.push({ ground: kind, V, R: R / Math.sqrt(s), d, d0, rim: rimHeight(V, R, G.keep), s });
    out.moved += V * G.rho;
    out.work += V * (G.Y + G.rho * 9.81 * d / 2);
  };
  const bowl = (kind, V) => { if (V > 1e-4) { const G = GROUND[kind], R = bowlRadius(V, G.aspect); push(kind, V, R, 2 * G.aspect * R); } };
  const kindOf = (k) => (k in GROUND && k !== 'water' && k !== 'snow' ? k : 'soil');
  // the law is an extrapolation at walking pace: digging (breaking the ground and lifting it out) never takes more than half of what arrived
  const limit = (kind, V) => { const G = GROUND[kind]; return Math.min(V, 0.5 * out.energyNormal / (G.Y + G.rho * 9.81 * G.aspect * bowlRadius(V, G.aspect) + 1e-9)); };
  let w = 0;
  if (ground.kind === 'snow') {
    const under = kindOf(ground.under), S = GROUND.snow, cap = Math.max(0.05, ground.snowDepth ?? 0.5);
    let Vs = 0, Vg = 0;
    for (const p of parts) {
      const imp = impactorOf(p.kind);
      Vs += craterVolume(p.mass, vn, imp, S);
      const U = throughSnow(p.mass, vn, imp, cap);
      Vg += craterVolume(p.mass, U, imp, GROUND[under]);
      w += p.mass * coupling(U, imp, GROUND[under]);
    }
    // the snow crater keeps the width the law gives it, but it cannot be deeper than the snow: below that it is a flat pan
    Vs = limit('snow', Vs); Vg = limit(under, Vg);
    const R = bowlRadius(Vs, S.aspect), d = 2 * S.aspect * R;
    if (Vs > 1e-4) { if (d > cap) push('snow', Math.PI * R * R * cap * (1 - cap / (2 * d)), R, cap, d); else push('snow', Vs, R, d); }
    if (d > cap) bowl(under, Vg);
  } else {
    const kind = kindOf(ground.kind), G = GROUND[kind];
    let V = 0;
    for (const p of parts) { const imp = impactorOf(p.kind); V += craterVolume(p.mass, vn, imp, G); w += p.mass * coupling(vn, imp, G); }
    bowl(kind, limit(kind, V));
  }
  out.coupled = mass > 0 ? w / mass : 0;
  return out;
}

/**
 * Where the ejecta land: the blanket's volume per unit radius goes as r^−2, so r = R/u for uniform u,
 * and a clod thrown at 45° to land r away leaves at √(g·r). Returns { r, v } for a uniform random u in (0, 1].
 */
export function ejectaThrow(R, u, g = 9.81) {
  const r = R / Math.max(u, 1 / 14);
  return { r, v: Math.sqrt(g * r) };
}

/** Transient cavity a body opens in water (same law, water's constants): its radius sets the splash and the wavelength of the rings. */
export function waterCavity(m, U, kind = 'frame') {
  const V = craterVolume(m, U, impactorOf(kind), GROUND.water);
  return { V, R: bowlRadius(V, GROUND.water.aspect) };
}
