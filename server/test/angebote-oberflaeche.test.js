// Angebote und wiederkehrende Rechnungen im Konto (konto/angebote.html, konto/serien.html):
// statische Prüfungen wie archiv-oberflaeche.test.js und die reine Logik aus konto/js/angebote-felder.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import {
  ROUTEN, mapAngebot, mapAngebotsListe, mapAngebotDetail, istAbgelaufen, angebotAnzeige, angebotAktionen,
  angebotZusammenfassung, versandZuBody, rechnungIdAus, naechsteAngebotsnummer, alsAngebotDaten, mapSerie,
  mapSerienListe, serieZuBody, pruefeSerie, platzhalterWerte, ersetzePlatzhalter, platzhalterVorschau, hatPlatzhalter,
  plusMonate, heuteBerlin, planHinweis, fehlerText, mapAmpel, feldZiel, laufText, PREISE_URL, serieZeile,
} from '../../konto/js/angebote-felder.js';

const KONTO = join(REPO_ROOT, 'konto');
const WEB = join(REPO_ROOT, 'web');
const lies = (pfad) => readFileSync(pfad, 'utf8');
const SEITEN = { 'angebote.html': ['Angebote', 'angebote.js'], 'serien.html': ['Wiederkehrende Rechnungen', 'serien.js'] };
const JS = ['angebote.js', 'serien.js', 'angebote-ui.js', 'angebote-felder.js', 'angebote-editor.js', 'bruecke-plus.js', 'cloud-bruecke.js'];

const cspMeta = (html) => html.match(/<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"\s*>/i)?.[1] ?? null;
function sichtbareTexte(html) {
  const ohne = html.replace(/<script\b[\s\S]*?<\/script>/gi, ' ').replace(/<style\b[\s\S]*?<\/style>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const attribute = [...ohne.matchAll(/\b(?:alt|title|aria-label|placeholder|content)="([^"]*)"/gi)].map((m) => m[1]);
  return [ohne.replace(/<[^>]*>/g, ' '), ...attribute].join('\n');
}
function dateiZu(url) {
  const pfad = url.split(/[?#]/)[0];
  if (pfad.startsWith('/konto/')) return join(KONTO, pfad.slice('/konto/'.length));
  return join(WEB, pfad.replace(/^\//, ''));
}

// ---------- statisch ----------
for (const [datei, [titel, skript]] of Object.entries(SEITEN)) {
  const HTML = lies(join(KONTO, datei));

  test(`${datei}: gleiche CSP wie archiv.html und web/index.html`, () => {
    const soll = cspMeta(lies(join(WEB, 'index.html')));
    assert.ok(soll);
    assert.equal(cspMeta(HTML), soll);
    assert.equal(cspMeta(lies(join(KONTO, 'archiv.html'))), soll);
  });

  test(`${datei}: Grundgerüst, Modul-Skripte, keine Inline-Skripte, -Handler oder -Styles`, () => {
    assert.match(HTML, /<html lang="de">/);
    assert.match(HTML, /<meta name="robots" content="noindex">/);
    assert.ok(HTML.includes(`<title>${titel} · Saldwell</title>`));
    const skripte = [...HTML.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter((m) => !/\/konto\/js\/(?:thema|sprache)\.js/.test(m[1])) /* Thema: klassisches Skript vor den Stylesheets */;
    // Seiten-Skript, Firmenwahl im Kopf (Phase G), gemeinsame Navigation und Fokus nach Dialogen (Barrierefreiheit)
    assert.equal(skripte.length, 4);
    assert.ok(skripte[3][1].includes('type="module" src="/konto/js/dialog-fokus.js"'));
    assert.ok(skripte[0][1].includes(`type="module" src="/konto/js/${skript}"`));
    assert.ok(skripte[1][1].includes('type="module" src="/konto/js/firmenwahl.js"'));
    assert.ok(skripte[2][1].includes('type="module" src="/konto/js/navigation.js"'));
    for (const s of skripte) assert.equal(s[2].trim(), '');
    assert.equal(HTML.match(/<[a-z][^>]*\son[a-z]+\s*=/i), null);
    assert.doesNotMatch(HTML, /javascript:/i);
    assert.doesNotMatch(HTML, /\sstyle="/i);
    // Kopf wie im Archiv, Rückweg zur Übersicht über die gemeinsame Navigation
    assert.match(HTML, /class="k-kopf"/);
    assert.match(HTML, /<nav class="k-nav" id="k-nav" aria-label="Bereiche"><\/nav>/);
    assert.doesNotMatch(HTML, /href="\/konto\/">Übersicht<\/a>/);
  });

  test(`${datei}: Verweise existieren`, () => {
    const verweise = [
      ...[...HTML.matchAll(/<script\b[^>]*\ssrc="([^"]+)"/gi)].map((m) => m[1]),
      ...[...HTML.matchAll(/<link\b[^>]*\srel="(?:stylesheet|preload)"[^>]*\shref="([^"]+)"/gi)].map((m) => m[1]),
    ];
    assert.ok(verweise.includes('/konto/css/konto.css'));
    assert.ok(verweise.includes('/konto/css/angebote.css'));
    for (const url of verweise) assert.ok(existsSync(dateiZu(url)), `${url} fehlt`);
  });

  test(`${datei}: IDs, die das Skript braucht, sind da`, () => {
    const js = lies(join(KONTO, 'js', skript));
    const ids = new Set([...js.matchAll(/\$\('([a-z0-9-]+)'\)/g)].map((m) => m[1]));
    assert.ok(ids.size > 5);
    for (const id of ids) assert.match(HTML, new RegExp(`id="${id}"`), `#${id} fehlt in ${datei}`);
  });

  test(`${datei}: keine Gedankenstriche in sichtbaren Texten`, () => {
    assert.doesNotMatch(sichtbareTexte(HTML), /[–—]/);
  });
}

test('Importe der Skripte existieren', () => {
  for (const name of JS) {
    for (const m of lies(join(KONTO, 'js', name)).matchAll(/\bfrom\s+['"](\.[^'"]+)['"]/g)) {
      assert.ok(existsSync(join(KONTO, 'js', m[1])), `${name}: Import ${m[1]} fehlt`);
    }
  }
});

test('Skripte: keine Gedankenstriche in Texten, kein innerHTML, kein document.write, kein eval', () => {
  for (const name of JS) {
    const quelle = lies(join(KONTO, 'js', name));
    const strings = [...quelle.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]);
    for (const s of strings) assert.doesNotMatch(s, /[–—]/, `${name}: Gedankenstrich in "${s}"`);
    assert.doesNotMatch(quelle, /\.(?:innerHTML|outerHTML)\b|insertAdjacentHTML|document\.write|\beval\(|new Function\(/, name);
  }
});

test('CSS: keine Gedankenstriche in content, dunkel per prefers-color-scheme, Fold 3 bedacht', () => {
  const css = lies(join(KONTO, 'css', 'angebote.css'));
  assert.doesNotMatch(css, /content:\s*"[^"]*[–—]/);
  assert.match(css, /prefers-color-scheme: dark/);
  assert.match(css, /max-width: 360px/);
  assert.match(css, /prefers-reduced-motion/);
});

test('Angebote/Serien-Seiten nutzen die Routen nur über ROUTEN (ein Ort für das Mapping)', () => {
  for (const name of ['angebote.js', 'serien.js', 'bruecke-plus.js']) {
    const quelle = lies(join(KONTO, 'js', name));
    assert.doesNotMatch(quelle, /['"`]\/api\/(?:angebote|serien|ampel)/, `${name}: Route direkt im Code`);
  }
});

// ---------- Logik: Angebote ----------
const zeile = (mehr = {}) => ({
  clientId: 'a1', number: 'AN-2026-001', status: 'gesendet', issueDate: '2026-12-01', validUntil: '2026-12-31',
  customerName: 'Kunde', customerEmail: 'k@x.de', totalGrossCents: 119000, currency: 'EUR', invoiceClientId: null,
  version: 2, updatedAt: '2026-12-01T10:00:00Z', ...mehr,
});

test('mapAngebot: Felder des Vertrags, Cent bleiben ganze Zahlen, unbekannter Status wird Entwurf', () => {
  const a = mapAngebot(zeile());
  assert.deepEqual(a, {
    id: 'a1', nummer: 'AN-2026-001', status: 'gesendet', datum: '2026-12-01', gueltigBis: '2026-12-31', kunde: 'Kunde',
    email: 'k@x.de', bruttoCent: 119000, waehrung: 'EUR', rechnungId: null, version: 2, geaendert: '2026-12-01T10:00:00Z',
  });
  assert.equal(mapAngebot(zeile({ totalGrossCents: '4711' })).bruttoCent, 4711);
  assert.equal(mapAngebot(zeile({ totalGrossCents: 12.5 })).bruttoCent, null);
  assert.equal(mapAngebot(zeile({ status: 'quatsch' })).status, 'entwurf');
  assert.equal(mapAngebot(zeile({ validUntil: '2026-12-31T00:00:00.000Z' })).gueltigBis, '2026-12-31');
  assert.equal(mapAngebot(zeile({ currency: null })).waehrung, 'EUR');
});

test('mapAngebotsListe: neueste zuerst, ohne id weg, auch als Array', () => {
  const liste = mapAngebotsListe({ angebote: [zeile({ clientId: 'alt', issueDate: '2026-01-01' }), zeile({ clientId: 'neu' }), { number: 'x' }] });
  assert.deepEqual(liste.map((a) => a.id), ['neu', 'alt']);
  assert.equal(mapAngebotsListe([zeile()]).length, 1);
  assert.deepEqual(mapAngebotsListe(null), []);
});

test('mapAngebotDetail', () => {
  assert.deepEqual(mapAngebotDetail({ clientId: 'a', data: { x: 1 }, version: 3, status: 'gesendet' }), { clientId: 'a', data: { x: 1 }, version: 3, status: 'gesendet' });
  assert.equal(mapAngebotDetail({}, 'b').clientId, 'b');
  assert.equal(mapAngebotDetail({ data: 'kaputt' }).data, null);
});

test('abgelaufen: nur entwurf/gesendet mit Gültigkeit vor heute', () => {
  const heute = '2026-12-04';
  assert.equal(istAbgelaufen(mapAngebot(zeile({ validUntil: '2026-12-03' })), heute), true);
  assert.equal(istAbgelaufen(mapAngebot(zeile({ validUntil: '2026-12-04' })), heute), false, 'am letzten Tag noch gültig');
  assert.equal(istAbgelaufen(mapAngebot(zeile({ validUntil: '2026-12-03', status: 'entwurf' })), heute), true);
  for (const status of ['angenommen', 'umgewandelt', 'abgelehnt']) {
    assert.equal(istAbgelaufen(mapAngebot(zeile({ validUntil: '2026-01-01', status })), heute), false, status);
  }
  assert.equal(istAbgelaufen(mapAngebot(zeile({ validUntil: null })), heute), false);
  assert.deepEqual(angebotAnzeige(mapAngebot(zeile({ validUntil: '2026-11-01' })), heute), { schluessel: 'abgelaufen', text: 'Abgelaufen' });
  assert.deepEqual(angebotAnzeige(mapAngebot(zeile({ status: 'umgewandelt' })), heute), { schluessel: 'umgewandelt', text: 'Zur Rechnung gemacht' });
});

test('Aktionen je Status: höchstens zwei sichtbar, umgewandelt nur Rechnung öffnen', () => {
  const heute = '2026-12-04';
  const ak = (mehr) => angebotAktionen(mapAngebot(zeile(mehr)), heute);
  assert.deepEqual(ak({ status: 'angenommen' }).sichtbar, ['umwandeln', 'oeffnen']);
  assert.deepEqual(ak({ status: 'entwurf' }).sichtbar, ['oeffnen', 'senden']);
  assert.deepEqual(ak({ status: 'gesendet' }).sichtbar, ['oeffnen', 'umwandeln']);
  assert.deepEqual(ak({ status: 'gesendet', validUntil: '2026-01-01' }).sichtbar, ['oeffnen']);
  const um = ak({ status: 'umgewandelt', invoiceClientId: 'r1' });
  assert.deepEqual(um.sichtbar, ['rechnungOeffnen']);
  assert.equal(um.loeschen, false);
  assert.equal(um.umwandeln, false);
  assert.equal(ak({ status: 'abgelehnt' }).umwandeln, false);
  for (const status of ['entwurf', 'gesendet', 'angenommen', 'abgelehnt', 'umgewandelt']) assert.ok(ak({ status }).sichtbar.length <= 2);
});

test('Zusammenfassung, Versand-Body, Rechnungs-id', () => {
  const liste = [zeile(), zeile({ status: 'angenommen' }), zeile({ validUntil: '2026-01-01' }), zeile({ status: 'umgewandelt' })].map(mapAngebot);
  assert.equal(angebotZusammenfassung(liste, '2026-12-04'), '1 offen · 1 angenommen · 1 abgelaufen');
  assert.equal(angebotZusammenfassung([], '2026-12-04'), '');
  assert.deepEqual(versandZuBody({ an: ' a@b.de ', betreff: '', nachricht: 'Hallo', kopieAnMich: true }), { an: 'a@b.de', nachricht: 'Hallo', kopieAnMich: true });
  assert.deepEqual(versandZuBody({ an: 'a@b.de', betreff: 'Angebot', kopieAnMich: false }), { an: 'a@b.de', betreff: 'Angebot' });
  assert.equal(rechnungIdAus({ invoiceClientId: 'r9' }), 'r9');
  assert.equal(rechnungIdAus({ error: 'x', code: 'already_converted', invoiceClientId: 'r8' }), 'r8');
  assert.equal(rechnungIdAus(null), null);
});

test('naechsteAngebotsnummer und alsAngebotDaten', () => {
  assert.equal(naechsteAngebotsnummer([], '2026'), 'AN-2026-001');
  assert.equal(naechsteAngebotsnummer(['AN-2026-009', 'AN-2026-014', 'AN-2025-200', 'RE-2026-999', null], '2026'), 'AN-2026-015');
  const inv = { id: 'r1', number: 'RE-1', status: 'erstellt', lockedAt: 5, snapshot: { company: {} }, prepayments: [{ x: 1 }], items: [{ description: 'A' }] };
  const d = alsAngebotDaten(inv, { id: 'n1', nummer: 'AN-2026-001', jetzt: 7 });
  assert.deepEqual(d, { id: 'n1', number: 'AN-2026-001', kind: 'invoice', status: 'entwurf', prepayments: [], items: [{ description: 'A' }], updatedAt: 7 });
  assert.equal(inv.status, 'erstellt', 'Eingabe unverändert');
});

test('ROUTEN kodieren ids', () => {
  assert.equal(ROUTEN.angebot('a/b'), '/api/angebote/a%2Fb');
  assert.equal(ROUTEN.angebotUmwandeln('x'), '/api/angebote/x/umwandeln');
  assert.equal(ROUTEN.serieJetzt('s 1'), '/api/serien/s%201/jetzt');
  assert.equal(ROUTEN.editorRechnung('r&1'), '/?rechnung=r%261');
  assert.equal(ROUTEN.editorAngebot('a1'), '/?angebot=a1');
});

// ---------- Logik: Serien ----------
const serie = (mehr = {}) => ({
  id: 's1', name: 'Wartung', customerName: 'Kunde', intervall: 'monat', anzahl: 1, naechstesDatum: '2027-01-01', endDatum: null,
  modus: 'senden', empfaenger: 'a@b.de', aktiv: true, runCount: 2, lastRunAt: '2026-12-01T06:00:00Z', letzterFehler: null,
  laeufe: [{ datum: '2026-12-01', status: 'gesendet', invoiceClientId: 'r1', fehler: null }], version: 4, ...mehr,
});

test('mapSerie und Liste: aktive zuerst, dann nach Termin', () => {
  const s = mapSerie(serie());
  assert.equal(s.intervall, 'monat');
  assert.equal(s.modus, 'senden');
  assert.equal(s.aktiv, true);
  assert.equal(s.anzahlLaeufe, 2);
  assert.deepEqual(s.laeufe, [{ datum: '2026-12-01', status: 'gesendet', rechnungId: 'r1', fehler: '' }]);
  assert.equal(mapSerie(serie({ aktiv: 0 })).aktiv, false);
  assert.equal(mapSerie(serie({ intervall: 'woche', modus: 'x' })).intervall, 'monat');
  const liste = mapSerienListe({ serien: [serie({ id: 'p', aktiv: false, naechstesDatum: '2026-12-05' }), serie({ id: 'b', naechstesDatum: '2027-02-01' }), serie({ id: 'a' })] });
  assert.deepEqual(liste.map((x) => x.id), ['a', 'b', 'p']);
});

test('serieZuBody: Anlegen mit data oder vonRechnung, Ändern mit aktiv und version, Empfänger nur bei senden', () => {
  const w = { name: ' Wartung ', intervall: 'quartal', naechstesDatum: '2027-01-01', endDatum: '', modus: 'entwurf', empfaenger: 'x@y.de' };
  assert.deepEqual(serieZuBody(w, { quelle: { vonRechnung: 'r1' } }), {
    vonRechnung: 'r1', name: 'Wartung', intervall: 'quartal', naechstesDatum: '2027-01-01', endDatum: null, modus: 'entwurf', empfaenger: null,
  });
  const mitDaten = serieZuBody({ ...w, modus: 'senden' }, { quelle: { data: { a: 1 } } });
  assert.deepEqual(mitDaten.data, { a: 1 });
  assert.equal(mitDaten.empfaenger, 'x@y.de');
  assert.equal(mitDaten.vonRechnung, undefined);
  const aendern = serieZuBody(mapSerie(serie()), { aktiv: false, version: 4 });
  assert.equal(aendern.aktiv, false);
  assert.equal(aendern.version, 4);
  assert.equal(aendern.data, undefined);
});

test('pruefeSerie', () => {
  const heute = '2026-12-04';
  assert.deepEqual(pruefeSerie({ name: 'A', naechstesDatum: '2026-12-04', modus: 'entwurf' }, heute), {});
  const f = pruefeSerie({ name: ' ', naechstesDatum: '2026-12-01', endDatum: '2026-11-01', modus: 'senden', empfaenger: 'kein' }, heute);
  assert.deepEqual(Object.keys(f).sort(), ['empfaenger', 'endDatum', 'naechstesDatum', 'name']);
  for (const m of Object.values(f)) assert.doesNotMatch(m, /[–—]/);
});

test('Platzhalter: Werte, Ersetzen und Vorschau', () => {
  assert.deepEqual(platzhalterWerte('2027-01-01', 'monat'), { monat: 'Januar', jahr: '2027', zeitraum: 'Januar 2027' });
  assert.deepEqual(platzhalterWerte('2026-11-01', 'quartal'), { monat: 'November', jahr: '2026', zeitraum: 'November 2026 bis Januar 2027' });
  assert.equal(platzhalterWerte('2027-01-15', 'quartal').zeitraum, 'Januar bis März 2027');
  assert.equal(platzhalterWerte('2027-01-01', 'jahr').zeitraum, '2027');
  assert.equal(platzhalterWerte('2027-03-01', 'jahr').zeitraum, 'März 2027 bis Februar 2028');
  assert.equal(platzhalterWerte('kaputt'), null);
  const w = platzhalterWerte('2027-02-01', 'monat');
  assert.equal(ersetzePlatzhalter('Wartung {monat} {jahr} ({zeitraum}), {MONAT}, {tag}', w), 'Wartung Februar 2027 (Februar 2027), Februar, {tag}');
  assert.equal(ersetzePlatzhalter('x', null), 'x');
  assert.equal(platzhalterVorschau('2027-01-01', 'monat'), 'Am 01.01.2027 wird {monat} zu Januar, {jahr} zu 2027 und {zeitraum} zu Januar 2027.');
  assert.equal(platzhalterVorschau('', 'monat'), '');
  assert.equal(hatPlatzhalter({ items: [{ description: 'Hosting {monat}' }] }), true);
  assert.equal(hatPlatzhalter({ items: [{ description: 'Hosting' }] }), false);
});

test('plusMonate hält das Monatsende, heuteBerlin rechnet in Berliner Zeit', () => {
  assert.equal(plusMonate('2027-01-31', 1), '2027-02-28');
  assert.equal(plusMonate('2028-01-31', 1), '2028-02-29');
  assert.equal(plusMonate('2026-11-15', 3), '2027-02-15');
  assert.equal(plusMonate('2026-12-15', 12), '2027-12-15');
  assert.equal(heuteBerlin(new Date('2026-12-31T23:30:00Z')), '2027-01-01');
  assert.equal(heuteBerlin(new Date('2026-06-30T21:59:00Z')), '2026-06-30');
});

test('laufText', () => {
  assert.equal(laufText({ status: 'gesendet' }), 'Gesendet');
  assert.equal(laufText({ status: 'entwurf' }), 'Entwurf angelegt');
  assert.equal(laufText({ status: 'gesendet', fehler: 'x' }), 'Hat nicht geklappt');
});

// ---------- Logik: Ampel und Fehler ----------
test('mapAmpel: rot zuerst, unbekannte Stufe wird gelb', () => {
  const a = mapAmpel({ stufe: 'rot', titel: 'Fehlt was', punkte: [
    { stufe: 'gelb', feld: 'customer.email', titel: 'E-Mail', erklaerung: 'e', regel: null },
    { stufe: 'rot', feld: 'items[0].unitPrice', titel: 'Preis', erklaerung: 'p', regel: 'BR-1' },
  ] });
  assert.equal(a.stufe, 'rot');
  assert.deepEqual(a.punkte.map((p) => p.titel), ['Preis', 'E-Mail']);
  assert.equal(a.punkte[1].regel, '');
  assert.equal(mapAmpel({ stufe: 'lila' }).stufe, 'gelb');
  assert.equal(mapAmpel({ stufe: 'gruen', punkte: [] }).titel, 'Alles gut');
});

test('feldZiel: Kunde, Positionen, Firmendaten', () => {
  assert.deepEqual(feldZiel('customer.email'), { art: 'feld', pfad: 'customer.email' });
  assert.deepEqual(feldZiel('items[2].unitPrice'), { art: 'position', index: 2, schluessel: 'unitPrice' });
  assert.deepEqual(feldZiel('items.0'), { art: 'position', index: 0, schluessel: 'description' });
  assert.deepEqual(feldZiel('company.vatId'), { art: 'einstellungen', pfad: 'company.vatId' });
  assert.deepEqual(feldZiel('settings.company.iban'), { art: 'einstellungen', pfad: 'company.iban' });
  assert.deepEqual(feldZiel('items'), { art: 'anker', selektor: '#add-item' });
  assert.equal(feldZiel(''), null);
  assert.equal(feldZiel(null), null);
});

test('planHinweis und fehlerText: 402 ruhig mit upgradeUrl, nur https', () => {
  const err = { status: 402, code: 'plan_required', daten: { upgradeUrl: 'https://saldwell.de/preise?x=1', noetig: 'plus' } };
  assert.deepEqual(planHinweis(err), { text: 'Das geht mit Saldwell Plus.', url: 'https://saldwell.de/preise?x=1', plan: 'Plus' });
  assert.equal(planHinweis({ status: 402, daten: { upgradeUrl: 'javascript:alert(1)' } }).url, PREISE_URL);
  assert.equal(planHinweis({ status: 400 }), null);
  assert.equal(fehlerText(err), 'Das geht mit Saldwell Plus.');
  assert.match(fehlerText({ status: 0 }), /Verbindung/);
  assert.equal(fehlerText({ status: 422, message: 'Empfänger fehlt.' }), 'Empfänger fehlt.');
  assert.match(fehlerText({ status: 500, message: 'Boom' }), /nicht geklappt/);
  assert.match(fehlerText({ status: 400, message: 'Fehler 400' }), /nicht geklappt/);
});

test('serieZeile: Intervall, Termin, Ende und Modus in einer Zeile (ohne i-Knopf)', () => {
  const s = { intervall: 'monat', aktiv: true, naechstesDatum: '2027-01-01', endDatum: '', modus: 'senden', empfaenger: 'a@b.de' };
  assert.deepEqual(serieZeile(s), ['Monatlich', 'nächste am 2027-01-01', 'wird gesendet an a@b.de']);
  assert.deepEqual(serieZeile({ ...s, aktiv: false, endDatum: '2027-12-31', modus: 'entwurf' }, (d) => d.slice(0, 4)), ['Monatlich', 'endet am 2027', 'als Entwurf']);
  assert.deepEqual(serieZeile({ intervall: 'x', modus: 'x' }), ['Monatlich', 'als Entwurf']);
});
