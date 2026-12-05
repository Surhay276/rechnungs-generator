// Seite „Rechnungen“ im Konto (konto/rechnungen.html): statische Prüfungen wie archiv-oberflaeche.test.js
// und Tests der reinen Hilfsfunktionen in konto/js/rechnungen-logik.js (Cent, Datum, Filter, Mapping).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';

const KONTO = join(REPO_ROOT, 'konto');
const WEB = join(REPO_ROOT, 'web');
const lies = (pfad) => readFileSync(pfad, 'utf8');
const HTML = lies(join(KONTO, 'rechnungen.html'));
const JS = ['rechnungen.js', 'rechnungen-logik.js', 'rechnungen-dialoge.js', 'rechnungen-tipp.js', 'rechnungen-mahnung.js', 'mahnung-logik.js'];
const jsText = (name) => lies(join(KONTO, 'js', name));

const cspMeta = (html) => html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/i)?.[1] ?? null;

function sichtbareTexte(html) {
  const ohne = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const attribute = [...ohne.matchAll(/\b(?:alt|title|aria-label|placeholder|content|data-tip)="([^"]*)"/gi)].map((m) => m[1]);
  return [ohne.replace(/<[^>]*>/g, ' '), ...attribute].join('\n');
}

function dateiZu(url) {
  const pfad = url.split(/[?#]/)[0];
  if (pfad.startsWith('/konto/')) return join(KONTO, pfad.slice('/konto/'.length));
  return join(WEB, pfad.replace(/^\//, ''));
}

// ---------- statisch ----------
test('rechnungen.html: CSP-Meta identisch zu web/index.html und konto/archiv.html', () => {
  const soll = cspMeta(lies(join(WEB, 'index.html')));
  assert.ok(soll);
  assert.equal(cspMeta(HTML), soll);
  assert.equal(cspMeta(lies(join(KONTO, 'archiv.html'))), soll);
});

test('rechnungen.html: Grundgerüst, Modul-Skripte (Firmenwahl, Seite, Navigation), keine Inline-Skripte, Handler oder Styles', () => {
  assert.match(HTML, /<html lang="de">/);
  assert.match(HTML, /<meta name="robots" content="noindex">/);
  assert.match(HTML, /<title>Rechnungen · Saldwell<\/title>/);
  const skripte = [...HTML.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter((m) => !/\/konto\/js\/(?:thema|sprache)\.js/.test(m[1])) /* Thema: klassisches Skript vor den Stylesheets */;
  assert.deepEqual(skripte.map((m) => m[1].match(/\ssrc="([^"]+)"/)?.[1]), ['/konto/js/ikonen.js', '/konto/js/firmenwahl.js', '/konto/js/rechnungen.js', '/konto/js/navigation.js', '/konto/js/dialog-fokus.js']);
  for (const m of skripte) {
    assert.match(m[1], /type="module"/);
    assert.equal(m[2].trim(), '');
  }
  assert.ok(HTML.indexOf('firmenwahl.js') < HTML.indexOf('</head>'), 'firmenwahl.js im head');
  assert.equal(HTML.match(/<[a-z][^>]*\son[a-z]+\s*=/i), null);
  assert.doesNotMatch(HTML, /javascript:/i);
  assert.doesNotMatch(HTML, /\sstyle="/i, 'keine Inline-Styles');
});

test('rechnungen.html: Verweise und Imports existieren, gleiche Stile wie die anderen Konto-Seiten', () => {
  const verweise = [
    ...[...HTML.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/gi)].map((m) => m[1]),
    ...[...HTML.matchAll(/<link\b[^>]*\srel="(?:stylesheet|preload)"[^>]*\shref="([^"]+)"/gi)].map((m) => m[1]),
  ];
  for (const soll of ['/konto/css/konto.css', '/konto/css/rechnungen.css', '/fonts/inter-var.woff2']) assert.ok(verweise.includes(soll), soll);
  for (const url of verweise) {
    assert.doesNotMatch(url, /^(?:https?:)?\/\//);
    assert.ok(existsSync(dateiZu(url)), `${url} fehlt`);
  }
  for (const name of JS) {
    for (const m of jsText(name).matchAll(/\bfrom\s+['"](\.[^'"]+)['"]/g)) {
      assert.ok(existsSync(join(KONTO, 'js', m[1])), `${name}: Import ${m[1]} fehlt`);
    }
  }
});

test('alle Element-IDs aus den Skripten gibt es im HTML (und jede nur einmal)', () => {
  const idsImHtml = [...HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(idsImHtml).size, idsImHtml.length, 'doppelte IDs im HTML');
  const html = new Set(idsImHtml);
  for (const name of ['rechnungen.js', 'rechnungen-dialoge.js', 'rechnungen-mahnung.js']) {
    const js = jsText(name);
    const feste = [...js.matchAll(/\$\('([a-z0-9-]+)'\)/g)].map((m) => m[1]);
    assert.ok(feste.length > 10, `${name}: keine IDs gefunden`);
    for (const id of feste) assert.ok(html.has(id), `${name}: #${id} fehlt im HTML`);
  }
  // zusammengesetzte IDs: Plan-Hinweise und Filterzahlen
  for (const praefix of ['frage', 'mahnung']) {
    for (const teil of ['plan', 'plan-text', 'plan-link', 'fehler']) assert.ok(html.has(`${praefix}-${teil}`), `${praefix}-${teil}`);
  }
  assert.ok(html.has('zahlung-fehler'));
  for (const f of ['alle', 'offen', 'ueberfaellig', 'bezahlt']) {
    assert.ok(html.has(`zahl-${f}`), `zahl-${f}`);
    assert.match(HTML, new RegExp(`name="filter" value="${f}"`));
  }
  // Senden ist eine eigene Seite (konto/senden.html): hier kein Sende-Dialog mehr
  assert.doesNotMatch(HTML, /id="dlg-senden"|name="anhang"/);
});

test('Dialoge sind native <dialog>, Meldungen mit aria-live, Leer-Zustand mit Link zum Editor', () => {
  for (const id of ['dlg-zahlung', 'dlg-frage', 'dlg-verlauf', 'dlg-mahnung']) assert.match(HTML, new RegExp(`<dialog\\b[^>]*id="${id}"`));
  // Kurze Meldungen als Toast aus zustaende.js (aria-live-Bereich, einmal je Seite)
  assert.match(jsText('rechnungen.js'), /const melde = \(textInhalt, art\) => zeigeToast\(textInhalt, \{ art \}\)/);
  assert.match(jsText('zustaende.js'), /setAttribute\('aria-live', 'polite'\)/);
  // Leerzustand nach gemeinsamem Muster: Icon, ein Satz, ein Knopf zum Editor
  assert.match(HTML, /<div class="k-leer" id="liste-leer" hidden>[\s\S]*?class="k-leer-titel">Noch keine Rechnung<[\s\S]*?<a class="k-knopf k-knopf--klein" href="\/\?neu=rechnung" data-schreibt>Neue Rechnung schreiben<\/a>/);
  // Kein Treffer bei Filter oder Suche: ein Knopf setzt alles zurück
  assert.match(HTML, /<div class="k-leer" id="liste-keine" hidden>[\s\S]*?id="filter-zuruecksetzen">Alle zeigen<\/button>/);
  // Info-Knopf: Lucide-Symbol „info“ aus ikonen.js (Kreis mit i)
  assert.match(HTML, /class="r-info" aria-label="Info: Pauschale" data-tip="[^"]+"><span class="k-ikon-platz" data-ikon="info"><\/span>/);
  assert.match(jsText('rechnungen-tipp.js'), /return ikon\('info'\)/);
});

test('Skripte: Anmeldung, API über api.js, Berliner Zeit', () => {
  const haupt = jsText('rechnungen.js');
  assert.match(haupt, /import \{ zurAnmeldung as geheZurAnmeldung \} from '\.\/anmelde-weg\.js'/, 'Rücksprung mit Query über anmelde-weg.js');
  for (const name of ['rechnungen.js', 'rechnungen-dialoge.js', 'rechnungen-mahnung.js']) {
    assert.match(jsText(name), /import \{ api \} from '\.\/api\.js'/, `${name}: schreibt nicht über api.js`);
    assert.doesNotMatch(jsText(name), /\bfetch\(/, `${name}: fetch direkt statt api.js`);
    assert.doesNotMatch(jsText(name), /'\/api\//, `${name}: API-Pfade gehören in rechnungen-logik.js`);
  }
  assert.match(jsText('rechnungen-logik.js'), /timeZone: 'Europe\/Berlin'/);
});

test('keine Gedankenstriche in sichtbaren Texten und Meldungen', () => {
  assert.doesNotMatch(sichtbareTexte(HTML), /[–—]/);
  for (const name of JS) {
    const strings = [...jsText(name).matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]);
    for (const s of strings) assert.doesNotMatch(s, /[–—]/, `${name}: Gedankenstrich in "${s}"`);
  }
  assert.doesNotMatch(lies(join(KONTO, 'css', 'rechnungen.css')), /content:\s*"[^"]*[–—]/);
});

test('kein innerHTML, outerHTML, insertAdjacentHTML oder document.write', () => {
  for (const name of JS) {
    assert.doesNotMatch(jsText(name), /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write/, name);
  }
});

test('Logik-Modul ist frei von DOM und Gleitkomma-Rechnung mit Geld', () => {
  const js = jsText('rechnungen-logik.js');
  assert.doesNotMatch(js, /\bdocument\b|\bwindow\b|\blocalStorage\b/);
  assert.doesNotMatch(js, /parseFloat|toFixed/);
  const mahn = jsText('mahnung-logik.js');
  assert.doesNotMatch(mahn, /\bdocument\b|\bwindow\b|\blocalStorage\b/);
  assert.doesNotMatch(mahn, /parseFloat|toFixed/);
});

// ---------- Logik ----------
const L = await import('../../konto/js/rechnungen-logik.js');

test('centAusText: deutsche Eingaben ohne Gleitkomma', () => {
  const faelle = {
    '1.234,56': 123456, '1234,56': 123456, '1234,5': 123450, '1234': 123400, '1.234': 123400,
    '12.50': 1250, '12.5': 1250, '0,01': 1, ',99': 99, '1.234.567,89': 123456789, ' 99 € ': 9900,
    '1 234,56': 123456, '1 234,56': 123456, '0': 0, '007,10': 710, '+5': 500, '19,99 EUR': 1999,
    '999999999999,99': 99999999999999,
  };
  for (const [ein, soll] of Object.entries(faelle)) assert.equal(L.centAusText(ein), soll, ein);
  for (const kaputt of ['', '-5', 'abc', '1,2,3', '1,234', '12.3456', '1.23.4', '12,', '1e5', '0x10', '1.2345,00', '1234567890123', null, undefined]) {
    // „12,“ zählt als 12 Euro: Komma ohne Cent ist eine übliche Eingabe
    if (kaputt === '12,') { assert.equal(L.centAusText(kaputt), 1200); continue; }
    assert.equal(L.centAusText(kaputt), null, String(kaputt));
  }
});

test('centAlsEingabe und geld', () => {
  assert.equal(L.centAlsEingabe(123456), '1.234,56');
  assert.equal(L.centAlsEingabe(5), '0,05');
  assert.equal(L.centAlsEingabe(0), '0,00');
  assert.equal(L.centAlsEingabe(123456789), '1.234.567,89');
  assert.equal(L.centAlsEingabe(-150), '-1,50');
  for (const c of [0, 1, 99, 100, 123456, 99999999]) assert.equal(L.centAusText(L.centAlsEingabe(c)), c);
  assert.equal(L.geld(123456).replace(/\s/g, ' '), '1.234,56 €');
  assert.equal(L.geld(100, 'USD').replace(/\s/g, ' '), '1,00 $');
  assert.equal(L.summenText([]).replace(/\s/g, ' '), '0,00 €');
  assert.equal(L.summenText([{ waehrung: 'EUR', cent: 100 }, { waehrung: 'CHF', cent: 250 }]).replace(/\s/g, ' '), '1,00 € · 2,50 CHF');
});

test('Datum: Berliner Kalendertag, Anzeige TT.MM.JJJJ', () => {
  assert.equal(L.heuteBerlin(new Date('2026-12-31T23:30:00Z')), '2027-01-01');
  assert.equal(L.heuteBerlin(new Date('2026-06-30T22:30:00Z')), '2026-07-01');
  assert.equal(L.datumText('2026-12-04'), '04.12.2026');
  assert.equal(L.datumText('2026-11-30T23:30:00Z'), '01.12.2026');
  assert.equal(L.datumText(''), '');
  assert.equal(L.datumText('kaputt'), '');
  assert.ok(L.istTag('2026-02-28'));
  assert.ok(!L.istTag('2026-02-30'));
  assert.ok(!L.istTag('04.12.2026'));
});

const API_RECHNUNG = {
  clientId: 'c/1', number: 'RE-2026-0042', customerName: 'Bäckerei Hoffmann', issueDate: '2026-11-02', dueDate: '2026-11-16',
  totalGrossCents: 119000, paidCents: 19000, offenCents: 100000, currency: 'EUR', zahlstatus: 'ueberfaellig', tageUeberfaellig: 18,
  erinnerungen: { anzahl: 2, letzte: '2026-11-30', pausiert: false, naechste: '2026-12-07' }, sentAt: '2026-11-02T09:14:00.000Z',
};

test('mapZahlstatus: Felder der API auf feste Namen, Summen je Währung', () => {
  const d = L.mapZahlstatus({ rechnungen: [API_RECHNUNG, { clientId: 'x', zahlstatus: 'quatsch', totalGrossCents: '500' }], summen: { offen: { EUR: 100000, USD: 0 }, ueberfaellig: { EUR: '100000' } } });
  assert.deepEqual(d.rechnungen[0], {
    clientId: 'c/1', art: 'invoice', nummer: 'RE-2026-0042', kunde: 'Bäckerei Hoffmann', datum: '2026-11-02', faellig: '2026-11-16',
    bruttoCent: 119000, bezahltCent: 19000, offenCent: 100000, waehrung: 'EUR', status: 'ueberfaellig', tageUeberfaellig: 18,
    erinnerungen: { anzahl: 2, letzte: '2026-11-30', naechste: '2026-12-07', pausiert: false }, versendetAm: '2026-11-02T09:14:00.000Z',
    mahnstufe: 0, mahnungPausiert: false,
  });
  const zweite = d.rechnungen[1];
  assert.equal(zweite.status, 'keiner');
  assert.equal(zweite.bruttoCent, 500);
  assert.equal(zweite.offenCent, 500, 'ohne offenCents: brutto minus bezahlt');
  assert.equal(zweite.waehrung, 'EUR');
  assert.deepEqual(d.summen.offen, [{ waehrung: 'EUR', cent: 100000 }]);
  assert.deepEqual(d.summen.ueberfaellig, [{ waehrung: 'EUR', cent: 100000 }]);
  assert.deepEqual(L.mapZahlstatus(null), { rechnungen: [], summen: { offen: [], ueberfaellig: [] } });
});

test('Filter, Suche, Sortierung und Zählung', () => {
  const r = (nummer, kunde, status, datum, tage = 0) => L.mapRechnung({ number: nummer, customerName: kunde, zahlstatus: status, issueDate: datum, tageUeberfaellig: tage, totalGrossCents: 100 });
  const liste = [
    r('RE-1', 'Café Müller', 'bezahlt', '2026-10-01'),
    r('RE-2', 'Studio Nord', 'offen', '2026-11-20'),
    r('RE-3', 'Kaya GmbH', 'teilweise', '2026-11-25'),
    r('RE-4', 'Bäckerei', 'ueberfaellig', '2026-11-01', 5),
    r('RE-5', 'Grünfeld', 'ueberfaellig', '2026-10-15', 20),
    r('RE-6', 'Storno', 'keiner', '2026-11-30'),
  ];
  assert.deepEqual(L.zaehle(liste), { alle: 6, offen: 4, ueberfaellig: 2, bezahlt: 1 });
  assert.deepEqual(L.filtere(liste, 'alle', '').map((x) => x.nummer), ['RE-5', 'RE-4', 'RE-6', 'RE-3', 'RE-2', 'RE-1']);
  assert.deepEqual(L.filtere(liste, 'offen', '').map((x) => x.nummer), ['RE-5', 'RE-4', 'RE-3', 'RE-2']);
  assert.deepEqual(L.filtere(liste, 'ueberfaellig', '').map((x) => x.nummer), ['RE-5', 'RE-4']);
  assert.deepEqual(L.filtere(liste, 'bezahlt', '').map((x) => x.nummer), ['RE-1']);
  assert.deepEqual(L.filtere(liste, 'alle', 'cafe').map((x) => x.nummer), ['RE-1'], 'ohne Akzente');
  assert.deepEqual(L.filtere(liste, 'alle', 'GRUNFELD').map((x) => x.nummer), ['RE-5']);
  assert.deepEqual(L.filtere(liste, 'alle', 're-3').map((x) => x.nummer), ['RE-3']);
  assert.deepEqual(L.filtere(liste, 'offen', 'kaya re-3').map((x) => x.nummer), ['RE-3']);
  assert.deepEqual(L.filtere(liste, 'bezahlt', 'kaya').map((x) => x.nummer), []);
});

test('Texte: Status-Chip, Versand, Erinnerungen', () => {
  const basis = L.mapRechnung(API_RECHNUNG);
  assert.equal(L.statusText(basis), '18 Tage überfällig');
  assert.equal(L.statusText({ ...basis, tageUeberfaellig: 1 }), '1 Tag überfällig');
  assert.equal(L.statusText({ ...basis, tageUeberfaellig: 0 }), 'Überfällig');
  assert.equal(L.statusText({ ...basis, status: 'teilweise' }), 'Teilweise bezahlt');
  assert.equal(L.statusText({ ...basis, status: 'bezahlt' }), 'Bezahlt');
  assert.equal(L.statusText({ ...basis, status: 'offen' }), 'Offen');
  assert.equal(L.versandText(basis), 'Versendet am 02.11.2026');
  assert.equal(L.versandText({ ...basis, versendetAm: '' }), 'Noch nicht versendet');
  assert.equal(L.erinnerungText(basis), '2 Erinnerungen, nächste am 07.12.2026');
  const e = (over, status = 'offen') => L.erinnerungText({ ...basis, status, erinnerungen: { ...basis.erinnerungen, ...over } });
  assert.equal(e({ anzahl: 0 }), 'Nächste Erinnerung am 07.12.2026');
  assert.equal(e({ anzahl: 1, pausiert: true }), '1 Erinnerung, Erinnerungen pausiert');
  assert.equal(e({ anzahl: 0, naechste: '' }), '');
  assert.equal(e({ anzahl: 1 }, 'bezahlt'), '1 Erinnerung');
  assert.equal(L.anzahlText(1), '1 Rechnung');
  assert.equal(L.anzahlText(3), '3 Rechnungen');
  assert.ok(L.hatOffenes(basis));
  assert.ok(!L.hatOffenes({ ...basis, status: 'bezahlt', offenCent: 0 }));
});

test('Storniert: neutraler Status, nicht in Offen und Überfällig, keine Zahlung, keine Erinnerung', () => {
  const s = L.mapRechnung({ ...API_RECHNUNG, zahlstatus: 'storniert', offenCents: 0, tageUeberfaellig: 0, erinnerungen: { anzahl: 1, naechste: null } });
  assert.equal(s.status, 'storniert');
  assert.equal(L.statusText(s), 'Storniert');
  assert.ok(!L.passtFilter(s, 'offen'));
  assert.ok(!L.passtFilter(s, 'ueberfaellig'));
  assert.ok(!L.passtFilter(s, 'bezahlt'));
  assert.ok(L.passtFilter(s, 'alle'));
  assert.ok(!L.hatOffenes(s));
  // auch wenn offenCent (z. B. von einer alten Antwort) noch gesetzt wäre
  assert.ok(!L.hatOffenes({ ...s, offenCent: 100 }));
  assert.equal(L.erinnerungText({ ...s, erinnerungen: { ...s.erinnerungen, naechste: '2026-12-07' } }), '1 Erinnerung');
});

test('Mapping Einstellungen, Ampel, Vorlage, Verlauf, Zahlungen und Anfragekörper', () => {
  const e = L.mapEinstellungen({ erinnerungen: { aktiv: 1, tageNachFaelligkeit: 500, abstandTage: '5', maxAnzahl: 0, kopieAnMich: true }, funktionen: { erinnerungen: false } });
  assert.deepEqual(e, { aktiv: true, tageNachFaelligkeit: 90, abstandTage: 5, maxAnzahl: 1, kopieAnMich: true, funktionen: { versand: true, zahlstatus: true, erinnerungen: false } });
  assert.equal(L.mapEinstellungen({}).tageNachFaelligkeit, 7);
  assert.deepEqual(L.einstellungenKoerper({ aktiv: true, tageNachFaelligkeit: 3, abstandTage: 7, maxAnzahl: 2, kopieAnMich: false }),
    { erinnerungen: { aktiv: true, tageNachFaelligkeit: 3, abstandTage: 7, maxAnzahl: 2, kopieAnMich: false } });

  const a = L.mapAmpel({ stufe: 'gelb', titel: 'Zwei Hinweise', punkte: [
    { stufe: 'gelb', feld: 'a', titel: 'A', erklaerung: 'x', regel: null },
    { stufe: 'rot', feld: 'b', titel: 'B', erklaerung: 'y', regel: 'BR-DE-1' },
  ] });
  assert.equal(a.stufe, 'gelb');
  assert.deepEqual(a.punkte.map((p) => p.titel), ['B', 'A'], 'rot zuerst');
  assert.equal(a.punkte[1].regel, '');
  assert.equal(L.mapAmpel({ punkte: [{ stufe: 'rot' }] }).stufe, 'rot');
  assert.equal(L.mapAmpel({}).stufe, 'gruen');
  assert.equal(L.mapAmpel({ stufe: 'gruen' }).titel, 'Alles bereit zum Senden');
  assert.equal(L.ampelAusFehler({ code: 'ampel_rot', ampel: { stufe: 'rot', punkte: [{ stufe: 'rot', titel: 'X' }] } }).punkte[0].titel, 'X');
  assert.equal(L.ampelAusFehler({ code: 'ampel_rot', stufe: 'rot', titel: 'T', punkte: [] }).titel, 'T');
  assert.equal(L.ampelAusFehler(null).stufe, 'rot');

  assert.deepEqual(L.mapVorlage({ an: 'a@b.de', betreff: 'B', nachricht: 'N' }), { an: 'a@b.de', betreff: 'B', nachricht: 'N' });
  assert.deepEqual(L.versandKoerper({ an: ' a@b.de ', kopieAnMich: 1, betreff: ' B ', nachricht: 'N', anhang: 'zip' }),
    { an: 'a@b.de', kopieAnMich: true, betreff: 'B', nachricht: 'N', anhang: 'pdf' });
  assert.equal(L.versandKoerper({ anhang: 'beide' }).anhang, 'beide');

  const v = L.mapVerlauf({ verlauf: [
    { id: '1', kind: 'rechnung', recipient: 'a@b.de', subject: 'S', status: 'gesendet', createdAt: '2026-11-01T10:00:00Z', automatic: 0 },
    { id: '2', kind: 'erinnerung', recipient: 'a@b.de', subject: 'E', status: 'fehler', createdAt: '2026-11-20T10:00:00Z', automatic: 1 },
  ] });
  assert.deepEqual(v.map((x) => [x.id, x.art, x.ok, x.automatisch]), [['2', 'erinnerung', false, true], ['1', 'rechnung', true, false]]);

  assert.deepEqual(L.mapZahlungen({ zahlungen: [{ id: 'z', betragCent: 500, datum: '2026-12-01', notiz: null }] }), [{ id: 'z', cent: 500, datum: '2026-12-01', notiz: '' }]);
  assert.deepEqual(L.zahlungKoerper({ cent: 500, datum: '2026-12-01', notiz: '' }), { betragCent: 500, datum: '2026-12-01' });
  assert.deepEqual(L.zahlungKoerper({ cent: 500, datum: '2026-12-01', notiz: 'Bar' }), { betragCent: 500, datum: '2026-12-01', notiz: 'Bar' });
  assert.deepEqual(L.bezahltKoerper('2026-12-01'), { datum: '2026-12-01' });
  assert.deepEqual(L.bezahltKoerper(''), {});
  assert.deepEqual(L.pausierenKoerper(1), { pausiert: true });
});

test('API-Pfade kodieren die clientId', () => {
  assert.equal(L.PFADE.zahlstatus, '/api/zahlstatus');
  assert.equal(L.PFADE.einstellungen, '/api/erinnerungen/einstellungen');
  assert.equal(L.PFADE.zahlungen('a/b'), '/api/zahlstatus/a%2Fb/zahlungen');
  assert.equal(L.PFADE.zahlung('a', 'z 1'), '/api/zahlstatus/a/zahlungen/z%201');
  assert.equal(L.PFADE.bezahlt('a'), '/api/zahlstatus/a/bezahlt');
  assert.equal(L.PFADE.pausieren('a'), '/api/zahlstatus/a/erinnerungen');
  assert.equal(L.PFADE.erinnerung('a'), '/api/zahlstatus/a/erinnerung');
  assert.equal(L.PFADE.ampel('a'), '/api/ampel/rechnung/a');
  assert.equal(L.PFADE.vorlage('a'), '/api/versand/vorlage/a');
  assert.equal(L.PFADE.versand('a'), '/api/versand/rechnung/a');
});

test('Fehler einordnen: 401, 402, 422 Ampel, 502 Mail, Netz', () => {
  const f = (status, code, message = '', daten = null) => ({ status, code, message, daten });
  assert.equal(L.fehlerArt(f(401, 'auth_required')), 'abgemeldet');
  assert.equal(L.fehlerArt(f(402, 'plan_required')), 'plan');
  assert.equal(L.fehlerArt(f(402, 'plan_limit')), 'plan');
  assert.equal(L.fehlerArt(f(422, 'ampel_rot')), 'ampel');
  assert.equal(L.fehlerArt(f(422, 'invalid')), 'sonst');
  assert.equal(L.fehlerArt(f(502, 'mail_failed')), 'mail');
  assert.equal(L.fehlerArt(f(0, 'network')), 'netz');
  assert.equal(L.fehlerText(f(409, 'not_finalized', 'Die Rechnung ist noch nicht abgeschlossen.')), 'Die Rechnung ist noch nicht abgeschlossen.');
  assert.match(L.fehlerText(f(500, 'x', 'intern')), /nicht geklappt/);
  assert.match(L.fehlerText(f(502, 'mail_failed')), /E-Mail/);
  assert.equal(L.upgradeUrl({ upgradeUrl: 'https://saldwell.de/preise?x=1' }), 'https://saldwell.de/preise?x=1');
  assert.equal(L.upgradeUrl({ upgradeUrl: 'javascript:alert(1)' }), L.UPGRADE_URL_STANDARD);
  assert.equal(L.upgradeUrl(null), L.UPGRADE_URL_STANDARD);
});

// ---------- Mahnungen (Phase G, Teil 6) ----------
const M = await import('../../konto/js/mahnung-logik.js');

test('Mahnungen: Dialog, Info zu § 288 BGB; Einstellungen nur noch unter Einstellungen', () => {
  // Erinnerungen und Mahnungen stellt man unter Einstellungen ein: auf der Liste keine eigene Karte mehr
  assert.doesNotMatch(HTML, /id="erinnerungen-karte"/);
  assert.doesNotMatch(HTML, /id="dlg-mahn-einst"|id="er-form"/);
  assert.match(HTML, /aria-label="Info: Verzugszinsen" data-tip="[^"]*§ 288 BGB[^"]*"/);
  assert.match(HTML, /id="mahnung-vorschau"[^>]*target="_blank" rel="noopener"/);
  const E = readFileSync(join(REPO_ROOT, 'konto', 'einstellungen.html'), 'utf8');
  for (const id of ['er-aktiv', 'er-rhythmus', 'er-kopie', 'me-aktiv', 'me-zinsen', 'me-pauschale', 'me-kopie', 'me-ziel', 'me-tage-1', 'me-tage-3', 'me-gebuehr-1', 'me-gebuehr-3']) {
    assert.match(E, new RegExp(`id="${id}"`), id);
  }
  assert.match(E, /aria-label="Info: Gebühr" data-tip="[^"]*echte Kosten[^"]*"/);
  assert.match(HTML, /id="verlauf-mahnungen"/);
});

test('Rolle accountant: schreibende Knöpfe tragen data-schreibt (statisch und dynamisch)', () => {
  for (const id of ['zahlung-knopf', 'frage-knopf', 'mahnung-knopf']) {
    assert.match(HTML, new RegExp(`id="${id}"[^>]*\\sdata-schreibt`), id);
  }
  assert.match(HTML, /class="[^"]*r-neu"[^>]*data-schreibt/, 'Neue Rechnung');
  const haupt = jsText('rechnungen.js');
  // Menüpunkte und Schnellknöpfe
  assert.match(haupt, /'data-schreibt': a\.schreibt/);
  assert.equal((haupt.match(/r-schnell', 'aria-label': .*'data-schreibt': true \}/g) ?? []).length, 1, 'nur Senden als Symbol-Knopf');
  // „Als bezahlt markieren“ ist im Menü entfallen: „Zahlung erfassen“ ist mit dem offenen Rest vorbelegt
  for (const t of ['Zahlung erfassen', 'Erinnerung senden', 'Mahnung senden']) {
    assert.match(haupt, new RegExp(`text: '${t}', los: [^}]*schreibt: true`), t);
  }
  assert.match(jsText('rechnungen-dialoge.js'), /'r-mini-knopf', 'data-schreibt': true/, 'Zahlung löschen');
  assert.match(haupt, /nurLesen\(ich\)/);
});

test('mapZahlstatus: Mahnstufe 0 bis 3 und Pause', () => {
  const r = (x) => L.mapRechnung({ ...API_RECHNUNG, ...x });
  assert.equal(r({ mahnstufe: 2 }).mahnstufe, 2);
  assert.equal(r({ mahnstufe: '1' }).mahnstufe, 1);
  assert.equal(r({ mahnstufe: 9 }).mahnstufe, 3);
  assert.equal(r({ mahnstufe: null }).mahnstufe, 0);
  assert.equal(r({ mahnungPausiert: true }).mahnungPausiert, true);
  assert.equal(r({ mahnungen: { pausiert: 1 } }).mahnungPausiert, true);
  assert.equal(L.mapVerlauf({ versand: [{ id: 'm', art: 'mahnung', zeit: '2026-12-01T10:00:00Z' }] })[0].art, 'mahnung');
});

test('nurLesen: rechte.schreiben, sonst Rolle der aktiven Firma', () => {
  assert.equal(L.nurLesen({ rechte: { schreiben: false } }), true);
  assert.equal(L.nurLesen({ rechte: { schreiben: true }, company: { role: 'accountant' } }), false);
  assert.equal(L.nurLesen({ company: { id: 'a', role: 'accountant' } }), true);
  assert.equal(L.nurLesen({ company: { id: 'a' }, firmen: [{ id: 'a', role: 'accountant' }] }), true);
  assert.equal(L.nurLesen({ company: { id: 'a' }, firmen: [{ id: 'a', role: 'member' }] }), false);
  assert.equal(L.nurLesen({ user: {} }), false);
  assert.equal(L.nurLesen(null), false);
});

test('Mahnung: Pfade, Texte, Satz in Basispunkten', () => {
  assert.equal(M.PFADE.einstellungen, '/api/mahnungen/einstellungen');
  assert.equal(M.PFADE.mahnung('a/b'), '/api/mahnungen/a%2Fb');
  assert.equal(M.PFADE.vorschau('a'), '/api/mahnungen/a/vorschau.pdf');
  assert.equal(M.PFADE.pdf('a', 'n 1'), '/api/mahnungen/a/n%201/pdf');
  assert.equal(M.PFADE.pause('a'), '/api/mahnungen/a/pause');
  assert.equal(M.stufeText(1), '1. Mahnung');
  assert.equal(M.stufeText(3), '3. Mahnung');
  assert.equal(M.stufeText(0), '');
  assert.equal(M.satzText(1052), '10,52 %');
  assert.equal(M.satzText(905), '9,05 %');
  assert.equal(M.satzText(0), '0,00 %');
  assert.equal(M.tagNach('2026-02-28'), '2026-03-01');
  assert.equal(M.tagNach('2028-02-28'), '2028-02-29', 'Schaltjahr');
  assert.equal(M.tagNach('2026-12-31'), '2027-01-01');
  assert.equal(M.tagNach('kaputt'), undefined);
});

test('mapMahnung: nächste Stufe mit Zinsen, Pauschale, Gebühr, Summe und Verlauf', () => {
  const d = M.mapMahnung({
    stufe: 1, pausiert: false,
    naechste: { stufe: 2, offen: 100000, zinsen: 1234, satzBp: 1052, pauschale: 4000, gebuehr: 250, summe: 105484, zahlbarBis: '2026-12-11', ab: '2026-12-01' },
    verlauf: [
      { id: 'n1', stufe: 1, zeit: '2026-11-20T09:00:00Z', summe: 100500, automatisch: true },
      { id: 'n0', level: 1, createdAt: '2026-11-25T09:00:00Z', totalCents: '1', status: 'fehler' },
    ],
  }, { heute: '2026-12-04', faellig: '2026-11-16' });
  assert.deepEqual(d.naechste, {
    stufe: 2, offen: 100000, zinsen: 1234, satzBp: 1052, zinsVon: '2026-11-17', zinsBis: '2026-12-04', zinsHinweis: '',
    pauschale: 4000, gebuehr: 250, summe: 105484, zahlbarBis: '2026-12-11', ab: '2026-12-01', waehrung: 'EUR',
  });
  assert.equal(M.zinsText(d.naechste), '10,52 % vom 17.11.2026 bis 04.12.2026');
  assert.deepEqual(d.verlauf.map((v) => [v.id, v.stufe, v.ok, v.automatisch, v.summe]), [['n0', 1, false, false, 1], ['n1', 1, true, true, 100500]]);
  assert.equal(d.stufe, 1);
  // Summe fehlt: aus den Teilen in ganzen Cent
  assert.equal(M.mapMahnung({ naechste: { offen: 100, zinsen: 2, pauschale: 0, gebuehr: 3 } }).naechste.summe, 105);
  // Alle Stufen verschickt
  assert.equal(M.mapMahnung({ stufe: 3, naechste: null }).naechste, null);
  assert.equal(M.mapMahnung(null).naechste, null);
  // Server nennt den Zeitraum selbst
  const z = M.mapMahnung({ naechste: { zinsenVon: '2026-11-20', zinsenBis: '2026-12-01', hinweis: 'Satz geschätzt' } }, { heute: '2026-12-04', faellig: '2026-11-16' });
  assert.equal(z.naechste.zinsVon, '2026-11-20');
  assert.equal(z.naechste.zinsBis, '2026-12-01');
  assert.equal(z.naechste.zinsHinweis, 'Satz geschätzt');
});

test('Mahnung: Anfragekörper senden und pausieren', () => {
  assert.deepEqual(M.sendenKoerper({ an: '  ', nachricht: '' }), {});
  assert.deepEqual(M.sendenKoerper({ an: ' a@b.de ', nachricht: 'Hallo', sprache: 'en' }), { an: 'a@b.de', nachricht: 'Hallo', sprache: 'en' });
  assert.deepEqual(M.sendenKoerper({ sprache: 'fr' }), {});
  assert.deepEqual(M.pauseKoerper(1), { pausiert: true });
  assert.deepEqual(M.pauseKoerper(false), { pausiert: false });
});

test('Mahnung: Einstellungen lesen, prüfen und schreiben (Gebühr in Cent, ohne Gleitkomma)', () => {
  const e = M.mapEinstellungen({ mahnungen: { aktiv: 1, stufen: [{ tage: 10, gebuehrCents: 0 }, { tage: '20', gebuehrCents: 250 }, { tage: 999, gebuehrCents: 99999 }], zinsen: false, zahlungszielTage: 0, kopieAnMich: true, sprache: 'tr' }, funktionen: { mahnungen: false } });
  assert.deepEqual(e, {
    aktiv: true, stufen: [{ tage: 10, gebuehrCents: 0 }, { tage: 20, gebuehrCents: 250 }, { tage: 90, gebuehrCents: 2500 }],
    zinsen: false, pauschale: true, zahlungszielTage: 1, kopieAnMich: true, sprache: 'tr', erlaubt: false,
  });
  const leer = M.mapEinstellungen({});
  assert.equal(leer.aktiv, false, 'Standard aus');
  assert.deepEqual(leer.stufen.map((s) => s.tage), [7, 14, 14]);
  assert.equal(leer.zahlungszielTage, 7);
  assert.equal(leer.erlaubt, true);

  const ok = M.pruefeEinstellungen({ aktiv: true, stufen: [{ tage: '14', gebuehr: '' }, { tage: '28', gebuehr: '2,50' }, { tage: '42', gebuehr: '5' }], zinsen: true, pauschale: false, zahlungsziel: '10', kopieAnMich: false, sprache: 'de' });
  assert.deepEqual(ok.werte.stufen, [{ tage: 14, gebuehrCents: 0 }, { tage: 28, gebuehrCents: 250 }, { tage: 42, gebuehrCents: 500 }]);
  assert.deepEqual(M.einstellungenKoerper(ok.werte), { mahnungen: {
    aktiv: true, stufen: [{ tage: 14, gebuehrCents: 0 }, { tage: 28, gebuehrCents: 250 }, { tage: 42, gebuehrCents: 500 }],
    zinsen: true, pauschale: false, zahlungszielTage: 10, sprache: 'de', kopieAnMich: false,
  } });
  const fall = (stufen, ziel = '7') => M.pruefeEinstellungen({ stufen, zahlungsziel: ziel });
  assert.ok(fall([{ tage: '14' }, { tage: '10' }, { tage: '14' }]).werte, 'Abstände dürfen gleich oder kleiner sein');
  assert.equal(fall([{ tage: '14' }, { tage: '91' }, { tage: '42' }]).feld, 'tage-2');
  assert.equal(fall([{ tage: '0' }, { tage: '10' }, { tage: '42' }]).feld, 'tage-1');
  assert.equal(fall([{ tage: '14', gebuehr: '25,01' }, { tage: '28' }, { tage: '42' }]).feld, 'gebuehr-1');
  assert.equal(fall([{ tage: '14', gebuehr: 'abc' }, { tage: '28' }, { tage: '42' }]).feld, 'gebuehr-1');
  assert.equal(fall([{ tage: '14' }, { tage: '28' }, { tage: '42' }], '0').feld, 'ziel');
  assert.equal(M.gebuehrAlsEingabe(0), '');
  assert.equal(M.gebuehrAlsEingabe(250), '2,50');
  // Kurzer Stand unter „Mahnungen“ (weniger Text)
  assert.equal(M.einstellungenKurz(leer), 'Aus');
  assert.equal(M.einstellungenKurz({ ...leer, aktiv: true }), 'An: nach 7, 14 und 14 Tagen');
});

test('kannMahnen: nur versendete, überfällige Rechnungen mit offenem Betrag', () => {
  const basis = L.mapRechnung(API_RECHNUNG);
  assert.ok(M.kannMahnen(basis));
  assert.ok(!M.kannMahnen({ ...basis, versendetAm: '' }));
  assert.ok(!M.kannMahnen({ ...basis, status: 'offen' }));
  assert.ok(!M.kannMahnen({ ...basis, offenCent: 0 }));
});

test('Liste: eine Hauptaktion je Zeile und höchstens ein kurzer Hinweis', () => {
  const basis = L.mapRechnung({ clientId: 'a', number: 'RE-1', totalGrossCents: 1000, paidCents: 0, zahlstatus: 'offen' });
  assert.equal(L.hauptAktion(basis), 'senden', 'noch nicht versendet');
  assert.equal(L.zeilenHinweis(basis), 'Nicht versendet');
  const versendet = { ...basis, versendetAm: '2026-12-01T09:00:00Z' };
  assert.equal(L.hauptAktion(versendet), 'zahlung');
  assert.equal(L.zeilenHinweis(versendet), '');
  assert.equal(L.zeilenHinweis({ ...versendet, erinnerungen: { ...versendet.erinnerungen, pausiert: true } }), 'Erinnerungen pausiert');
  assert.equal(L.zeilenHinweis({ ...versendet, mahnungPausiert: true }), 'Mahnungen pausiert');
  const bezahlt = { ...versendet, status: 'bezahlt', offenCent: 0 };
  assert.equal(L.hauptAktion(bezahlt), null);
  assert.equal(L.zeilenHinweis(bezahlt), '');
  assert.equal(L.hauptAktion({ ...basis, status: 'storniert' }), null);
  assert.equal(L.hauptAktion({ ...basis, status: 'bezahlt', offenCent: 0 }), null, 'bezahlt, aber nie versendet: kein Senden als Hauptknopf');
  // „Senden“ steht als Symbol-Knopf in der Zeile und nicht noch einmal im Menü; alles andere im Überlaufmenü
  const haupt = jsText('rechnungen.js');
  assert.match(haupt, /if \(haupt !== 'senden' && r\.status !== 'storniert'\) liste\.push/);
  assert.match(haupt, /ikon: 'ellipsis'/);
  assert.doesNotMatch(haupt, /more-vertical/, 'Mehr ist überall waagrecht');
  assert.match(haupt, /hauptAktion\(r\) === 'senden'[\s\S]*?ikon: 'send'/);
  // Die ganze Zeile öffnet das Detail (Verlauf), Knöpfe und Menü darin nicht
  assert.match(haupt, /tr\.addEventListener\('click'/);
  assert.match(haupt, /closest\('button, a, \.r-menue'\)/);
});

test('Liste: kurzes Status-Badge, Fälligkeit in der Unterzeile, Link zum Editor', () => {
  const r = (x) => L.mapRechnung({ clientId: 'a/b', number: 'RE-1', totalGrossCents: 1000, dueDate: '2026-12-14', ...x });
  assert.equal(L.badgeText(r({ zahlstatus: 'ueberfaellig', tageUeberfaellig: 26 })), 'Überfällig');
  assert.equal(L.badgeText(r({ zahlstatus: 'offen' })), 'Offen');
  assert.equal(L.badgeText(r({ zahlstatus: 'teilweise' })), 'Teilweise');
  assert.equal(L.badgeText(r({ zahlstatus: 'bezahlt' })), 'Bezahlt');
  assert.equal(L.badgeText(r({ zahlstatus: 'storniert' })), 'Storniert');
  assert.equal(L.faelligText(r({ zahlstatus: 'offen' })), 'fällig 14.12.2026');
  assert.equal(L.faelligText(r({ zahlstatus: 'ueberfaellig', tageUeberfaellig: 26 })), 'seit 26 Tagen fällig');
  assert.equal(L.faelligText(r({ zahlstatus: 'ueberfaellig', tageUeberfaellig: 1 })), 'seit 1 Tag fällig');
  assert.equal(L.faelligText(r({ zahlstatus: 'offen', dueDate: null })), '');
  assert.equal(L.PFADE.editor('a/b'), '/?rechnung=a%2Fb');
});

test('Symbole nur aus ikonen.js: keine selbstgemalten SVG-Pfade (außer dem Logo)', () => {
  const ohneLogo = HTML.replace(/<svg class="k-logo"[\s\S]*?<\/svg>/, '');
  assert.doesNotMatch(ohneLogo, /<svg\b/);
  for (const name of ['rechnungen.js', 'rechnungen-dialoge.js', 'rechnungen-mahnung.js', 'rechnungen-tipp.js']) {
    assert.doesNotMatch(jsText(name), /createElementNS|<path\b/, name);
  }
  const ikonen = jsText('ikonen.js');
  for (const name of new Set([...HTML.matchAll(/data-ikon="([a-z-]+)"/g)].map((m) => m[1]))) {
    assert.match(ikonen, new RegExp(`\\b'?${name}'?: \\[`), `Symbol ${name} fehlt in ikonen.js`);
  }
  // Chip-Leiste statt 2 × 2 Raster, Suche mit Lupe
  assert.match(HTML, /<div class="r-suche">[\s\S]*?data-ikon="search"/);
  assert.match(lies(join(KONTO, 'css', 'rechnungen.css')), /\.r-werkzeuge \.r-filter \{[^}]*flex-wrap: nowrap[^}]*overflow-x: auto/);
});

test('Senden: Einstiege der Liste führen auf die Sende-Seite statt in einen Dialog', () => {
  const haupt = jsText('rechnungen.js');
  assert.doesNotMatch(haupt, /oeffneSenden/);
  assert.doesNotMatch(jsText('rechnungen-dialoge.js'), /oeffneSenden|senden-form/);
  assert.match(haupt, /import \{ sendenUrl, nimmHinweis \} from '\.\/senden-logik\.js'/);
  assert.match(haupt, /sendenUrl\(r\.clientId, location\.pathname \+ location\.search\)/);
  // Symbol-Knopf in der Zeile ist ein Link, der Menüpunkt ebenso; beide schreibend markiert
  assert.match(haupt, /schnell = el\('a', \{ href: sendenZiel\(r\), klasse: 'r-schnell'/);
  assert.match(haupt, /text: r\.versendetAm \? 'Erneut senden' : 'Senden', href: sendenZiel\(r\), schreibt: true/);
  assert.match(haupt, /el\('a', \{ href: a\.href, [^}]*'data-schreibt': a\.schreibt/);
  // Nach dem Senden: Hinweis „Gesendet an …“ genau einmal zeigen
  assert.match(haupt, /const hinweis = nimmHinweis\(ablage\);\s*if \(hinweis\) melde\(hinweis\);/);
  assert.equal(L.mapAmpel({ stufe: 'rot' }).titel, 'Senden geht noch nicht');
});

test('Entschlackt (Untitled UI): keine Summen im Kopf, keine dritte Textzeile, Mahnstufe in der Pille', () => {
  assert.doesNotMatch(HTML, /id="summen"|id="summe-offen"|id="summe-ueberfaellig"/);
  const haupt = jsText('rechnungen.js');
  assert.doesNotMatch(haupt, /r-zusatz/);
  // Hinweise („Nicht versendet“, offener Rest) stehen im Tooltip der Pille und für Screenreader
  assert.match(haupt, /text: mahnung \|\| badgeText\(r\), title: pillenTitel/);
  assert.match(haupt, /klasse: 'k-nur-sr', text: `, \$\{zusatz\}`/);
});
