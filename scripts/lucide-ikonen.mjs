// Erzeugt die Symbolformen in konto/js/ikonen.js aus den Original-SVG-Dateien von lucide-static,
// damit keine Form von Hand abgetippt wird. Lizenz der Formen: ISC (Lucide Contributors).
//
//   npm pack lucide-static@1.88.0 && tar -xzf lucide-static-1.88.0.tgz -C /tmp/lucide
//   node scripts/lucide-ikonen.mjs /tmp/lucide/package/icons            # schreibt den Block in ikonen.js neu
//   node scripts/lucide-ikonen.mjs /tmp/lucide/package/icons --svg send  # Inhalt eines Symbols als SVG-Markup
//   node scripts/lucide-ikonen.mjs /tmp/lucide/package/icons --maske info 1.75 black  # data-URL für CSS
//
// Neue Symbole: Namen unten in GRUPPEN ergänzen und das Skript laufen lassen.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
const ZIEL = join(WURZEL, 'konto/js/ikonen.js');
const ANFANG = '  // ---- Anfang: erzeugt von scripts/lucide-ikonen.mjs, nicht von Hand ändern ----';
const ENDE = '  // ---- Ende: erzeugt von scripts/lucide-ikonen.mjs ----';

// Lucide-Namen je Gruppe (Reihenfolge = Reihenfolge in ikonen.js)
export const GRUPPEN = [
  ['Navigation und Bereiche', ['house', 'file-text', 'file-plus', 'file-pen-line', 'file-pen', 'users', 'user', 'user-plus', 'user-x',
    'repeat', 'archive', 'settings', 'building-2', 'store', 'log-out', 'menu', 'chart-column', 'list-todo']],
  ['Aktionen', ['plus', 'minus', 'send', 'download', 'upload', 'cloud-upload', 'image', 'pencil', 'trash-2', 'copy', 'save', 'eye',
    'eye-off', 'search', 'sliders-horizontal', 'mail', 'ellipsis', 'undo-2', 'rotate-cw', 'pause', 'play', 'bookmark-plus', 'history']],
  ['Dateien', ['file-code', 'file-archive', 'file-spreadsheet']],
  ['Richtung', ['chevron-down', 'chevron-up', 'chevron-right', 'chevron-left', 'arrow-left', 'arrow-right', 'arrow-up-right', 'map-pin']],
  ['Zustände', ['check', 'circle-check', 'x', 'circle-x', 'info', 'circle-alert', 'triangle-alert', 'clock', 'lock', 'shield-check',
    'cloud', 'cloud-check', 'bell', 'bell-ring', 'banknote', 'percent', 'landmark', 'credit-card', 'book-open', 'sparkles', 'sun', 'moon']],
];

const ATTR = /([a-z0-9-]+)="([^"]*)"/g;

/** Elemente eines Lucide-Symbols: [{ tag, attr }] in Dateireihenfolge. */
export function formen(ordner, name) {
  const svg = readFileSync(join(ordner, `${name}.svg`), 'utf8');
  const innen = svg.slice(svg.indexOf('>', svg.indexOf('<svg')) + 1, svg.lastIndexOf('</svg>'));
  return [...innen.matchAll(/<([a-z]+)\s([^>]*?)\/>/g)].map(([, tag, rest]) => ({
    tag, attr: Object.fromEntries([...rest.matchAll(ATTR)].map(([, k, v]) => [k, v])),
  }));
}

const zahl = (v) => (/^-?\d+(\.\d+)?$/.test(v) ? v : JSON.stringify(v));

function alsJs({ tag, attr: roh }) {
  // ry gleich rx ist im SVG der Standard und fällt weg
  const attr = { ...roh };
  if (attr.ry !== undefined && attr.ry === attr.rx) delete attr.ry;
  if (tag === 'path' && Object.keys(attr).length === 1) return `'${attr.d}'`;
  if (tag === 'circle' && Object.keys(attr).join() === 'cx,cy,r') return `c(${attr.cx}, ${attr.cy}, ${attr.r})`;
  if (tag === 'rect' && Object.keys(attr).every((k) => ['x', 'y', 'width', 'height', 'rx'].includes(k))) {
    return `r(${[attr.x ?? 0, attr.y ?? 0, attr.width, attr.height, ...(attr.rx ? [attr.rx] : [])].join(', ')})`;
  }
  return `{ ${tag}: { ${Object.entries(attr).map(([k, v]) => `${/^[a-z][a-z0-9]*$/.test(k) ? k : `'${k}'`}: ${zahl(v)}`).join(', ')} } }`;
}

/** SVG-Markup der Formen (für Sprites und data-URLs). */
export function markup(ordner, name) {
  return formen(ordner, name).map(({ tag, attr }) => `<${tag} ${Object.entries(attr).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('');
}

/** data-URL für CSS-Masken und Hintergründe (einfache Anführungszeichen, wie im Bestand). */
export function maske(ordner, name, strich, farbe = 'black') {
  const innen = markup(ordner, name).replaceAll('"', "'");
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='${farbe}' stroke-width='${strich}' stroke-linecap='round' stroke-linejoin='round'>${innen}</svg>`;
  return `url("data:image/svg+xml,${svg.replaceAll('<', '%3C').replaceAll('>', '%3E').replaceAll('#', '%23')}")`;
}

function block(ordner) {
  const zeilen = [ANFANG];
  for (const [titel, namen] of GRUPPEN) {
    zeilen.push(`  // ${titel}`);
    for (const n of namen) zeilen.push(`  ${/^[a-z]+$/.test(n) ? n : `'${n}'`}: [${formen(ordner, n).map(alsJs).join(', ')}],`);
  }
  zeilen.push(ENDE);
  return zeilen.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [ordner, art, ...rest] = process.argv.slice(2);
  if (!ordner) { console.error('Aufruf: node scripts/lucide-ikonen.mjs <lucide-static/icons> [--svg name | --maske name strich farbe]'); process.exit(2); }
  if (art === '--svg') console.log(markup(ordner, rest[0]));
  else if (art === '--maske') console.log(maske(ordner, rest[0], rest[1] ?? '2', rest[2] ?? 'black'));
  else {
    const alt = readFileSync(ZIEL, 'utf8');
    const a = alt.indexOf(ANFANG); const e = alt.indexOf(ENDE);
    if (a < 0 || e < 0) { console.error('Markierungen in konto/js/ikonen.js fehlen'); process.exit(1); }
    writeFileSync(ZIEL, alt.slice(0, a) + block(ordner) + alt.slice(e + ENDE.length));
    console.log(`ikonen.js: ${GRUPPEN.flatMap(([, n]) => n).length} Symbole aus ${ordner}`);
  }
}
