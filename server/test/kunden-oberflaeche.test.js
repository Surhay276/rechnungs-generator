// Kundenseite im Konto (konto/kunden.html): statische Prüfungen wie angebote-oberflaeche.test.js
// und die reine Logik aus konto/js/kunden-logik.js (Suche, Prüfung, Körper für die API, ?kunde= im Editor).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import {
  ROUTEN, ID_MUSTER, leererKunde, normalisiereKunde, mapKunden, suchform, filtereKunden, initialen, ortZeile,
  unterzeile, anzahlText, saeubere, pruefeKunde, neueId, kundeZuBody, grenzeHinweis, fehlerText, rechnungFuerKunde,
} from '../../konto/js/kunden-logik.js';
import { emptyCustomer } from '../../web/js/store.js';

const KONTO = join(REPO_ROOT, 'konto');
const WEB = join(REPO_ROOT, 'web');
const lies = (pfad) => readFileSync(pfad, 'utf8');
const HTML = lies(join(KONTO, 'kunden.html'));
const JS = lies(join(KONTO, 'js', 'kunden.js'));
const LOGIK = lies(join(KONTO, 'js', 'kunden-logik.js'));
const CSS = lies(join(KONTO, 'css', 'kunden.css'));
const BRUECKE = lies(join(KONTO, 'js', 'cloud-bruecke.js'));

const cspMeta = (html) => html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/i)?.[1] ?? null;
function sichtbareTexte(html) {
  const ohne = html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const attribute = [...ohne.matchAll(/\b(?:alt|title|aria-label|placeholder|content)="([^"]*)"/gi)].map((m) => m[1]);
  return [ohne.replace(/<[^>]*>/g, ' '), ...attribute].join('\n');
}
function dateiZu(url) {
  const pfad = url.split(/[?#]/)[0];
  if (pfad.startsWith('/konto/')) return join(KONTO, pfad.slice('/konto/'.length));
  return join(WEB, pfad.replace(/^\//, ''));
}

// ---------- statisch ----------
test('kunden.html: gleiche CSP wie die Gratis-App', () => {
  const soll = cspMeta(lies(join(WEB, 'index.html')));
  assert.ok(soll);
  assert.equal(cspMeta(HTML), soll);
});

test('kunden.html: Grundgerüst, Navigation, keine Inline-Skripte, -Handler oder -Styles', () => {
  assert.match(HTML, /<html lang="de">/);
  assert.match(HTML, /<meta name="robots" content="noindex">/);
  assert.ok(HTML.includes('<title>Kunden · Saldwell</title>'));
  const skripte = [...HTML.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter((m) => !/\/konto\/js\/(?:thema|sprache)\.js/.test(m[1])) /* Thema: klassisches Skript vor den Stylesheets */;
  assert.equal(skripte.length, 3);
  assert.ok(skripte[0][1].includes('type="module" src="/konto/js/kunden.js"'));
  assert.ok(skripte[1][1].includes('type="module" src="/konto/js/firmenwahl.js"'));
  assert.ok(skripte[2][1].includes('type="module" src="/konto/js/navigation.js"'));
  for (const s of skripte) assert.equal(s[2].trim(), '');
  assert.equal(HTML.match(/<[a-z][^>]*\son[a-z]+\s*=/i), null);
  assert.doesNotMatch(HTML, /javascript:/i);
  assert.doesNotMatch(HTML, /\sstyle="/i);
  assert.match(HTML, /<body class="k-seite k-seite--nav">/);
  assert.match(HTML, /<\/header>\s*<nav class="k-nav" id="k-nav" aria-label="Bereiche"><\/nav>/);
  assert.match(HTML, /<h1 class="k-titel" id="titel">Kunden<\/h1>/);
});

test('kunden.html: Verweise existieren, Stile in der richtigen Reihenfolge', () => {
  const verweise = [
    ...[...HTML.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/gi)].map((m) => m[1]),
    ...[...HTML.matchAll(/<link\b[^>]*\srel="(?:stylesheet|preload)"[^>]*\shref="([^"]+)"/gi)].map((m) => m[1]),
  ];
  for (const url of verweise) assert.ok(existsSync(dateiZu(url)), `${url} fehlt`);
  const pos = (s) => HTML.indexOf(s);
  assert.ok(pos('/konto/css/konto.css') < pos('/konto/css/angebote.css'));
  assert.ok(pos('/konto/css/angebote.css') < pos('/konto/css/kunden.css'));
  assert.ok(pos('/konto/css/kunden.css') < pos('/konto/css/navigation.css'));
});

test('kunden.html: IDs, die das Skript braucht, sind da', () => {
  const ids = new Set([...JS.matchAll(/\$\('([a-z0-9-]+)'\)/g)].map((m) => m[1]));
  for (const f of ['name', 'street', 'zip', 'city', 'country', 'email', 'phone', 'vatId', 'reference', 'isPublic']) ids.add(`kunde-${f}`);
  assert.ok(ids.size > 15);
  for (const id of ids) assert.match(HTML, new RegExp(`id="${id}"`), `#${id} fehlt`);
});

test('kunden.html: schreibende Elemente sind für Steuerberater markiert', () => {
  assert.match(HTML, /id="neu" data-schreibt/);
  assert.match(HTML, /id="leer-aktionen" data-schreibt/);
  // Je Zeile nur das Überlaufmenü, und das nur, wenn man schreiben darf
  assert.equal((JS.match(/'data-schreibt': ''/g) ?? []).length, 1);
  assert.match(JS, /nurLesen \? null : el\('div', \{ klasse: 'ku-aktionen', 'data-schreibt': '' \}/);
  assert.equal((JS.match(/schreibt: true/g) ?? []).length, 3);
  assert.match(HTML, /id="kunde-loeschen-zeile" data-schreibt hidden/);
  assert.match(JS, /role === 'accountant'/);
});

test('kunden.html: Kontaktliste wie in Qonto, Hauptaktion im Kopf, Aktionen im Überlaufmenü', () => {
  // Hauptaktion „Neuer Kunde“ mit Symbol plus (user-plus steht für Team und Einladen), blendet den runden Knopf der Navigation aus
  assert.match(HTML, /<button type="button" class="k-knopf k-knopf--klein an-neu" id="neu" data-schreibt data-hauptaktion>\s*<span class="k-ikon-platz" data-ikon="plus"><\/span>\s*<span>Neuer Kunde<\/span>/);
  assert.match(HTML, /id="leer-neu"><span class="k-ikon-platz" data-ikon="plus"><\/span><span>Neuer Kunde<\/span>/);
  assert.doesNotMatch(HTML, /data-ikon="user-plus"/);
  // Keine selbstgemalten Symbole mehr (nur das Logo bleibt)
  assert.equal((HTML.match(/<svg\b/g) ?? []).length, 1);
  for (const name of ['search', 'users', 'chevron-down', 'trash', 'moon', 'sun']) assert.match(HTML, new RegExp(`data-ikon="${name}"`), name);
  assert.match(JS, /import \{ ikon \} from '\.\/ikonen\.js'/);
  assert.doesNotMatch(JS, /\bIKON\b/);
  // Zeile: Initialen, Name, darunter Ort und E-Mail
  assert.match(JS, /klasse: 'ku-zeichen', 'aria-hidden': 'true', text: initialen\(d\.name\)/);
  assert.match(JS, /el\('span', \{ klasse: 'ku-unter', text: unter/);
  // Überlaufmenü: Rechnung schreiben, Bearbeiten, Löschen
  assert.match(JS, /menue\(`Aktionen für \$\{name\}`, eintraege\)/);
  assert.match(JS, /replaceWith\(ikon\('more-horizontal'\)\)/);
  assert.match(JS, /\{ text: 'Rechnung schreiben', symbol: 'file-plus', href: ROUTEN\.rechnungSchreiben\(k\.id\), schreibt: true \}/);
  assert.match(JS, /\{ text: 'Bearbeiten', symbol: 'pencil', aktion: \(\) => oeffneFormular\(k\), schreibt: true \}/);
  assert.match(JS, /\{ text: 'Löschen', symbol: 'trash', aktion: \(\) => loeschen\(k\), gefahr: true, schreibt: true \}/);
  // Offenes Menü liegt über den folgenden Zeilen
  assert.match(CSS, /\.ku-zeile:has\(\[aria-expanded="true"\]\) \{ z-index: 5; \}/);
  // Name als Knopf mit klarer Beschriftung, Tippfläche über die ganze Zeile
  assert.match(JS, /'aria-label': `Kunde \$\{name\} bearbeiten`/);
  assert.match(JS, /type: 'button', klasse: 'ku-name ku-oeffnen'/);
  assert.match(CSS, /\.ku-oeffnen::after \{ content: ""; position: absolute; inset: 0;/);
  assert.match(CSS, /\.ku-oeffnen:focus-visible::after \{ box-shadow: var\(--ring\)/);
  assert.match(CSS, /\.ku-zeile\.ist-klickbar:hover \{ background: var\(--surface-2\); \}/);
  // Steuerberater: Name nur als Text, kein Knopf
  assert.match(JS, /if \(nurLesen\) \{\s*nameEl = el\('span', \{ klasse: 'ku-name', text: name, title: name \}\);/);
  // Löschen auch leise im Dialog, nur bei bestehenden Kunden, mit Rückfrage
  assert.match(HTML, /<button type="button" class="ku-loeschen" id="kunde-loeschen">/);
  assert.match(HTML, /<span>Kunde löschen<\/span>/);
  assert.match(JS, /\$\('kunde-loeschen-zeile'\)\.hidden = !k;/);
  assert.match(JS, /\$\('kunde-loeschen'\)\.addEventListener\('click', \(\) => \{ if \(aktuell\) loeschen\(aktuell\); \}\)/);
  assert.match(JS, /const ok = await frage\(\{\s*titel: 'Kunden löschen\?'/);
});

// Texte gekürzt (weniger Text): Import-Link ohne „als CSV“, Löschen nur noch mit einem kurzen Satz zur Adresse
test('kunden.html: leerer Zustand mit Import, Löschen sagt, dass Rechnungen ihre Adresse behalten', () => {
  // Import hat eine eigene Seite (Surhay 05.12.), nicht mehr die Einstellungen
  assert.match(HTML, /href="\/konto\/kunden-import\.html">Kunden importieren<\/a>/);
  const IMPORT = lies(join(KONTO, 'kunden-import.html'));
  assert.match(IMPORT, /<h1 class="k-titel">Kunden importieren<\/h1>/);
  assert.match(IMPORT, /id="zurueck" href="\/konto\/kunden\.html"/);
  assert.match(IMPORT, /<input type="file" id="csv-datei" accept="\.csv,text\/csv,text\/plain"/);
  assert.match(IMPORT, /id="ki-feld" data-schreibt/);
  assert.match(lies(join(KONTO, 'js', 'kunden-import.js')), /pruefeKundenCsv\(datei, \$\('csv-ergebnis'\)/);
  assert.match(JS, /Geschriebene Rechnungen behalten ihre Adresse\./);
  assert.match(lies(join(KONTO, 'js', 'umzug.js')), /location\.hash === '#umzug-karte'[\s\S]{0,80}karte\.open = true/);
  assert.match(lies(join(KONTO, 'einstellungen.html')), /id="umzug-karte"/);
});

test('kunden.html: Formular hat dieselben Felder wie der Editor', () => {
  const editor = lies(join(WEB, 'index.html'));
  for (const f of Object.keys(emptyCustomer()).filter((k) => k !== 'id')) {
    assert.match(editor, new RegExp(`data-field="customer\\.${f}"`), `Editor: ${f}`);
    assert.match(HTML, new RegExp(`id="kunde-${f}"`), `Kundenseite: ${f}`);
  }
});

test('Skripte: keine Gedankenstriche, kein innerHTML, Importe existieren, Routen nur über ROUTEN', () => {
  assert.doesNotMatch(sichtbareTexte(HTML), /[–—]/);
  for (const [name, quelle] of [['kunden.js', JS], ['kunden-logik.js', LOGIK], ['kunden.css', CSS]]) {
    assert.doesNotMatch(quelle, /[–—]/, name);
    assert.doesNotMatch(quelle, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write|\beval\(|new Function\(/, name);
  }
  for (const [name, quelle] of [['kunden.js', JS], ['kunden-logik.js', LOGIK]]) {
    for (const m of quelle.matchAll(/\bfrom\s+['"](\.[^'"]+)['"]/g)) {
      assert.ok(existsSync(join(KONTO, 'js', m[1])), `${name}: Import ${m[1]} fehlt`);
    }
  }
  assert.doesNotMatch(JS, /['"`]\/api\//);
  assert.doesNotMatch(JS, /\bfetch\(/);
});

test('kunden.css: Präfix ku-, Tokens statt Farben, Fold 280 px, ruhige Bewegung, Einblenden 40 ms / 200 ms', () => {
  for (const m of CSS.matchAll(/^\s*\.([a-z-]+)/gm)) assert.ok(/^(ku-|an-|k-)/.test(m[1]), m[1]);
  assert.doesNotMatch(CSS, /#[0-9a-f]{3,8}\b/i);
  assert.match(CSS, /max-width: 360px/);
  assert.match(CSS, /prefers-reduced-motion: no-preference/);
  // Gemeinsame Keyframes und Tokens aus bewegung.css, keine eigenen
  assert.match(CSS, /\.ku-zeile\.ist-ein \{ animation: bw-einblenden var\(--dauer-mittel\) var\(--kurve-raus\) both;/);
  assert.match(CSS, /var\(--ku-i, 0\) \* 40ms/);
  assert.doesNotMatch(CSS, /@keyframes/);
});

test('cloud-bruecke.js: ?kunde= legt eine Rechnung für den Kunden an und verschwindet aus der Adresse', () => {
  assert.match(BRUECKE, /searchParams\.get\('kunde'\)/);
  assert.match(BRUECKE, /url\.searchParams\.delete\('kunde'\)/);
  assert.match(BRUECKE, /import\(`\/js\/store\.js\?v=\$\{version\}`\)/);
  assert.match(BRUECKE, /rechnungFuerKunde\(store, kundeId, \{\s*neueRechnung: newInvoice, leererKunde: emptyCustomer, istLeer: istLeererEntwurf, angebote: angebotIds\(aktuellesRegister\(\)\),\s*\}\)/);
  assert.doesNotMatch(BRUECKE, /[–—]/);
});

// ---------- Logik ----------
const zeileApi = (id, data, version = 1) => ({ clientId: id, data: { id, ...data }, version, updatedAt: '2026-12-01T08:00:00.000Z' });

test('leererKunde entspricht emptyCustomer der Gratis-App', () => {
  assert.deepEqual(leererKunde(), emptyCustomer());
});

test('ROUTEN', () => {
  assert.equal(ROUTEN.kunde('a b'), '/api/kunden/a%20b');
  assert.equal(ROUTEN.rechnungSchreiben('k-1'), '/?kunde=k-1');
  assert.equal(ROUTEN.importieren, '/konto/kunden-import.html');
  assert.ok(ID_MUSTER.test('3f2b9c4e-1a2b-4c3d-8e9f-0a1b2c3d4e5f'));
});

test('mapKunden: sortiert nach Namen, normalisiert, ungültige IDs weg, unbekannte Felder bleiben', () => {
  const liste = mapKunden({
    kunden: [
      zeileApi('b', { name: 'Zahnarzt Öz', city: 'Köln', extra: 1 }),
      zeileApi('a', { name: 'Ärztehaus', country: 'at' }),
      { clientId: 'x/y', data: {} },
      null,
    ],
  });
  assert.deepEqual(liste.map((k) => k.id), ['a', 'b']);
  assert.equal(liste[0].data.country, 'AT');
  assert.equal(liste[1].data.extra, 1);
  assert.equal(liste[1].data.street, '');
  assert.equal(liste[1].version, 1);
  assert.deepEqual(mapKunden(null), []);
  assert.equal(normalisiereKunde(null, 'q').id, 'q');
});

test('Suche: ohne Akzente, mehrere Wörter, Ort, E-Mail und PLZ', () => {
  const liste = mapKunden({ kunden: [
    zeileApi('a', { name: 'Bäckerei Sonnenschein', city: 'Köln', zip: '50667', email: 'info@baeckerei.de' }),
    zeileApi('b', { name: 'Studio Nord', city: 'Kiel', zip: '24103' }),
    zeileApi('c', { name: 'Straßenbau Meyer', city: 'Hamburg' }),
  ] });
  assert.equal(filtereKunden(liste, '').length, 3);
  assert.deepEqual(filtereKunden(liste, 'koln').map((k) => k.id), ['a']);
  assert.deepEqual(filtereKunden(liste, 'BAECKEREI').map((k) => k.id), ['a']);
  assert.deepEqual(filtereKunden(liste, 'nord kiel').map((k) => k.id), ['b']);
  assert.deepEqual(filtereKunden(liste, '241').map((k) => k.id), ['b']);
  assert.deepEqual(filtereKunden(liste, 'strassenbau').map((k) => k.id), ['c']);
  assert.deepEqual(filtereKunden(liste, 'nord hamburg'), []);
  assert.equal(suchform(' Ärger '), 'arger');
});

test('Anzeige: Initialen, Ortszeile, Anzahl', () => {
  assert.equal(initialen('Studio Nord'), 'SN');
  assert.equal(initialen('Kanzlei Weber & Partner'), 'KP');
  assert.equal(initialen('Öz'), 'Ö');
  assert.equal(initialen(''), '?');
  assert.equal(ortZeile({ zip: '50667', city: 'Köln', country: 'DE' }), '50667 Köln');
  assert.equal(ortZeile({ zip: '1010', city: 'Wien', country: 'AT' }, () => 'Österreich'), '1010 Wien, Österreich');
  assert.equal(ortZeile({ zip: '', city: '', country: 'DE' }), '');
  assert.equal(unterzeile({ zip: '50667', city: 'Köln', country: 'DE', email: ' info@b.de ' }), '50667 Köln · info@b.de');
  assert.equal(unterzeile({ zip: '', city: '', country: 'DE', email: 'info@b.de' }), 'info@b.de');
  assert.equal(unterzeile({ zip: '24103', city: 'Kiel', country: 'DE', email: '' }), '24103 Kiel');
  assert.equal(anzahlText(1), '1 Kunde');
  assert.equal(anzahlText(6), '6 Kunden');
  assert.equal(anzahlText(6, 2), '2 von 6 Kunden');
});

test('pruefeKunde: nur der Name ist Pflicht, Adresse wird vollständig geprüft, sobald etwas drinsteht', () => {
  assert.deepEqual(pruefeKunde({ name: 'Studio Nord' }), {});
  assert.match(pruefeKunde({ name: '  ' }).name, /Namen oder die Firma/);
  assert.ok(pruefeKunde({ name: 'x' }).name);
  const halb = pruefeKunde({ name: 'Studio Nord', street: 'Hafenweg 8' });
  assert.ok(halb.zip && halb.city);
  assert.ok(pruefeKunde({ name: 'Studio Nord', street: 'Hafenweg 8', zip: '123', city: 'Kiel' }).zip);
  assert.deepEqual(pruefeKunde({ name: 'Studio Nord', street: 'Hafenweg 8', zip: '24103', city: 'Kiel' }), {});
  // Ausland: andere PLZ-Regeln
  assert.deepEqual(pruefeKunde({ name: 'Atelier Huber', street: 'Gasse 4', zip: '1070', city: 'Wien', country: 'AT' }), {});
  assert.match(pruefeKunde({ name: 'Studio Nord', email: 'kein-at' }).email, /ungültig/);
  assert.ok(pruefeKunde({ name: 'Studio Nord', vatId: 'DE123' }).vatId);
  assert.deepEqual(pruefeKunde({ name: 'Studio Nord', vatId: 'de 136 695 976' }), {});
  assert.match(pruefeKunde({ name: 'Stadt Musterstadt', isPublic: true }).reference, /Leitweg-ID/);
  assert.ok(pruefeKunde({ name: 'Stadt Musterstadt', isPublic: true, reference: '04011000-1234512345-07' }).reference);
  assert.deepEqual(pruefeKunde({ name: 'Stadt Musterstadt', isPublic: true, reference: '04011000-1234512345-06' }), {});
  // Freie Käuferreferenz ohne Behörde: keine Prüfung
  assert.deepEqual(pruefeKunde({ name: 'Studio Nord', reference: 'Bestellung 4711' }), {});
  for (const m of Object.values(pruefeKunde({ name: '', email: 'x', vatId: 'X', isPublic: true }))) assert.doesNotMatch(m, /[–—]/);
});

test('saeubere und kundeZuBody: neu ohne Version, bestehend mit Version, unbekannte Felder bleiben', () => {
  assert.deepEqual(saeubere({ name: '  Studio   Nord ', vatId: 'de 136.695.976', country: '', zip: ' ab1 ' }), {
    name: 'Studio Nord', street: '', zip: 'AB1', city: '', country: 'DE', email: '', phone: '', vatId: 'DE136695976', reference: '', isPublic: false,
  });
  const neu = kundeZuBody({ name: 'Studio Nord' }, { id: 'n1' });
  assert.deepEqual(Object.keys(neu), ['data']);
  assert.equal(neu.data.id, 'n1');
  assert.deepEqual(Object.keys(neu.data).sort(), Object.keys(emptyCustomer()).sort());
  const alt = { data: { ...leererKunde(), id: 'a1', name: 'Alt', extra: 'bleibt' }, version: 4 };
  const body = kundeZuBody({ name: 'Neu', city: 'Kiel' }, { id: 'a1', alt });
  assert.equal(body.version, 4);
  assert.equal(body.data.extra, 'bleibt');
  assert.equal(body.data.name, 'Neu');
  assert.equal(body.data.id, 'a1');
  assert.ok(ID_MUSTER.test(neueId()));
  assert.equal(neueId({ randomUUID: () => 'fest' }), 'fest');
});

test('Grenze und Fehlertexte: ruhig, Link auf die Preise, nichts geht verloren', () => {
  const g = grenzeHinweis({ status: 402, daten: { grenze: 200, upgradeUrl: '/konto/abo.html?plan=plus' } });
  assert.match(g.text, /200 Kunden/);
  assert.match(g.text, /bleiben/);
  assert.equal(g.url, '/konto/abo.html?plan=plus');
  assert.equal(grenzeHinweis({ status: 402, daten: { upgradeUrl: 'javascript:alert(1)' } }).url, '/konto/abo.html');
  assert.equal(grenzeHinweis({ status: 402, daten: { upgradeUrl: '//evil.example/x' } }).url, '/konto/abo.html');
  assert.equal(grenzeHinweis({ status: 400 }), null);
  assert.match(fehlerText({ status: 0 }), /Verbindung/);
  assert.match(fehlerText({ status: 409 }), /geändert/);
  assert.match(fehlerText({ status: 500, message: 'intern' }), /nicht geklappt/);
  assert.equal(fehlerText({ status: 400, message: 'Die ID ist ungültig.' }), 'Die ID ist ungültig.');
});

test('rechnungFuerKunde: neue Rechnung mit Kunde, leerer Entwurf wird wiederverwendet', () => {
  const kunde = { ...leererKunde(), id: 'k1', name: 'Studio Nord', city: 'Kiel' };
  let n = 0;
  const neueRechnung = (s) => ({ id: `r${++n}`, number: `RE-${s.invoices.length + 1}`, kind: 'invoice', status: 'entwurf', customer: leererKunde(), items: [] });
  const voll = { id: 'alt', kind: 'invoice', status: 'erstellt', customer: { name: 'X' } };
  const store = { settings: {}, customers: [kunde], invoices: [voll], currentId: 'alt' };
  const s1 = rechnungFuerKunde(store, 'k1', { neueRechnung, istLeer: (i) => i.status === 'entwurf' && !i.customer?.name });
  assert.equal(s1.invoices.length, 2);
  assert.equal(s1.currentId, 'r1');
  assert.equal(s1.invoices[1].customer.name, 'Studio Nord');
  assert.equal(s1.invoices[1].customer.id, 'k1');
  assert.equal(store.invoices.length, 1, 'Eingang unverändert');
  // Leerer Entwurf vorhanden: kein weiterer
  const leer = { id: 'leer', kind: 'invoice', status: 'entwurf', customer: leererKunde(), items: [] };
  const s2 = rechnungFuerKunde({ ...store, invoices: [voll, leer] }, 'k1', { neueRechnung, istLeer: (i) => i.status === 'entwurf' && !i.customer?.name });
  assert.equal(s2.invoices.length, 2);
  assert.equal(s2.currentId, 'leer');
  assert.equal(s2.invoices[1].customer.name, 'Studio Nord');
  // Leerer Entwurf ist ein Angebot (frisch über ?neu=angebot): bleibt Angebot, neue Rechnung daneben
  const s3 = rechnungFuerKunde({ ...store, invoices: [voll, leer] }, 'k1', {
    neueRechnung, istLeer: (i) => i.status === 'entwurf' && !i.customer?.name, angebote: new Set(['leer']),
  });
  assert.equal(s3.invoices.length, 3);
  assert.equal(s3.invoices[1], leer, 'Angebot unverändert');
  assert.equal(s3.currentId, s3.invoices[2].id);
  assert.equal(s3.invoices[2].customer.name, 'Studio Nord');
  // Unbekannter Kunde oder ungültige ID: nichts tun
  assert.equal(rechnungFuerKunde(store, 'fehlt', { neueRechnung }), null);
  assert.equal(rechnungFuerKunde(store, '../x', { neueRechnung }), null);
  assert.equal(rechnungFuerKunde(null, 'k1', { neueRechnung }), null);
});

// ---------- Löschen: Rückfrage schließt, Hinweis ohne „null“ ----------
// Kleines Ersatz-DOM: append/replaceChildren machen aus null wie der Browser den Text „null“.
function ersatzDom() {
  const knoten = new Map();
  const neu = (tag) => {
    const e = {
      tagName: tag.toUpperCase(), kinder: [], attribute: {}, className: '', _text: '', offsetWidth: 0,
      classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, remove() {},
      setAttribute(k, v) { this.attribute[k] = String(v); if (k === 'id') knoten.set(String(v), this); },
      append(...k) { for (const x of k) this.kinder.push(typeof x === 'object' && x ? x : { _text: String(x), kinder: [] }); },
      replaceChildren(...k) { this.kinder = []; this.append(...k); },
      set textContent(v) { this._text = String(v); this.kinder = []; },
      get textContent() { return this._text + this.kinder.map((x) => (x.kinder ? x.textContent ?? x._text : '')).join(''); },
    };
    return e;
  };
  return {
    document: {
      createElement: neu, createElementNS: (ns, tag) => neu(tag), getElementById: (id) => knoten.get(id) ?? null, body: neu('body'),
      readyState: 'complete', querySelectorAll: () => [], addEventListener() {},
    },
  };
}

test('Meldung ohne Link: Text bleibt „Kunde gelöscht.“ ohne angehängtes „null“', async (t) => {
  const dom = ersatzDom();
  const altDoc = globalThis.document;
  const altListener = globalThis.addEventListener;
  globalThis.document = dom.document;
  globalThis.addEventListener ??= () => {};
  t.mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const { meldung } = await import('../../konto/js/angebote-ui.js');
    meldung('Kunde gelöscht.');
    // Toast aus zustaende.js: Bereich (aria-live) > Karte mit Text und Schließen-Knopf
    const m = dom.document.body.kinder.at(-1);
    assert.equal(m.attribute.id, 'k-toast');
    assert.equal(m.textContent, 'Kunde gelöscht.');
    assert.equal(m.kinder[0].kinder.length, 2);
    meldung('Gespeichert.', { href: '/x', text: 'Rechnung schreiben' });
    assert.equal(m.textContent, 'Gespeichert.Rechnung schreiben');
    for (const [t, l] of [['A', null], ['B', undefined]]) {
      meldung(t, l);
      assert.doesNotMatch(m.textContent, /null|undefined/);
    }
  } finally {
    globalThis.document = altDoc;
    globalThis.addEventListener = altListener;
  }
});

test('Rückfrage-Dialog: geschlossen unsichtbar, obwohl --klein display: flex setzt', () => {
  const css = lies(join(KONTO, 'css', 'angebote.css'));
  assert.match(css, /\.an-dialog--klein\s*\{[^}]*display:\s*flex/);
  assert.match(css, /\.an-dialog:not\(\[open\]\)\s*\{\s*display:\s*none;?\s*\}/);
});

test('kunden.js: Löschen schließt Bearbeiten erst nach Erfolg, Hinweis nur „Kunde gelöscht.“, Fokus zurück', () => {
  const fn = JS.slice(JS.indexOf('async function loeschen'), JS.indexOf('// ---------- Anlegen und Bearbeiten'));
  const del = fn.indexOf("api('DELETE'");
  const schliessen = fn.lastIndexOf("$('bearbeiten').close()");
  assert.ok(del > 0 && schliessen > del, 'Bearbeiten erst nach dem DELETE schließen');
  assert.match(fn, /meldung\('Kunde gelöscht\.'\);/);
  assert.match(fn, /fokusNachLoeschen\(/);
  assert.doesNotMatch(fn, /meldung\('Kunde gelöscht\.',/);
});
