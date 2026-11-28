import trainer from './trainer.js';
import glider from './glider.js';
import aerobatic from './aerobatic.js';
import jet from './jet.js';
import seaplane from './seaplane.js';
import x29 from './x29.js';
import wright from './wright.js';
import hangglider from './hangglider.js';
import camel from './camel.js';
import flanker from './flanker.js';
import gossamer from './gossamer.js';
import u2 from './u2.js';
import ekranoplan from './ekranoplan.js';

/** Keys 1–9 and 0 pick the first ten; the rest from the hangar (Esc → aircraft). */
export const AIRCRAFT = [trainer, glider, aerobatic, jet, seaplane, x29, wright, hangglider, camel, flanker, gossamer, u2, ekranoplan];
export const byId = (id) => AIRCRAFT.find((t) => t.id === id) ?? AIRCRAFT[0];
