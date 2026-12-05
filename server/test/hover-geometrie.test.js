// Hover verschiebt nichts: in :hover-Regeln keine Geometrie (sonst springen Icons und Text, z. B. translateX in der Seitenleiste).
// Erlaubt sind Farbe, Hintergrund, Schatten, Umrandungsfarbe, Deckkraft, Textunterstreichung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { REPO_ROOT } from '../config.js';

const KONTO_CSS = join(REPO_ROOT, 'konto', 'css');
const DATEIEN = [
  ...readdirSync(KONTO_CSS).filter((f) => f.endsWith('.css')).map((f) => join(KONTO_CSS, f)),
  join(REPO_ROOT, 'web', 'css', 'style.css'),
];

// Eigenschaften, die Größe oder Lage ändern. border/border-*: nur wenn darin eine Breite steht (siehe randBreite).
const GEOMETRIE = /^(transform|translate|scale|rotate|padding(-.*)?|margin(-.*)?|font-weight|font-size|(min-|max-)?(width|height)|(min-|max-)?(block|inline)-size|gap|row-gap|column-gap|top|left|right|bottom|inset(-.*)?|letter-spacing|word-spacing|line-height)$/;
const RAND = /^border(-(top|right|bottom|left|block|inline)(-(start|end))?)?$/;

// Ausnahmen: "Datei|Selektor|Eigenschaft" mit Begründung. Bewusst leer; nur mit Grund ergänzen.
const AUSNAHMEN = new Map([]);

/** Zerlegt CSS in { selektor, deklarationen } und löst @media/@supports/@layer/@container auf. */
export function regeln(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const aus = [];
  const rekursiv = (s) => {
    let i = 0;
    while (i < s.length) {
      const auf = s.indexOf('{', i);
      if (auf < 0) break;
      const kopf = s.slice(i, auf).trim();
      // passende schließende Klammer suchen
      let tiefe = 1;
      let j = auf + 1;
      for (; j < s.length && tiefe; j++) {
        if (s[j] === '{') tiefe++;
        else if (s[j] === '}') tiefe--;
      }
      const koerper = s.slice(auf + 1, j - 1);
      // Kopf kann mit erledigten ;-Anweisungen (@import) beginnen
      const k = kopf.slice(kopf.lastIndexOf(';') + 1).trim();
      if (/^@(media|supports|layer|container)\b/.test(k)) rekursiv(koerper);
      else if (!k.startsWith('@')) aus.push({ selektor: k, deklarationen: koerper });
      i = j;
    }
  };
  rekursiv(text);
  return aus;
}

const BREITE = /(?:^|\s)(0|\d*\.?\d+(?:px|em|rem)|thin|medium|thick)(?=\s|$)/;
const randBreite = (name, wert) => (name.endsWith('-width') ? wert.trim() : (wert.match(BREITE)?.[1] ?? null));

/** Geometrie in :hover-Regeln. Rand zählt nur, wenn die Breite von der Regel ohne :hover abweicht (gleiche Datei). */
export function geometrieImHover(css) {
  const alle = regeln(css);
  const basisRand = new Map();
  for (const { selektor, deklarationen } of alle) {
    for (const d of deklarationen.split(';')) {
      const [name, ...w] = d.split(':');
      const n = name.trim().toLowerCase();
      if (RAND.test(n) || /^border.*-width$/.test(n)) {
        const b = randBreite(n, w.join(':'));
        if (b) for (const s of selektor.split(',')) basisRand.set(s.trim().replace(/\s+/g, ' '), b);
      }
    }
  }
  const funde = [];
  for (const { selektor, deklarationen } of alle) {
    if (!selektor.includes(':hover')) continue;
    const teile = selektor.split(',').map((s) => s.trim().replace(/\s+/g, ' ')).filter((s) => s.includes(':hover'));
    for (const d of deklarationen.split(';')) {
      const doppel = d.indexOf(':');
      if (doppel < 0) continue;
      const name = d.slice(0, doppel).trim().toLowerCase();
      const wert = d.slice(doppel + 1).trim();
      if (name.startsWith('--')) continue;
      if (name === 'transform' && /^none\b/.test(wert)) continue; // nimmt eine Verschiebung zurück
      const istRand = RAND.test(name) || /^border.*-width$/.test(name);
      if (istRand) {
        const b = randBreite(name, wert);
        if (!b) continue; // nur Farbe oder Stil
        if (teile.every((s) => basisRand.get(s.replace(/:hover/g, '')) === b)) continue; // gleiche Breite wie ohne Hover
      } else if (!GEOMETRIE.test(name)) continue;
      funde.push({ selektor: teile.join(', '), name, wert });
    }
  }
  return funde;
}

test('Parser: Kommentare, @media und Kurzformen', () => {
  const css = '/* a:hover { padding: 1px } */ @media (min-width: 1px) { .a:hover { transform: translateX(2px); color: red } }'
    + ' .b:hover { border: 2px solid red } .b { border: 1px solid } .e { border: 1px solid } .e:hover { border: 1px solid blue }'
    + ' .c:hover { border-color: red; --x: 3px } .d:hover{transform:none}';
  const f = geometrieImHover(css);
  assert.deepEqual(f.map((x) => `${x.selektor}|${x.name}`), ['.a:hover|transform', '.b:hover|border']);
});

test('CSS: :hover-Regeln ändern keine Geometrie (Konto und Editor)', () => {
  const fehler = [];
  for (const datei of DATEIEN) {
    const rel = relative(REPO_ROOT, datei);
    for (const f of geometrieImHover(readFileSync(datei, 'utf8'))) {
      if (AUSNAHMEN.has(`${rel}|${f.selektor}|${f.name}`)) continue;
      fehler.push(`${rel}: ${f.selektor} { ${f.name}: ${f.wert} }`);
    }
  }
  assert.deepEqual(fehler, [], `Geometrie im Hover:\n${fehler.join('\n')}`);
});
