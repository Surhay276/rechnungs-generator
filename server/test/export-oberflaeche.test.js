// Seite „Export für den Steuerberater“ (konto/export.html, Phase G Teil 6): statische Prüfungen
// wie rechnungen-oberflaeche.test.js und Tests der reinen Logik in konto/js/export-logik.js
// (Zeitraum Monat, Quartal, Jahr und frei mit Schaltjahr, Mapping der DATEV-Antworten).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';

const KONTO = join(REPO_ROOT, 'konto');
const WEB = join(REPO_ROOT, 'web');
const lies = (pfad) => readFileSync(pfad, 'utf8');
const HTML = lies(join(KONTO, 'export.html'));
const DATEV = lies(join(KONTO, 'datev.html'));
const JS = ['export.js', 'export-logik.js', 'datev.js'];
const jsText = (name) => lies(join(KONTO, 'js', name));
const X0 = await import('../../konto/js/export-logik.js');
const cspMeta = (html) => html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/i)?.[1] ?? null;

function sichtbareTexte(html) {
  const ohne = html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const attribute = [...ohne.matchAll(/\b(?:alt|title|aria-label|placeholder|content|data-tip)="([^"]*)"/gi)].map((m) => m[1]);
  return [ohne.replace(/<[^>]*>/g, ' '), ...attribute].join('\n');
}

function dateiZu(url) {
  const pfad = url.split(/[?#]/)[0];
  if (pfad.startsWith('/konto/')) return join(KONTO, pfad.slice('/konto/'.length));
  return join(WEB, pfad.replace(/^\//, ''));
}

// ---------- statisch ----------
test('export.html: CSP identisch zu web/index.html, Grundgerüst, nur Modul-Skripte im head', () => {
  assert.equal(cspMeta(HTML), cspMeta(lies(join(WEB, 'index.html'))));
  assert.match(HTML, /<html lang="de">/);
  assert.match(HTML, /<meta name="robots" content="noindex">/);
  assert.match(HTML, /<title>Export · Saldwell<\/title>/);
  const skripte = [...HTML.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter((m) => !/\/konto\/js\/(?:thema|sprache)\.js/.test(m[1])) /* Thema: klassisches Skript vor den Stylesheets */;
  assert.deepEqual(skripte.map((m) => m[1].match(/\ssrc="([^"]+)"/)?.[1]), ['/konto/js/firmenwahl.js', '/konto/js/export.js', '/konto/js/navigation.js']);
  for (const m of skripte) {
    assert.match(m[1], /type="module"/);
    assert.equal(m[2].trim(), '');
  }
  assert.ok(HTML.lastIndexOf('<script') < HTML.indexOf('</head>'));
  assert.equal(HTML.match(/<[a-z][^>]*\son[a-z]+\s*=/i), null);
  assert.doesNotMatch(HTML, /javascript:/i);
  assert.doesNotMatch(HTML, /\sstyle="/i);
});

test('export.html: Verweise und Imports existieren', () => {
  const verweise = [
    ...[...HTML.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/gi)].map((m) => m[1]),
    ...[...HTML.matchAll(/<link\b[^>]*\srel="(?:stylesheet|preload)"[^>]*\shref="([^"]+)"/gi)].map((m) => m[1]),
  ];
  for (const soll of ['/konto/css/konto.css', '/konto/css/rechnungen.css', '/konto/css/export.css']) assert.ok(verweise.includes(soll), soll);
  for (const url of verweise) {
    assert.doesNotMatch(url, /^(?:https?:)?\/\//);
    assert.ok(existsSync(dateiZu(url)), `${url} fehlt`);
  }
  for (const name of JS) {
    for (const m of jsText(name).matchAll(/\bfrom\s+['"](\.[^'"]+)['"]/g)) assert.ok(existsSync(join(KONTO, 'js', m[1])), `${name}: ${m[1]}`);
  }
});

test('export.html: alle IDs aus export.js vorhanden und eindeutig, jedes Feld mit Label', () => {
  const ids = [...HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'doppelte IDs');
  const set = new Set(ids);
  const feste = [...jsText('export.js').matchAll(/\$\('([a-z0-9-]+)'\)/g)].map((m) => m[1]);
  assert.ok(feste.length > 15);
  for (const id of feste) assert.ok(set.has(id), `#${id} fehlt`);
  for (const id of ['beraternummer', 'mandantennummer']) assert.ok(!set.has(id), `${id} gehört auf datev.html`);
  for (const m of HTML.matchAll(/<(?:input|select)\b[^>]*\sid="([^"]+)"[^>]*>/g)) {
    const imLabel = new RegExp(`<label[^>]*>\\s*<input[^>]*id="${m[1]}"`).test(HTML);
    assert.ok(HTML.includes(`for="${m[1]}"`) || imLabel, `#${m[1]} ohne Label`);
  }
});

test('export.html: Zeitraum, Vorschau, Export-Knopf, DATEV-Daten als Knopf im Kopf, letzte Exporte', () => {
  for (const a of ['monat', 'quartal', 'jahr', 'frei']) assert.match(HTML, new RegExp(`name="art" value="${a}"`));
  assert.match(HTML, /name="art" value="monat" checked/, 'Vorbelegung Monat');
  assert.match(HTML, /id="von" type="date"/);
  assert.match(HTML, /id="bis" type="date"/);
  assert.match(HTML, /<a class="k-knopf" id="export-laden" href="\/api\/datev\/export" download>/);
  assert.match(HTML, />\s*DATEV-Export laden\s*</);

  // DATEV-Daten: auf dem Export nur ein Knopf im Seitenkopf, das Formular ist eine eigene Seite (kein Pop-up, keine eigene Karte)
  assert.doesNotMatch(HTML, /<dialog\b/, 'kein Pop-up');
  assert.doesNotMatch(HTML, /dialog-fokus\.js/);
  assert.match(HTML, /<a class="k-knopf k-knopf--zweit x-daten-knopf" id="ein-oeffnen" href="\/konto\/datev\.html">/);
  const kopf = HTML.slice(HTML.indexOf('class="x-seitenkopf"'), HTML.indexOf('<section'));
  assert.match(kopf, /id="ein-oeffnen"/, 'Knopf im Seitenkopf');
  assert.doesNotMatch(HTML, /aria-label="DATEV-Daten"|id="einstellungen-karte"/, 'keine eigene DATEV-Karte mehr');
  assert.match(HTML, /id="ein-kurz"[^>]*hidden/, 'Hinweis nur, wenn Nummern fehlen');
  assert.doesNotMatch(HTML, /name="kontenrahmen"|id="beraternummer"/, 'Formular steht auf datev.html');
  assert.match(HTML, /id="exporte"/);
  assert.match(HTML, /id="vorschau"[^>]*aria-live="polite"/);
  // Info-Knopf: gleiches Symbol wie in der App
  assert.match(DATEV, /class="r-info" aria-label="Info: Kontenrahmen" data-tip="[^"]+"><span class="k-ikon-platz" data-ikon="info"><\/span>/);
});

test('Rolle accountant: nur Berater- und Mandantennummer eintragen, Rest lesen, Export bleibt', () => {
  // Speichern bleibt für den Steuerberater sichtbar: er trägt die zwei Nummern selbst ein (PUT /api/datev/nummern)
  assert.doesNotMatch(DATEV, /id="ein-knopf"[^>]*data-schreibt/);
  assert.doesNotMatch(DATEV, /<div class="dv-leiste"[^>]*data-schreibt/);
  assert.doesNotMatch(HTML, /id="export-laden"[^>]*data-schreibt/, 'Export darf der Steuerberater');
  assert.doesNotMatch(HTML, /id="ein-oeffnen"[^>]*data-schreibt/, 'Ansehen darf der Steuerberater');
  assert.match(jsText('export.js'), /nurLesen\(ich\)/);
  const js = jsText('datev.js');
  assert.match(js, /nurLesen\(ich\)/);
  assert.match(js, /feld\.disabled = zustand\.nurLesen && !NUMMERN\.includes\(feld\.id\)/);
  assert.match(js, /PFADE\.nummern, nummernKoerper/);
});

test('datev.html: CSP, Konto-Seite mit Navigation, nur Modul-Skripte im head, kein Pop-up', () => {
  assert.equal(cspMeta(DATEV), cspMeta(lies(join(WEB, 'index.html'))));
  assert.match(DATEV, /<html lang="de">/);
  assert.match(DATEV, /<meta name="robots" content="noindex">/);
  assert.match(DATEV, /<title>DATEV-Daten · Saldwell<\/title>/);
  assert.match(DATEV, /<body class="k-seite k-seite--nav">/);
  assert.match(DATEV, /<\/header>\s*<nav class="k-nav" id="k-nav" aria-label="Bereiche"><\/nav>/);
  const skripte = [...DATEV.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter((m) => !/\/konto\/js\/(?:thema|sprache)\.js/.test(m[1]));
  assert.deepEqual(skripte.map((m) => m[1].match(/\ssrc="([^"]+)"/)?.[1]), ['/konto/js/firmenwahl.js', '/konto/js/datev.js', '/konto/js/navigation.js']);
  for (const m of skripte) { assert.match(m[1], /type="module"/); assert.equal(m[2].trim(), ''); }
  assert.ok(DATEV.lastIndexOf('<script') < DATEV.indexOf('</head>'));
  assert.equal(DATEV.match(/<[a-z][^>]*\son[a-z]+\s*=/i), null);
  assert.doesNotMatch(DATEV, /\sstyle="/i);
  assert.doesNotMatch(DATEV, /<dialog\b/);
  for (const url of [...DATEV.matchAll(/<link\b[^>]*\srel="(?:stylesheet|preload)"[^>]*\shref="([^"]+)"/gi)].map((m) => m[1])) {
    assert.ok(existsSync(dateiZu(url)), `${url} fehlt`);
  }
  for (const css of ['konto.css', 'rechnungen.css', 'export.css', 'datev.css', 'navigation.css']) assert.match(DATEV, new RegExp(`href="/konto/css/${css}"`), css);
});

test('datev.html: Kopf mit Zurück, gleiches Formular wie vorher, Aktion unten', () => {
  assert.match(DATEV, /<a class="dv-zurueck" id="zurueck" href="\/konto\/export\.html" aria-label="Zurück zum Export"><span class="k-ikon-platz" data-ikon="arrow-left"><\/span><\/a>/);
  assert.ok(DATEV.indexOf('id="zurueck"') < DATEV.indexOf('<h1'), 'Zurück links vor dem Titel');
  assert.match(DATEV, /<h1 class="k-titel" id="ein-titel">DATEV-Daten<\/h1>/);
  assert.match(DATEV, /id="ein-unter">Die Nummern bekommst du von deinem Steuerberater\.</);
  for (const v of ['SKR03', 'SKR04']) assert.match(DATEV, new RegExp(`name="kontenrahmen" value="${v}"`));
  for (const v of ['sammelkonto', 'jeKunde']) assert.match(DATEV, new RegExp(`name="debitoren" value="${v}"`));
  assert.match(DATEV, /id="zahlungen" type="checkbox"/);
  assert.match(DATEV, /<details class="x-mehr">\s*<summary class="x-mehr-kopf">Weitere Optionen<\/summary>/);
  assert.ok(DATEV.indexOf('name="kontenrahmen"') > DATEV.indexOf('class="x-mehr"'), 'Kontenrahmen unter Weitere Optionen');
  assert.ok(DATEV.indexOf('class="dv-leiste"') > DATEV.indexOf('id="ein-fehler"'), 'Aktion unter dem Formular');
  assert.match(DATEV, /<button type="submit" class="k-knopf dv-knopf" id="ein-knopf"/);
  const ids = [...DATEV.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'doppelte IDs');
  for (const id of [...jsText('datev.js').matchAll(/\$\('([a-z0-9-]+)'\)/g)].map((m) => m[1])) assert.ok(ids.includes(id), `#${id} fehlt`);
  for (const m of DATEV.matchAll(/<input\b[^>]*\sid="([^"]+)"[^>]*>/g)) {
    const imLabel = new RegExp(`<label[^>]*>\\s*<input[^>]*id="${m[1]}"`).test(DATEV);
    assert.ok(DATEV.includes(`for="${m[1]}"`) || imLabel, `#${m[1]} ohne Label`);
  }
  const css = lies(join(KONTO, 'css', 'datev.css'));
  assert.match(css, /\.dv-haupt \{ max-width: calc\(680px \+ 2 \* var\(--rand\)\); \}/, 'Desktop: Spalte 680 px');
  assert.match(css, /\.dv-zurueck \{[^}]*width: 44px; height: 44px;/, 'Zurück 44 px');
  assert.match(css, /@media \(max-width: 899\.98px\) \{[\s\S]*?\.dv-leiste \{[^}]*position: fixed;[^}]*bottom: calc\(var\(--k-tab-hoehe/, 'Handy: Aktion fest über der Tab-Leiste');
});

test('datev.js: gleiche API und Prüfung, nach dem Speichern zurück zum Export, Export in der Navigation markiert', () => {
  const js = jsText('datev.js');
  assert.match(js, /import \{ api \} from '\.\/api\.js'/);
  assert.match(js, /api\('PUT', PFADE\.einstellungen, einstellungenKoerper\(/);
  assert.match(js, /pruefeNummern\(werte\)/);
  assert.match(js, /location\.replace\(EXPORT_NACH_SPEICHERN\)/);
  assert.match(js, /anmelden\.html\?weiter=\$\{SEITEN\.datev\}/);
  assert.match(js, /a\[data-bereich="export"\]/);
  assert.doesNotMatch(js, /showModal|'\/api\//);
  const ex = jsText('export.js');
  assert.match(ex, /location\.assign\(datevAdresse\(/, 'fehlende Nummer: zur Seite DATEV-Daten');
  assert.match(ex, /gespeichertAusAdresse\(location\.search\)/);
  assert.doesNotMatch(ex, /showModal|dlg-datev/);
  assert.equal(X0.datevAdresse(), '/konto/datev.html');
  assert.equal(X0.datevAdresse('mandantennummer'), '/konto/datev.html?feld=mandantennummer');
  assert.equal(X0.datevAdresse('<x>'), '/konto/datev.html');
  assert.equal(X0.feldAusAdresse('?feld=beraternummer'), 'beraternummer');
  assert.equal(X0.feldAusAdresse('?feld=javascript:1'), null);
  assert.equal(X0.feldAusAdresse(''), null);
  assert.equal(X0.EXPORT_NACH_SPEICHERN, '/konto/export.html?gespeichert=1');
  assert.ok(X0.gespeichertAusAdresse('?gespeichert=1'));
  assert.ok(!X0.gespeichertAusAdresse('?gespeichert=0'));
});

test('Info-Knopf nach Kontrollkästchen: auf der ersten Textzeile ausgerichtet (gemeinsam in rechnungen.css)', () => {
  assert.match(DATEV, /<div class="x-haken-zeile">\s*<label class="k-haken"><input id="zahlungen" type="checkbox"><span>Zahlungseingänge mitnehmen<\/span><\/label>\s*<button type="button" class="r-info"/);
  const r = lies(join(KONTO, 'css', 'rechnungen.css'));
  assert.match(r, /\n\.k-haken \+ \.r-info \{ align-self: flex-start; margin-top: 1px;/);
  assert.match(r, /@media \(pointer: coarse\), \(max-width: 899\.98px\) \{[\s\S]*?\.k-haken \+ \.r-info \{ margin-top: -9px; \}/);
  assert.match(lies(join(KONTO, 'css', 'export.css')), /\.x-haken-zeile \{ display: flex; align-items: flex-start;/);
});

test('Skripte: api.js, Pfade nur in export-logik.js, kein innerHTML, keine Gedankenstriche', () => {
  const js = jsText('export.js');
  assert.match(js, /import \{ api, ApiFehler \} from '\.\/api\.js'/);
  assert.match(js, /import \{ zurAnmeldung as geheZurAnmeldung \} from '\.\/anmelde-weg\.js'/, 'Rücksprung mit Query über anmelde-weg.js');
  assert.doesNotMatch(js, /'\/api\//, 'API-Pfade gehören in export-logik.js');
  for (const name of JS) {
    assert.doesNotMatch(jsText(name), /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write/, name);
    const strings = [...jsText(name).matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]);
    for (const s of strings) assert.doesNotMatch(s, /[–—]/, `${name}: Gedankenstrich in "${s}"`);
  }
  assert.doesNotMatch(sichtbareTexte(HTML), /[–—]/);
  assert.doesNotMatch(lies(join(KONTO, 'css', 'export.css')), /content:\s*"[^"]*[–—]/);
  const logik = jsText('export-logik.js');
  assert.doesNotMatch(logik, /\bdocument\b|\bwindow\b|\blocalStorage\b/);
  assert.doesNotMatch(logik, /parseFloat|toFixed/);
});

// ---------- Logik ----------
const X = await import('../../konto/js/export-logik.js');

test('Schaltjahr und Tage im Monat', () => {
  for (const j of [2024, 2028, 2000, 2400]) assert.ok(X.istSchaltjahr(j), String(j));
  for (const j of [2025, 2026, 1900, 2100]) assert.ok(!X.istSchaltjahr(j), String(j));
  assert.equal(X.tageImMonat(2024, 2), 29);
  assert.equal(X.tageImMonat(2026, 2), 28);
  assert.equal(X.tageImMonat(2000, 2), 29);
  assert.equal(X.tageImMonat(2100, 2), 28);
  assert.deepEqual([1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => X.tageImMonat(2026, m)), [31, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]);
});

test('Zeitraum: Monat, Quartal, Jahr', () => {
  assert.deepEqual(X.zeitraumMonat(2026, 11), { von: '2026-11-01', bis: '2026-11-30' });
  assert.deepEqual(X.zeitraumMonat(2028, 2), { von: '2028-02-01', bis: '2028-02-29' });
  assert.deepEqual(X.zeitraumMonat(2026, 2), { von: '2026-02-01', bis: '2026-02-28' });
  assert.deepEqual(X.zeitraumMonat(2026, 12), { von: '2026-12-01', bis: '2026-12-31' });
  assert.deepEqual(X.zeitraumQuartal(2026, 1), { von: '2026-01-01', bis: '2026-03-31' });
  assert.deepEqual(X.zeitraumQuartal(2026, 2), { von: '2026-04-01', bis: '2026-06-30' });
  assert.deepEqual(X.zeitraumQuartal(2026, 3), { von: '2026-07-01', bis: '2026-09-30' });
  assert.deepEqual(X.zeitraumQuartal(2026, 4), { von: '2026-10-01', bis: '2026-12-31' });
  assert.deepEqual(X.zeitraumJahr(2028), { von: '2028-01-01', bis: '2028-12-31' });
  assert.deepEqual([1, 3, 4, 6, 7, 12].map(X.quartalVon), [1, 1, 2, 2, 3, 4]);
});

test('Vorbelegung: letzter Monat, im Januar der Dezember des Vorjahres', () => {
  assert.deepEqual(X.letzterMonat('2026-12-04'), { jahr: 2026, monat: 11 });
  assert.deepEqual(X.letzterMonat('2027-01-01'), { jahr: 2026, monat: 12 });
  assert.deepEqual(X.letzterMonat('2028-03-31'), { jahr: 2028, monat: 2 });
  assert.deepEqual(X.jahreFuer('2026-12-04'), [2026, 2025, 2024, 2023, 2022, 2021]);
});

test('zeitraumAus: Auswahl der Oberfläche prüfen', () => {
  assert.deepEqual(X.zeitraumAus({ art: 'monat', jahr: '2024', monat: '2' }), { ok: true, von: '2024-02-01', bis: '2024-02-29' });
  assert.deepEqual(X.zeitraumAus({ art: 'quartal', jahr: 2026, quartal: '4' }), { ok: true, von: '2026-10-01', bis: '2026-12-31' });
  assert.deepEqual(X.zeitraumAus({ art: 'jahr', jahr: '2025' }), { ok: true, von: '2025-01-01', bis: '2025-12-31' });
  assert.deepEqual(X.zeitraumAus({ art: 'frei', von: '2026-11-15', bis: '2026-12-03' }), { ok: true, von: '2026-11-15', bis: '2026-12-03' });
  assert.deepEqual(X.zeitraumAus({ art: 'frei', von: '2026-12-01', bis: '2026-12-01' }), { ok: true, von: '2026-12-01', bis: '2026-12-01' });
  assert.equal(X.zeitraumAus({ art: 'frei', von: '2026-12-03', bis: '2026-11-15' }).ok, false);
  assert.match(X.zeitraumAus({ art: 'frei', von: '2026-12-03', bis: '2026-11-15' }).fehler, /Enddatum/);
  assert.equal(X.zeitraumAus({ art: 'frei', von: '2026-02-29', bis: '2026-03-01' }).ok, false, 'kein 29. Februar 2026');
  assert.equal(X.zeitraumAus({ art: 'frei', von: '', bis: '2026-03-01' }).ok, false);
  assert.equal(X.zeitraumAus({ art: 'monat', jahr: '2026', monat: '13' }).ok, false);
  assert.equal(X.zeitraumAus({ art: 'quartal', jahr: '2026', quartal: '0' }).ok, false);
  assert.equal(X.zeitraumAus({ art: 'jahr', jahr: 'x' }).ok, false);
  assert.equal(X.zeitraumAus({ art: 'woche' }).ok, false);
  assert.equal(X.zeitraumAus(null).ok, false);
  assert.equal(X.zeitraumText({ von: '2026-11-01', bis: '2026-11-30' }), '01.11.2026 bis 30.11.2026');
});

test('Pfade: Vorschau, Export, Exporte, Einstellungen', () => {
  assert.equal(X.PFADE.vorschau('2026-11-01', '2026-11-30'), '/api/datev/vorschau?von=2026-11-01&bis=2026-11-30');
  assert.equal(X.PFADE.export('2026-11-01', '2026-11-30'), '/api/datev/export?von=2026-11-01&bis=2026-11-30');
  assert.equal(X.PFADE.export('a&b', 'c'), '/api/datev/export?von=a%26b&bis=c');
  assert.equal(X.PFADE.exporte, '/api/datev/exporte');
  assert.equal(X.PFADE.einstellungen, '/api/datev/einstellungen');
});

test('mapEinstellungen und einstellungenKoerper: eigene Felder setzen, fremde behalten', () => {
  const e = X.mapEinstellungen({ einstellungen: { beraternummer: '1234567', mandantennummer: 42, kontenrahmen: 'skr04', debitoren: 'personenkonten', zahlungen: 1, erloeskonten: { '19': 8400 } } });
  assert.equal(e.beraternummer, '1234567');
  assert.equal(e.mandantennummer, '42');
  assert.equal(e.kontenrahmen, 'SKR04');
  assert.equal(e.debitoren, 'jeKunde');
  assert.equal(e.zahlungen, true);
  assert.equal(e.vollstaendig, true);
  const leer = X.mapEinstellungen({});
  assert.deepEqual([leer.kontenrahmen, leer.debitoren, leer.zahlungen, leer.vollstaendig], ['SKR03', 'sammelkonto', false, false]);
  assert.equal(X.mapEinstellungen({ beraternummer: '1001' }).vollstaendig, false, 'ohne Mandantennummer');
  const k = X.einstellungenKoerper(e.roh, { beraternummer: ' 12 345 ', mandantennummer: '7', kontenrahmen: 'SKR03', debitoren: 'jeKunde', zahlungen: false });
  assert.deepEqual(k, { beraternummer: 12345, mandantennummer: 7, kontenrahmen: 'SKR03', debitoren: 'kunde', zahlungen: false });
  const k2 = X.einstellungenKoerper(null, { kontenrahmen: 'SKR99', debitoren: 'x', beraternummer: '' });
  assert.deepEqual([k2.kontenrahmen, k2.debitoren, k2.beraternummer], ['SKR03', 'sammel', null]);
  assert.deepEqual(X.pruefeNummern({ beraternummer: '1234', mandantennummer: '1' }), {});
  assert.deepEqual(X.pruefeNummern({ beraternummer: '', mandantennummer: '' }), {}, 'leer darf gespeichert werden');
  assert.ok(X.pruefeNummern({ beraternummer: '123' }).beraternummer);
  assert.ok(X.pruefeNummern({ beraternummer: '1000' }).beraternummer);
  assert.ok(X.pruefeNummern({ beraternummer: '12345678' }).beraternummer);
  assert.ok(X.pruefeNummern({ mandantennummer: '123456' }).mandantennummer);
  assert.ok(X.pruefeNummern({ mandantennummer: '0' }).mandantennummer);
});

test('datenKurz: eine Zeile zu den DATEV-Daten', () => {
  assert.equal(X.datenKurz(X.mapEinstellungen({})), 'Berater- und Mandantennummer fehlen noch.');
  assert.equal(X.datenKurz(null), 'Berater- und Mandantennummer fehlen noch.');
  assert.equal(X.datenKurz(X.mapEinstellungen({ beraternummer: 12345, mandantennummer: 7 })), 'Beraternummer 12345 · Mandantennummer 7');
});

test('mapVorschau, mapExporte, Dateiname und Fehler', () => {
  assert.deepEqual(X.mapVorschau({ anzahl: 12, summen: { netto: 100000, steuer: '19000', brutto: 119000 }, warnungen: ['A', { nummer: 'RE-1', text: 'ohne Kunde' }, { meldung: '' }] }),
    { anzahl: 12, netto: 100000, steuer: 19000, brutto: 119000, warnungen: ['A', 'RE-1: ohne Kunde'] });
  assert.deepEqual(X.mapVorschau(null), { anzahl: 0, netto: 0, steuer: 0, brutto: 0, warnungen: [] });
  const ex = X.mapExporte({ exporte: [
    { id: '1', von: '2026-10-01', bis: '2026-10-31', anzahl: 3, erstelltAm: '2026-11-02T08:00:00Z' },
    { id: '2', periodFrom: '2026-11-01', periodTo: '2026-11-30', invoiceCount: '5', createdAt: '2026-12-01T08:00:00Z', email: 'stb@kanzlei.de' },
  ] });
  assert.deepEqual(ex.map((x) => [x.id, x.von, x.bis, x.anzahl, x.wer]), [['2', '2026-11-01', '2026-11-30', 5, 'stb@kanzlei.de'], ['1', '2026-10-01', '2026-10-31', 3, '']]);
  assert.deepEqual(X.mapExporte(null), []);
  const z = { von: '2026-11-01', bis: '2026-11-30' };
  assert.equal(X.dateiname('attachment; filename="EXTF_Buchungsstapel.zip"', z), 'EXTF_Buchungsstapel.zip');
  assert.equal(X.dateiname("attachment; filename*=UTF-8''DATEV%20Nov.zip", z), 'DATEV Nov.zip');
  assert.equal(X.dateiname(null, z), 'DATEV_20261101_20261130.zip');
  assert.equal(X.exportFehlerArt({ status: 422, code: 'datev_settings_missing' }), 'einstellungen');
  assert.equal(X.exportFehlerArt({ status: 402, code: 'plan_required' }), 'plan');
  assert.equal(X.exportFehlerArt({ status: 401 }), 'abgemeldet');
  assert.equal(X.exportFehlerArt({ status: 403, code: 'read_only' }), 'nurLesen');
  assert.equal(X.exportFehlerArt({ status: 500 }), 'sonst');
});
