#!/usr/bin/env node
// Baut die Umzugsseite, die nach dem Wechsel zur Konto-App statt der alten Gratis-App
// unter saldwell.com/app/ liegt (siehe DEPLOY.md, „Produktion mit Kontopflicht“).
//
//   node scripts/build-umzug.mjs [zielordner] [--app-url=https://app.saldwell.com]
//   APP_URL=https://app.saldwell.com node scripts/build-umzug.mjs
//
// Standard-Ziel: dist-umzug/. APP_URL ist Pflicht (Argument vor Umgebungsvariable).
// Ergebnis: index.html, css/, js/, fonts/inter-var.woff2 und shared/speicher-schluessel.js.
// In js/*.js wird `../../shared/` zu `../shared/` (wie in build-static.mjs).
// Keine Abhängigkeiten, nur node:fs und node:path.

import fs from 'node:fs';
import path from 'node:path';
import { pruefeAppUrl } from '../umzug/js/umzug-logik.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const QUELLE = path.join(ROOT, 'umzug');
const PLATZHALTER = '__APP_URL__';

function fail(msg) {
  console.error(`build-umzug: ${msg}`);
  process.exit(1);
}

const args = process.argv.slice(2);
const urlArg = args.find((a) => a.startsWith('--app-url='))?.slice('--app-url='.length);
const zielArg = args.find((a) => !a.startsWith('--')) ?? 'dist-umzug';
const OUT = path.resolve(process.cwd(), zielArg);

let appUrl;
try {
  appUrl = pruefeAppUrl(urlArg ?? process.env.APP_URL ?? '');
} catch (e) {
  fail(`${e.message} Aufruf: APP_URL=https://app.saldwell.com node scripts/build-umzug.mjs [zielordner]`);
}

// Sicherheitsnetz vor dem Löschen: nie das Repo, nie einen Quellordner
const isInside = (child, parent) => {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};
if (isInside(ROOT, OUT)) fail(`Zielordner ${OUT} enthält das Repository, abgebrochen.`);
for (const src of ['web', 'shared', 'server', 'konto', 'umzug', 'scripts', 'tests', '.git', 'node_modules']) {
  if (isInside(OUT, path.join(ROOT, src))) fail(`Zielordner ${OUT} liegt in ${src}/, abgebrochen.`);
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.cpSync(QUELLE, OUT, { recursive: true });
fs.mkdirSync(path.join(OUT, 'shared'), { recursive: true });
fs.copyFileSync(path.join(ROOT, 'shared', 'speicher-schluessel.js'), path.join(OUT, 'shared', 'speicher-schluessel.js'));
fs.mkdirSync(path.join(OUT, 'fonts'), { recursive: true });
for (const f of ['inter-var.woff2', 'OFL-Inter.txt']) fs.copyFileSync(path.join(ROOT, 'web', 'fonts', f), path.join(OUT, 'fonts', f));

// Pfade zu shared/ eine Ebene kürzer
for (const f of fs.readdirSync(path.join(OUT, 'js'))) {
  const p = path.join(OUT, 'js', f);
  const alt = fs.readFileSync(p, 'utf8');
  const neu = alt.replaceAll('../../shared/', '../shared/');
  if (neu !== alt) fs.writeFileSync(p, neu);
}

// Adresse der Konto-App einsetzen (pruefeAppUrl lässt nur eine saubere URL durch; trotzdem für HTML maskieren)
const html = path.join(OUT, 'index.html');
const maskiert = appUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inhalt = fs.readFileSync(html, 'utf8').replaceAll(PLATZHALTER, maskiert);
if (inhalt.includes(PLATZHALTER)) fail('Platzhalter in index.html nicht ersetzt.');
fs.writeFileSync(html, inhalt);

console.log(`build-umzug: ${path.relative(process.cwd(), OUT) || '.'} gebaut, Konto-App: ${appUrl}`);
