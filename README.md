# the Flying airplane · 3.7

A low-poly aeroplane over an infinite, season-cycling world, collecting energy orbs. It looks like a
toy and is one — on top of a real flight-dynamics simulation: 6-DOF strip aerodynamics, fly-by-wire
with a control-law workbench you can retune in flight, structural damage and aeroelasticity,
terrain-driven wind, a climate-coherent procedural world, and ground that keeps the mark of
whatever hits it.

```
npm install
npm run build        # -> dist/  (static, no server logic)
npm run serve        # http://localhost:8080
npm run test:flight  # headless flight-model test bench (Node)
npm run validate     # the simulation against published figures for the real aircraft
npm run test:impact  # what each aircraft does to each kind of ground
npm run test:cockpit # nothing of the aircraft inside the near plane of the cockpit view
npm run test:start   # every aircraft starts in trim, and stays in its envelope hands-off
```

Playable build: https://cyfine.github.io/flying-airplane-game/ (deployed from `main` by
`.github/workflows/pages.yml`).

The four season tracks live in `music/` (`Spring.mp3`, `Summer.mp3`, `Fall.mp3`, `Winter.mp3`); the build copies them into `dist/music/`.

## What is in it

| | |
|---|---|
| Flight | 6-DOF rigid body, per-surface aerodynamics (lift curve, stall, induced drag, ground effect), inertia tensor from parts |
| Control | smoothed control surfaces, optional fly-by-wire: flight-path hold, turn coordination, wing leveller, 4.5 g limiter |
| Terrain | domain-warped continents + ridged mountains + hills + beach shaping, generated in Web Workers |
| Collision | exact per-triangle terrain heights, tree canopy/trunk hits, water entry, ice |
| Damage | per-part health; wings, tail, gear, engine detach; asymmetric lift makes a one-winged plane roll |
| Destruction | every part becomes a rigid body (impulse contacts, Coulomb friction, buoyancy), burning wreckage, falling trees |
| Water | Gerstner waves, Beer–Lambert absorption, refraction, depth-based shore foam, ripples from splashes and wake, freezes in winter |
| Seasons | 75 s seasons, palette blended through shared uniforms, music streamed and cross-faded |
| Trees | 2 instanced draws for ~20k trees, swap-remove slot allocator, near-field shadow proxy |
| Loop | fixed 120 Hz physics (240 Hz aircraft sub-steps) + render interpolation |
| Rendering | HDR → water/particles with depth → bloom → ACES → FXAA, dynamic resolution |
| Audio | engine, wind, stall horn, GPWS, explosions all synthesised; music re-encoded 128 kbps and streamed |

## Aircraft (keys 1–6)

Every aircraft is one data table in `src/aircraft/types/` — parts (mass, box), lifting surfaces
(area, aspect ratio, lift slope, stall angle, incidence, control mixing), collision probes, engine
and camera. The physics code is identical for all five; only the numbers differ.
Measured with `npm run test:flight`:

| | glide | roll rate | top speed | static margin | character |
|---|---|---|---|---|---|
| **Aviator** | 7:1 | 108°/s | 318 km/h | 27 cm | stable taildragger |
| **Sailplane** | **34:1** | 58°/s | — | 18 cm | AR 29, no engine; soar in thermals and ridge lift; adverse yaw |
| **Extra** | 6:1 | **375°/s** | 369 km/h | **11 cm** | symmetric wing, 315 hp on 760 kg (the Extra 330SC's numbers), assist off by default |
| **Delta** | 4.5:1 | 102°/s | **786 km/h** | 27 cm | tailless, elevons (pitch+roll mixing), slow-spooling turbofan, afterburner |
| **Otter** | 7:1 | 81°/s | 268 km/h | 48 cm | floatplane: displacement hump → planing on the step → lift-off |
| **X-29** | — | 178°/s (FBW) | — | **−78 cm (−35 % MAC)** | forward-swept wing, all-moving canards; open-loop T₂ ≈ 0.3 s — flyable only with the computer |

(margins after adding downwash; see `npm run test:fbw`)

* **Auto-trim**: on load, two nested bisections find the elevator trim where the pitching moment
  is zero *and* lift equals weight at the type's design speed; the same evaluation reports the
  static margin (distance from CG to neutral point).
* **Air mass** (`world/AirMass.js`): seasonal wind with a gusty boundary layer, ridge lift
  `w = V_wind · ∇h`, and thermals (Gaussian core + sinking ring, life cycles, leaning downwind).
  Cumulus clouds are parked on top of the strongest thermals. Aerodynamics use velocity relative to
  the air, so airspeed ≠ groundspeed and crosswinds are real.
* **Total-energy variometer** for the sailplane: beeps on `d(h + v²/2g)/dt`, so pulling up
  doesn't fake a climb.

## 3.7 — flown as built

Two things made some aircraft harder to fly than the real ones, and neither was the aircraft.

**Every flight now starts in trim.** A start in the air used to be a speed, a height and 70–75 %
throttle, whatever the aircraft and wherever it was: every type began by accelerating, most with a
jolt. The U-2 holds 19 km on 33 % throttle; on 70 % it went through its Mach limit in under a
minute with nobody touching it. `FlightModel.levelState` now solves the state an aeroplane
that has been flying a while is in — the angle of attack that carries the weight, the trim that
balances it there, the throttle that holds the speed — and the start uses it:

- a glider, or anything without the power for level flight, starts in its glide;
- a hang glider has nothing to trim with, so it starts at the one speed it flies at hands-off;
- the propeller's slipstream on the tail and the thrust's share of the weight are in the balance;
- craft that start low are trimmed in ground effect, at the height of their own centre of gravity;
- with elastic wings on, the wing is in the shape its load gives it (a wing that washes out under
  load is trimmed washed out);
- the speed is through the air: the start moves with the wind;
- a type switched in at a height where its own start speed would not carry it starts at the same
  dynamic pressure instead, short of its Mach limit.

| hands off, from the start | controls | throttle | first 2 s | after 60 s | before: after 60 s |
|---|---|---|---|---|---|
| U-2, 684 km/h at 19 km | cables | 33 % | 1.00 g | ±0 km/h, ±0 m, Mach 0.64 (limit 0.72) | +16 % speed, through the Mach limit |
| Flanker, 720 km/h | fly-by-wire | 28 % | 0.99–1.00 g | ±0 | 0.54–1.54 g at the start, +61 % speed |
| Delta, 540 km/h | fly-by-wire | 35 % | 1.00 g | ±0 | 0.69–1.31 g at the start, +51 % speed |
| Aviator, 209 km/h | fly-by-wire | 32 % | 0.98–1.01 g | ±0 | +38 % speed |
| Ekranoplan, 414 km/h at 4.5 m | dampers | 68 % | 1.00 g | ±0 | +12 % speed |
| Albatross, 23 km/h at 4 m | cables | 91 % of the pilot | 1.00 g | ±0 | — |
| Sailplane, 108 km/h | fly-by-wire | — | 0.99–1.00 g | 1.8° glide | — |

**Each aircraft has the flight controls the real one has.** Three had been given a fly-by-wire
computer they never had:

| | as built | default law |
|---|---|---|
| U-2 | unboosted manual controls (and an autopilot with Mach hold, which is not modelled) | DIRECT |
| Gossamer Albatross | an all-moving canard, and wires that warp the wing | DIRECT |
| Ekranoplan | the pilot's controls, with an analogue autopilot for damping and stabilisation | SAS (dampers) |
| Flanker, X-29 | fly-by-wire | NORMAL, as before |
| Camel, Extra, Wright Flyer, hang glider | cables, wires, the pilot's weight | DIRECT, as before |

The computer is still there for whoever wants it — the Wright Flyer has always had one on request:
`L` steps through the laws (now in the simple display too), `U` opens the workbench. A hint says so
the first time each of these is flown. The invented types (Aviator, Sailplane, Delta, Otter) keep theirs.

What cables mean on the U-2 at 19 km: the true airspeed is 3.4 times what the wing feels, so the same
aileron gives 2.3 times the roll rate it gives at 3 km — half stick for three seconds is 92° of bank,
and from there it is a spiral through Mach 0.9. Small inputs, as in the real one.

Two things in the computer were wrong at height, and showed as soon as it was no longer the default:

- **Overspeed protection** (off in the house design, on in the Airbus and Boeing presets) compared
  true airspeed with V_NE, which is an equivalent airspeed, and knew nothing of Mach. On the U-2 at
  19 km it was permanently on; at 3 km it came in 14 % early. It now compares equivalent airspeed with V_NE and
  Mach with the Mach limit.
- **The angle-of-attack limit** was the wing's low-speed one. On the U-2 the stall angle falls with
  Mach (that is the other wall of the coffin corner), so at Mach 0.65 the computer's limit was above
  the stall: half stick back for four seconds at 19 km and it pulled the wing into the buffet,
  dropped a wing, and came out 4 km lower past its Mach limit. The limit now falls with Mach as the
  wing's does; the same pull gives 1.07 g and no stall, and the workbench rates the U-2 Level 1 in
  five of six presets (four of the six had been Level 4).

`npm run test:start` starts every aircraft as the game does, lets go for a minute, and checks that
the first two seconds are an equilibrium and that the aircraft stays inside its envelope — except
the three that would not have in real life either (the Camel, the Wright Flyer and, rolling off
under its propeller's torque, the Extra), which are reported and not failed.

## 3.6 — a director for the camera

The cinematic view and everything after a crash now belong to a small director (`camera/Director.js`)
that decides where the camera stands, holds each shot for a few seconds, and only stands where it
can see.

**In flight** (camera key → Cinematic): a fly-by from a tripod ahead and to the side, a camera ship
keeping station alongside, and an onboard view from off a wingtip. The old view planted its tripod
3.5 seconds ahead and re-planted it whenever the aircraft was more than 650 m away — which for a
fast jet was every frame. The tripod now stands far enough to the side that the pan stays near one
radian a second at any speed, and the lens is eased instead of pumped.

| cinematic, 36 s with a turn | aircraft in frame | cuts | pan, 95th percentile | fastest pan |
|---|---|---|---|---|
| Aviator, 170 km/h | 100 % | 7 | 41 °/s | 55 °/s |
| Delta, 420 → 720 km/h | 100 % | 7 | 34 °/s | 54 °/s |
| Flanker, 900 → 1140 km/h | 100 % | 7 | 26 °/s | 43 °/s |

**After a crash** the camera no longer rides the wreck into the smoke. It cuts to a witness tripod
off to one side (chosen to see the place and the air above it, with no tree in front of the lens and
the sun behind if it can), then follows what there is to look at: the piece that is still falling
after a break-up in the air, the avalanche if the impact set one off, the trail back from where the
wreck stopped, a slow orbit, the view from above. A drag takes hold of it, the wheel zooms, and the
camera key steps to the next view; from then on it stays where it is put. The crash text moves to
the top of the screen and the dead speed readout goes, so the middle is left to the picture.

`tools/camera-test.py` flies or crashes an aircraft and reports framing, pan rates and cuts.

Three things that showed as blocks on the ground or the water went with this:

- Ground near a scar was drawn as a finer grid that took its own colour and went from facets to
  smooth shading sooner than the ground around it: from the air, a smooth square. Each fine facet
  now takes the paint of the coarse triangle it lies in, so untouched ground looks exactly as it did.
- The sun's shadow map is a square around the aircraft; with a low sun over forest its edge showed
  as a dark square travelling with the aircraft, most of all from a camera standing back. Shadows
  now fade out on a circle before the edge, and the map follows what the camera is looking at closely.
- Ring waves laid foam wherever they were high; now only where they are steep.

And one from the pilot's seat (3.6.1): the aircraft's own skin, where it came closer to the eye than
the camera's near plane, was cut away, and the ground showed through a slit along the bottom of
the screen — the Flanker, the floatplane and the Camel. The eye sits a little higher in two of them
and the near plane is closer (0.2 m with a reversed depth buffer, 0.4 m without).
`npm run test:cockpit` casts rays from every aircraft's seat and fails if any skin is inside it.

## 3.5 — what a crash does to the ground

A crash now leaves the scar its energy, angle and ground allow, and the scar stays: it is there
when you fly back, and the next time you open the game (Settings → Impact scars → Smooth over).

**How big.** Crater volume comes from the π-group scaling of impact cratering (Holsapple 1993, in
the form and with the constants tabulated in Singer et al. 2020, arXiv:2008.10132, table S1):

```
π_V = K1 { π2 (ρ/δ)^((6ν−2−μ)/3μ) + [ K2 π3 (ρ/δ)^((6ν−2)/3μ) ]^((2+μ)/2) }^(−3μ/(2+μ))
π_V = ρV/m     π2 = g·a/U²     π3 = Y/(ρU²)        U = the speed INTO the ground
```

| dive at cruise speed | energy | soil | sand | rock | 0.5 m of snow over soil |
|---|---|---|---|---|---|
| Albatross, 22 km/h | 2 kJ | — | 0.8 m, a dent | — | 0.6 m |
| Aviator, 187 km/h | 1.2 MJ ≈ 0.3 kg TNT | 1.5 m wide, 0.3 deep | 3.1 × 0.5 | 0.7 × 0.1 | 3.6 m pan + a pit in the soil |
| Delta, 414 km/h | 38 MJ ≈ 9 kg | 5.0 × 1.0 | 6.9 × 1.1 | 1.8 × 0.3 | 8.6 m pan + pit |
| Flanker, 504 km/h | 219 MJ ≈ 52 kg | 8.7 × 1.8 | 10.8 × 1.8 | 3.4 × 0.5 | 14 m pan + pit |
| Ekranoplan, 432 km/h | 1.9 GJ ≈ 454 kg | 16.7 × 3.5 | 20.0 × 3.3 | 5.1 × 0.7 | 27 m pan + pit |

Those laws were measured at kilometres per second, where anything is a point source. An airframe at
50 m/s is not, so each part couples to the ground only as far as the pressure it can exert (its
crush strength plus its momentum flux δU²) exceeds the ground's strength: at 30 m/s onto soil the
engine digs 60 litres and the airframe around it nothing. That coupling, the densities and crush
strengths of the parts, and everything about snow (its depth included — the world only knows where
snow is) are estimates of ours. Nothing here is validated against accident data.

**Formula or simulation.**

| | how | |
|---|---|---|
| Bowl, rim, blanket | computed once at the moment of impact | depth = 0.14–0.25 × diameter by ground; what is dug out comes down again around the rim, thinning as r⁻³ (volumes check in `npm run test:impact`); elongated and thrown downrange when it comes in flat |
| Snow | layered | the snow crater is as wide as the law says but no deeper than the snow; what arrives shares its momentum with the snow under its footprint and digs into the ground below with what is left |
| Wreckage | rigid bodies, as before | grip and bounce now depend on the ground; a piece that comes down hard digs its own pit by the same law, one that slides through snow or sand sinks until the ground carries it and leaves a track |
| Ejecta | ballistic particles | thrown at 45° ± with √(g·r), so that they land where the blanket formula piles the soil up |
| Water | cavity from the same law (water's constants) | crown, then the jet when the cavity closes after ≈√(R/g); rings are the Cauchy–Poisson solution, `k = g·t²/4r²`: dispersive, long waves first, wavelength set by the cavity |
| Avalanche | parcels under the Voellmy friction law, `μ·g·cosθ + g·v²/(ξ·h)` | released by an impact on 28–55° snow at least 0.45 m deep; leaves the hollow where the slab lay and the deposit where it stopped (packed 250 → 450 kg/m³), takes trees with it. On a plain test slope it comes close to the Voellmy limit speed, stops on the runout and conserves its volume (`node tools/avalanche-test.mjs`) |
| Rockfall | rigid bodies | boulders worked loose on rock steeper than 35° |
| Trees | rigid bodies, as before | the ones inside the crater go with it; a large impact flattens the ones around |

The scars are a list of analytic stamps (`world/Scars.js`): the height the physics stands on and the
mesh you see are both the terrain plus their sum. A terrain cell (8 m) touched by a stamp is drawn
as a 0.5 m grid instead (`world/scarMesh.js`), with the same shader. The record is kept in
`localStorage` (up to 1000 stamps; the oldest crash goes first), and snow scars melt with the snow.

With the full instruments a crash ends in an **impact report** (energy, TNT equivalent, angle,
ground, crater, how much of the mass went in, how far the wreckage went, the avalanche if there was
one); with the toy ones, in one line of it. Three knowledge cards go with it.

`tools/impact-shots.py` crashes a chosen aircraft into a chosen kind of ground and photographs it.

One old bug went with this: a first touch on the second physics substep was never examined for an
impact, so about half of all hard arrivals were not called crashes until something else touched.

What is **not** there: ice breaking under an impact, craters that fill with water, any change to
the far (coarser) terrain meshes, and tracks from the aircraft's own wheels.

## 3.4 — four missing effects, and a check against the real aircraft

**What was missing from the equations** (each can be provoked on its own with `npm run test:phenomena`):

| | what it is | what you see |
|---|---|---|
| Propeller | actuator disc: `T = 2ρA(V + w)w` gives the slipstream; shaft torque `Q = P/Ω` reacts on the airframe; P-factor moves the thrust off-centre by about `3·V⊥/Ω`; the swirl meets the fin from one side. The airframe is *rigged* (fixed tabs, moments ∝ q) to cancel all that at cruise power and speed only | pulls left at full power and low speed, right in a fast glide at idle; the tail is livelier at low speed with power on (full elevator on the trainer at 80 km/h: 2.5 → 7.8 kN·m) |
| Dynamic stall | Goman–Khrabrov: the separation on every surface is a state, `τ₁ẋ + x = x₀(α − τ₂α̇)`, with τ a few chord-passage times. The static curve is untouched | a snatched pull keeps its lift past the static stall (C_Lmax 1.31 → 1.8 at 30°/s) and loses it late on the way back: more G for a moment than the steady numbers say |
| Turbulence | a frozen field drifting with the wind, built from four octaves of 3D noise weighted by the Dryden spectrum; intensity and scale lengths from MIL-F-8785C (σ_w = 0.1·W₂₀, L_w = h), plus slopes, rotors and thermals. Every surface samples it at its own position | bumps; a gust that differs between the wings rolls you, one that reaches the tail late pitches you. Settings → Turbulence |
| Hinge moments | on types with cables (`manual: { vFull }`) the deflection the pilot can hold falls as 1/q beyond `vFull`; what is held for long is taken over by the trim tab | roll rate peaks and then falls with speed (Camel: 99°/s at 156 km/h, 81°/s at 259); `STIFF 62%` on the annunciator |

NORMAL law absorbs all four (its numbers in `npm run test:fbw` barely move); on the ground and on the
water it now also holds the rudder against the propeller and keeps the nose from digging in, which
is what the stick-back, right-rudder take-off of a real propeller aircraft amounts to. Fly DIRECT
to feel them.

**Does it match the real aircraft?** `npm run validate` flies every type that stands for a real
aircraft and compares what it measures with published figures (`src/aircraft/reference.js`, each
with its sources): mass, wing area, span, stall and top speed, climb, ceiling, roll rate, engine
power or thrust, static margin. Top speed is where the specific excess power reaches zero, climb its
maximum, the ceiling where that maximum falls to 0.5 m/s.

```
44 of 45 within tolerance, 1 understood and left alone (~)
```

Getting there changed three aircraft: the Extra had about 2.4 times its real power (now 315 hp
through a 2 m actuator disc, and the drag to reach 369 km/h on it); the Camel and the Wright Flyer
got their real power (130 hp and 12 hp) with an unsupercharged engine's altitude lapse, and the
Camel a biplane's span efficiency. Propeller thrust for these is `0.85·P = T·(V + w)` instead of a
straight line. The one figure left alone is the Albatross's 29 km/h: a sprint, and the model's pilot
only has the power a person can keep up for minutes.

What the comparison does **not** cover: anything supersonic (the aerodynamics stop at the transonic
drag rise), and the two toy types (Aviator, Otter), which keep about three times a real light
aircraft's thrust on purpose — their propeller effects are scaled back to a real one's share.

## 3.3 — two languages (`src/i18n/`)

English by default, Chinese one click away: the link under the start button, Settings → Language,
or `?lang=zh` / `?lang=en` in the address. The choice is remembered.

The Chinese strings stay in the code as they were written and double as the keys, gettext-style;
`i18n/en.js` is a dictionary on top, and `i18n/cards.en.js` holds the knowledge cards whole.

| in the code | how it is translated |
|---|---|
| text that lands in the page (templates, `textContent`, toasts, `title` / `aria-label`) | an observer looks each text node up as it lands and remembers the source, so the language switches in place, both ways |
| `` Tf`已配平到 ${v} km/h` `` | one key with `{}` per value (`{0}` `{1}` to reorder) |
| `T('…')` | canvas text, and text rebuilt every frame |
| a label written in both languages (`推力 thrust`) | falls back to its own English half |

`npm run i18n` reads the source the way the game reads the screen and lists every string that is
missing, only guessed from a bilingual label, or no longer used; `tools/i18n-shots.py` walks the
whole interface in a headless browser and reports any Chinese still on screen in English mode.

## 3.2 — the flight-control workbench (key `U`)

The NORMAL law used to be one block of code. It is now a chain of five replaceable stages driven
by a **design** object (`aircraft/fcsDesigns.js`), and a panel docked beside the running game edits it:

| Stage | What it decides | Options |
|---|---|---|
| shape | raw stick → stick | keyboard ramp speed, expo, dead band |
| command | what the stick means | pitch: load factor · C\* · pitch rate · climb angle · direct; neutral: hold flight path · trim only · 1 g; C\*U speed stability; roll: rate · bank angle · direct; yaw: coordinated · damper · direct |
| protect | what the computer refuses | α, G, bank (hard / soft / off), pitch attitude, overspeed, α-floor, flare, G–α taper, on departure: recover · degrade · nothing; override switch |
| inner | wanted rotation → surfaces | model inversion (NDI/INDI, as before) or per-axis rate PI with or without q̄ gain scheduling |
| plant | hardware | transport delay, actuator speed, gyro noise, notch, sensor fault (stuck α vane, iced pitot) with or without cross-monitoring |

Presets reproduce publicly documented *behaviour*, not proprietary gains: house NDI (unchanged,
bit-identical in `tools/fbw-test.mjs`), Airbus style (C\*, hard limits +2.5/−1 g, 33°/67° bank, +30°/−15°
pitch, 15°/s roll, α-floor, flare, degrades when out of the envelope), Boeing style (C\*U with a trim
key `J`, soft limits that a held stick overrides), F-16 style (G command, 1 g neutral, G–α taper,
324°/s, no auto-recovery, MPO on `Space`), Su-27 style (pitch-only FBW, soft limiter, direct link on
`Space` — the Flanker does a cobra: α 84°, 465 → 295 km/h, `tools/cobra-test.mjs`), attitude mode
(stick = bank and climb angle, levels itself; the default on touch screens).

- **Bench** (`aircraft/FcsBench.js`): every change re-flies a pitch and a roll step on a clone of the
  aircraft at your speed and altitude, a few ms per frame, and reports equivalent delay, damping,
  CAP and roll time constant against simplified MIL-STD-1797 levels.
- **Ghost** (`aircraft/Ghost.js`): a translucent second aircraft that gets your stick inputs but flies
  another preset.
- **Experiments**: 150 ms+ of delay or a slow actuator → PIO; stuck α vane without monitoring → the
  protection pushes the nose down and keeps pushing; PID without scheduling → too hot fast, too lazy slow.
- **Input**: gamepad (standard mapping) and on-screen sticks on touch screens (`ui/Touch.js`).
- Designs persist, and travel as share codes (`FCS1.…`).

`node tools/fcs-presets.mjs`: every preset on every assisted aircraft (bench, 40 s hands-off, full pull,
full roll). Known limits: the PID inner loop has no model, so on statically unstable airframes
(X-29, Flanker) it overshoots its G limit — the panel says so; throttle-only flight is not modelled;
the gamepad path has not been tried on real hardware. SAS at full stick used to be replaced by the
saturation search (a bug); it is now stick + damping.

## 3.1 — the naturalness pass

3.0 was richer than 2.x and felt cruder. One cause, six symptoms: **parts of the picture were at
different levels of abstraction** — organic noise next to shapes drawn with a compass, a painted
far field next to sub-pixel grain, clouds made of cubes next to a smooth ellipsoid.

| Symptom | Cause | Fix |
|---|---|---|
| perfect circles (atolls, craters, lakes, buttes, icebergs) | every feature was a function of plain distance to its centre | `organic()`: distance measured in a randomly stretched, rotated frame and pushed in and out by noise scaled to the feature; an `inward` variant for basins that must stay inside their rim |
| straight seams between neighbouring towers / reefs | nearest-point Worley: the shape is cut where "nearest" changes | `eachPoint()`: evaluate every feature point in reach and merge (max) |
| moat-like rivers | level lines of plain noise are all closed loops | rivers = integer level lines of φ = u/P + noise (u across the drainage direction): long valleys that meander and rarely close |
| glacier next to desert next to home | a hand-picked ring of landforms around home | only home is fixed; temperature runs in latitude bands (cold north → temperate home → hot south, 90 km), each landform says how much it cares about temperature |
| the tropics freeze and snow over in winter | season uniforms were global | `seasonal(x, z)` (sines only, mirrored in GLSL and JS): ice, snow, autumn colours, petals and snowflakes only where the latitudes have seasons; the south keeps the summer palette |
| moiré and "little squares" on the sea from altitude | (1) four crossing wave trains of similar size draw a lattice; (2) waves finer than a pixel were still shaded; (3) a 24-bit depth buffer over 2 m…130 km cannot tell the surface from the seabed 20 km out | (1) a wind sea: 4 geometric waves + 6 shading-only wavelets within ±70° of one heading, amplitude modulated by gusts, crests bent by noise; (2) each wave fades out as the pixel footprint (`fwidth` of world xz) approaches its wavelength, and its slope variance goes into the glitter width instead; (3) reversed-Z float depth (`EXT_clip_control`), with a fallback that stops trusting water depth beyond ~6 km |
| grain from high altitude | flat shading + per-facet colour jitter on facets smaller than a pixel | shading follows on-screen facet size: flat where a facet is ≥ 5 px, smooth normal where it is ≤ 2 px; jitter and strata bands fade with distance; far levels drop detail finer than their mesh (`setPitch`) |
| flat far field, everything equally sharp | exp² fog thinned to nothing | haze with exponential height falloff integrated along the ray (`world/Haze.js`, replaces three's fog chunks): valleys sink into it, peaks stand clear, climbing clears the view |
| "flying saucers" | lenticulars drawn as smooth ellipsoid stacks | wave clouds are flat rafts of the same tumbled blocks as the cumulus, far fewer (W₀ ≥ 4.5, one per ridge) |
| sawtooth ridges and shorelines | every grid cell split along the same diagonal | each cell is split along its flatter diagonal (`diagAD`), same rule in the mesh and in collision |

3.1.1: structural damage (with fatigue) and aeroelasticity are **on by default** — breaking the
aeroplane is half the fun. In the simple HUD the first structural event, and any crash after one,
says that both can be switched off in the settings. Players still on the old defaults move over once.

`node tools/world-fuzz.mjs`: 320k samples at four pitches (no NaN), every lake rim holds water,
coarse-vs-fine height difference per level.

## 3.0 — a world worth exploring (`world/worldgen.js`, map key `N`)

The old world was one noise recipe everywhere: statistically the same island at every point.
An infinite world needs every layer to be a pure function of (x, z) that only looks a bounded
distance away; interesting terrain needs global structure. Both, by building coarse to fine:

| Layer | Scale | What it decides |
|---|---|---|
| climate | ~40 km | continentalness, temperature (north is cold), moisture |
| regions | 6.5 km | jittered Voronoi cells with wandering borders; each scores the 11 landforms against its climate and picks one. Border width grows with the height difference, so a plateau ends in an escarpment, not a wall |
| structure | 1–8 km | river network = zero contour of a noise field, distance to it = \|n\| / \|∇n\| (analytic simplex gradient); one landmark stamp per cell |
| detail | 8 m | eroded ridged noise (octaves damped by accumulated slope), strata terraces, dunes, Worley towers |

Landforms: archipelago (home, the 2.x terrain), river plains, alpine range, high plateau (1350 m:
density altitude is finally something you fly in), mesa & canyon (terraced red rock, river at the
bottom), fjords, karst towers, volcanic isles, sand sea, ocean & atolls, ice cap (shelf cliff, icebergs).
(3.0 hand-picked the ring of cells around home; since 3.1 only home is fixed and the climate decides the rest.)

Landmarks (stamps on top of the blended terrain): stratovolcano with a lava lake or a crater lake,
horn peak, tower butte, impact crater, tiankeng sinkhole with a slot gorge to fly through, holy
mountain + plateau lake, eye of the desert (Richat rings), blue hole, caldera island, nunatak.
Perched lakes are real water: `world.waterLevel(x, z)`, floatplanes can use them.

Rendering: four levels of detail of the same function (8 / 32 / 128 / 512 m cells, to ~80 km),
each discarded where the finer one is fully loaded, skirts against cracks; biome colour from two
per-vertex attribute sets (arid, red rock, basalt, lava, snow-line shift, jungle, woods); haze thins
with altitude; far plane 130 km; sea grid to the horizon.

Air tied to the terrain (`world/AirMass.js`): ridge lift at two scales, lee waves
(w = −W₀ sin(2πd/λ) e^(−d/3λ), λ = 2πU/N, found by scanning 10 km upwind for the governing crest),
rotor turbulence under the first crest, cloud base riding on the regional ground level,
lenticular clouds standing on the wave crests, plumes on volcanoes.

Exploration: `N` opens a map drawn by the terrain worker from the same function (click to fly
there); flying into a landform ticks it off the 11-item list, landmarks score too. New cards:
ridge lift, mountain wave, rotor, density altitude.

Checks: `node tools/world-map.mjs [cx cz span res out.png]` (PNG map; `STATS=12` for landform counts),
`node tools/world-stats.mjs` (height and slope distribution per landform — a heightfield cannot draw
faces much beyond 60°, so recipes are tuned against it), `node tools/air-check.mjs` (wave section),
`python3 tools/world-shots.py` / `tools/dive-shot.py` (fly-by and look-down screenshots).

Known limits: rivers are sea-level channels (no flowing mountain rivers); lakes exist only where a
landmark makes one; lee-wave strength is
scaled for play (real ones want 15 m/s of wind); LOD rings pop a little as they refine.

## 2.6 — avionics layer (Tab)

The pro layer is now a pilot's cockpit, not a data dump. Each element answers one question:

| Where | Question | How |
|---|---|---|
| FMA (top) | what mode am I in? | the law always; α-LIM / G-LIM / BANK / CHUTE / ENG OUT only while active |
| Engine strip (bottom-left) | did the thrust follow my lever? | lever (magenta) → N1 / RPM / pedal power (green, chasing a magenta tick) → thrust |
| MFD page 1 · V-n (`V`) | how much more can I pull? | live point in the V-n envelope (EAS), stall curves amber, G and V_NE limits red, margin in words |
| MFD page 2 · loads | what is about to break? | top view coloured by load / limit, yielded twist, detached parts ✕, fatigue |
| MFD page 3 · F/CTL | what are the surfaces doing? | deflection bars on the planform; stick (magenta) vs surfaces (green); law text |

Conventions borrowed from Boeing/Airbus: magenta = commanded, green = actual, amber = caution,
red = limit; a quiet screen means all is well ("dark cockpit"). The speed tape now shows IAS (≈ EAS);
TAS is printed under it. The toy layer's throttle bar fills with what the engine is actually giving,
with a tick where the lever is — spool lag without a word of jargon. Stability numbers moved to the lab (K).

## 2.5 — aeroelasticity and aeroservoelasticity (Settings → Aeroelasticity)

`aircraft/Aeroelastic.js`: every wing strip is a 2-DOF typical section (bending h, torsion θ about the
elastic axis; section CG x_θ behind it). Aero couples back through Δα = θ − ḣ/V − κ·tanΛ·h/y; two-term
Wagner lag (half the elastic lift at once, half with τ ≈ 1.7c/V) plus Theodorsen's non-circulatory
torsion damping. Torsional stiffness is *designed*: k_θ = q_D·A·C_Lα·a puts static divergence at a chosen
multiple of V_NE (reversal then follows at √(a/(a+d)) of it). The AC slides aft through the transonic
range, so divergence fades there. Strips sub-step 6× (1440 Hz) on aero linearised about the last full
evaluation. X-29: 30° forward sweep with composite tailoring (κ = 0.15; lab button turns it off).

Elastic wing ↔ airframe coupling (2.5.2, found on the Gossamer: 22 of 100 kg is wing, 1.2 Hz):
- the airframe receives the SAME Wagner-lagged elastic lift the wing carries (not a quasi-steady copy);
- the wing's inertial reaction −(mḧ − Sθ̈) goes back into the airframe, and each section feels the
  body's specific force (inertia relief);
- the elastic lift increment goes through the real stalling lift curve, not its tangent;
- wings carry a jig twist: built so the 1 g design-point flight shape is the rigid design shape;
- runaway threshold scales with the limit-load deflection (soft wings bend a lot legitimately).

The flight computer's models always see a RIGID wing (\`fm._fcsEval\`): it has no sensor for wing twist,
so elastic effects reach it only through the gyros and their notches. (Letting the NDI read the
simulator's instantaneous twist created a fake aeroservoelastic loop: Camel/Wright/trainer limit cycles.)

Flight computer sensor chain: gyros (+ optional noise) → two cascaded RBJ notches at the first bending
and torsion frequencies → control laws; INDI differentiates the filtered rates. Lab toggles: noise,
notch, tailoring, aeroelastic.

Tools: `flutter-scan.mjs` (passive flutter vs V_NE, 1 g hold, sustained-oscillation criterion),
`aeroelastic-test.mjs` (divergence/reversal), `ase-check.mjs` (computer × notch × noise),
`flutter-design.mjs` (mass-balance bisection), `bench.mjs` (cost: ~0.4 % of a 60 fps frame rigid,
see bench output for elastic).

## 2.4 — structures, fault-tolerant control, seven new aircraft

**Structure** (`aircraft/Structure.js`, setting: off · real · +fatigue). Allowable surface pressure
p_lim = n_limit·W/S; per-surface limit load L = p_lim·A·k. Beyond limit: yield — a permanent washout
twist that makes the aeroplane fly crooked; beyond 1.5× (ultimate): the part fails; above V_NE (EAS):
flutter builds until a tail surface lets go; Palmgren–Miner fatigue (S-N slope 3, game-compressed)
weakens surfaces. The FBW lowers its G limit while rolling (rolling-pull asymmetry). Creaks before it breaks.

**What the flight computer believes** (stability lab): NDI with τ_m(u) = τ_nom(u) + correction —
oracle (reads the simulator: a cheat), A nominal (undamaged design → steady-state error),
B adaptive (RLS on the torque residual and ΔB, λ = 0.995), C INDI (correction = measured I·ω̇ + ω×Iω
− τ_nom(act): incremental, insensitive to damage). Lab buttons shoot off part of a wing / pitch
surface / fin. `node tools/fcs-models.mjs` compares the four under identical damage.

**Aircraft** (13): + Flyer 1903 (canard, unstable, wing warping, contra-rotating pushers),
hang glider (no surfaces — weight shift moves the CG: τ = −d × F_aero), Camel (rotary engine:
gyroscopic −ω×h and torque reaction), Flanker (LERX, tailerons, ±15° TVC inside the aero model so NDI
uses it; DIRECT Cobra to ~60–80° α), Albatross (human power ηP/V, stamina), U-2 (19 km, Mach-dependent
C_Lmax: the coffin corner on the speed tape), Ekranoplan (span-scaled ground effect, 260 t).

Also fixed on the way: ISA above 11 km (was clamped — tropopause/stratosphere added), the trim solver
(grid + refine; the nested bisection failed on non-monotonic M(α)), ground effect now scales with span
for every aircraft (McCormick), FCS speed floors scale with each type, airborne starts begin in trim.

## Two layers (2.3)

**The toy** (default): title, score/fuel/season, one paper "pill" with speed, height and
throttle, friendly speech bubbles ("失速了！推一点杆，加油门"), three keys on the start screen.
**The instruments** (Tab): glass PFD, tapes, FCS and airframe panels, knowledge cards, stability lab.
The two layers are two materials — opaque paper + rounded Fredoka vs translucent glass + IBM Plex Mono —
so opening the instruments *feels* like lifting the lid. The first time is animated (a scan line wipes the
avionics in), explained by a card, and unlocks the X-29. Breadcrumbs in the toy layer point there
(after your first stall, after a few minutes of flying).

Esc opens the pause menu (resume · aircraft · settings · controls · respawn). Settings persist in
localStorage (`ui/Settings.js`): quality preset (dynamic-resolution cap, shadows, pixel ratio), FOV,
camera shake, master/music/effects volume, invert pitch, HUD layer, knowledge cards.

## Physics added in 2.2

* **ISA atmosphere**: density and speed of sound vs altitude; prop thrust ∝ σ, jet ∝ σ^0.7.
* **Compressibility**: Prandtl–Glauert lift slope, Lock's 4th-power wave-drag rise above M_crit,
  aerodynamic centre sliding from 25 % to 50 % chord through the transonic range.
* **Downwash** on tails: ε = 2·C_L/(π·AR) (dε/dα ≈ 0.4) — tails are less effective, margins shrink.
* **Actuators**: surfaces move at a finite rate; the FCS commands, the actuator follows.
* **Strip wings** for the X-29 (root stalls before tip — the forward-sweep signature).

## Flight control (`aircraft/FlightControl.js`) — key L, lab key K

| law | stick means | computer does |
|---|---|---|
| NORMAL | pitch → load factor Nz (neutral = hold flight path); roll → roll rate (neutral = hold bank) | NDI inner loop + α-limit (on α̇), G-limit, bank protection, turn coordination |
| SAS | surface deflection | adds rate damping only — an unstable airframe still diverges |
| DIRECT | surface deflection | nothing |

**Nonlinear dynamic inversion**: every tick, the control-effectiveness matrix B = ∂τ/∂u is
obtained by finite differences of the simulator's own aero model; the surfaces are set to
u = u₀ + B⁺(I·ω̇_des + ω×Iω − τ(u₀)). Same idea as computed-torque control of a robot arm.

### Departure recovery (2.2.1)

Switching an unstable airframe to DIRECT/SAS and back used to be unrecoverable. Three causes, three fixes:

1. **Model** — post-stall aerodynamics had the aeroplane tumbling forever (M(α) > 0 from 0° to 165°).
   Now separated strips push at mid-chord (flat plate), reversed flow at 75 % chord, and fuselage
   crossflow drag acts at the body's planform centroid with local flow (so it also damps rotation).
   `npm run test:cm` prints M(α) over ±180° for u = −1/0/+1.
2. **Law** — NORMAL (Nz, γ-hold) is a small-α law. Outside the envelope the FCS enters RECOVERY:
   kill rates → nose into the relative wind (α→0, β→0) → level. Deep-stall trap (static moment can't
   win) → automatic **pitch rocking** (F-16 MPO): push with the pitch motion, window the amplitude.
3. **Allocation** — at saturation the linear B is wrong (a stalled canard gives *less* moment with more
   deflection). Saturated axes are re-solved by a 1-D search over the real aero model.

X-29 also carries a **spin chute** (key G): ½ρV²·CdS at the tail, torn off above 60 kN (~380 km/h),
auto-jettisoned on recovery. `npm run test:recovery`: 40/40 random departures recovered,
median 7 s / ~1.3 km (≈ 6 s / 1.1 km with the chute) — so the X-29 now starts at 2500 m.

`aircraft/Stability.js` linearises the short-period mode at the current condition
(L_α, M_α, M_q by finite differences) → poles, ζ/ωn or time-to-double, static margin.
The HUD's stability lab plots the poles on the s-plane while you drag the CG.

## Teaching HUD

Canvas PFD (horizon, ladder, waterline vs flight-path marker — the gap *is* α, AoA indexer with
stall/limit marks, G meter with commanded Nz), speed tape with stall band at the current load
factor and V_md, altitude tape with terrain, FCS panel (stick vs actual surface per axis), airframe
panel (margin, T₂ or ζ/ωn, Ps = (T−D)V/W, Mach, ρ, downwash), and event-triggered knowledge cards.

## Architecture

```mermaid
graph TD
  main[main.js · Game loop] --> pipe[render/Pipeline]
  main --> plane[aircraft/Airplane]
  main --> world[world/World facade]
  main --> rig[camera/CameraRig]
  main --> hud[ui/Hud] & audio[audio/AudioEngine] & input[core/Input]
  plane --> fm[aircraft/FlightModel · physics only]
  plane --> model[aircraft/AirplaneModel · visuals only]
  fm -. queries .-> world
  world --> terrain[world/Terrain] --> worker[terrain.worker.js]
  terrain --> hf[world/heightfield · shared by worker + physics]
  world --> water[world/Water] & seasons[world/Seasons] & trees[world/TreeField]
  plane --> debris[physics/Debris] & fx[fx/Effects → fx/Particles]
  spec[aircraft/spec.js] --> fm & model
```

Rules the code follows:

* **One source of truth per concept.** `spec.js` defines parts once; mass, inertia, aerodynamics,
  collision probes, visuals and debris are derived from it. `heightfield.js` is the only definition
  of the terrain and runs identically in the worker and on the main thread.
* **Physics never imports rendering.** `FlightModel` and `Debris` talk to a five-method `World`
  interface (`groundHeight`, `groundNormal`, `waterHeight`, `iceFactor`, `forEachTreeNear`), which
  is why `tools/flight-test.mjs` can run them in Node with a flat fake world.
* **No allocation in hot loops.** Module-level scratch vectors.
* **All tunables in `config.js` / `spec.js`.**

## Flight model in one screen

For every lifting surface *s* (left/right wing, tailplane, fin):

```
v_s   = v + ω × r_s                    local airflow (rotation ⇒ damping for free)
α_s   = atan2(-v·n, v·f) + incidence + δ_control
C_L   = C_Lα·α (linear) → blends to 0.95·sin 2α past stall
C_D   = C_D0 + C_L²/(π e AR) + 1.15·sin²α
F_s   = ½ρ|v_s|² S (C_L·l̂ + C_D·d̂),   τ += r_s × F_s
```

Then thrust (fixed-pitch prop, falls off with speed), fuselage drag, gravity, gear spring-dampers,
hard-point penalty contacts, water buoyancy and drag. Integration is semi-implicit Euler for
translation and Euler's rigid-body equations `I·ω̇ = τ − ω × Iω` in the body frame.
Static stability, dihedral effect, weathervaning, spins and the roll of a one-winged plane all
emerge from this; none of it is scripted.

Press **F** in-game to draw the per-surface force vectors (red = stalled).
