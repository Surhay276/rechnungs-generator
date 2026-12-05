// Oberfläche „Neue Firma“ als Vollbild-Seite: konto/firma-neu.html, konto/js/firma-neu.js, konto/css/firma-neu.css.
// Statische Prüfungen (CSP, keine Inline-Skripte, Elemente vorhanden) und Auslieferung über konto-seiten.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import { buildApp } from '../app.js';
import { kontoSeitenPlugin } from '../konto-seiten.js';

const KONTO = join(REPO_ROOT, 'konto');
const WEB = join(REPO_ROOT, 'web');
const lies = (...teile) => readFileSync(join(KONTO, ...teile), 'utf8');
const H = lies('firma-neu.html');
const JS = lies('js', 'firma-neu.js');
const CSS = lies('css', 'firma-neu.css');

const cspMeta = (h) => h.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/i)?.[1] ?? null;

test('firma-neu.html: gleiche CSP wie die anderen Konto-Seiten', () => {
  const csp = cspMeta(H);
  assert.ok(csp, 'CSP-Meta fehlt');
  assert.equal(csp, cspMeta(lies('team.html')));
  assert.match(csp, /script-src 'self'/);
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
});

test('firma-neu.html: keine Inline-Skripte, keine Inline-Handler, nur Skripte mit src', () => {
  const skripte = [...H.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(skripte.length >= 3);
  for (const [, attr, inhalt] of skripte) {
    assert.match(attr, /\ssrc="\/konto\/js\/[\w-]+\.js"/, attr);
    assert.equal(inhalt.trim(), '', 'kein Inline-Skript');
  }
  assert.doesNotMatch(H, /\son[a-z]+\s*=/i, 'keine Inline-Handler');
  assert.doesNotMatch(H, /javascript:/i);
  assert.ok(H.includes('<script type="module" src="/konto/js/ikonen.js"></script>'));
  assert.ok(H.includes('<script type="module" src="/konto/js/firma-neu.js"></script>'));
  assert.ok(H.indexOf('<script src="/konto/js/thema.js"></script>') < H.indexOf('rel="stylesheet"'), 'thema.js vor den Stylesheets');
  assert.ok(H.includes('href="/konto/css/firma-neu.css"'));
});

test('firma-neu.html: Vollbild mit Zurück, Schließen, Titel, Feld, Fehler am Feld, Plan-Hinweis und Hauptknopf', () => {
  assert.match(H, /<a class="fn-rund" id="zurueck" href="\/konto\/" aria-label="Zurück"><span class="k-ikon-platz" data-ikon="arrow-left"><\/span><\/a>/);
  assert.match(H, /<a class="fn-rund" id="schliessen" href="\/konto\/" aria-label="Schließen"><span class="k-ikon-platz" data-ikon="x"><\/span><\/a>/);
  assert.match(H, /<h1 class="fn-titel" id="titel">Neue Firma<\/h1>/);
  assert.match(H, /<label class="k-label" for="name">Name der Firma<\/label>/);
  assert.match(H, /<input class="k-eingabe" id="name"[^>]*maxlength="200"[^>]*aria-describedby="name-fehler"/);
  assert.match(H, /id="name-fehler" role="alert" hidden/);
  assert.match(H, /id="plan"[^>]*hidden/);
  assert.match(H, /id="plan-link" href="https:\/\/saldwell\.de\/preise\/" target="_blank" rel="noopener"/);
  assert.match(H, /<button type="submit" class="k-knopf fn-knopf" id="anlegen">Firma anlegen<\/button>/);
  assert.doesNotMatch(H, /<dialog\b/, 'kein Pop-up');
  assert.doesNotMatch(H, /firmenwahl\.js|navigation\.js/, 'Vollbild ohne Firmenwahl und Navigation');
  assert.doesNotMatch(H, /<svg\b(?![^>]*class="k-logo")/, 'Symbole nur über ikonen.js (außer Saldwell-Zeichen)');
  // Texte: keine Gedankenstriche
  assert.doesNotMatch(H.replace(/<[^>]*>/g, ' '), /[–—]/);
});

test('firma-neu.css: Hauptknopf am Handy fest unten, 44 px Touch-Ziele', () => {
  assert.match(CSS, /@media \(max-width: 640px\) \{[\s\S]*\.fn-leiste \{[^}]*position: fixed;[^}]*bottom: 0;/);
  assert.match(CSS, /env\(safe-area-inset-bottom\)/);
  assert.match(CSS, /\.fn-rund \{[^}]*width: 44px; height: 44px;/);
  assert.doesNotMatch(CSS, /content:\s*"[^"]*[–—]/);
});

test('firma-neu.js: POST über api.js, sicherer Rücksprung, Plan-Hinweis, kein innerHTML', () => {
  assert.match(JS, /import \{ api \} from '\.\/api\.js'/);
  assert.match(JS, /api\('POST', PFADE\.firmen, firmaKoerper\(name\)\)/);
  assert.match(JS, /sicheresZiel\(/);
  assert.match(JS, /location\.replace\(zielNachAnlegen\)/, 'nach Erfolg zurück zur Ausgangsseite (neue Firma aktiv)');
  assert.match(JS, /zielNachFirmenwechsel\(ziel\) \?\? ziel/, 'Datensatz der alten Firma: zur Liste');
  assert.match(JS, /art === 'plan'/);
  assert.match(JS, /upgradeUrl\(err\.daten\)/);
  assert.match(JS, /aria-invalid/);
  assert.doesNotMatch(JS, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write|\bfetch\(/);
  for (const m of JS.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)) assert.doesNotMatch(m[2], /[–—]/, m[2]);
});

test('rueckZiel: nur eigene Pfade, nie die Seite selbst', async () => {
  // Modul ohne DOM laden: nur die reine Funktion prüfen (Quelltext ab "export function rueckZiel")
  const { sicheresZiel } = await import('../../konto/js/formular.js');
  const quelle = JS.match(/export function rueckZiel\(suche\) \{[\s\S]*?\n\}/)[0].replace('export ', '');
  const rueckZiel = new Function('sicheresZiel', 'SEITE', `${quelle}; return rueckZiel;`)(sicheresZiel, '/konto/firma-neu.html');
  assert.equal(rueckZiel('?zurueck=%2Fkonto%2Frechnungen.html'), '/konto/rechnungen.html');
  assert.equal(rueckZiel('?zurueck=%2Fkonto%2Frechnungen.html%3Fstatus%3Doffen'), '/konto/rechnungen.html?status=offen');
  assert.equal(rueckZiel(''), '/konto/');
  assert.equal(rueckZiel('?zurueck=https%3A%2F%2Fboese.example'), '/konto/');
  assert.equal(rueckZiel('?zurueck=%2F%2Fboese.example'), '/konto/');
  assert.equal(rueckZiel('?zurueck=%2Fkonto%2Ffirma-neu.html%3Fzurueck%3D%2F'), '/konto/');
});

// ---------- Auslieferung ----------
let app;
before(async () => {
  app = await buildApp({ logger: false, production: false, konto: false });
  await app.register(kontoSeitenPlugin, { kontoRoot: KONTO, webRoot: WEB });
  await app.ready();
});
after(() => app?.close());

test('konto-seiten.js liefert firma-neu.html und ihre Dateien aus', async () => {
  for (const url of ['/konto/firma-neu.html', '/konto/js/firma-neu.js', '/konto/css/firma-neu.css', '/konto/js/ikonen.js']) {
    const res = await app.inject(url);
    assert.equal(res.statusCode, 200, url);
  }
  const res = await app.inject('/konto/firma-neu.html?zurueck=%2Fkonto%2F');
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['content-type'], /^text\/html/);
  assert.equal(res.headers['cache-control'], 'no-cache');
});
