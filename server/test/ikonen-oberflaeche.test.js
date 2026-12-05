// Symbolsatz der Konto-Seiten (konto/js/ikonen.js): Lucide 1.88, ein Begriff ein Symbol, Strich nach Größe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';

const KONTO = join(REPO_ROOT, 'konto');
const lies = (p) => readFileSync(p, 'utf8');
const { IKONEN, ALIAS, ikonFormen } = await import('../../konto/js/ikonen.js');

const dateien = (ordner, endung) => readdirSync(ordner).filter((f) => f.endsWith(endung)).map((f) => join(ordner, f));
const HTML = dateien(KONTO, '.html').map((p) => [p, lies(p)]);
const JS = dateien(join(KONTO, 'js'), '.js').map((p) => [p, lies(p)]);

test('ikonen.js: jedes genutzte Symbol gibt es (sonst stünde still der Fehler-Kreis da)', () => {
  const namen = new Map();
  const merke = (name, wo) => namen.set(name, wo);
  for (const [p, h] of HTML) for (const m of h.matchAll(/data-ikon="([^"]+)"/g)) merke(m[1], p);
  for (const [p, j] of JS) {
    for (const m of j.matchAll(/\bikon\('([a-z0-9-]+)'/g)) merke(m[1], p);
    for (const m of j.matchAll(/\b(?:ikon|symbol): '([a-z0-9-]+)'/g)) merke(m[1], p);
  }
  assert.ok(namen.size > 40);
  for (const [name, wo] of namen) assert.ok(IKONEN[name], `${name} fehlt in ikonen.js (${wo})`);
});

test('ikonen.js: ältere Schlüssel bleiben gültig und zeigen dieselbe Form wie der Lucide-Name', () => {
  for (const [alt, name] of Object.entries(ALIAS)) {
    assert.ok(IKONEN[name], name);
    assert.equal(IKONEN[alt], IKONEN[name], alt);
  }
  assert.equal(ikonFormen('gibt-es-nicht'), IKONEN['circle-alert']);
  // Bedeutungen nach dem Icon-Plan
  for (const name of ['house', 'file-pen-line', 'file-pen', 'user-x', 'store', 'file-spreadsheet', 'chart-column', 'list-todo', 'history',
    'shield-check', 'undo-2', 'circle-x', 'bell-ring', 'send', 'ellipsis', 'trash-2', 'file-code', 'save', 'map-pin', 'copy', 'minus']) {
    assert.ok(IKONEN[name], name);
  }
  // Mehr ist immer waagrecht, Senden ist der Papierflieger und nicht der Umschlag
  assert.equal(IKONEN['more-vertical'], undefined);
  assert.notDeepEqual(IKONEN.send, IKONEN.mail);
  const ikonenJs = lies(join(KONTO, 'js', 'ikonen.js'));
  assert.match(ikonenJs, /ISC License/);
  assert.match(ikonenJs, /lucide-static 1\.88/);
});

test('Bedeutung: ein Begriff, ein Symbol', () => {
  const datei = (n) => lies(join(KONTO, n));
  const js = (n) => lies(join(KONTO, 'js', n));
  assert.match(js('navigation.js'), /angebote: 'file-pen-line'/);
  assert.match(js('zustaende.js'), /angebot: 'file-pen-line'/);
  assert.match(datei('angebote.html'), /data-ikon="file-pen-line"/);
  assert.match(js('uebersicht.js'), /entwuerfe: 'file-pen'/);
  assert.match(js('uebersicht.js'), /angebote: 'file-pen-line'/);
  const r = js('rechnungen.js');
  assert.match(r, /text: 'Mahnung senden'[^}]*ikon: 'bell-ring'/);
  assert.match(r, /text: 'Verlauf'[^}]*ikon: 'history'/);
  assert.match(r, /text: 'Stornieren'[^}]*ikon: 'undo-2'/);
  assert.match(js('team.js'), /text: 'Zurückziehen', ikon: 'user-x'/);
  assert.match(js('angebote.js'), /text: 'Als abgelehnt markieren', ikon: IKON\.abgelehnt/);
  assert.match(js('angebote-ui.js'), /abgelehnt: 'circle-x'/);
  assert.match(js('ansicht-logik.js'), /titel: 'Kennzahlen', ikon: 'chart-column'/);
  assert.match(js('ansicht-logik.js'), /titel: 'Als Nächstes', ikon: 'list-todo'/);
  assert.match(js('export.js'), /ikon\('triangle-alert', 'k-ikon x-warnung-zeichen'\)/);
  assert.match(datei('einladung.html'), /k-symbol" aria-hidden="true"><span class="k-ikon-platz" data-ikon="user-plus">/);
  assert.match(datei('cloud.html'), /data-ikon="shield-check"/);
  assert.match(datei('willkommen.html'), /id="ust-klein">\s*<span class="k-featured k-featured--md" aria-hidden="true"><span class="k-ikon-platz" data-ikon="store">/);
  // Kacheln der Übersicht springen innerhalb der App: chevron-right, arrow-up-right nur für externe Links
  const index = datei('index.html');
  assert.equal((index.match(/d-kachel-pfeil" data-ikon="chevron-right"/g) ?? []).length, 3);
  assert.doesNotMatch(index, /d-kachel-pfeil" data-ikon="arrow-up-right"/);
  // Editor-Brücken: Senden ist eine Aktion, Angebote und Serien mit ihren eigenen Symbolen
  assert.match(js('bruecke-abschluss.js'), /lucide\('send', 'icon'\), text\]/);
  const plus = js('bruecke-plus.js');
  assert.match(plus, /punkt\('Zu den Angeboten', SYMBOL\.angebot,/);
  assert.match(plus, /punkt\('Wiederkehrende Rechnungen', SYMBOL\.serie,/);
  assert.doesNotMatch(plus, /PFAD|'M\d/, 'keine eigenen Pfade mehr');
  assert.doesNotMatch(js('cloud-bruecke.js'), /'M\d/, 'keine eigenen Pfade mehr');
  assert.doesNotMatch(js('bewegung.js'), /'M\d|document\.createElementNS/, 'Haken aus ikonen.js');
});

test('Strich nach Anzeigegröße: bis 16 px 2, 17 bis 22 px 1,75, ab 23 px 1,5', () => {
  const css = lies(join(KONTO, 'css', 'konto.css'));
  assert.match(css, /\n\.k-ikon \{ width: 20px; height: 20px;[^}]*stroke-width: 1\.75;/);
  assert.match(css, /\n\.k-ikon--sm, \.k-ikon-platz\.k-ikon--sm \{ width: 16px; height: 16px; stroke-width: 2; \}/);
  assert.match(css, /\.k-featured--sm \{[^}]*--kf-strich: 2;/);
  assert.match(css, /\.k-featured--md \{[^}]*--kf-strich: 1\.75;/);
  assert.match(css, /\.k-featured--lg \{[^}]*--kf-strich: 1\.5;/);
  assert.match(css, /\.k-featured--xl \{[^}]*--kf-strich: 1\.5;/);
  assert.match(css, /\.k-leer-zeichen > \.k-ikon-platz \{ width: var\(--kf-ikon\); height: var\(--kf-ikon\); stroke-width: var\(--kf-strich\); \}/);
  // Masken der Meldungen (20 px) mit Strich 1,75
  for (const n of ['info', 'warnung', 'fehler', 'erfolg']) assert.match(css, new RegExp(`--k-maske-${n}: url\\("data:image/svg\\+xml,[^"]*stroke-width='1\\.75'`), n);
  // Jede Regel, die ein Symbol auf 16 px oder kleiner setzt, setzt Strich 2; 24 px setzt 1,5
  for (const p of dateien(join(KONTO, 'css'), '.css')) {
    for (const [, sel, rumpf] of lies(p).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/\.k-ikon(?![-\w])/.test(sel) || /\.d-leer/.test(sel)) continue;
      const w = /(?<![-\w])width: (\d+)px/.exec(rumpf);
      if (!w) continue;
      const px = Number(w[1]);
      if (px <= 16) assert.match(rumpf, /stroke-width: 2;/, `${p}: ${sel.trim()}`);
      else if (px >= 23) assert.match(rumpf, /stroke-width: 1\.5;/, `${p}: ${sel.trim()}`);
      else assert.doesNotMatch(rumpf, /stroke-width: (?!1\.75)/, `${p}: ${sel.trim()}`);
    }
  }
});
