// Logo-Feld der Einstellungen (konto/einstellungen.html, Reiter Rechnung): Upload-Zone nach Untitled UI.
// Statische Prüfungen am HTML/JS/CSS und Test der reinen Prüflogik aus konto/js/logo-feld.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import { pruefeLogoDatei, LOGO_TYPEN, LOGO_TEXTE, SVG_GRENZE } from '../../konto/js/logo-feld.js';
import { IKONEN } from '../../konto/js/ikonen.js';

const KONTO = join(REPO_ROOT, 'konto');
const H = readFileSync(join(KONTO, 'einstellungen.html'), 'utf8');
const JS = readFileSync(join(KONTO, 'js', 'logo-feld.js'), 'utf8');
const FIRMA = readFileSync(join(KONTO, 'js', 'einstellungen-firma.js'), 'utf8');
const CSS = readFileSync(join(KONTO, 'css', 'logo-feld.css'), 'utf8');
const abschnitt = H.slice(H.indexOf('id="logo-feld"'), H.indexOf('id="logo-fehler"') + 200);

test('Logo: die ganze Zone ist ein Knopf, kein Feld mit Knopf daneben', () => {
  assert.match(abschnitt, /<button type="button" class="lf-zone" id="logo-zone" aria-label="Logo hochladen"/);
  assert.match(abschnitt, /aria-describedby="logo-formate logo-fehler"/);
  // Dateiauswahl versteckt und nicht per Tab erreichbar (die Zone übernimmt Fokus und Tastatur)
  assert.match(abschnitt, /<input type="file" id="logo-datei" accept="image\/png,image\/jpeg,image\/svg\+xml,image\/webp" class="k-nur-sr" tabindex="-1" aria-hidden="true">/);
  assert.match(abschnitt, /Zum Hochladen tippen/);
  assert.match(abschnitt, /oder Datei hierher ziehen/);
  assert.match(abschnitt, /PNG, JPG, SVG oder WebP/);
  assert.match(abschnitt, /data-ikon="cloud-upload"/);
  assert.doesNotMatch(abschnitt, />Hochladen</);
  // Kein Untertitel mehr im Abschnittskopf
  assert.match(H, /<div class="e-abschnitt-kopf"><h2 class="e-name">Logo<\/h2><p class="e-unter">Steht oben rechts auf jeder Rechnung\.<\/p><\/div>/);
  assert.match(H, /href="\/konto\/css\/logo-feld\.css"/);
});

test('Logo: Ersetzen und Entfernen mit Symbolen, Fehlerzeile unter der Zone', () => {
  assert.match(abschnitt, /id="logo-aktionen" hidden/);
  assert.match(abschnitt, /id="logo-ersetzen"><span class="k-ikon-platz" data-ikon="upload"><\/span>Ersetzen<\/button>/);
  assert.match(abschnitt, /id="logo-entfernen"><span class="k-ikon-platz" data-ikon="trash"><\/span>Entfernen<\/button>/);
  assert.match(abschnitt, /id="logo-fehler" aria-live="polite"/);
  for (const name of ['cloud-upload', 'upload', 'trash', 'image']) assert.ok(IKONEN[name], name);
});

test('Logo: Skript nutzt nur IDs aus dem HTML, kein innerHTML, keine Gedankenstriche', () => {
  const ids = new Set([...H.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  for (const m of JS.matchAll(/\$\('([a-z-]+)'\)/g)) assert.ok(ids.has(m[1]), `#${m[1]} fehlt im HTML`);
  for (const quelle of [JS, CSS]) {
    assert.doesNotMatch(quelle, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
    assert.doesNotMatch(quelle, /[–—]/);
  }
  assert.doesNotMatch(abschnitt, /[–—]/);
  // Drag and Drop und Tastatur (Knopf: Enter/Leertaste nativ)
  for (const ereignis of ['dragenter', 'dragover', 'dragleave', 'drop', 'change', 'click']) {
    assert.match(JS, new RegExp(`addEventListener\\('${ereignis}'`), ereignis);
  }
  assert.match(FIRMA, /import \{ logoFeld \} from '\.\/logo-feld\.js';/);
  assert.doesNotMatch(FIRMA, /logo-knopf-text|function verkleinere/);
});

test('Logo: CSS hat Hover, Fokusring, Ziehen, Vorschau und Fehlerzustand', () => {
  for (const sel of ['.lf-zone:hover', '.lf-zone:focus-visible', '.lf.ist-ziehen .lf-zone', '.lf.hat-logo .lf-zone', '.lf.ist-fehler .lf-zone']) {
    assert.ok(CSS.includes(sel), sel);
  }
  assert.match(CSS, /border: 1px dashed/);
});

test('pruefeLogoDatei: Formate und SVG-Grenze wie bisher', () => {
  assert.deepEqual(LOGO_TYPEN, ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp']);
  for (const type of LOGO_TYPEN) assert.equal(pruefeLogoDatei({ type, size: 1000 }), null, type);
  assert.equal(pruefeLogoDatei({ type: 'image/gif', size: 10 }), 'format');
  assert.equal(pruefeLogoDatei({ type: 'application/pdf', size: 10 }), 'format');
  assert.equal(pruefeLogoDatei(null), 'format');
  assert.equal(pruefeLogoDatei({ type: 'image/svg+xml', size: SVG_GRENZE }), null);
  assert.equal(pruefeLogoDatei({ type: 'image/svg+xml', size: SVG_GRENZE + 1 }), 'gross');
  assert.equal(pruefeLogoDatei({ type: 'image/png', size: SVG_GRENZE * 10 }), null); // Raster wird verkleinert
  for (const text of Object.values(LOGO_TEXTE)) assert.doesNotMatch(text, /[–—]/);
});
