// Einheitliches Bausteinsystem für App und Konto (Runde 2): eine Teal-Skala, gleiche Knopfmaße,
// ein Status-Chip (.k-chip) statt r-/an-/d-/t-Chips, gemeinsamer Kartentitel und lesbare
// ausgeschaltete Bereiche (kein Abdunkeln per Deckkraft). Soll/Ist: design-recht/runde2-bausteine/bausteine.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';

const KONTO = join(REPO_ROOT, 'konto');
const lies = (pfad) => readFileSync(pfad, 'utf8');
const KONTO_CSS = lies(join(KONTO, 'css', 'konto.css'));
const APP_CSS = lies(join(REPO_ROOT, 'web', 'css', 'style.css'));
const alleDateien = (ordner, endung) => readdirSync(ordner).filter((f) => f.endsWith(endung)).map((f) => [f, lies(join(ordner, f))]);

test('eine Teal-Skala: Primär ist Teal 700 (hell) und Teal 400 (dunkel), in App und Konto gleich', () => {
  for (const [name, css] of [['konto.css', KONTO_CSS], ['style.css', APP_CSS]]) {
    assert.match(css, /--teal-700: #107569;/, name);
    assert.match(css, /--teal-400: #2ED3B7;/, name);
    assert.match(css, /--teal-600: #0E9384;/, name);
  }
  assert.match(KONTO_CSS, /--primary: var\(--teal-700\);/);
  assert.equal((KONTO_CSS.match(/--primary: var\(--teal-400\);/g) ?? []).length, 2, 'dunkel: System und data-theme');
  // Kein weiterer Teal-Ton als feste Farbe in den Konto-Stylesheets (Logo ausgenommen)
  for (const [f, css] of alleDateien(join(KONTO, 'css'), '.css')) {
    const ohneLogo = css.replace(/--logo-grund: #0F6E63;/, '').replace(/var\(--[a-z-]+, #107569\)/g, '');
    assert.doesNotMatch(ohneLogo, /#0F6E63|#0E9384(?!;)/i, f);
  }
});

test('Knöpfe: Standard und Zweit gleich hoch (44 px, ab 1024 px mit Maus 40 px), klein 36 px, 14 px und 600', () => {
  assert.match(KONTO_CSS, /--knopf-hoehe: 44px;/);
  assert.match(KONTO_CSS, /@media \(min-width: 1024px\) and \(pointer: fine\) \{ :root \{ --knopf-hoehe: 40px; \} \}/);
  const k = KONTO_CSS.match(/\n\.k-knopf \{([^}]+)\}/)[1];
  assert.match(k, /min-height: var\(--knopf-hoehe\);/);
  assert.match(k, /font-size: 14px; font-weight: 600;/);
  assert.match(KONTO_CSS, /\.k-knopf--klein \{ min-height: var\(--knopf-klein\); padding: 6px 12px; font-size: 14px; \}/);
  // Zweitknopf ändert keine Maße, nur Farben
  assert.doesNotMatch(KONTO_CSS.match(/\.k-knopf--zweit \{[^}]+\}/)[0], /min-height|font-size|font-weight/);
  // Keine Sonder-Maße mehr für Schnellknöpfe in der Rechnungsliste
  const r = lies(join(KONTO, 'css', 'rechnungen.css'));
  assert.doesNotMatch(r, /\.r-schnell \{ min-height: 34px/);
  assert.match(r, /\.r-mini-knopf \{[^}]*min-height: var\(--knopf-klein\)[^}]*font-size: 14px; font-weight: 600;/);
  // App: eigener Abschnitt mit gleichen Maßen
  const app = APP_CSS.slice(APP_CSS.indexOf('Bausteine angleichen'));
  assert.ok(app.length > 100, 'Abschnitt „Bausteine angleichen“ fehlt');
  assert.match(app, /\.btn \{ min-height: var\(--knopf-hoehe\); \}/);
  assert.match(app, /\.btn-sm \{ min-height: var\(--knopf-klein\); font-size: 14px; \}/);
});

test('Archiv: beschrifteter Export-Knopf in Standardgröße, Datei-Symbol in Teal', () => {
  const h = lies(join(KONTO, 'archiv.html'));
  assert.match(h, /<button type="button" class="k-knopf k-knopf--zweit a-export-knopf" id="export-mehr"/);
  assert.match(h, /<span>Exportieren<\/span>/);
  assert.match(h, /id="export-zip" role="menuitem"/);
  assert.match(lies(join(KONTO, 'css', 'archiv.css')), /color: var\(--primary\);/);
});

test('ein Status-Chip .k-chip mit Varianten, alte Chip-Klassen sind weg', () => {
  for (const v of ['entwurf', 'bezahlt', 'teilweise', 'ueberfaellig', 'gesendet', 'angenommen', 'aktiv', 'pausiert', 'abgelehnt', 'abgelaufen', 'umgewandelt', 'marke', 'rahmen', 'ohne-punkt']) {
    assert.match(KONTO_CSS, new RegExp(`\\.k-chip--${v}\\b`), v);
  }
  const quellen = [...alleDateien(join(KONTO, 'js'), '.js'), ...alleDateien(KONTO, '.html'), ...alleDateien(join(KONTO, 'css'), '.css')];
  for (const [f, text] of quellen) {
    const ohneKommentare = text.replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(ohneKommentare, /\b(r-chip|an-chip|d-pille|t-rolle-chip)\b/, f);
  }
  const js = (f) => lies(join(KONTO, 'js', f));
  assert.match(js('rechnungen.js'), /klasse: `k-chip k-chip--\$\{r\.status\}`/);
  assert.match(js('angebote.js'), /klasse: `k-chip k-chip--\$\{schluessel\}`/);
  assert.match(js('serien.js'), /klasse: `k-chip k-chip--\$\{s\.aktiv \? 'aktiv' : 'pausiert'\}`/);
  assert.match(js('uebersicht.js'), /klasse: `k-chip k-chip--\$\{status\.art\}`/);
  assert.match(js('team.js'), /k-chip k-chip--ohne-punkt/);
  assert.match(js('kunden.js'), /'k-chip k-chip--ohne-punkt ku-chip'/);
});

test('Überschriften: H1 24 px auf allen Konto-Seiten (auch Übersicht), Kartentitel ein Baustein', () => {
  assert.match(KONTO_CSS, /\.k-titel \{ font-size: 24px; font-weight: 700;/);
  assert.match(lies(join(KONTO, 'css', 'dashboard.css')), /\.d-gruss \{ font-size: 24px; font-weight: 700;/);
  assert.match(KONTO_CSS, /\.k-kartentitel, \.r-titel, \.u-titel, \.a-titel \{ display: block; font-size: 17px; font-weight: 600;/);
  for (const [f, css] of [['rechnungen.css'], ['uebersicht.css'], ['archiv.css']].map(([f]) => [f, lies(join(KONTO, 'css', f))])) {
    assert.doesNotMatch(css, /^\.(r|u|a)-titel \{/m, f);
  }
});

test('ausgeschaltete Bereiche bleiben lesbar: keine Deckkraft auf Text (Erinnerungen, GiroCode)', () => {
  const r = lies(join(KONTO, 'css', 'rechnungen.css'));
  assert.doesNotMatch(r, /\.r-er-felder\.ist-aus \{ opacity/);
  // Erinnerungen (jetzt unter Einstellungen): ausgeschaltet sind die Felder ganz verborgen statt gedämpft
  assert.match(lies(join(KONTO, 'js', 'einstellungen-erinnerungen.js')), /\$\('er-rhythmus-feld'\)\.hidden = !an;/);
  assert.match(APP_CSS, /\.switch\.is-disabled strong, \.switch\.is-disabled small:not\(\.giro-warning\) \{ opacity: 1; color: var\(--text-3\); \}/);
});

test('Barrierefreiheit Runde 3: sichtbarer Text im Namen (2.5.3), Sprunglink, Trefferfläche Sicherung, Kundenname ungekürzt', () => {
  const js = (n) => lies(join(KONTO, 'js', n));
  // Dashboard-Zeile: kein aria-label, der Name kommt aus dem sichtbaren Text
  assert.doesNotMatch(js('uebersicht.js'), /a\.setAttribute\('aria-label'/);
  // Sprunglink im Konto (navigation.js) mit Stil in konto.css
  assert.match(KONTO_CSS, /\.k-sprunglink \{/);
  assert.match(KONTO_CSS, /\.k-sprunglink:focus-visible \{ translate: 0 0;/);
  // App: Kundenname bricht um (der Hinweis „nur in diesem Browser“ ist entfallen)
  assert.doesNotMatch(APP_CSS, /\.start-hinweis/);
  assert.match(APP_CSS, /\.start-zeile-kunde \{ font-size: 13px; color: var\(--text-3\); overflow-wrap: break-word; \}/);
});
