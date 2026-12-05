// Oberfläche „Einstellungen“ (konto/einstellungen.html): Daten herunterladen und Konto löschen.
// Statische Prüfungen wie in team-oberflaeche.test.js und Tests der reinen Logik.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import { CSP } from '../app.js';
import * as L from '../../konto/js/einstellungen-logik.js';
import { aufbewahrenBis, geschlosseneEmail, AUFBEWAHRUNG_JAHRE } from '../datenschutz/daten.js';
import { exportDateiname } from '../datenschutz/index.js';

const KONTO = join(REPO_ROOT, 'konto');
const WEB = join(REPO_ROOT, 'web');
const H = readFileSync(join(KONTO, 'einstellungen.html'), 'utf8');
const SKRIPTE = ['einstellungen.js', 'einstellungen-logik.js'];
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
  const quelle = js('einstellungen.js');
  for (const m of quelle.matchAll(/\$\('([a-z-]+)'\)/g)) assert.ok(ids.has(m[1]), `#${m[1]} fehlt im HTML`);
  assert.match(H, /href="\/api\/konto\/datenexport" download/);
  assert.match(H, /href="https:\/\/saldwell\.com\/impressum\.html"/);
  assert.match(H, /href="https:\/\/saldwell\.com\/datenschutz\.html"/);
  // Kein vorangekreuztes Häkchen
  assert.doesNotMatch(H, /type="checkbox"[^>]*\bchecked\b/);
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
