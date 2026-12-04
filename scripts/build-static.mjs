#!/usr/bin/env node
// Baut eine statische Kopie der Gratis-App (z. B. für saldwell.com/app/).
//
//   node scripts/build-static.mjs <zielordner>      (npm run build:static → dist/)
//
// Ergebnis: <ziel>/ = Inhalt von web/, <ziel>/shared/ = Inhalt von shared/.
// Im Repo importieren Module in web/js/ die Shared-Module mit `../../shared/…`
// (passt, wenn web/ unter /web/ oder der Server shared/ unter /shared/ ausliefert).
// In der statischen Kopie liegt shared/ eine Ebene tiefer, deshalb werden die
// Pfade umgeschrieben: in dist/js/*.js wird `../../shared/` zu `../shared/`,
// in dist/index.html ggf. `../shared/` zu `shared/` (allgemein: eine Ebene `../` weniger).
// Keine Abhängigkeiten, nur node:fs und node:path.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..'); // Node ≥ 20.11
const WEB = path.join(ROOT, 'web');
const SHARED = path.join(ROOT, 'shared');

function fail(msg) {
  console.error(`build-static: ${msg}`);
  process.exit(1);
}

const arg = process.argv[2];
if (!arg) fail('Zielordner fehlt. Aufruf: node scripts/build-static.mjs <zielordner>');
const OUT = path.resolve(process.cwd(), arg);

// Sicherheitsnetz vor dem Löschen: nie das Repo, nie Quellordner, nie einen Elternordner davon
const isInside = (child, parent) => {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};
if (isInside(ROOT, OUT)) fail(`Zielordner ${OUT} enthält das Repository – abgebrochen.`);
for (const src of [WEB, SHARED, path.join(ROOT, 'server'), path.join(ROOT, 'scripts'), path.join(ROOT, 'tests'), path.join(ROOT, '.git'), path.join(ROOT, 'node_modules')]) {
  if (isInside(OUT, src)) fail(`Zielordner ${OUT} liegt in ${path.relative(ROOT, src)}/ – abgebrochen.`);
}
if (!fs.existsSync(path.join(WEB, 'index.html'))) fail('web/index.html fehlt.');
if (!fs.statSync(SHARED, { throwIfNoEntry: false })?.isDirectory()) fail('shared/ fehlt.');

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.cpSync(WEB, OUT, { recursive: true });
fs.cpSync(SHARED, path.join(OUT, 'shared'), { recursive: true });

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(p));
    else if (entry.isFile()) files.push(p);
  }
  return files;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const OUT_SHARED = path.join(OUT, 'shared');
const allFiles = walk(OUT);
let rewritten = 0;

for (const file of allFiles) {
  if (isInside(file, OUT_SHARED)) continue; // shared/ bleibt unverändert
  const ext = path.extname(file).toLowerCase();
  if (!['.js', '.mjs', '.html'].includes(ext)) continue;
  // Tiefe der Datei unter <ziel>/ (dist/js/app.js → 1, dist/index.html → 0)
  const depth = path.relative(OUT, path.dirname(file)).split(path.sep).filter(Boolean).length;
  // Im Repo liegt die Datei eine Ebene tiefer (web/…), also ein `../` mehr bis zu shared/
  const from = '../'.repeat(depth + 1) + 'shared/';
  const to = (depth === 0 ? '' : '../'.repeat(depth)) + 'shared/';
  const src = fs.readFileSync(file, 'utf8');
  // nur Pfade, die genau mit `from` beginnen (Anführungszeichen, Klammer, = oder Leerraum davor)
  const re = new RegExp(`(^|[\\s"'\`(=,])${escapeRe(from)}`, 'g');
  const out = src.replace(re, `$1${to}`);
  if (out !== src) {
    fs.writeFileSync(file, out);
    rewritten++;
  }
}

// Kontrolle: in den App-Dateien darf kein Pfad mehr aus dem Zielordner herausführen
const leftovers = [];
for (const file of allFiles) {
  if (isInside(file, OUT_SHARED)) continue;
  const ext = path.extname(file).toLowerCase();
  if (!['.js', '.mjs'].includes(ext)) continue;
  // ab Tiefe 2 (dist/js/x/…) ist ../../shared/ der richtige Pfad
  if (path.relative(OUT, path.dirname(file)).split(path.sep).filter(Boolean).length > 1) continue;
  if (fs.readFileSync(file, 'utf8').includes('../../shared/')) leftovers.push(path.relative(OUT, file));
}
if (leftovers.length) fail(`noch ../../shared/ in: ${leftovers.join(', ')}`);

console.log(`build-static: ${allFiles.length} Dateien nach ${path.relative(process.cwd(), OUT) || '.'}/ kopiert, ${rewritten} umgeschrieben.`);
