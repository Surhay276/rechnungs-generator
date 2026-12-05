// Gemeinsame Wege: Rücksprung nach der Anmeldung, lokale Merker räumen, Ziel nach Firmenwechsel,
// dazu die Nutzung in Cloud-Brücke, Konto-Seiten, Einstellungen (Kontolöschung) und Firmenwahl.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';

const W = await import('../../konto/js/anmelde-weg.js');
const JS_DIR = join(REPO_ROOT, 'konto', 'js');
const lies = (name) => readFileSync(join(JS_DIR, name), 'utf8');

test('anmeldeUrl: Rücksprung mit Pfad, Query und Anker, kodiert', () => {
  const ort = { pathname: '/konto/rechnungen.html', search: '?filter=offen', hash: '#liste' };
  assert.equal(W.anmeldeUrl(ort), '/konto/anmelden.html?weiter=%2Fkonto%2Frechnungen.html%3Ffilter%3Doffen%23liste');
  assert.equal(W.anmeldeUrl({ pathname: '/konto/', search: '', hash: '' }), '/konto/anmelden.html?weiter=%2Fkonto%2F');
  // Editor der Gratis-App mit Auftrag in der Adresse
  assert.equal(W.anmeldeUrl({ pathname: '/', search: '?rechnung=abc', hash: '' }), '/konto/anmelden.html?weiter=%2F%3Frechnung%3Dabc');
  // Rücksprung lässt sich wieder auslesen
  const weiter = new URLSearchParams(W.anmeldeUrl(ort).split('?')[1]).get('weiter');
  assert.equal(weiter, '/konto/rechnungen.html?filter=offen#liste');
});

test('zurAnmeldung: ersetzt die Seite (kein Eintrag im Verlauf)', () => {
  let ziel = null;
  W.zurAnmeldung({ pathname: '/konto/senden.html', search: '?id=r1&zurueck=%2Fkonto%2Frechnungen.html', hash: '', replace: (u) => { ziel = u; } });
  assert.equal(ziel, `/konto/anmelden.html?weiter=${encodeURIComponent('/konto/senden.html?id=r1&zurueck=%2Fkonto%2Frechnungen.html')}`);
});

test('raeumeLokalAuf: dieselben Schlüssel wie beim Abmelden, Speicherfehler egal', () => {
  const speicher = new Map([['saldwell:cloud:v1', 'x'], ['saldwell-archiv-hochgeladen', 'y'], ['saldwell:einrichtung:aus', '1'], ['rechnungen:v3', 'bleibt']]);
  W.raeumeLokalAuf({ removeItem: (k) => speicher.delete(k) });
  assert.deepEqual([...speicher.keys()], ['rechnungen:v3']);
  assert.deepEqual([...W.LOKALE_KONTO_SCHLUESSEL], ['saldwell:cloud:v1', 'saldwell-archiv-hochgeladen', 'saldwell:einrichtung:aus']);
  assert.doesNotThrow(() => W.raeumeLokalAuf({ removeItem: () => { throw new Error('gesperrt'); } }));
  assert.doesNotThrow(() => W.raeumeLokalAuf(null));
});

test('zielNachFirmenwechsel: Datensatz-Seiten zur Liste, sonst neu laden', () => {
  assert.equal(W.zielNachFirmenwechsel('/konto/senden.html?id=r1&zurueck=%2Fkonto%2Frechnungen.html'), '/konto/rechnungen.html');
  assert.equal(W.zielNachFirmenwechsel('/konto/senden.html'), '/konto/rechnungen.html');
  assert.equal(W.zielNachFirmenwechsel('/konto/kunden.html?id=k1'), '/konto/kunden.html');
  assert.equal(W.zielNachFirmenwechsel('/konto/rechnungen.html?filter=offen'), null);
  assert.equal(W.zielNachFirmenwechsel('/konto/'), null);
  assert.equal(W.zielNachFirmenwechsel(''), null);
});

test('Konto-Seiten: Rücksprung zentral über anmelde-weg.js, keine festen weiter=', () => {
  for (const name of ['rechnungen.js', 'uebersicht.js', 'archiv.js', 'cloud.js', 'export.js', 'team.js', 'einstellungen.js', 'senden.js', 'firma-neu.js', 'firmenwahl.js']) {
    const js = lies(name);
    assert.match(js, /from '\.\/anmelde-weg\.js'/, `${name} nutzt anmelde-weg.js`);
    assert.doesNotMatch(js, /anmelden\.html\?weiter=/, `${name} ohne feste Rücksprung-Adresse`);
  }
  assert.doesNotMatch(lies('firmenwahl.js'), /location\.replace\('\/konto\/anmelden\.html'\)/);
});

test('Firmenwechsel: Firmenwahl springt bei Datensatz-Seiten zur Liste', () => {
  const js = lies('firmenwahl.js');
  assert.match(js, /zielNachFirmenwechsel\(location\.pathname \+ location\.search\)/);
  assert.match(js, /if \(liste\) location\.assign\(liste\);\s*else location\.reload\(\);/);
});

test('Kontolöschung: Navigation weg und lokale Merker geräumt wie beim Abmelden', () => {
  const js = lies('einstellungen.js');
  assert.match(js, /function kontoWeg\(\)/);
  assert.match(js, /getElementById\('k-nav'\)[\s\S]{0,80}hidden = true/);
  assert.match(js, /raeumeLokalAuf\(\);/);
  // kontoWeg läuft nach erfolgreichem Löschen
  assert.match(js, /await api\('POST', PFADE\.loeschen, body\);\s*dlg\.close\(\);\s*kontoWeg\(\);/);
});

test('Cloud-Brücke: 401 zeigt Anmelden mit Rücksprung, 403 read_only nur lesen, Bestätigen führt zur Übersicht', () => {
  const js = lies('cloud-bruecke.js');
  assert.doesNotMatch(js, /\/konto\/bestaetigen\.html/, 'kein Link ohne Token');
  assert.doesNotMatch(js, /weiter=\//, 'keine feste Rücksprung-Adresse');
  assert.match(js, /href: anmeldeUrl\(location\)/);
  assert.doesNotMatch(js, /fehlerArt\(err\) === 'abgemeldet'\) \{ gestoppt = true/);
  assert.equal(js.split('if (stopptAbgleich(err)) return false;').length - 1, 4, 'Rechnung, Kunde, Löschen, Einstellungen');
  assert.match(js, /if \(stopGrund === 'abgemeldet'\) zeigeAnmelden\(\{ ansagen: true \}\);/);
  assert.match(js, /else if \(stopGrund === 'nurLesen'\) zeigeAbzeichen\('nurLesen'\);/);
  assert.match(js, /nurLesen: 'Cloud: nur lesen'/);
  assert.match(js, /if \(gestoppt\) zeigeStopp\(\);/);
});
