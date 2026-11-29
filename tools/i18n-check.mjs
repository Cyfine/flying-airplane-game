/**
 * Is every Chinese string in the interface covered by the English dictionary?
 *
 *   node tools/i18n-check.mjs          what is missing, what is only guessed, what is stale
 *   node tools/i18n-check.mjs --all    also print every string with the English it resolves to
 *
 * Reads the source the way the game reads the screen: a string with markup in it reaches the
 * DOM as separate text nodes, so it is split at the tags; a Tf`…` template is one key with {}
 * for its values. Exit code 1 if anything is missing.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parse } from 'acorn';
import { EN } from '../src/i18n/en.js';
import { CARDS_EN } from '../src/i18n/cards.en.js';
import { CARDS } from '../src/ui/Cards.js';
import { english, missing, guessed } from '../src/i18n/index.js';

const HAN = /[㐀-鿿]/;
const ROOT = new URL('../src/', import.meta.url).pathname;
const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) { if (f !== 'i18n') walk(p); } else if (f.endsWith('.js')) files.push(p);
  }
})(ROOT);

const used = new Set(), rows = [], loose = [];
const entity = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
function see(frag, where) {
  frag = entity(frag);
  if (!HAN.test(frag)) return;
  const t = frag.trim(), peeled = t.replace(/^[\s·]+|[\s·]+$/g, '');
  for (const k of [t, peeled]) { if (k in EN) used.add(k); for (const e of Object.keys(EN)) if (e.startsWith(`${k}@`)) used.add(e); }
  const before = missing.size, g0 = guessed.size;
  const en = english(frag).trim();
  rows.push({ where, zh: t, en, state: missing.size > before ? 'MISSING' : guessed.size > g0 ? 'guess' : 'ok' });
}
/** `parts`: the literal pieces of a string or template (values sit between them). */
function markup(parts, where, src) {
  const full = parts.join('\x00');
  for (const m of full.matchAll(/(?:title|aria-label|placeholder)="([^"]*)"/g)) for (const piece of m[1].split('\x00')) see(piece, where);
  for (const node of full.replace(/<[^>]*>/g, '\x01').split('\x01')) {
    if (node.includes('\x00') && HAN.test(node)) loose.push(`${where}  ${src.replace(/\s+/g, ' ').slice(0, 120)}`);
    for (const piece of node.split('\x00')) see(piece, where);
  }
}

for (const file of files) {
  const rel = relative(ROOT, file), src = readFileSync(file, 'utf8');
  const ast = parse(src, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  (function visit(node, parent) {
    if (!node || typeof node.type !== 'string') return;
    const at = `${rel}:${node.loc.start.line}`;
    if (node.type === 'VariableDeclarator' && node.id.name === 'CARDS') return;      // whole cards, checked below
    if (node.type === 'TaggedTemplateExpression' && node.tag.name === 'Tf') {
      const key = node.quasi.quasis.map((q) => q.value.cooked).join('{}');
      if (key in EN) { used.add(key); rows.push({ where: at, zh: key, en: EN[key], state: 'ok' }); }
      else if (HAN.test(key)) { rows.push({ where: at, zh: key, en: '', state: 'MISSING' }); }
      for (const e of node.quasi.expressions) visit(e, node);
      return;
    }
    if (node.type === 'Literal' && typeof node.value === 'string' && HAN.test(node.value)) {
      // worldgen's zh: names are shown through both()/pick() next to their en: twin
      if (!(parent?.type === 'Property' && parent.key.name === 'zh')) markup([node.value], at, node.raw);
    }
    if (node.type === 'TemplateLiteral' && node.quasis.some((q) => HAN.test(q.value.cooked))) markup(node.quasis.map((q) => q.value.cooked), at, src.slice(node.start, node.end));
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (k === 'loc' || !v || typeof v !== 'object') continue;
      if (Array.isArray(v)) for (const c of v) visit(c, node); else visit(v, node);
    }
  })(ast, null);
}

// knowledge cards: the same ids, the same {placeholders}
const cardProblems = [];
for (const [id, c] of Object.entries(CARDS)) {
  const e = CARDS_EN[id];
  if (!e) { cardProblems.push(`${id}: no English card`); continue; }
  for (const f of ['tag', 'title', 'body']) if (!e[f]) cardProblems.push(`${id}.${f}: empty`); else if (HAN.test(e[f])) cardProblems.push(`${id}.${f}: still has Chinese`);
  const ph = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
  if (e.body && ph(e.body) !== ph(c.body)) cardProblems.push(`${id}.body: placeholders differ`);
}
for (const id of Object.keys(CARDS_EN)) if (!CARDS[id]) cardProblems.push(`${id}: English card without a source card`);

const uniq = (state) => [...new Map(rows.filter((r) => r.state === state).map((r) => [r.zh, r])).values()];
const miss = uniq('MISSING'), guess = uniq('guess');
const stale = Object.keys(EN).filter((k) => !used.has(k));
if (process.argv.includes('--all')) for (const r of [...new Map(rows.map((x) => [x.zh, x])).values()]) console.log(`${r.state.padEnd(7)} ${r.zh}\n        → ${r.en}`);
console.log(`\n${new Set(rows.map((r) => r.zh)).size} strings · ${Object.keys(EN).length} dictionary entries · ${Object.keys(CARDS).length} cards`);
if (guess.length) { console.log(`\nguessed from a bilingual label (${guess.length}):`); for (const r of guess) console.log(`  ${r.zh}  →  ${r.en}`); }
if (loose.length) { console.log(`\ntemplates that mix text and values without Tf (${loose.length}) — check by eye:`); for (const l of loose) console.log(`  ${l}`); }
if (stale.length) { console.log(`\ndictionary entries no source string uses (${stale.length}):`); for (const k of stale) console.log(`  ${JSON.stringify(k)}`); }
if (cardProblems.length) { console.log(`\ncards (${cardProblems.length}):`); for (const c of cardProblems) console.log(`  ${c}`); }
if (miss.length) { console.log(`\nMISSING (${miss.length}):`); for (const r of miss) console.log(`  ${r.where}  ${JSON.stringify(r.zh)}`); }
process.exit(miss.length || cardProblems.length ? 1 : 0);
