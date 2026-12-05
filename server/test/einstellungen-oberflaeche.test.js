// Oberfläche „Einstellungen“ (konto/einstellungen.html): Daten herunterladen und Konto löschen.
// Statische Prüfungen wie in team-oberflaeche.test.js und Tests der reinen Logik.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import { CSP } from '../app.js';
import * as L from '../../konto/js/einstellungen-logik.js';
import * as F from '../../konto/js/einstellungen-firma-logik.js';
import { aufbewahrenBis, geschlosseneEmail, AUFBEWAHRUNG_JAHRE } from '../datenschutz/daten.js';
import { exportDateiname } from '../datenschutz/index.js';

const KONTO = join(REPO_ROOT, 'konto');
const WEB = join(REPO_ROOT, 'web');
const H = readFileSync(join(KONTO, 'einstellungen.html'), 'utf8');
const SKRIPTE = ['einstellungen.js', 'einstellungen-logik.js', 'einstellungen-firma.js', 'einstellungen-firma-logik.js', 'firma-speichern.js', 'einstellungen-erinnerungen.js', 'erinnerungen-logik.js'];
const js = (name) => readFileSync(join(KONTO, 'js', name), 'utf8');

function sichtbareTexte(h) {
  const ohne = h.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const attribute = [...ohne.matchAll(/\b(?:alt|title|aria-label|placeholder|content)="([^"]*)"/gi)].map((m) => m[1]);
  return [ohne.replace(/<[^>]*>/g, ' '), ...attribute].join('\n');
}

test('einstellungen.html: CSP wie der Server, nur Modul-Skripte mit src, keine Inline-Handler', () => {
  const csp = H.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/i)?.[1];
  assert.equal(csp, CSP);
  for (const m of H.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (m[1].includes('/konto/js/thema.js')) continue; // Thema: klassisches Skript vor den Stylesheets
    assert.match(m[1], /type="module"/);
    assert.match(m[1], /src="\/konto\/js\/[a-z-]+\.js"/);
    assert.equal(m[2].trim(), '');
  }
  assert.doesNotMatch(H, /\son[a-z]+=/i);
  assert.match(H, /<html lang="de">/);
  assert.match(H, /name="robots" content="noindex"/);
});

test('einstellungen.html: alle eingebundenen Dateien gibt es', () => {
  for (const m of H.matchAll(/(?:href|src)="(\/(?:konto|fonts)\/[^"?#]+)"/g)) {
    const pfad = m[1];
    const datei = pfad.startsWith('/konto/') ? join(KONTO, pfad.slice(7)) : join(WEB, pfad.slice(1));
    assert.ok(existsSync(datei), `${pfad} fehlt`);
  }
});

test('einstellungen.html: Elemente, die das Skript braucht', () => {
  const ids = new Set([...H.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  for (const datei of ['einstellungen.js', 'einstellungen-firma.js', 'einstellungen-erinnerungen.js']) {
    for (const m of js(datei).matchAll(/\$\('([a-z-]+)'\)/g)) assert.ok(ids.has(m[1]), `${datei}: #${m[1]} fehlt im HTML`);
  }
  // Jedes Feld der Bereiche Firma und Rechnung steht im HTML, mit Label und Fehlerzeile
  for (const pfad of [...F.FIRMA_TEXTFELDER, ...F.RECHNUNG_TEXTFELDER]) {
    const id = `f-${pfad.replace('.', '-')}`;
    assert.match(H, new RegExp(`id="${id}" data-setting="${pfad.replace('.', '\\.')}"`), pfad);
    assert.match(H, new RegExp(`for="${id}"`), `${pfad}: Label`);
    assert.ok(ids.has(`${id}-fehler`), `${pfad}: Fehlerzeile`);
  }
  for (const s of ['kleinunternehmer', 'zugferd', 'addressLookup']) assert.match(H, new RegExp(`data-schalter="${s}"`));
  // Reiter: Firma und Rechnung schreiben (für Steuerberater verborgen), Konto für alle
  assert.match(H, /id="tab-firma"[^>]*data-schreibt/);
  assert.match(H, /id="bereich-rechnung"[^>]*data-schreibt/);
  assert.doesNotMatch(H, /id="tab-konto"[^>]*data-schreibt/);
  // Firmendaten nicht mehr über die Einrichtung (ein Ort für alles)
  assert.doesNotMatch(H, /willkommen\.html#schritt=firma/);
  assert.match(H, /href="\/api\/konto\/datenexport" download/);
  assert.match(H, /href="https:\/\/saldwell\.com\/impressum\.html"/);
  assert.match(H, /href="https:\/\/saldwell\.com\/datenschutz\.html"/);
  // Kein vorangekreuztes Häkchen
  assert.doesNotMatch(H, /type="checkbox"[^>]*\bchecked\b/);
});

test('Leiste Verwerfen/Speichern: hinter dem Formular, Knöpfe mit form, am Handy fest über der Tab-Leiste', () => {
  const css = readFileSync(join(KONTO, 'css', 'einstellungen.css'), 'utf8');
  for (const name of ['firma', 'rechnung', 'erinnerungen']) {
    // Direkt nach </form>: sonst hielte die Container-Abfrage der Karte die feste Leiste in der Karte
    const m = H.match(new RegExp(`<form[^>]*id="form-${name}"[\\s\\S]*?</form>\\s*<div class="e-fuss"[^>]*>([\\s\\S]*?)</div>`));
    assert.ok(m, `${name}: .e-fuss folgt direkt auf das Formular`);
    assert.match(m[1], new RegExp(`id="status-${name}" aria-live="polite"`));
    assert.match(m[1], /class="e-fuss-hinweis">Änderungen nicht gespeichert</);
    assert.match(m[1], new RegExp(`type="button"[^>]*form="form-${name}" data-verwerfen hidden>Verwerfen<`));
    assert.match(m[1], new RegExp(`type="submit"[^>]*form="form-${name}" data-speichern disabled>Speichern<`));
  }
  for (const datei of ['einstellungen-firma.js', 'einstellungen-erinnerungen.js']) {
    assert.doesNotMatch(js(datei), /form\.querySelector\('\[data-(speichern|verwerfen)\]'\)/, datei);
    assert.match(js(datei), /function fussVon\(form\) \{ return form\.nextElementSibling; \}/, datei);
  }
  const handy = css.slice(css.indexOf('@media (max-width: 899.98px) {\n  .e-bereich:has(> .e-fuss)'));
  assert.ok(handy.length < css.length, 'Media Query für Handy fehlt');
  assert.match(handy, /position: fixed; z-index: 40; left: 0; right: 0;/);
  assert.match(handy, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/); // zwei gleich breite Knöpfe
  assert.match(handy, /bottom: calc\(var\(--k-tab-hoehe, 60px\) \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(handy, /padding-bottom: calc\(76px \+ env\(safe-area-inset-bottom\)\)/); // Platz am Seitenende
  assert.match(handy, /transform: translateY/); // Einblenden ohne Layout-Sprung
  assert.match(css, /prefers-reduced-motion: reduce\) \{\n  \.e-fuss[^}]*transition: none/);
  assert.match(css, /\.einblenden-folge > \.e-bereich:has\(> \.e-fuss\) \{ animation-fill-mode: backwards; \}/);
});

test('Skripte: kein innerHTML, keine HTML-Strings, keine Gedankenstriche', () => {
  for (const name of SKRIPTE) {
    const q = js(name);
    assert.doesNotMatch(q, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/, name);
    for (const s of q.matchAll(/'([^'\n]*)'|`([^`]*)`/g)) assert.doesNotMatch(s[0], /[–—]/, `${name}: ${s[0]}`);
  }
  assert.doesNotMatch(sichtbareTexte(H), /[–—]/);
});

test('Logik: Plan in Sätzen je Firma', () => {
  const r = L.planPunkte({
    blockiert: false, archiv: true,
    firmen: [
      { name: 'A GmbH', rolle: 'owner', modus: 'aufbewahren', archiv: { rechnungen: 3 }, aufbewahrenBis: '2036-12-31' },
      { name: 'B', rolle: 'member', modus: 'verlassen' },
      { name: 'C', rolle: 'owner', modus: 'loeschen' },
    ],
  });
  assert.equal(r.archiv, true);
  assert.equal(r.blockiert, false);
  assert.deepEqual(r.punkte.map((p) => p.art), ['aufbewahren', 'verlassen', 'loeschen']);
  assert.match(r.punkte[0].text, /3 abgeschlossene Rechnungen bleiben gesperrt im Archiv bis 31\.12\.2036/);
  assert.match(r.punkte[1].text, /verlässt/);
  const b = L.planPunkte({ blockiert: true, firmen: [{ name: 'X', modus: 'blockiert', mitglieder: 1 }] });
  assert.equal(b.blockiert, true);
  assert.match(b.punkte[0].text, /1 andere Person\./);
  assert.deepEqual(L.planPunkte(null).punkte, []);
});

test('Logik: Eingaben im Lösch-Dialog', () => {
  assert.match(L.pruefeLoeschEingaben({ passwort: '', endgueltig: true }), /Passwort/);
  assert.match(L.pruefeLoeschEingaben({ passwort: 'x', endgueltig: true, archiv: true, archivExportiert: false }), /Archiv/);
  assert.match(L.pruefeLoeschEingaben({ passwort: 'x', endgueltig: false }), /bestätige/);
  assert.equal(L.pruefeLoeschEingaben({ passwort: 'x', endgueltig: true, archiv: true, archivExportiert: true }), null);
});

test('Logik: Fehler- und Erfolgstexte', () => {
  assert.equal(L.fehlerText({ code: 'wrong_password' }), 'Das Passwort stimmt nicht.');
  assert.match(L.fehlerText({ code: 'team_active' }), /Team/);
  assert.equal(L.fehlerText({ code: 'x', message: 'Server sagt' }), 'Server sagt');
  assert.match(L.erfolgText({ modus: 'geschlossen' }), /Archiv/);
  assert.match(L.erfolgText({ modus: 'geloescht' }), /alle Daten/);
  assert.equal(L.datumDe('2036-12-31'), '31.12.2036');
  assert.equal(L.datumDe(null), '');
});

test('Server-Helfer: Aufbewahrungsende, Platzhalter-Adresse, Dateiname', () => {
  assert.equal(AUFBEWAHRUNG_JAHRE, 10);
  assert.equal(aufbewahrenBis('2026-03-02'), '2036-12-31');
  assert.equal(aufbewahrenBis(new Date('2025-12-31T23:00:00Z')), '2035-12-31');
  assert.equal(aufbewahrenBis(null), null);
  assert.equal(aufbewahrenBis('kaputt'), null);
  assert.equal(geschlosseneEmail('01ABC'), 'geloescht-01abc@konto.invalid');
  assert.equal(exportDateiname(new Date('2026-12-05T10:00:00Z')), 'saldwell-meine-daten-2026-12-05.json');
});

test('Firma und Rechnung: Werte übernehmen, ohne Fremdes zu verlieren', () => {
  const alt = { company: { name: 'Alt', logo: 'data:x', legalForm: 'gmbh', registerCourt: 'AG Köln', officers: 'A' }, defaults: { paymentDays: 30 }, geoBias: true };
  const neu = F.uebernimm(alt, { 'company.name': ' Neu GmbH ', 'company.iban': 'de89 3704 0044 0532 0130 00', 'company.legalForm': 'einzel', 'numberFormat.digits': '5', 'design.color': '0e9384', kleinunternehmer: true });
  assert.equal(neu.company.name, 'Neu GmbH');
  assert.equal(neu.company.iban, 'DE89370400440532013000');
  assert.equal(neu.company.logo, 'data:x');
  assert.equal(neu.company.registerCourt, ''); // Einzelunternehmen hat kein Register
  assert.equal(neu.company.officers, '');
  assert.equal(neu.numberFormat.digits, 5);
  assert.equal(neu.design.color, '#0E9384');
  assert.equal(neu.kleinunternehmer, true);
  assert.deepEqual(neu.defaults, { paymentDays: 30 });
  assert.equal(neu.geoBias, true);
  assert.equal(alt.company.name, 'Alt'); // Eingabe bleibt unverändert
  assert.equal(F.formularWerte(neu, ['company.iban'])['company.iban'], 'DE89 3704 0044 0532 0130 00');
});

test('Firma und Rechnung: Prüfung wie beim Export', () => {
  const ok = { company: { name: 'Muster GmbH', street: 'Hauptstraße 5', zip: '10115', city: 'Berlin', taxId: '12/345/67890' } };
  assert.deepEqual(F.pruefeFirma(ok), []);
  const felder = F.pruefeFirma({ company: { ...ok.company, name: '', iban: 'DE00', email: 'x@' } }).map((f) => f.feld);
  assert.deepEqual(felder.sort(), ['company.email', 'company.iban', 'company.name']);
  assert.deepEqual(F.pruefeRechnung({ numberFormat: { pattern: 'RE-{NR}', digits: 4 } }), []);
  assert.equal(F.pruefeRechnung({ numberFormat: { pattern: 'RE', digits: 4 } })[0].feld, 'numberFormat.pattern');
  assert.equal(F.nummerBeispiel('RE-{JJJJ}-{NR}', 4, '2026-12-05'), 'RE-2026-0001');
  assert.equal(F.nummerBeispiel('kaputt', 4), '');
});

test('Einstellungen: Ziel aus der Adresse', () => {
  assert.deepEqual(F.zielAusAdresse('', ''), { bereich: 'firma', feld: null });
  assert.deepEqual(F.zielAusAdresse('#rechnung', ''), { bereich: 'rechnung', feld: null });
  assert.deepEqual(F.zielAusAdresse('#umzug-karte', ''), { bereich: 'konto', feld: null });
  assert.deepEqual(F.zielAusAdresse('', '?feld=company.iban'), { bereich: 'firma', feld: 'company.iban' });
  assert.deepEqual(F.zielAusAdresse('', '?feld=numberFormat.pattern'), { bereich: 'rechnung', feld: 'numberFormat.pattern' });
  assert.deepEqual(F.zielAusAdresse('', '?feld=<script>'), { bereich: 'firma', feld: null });
  assert.deepEqual(F.zielAusAdresse('#firma', '', false), { bereich: 'konto', feld: null });
  assert.equal(F.geaendert({ a: '1' }, { a: '1' }), false);
  assert.equal(F.geaendert({ a: '1' }, { a: '2' }), true);
});

test('App: das Zahnrad führt immer zur Seite Einstellungen, ein eigenes Seitenfenster gibt es nicht mehr', () => {
  const q = readFileSync(join(WEB, 'js', 'konto-wege.js'), 'utf8');
  assert.match(q, /\/konto\/einstellungen\.html/);
  assert.match(q, /\/konto\/kunden\.html/);
  const app = readFileSync(join(WEB, 'js', 'app.js'), 'utf8');
  assert.match(app, /\$\('#open-settings'\)\.addEventListener\('click', \(\) => oeffneEinstellungen\(\)\);/);
  assert.doesNotMatch(readFileSync(join(WEB, 'index.html'), 'utf8'), /<dialog id="settings"/);
});

test('Erinnerungen: Rhythmus statt drei Zahlenfelder, kurzer Stand für die Rechnungen', async () => {
  const E = await import('../../konto/js/erinnerungen-logik.js');
  assert.equal(E.rhythmusVon({ tageNachFaelligkeit: 3, abstandTage: 7, maxAnzahl: 2 }), 'normal');
  assert.equal(E.rhythmusVon({ tageNachFaelligkeit: 4, abstandTage: 7, maxAnzahl: 2 }), 'eigen');
  assert.deepEqual(E.rhythmusWerte('sanft'), { tageNachFaelligkeit: 7, abstandTage: 14, maxAnzahl: 2 });
  assert.equal(E.rhythmusWerte('eigen'), null);
  assert.equal(E.eigenerText({ tageNachFaelligkeit: 1, abstandTage: 10, maxAnzahl: 3 }), 'Nach 1 Tag, dann alle 10 Tage, höchstens 3-mal');
  assert.equal(E.kurzText({ aktiv: true }, { aktiv: false }), 'Erinnerungen an, Mahnungen aus');
  assert.equal(E.kurzText({ aktiv: true }, { aktiv: true, erlaubt: false }), 'Erinnerungen an');
  assert.equal(E.kurzText(null, null), 'Mit Saldwell Plus');
  assert.match(H, /id="tab-erinnerungen"[^>]*data-schreibt/);
});
