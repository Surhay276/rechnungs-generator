// Rechnungsdesign im Reiter „Rechnung“ (konto/einstellungen.html): Farbrad, Hex-Feld, Tabellenkopf
// als Segment und Mini-Vorschau. Statische Prüfungen und Tests der reinen Logik (farbrad-logik.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import * as R from '../../konto/js/farbrad-logik.js';
import { PRESET_COLORS, DEFAULT_COLOR, invoiceTheme } from '../../shared/color.js';

const KONTO = join(REPO_ROOT, 'konto');
const H = readFileSync(join(KONTO, 'einstellungen.html'), 'utf8');
const lies = (...teile) => readFileSync(join(KONTO, ...teile), 'utf8');

test('einstellungen.html: Design mit Farbkreisen, Hex-Feld, Farbrad-Platz, Segment und Vorschau', () => {
  assert.match(H, /href="\/konto\/css\/farbrad\.css"/);
  for (const id of ['farben', 'hex-eingabe', 'hex-punkt', 'farbrad-platz', 'design-vorschau', 'design-vorschau-logo']) {
    assert.match(H, new RegExp(`id="${id}"`), id);
  }
  // Tabellenkopf: echte Radio-Knöpfe (Tastatur und Screenreader), nur optisch als Segment
  assert.match(H, /class="fr-segment"/);
  assert.equal([...H.matchAll(/type="radio" name="kopf" value="(filled|light)" data-kopf/g)].length, 2);
  // Hex-Feld hat einen zugänglichen Namen, die Vorschau ist nur Deko
  assert.match(H, /<label class="k-nur-sr" for="hex-eingabe">Farbcode<\/label>/);
  assert.match(H, /<figure class="fr-vorschau" aria-hidden="true">/);
});

test('farbrad.js und einstellungen-firma.js: strenge CSP, Slider per Tastatur, keine Gedankenstriche', () => {
  const rad = lies('js', 'farbrad.js');
  const firma = lies('js', 'einstellungen-firma.js');
  for (const [name, q] of [['farbrad.js', rad], ['farbrad-logik.js', lies('js', 'farbrad-logik.js')], ['einstellungen-firma.js', firma]]) {
    assert.doesNotMatch(q, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\.style\.cssText/, name);
    for (const s of q.matchAll(/'([^'\n]*)'|`([^`]*)`/g)) assert.doesNotMatch(s[0], /[–—]/, `${name}: ${s[0]}`);
  }
  assert.match(rad, /setAttribute\('role', 'slider'\)/);
  assert.match(rad, /aria-valuetext/);
  assert.match(rad, /'keydown'/);
  assert.match(rad, /'Escape'/);
  assert.match(firma, /erstelleFarbrad\(/);
  assert.match(firma, /aria-controls', 'farbrad'/);
  // Speichern weiter über design.color und design.head
  assert.match(firma, /werte\['design\.color'\] = entwurf\.farbe/);
  assert.match(firma, /werte\['design\.head'\] = entwurf\.kopf/);
});

test('farbrad.css: 44 px Tippflächen, verborgenes Farbrad braucht keinen Platz', () => {
  const css = lies('css', 'farbrad.css');
  assert.match(css, /\.fr-farben \.e-farbe \{[^}]*width: 44px; height: 44px;/);
  assert.match(css, /\.fr-feld\[hidden\] \{ display: none; \}/);
  assert.match(css, /prefers-reduced-motion/);
});

test('Logik: Punkt im Rad → Farbton und Sättigung, Griff zurück an dieselbe Stelle', () => {
  assert.deepEqual(R.punktImRad(100, 0, 100), { h: 0, s: 1 });
  const unten = R.punktImRad(0, 50, 100);
  assert.equal(unten.h, 90);
  assert.equal(unten.s, 0.5);
  assert.equal(R.punktImRad(-300, 0, 100).s, 1); // außerhalb: Rand
  assert.equal(R.punktImRad(0, 0, 0).s, 0);
  const lage = R.griffLage(90, 0.5);
  assert.ok(Math.abs(lage.x - 50) < 1e-9);
  assert.ok(Math.abs(lage.y - 75) < 1e-9);
  assert.deepEqual(R.griffLage(0, 0), { x: 50, y: 50 });
});

test('Logik: Tastatur am Farbrad', () => {
  const s = { h: 358, s: 0.5, v: 0.6 };
  assert.equal(R.tasteImRad(s, 'ArrowRight').h, 2); // dreht über 360 hinaus
  assert.equal(R.tasteImRad(s, 'ArrowLeft', true).h, 343);
  assert.equal(R.tasteImRad(s, 'ArrowUp').s, 0.54);
  assert.equal(R.tasteImRad({ ...s, s: 0.02 }, 'ArrowDown').s, 0);
  assert.equal(R.tasteImRad({ ...s, v: 0.99 }, 'PageUp').v, 1);
  assert.equal(R.tasteImRad(s, 'Home').h, 0);
  assert.equal(R.tasteImRad(s, 'Tab'), null);
  assert.equal(R.helligkeitNachTipp(0.1), 0.75);
  assert.equal(R.helligkeitNachTipp(0.8), 0.8);
  assert.match(R.radText({ h: 173, s: 0.86, v: 0.46 }), /^#[0-9A-F]{6}, Farbton 173 Grad, Sättigung 86 %$/);
});

test('Logik: Hex hin und zurück, Vorgaben, Vorschau-Farben', () => {
  for (const { hex } of PRESET_COLORS) {
    const { h, s, v } = R.hexToHsv(hex);
    assert.equal(R.hsvToHex(h, s, v), hex);
    assert.equal(R.istVorgabe(hex), true);
  }
  assert.equal(R.istVorgabe('#107569'.toLowerCase()), true);
  assert.equal(R.istVorgabe('#123456'), false);
  const gefuellt = R.vorschauFarben('#107569', 'filled');
  const t = invoiceTheme('#107569');
  assert.equal(gefuellt['--fr-kopf-grund'], t.accent);
  assert.equal(gefuellt['--fr-kopf-schrift'], t.onAccent);
  assert.equal(gefuellt['--fr-titel'], t.text);
  const hell = R.vorschauFarben('#107569', 'light');
  assert.equal(hell['--fr-kopf-grund'], t.soft);
  assert.equal(hell['--fr-kopf-linie'], t.accent);
  // Ungültige Farbe → Standard
  assert.equal(R.vorschauFarben('kaputt', 'filled')['--fr-kopf-grund'], invoiceTheme(DEFAULT_COLOR).accent);
});
