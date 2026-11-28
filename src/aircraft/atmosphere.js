/**
 * International Standard Atmosphere, 0–32 km — density, temperature, speed of sound.
 *   troposphere      0–11 km   T falls 6.5 K/km,  ρ ∝ (T/T0)^4.256
 *   tropopause      11–20 km   T = 216.65 K,      ρ = ρ11·exp(−(h−11 km)/6341.6 m)
 *   stratosphere    20–32 km   T rises 1 K/km,    ρ = ρ20·(T/216.65)^−35.16
 */
export const RHO0 = 1.225;
const RHO11 = 0.36392, RHO20 = RHO11 * Math.exp(-9000 / 6341.62);

export function isa(h) {
  const alt = Math.max(-500, Math.min(32000, h));
  let T, rho;
  if (alt <= 11000) { T = 288.15 - 0.0065 * alt; rho = RHO0 * Math.pow(T / 288.15, 4.2559); }
  else if (alt <= 20000) { T = 216.65; rho = RHO11 * Math.exp(-(alt - 11000) / 6341.62); }
  else { T = 216.65 + 0.001 * (alt - 20000); rho = RHO20 * Math.pow(T / 216.65, -35.163); }
  const a = 20.0468 * Math.sqrt(T);
  return { T, rho, a, sigma: rho / RHO0 };
}
