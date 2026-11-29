/**
 * Published figures for the real aircraft behind the types, with where each came from.
 * tools/validate.mjs measures the same quantities in the simulation and prints the two side by
 * side — the simulator industry's way of earning trust (a qualification test guide), in miniature.
 *
 * Only quantities the model can honestly be asked about are listed: nothing supersonic (the
 * aerodynamics stop at the transonic drag rise), nothing that depends on systems that are not
 * modelled. `tol` is the fraction of the real value within which the simulation is called a match;
 * `accept` explains a difference that is understood and left alone.
 */
export const REFERENCE = {
  camel: {
    name: 'Sopwith F.1 Camel, 130 hp Clerget 9B',
    sources: ['https://www.museumofflight.org/aircraft/sopwith-camel-f1reproduction', 'https://ingeniumcanada.org/aviation/artifact/sopwith-2f1-ship-camel', 'https://migflug.com/afterburner/aircraft/sopwith-camel/'],
    mass: { real: 659, unit: 'kg', tol: 0.08, note: 'loaded' },
    wingArea: { real: 21.46, unit: 'm²', tol: 0.08, note: '231 sq ft, both wings' },
    span: { real: 8.53, unit: 'm', tol: 0.08 },
    vmax: { real: 183, unit: 'km/h', tol: 0.08, note: '113–115 mph at low level' },
    climb: { real: 5.1, unit: 'm/s', tol: 0.2, alt: 1000, note: '1,980 m in 6 min 25 s; simulated at 1,000 m, the middle of that climb' },
    ceiling: { real: 5790, unit: 'm', tol: 0.15 },
  },
  aerobatic: {
    name: 'Extra 330SC',
    sources: ['https://extraaircraft.com/330sc', 'https://www.aopa.org/news-and-media/all-news/2024/april/pilot/extra-330sx-great-expectations', 'https://planeandpilotmag.com/extra-330lt/'],
    mass: { real: 780, unit: 'kg', tol: 0.08, note: 'aerobatic category maximum' },
    wingArea: { real: 9.8, unit: 'm²', tol: 0.08 },
    span: { real: 7.5, unit: 'm', tol: 0.08 },
    stall: { real: 109, unit: 'km/h', tol: 0.1, note: '56–61 kt at 780 kg' },
    vmax: { real: 380, unit: 'km/h', tol: 0.1, note: '205 kt maximum cruise (330LT); V_NE is 407' },
    roll: { real: 400, unit: '°/s', tol: 0.15 },
    power: { real: 235, unit: 'kW', tol: 0.2, note: '315 hp; simulated: thrust × speed at the best-climb speed / 0.8' },
  },
  wright: {
    name: 'Wright Flyer, 1903',
    sources: ['https://www.britannica.com/topic/Wright-flyer-of-1903', 'https://www.museumofflight.org/Exhibits-and-Events/Aircraft/wright-1903-flyer-replica', 'https://wright-brothers.org/Information_Desk/Just_the_Facts/Airplanes/Flyer_I.htm'],
    mass: { real: 340, unit: 'kg', tol: 0.2, note: '605 lb empty, about 750 lb with the pilot' },
    wingArea: { real: 47.4, unit: 'm²', tol: 0.08 },
    span: { real: 12.3, unit: 'm', tol: 0.08 },
    vmax: { real: 48, unit: 'km/h', tol: 0.2, note: 'about 30 mph' },
    power: { real: 9, unit: 'kW', tol: 0.35, note: '12 hp; simulated: thrust × speed at top speed / 0.7' },
  },
  x29: {
    name: 'Grumman X-29A',
    sources: ['https://ntrs.nasa.gov/api/citations/19840008100/downloads/19840008100.pdf', 'https://aerocorner.com/aircraft/grumman-x-29-switch-blade/'],
    mass: { real: 7950, unit: 'kg', tol: 0.08, note: '17,303–17,800 lb maximum' },
    span: { real: 8.29, unit: 'm', tol: 0.08 },
    thrust: { real: 71, unit: 'kN', tol: 0.08, note: 'F404, 16,000 lbf with afterburner' },
    margin: { real: -35, unit: '% MAC', tol: 0.15, note: '35 % statically unstable' },
  },
  flanker: {
    name: 'Sukhoi Su-27',
    sources: ['https://migflug.com/afterburner/aircraft/su-27-flanker/', 'https://russianknights.ru/en/su-27', 'https://aerospaceweb.org/aircraft/fighter/su27'],
    mass: { real: 23430, unit: 'kg', tol: 0.08, note: 'normal take-off weight' },
    wingArea: { real: 62, unit: 'm²', tol: 0.08 },
    span: { real: 14.7, unit: 'm', tol: 0.08 },
    thrust: { real: 245, unit: 'kN', tol: 0.05, note: '2 × AL-31F with afterburner' },
    thrustDry: { real: 150, unit: 'kN', tol: 0.05 },
    climb: { real: 300, unit: 'm/s', tol: 0.2 },
    maxG: { real: 9, unit: 'g', tol: 0.02 },
  },
  gossamer: {
    name: 'MacCready Gossamer Albatross',
    sources: ['https://en.wikipedia.org/wiki/MacCready_Gossamer_Albatross', 'https://www.museumofflight.org/aircraft/maccready-gossamer-albatross-ii'],
    mass: { real: 98, unit: 'kg', tol: 0.05, note: 'with the pilot' },
    wingArea: { real: 45.3, unit: 'm²', tol: 0.08 },
    span: { real: 29.77, unit: 'm', tol: 0.08 },
    vmax: { real: 29, unit: 'km/h', tol: 0.15, accept: 'a sprint: the model\'s pilot only has the power they can keep up for minutes' },
    powerLevel: { real: 250, unit: 'W', tol: 0.3, note: '0.25 kW at the propeller; 300 W is also quoted' },
  },
  u2: {
    name: 'Lockheed U-2S',
    sources: ['https://www.af.mil/About-Us/Fact-Sheets/Display/Article/104560/u-2stu-2s/', 'https://www.aerospaceweb.org/aircraft/recon/u2/'],
    mass: { real: 13000, unit: 'kg', tol: 0.25, note: 'between 7.3–8.1 t empty and 18.1 t maximum' },
    wingArea: { real: 92.9, unit: 'm²', tol: 0.08 },
    span: { real: 31.39, unit: 'm', tol: 0.08 },
    thrust: { real: 76, unit: 'kN', tol: 0.08, note: 'F118, 17,000 lbf' },
    ceiling: { real: 21336, unit: 'm', tol: 0.08, note: '"above 70,000 ft"' },
    cruise: { real: 764, unit: 'km/h', tol: 0.12, note: '475 mph (the USAF fact sheet says 410)' },
  },
  ekranoplan: {
    name: 'Lun-class ekranoplan',
    sources: ['https://en.wikipedia.org/wiki/Lun-class_ekranoplan'],
    mass: { real: 333000, unit: 'kg', tol: 0.25, note: '286 t empty, 380 t maximum' },
    wingArea: { real: 550, unit: 'm²', tol: 0.1 },
    span: { real: 44, unit: 'm', tol: 0.08 },
    thrust: { real: 1019, unit: 'kN', tol: 0.05, note: '8 × NK-87' },
    vmax: { real: 550, unit: 'km/h', tol: 0.12, note: 'in ground effect' },
  },
};
