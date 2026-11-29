import { EN } from './en.js';

/**
 * Two languages, one source of truth. The Chinese strings stay in the code exactly as they were
 * written and double as the keys (gettext style); English is a lookup on top, in en.js.
 *
 *   T('中文')                    a plain string
 *   Tf`已配平到 ${v} km/h`        a template: the key is the text with {} for each value, and the
 *                                English may reorder them with {0} {1}…
 *   everything else              text that lands in the DOM is translated where it lands: an
 *                                observer looks up each text node (and title / aria-label /
 *                                placeholder), and remembers the source so it can switch back
 *
 * Chinese mode touches nothing. A string with no entry falls back to its own English half if it
 * was written bilingually ("推力 thrust" → "thrust"), otherwise it stays as it is and is noted in
 * `missing` — `npm run i18n` lists those from the source.
 */
const HAN = /[㐀-鿿]/;
const CJK_RUN = /[㐀-鿿　-〿＀-￯]+/g;
let lang = 'en';
const listeners = new Set();
export const missing = new Set();
export const guessed = new Set();
export const getLang = () => lang;
/** Called after the language changes: redraw whatever was built from T() / Tf. */
export const onLang = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

const find = (zh, ctx) => (ctx && EN[`${zh}@${ctx}`] !== undefined ? EN[`${zh}@${ctx}`] : EN[zh]);

/** English for a Chinese string, keeping any whitespace / "·" separators around it. `ctx` = id of the element it sits in. */
export function english(text, ctx) {
  const ws = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  let en = find(ws[2], ctx);
  if (en !== undefined) return ws[1] + en + ws[3];
  const m = /^([\s·]*)([\s\S]*?)([\s·]*)$/.exec(text);
  if (m[2] !== ws[2]) { en = find(m[2], ctx); if (en !== undefined) return m[1] + en + m[3]; }
  if (!HAN.test(m[2])) return text;
  // written bilingually: keep the half that is already English
  const rest = m[2].replace(CJK_RUN, ' ').replace(/\s+/g, ' ').replace(/^[\s·:|/—-]+|[\s·:|/—-]+$/g, '');
  if (/[A-Za-z]{2}/.test(rest)) { guessed.add(m[2]); return m[1] + rest + m[3]; }
  missing.add(m[2]);
  return text;
}

/** Translate a plain string (the Chinese text is the key). */
export function T(zh) { return lang === 'zh' || !HAN.test(zh) ? zh : english(zh); }

/** Tagged template: Tf`新地貌：${a} · ${n}`. Values that are themselves Chinese strings are translated too. */
export function Tf(strings, ...vals) {
  if (lang !== 'zh') {
    const en = EN[strings.join('{}')];
    vals = vals.map((v) => (typeof v === 'string' && HAN.test(v) ? english(v) : v));
    if (en !== undefined) { let i = 0; return en.replace(/\{(\d*)\}/g, (m, k) => String(vals[k === '' ? i++ : Number(k)] ?? '')); }
  }
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += String(vals[i]) + strings[i + 1];
  return lang === 'zh' ? out : english(out);
}

/** A name that exists in both languages: Chinese mode shows both (as it always did), English mode the English. */
export const both = (zh, en, sep = ' ') => (lang === 'zh' ? `${zh}${sep}${en}` : en);

/** Content that is stored whole per language (knowledge cards). */
export const pick = (zh, en) => (lang === 'zh' || en == null ? zh : en);

// ---------------------------------------------------------------- the DOM side
const ATTRS = ['title', 'aria-label', 'placeholder'];
const source = new WeakMap();      // text node → the Chinese it was given
const written = new WeakMap();     // text node → what we put there, to recognise our own writes
let root = null, observer = null;

function textNode(n) {
  const cur = n.nodeValue;
  if (source.has(n) && written.get(n) === cur) return;          // our own write coming back
  if (!HAN.test(cur)) { source.delete(n); written.delete(n); return; }
  source.set(n, cur);
  if (lang === 'zh') { written.delete(n); return; }
  const en = english(cur, n.parentNode?.id);
  written.set(n, en);
  if (en !== cur) n.nodeValue = en;
}

/** The text an element was given, before translation: for code that swaps a label and puts it back. */
export function original(el) {
  let s = '';
  for (const n of el.childNodes) s += n.nodeType === 3 ? (source.get(n) ?? n.nodeValue) : n.textContent;
  return s;
}

function element(el) {
  for (const a of ATTRS) {
    const cur = el.getAttribute(a);
    if (cur == null) continue;
    const key = `i18n${a[0].toUpperCase()}${a.slice(1).replace(/-(\w)/g, (m, c) => c.toUpperCase())}`;
    if (HAN.test(cur)) el.dataset[key] = cur;
    const zh = el.dataset[key];
    if (zh == null) continue;
    const want = lang === 'zh' ? zh : english(zh, el.id);
    if (want !== cur) el.setAttribute(a, want);
  }
}

function walk(node) {
  if (node.nodeType === 3) { textNode(node); return; }
  if (node.nodeType !== 1 || node.tagName === 'SCRIPT' || node.tagName === 'STYLE' || node.tagName === 'CANVAS') return;
  element(node);
  for (let c = node.firstChild; c; c = c.nextSibling) walk(c);
}

function mark() {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
}

/** Start translating everything under `el`, now and as it changes. */
export function installI18n(el, initial = 'en') {
  lang = initial === 'zh' ? 'zh' : 'en';
  root = el;
  mark();
  walk(root);
  observer = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') textNode(m.target);
      else if (m.type === 'attributes') element(m.target);
      else for (const n of m.addedNodes) walk(n);
    }
  });
  observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

/** Switch at run time. Text in the page flips in place; text built by code is redrawn by the onLang listeners. */
export function setLang(next) {
  next = next === 'zh' ? 'zh' : 'en';
  if (next === lang) return;
  lang = next;
  if (typeof document === 'undefined') return;
  mark();
  if (!root) { for (const fn of listeners) fn(lang); return; }
  // every translated node back to its source; then let the code redraw what it builds itself
  // (in the new language), and translate whatever is still Chinese in the page
  const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = it.nextNode(); n; n = it.nextNode()) {
    const zh = source.get(n);
    if (zh !== undefined && n.nodeValue !== zh) { written.delete(n); n.nodeValue = zh; }
  }
  for (const fn of listeners) fn(lang);
  observer.takeRecords();
  walk(root);
}
