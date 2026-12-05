// Runde 4: Layout-Sprung der Startseite, runder Knopf im Konto, Trefferflächen und i-Knopf der Einladung.
// Statische Prüfungen; gemessen wird mit scripts/pruefung/rundgang.mjs (CLS, Trefferflächen, Überdeckung).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';

const lies = (...teile) => readFileSync(join(REPO_ROOT, ...teile), 'utf8');
const stil = lies('web', 'css', 'style.css');
const boot = lies('web', 'js', 'boot.js');
const start = lies('web', 'js', 'start.js');
const konto = lies('konto', 'css', 'konto.css');
const nav = lies('konto', 'css', 'navigation.css');
const navJs = lies('konto', 'js', 'navigation.js');
const team = lies('konto', 'css', 'team.css');
const archiv = lies('konto', 'css', 'archiv.css');

test('App: Startseite bleibt bis zum ersten Zeichnen unsichtbar, mit Rückfall ohne Skript', () => {
  assert.match(boot, /classList\.add\('view-start', 'start-laedt'\)/);
  assert.match(start, /root\.classList\.remove\('start-laedt'\)/);
  assert.match(start, /root\.classList\.remove\('view-start', 'start-laedt'\)/);
  assert.match(stil, /html\.start-laedt #start, html\.start-laedt \.footer \{ visibility: hidden; animation: start-zeigen 0s 1\.5s forwards; \}/);
  assert.match(stil, /@keyframes start-zeigen \{ to \{ visibility: visible; \} \}/);
});

test('App: Aktionen der Kopfzeile in der Restspalte, damit eingefügte Knöpfe nichts verschieben', () => {
  assert.match(stil, /html\.view-start \.topbar \{ grid-template-columns: minmax\(0, auto\) 1fr; \}/);
  assert.match(stil, /\.topbar \{ position: static; grid-template-columns: minmax\(0, auto\) 1fr;/);
  assert.match(stil, /\.topbar-actions \{ display: flex; justify-content: flex-end;/);
});

test('Konto: runder Knopf weicht beim Herunterscrollen, mit Fokus immer sichtbar', () => {
  assert.match(nav, /\.k-nav-fab\.ist-weg:not\(:focus-visible\) \{ opacity: 0;[^}]*pointer-events: none; \}/);
  assert.match(navJs, /function verdrahteFab\(fab\)/);
  assert.match(navJs, /verdrahteFab\(fab\);/);
  assert.match(navJs, /\{ passive: true \}/);
  // Platz am Seitenende bleibt
  assert.match(nav, /\.k-seite--nav \.k-fuss \{ padding-bottom: 84px; \}/);
});

test('Konto: kleine Knöpfe und Schalter mit unsichtbarer Trefferfläche aus konto.css', () => {
  assert.match(konto, /\.r-mehr, \.a-kopieren, \.r-schalter \{ --k-ziel: 36px; position: relative; \}/);
  assert.match(konto, /\.r-mehr::after, \.a-kopieren::after, \.r-schalter::before \{/);
  assert.match(konto, /\.r-mehr, \.a-kopieren, \.r-schalter \{ --k-ziel: 44px; \}/);
  assert.doesNotMatch(archiv, /\.a-kopieren::after/);
  assert.match(konto, /\.k-thema-knopf \{ width: max\(36px, var\(--tap\)\); padding: 0; flex: none; \}/);
});

test('Einladung: i-Knopf überdeckt den Satz nicht', () => {
  assert.match(team, /\.t-einladung-kopf \.k-unter \{ line-height: 24px; \}/);
  assert.match(team, /\.t-einladung-kopf \.k-unter > \.r-info \{ height: 24px; margin: 0 -20px 0 0;/);
});

test('Runde 4: Texte ohne Gedankenstriche', () => {
  for (const t of [team, konto, nav, navJs, start, boot]) assert.doesNotMatch(t, /–|—/);
});
