#!/usr/bin/env node
// Saldwell Design-Tokens: Abgleich und Kontrastprüfung. Ohne Abhängigkeiten.
//
//   node tools/tokens-check.mjs           prüft design/tokens.json gegen css/tokens.css und css/components.css
//                                         und alle Text/Hintergrund-Paare auf WCAG AA (hell und dunkel)
//   node tools/tokens-check.mjs --write   schreibt design/tokens.json neu aus den CSS-Dateien
//   node tools/tokens-check.mjs --json    Ergebnis als JSON (für Tests)
//
// Exit-Code 1, wenn JSON und CSS nicht übereinstimmen oder ein Pflicht-Paar AA verfehlt.
// Paare mit "info" (Farben, die fest in site.css stehen) werden gemeldet, brechen aber nicht ab.

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const P = {
  tokens: resolve(ROOT, 'css/tokens.css'),
  components: resolve(ROOT, 'css/components.css'),
  json: resolve(ROOT, 'design/tokens.json'),
};

// ---------- CSS lesen ----------
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

/** Liefert den Inhalt des ersten Blocks, dessen Selektor exakt passt (Klammern gezählt). */
function block(css, selector, from = 0) {
  let i = css.indexOf(selector, from);
  while (i !== -1) {
    const open = css.indexOf('{', i + selector.length);
    if (css.slice(i + selector.length, open).trim() === '') {
      let depth = 0;
      for (let j = open; j < css.length; j++) {
        if (css[j] === '{') depth++;
        else if (css[j] === '}' && --depth === 0) return css.slice(open + 1, j);
      }
    }
    i = css.indexOf(selector, i + 1);
  }
  return null;
}

/** Custom Properties eines Blocks als Map name → roher Wert (Leerraum normalisiert). */
function props(body) {
  const out = new Map();
  if (!body) return out;
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) out.set(m[1], m[2].replace(/\s+/g, ' ').trim());
  return out;
}

export function readCss() {
  const t = stripComments(readFileSync(P.tokens, 'utf8'));
  const c = stripComments(readFileSync(P.components, 'utf8'));
  const reducedBody = block(t, '@media (prefers-reduced-motion: reduce)');
  const root = props(block(t, ':root'));
  const dark = props(block(t, ':root[data-theme="dark"]'));
  // Status- und Feldfarben stehen seit 04.12.2026 in tokens.css (früher components.css); beide Quellen zählen
  const isComp = (k) => /^--(status-|field-border)/.test(k);
  const pick = (m) => new Map([...m].filter(([k]) => isComp(k)));
  return {
    root,
    dark,
    reduced: props(reducedBody && block(reducedBody, ':root')),
    compRoot: new Map([...props(block(c, ':root')), ...pick(root)]),
    compDark: new Map([...props(block(c, ':root[data-theme="dark"]')), ...pick(dark)]),
    fontFaces: [...t.matchAll(/@font-face\s*{([^}]*)}/g)].map((m) => ({
      family: /font-family:\s*"([^"]+)"/.exec(m[1])[1],
      src: /url\("([^"]+)"\)/.exec(m[1])[1],
      weight: /font-weight:\s*([^;]+);/.exec(m[1])[1].trim(),
      display: /font-display:\s*([^;]+);/.exec(m[1])[1].trim(),
    })),
  };
}

// ---------- Werte umwandeln ----------
const round = (n, d = 4) => Math.round(n * 10 ** d) / 10 ** d;
const hex2 = (n) => Math.round(n).toString(16).padStart(2, '0').toUpperCase();

/** "#RGB", "#RRGGBB", "rgb(r g b / a)" → {r,g,b,a} (0 bis 255, a 0 bis 1) */
export function parseColor(s) {
  s = s.trim();
  let m = /^#([0-9a-f]{3})$/i.exec(s);
  if (m) return { r: parseInt(m[1][0] + m[1][0], 16), g: parseInt(m[1][1] + m[1][1], 16), b: parseInt(m[1][2] + m[1][2], 16), a: 1 };
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(s);
  if (m) return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4, 6), 16), a: m[2] ? parseInt(m[2], 16) / 255 : 1 };
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*(?:[/,]\s*([\d.]+%?))?\s*\)$/i.exec(s);
  if (m) {
    let a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a };
  }
  return null;
}
const colorHex = (c) => '#' + hex2(c.r) + hex2(c.g) + hex2(c.b);
/** DTCG 2025.10 Farbobjekt */
function dtcgColor(c) {
  const o = { colorSpace: 'srgb', components: [round(c.r / 255), round(c.g / 255), round(c.b / 255)], hex: colorHex(c) };
  if (c.a < 1) o.alpha = c.a;
  return o;
}
const fromDtcg = (o) => ({ r: Math.round(o.components[0] * 255), g: Math.round(o.components[1] * 255), b: Math.round(o.components[2] * 255), a: o.alpha ?? 1 });

function dim(s) {
  const m = /^(-?[\d.]+)(px|rem)$/.exec(s.trim());
  return m ? { value: parseFloat(m[1]), unit: m[2] } : null;
}
function fluid(s) {
  const m = /^clamp\(\s*([^,]+),\s*([^,]+),\s*([^)]+)\)$/.exec(s.trim());
  return m ? { min: m[1].trim(), preferred: m[2].trim(), max: m[3].trim() } : null;
}
function splitTop(s) {
  const parts = []; let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}
function shadow(s) {
  return splitTop(s).map((layer) => {
    const ci = layer.search(/rgba?\(|#/);
    const color = parseColor(layer.slice(ci));
    const nums = layer.slice(0, ci).trim().split(/\s+/).map((v) => (v === '0' ? { value: 0, unit: 'px' } : dim(v)));
    const [offsetX, offsetY, blur, spread = { value: 0, unit: 'px' }] = nums;
    return { color: dtcgColor(color), offsetX, offsetY, blur, spread };
  });
}

// ---------- Token-Katalog (Beschreibungen) ----------
const PRIMITIVES = ['petrol-50', 'petrol-100', 'petrol-400', 'petrol-600', 'petrol-700', 'petrol-900', 'ink-950', 'ink-700', 'ink-500', 'stone-50', 'stone-100', 'stone-200', 'stone-300'];
const SEMANTIC = {
  bg: 'Seitenhintergrund',
  'bg-sunk': 'Abgesenkte Fläche (Sektionen, Hover, Fußleisten)',
  paper: 'Papier der Rechnungsvorschau (bleibt auch dunkel hell)',
  ink: 'Haupttext und Überschriften',
  'ink-2': 'Zweiter Text (Listen, Absätze in Karten)',
  muted: 'Nebentext, Hinweise, Beschriftungen',
  line: 'Feine Trennlinie, Kartenrand',
  'line-strong': 'Kräftigere Linie (FAQ, Ghost-Button). Kein Feldrand: unter 3:1',
  accent: 'Markenfarbe für Links, Primär-Button, Häkchen',
  'accent-hover': 'Akzent beim Überfahren',
  'accent-soft': 'Zarte Akzentfläche (Icon-Kacheln, Pills)',
  'on-accent': 'Text auf Akzentfläche',
  band: 'Dunkles Band (Abschluss-Sektion)',
  'on-band': 'Text auf dem Band',
  stamp: 'Farbe des Prüfstempels',
  focus: 'Fokusring',
  'header-bg': 'Halbtransparenter Header (mit Unschärfe)',
};
const COMPONENT = {
  'field-border': 'Rand von Eingabefeldern (mind. 3:1 zum Hintergrund, WCAG 1.4.11)',
  'status-ok': 'Status gültig: Text und Icon',
  'status-ok-soft': 'Status gültig: Fläche',
  'status-warn': 'Status Warnung: Text und Icon',
  'status-warn-ink': 'Status Warnung: Fließtext in der Hinweis-Box',
  'status-warn-soft': 'Status Warnung: Fläche',
  'status-error': 'Status Fehler: Text, Icon, Feldrand bei Fehler',
  'status-error-soft': 'Status Fehler: Fläche',
  'status-info': 'Hinweis neutral: Icon und Rand',
  'status-info-soft': 'Hinweis neutral: Fläche',
};
const FONT_SIZES = { hero: 'Startseiten-Titel', h2: 'Abschnittstitel', h3: 'Kartentitel', lead: 'Einleitungstext', body: 'Fließtext', small: 'Kleiner Text', micro: 'Kleinster Text (Fußzeile, Labels)' };

// ---------- JSON aus CSS bauen ----------
function aliasOrColor(raw, ctx) {
  const v = /^var\((--[\w-]+)\)$/.exec(raw);
  if (v) {
    const name = v[1].slice(2);
    if (PRIMITIVES.includes(name)) return `{primitive.color.${name}}`;
    throw new Error(`Unerwarteter Verweis ${raw} in ${ctx}`);
  }
  const c = parseColor(raw);
  if (!c) throw new Error(`Keine Farbe: ${raw} (${ctx})`);
  return dtcgColor(c);
}
const ext = (o) => ({ 'com.saldwell': o });

export function buildJson(css = readCss()) {
  const out = {
    $description: 'Saldwell Design-Tokens im Format der W3C Design Tokens Community Group (DTCG 2025.10). Quelle der Wahrheit ist css/tokens.css; Status- und Feldfarben stehen ebenfalls in css/tokens.css. Abgleich und Kontrastprüfung: node tools/tokens-check.mjs. Neu erzeugen: node tools/tokens-check.mjs --write',
    $extensions: ext({ sources: ['css/tokens.css', 'css/components.css'], modes: { light: ':root', dark: ':root[data-theme="dark"]' }, note: 'Fluide Werte (clamp) tragen als $value den kleinsten Wert; der exakte CSS-Wert steht unter $extensions["com.saldwell"].css.' }),
    primitive: { color: {} },
    light: { color: {}, shadow: {} },
    dark: { color: {}, shadow: {} },
    font: { family: {}, size: {}, leading: null, measure: null },
    space: {},
    radius: {},
    motion: { ease: {}, duration: {} },
  };
  for (const n of PRIMITIVES) {
    const raw = css.root.get(`--${n}`);
    out.primitive.color[n] = { $type: 'color', $value: aliasOrColor(raw, n), $extensions: ext({ var: `--${n}`, css: raw }) };
  }
  for (const [n, desc] of Object.entries(SEMANTIC)) {
    const lraw = css.root.get(`--${n}`);
    const draw = css.dark.get(`--${n}`) ?? lraw;
    out.light.color[n] = { $type: 'color', $value: aliasOrColor(lraw, n), $description: desc, $extensions: ext({ var: `--${n}`, css: lraw }) };
    out.dark.color[n] = { $type: 'color', $value: aliasOrColor(draw, n), $description: desc, $extensions: ext({ var: `--${n}`, css: draw, inherited: !css.dark.has(`--${n}`) }) };
  }
  for (const [n, desc] of Object.entries(COMPONENT)) {
    const lraw = css.compRoot.get(`--${n}`);
    const draw = css.compDark.get(`--${n}`) ?? lraw;
    if (!lraw) continue;
    const resolveVar = (raw, mode) => {
      const v = /^var\((--[\w-]+)\)$/.exec(raw);
      if (!v) return aliasOrColor(raw, n);
      const name = v[1].slice(2);
      if (PRIMITIVES.includes(name)) return `{primitive.color.${name}}`;
      if (SEMANTIC[name]) return `{${mode}.color.${name}}`;
      throw new Error(`Unerwarteter Verweis ${raw}`);
    };
    out.light.color[n] = { $type: 'color', $value: resolveVar(lraw, 'light'), $description: desc, $extensions: ext({ var: `--${n}`, css: lraw, source: 'css/tokens.css' }) };
    out.dark.color[n] = { $type: 'color', $value: resolveVar(draw, 'dark'), $description: desc, $extensions: ext({ var: `--${n}`, css: draw, source: 'css/tokens.css', inherited: !css.compDark.has(`--${n}`) }) };
  }
  for (const n of ['paper', 'card']) {
    const l = css.root.get(`--shadow-${n}`), d = css.dark.get(`--shadow-${n}`) ?? l;
    const desc = n === 'paper' ? 'Schatten für Papier und große Flächen' : 'Schatten für Karten';
    out.light.shadow[n] = { $type: 'shadow', $value: shadow(l), $description: desc, $extensions: ext({ var: `--shadow-${n}`, css: l }) };
    out.dark.shadow[n] = { $type: 'shadow', $value: shadow(d), $description: desc, $extensions: ext({ var: `--shadow-${n}`, css: d }) };
  }
  for (const n of ['display', 'body', 'mono']) {
    const raw = css.root.get(`--font-${n}`);
    const fam = raw.split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
    const face = css.fontFaces.find((f) => f.family === fam[0]);
    out.font.family[n] = { $type: 'fontFamily', $value: fam, $extensions: ext({ var: `--font-${n}`, css: raw, fontFace: face }) };
  }
  for (const [n, desc] of Object.entries(FONT_SIZES)) {
    const raw = css.root.get(`--fs-${n}`);
    const f = fluid(raw);
    out.font.size[n] = { $type: 'dimension', $value: dim(f ? f.min : raw), $description: desc, $extensions: ext(f ? { var: `--fs-${n}`, css: raw, fluid: f } : { var: `--fs-${n}`, css: raw }) };
  }
  out.font.leading = { $type: 'number', $value: parseFloat(css.root.get('--leading')), $description: 'Zeilenhöhe Fließtext', $extensions: ext({ var: '--leading', css: css.root.get('--leading') }) };
  out.font.measure = { $type: 'number', $value: parseFloat(css.root.get('--measure')), $description: 'Maximale Zeilenlänge in Zeichen (ch)', $extensions: ext({ var: '--measure', css: css.root.get('--measure') }) };
  const SPACE = { gutter: 'Seitenrand links und rechts', container: 'Maximale Inhaltsbreite', 'section-y': 'Abstand oben und unten pro Sektion', tap: 'Mindestgröße für Klickziele' };
  for (const [n, desc] of Object.entries(SPACE)) {
    const raw = css.root.get(`--${n}`);
    const f = fluid(raw);
    out.space[n] = { $type: 'dimension', $value: dim(f ? f.min : raw), $description: desc, $extensions: ext(f ? { var: `--${n}`, css: raw, fluid: f } : { var: `--${n}`, css: raw }) };
  }
  for (const n of ['s', 'm', 'l']) {
    const raw = css.root.get(`--radius-${n}`);
    out.radius[n] = { $type: 'dimension', $value: dim(raw), $extensions: ext({ var: `--radius-${n}`, css: raw }) };
  }
  for (const n of ['out', 'stamp']) {
    const raw = css.root.get(`--ease-${n}`);
    out.motion.ease[n] = { $type: 'cubicBezier', $value: /\(([^)]+)\)/.exec(raw)[1].split(',').map(Number), $description: n === 'out' ? 'Standard: schnell rein, weich aus' : 'Mit leichtem Überschwingen, nur für den Stempel', $extensions: ext({ var: `--ease-${n}`, css: raw }) };
  }
  for (const [n, v] of [['fast', '--dur-fast'], ['base', '--dur']]) {
    const raw = css.root.get(v);
    out.motion.duration[n] = { $type: 'duration', $value: { value: parseFloat(raw), unit: 'ms' }, $description: n === 'fast' ? 'Hover, kleine Wechsel' : 'Ein- und Ausblenden, Theme-Wechsel', $extensions: ext({ var: v, css: raw, reducedMotion: css.reduced.get(v) }) };
  }
  return out;
}

// ---------- Auflösen und Kontrast ----------
function resolveToken(json, ref) {
  let node = json;
  for (const k of ref.replace(/^{|}$/g, '').split('.')) node = node?.[k];
  if (!node) throw new Error(`Verweis ${ref} nicht gefunden`);
  return typeof node.$value === 'string' ? resolveToken(json, node.$value) : node.$value;
}
const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
const over = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

// Paare: [Vordergrund, Hintergrund, Mindestwert, Verwendung, Pflicht?]
// Namen ohne # sind Tokens des jeweiligen Modus, #… sind feste Farben aus site.css.
// Hintergründe mit Transparenz werden über "bg" gelegt.
const AA = 4.5, LARGE = 3, UI = 3;
export const PAIRS = [
  ['ink', 'bg', AA, 'Text auf Seite'],
  ['ink', 'bg-sunk', AA, 'Text auf abgesenkter Fläche'],
  ['ink', 'header-bg', AA, 'Navigation im Header'],
  ['ink-2', 'bg', AA, 'Zweiter Text'],
  ['ink-2', 'bg-sunk', AA, 'Zweiter Text auf Fläche'],
  ['muted', 'bg', AA, 'Nebentext'],
  ['muted', 'bg-sunk', AA, 'Nebentext auf Fläche, Button "Bald verfügbar"'],
  ['accent', 'bg', AA, 'Link, Preis-Hinweis, Plan-Flag'],
  ['accent', 'bg-sunk', AA, 'Link auf Fläche, Spar-Hinweis'],
  ['accent', 'accent-soft', AA, 'Pill, Badge "heute"'],
  ['accent-hover', 'bg', AA, 'Link beim Überfahren'],
  ['on-accent', 'accent', AA, 'Primär-Button'],
  ['on-accent', 'accent-hover', AA, 'Primär-Button beim Überfahren'],
  ['on-band', 'band', AA, 'Text auf dem dunklen Band'],
  ['#07332E', 'on-band', AA, 'Heller Button auf dem Band (.btn-light)'],
  ['focus', 'bg', UI, 'Fokusring auf Seite'],
  ['focus', 'bg-sunk', UI, 'Fokusring auf Fläche'],
  ['field-border', 'bg', UI, 'Rand Eingabefeld (components.css)'],
  ['field-border', 'bg-sunk', UI, 'Rand Eingabefeld auf Fläche'],
  ['status-ok', 'status-ok-soft', AA, 'Badge/Hinweis gültig'],
  ['status-ok', 'bg', AA, 'Erfolgsmeldung'],
  ['status-warn', 'status-warn-soft', AA, 'Badge Warnung'],
  ['status-warn', 'bg', AA, 'Warnung als Text'],
  ['status-warn-ink', 'status-warn-soft', AA, 'Text in Warn-Box'],
  ['status-error', 'status-error-soft', AA, 'Badge/Hinweis Fehler'],
  ['status-error', 'bg', AA, 'Fehlertext unter Feld'],
  ['status-error', 'bg-sunk', AA, 'Fehlertext auf Fläche'],
  ['ink-2', 'status-info-soft', AA, 'Text in Info-Box'],
  ['status-info', 'bg', UI, 'Info-Icon und Rand'],
  ['line-strong', 'bg', UI, 'Linie als Feldrand (nur Info, nicht dafür gedacht)', 'info'],
  ['#A3453A', 'bg', AA, 'Fehlertext und Vergleichs-X in site.css (fest)', 'info'],
  ['#A0650C', 'bg-sunk', AA, 'Warnzahl im Prüfbericht in site.css (fest, nur hell)', 'info-light'],
  ['#F0B860', 'bg-sunk', AA, 'Warnzahl im Prüfbericht in site.css (fest, nur dunkel)', 'info-dark'],
  ['#5B3B0C', '#FFF8EC', AA, 'Warn-Zeile im Prüfbericht in site.css (fest, nur hell)', 'info-light'],
];

export function checkContrast(json) {
  const results = [];
  for (const mode of ['light', 'dark']) {
    const get = (name) => {
      if (name.startsWith('#')) return parseColor(name);
      const t = json[mode].color[name];
      if (!t) return null;
      const v = typeof t.$value === 'string' ? resolveToken(json, t.$value) : t.$value;
      return fromDtcg(v);
    };
    const page = get('bg');
    for (const [fgN, bgN, min, use, kind] of PAIRS) {
      if (kind === 'info-light' && mode !== 'light') continue;
      if (kind === 'info-dark' && mode !== 'dark') continue;
      let fg = get(fgN), bg = get(bgN);
      if (!fg || !bg) continue;
      if (bg.a < 1) bg = over(bg, page);
      if (fg.a < 1) fg = over(fg, bg);
      const ratio = contrast(fg, bg);
      results.push({ mode, fg: fgN, bg: bgN, fgHex: colorHex(fg), bgHex: colorHex(bg), ratio: round(ratio, 2), min, use, required: !kind, pass: ratio >= min });
    }
  }
  return results;
}

// ---------- Abgleich ----------
export function diffJson(actual, expected, path = '') {
  const errs = [];
  if (typeof expected !== 'object' || expected === null) {
    if (actual !== expected) errs.push(`${path}: JSON ${JSON.stringify(actual)} ≠ CSS ${JSON.stringify(expected)}`);
    return errs;
  }
  if (typeof actual !== 'object' || actual === null) return [`${path}: fehlt im JSON`];
  for (const k of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
    if (!(k in actual)) errs.push(`${path}.${k}: fehlt im JSON`);
    else if (!(k in expected)) errs.push(`${path}.${k}: steht im JSON, aber nicht im CSS`);
    else errs.push(...diffJson(actual[k], expected[k], `${path}.${k}`));
  }
  return errs;
}

export function run() {
  const css = readCss();
  const expected = buildJson(css);
  const actual = JSON.parse(readFileSync(P.json, 'utf8'));
  // Jede Variable aus tokens.css muss im JSON vorkommen
  const covered = new Set();
  JSON.stringify(actual, (k, v) => { if (k === 'var') covered.add(v); return v; });
  const missing = [...css.root.keys(), ...css.dark.keys()].filter((v) => !covered.has(v));
  const sync = [...diffJson(actual, expected).map((e) => e.replace(/^\./, '')), ...[...new Set(missing)].map((v) => `${v}: Variable aus css/tokens.css fehlt im JSON`)];
  return { sync, contrast: checkContrast(actual) };
}

// ---------- CLI ----------
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--write')) {
    writeFileSync(P.json, JSON.stringify(buildJson(), null, 2) + '\n');
    console.log('design/tokens.json geschrieben.');
  }
  const res = run();
  if (process.argv.includes('--json')) { console.log(JSON.stringify(res, null, 2)); process.exit(0); }
  console.log(res.sync.length ? `Abgleich: ${res.sync.length} Abweichung(en)\n  ` + res.sync.join('\n  ') : 'Abgleich: design/tokens.json stimmt mit css/tokens.css und css/components.css überein.');
  console.log('\nKontrast (WCAG 2.2, AA: Text 4,5:1, UI und große Schrift 3:1)');
  for (const r of res.contrast) {
    const mark = r.pass ? 'ok  ' : r.required ? 'FEHL' : 'info';
    const label = (n, h) => (n.startsWith('#') ? h : `${n} ${h}`);
    console.log(`${mark} ${r.mode.padEnd(5)} ${r.ratio.toFixed(2).padStart(5)}:1 (min ${r.min})  ${label(r.fg, r.fgHex)} auf ${label(r.bg, r.bgHex)}  ${r.use}`);
  }
  const bad = res.contrast.filter((r) => !r.pass && r.required);
  const info = res.contrast.filter((r) => !r.pass && !r.required);
  console.log(`\n${res.contrast.length} Paare geprüft, ${bad.length} Pflicht-Paare unter AA, ${info.length} Hinweise.`);
  process.exit(res.sync.length || bad.length ? 1 : 0);
}
