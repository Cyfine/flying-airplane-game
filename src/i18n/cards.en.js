/**
 * The English edition of the knowledge cards (ui/Cards.js), under the same ids. Whole cards
 * rather than dictionary entries: the bodies carry inline markup, and a sentence does not
 * survive being translated in pieces.
 */
export const CARDS_EN = {
  law_NORMAL: {
    tag: 'Flight control', title: 'NORMAL law',
    body: 'Stick position is a command: fore and aft asks for <b>load factor (Nz)</b>, left and right for <b>roll rate</b>. Let go and it holds the flight path and the bank. The inner loop is <b>nonlinear dynamic inversion (NDI)</b>: every 1/120 s it differentiates the aerodynamic model numerically and solves for the surface positions that give the angular acceleration it wants — the same idea as <b>computed-torque control</b> on a robot arm.',
  },
  law_SAS: {
    tag: 'Flight control', title: 'SAS: stability augmentation',
    body: 'The stick moves the surfaces directly and the computer only adds <b>rate damping</b> on top. Damping calms an oscillation, but it <b>cannot cure static instability</b>: an unstable aircraft still diverges, only more slowly. Press V for the Controls (F/CTL) page at the bottom right: the magenta cross (your stick) and the green dot (the surface) no longer coincide, and the gap between them is the damper.',
  },
  law_DIRECT: {
    tag: 'Flight control', title: 'DIRECT law',
    body: 'No computer: stick = surface. What you feel is the airframe\'s own aerodynamics. An Airbus drops to this level after multiple failures (<b>control law degradation</b>).',
  },
  x29: {
    tag: 'Aircraft', title: 'X-29: the plane only a computer can fly',
    body: '<b>Forward-swept wing</b> + <b>all-moving canard</b>. The centre of gravity sits about 0.8 m behind the <b>neutral point</b> (≈ −35% MAC), and open loop the <b>time to double</b> is about 0.4 s — NASA measured the limit of human control at roughly 1/3 s. Press V for the Controls (F/CTL) page at the bottom right: with your hands off the stick, the canards never stop moving. Press <b>K</b> for the stability lab and <b>L</b> to try SAS / DIRECT.',
  },
  fsw: {
    tag: 'Aerodynamics', title: 'Why a forward-swept wing stalls at the root first',
    body: 'On a swept-back wing the spanwise flow pushes the boundary layer towards the tips, so the tips stall first and the ailerons go with them. A <b>forward-swept wing does the opposite</b>: the root stalls first and the outboard ailerons keep working at high angle of attack. The price is <b>aeroelastic divergence</b> — the X-29 only got away with it by tailoring its composite lay-up (aeroelastic tailoring).',
  },
  stall: {
    tag: 'Aerodynamics', title: 'Stall',
    body: 'Past the <b>critical angle of attack</b> the flow separates: lift collapses and drag soars. The red line on the AoA bar, left of the PFD, is the stall angle. To recover, <b>push forward to reduce the angle of attack</b> — do not pull.',
  },
  alphaLimit: {
    tag: 'Protection', title: 'Angle-of-attack protection (α-limit)',
    body: 'The flight computer holds the angle of attack below the amber line, so however hard you pull it will not stall — this is <b>carefree handling</b>. What it limits is α̇ = q − γ̇: the flight path can keep turning, the angle of attack just stops growing. You cannot pull more G from here; the bottleneck is speed.',
  },
  gLimit: {
    tag: 'Protection', title: 'Load-factor protection (G-limit)',
    body: 'The stick asks for a load factor, and the computer will not let Nz go past the structural limit. On the G meter at the right, the cyan triangle is the commanded G and the coloured bar is the actual G.',
  },
  bank: {
    tag: 'Protection', title: 'Bank protection',
    body: 'Beyond 67° the computer stops rolling any further; let go and it comes back to 33° by itself (<b>spiral stability</b>, added artificially).',
  },
  backside: {
    tag: 'Performance', title: 'Back side of the power curve',
    body: 'You are slower than the <b>minimum-drag speed Vmd</b> (the amber triangle on the speed tape): the slower you go, the more induced drag, and the more thrust it takes just to hold on. Pulling here only makes you slower and lower — <b>add throttle first</b>.',
  },
  ps: {
    tag: 'Performance', title: 'Specific excess power Ps',
    body: 'Ps = (T − D)·V / W, in m/s: the rate at which you gain <b>energy height (h + V²/2g)</b>. Positive, and you can accelerate or climb; negative, and you are spending energy. Boyd\'s <b>energy–manoeuvrability (E-M) theory</b> is built on it.',
  },
  thermal: {
    tag: 'Weather', title: 'Thermal',
    body: 'You are in rising air. Circle to stay in the core and you climb; the centre is usually under a <b>cumulus</b> cloud, with a ring of sink around the edge. Listen to the <b>total-energy variometer (TE vario)</b>: the faster the beeps, the stronger the lift.',
  },
  transonic: {
    tag: 'Aerodynamics', title: 'Transonic',
    body: 'The flow is locally supersonic and <b>shock waves</b> form: <b>wave drag</b> rises steeply, as (M − M_crit)⁴, and the <b>aerodynamic centre</b> moves aft from 25% towards 50% of the chord, which makes the aircraft more stable — press K for the lab and watch the static margin grow.',
  },
  groundEffect: {
    tag: 'Aerodynamics', title: 'Ground effect',
    body: 'Within half a wingspan of the ground the wingtip vortices are squashed against it: <b>induced drag falls and lift rises</b> — which is why the aircraft "floats" in the flare.',
  },
  spool: {
    tag: 'Engine', title: 'Spool lag',
    body: 'Turbofan speed is a first-order lag: thrust catches up about 1.5 s after you move the throttle. At low speed, add power <b>early</b>.',
  },
  departure: {
    tag: 'Stability', title: 'Departure',
    body: 'An unstable airframe with no closed-loop control: a disturbance grows exponentially, as e^(λt). That is a right-half-plane (RHP) pole. <b>X-29: after one second the surfaces can no longer hold it</b>. Press <b>L</b> to go back to NORMAL and the computer enters <b>recovery mode</b>; below 380 km/h, press <b>G</b> for the spin chute. Expect to lose about 1 km of height.',
  },
  recovery: {
    tag: 'Flight control', title: 'Departure recovery',
    body: 'Outside the envelope (a huge |α|, sideslip, tumbling) a small-angle law like "stick = G" stops meaning anything — at α = 120°, "pull for more G" points the wrong way. So the computer changes its goal: <b>kill the rotation first</b>, then <b>point the nose into the relative wind</b> (α→0, β→0), and finally level off. Once the surfaces hit their stops, NDI stops trusting the linear B matrix and sweeps the real aerodynamic model along each axis for the largest moment — <b>constrained control allocation</b>: deflect a stalled canard further and the moment gets smaller (control reversal).',
  },
  deepStall: {
    tag: 'Aerodynamics', title: 'Deep stall',
    body: 'At some high angle of attack the pitching moment is exactly zero and full surface deflection cannot tip it over — a <b>stable equilibrium in the wrong place</b>. The F-16 has this problem, and its pilots get out with the <b>MPO (manual pitch override)</b> by "rocking" the stick: full deflection <b>in phase with</b> the pitching motion, a bigger swing every time — <b>pumping energy in at resonance</b>, exactly like a playground swing. Right now the computer is doing the rocking for you.',
  },
  chute: {
    tag: 'Flight test', title: 'Spin chute',
    body: 'The second X-29 carried a parachute in its tail for the high angle-of-attack tests. Its drag acts far behind the centre of gravity and pulls the nose <b>into the airflow</b>, like the feathers of an arrow — it does not care whether the wing is stalled, so it still works when every surface has given up. The price: the riser has a <b>load limit</b>, and when ½ρV²·CdS goes past it the chute tears away (≈ 380 km/h). After recovery the computer jettisons it automatically; press <b>G</b> again to do it by hand.',
  },
  adverseYaw: {
    tag: 'Aerodynamics', title: 'Adverse yaw',
    body: 'When you roll, the wing with the down-going aileron makes more lift and more <b>induced drag</b>, so the nose first swings the wrong way. Long-winged gliders show it most. Coordinate with the rudder on Q / E, or let NORMAL do it for you.',
  },
  reveal: {
    tag: 'Revealed', title: 'Actually, this is a flight-dynamics simulation',
    body: 'Every second you just flew was integrated 240 times: lift and drag computed separately for every surface, a rigid body with 6 degrees of freedom, air density that changes with altitude, a plane that can stall and can come apart. Bottom left is the <b>engine</b> (magenta = the lever you set, green = the speed the engine has actually reached); bottom right is the <b>multi-function display</b>, press V to change page: flight envelope, structural loads, flight-control surfaces. Try <b>F</b> for force arrows, <b>K</b> for the stability lab, <b>L</b> to turn the flight computer off. <b>The X-29 is unlocked</b> (press 6).',
  },
  structure: {
    tag: 'Structure', title: 'Limit load and ultimate load',
    body: 'Every aircraft has a <b>V-n diagram</b> (its manoeuvring envelope): at low speed the stall limits you, at high speed the structure does. Beyond the <b>limit load</b> the metal yields and the <b>deformation is permanent</b> — a bent wing does not spring back, and the aircraft pulls to one side from then on. Beyond <b>1.5 times</b> that (the ultimate load; the safety factor comes from the airworthiness rules) it breaks. <b>Pulling while rolling</b> is the most dangerous: the rising wing carries the extra load, which is why the flight computer lowers the G limit automatically during a roll.',
  },
  flutter: {
    tag: 'Structure', title: 'Flutter',
    body: 'Beyond the <b>never-exceed speed V_NE</b>, the aerodynamic forces and the elasticity of the structure start feeding each other energy: the surface twists → the lift changes → it twists further. The amplitude grows exponentially within seconds, and the tail is usually the first thing to go. A real aircraft\'s V_NE is set mostly by flutter flight tests — the test pilot speeds up a little at a time while the damping of the vibration is monitored, and stops when it approaches zero.',
  },
  fatigue: {
    tag: 'Structure', title: 'Fatigue · Miner\'s rule',
    body: 'It breaks below the limit load too, only slowly. Every load cycle uses up 1/N of the life (the <b>S-N curve</b>: the bigger the load, the smaller N, roughly a power law). When the sum <b>D = Σ nᵢ/Nᵢ</b> reaches 1 a crack appears and the strength starts to fall (<b>Palmgren–Miner linear damage accumulation</b>). Real cycles are extracted from the load history by <b>rainflow counting</b>. Time is compressed here: a minute at limit load ≈ a lifetime.',
  },
  damaged: {
    tag: 'Flight control', title: 'Flying damaged: how much does the computer know?',
    body: 'One damage, four computers: the <b>oracle</b> (reads the simulator directly; does not exist in real life); <b>A, nominal model</b> (still computes for an intact aircraft → leaves a steady-state error); <b>B, adaptive</b> (RLS estimates the model residual and the change in control power online: it drifts first, then converges); <b>C, INDI</b> (does not predict moments at all; it takes the angular acceleration measured by the gyros and corrects incrementally — insensitive to damage by construction). Shoot a surface off in the lab and try each in turn.',
  },
  aeroelastic: {
    tag: 'Structure', title: 'Aeroelasticity',
    body: 'A wing is not a rigid body: lift acts ahead of the <b>elastic axis</b> → twists the leading edge up → more angle of attack → more lift. At a dynamic pressure q_D the torsional stiffness is cancelled out: <b>divergence</b>. Aileron lift acts behind the elastic axis → twists the wing the other way, and at high speed that cancels the aileron itself: <b>aileron reversal</b> (stick right, roll left). Bending and torsion trade energy through the lagging aerodynamic forces: <b>flutter</b>. A fly-by-wire computer also "sees" the wing vibrating through its gyros and tries to correct it — <b>aeroservoelasticity</b>, which is why every fly-by-wire aircraft has <b>structural notch filters</b> on its gyro signals.',
  },
  ridge: {
    tag: 'Weather', title: 'Ridge lift',
    body: 'Wind meets a windward slope and is forced upward: <b>w ≈ V·∇h</b> (the wind velocity dotted with the terrain slope). Fly along the windward face of a ridge and a glider can stay up indefinitely — that is <b>ridge soaring</b>. The lee side is the opposite: sink and turbulence. Never approach a ridge low from its lee side.',
  },
  wave: {
    tag: 'Weather', title: 'Mountain wave (lee wave)',
    body: 'Stable air that has crossed a mountain range bounces up and down like a spring and lines up downwind as a train of <b>standing waves</b>, with wavelength <b>λ = 2πU/N</b> (U is the wind speed, N the atmosphere\'s <b>Brunt–Väisälä (buoyancy) frequency</b>). The rising part of the wave is smooth, strong, and reaches far above the summits — the glider altitude record (Perlan 2, about 23 km) was flown this way. See that flat band of <b>wave cloud</b> behind the mountains, lying across the wind and not moving? It sits on the crest (in the real world it is often polished into a smooth lens, a <b>lenticular cloud</b>): fly on its upwind side. The stronger the wind, the stronger the wave; autumn and winter are best.',
  },
  degrade: {
    tag: 'Flight control', title: 'Degraded law',
    body: 'When the computer finds it should no longer be in full charge — it has left the envelope it was designed for, or two sensors disagree — it <b>steps down a level</b>: protections off, the stick connected more directly to the surfaces, and it tells you so plainly. Airbus\'s Normal → Alternate → Direct is this ladder. The principle behind it: <b>better to help less than to help wrongly</b>. A system that trusts a single sensor cannot do this; it will go on believing the broken one.',
  },
  pio: {
    tag: 'Flight control', title: 'Pilot-induced oscillation (PIO)',
    body: 'When there is a <b>delay</b> between moving the stick and the aircraft starting to respond, what you see is always the past: you make a correction, nothing happens yet, so you add more; when it does move it overshoots, and you reverse. The delay eats the <b>phase margin</b> of the loop made of you and the aircraft, and the more you correct, the worse it wobbles. Actuator <b>rate limiting</b> is worse still — once it saturates, the effective delay suddenly jumps. The YF-22 (1992) and the Gripen prototypes (1989, 1993) all crashed this way. The cure is often counter-intuitive: <b>let go</b>.',
  },
  cobra: {
    tag: 'Flight control', title: 'Pugachev\'s Cobra',
    body: 'The angle-of-attack limiter normally keeps you below the stall. <b>Override</b> it and haul back: within a second the nose pitches past 90°, the whole aircraft stands up against the wind like a plank, and the speed collapses; push forward and the nose falls back. Two things make it possible: <b>the tailplane still has a nose-down moment at high angle of attack</b> (otherwise it is a deep stall, with no way back), and the entry speed is not too high (otherwise the G breaks the structure first). The Su-27 first flew it in public at the Paris Air Show in 1989.',
  },
  propeller: {
    tag: 'Engine', title: 'Left-turning tendencies',
    body: 'At high power and low speed a propeller aircraft wanders left by itself, for several reasons at once: <b>torque</b> — the engine twists the propeller clockwise, so the propeller twists the airframe the other way and it rolls left; <b>P-factor</b> — with the nose up, the down-going blade meets the air at a higher angle, the thrust moves off-centre to the right, and the nose yaws left; <b>spiralling slipstream</b> — the rotating slipstream strikes the fin from the left. Aircraft are built "crooked" on purpose (an offset fin, a fixed trim tab) so that all this cancels at cruise power and cruise speed only: on take-off and in the climb you need right rudder, and in a dive with the throttle closed it pulls right instead. The slipstream also blows on the tail: at low speed and high power the controls are livelier than the airspeed suggests. In NORMAL law the computer is holding the rudder for you; press <b>L</b> for DIRECT and feel it yourself.',
  },
  dynStall: {
    tag: 'Aerodynamics', title: 'Dynamic stall',
    body: 'When the angle of attack changes quickly the flow has no time to separate: the wing goes past its static stall angle still gaining lift, and then lets go <b>all at once</b>; on the way back down the flow has no time to re-attach, and the lift stays below the static curve — a <b>hysteresis loop</b>. That is why a snatched pull gives more G for a moment than the steady numbers say, and the structure may give up first. Here every surface carries a <b>separation</b> state that chases its static value over a few "chord-passage times" (c/V) — the <b>Goman–Khrabrov</b> model. Helicopter blades, wind-turbine blades and the Cobra all have to live with it.',
  },
  turbulence: {
    tag: 'Weather', title: 'Turbulence',
    body: 'Air is not smooth. The gusts here are a <b>frozen turbulence field</b> drifting with the wind, with the intensity and scales of the <b>Dryden</b> model: small, choppy eddies near the ground and long swells high up; stronger in the lee of ridges, in rotors and at the edges of thermals. Every surface takes the gust at its own position, so a gust that differs between the wings rolls you, and one that reaches the tail a moment later pitches you. An upward gust w adds about <b>Δn ≈ ρ·V·C_Lα·w / (2·W/S)</b> of load factor: the faster you fly, the rougher the ride, and the lighter the <b>wing loading</b>, the rougher too. Which is why you slow down below the <b>manoeuvring speed V_A</b> in rough air.',
  },
  hinge: {
    tag: 'Controls', title: 'Hinge moments',
    body: 'On an aircraft with no boost, your arms move the surfaces. The <b>hinge moment</b> the air puts on a control surface goes with dynamic pressure ½ρV²: double the speed, and the same deflection takes four times the force. Past a certain speed you cannot get full travel any more — the deflection available falls as 1/q, and the roll rate goes down instead of up. The Second World War Zero\'s ailerons became almost immovable at high speed, and its opponents escaped by diving to build speed. The cures came one after another: <b>trim tabs</b> and aerodynamic balance → <b>hydraulic boost</b> → fully powered, irreversible controls → <b>fly-by-wire</b>. A trim tab does not need muscle: whatever you hold for long, it slowly takes over.',
  },
  rotor: {
    tag: 'Weather', title: 'Rotor',
    body: 'Directly under the first wave crest and below ridge height, the air rolls up into a drum: severe turbulence. In real flying this has torn aircraft apart. Climb above ridge height into the laminar part of the wave and it turns smooth.',
  },
  densityAlt: {
    tag: 'Performance', title: 'Density altitude',
    body: 'The ground here is {alt} m up, and the air is only {pct}% as dense as at sea level. Lift and thrust are both proportional to ρ: for the same indicated airspeed (IAS) the true airspeed (TAS) is higher; the take-off roll is longer, the climb slower, and propellers and piston engines run out of breath. This is why high airfields restrict take-off weight in summer. Switch to a piston aircraft and try the climb rate here.',
  },
  lab: {
    tag: 'Stability', title: 'Static margin and the root locus',
    body: '<b>Static margin</b> = the distance from the centre of gravity to the neutral point. &gt;0 is a ball in a bowl, &lt;0 a ball on a hilltop. Drag the CG slider and watch the two <b>short-period</b> poles: a complex-conjugate pair → merging on the real axis → one crossing the imaginary axis into the right half-plane. These are the eigenvalues of the A matrix.',
  },
  crater: {
    tag: 'Impact', title: 'Impact craters',
    body: 'How big the crater is follows the <b>π-group scaling</b> of planetary science: the mass of what arrives, the <b>component of its speed into the ground</b>, and the density and strength of the ground. Sand and snow give way easily; hard rock hardly at all. But an aircraft is not a meteorite: thin aluminium on firm soil just crumples, and only something as dense and hard as the <b>engine</b> goes in — real accident sites look just like that, the engine buried and the airframe spread on the surface. Come in flat and the normal speed is small: a shallow, long scar, with the wreckage thrown out along the heading. Investigators work <b>backwards</b> from that to the angle and speed of the impact. The scaling laws were measured at kilometres per second: on an aircraft they are an extrapolation, not a measurement.',
  },
  slide: {
    tag: 'Impact', title: 'Avalanches and rockfall',
    body: 'Snow slopes between 30° and 45° are the dangerous ones: steeper and the snow never stays, flatter and it will not slide. One skier is enough to break a slab loose; what is released then is the <b>slope\'s own potential energy</b>, orders of magnitude more than the impact brought. Here the slab is cut into parcels that slide over the terrain under the <b>Voellmy friction law</b>: deceleration = μ·g·cosθ + g·v²/(ξ·h). The dry term decides where it stops (only where the slope\'s tangent is below μ), the velocity-squared term how fast it gets — around a hundred kilometres an hour. Shouting almost never sets one off: sound pressure is far below the stress it takes. Rocks knocked loose on a steep face are the same story: gravity does the work.',
  },
  splash: {
    tag: 'Impact', title: 'Water entry',
    body: 'At speed, water is as hard as the ground: dynamic pressure is ½ρv², and water is 800 times as dense as air. The entry opens a <b>cavity</b> and throws up a crown around it; when the cavity closes, a column shoots up from the middle (a Worthington jet). The rings that follow do not spread at one speed: gravity waves on deep water are <b>dispersive</b>, ω² = g·k, so the longer the wave the faster it travels — long waves lead, short ones trail, and the rings keep drawing apart. This is the Cauchy–Poisson solution for a point disturbance: at time t and distance r the wavenumber is k = g·t²/(4r²). The bigger the cavity, the longer the dominant wave and the faster the rings.',
  },
};
