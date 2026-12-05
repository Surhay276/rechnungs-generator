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
import * as S from '../../konto/js/einstellungen-sammeln-logik.js';
import { aufbewahrenBis, geschlosseneEmail, AUFBEWAHRUNG_JAHRE } from '../datenschutz/daten.js';
import { exportDateiname } from '../datenschutz/index.js';

const KONTO = join(REPO_ROOT, 'konto');
const WEB = join(REPO_ROOT, 'web');
const H = readFileSync(join(KONTO, 'einstellungen.html'), 'utf8');
const SKRIPTE = ['einstellungen.js', 'einstellungen-logik.js', 'einstellungen-sammeln.js', 'einstellungen-sammeln-logik.js', 'einstellungen-firma.js', 'einstellungen-firma-logik.js', 'firma-speichern.js', 'einstellungen-erinnerungen.js', 'erinnerungen-logik.js'];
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

test('Eine Leiste für die ganze Seite: außerhalb der Formulare, am Handy fest über der Tab-Leiste', () => {
  const css = readFileSync(join(KONTO, 'css', 'einstellungen.css'), 'utf8');
  // Genau eine Leiste, keine Speichern-Knöpfe mehr in den Reitern
  assert.equal(H.match(/class="e-fuss"/g)?.length, 1);
  assert.equal(H.match(/data-speichern/g)?.length, 1);
  assert.doesNotMatch(H, /form="form-/);
  assert.doesNotMatch(H, /id="konto-name-speichern"|id="(name|sprache)-status"|id="status-(firma|rechnung|erinnerungen)"/);
  const m = H.match(/<div class="e-fuss" id="e-fuss" role="group" aria-label="Änderungen speichern">([\s\S]*?)<\/div>\s*<\/div>\s*<section class="k-karte k-karte--erfolg"/);
  assert.ok(m, '.e-fuss ist das letzte Kind von #bereiche');
  assert.match(m[1], /id="status-einstellungen" aria-live="polite"/);
  assert.match(m[1], /class="e-fuss-hinweis">Änderungen nicht gespeichert</);
  assert.match(m[1], /type="button" class="k-knopf k-knopf--zweit" data-verwerfen hidden>Verwerfen</);
  assert.match(m[1], /type="button" class="k-knopf" data-speichern disabled>Speichern</);
  // Kein Formular umschließt die Leiste
  const vorher = H.slice(0, H.indexOf('id="e-fuss"'));
  assert.equal((vorher.match(/<form\b/g) ?? []).length, (vorher.match(/<\/form>/g) ?? []).length);
  // Dialog beim Verlassen: Abbrechen, Verwerfen, Speichern
  const dlg = H.slice(H.indexOf('id="dlg-ungespeichert"'), H.indexOf('</dialog>', H.indexOf('id="dlg-ungespeichert"')));
  assert.match(dlg, /<h2 id="dlg-ungespeichert-titel">Änderungen speichern\?<\/h2>/);
  assert.deepEqual([...dlg.matchAll(/data-verlassen="([a-z]+)"/g)].map((x) => x[1]), ['abbrechen', 'verwerfen', 'speichern']);
  assert.equal(H.match(/id="dlg-ungespeichert"/g).length, 1);

  for (const datei of ['einstellungen.js', 'einstellungen-firma.js', 'einstellungen-erinnerungen.js']) {
    assert.match(js(datei), /from '\.\/einstellungen-sammeln\.js'/, datei);
    assert.match(js(datei), /registriere\(\{/, datei);
    assert.doesNotMatch(js(datei), /fussVon|data-speichern|beforeunload/, datei);
  }
  const sammeln = js('einstellungen-sammeln.js');
  assert.match(sammeln, /addEventListener\('beforeunload'/);
  assert.match(sammeln, /document\.addEventListener\('click', \(e\) => \{\n  if \(e\.defaultPrevented \|\| !hatAenderungen\(\)\) return;/);
  // Firma und Rechnung in einem PUT
  assert.equal(js('einstellungen-firma.js').match(/speichereEinstellungen\(\{/g).length, 1);

  const handy = css.slice(css.indexOf('@media (max-width: 899.98px) {\n  .e-bereiche:has(> .e-fuss)'));
  assert.ok(handy.length < css.length, 'Media Query für Handy fehlt');
  assert.match(handy, /position: fixed; z-index: 40; left: 0; right: 0;/);
  assert.match(handy, /grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/); // zwei gleich breite Knöpfe
  assert.match(handy, /bottom: calc\(var\(--k-tab-hoehe, 60px\) \+ env\(safe-area-inset-bottom\)\)/);
  assert.match(handy, /padding-bottom: calc\(76px \+ env\(safe-area-inset-bottom\)\)/); // Platz am Seitenende
  assert.match(handy, /transform: translateY/); // Einblenden ohne Layout-Sprung
  assert.match(css, /prefers-reduced-motion: reduce\) \{\n  \.e-fuss[^}]*transition: none/);
  assert.match(css, /\.einblenden-folge > \.e-fuss \{ animation: none; \}/);
  // Desktop: im Fluss und sticky, nur ein- und ausgeblendet (kein Sprung)
  assert.match(css, /\.e-fuss \{\n  --karte-innen: 24px;\n  position: sticky; bottom: 16px;/);
});

test('Logik: geänderte Reiter in Reihenfolge, Nachfrage nur beim Verlassen der Seite', () => {
  const teil = (b) => ({ geaendert: () => b });
  assert.deepEqual(S.geaenderteBereiche([teil(['konto']), teil(['rechnung', 'firma']), teil([])], F.BEREICHE), ['firma', 'rechnung', 'konto']);
  assert.deepEqual(S.geaenderteBereiche([teil(['firma']), teil(['firma'])], F.BEREICHE), ['firma']);
  const hier = 'https://app.saldwell.com/konto/einstellungen.html#firma';
  const v = (href, mehr = {}) => S.verlaesstSeite({ href, aktuell: hier, ...mehr });
  assert.equal(v('/konto/rechnungen.html'), true);
  assert.equal(v('/konto/email-aendern.html'), true);
  assert.equal(v('https://saldwell.com/impressum.html'), true);
  assert.equal(v('#firmen'), false); // nur Anker
  assert.equal(v('/konto/einstellungen.html#konto'), false);
  assert.equal(v('/konto/einstellungen.html?x=1'), true);
  assert.equal(v('/konto/archiv.html', { target: '_blank' }), false);
  assert.equal(v('/api/konto/datenexport', { download: true }), false);
  assert.equal(v('/konto/', { strg: true }), false);
  assert.equal(v('/konto/', { meta: true }), false);
  assert.equal(v('/konto/', { button: 1 }), false);
  assert.equal(v('mailto:kontakt@saldwell.com'), false);
  assert.equal(v(''), false);
  for (const t of Object.values(S.TEXTE)) assert.doesNotMatch(t, /[–—]/);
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
  assert.match(L.pruefeLoeschEingaben({ passwort: '' }), /Passwort/);
  assert.match(L.pruefeLoeschEingaben({ passwort: 'x', archiv: true, archivExportiert: false }), /Archiv/);
  assert.equal(L.pruefeLoeschEingaben({ passwort: 'x', archiv: true, archivExportiert: true }), null);
  assert.equal(L.pruefeLoeschEingaben({ passwort: 'x' }), null);
  assert.deepEqual(L.pruefeLoeschCode(' 123 456 '), { code: '123456' });
  assert.match(L.pruefeLoeschCode('12345').fehler, /sechsstelligen/);
  assert.match(L.loeschUnterText({ archiv: false }), /mitgelöscht/);
  assert.match(L.loeschUnterText({ archiv: true }), /Archiv/);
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

// ---------- Kontodaten: Reiter Konto, E-Mail und Passwort ändern, neue E-Mail bestätigen ----------
const K = await import('../../konto/js/kontodaten-logik.js');
const NEUE_SEITEN = ['email-aendern.html', 'passwort-aendern.html', 'email-bestaetigen.html'];
const seite = (name) => readFileSync(join(KONTO, name), 'utf8');

test('Reiter Konto: Persönliche Daten mit Name, E-Mail, Passwort, Sprache und Darstellung', () => {
  const konto = H.slice(H.indexOf('id="bereich-konto"'), H.indexOf('id="umzug-karte"'));
  assert.match(konto, /aria-labelledby="persoenlich-titel"/);
  assert.match(konto, /<form class="e-zeile ek-zeile" id="form-name" novalidate>/); // Enter speichert die ganze Seite
  assert.match(konto, /<label class="e-name" for="konto-name">Name<\/label>/);
  assert.match(konto, /id="konto-name" type="text" autocomplete="name" maxlength="120"[^>]*aria-describedby="konto-name-fehler"/);
  assert.doesNotMatch(konto, /Speichern</, 'Name und Sprache speichert die Leiste der Seite');
  assert.match(konto, /href="\/konto\/email-aendern\.html" aria-label="E-Mail ändern">Ändern</);
  assert.match(konto, /href="\/konto\/passwort-aendern\.html" aria-label="Passwort ändern">Ändern</);
  assert.match(konto, /id="email-ausstehend" hidden/);
  assert.match(konto, /id="email-abbrechen">Abbrechen</);
  // Sprache: drei Sprachen, jeweils in der eigenen Sprache benannt
  // Sprache: Auswahlknöpfe mit Flaggen (je Sprache ein Bild aus konto/img)
  assert.match(konto, /id="konto-sprache" role="radiogroup" aria-labelledby="sprache-titel"/);
  const optionen = [...konto.matchAll(/<label class="ek-sprache" lang="([a-z]+)"><input type="radio" name="sprache" value="\1"><img src="\/konto\/img\/flagge-\1\.svg" alt="" width="20" height="14"><span>([^<]+)<\/span><\/label>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(optionen, K.SPRACHEN.map((s) => [s.code, s.name]));
  for (const { code } of K.SPRACHEN) assert.ok(existsSync(join(REPO_ROOT, 'konto', 'img', `flagge-${code}.svg`)), code);
  assert.match(konto, /data-thema-knopf/);
  // Ganze Seiten statt Pop-up
  assert.doesNotMatch(konto, /<dialog/);
});

test('einstellungen.js: Konto über ich(), Profil per PUT, Abbrechen per DELETE, Sprache mit Rückfall', () => {
  const q = js('einstellungen.js');
  assert.match(q, /import \{ ich \} from '\.\/navigation\.js';/);
  assert.doesNotMatch(q, /api\('GET', PFADE\.ich\)/, '/api/konto/ich nur über ich()');
  // Name und Sprache zusammen in einem PUT, nur was sich geändert hat
  assert.match(q, /if \(nameAnders\(\)\) koerper\.name = nameAusEingabe\(\$\('konto-name'\)\.value\);/);
  assert.match(q, /if \(spracheAnders\(\)\) koerper\.locale = locale;/);
  assert.match(q, /api\('PUT', KONTO_PFADE\.profil, koerper\)/);
  assert.match(q, /api\('DELETE', KONTO_PFADE\.email\)/);
  assert.match(q, /import\('\.\/sprache\.js'\)/);
  assert.match(q, /typeof m\.setzeSprache === 'function'/);
  assert.match(q, /\.catch\(\(\) => \{/, 'fehlende sprache.js bricht nichts');
  assert.match(q, /verwerfe\(\) \{ zeigeKonto\(zustand\.user, \{ eingaben: true \}\); \}/, 'Verwerfen setzt Name und Sprache zurück');
});

test('Neue Seiten: Gerüst, CSP, Fuß, keine Inline-Skripte, Texte ohne Gedankenstriche', () => {
  for (const name of NEUE_SEITEN) {
    const h = seite(name);
    assert.equal(h.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/i)?.[1], CSP, name);
    assert.match(h, /<html lang="de">/, name);
    assert.match(h, /name="robots" content="noindex"/, name);
    assert.match(h, /<title>[^<]+ · Saldwell<\/title>/, name);
    assert.doesNotMatch(h, /\son[a-z]+=/i, name);
    assert.doesNotMatch(h, /\?v=/, `${name}: Versionen setzt der Server`);
    assert.doesNotMatch(sichtbareTexte(h), /[–—]/, name);
    for (const m of h.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) assert.equal(m[2].trim(), '', name);
    for (const m of h.matchAll(/(?:href|src)="(\/konto\/(?:js|css)\/[^"]+)"/g)) assert.ok(existsSync(join(KONTO, m[1].slice(7))), `${name}: ${m[1]}`);
    assert.match(h, /href="https:\/\/saldwell\.com\/impressum\.html"/, name);
  }
  // Ändern-Seiten mit Navigation, Skelett und Zurück-Pfeil; Bestätigen ohne Navigation wie bestaetigen.html
  for (const name of ['email-aendern.html', 'passwort-aendern.html']) {
    const h = seite(name);
    assert.match(h, /<body class="k-seite k-seite--nav">/, name);
    assert.match(h, /<\/header>\n {2}<nav class="k-nav" id="k-nav" aria-label="Bereiche"><\/nav>/, name);
    assert.match(h, /href="\/konto\/css\/navigation\.css"/, name);
    assert.match(h, /src="\/konto\/js\/navigation\.js"/, name);
    assert.match(h, /class="k-seiten-skelett" id="laden"/, name);
    assert.match(h, /id="inhalt" aria-busy="true"/, name);
    assert.match(h, /class="ek-zurueck" id="zurueck" href="\/konto\/einstellungen\.html#konto" aria-label="Zurück zu den Einstellungen"/, name);
    assert.match(h, /id="ansicht-formular" hidden/, name);
  }
  const b = seite('email-bestaetigen.html');
  assert.match(b, /<body class="k-seite">/);
  assert.doesNotMatch(b, /k-nav|navigation\.js/);
  assert.match(b, /src="\/konto\/js\/email-bestaetigen\.js"/);
});

test('Neue Seiten: Elemente, die die Skripte brauchen', () => {
  const paare = [['email-aendern.html', 'email-aendern.js'], ['passwort-aendern.html', 'passwort-aendern.js'], ['email-bestaetigen.html', 'email-bestaetigen.js']];
  for (const [html, skript] of paare) {
    const ids = new Set([...seite(html).matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    for (const m of js(skript).matchAll(/\$\('([a-z0-9-]+)'\)/g)) assert.ok(ids.has(m[1]), `${skript}: #${m[1]} fehlt in ${html}`);
    if (skript !== 'email-bestaetigen.js') {
      for (const id of ['laden', 'inhalt', 'fehler', 'ansicht-formular', 'zurueck', 'abbrechen']) assert.ok(ids.has(id), `${html}: #${id}`);
    }
  }
  // Jedes Eingabefeld mit Label und Fehlerzeile direkt darunter (Fehler am Feld)
  for (const [html, felder] of [['email-aendern.html', ['email-neu', 'passwort']], ['passwort-aendern.html', ['aktuell', 'neu', 'wiederholen']]]) {
    const h = seite(html);
    for (const f of felder) {
      assert.match(h, new RegExp(`<label class="k-label" for="${f}">`), `${html}: Label ${f}`);
      assert.match(h, new RegExp(`id="${f}"[^>]*aria-describedby="[^"]*${f}-fehler`), `${html}: ${f} beschreibt Fehler`);
      assert.match(h, new RegExp(`id="${f}-fehler" aria-live="polite"`), `${html}: Fehlerzeile ${f}`);
    }
  }
  const p = seite('passwort-aendern.html');
  assert.match(p, /id="aktuell"[^>]*autocomplete="current-password"/);
  assert.match(p, /id="neu"[^>]*autocomplete="new-password"/);
  assert.match(p, /id="wiederholen"[^>]*autocomplete="new-password"/);
  assert.match(p, /class="k-staerke" id="neu-staerke" data-stufe="leer"/);
  assert.match(seite('email-aendern.html'), /id="passwort"[^>]*autocomplete="current-password"/);
});

test('Neue Skripte: richtige Endpunkte, ich() statt eigener Abfrage, Token sofort aus der Adresse', () => {
  const e = js('email-aendern.js');
  assert.match(e, /api\('POST', KONTO_PFADE\.email, \{ email, passwort: felder\.passwort\.value \}\)/);
  assert.match(e, /emailFehler\(err\)/);
  const p = js('passwort-aendern.js');
  assert.match(p, /import \{ bindeStaerke \} from '\.\/passwort-staerke\.js';/);
  assert.match(p, /bindeStaerke\(felder\.neu, \$\('neu-staerke'\)/);
  assert.match(p, /api\('POST', KONTO_PFADE\.passwort, \{ aktuell: felder\.aktuell\.value, neu: felder\.neu\.value \}\)/);
  assert.match(p, /Passwort geändert\. Andere Geräte sind abgemeldet\./);
  const s = js('kontodaten-seite.js');
  assert.match(s, /import \{ ich \} from '\.\/navigation\.js';/);
  assert.match(s, /sicheresZiel\(new URLSearchParams\(suche\)\.get\('zurueck'\)/);
  const b = js('email-bestaetigen.js');
  assert.match(b, /const token = tokenAusHash\(\);/);
  assert.match(b, /api\('POST', KONTO_PFADE\.emailBestaetigen, \{ token \}\)/);
  for (const name of ['email-aendern.js', 'passwort-aendern.js', 'email-bestaetigen.js', 'kontodaten-seite.js', 'kontodaten-logik.js']) {
    const q = js(name);
    assert.doesNotMatch(q, /'\/api\/konto\/ich'/, `${name}: /api/konto/ich nur über ich()`);
    assert.doesNotMatch(q, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/, name);
    for (const t of q.matchAll(/'([^'\n]*)'|`([^`]*)`/g)) assert.doesNotMatch(t[0], /[–—]/, `${name}: ${t[0]}`);
  }
  assert.equal(K.KONTO_PFADE.emailBestaetigen, '/api/konto/email-bestaetigen');
  assert.equal(K.KONTO_PFADE.einstellungen, '/konto/einstellungen.html#konto');
});

test('Logik Kontodaten: Name, Sprache, Hinweis', () => {
  assert.equal(K.nameAusEingabe('  Ada Lovelace '), 'Ada Lovelace');
  assert.equal(K.nameAusEingabe('   '), null);
  assert.equal(K.pruefeName('x'.repeat(120)), '');
  assert.match(K.pruefeName('x'.repeat(121)), /120/);
  assert.equal(K.nameGeaendert(' Ada ', 'Ada'), false);
  assert.equal(K.nameGeaendert('', null), false);
  assert.equal(K.nameGeaendert('Bob', 'Ada'), true);
  assert.equal(K.nameGeaendert('', 'Ada'), true);
  assert.equal(K.spracheVon('tr'), 'tr');
  assert.equal(K.spracheVon('fr'), 'de');
  assert.equal(K.spracheVon(undefined), 'de');
  assert.equal(K.ausstehendText('neu@example.com'), 'Bestätigung an neu@example.com ausstehend');
  assert.equal(K.ausstehendText(null), '');
});

test('Logik Kontodaten: Prüfung und Fehler am Feld', () => {
  assert.deepEqual(K.pruefeEmailAenderung({ email: 'neu@example.com', passwort: 'x', aktuell: 'alt@example.com' }), []);
  assert.deepEqual(K.pruefeEmailAenderung({ email: '', passwort: '' }).map((f) => f.feld), ['email', 'passwort']);
  assert.match(K.pruefeEmailAenderung({ email: 'kaputt', passwort: 'x' })[0].text, /gültige/);
  assert.match(K.pruefeEmailAenderung({ email: 'Alt@Example.com', passwort: 'x', aktuell: 'alt@example.com' })[0].text, /schon deine/);

  assert.deepEqual(K.pruefePasswortAenderung({ aktuell: 'a', neu: 'langes-passwort-1', wiederholen: 'langes-passwort-1' }), []);
  assert.deepEqual(K.pruefePasswortAenderung({ aktuell: '', neu: 'kurz', wiederholen: '' }).map((f) => f.feld), ['aktuell', 'neu']);
  assert.deepEqual(K.pruefePasswortAenderung({ aktuell: 'a', neu: 'langes-passwort-1', wiederholen: 'anders' }).map((f) => f.feld), ['wiederholen']);
  assert.deepEqual(K.pruefePasswortAenderung({ aktuell: 'gleich-gleich', neu: 'gleich-gleich', wiederholen: 'gleich-gleich' }).map((f) => f.feld), ['neu']);

  assert.deepEqual(K.emailFehler({ code: 'wrong_password' }), { feld: 'passwort', text: 'Das Passwort stimmt nicht.' });
  for (const code of ['email_taken', 'same_email', 'invalid_email']) assert.equal(K.emailFehler({ code }).feld, 'email', code);
  assert.equal(K.emailFehler({ code: 'rate_limited' }).feld, null);
  assert.equal(K.passwortFehler({ code: 'wrong_password' }).feld, 'aktuell');
  assert.equal(K.passwortFehler({ code: 'weak_password' }).feld, 'neu');
  assert.equal(K.passwortFehler({ code: 'same_password' }).feld, 'neu');
  assert.equal(K.passwortFehler({ code: 'network' }).feld, null);
  assert.match(K.bestaetigenFehlerText({ code: 'invalid_token' }), /ungültig/);
  assert.match(K.bestaetigenFehlerText({ code: 'email_taken' }), /anderes Konto/);
  assert.equal(K.bestaetigenFehlerText({ code: 'x' }), '');
});

test('Auftragsverarbeitung: Stand mit Datum und Fassung, Knopf nur ohne AVV, Links AVV und TOMs, AGB-Haken mit AVV', async () => {
  assert.equal(L.avvText({ zeitpunkt: '2026-12-05T23:30:00.000Z', version: '2026-12-05' }), 'Abgeschlossen am 06.12.2026 (Fassung 2026-12-05)');
  assert.equal(L.avvText(null), 'Noch nicht abgeschlossen.');
  assert.equal(L.PFADE.avv, '/api/konto/avv');
  assert.match(H, /<p class="e-unter" id="avv-stand">&nbsp;<\/p>/, 'Platzhalter hält die Höhe');
  assert.match(H, /href="https:\/\/saldwell\.com\/avv\.html" target="_blank" rel="noopener">AVV</);
  assert.match(H, /href="https:\/\/saldwell\.com\/toms\.html" target="_blank" rel="noopener">TOMs</);
  assert.match(H, /id="avv-knopf" hidden>AVV abschließen</);
  for (const seite of ['registrieren.html', 'einladung.html']) {
    assert.match(readFileSync(join(KONTO, seite), 'utf8'),
      /Ich akzeptiere die <a href="https:\/\/saldwell\.com\/nutzungsbedingungen\.html"[^>]*>AGB<\/a> mit <a href="https:\/\/saldwell\.com\/avv\.html"[^>]*>Auftragsverarbeitungsvertrag<\/a>\./);
  }
  // Link je Sprache über das Wörterbuch (sprache.js tauscht href bei festen Einträgen)
  const en = await import('../../konto/js/sprache-en.js');
  const tr = await import('../../konto/js/sprache-tr.js');
  assert.equal(en.WOERTER['https://saldwell.com/avv.html'], 'https://saldwell.com/dpa/');
  assert.equal(tr.WOERTER['https://saldwell.com/avv.html'], 'https://saldwell.com/tr/veri-isleme-sozlesmesi/');
});
