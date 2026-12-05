// Gemeinsame Navigation der angemeldeten Konto-Seiten: konto/js/navigation.js und konto/css/navigation.css.
// Statische Prüfungen: jede Seite bindet Stil und Skript genau einmal ein, reserviert den Platz
// (body.k-seite--nav, leeres nav#k-nav) und alle Ziele der Navigation gibt es unter konto/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';

const KONTO = join(REPO_ROOT, 'konto');
const lies = (pfad) => readFileSync(pfad, 'utf8');
const SEITEN = ['rechnungen.html', 'angebote.html', 'serien.html', 'archiv.html', 'export.html', 'team.html'];
const NAV_JS = lies(join(KONTO, 'js', 'navigation.js'));
const NAV_CSS = lies(join(KONTO, 'css', 'navigation.css'));
const STIL = '<link rel="stylesheet" href="/konto/css/navigation.css">';
const SKRIPT = '<script type="module" src="/konto/js/navigation.js"></script>';

const anzahl = (text, teil) => text.split(teil).length - 1;

for (const name of SEITEN) {
  const H = lies(join(KONTO, name));

  test(`${name}: Navigation einmal im head, Platz reserviert, kein alter Rücksprung`, () => {
    const kopfEnde = H.indexOf('</head>');
    assert.equal(anzahl(H, STIL), 1, 'navigation.css');
    assert.equal(anzahl(H, SKRIPT), 1, 'navigation.js');
    assert.ok(H.indexOf(STIL) < kopfEnde && H.indexOf(SKRIPT) < kopfEnde, 'beides im head');
    assert.ok(H.indexOf('/konto/css/konto.css') < H.indexOf(STIL), 'nach konto.css');
    assert.match(H, /<body class="k-seite k-seite--nav">/);
    assert.equal(anzahl(H, '<nav class="k-nav" id="k-nav" aria-label="Bereiche"></nav>'), 1);
    // nav direkt nach dem Kopf
    assert.match(H, /<\/header>\s*<nav class="k-nav" id="k-nav"/);
    assert.doesNotMatch(H, /href="\/konto\/">Übersicht<\/a>/);
    // Die Seiten-Skripte schreiben weiter in #email
    assert.match(H, /id="email"/);
  });
}

test('navigation.js: kein innerHTML, keine Gedankenstriche, API über api.js', () => {
  assert.doesNotMatch(NAV_JS, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write/);
  assert.doesNotMatch(NAV_JS, /[–—]/);
  assert.doesNotMatch(NAV_CSS, /[–—]/);
  assert.match(NAV_JS, /import \{ api \} from '\.\/api\.js'/);
  assert.doesNotMatch(NAV_JS, /\bfetch\(/);
});

test('navigation.js: jedes Ziel gibt es unter konto/, Neue Rechnung führt in den Editor', () => {
  const hrefs = [...NAV_JS.matchAll(/href: '([^']+)'/g)].map((m) => m[1]);
  const konto = hrefs.filter((h) => h.startsWith('/konto/'));
  assert.ok(konto.length >= 7, 'sieben Bereiche');
  for (const h of konto) {
    const datei = h === '/konto/' ? 'index.html' : h.slice('/konto/'.length);
    assert.ok(existsSync(join(KONTO, datei)), `${h} fehlt`);
  }
  // Neue Rechnung: direkter Weg in einen frischen Entwurf (web/js/start.js wertet ?neu= aus)
  for (const h of hrefs.filter((x) => !x.startsWith('/konto/'))) assert.equal(h, '/?neu=rechnung');
  // beide Wege zur neuen Rechnung sind schreibend markiert
  assert.equal(anzahl(NAV_JS, "href: '/?neu=rechnung', 'data-schreibt': true"), 1);
  assert.match(NAV_JS, /'aria-label': 'Neue Rechnung'[^\n]*'data-schreibt': true/);
});

test('navigation.js: Rollen, Blatt, Abmelden und Schnittstelle', () => {
  assert.match(NAV_JS, /'konto:firma'/);
  assert.match(NAV_JS, /dataset\.rolle/);
  assert.match(NAV_JS, /showModal\(\)/);
  assert.match(NAV_JS, /'cancel'/);
  assert.match(NAV_JS, /'aria-current': ist \? 'page'/);
  assert.match(NAV_JS, /api\('POST', '\/api\/konto\/abmelden'\)/);
  assert.match(NAV_JS, /localStorage\.removeItem\('saldwell:cloud:v1'\)/);
  assert.match(NAV_JS, /localStorage\.removeItem\('saldwell-archiv-hochgeladen'\)/);
  assert.match(NAV_JS, /location\.replace\('\/konto\/anmelden\.html'\)/);
  assert.match(NAV_JS, /id: 'nav-backup'/);
  for (const name of ['ich', 'backupSlot', 'abmelden', 'aktiverBereich', 'baueNavigation']) {
    assert.match(NAV_JS, new RegExp(`export (?:async )?function ${name}\\(`), name);
  }
  // Steuerberater: Angebote, Serien und Team sind ausgeblendet
  for (const id of ['angebote', 'serien', 'team']) assert.match(NAV_JS, new RegExp(`id: '${id}'[^\\n]*stb: false`), id);
  for (const id of ['uebersicht', 'rechnungen', 'archiv', 'export']) assert.match(NAV_JS, new RegExp(`id: '${id}'[^\\n]*stb: true`), id);
});

test('navigation.css: Tokens, Breakpoint 900 px, ruhige Bewegung, Druck', () => {
  assert.match(NAV_CSS, /@media \(min-width: 900px\)/);
  assert.match(NAV_CSS, /--k-nav-breite: 232px/);
  assert.match(NAV_CSS, /\.k-seite--nav \{ padding-left: var\(--k-nav-breite\); \}/);
  assert.match(NAV_CSS, /env\(safe-area-inset-bottom\)/);
  assert.match(NAV_CSS, /var\(--ring\)/);
  assert.match(NAV_CSS, /prefers-reduced-motion: reduce/);
  assert.match(NAV_CSS, /@media print \{\s*\.k-nav \{ display: none !important; \}/);
  assert.match(NAV_CSS, /\[data-rolle="accountant"\] \.k-nav \[data-ohne-stb\]/);
});
