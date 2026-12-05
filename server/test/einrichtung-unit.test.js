// Einrichtung (Konto-Onboarding): reine Logik von Server (schritte.js) und Seite (einrichtung-logik.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { berechneSchritte, aendere, leseGespeichert, firmenNameAus, sollZurEinrichtung, einrichtungsZiel, SCHLUESSEL } from '../einrichtung/schritte.js';
import { istUebersicht, darfEinrichten } from '../einrichtung/umleitung.js';
import {
  teileSteuerkennung, angezeigteSteuerkennung, wendeSteuerkennungAn, mitFirma, firmaFelder, mitBezahlung,
  ibanKompakt, ibanLesbar, zaehleGastDaten, uebernahmeFragen, merkeWahl, gespeicherteWahl, einstellungenInGast,
  schonAbgeglichen, ablauf, schrittAusHash, schrittText, fundText, vollstaendig,
  UEBERNAHME_KEY, ABGELEGT_KEY, steuerWahl, mitSteuerWahl, vorschauDaten,
} from '../../konto/js/einrichtung-logik.js';
import { STORE_KEY, CLOUD_KEY } from '../../konto/js/sync-logik.js';
import { mindestangabenVollstaendig } from '../../shared/firma-minimum.js';

const FIRMA = Object.freeze({
  company: { name: 'Muster Design', street: 'Hauptstr. 1', zip: '10115', city: 'Berlin', country: 'DE', taxId: '12/345/67890', vatId: '' },
  kleinunternehmer: true,
});

/** localStorage-Ersatz; voll=true wirft beim Schreiben wie ein volles Kontingent. */
function speicher(start = {}, { voll = false } = {}) {
  const m = new Map(Object.entries(start));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (voll) throw new Error('QuotaExceededError'); m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    map: m,
  };
}

const gastStand = (over = {}) => JSON.stringify({
  settings: { company: { name: 'Gast GmbH' } },
  customers: [{ id: 'k1', name: 'Kunde A' }, { id: 'k2', name: 'Kunde B' }, { id: 'k3', name: '' }],
  invoices: [
    { id: 'r1', status: 'erstellt', customer: { name: 'Kunde A' }, items: [] },
    { id: 'r2', status: 'entwurf', customer: { name: 'Kunde B' }, items: [] },
    { id: 'r3', status: 'entwurf', customer: { name: '' }, items: [{ description: 'Beratung', unitPrice: '10' }] },
    { id: 'r4', status: 'entwurf', customer: { name: '' }, items: [{ description: '', unitPrice: '' }] },
  ],
  currentId: 'r4',
  ...over,
});

// ---------- schritte.js ----------

test('neues Konto: firma, bezahlung, erste-rechnung offen, uebernahme fehlt', () => {
  const r = berechneSchritte({ settings: null, hatErstellte: false, gespeichert: null });
  assert.deepEqual(r.schritte.map((s) => s.key), ['firma', 'bezahlung', 'erste-rechnung']);
  assert.ok(r.schritte.every((s) => !s.erledigt));
  assert.deepEqual(r.schritte.map((s) => s.optional), [false, true, false]);
  assert.equal(r.fertig, false);
  assert.equal(r.ausgeblendet, false);
});

test('firma wird aus den Mindestangaben abgeleitet, nicht gespeichert', () => {
  assert.equal(mindestangabenVollstaendig(FIRMA), true);
  const ok = berechneSchritte({ settings: FIRMA });
  assert.equal(ok.schritte.find((s) => s.key === 'firma').erledigt, true);
  // gespeichertes "erledigt" zählt für abgeleitete Pflichtschritte nicht
  const falsch = berechneSchritte({ settings: { company: { name: 'X' } }, gespeichert: { erledigt: ['firma', 'erste-rechnung'] } });
  assert.equal(falsch.schritte.find((s) => s.key === 'firma').erledigt, false);
  assert.equal(falsch.schritte.find((s) => s.key === 'erste-rechnung').erledigt, false);
});

test('bezahlung: IBAN oder gespeichert; erste-rechnung aus abgeschlossenen Rechnungen; fertig', () => {
  const mitIban = { ...FIRMA, company: { ...FIRMA.company, iban: 'DE89370400440532013000' } };
  const r = berechneSchritte({ settings: mitIban, hatErstellte: true, gespeichert: { uebernahme: 'nein' } });
  assert.deepEqual(r.schritte.map((s) => [s.key, s.erledigt]), [
    ['uebernahme', true], ['firma', true], ['bezahlung', true], ['erste-rechnung', true],
  ]);
  assert.equal(r.fertig, true);
  const ohne = berechneSchritte({ settings: FIRMA, hatErstellte: true, gespeichert: { erledigt: ['bezahlung'] } });
  assert.equal(ohne.fertig, true);
  assert.equal(berechneSchritte({ settings: FIRMA, hatErstellte: true }).fertig, false, 'optional offen = nicht fertig');
});

test('gespeicherter Stand: Unsinn fällt weg, aendere ergänzt und setzt', () => {
  assert.deepEqual(leseGespeichert('kaputt'), { erledigt: [], ausgeblendet: false, gestartet: false, uebernahme: null });
  assert.deepEqual(leseGespeichert({ erledigt: ['x', 'bezahlung', 'bezahlung'], ausgeblendet: 'ja', gestartet: 'ja', uebernahme: 'vielleicht' }),
    { erledigt: ['bezahlung'], ausgeblendet: false, gestartet: false, uebernahme: null });
  const jetzt = new Date('2026-12-05T10:00:00Z');
  const a = aendere(null, { erledigt: ['bezahlung'], uebernahme: 'ja' }, jetzt);
  assert.deepEqual(a, { erledigt: ['bezahlung'], ausgeblendet: false, gestartet: false, aktualisiert: jetzt.toISOString(), uebernahme: 'ja' });
  // gestartet lässt sich setzen, aber nicht zurücknehmen
  assert.equal(aendere(a, { gestartet: true }, jetzt).gestartet, true);
  assert.equal(aendere(aendere(a, { gestartet: true }), { gestartet: false }).gestartet, true);
  const b = aendere(a, { ausgeblendet: true }, jetzt);
  assert.equal(b.ausgeblendet, true);
  assert.equal(b.uebernahme, 'ja');
  assert.deepEqual(b.erledigt, ['bezahlung']);
  assert.equal(aendere(b, { ausgeblendet: false }).ausgeblendet, false);
  assert.ok(SCHLUESSEL.includes('erste-rechnung'));
});

test('firmenNameAus: getrimmt, Leerraum zusammengefasst, höchstens 200 Zeichen', () => {
  assert.equal(firmenNameAus({ company: { name: '  Muster   Design ' } }), 'Muster Design');
  assert.equal(firmenNameAus({ company: { name: '   ' } }), null);
  assert.equal(firmenNameAus({}), null);
  assert.equal(firmenNameAus(null), null);
  assert.equal(firmenNameAus({ company: { name: 'ä'.repeat(300) } }).length, 200);
});

// ---------- Steuernummer oder USt-IdNr. ----------

test('teileSteuerkennung: 2 Buchstaben und Ziffern = USt-IdNr., sonst Steuernummer', () => {
  assert.deepEqual(teileSteuerkennung('DE123456789'), { feld: 'vatId', wert: 'DE123456789' });
  assert.deepEqual(teileSteuerkennung(' de 123 456 789 '), { feld: 'vatId', wert: 'DE123456789' });
  // Gleiche Regel wie im Gast-Onboarding (shared/firma-minimum.js): österreichische USt-IdNr. mit U
  assert.deepEqual(teileSteuerkennung('ATU12345678'), { feld: 'vatId', wert: 'ATU12345678' });
  assert.deepEqual(teileSteuerkennung('12/345/67890'), { feld: 'taxId', wert: '12/345/67890' });
  assert.deepEqual(teileSteuerkennung(''), { feld: null, wert: '' });
  assert.deepEqual(teileSteuerkennung(undefined), { feld: null, wert: '' });
});

test('wendeSteuerkennungAn: ersetzt nur die angezeigte Kennung', () => {
  assert.deepEqual(angezeigteSteuerkennung({ taxId: '1', vatId: 'DE1' }), { feld: 'taxId', wert: '1' });
  // beide vorhanden, Steuernummer angezeigt und geändert: USt-IdNr. bleibt
  assert.deepEqual(wendeSteuerkennungAn({ taxId: '12/345/67890', vatId: 'DE123456789' }, '13/345/67890'),
    { taxId: '13/345/67890', vatId: 'DE123456789' });
  // Steuernummer gegen USt-IdNr. getauscht
  assert.deepEqual(wendeSteuerkennungAn({ taxId: '12/345/67890', vatId: '' }, 'DE123456789'), { taxId: '', vatId: 'DE123456789' });
  assert.deepEqual(wendeSteuerkennungAn({}, '12/345/67890'), { taxId: '12/345/67890' });
});

test('mitFirma, firmaFelder, mitBezahlung', () => {
  const s = mitFirma({ design: { color: '#000000' }, company: { email: 'a@b.de' } },
    { name: ' Muster Design ', street: 'Hauptstr. 1', zip: '10115', city: 'Berlin', steuer: 'DE136695976', kleinunternehmer: true });
  assert.equal(s.company.name, 'Muster Design');
  assert.equal(s.company.vatId, 'DE136695976');
  assert.equal(s.company.email, 'a@b.de', 'andere Felder bleiben');
  assert.equal(s.design.color, '#000000');
  assert.equal(s.kleinunternehmer, true);
  assert.equal(s.defaults.paymentDays, 14);
  assert.equal(mindestangabenVollstaendig(s), true);
  assert.deepEqual(firmaFelder(s), { name: 'Muster Design', street: 'Hauptstr. 1', zip: '10115', city: 'Berlin', steuer: 'DE136695976', kleinunternehmer: true });
  assert.equal(firmaFelder(null).name, '');
  const b = mitBezahlung(s, { iban: 'de89 3704 0044 0532 0130 00', paymentDays: 30 });
  assert.equal(b.company.iban, 'DE89370400440532013000');
  assert.equal(b.defaults.paymentDays, 30);
  assert.equal(mitBezahlung(s, { iban: '', paymentDays: 7 }).defaults.paymentDays, 14, 'unbekanntes Ziel bleibt');
  assert.equal(ibanKompakt(' de89 3704 '), 'DE893704');
  assert.equal(ibanLesbar('DE89370400440532013000'), 'DE89 3704 0044 0532 0130 00');
  assert.equal(vollstaendig(null).company.country, 'DE');
});

// ---------- Daten aus diesem Browser ----------

test('zaehleGastDaten: leere Entwürfe und Kunden ohne Namen zählen nicht', () => {
  assert.deepEqual(zaehleGastDaten(speicher({ [STORE_KEY]: gastStand() })), { rechnungen: 3, kunden: 2, firma: true, leer: false });
  assert.equal(zaehleGastDaten(speicher()).leer, true);
  assert.equal(zaehleGastDaten(speicher({ [STORE_KEY]: '{kaputt' })).leer, true);
  const leer = JSON.stringify({ settings: { company: { name: '' } }, customers: [], invoices: [{ id: 'x', status: 'entwurf', customer: {}, items: [] }] });
  assert.equal(zaehleGastDaten(speicher({ [STORE_KEY]: leer })).leer, true);
});

test('uebernahmeFragen: nur mit Daten, ohne frühere Wahl und ohne früheren Abgleich', () => {
  assert.equal(uebernahmeFragen(speicher({ [STORE_KEY]: gastStand() }), 'U1'), true);
  assert.equal(uebernahmeFragen(speicher(), 'U1'), false);
  assert.equal(uebernahmeFragen(speicher({ [STORE_KEY]: gastStand(), [UEBERNAHME_KEY]: 'ja' }), 'U1'), false);
  const abgeglichen = JSON.stringify({ nutzer: 'U1', rechnungen: { r1: { v: 1, h: 'x' } }, kunden: {}, einstellungen: null, hinweis: {} });
  assert.equal(schonAbgeglichen(speicher({ [CLOUD_KEY]: abgeglichen }), 'U1'), true);
  assert.equal(schonAbgeglichen(speicher({ [CLOUD_KEY]: abgeglichen }), 'U2'), false, 'anderer Nutzer zählt nicht');
  assert.equal(uebernahmeFragen(speicher({ [STORE_KEY]: gastStand(), [CLOUD_KEY]: abgeglichen }), 'U1'), false);
});

test('merkeWahl ja: Stand bleibt, Brücke lädt ihn wie bisher hoch', () => {
  const s = speicher({ [STORE_KEY]: gastStand() });
  assert.equal(merkeWahl(s, 'ja'), true);
  assert.equal(gespeicherteWahl(s), 'ja');
  assert.equal(s.getItem(STORE_KEY), gastStand());
  assert.equal(s.getItem(ABGELEGT_KEY), null);
});

test('merkeWahl nein: Gaststand wird beiseitegelegt, die App startet leer und nichts Altes wird hochgeladen', () => {
  const s = speicher({ [STORE_KEY]: gastStand() });
  assert.equal(merkeWahl(s, 'nein'), true);
  assert.equal(gespeicherteWahl(s), 'nein');
  assert.equal(s.getItem(STORE_KEY), null, 'Editor startet leer');
  assert.equal(s.getItem(ABGELEGT_KEY), gastStand(), 'nichts geht verloren');
  assert.equal(zaehleGastDaten(s).leer, true);
  assert.equal(uebernahmeFragen(s, 'U1'), false);
  assert.equal(merkeWahl(s, 'vielleicht'), false);
});

test('merkeWahl bei vollem Speicher: nichts geändert, Stand bleibt', () => {
  const s = speicher({ [STORE_KEY]: gastStand() }, { voll: true });
  // setItem wirft immer: ablegen scheitert, der Stand wird wiederhergestellt
  s.setItem = (k, v) => { if (k === ABGELEGT_KEY || k === UEBERNAHME_KEY) throw new Error('voll'); s.map.set(k, v); };
  assert.equal(merkeWahl(s, 'nein'), false);
  assert.equal(s.getItem(STORE_KEY), gastStand());
  assert.equal(gespeicherteWahl(s), null);
});

test('einstellungenInGast: gleicher Stand in der App, nur wenn es dort einen gibt', () => {
  const s = speicher({ [STORE_KEY]: gastStand() });
  assert.equal(einstellungenInGast(s, FIRMA), true);
  const neu = JSON.parse(s.getItem(STORE_KEY));
  assert.deepEqual(neu.settings, FIRMA);
  assert.equal(neu.invoices.length, 4, 'Rechnungen bleiben');
  assert.equal(einstellungenInGast(speicher(), FIRMA), false);
});

// ---------- Ablauf ----------

test('ablauf, Sprungmarken und Texte', () => {
  assert.deepEqual(ablauf({ mitUebernahme: true }), ['uebernahme', 'steuer', 'firma', 'bezahlung']);
  const schritte = ablauf({ mitUebernahme: false });
  assert.deepEqual(schritte, ['steuer', 'firma', 'bezahlung']);
  assert.equal(schrittAusHash('#schritt=steuer', schritte), 'steuer');
  assert.equal(schrittAusHash('#schritt=bezahlung', schritte), 'bezahlung');
  assert.equal(schrittAusHash('#schritt=uebernahme', schritte), null);
  assert.equal(schrittAusHash('#schritt=<x>', schritte), null);
  assert.equal(schrittAusHash('', schritte), null);
  // Erledigtes fällt weg: vollständige Firmendaten (z. B. aus der Gratis-App) fragen wir nicht noch einmal
  const firmaVoll = { company: { name: 'A GmbH', street: 'Weg 1', zip: '10115', city: 'Berlin', taxId: '12/345/67890' } };
  assert.deepEqual(ablauf({ mitUebernahme: false, settings: null }), ['steuer', 'firma', 'bezahlung']);
  assert.deepEqual(ablauf({ mitUebernahme: false, settings: firmaVoll }), ['bezahlung']);
  assert.deepEqual(ablauf({ mitUebernahme: true, settings: { company: { ...firmaVoll.company, iban: 'DE02120300000000202051' } } }), ['uebernahme']);
  assert.deepEqual(ablauf({ mitUebernahme: false, settings: { company: { name: 'A GmbH' } } }), ['steuer', 'firma', 'bezahlung'], 'unvollständig bleibt');
  // Ausdrücklich angesprungen (Einstellungen: Firmendaten bearbeiten) bleibt der Schritt, mit Steuerfrage davor
  assert.deepEqual(ablauf({ mitUebernahme: false, settings: firmaVoll, ziel: 'firma' }), ['steuer', 'firma', 'bezahlung']);
  assert.equal(schrittText(0, 3), 'Schritt 1 von 3');
  assert.equal(fundText({ rechnungen: 3, kunden: 2, firma: true }), 'Wir haben 3 Rechnungen, 2 Kunden und deine Firmendaten in diesem Browser gefunden.');
  assert.equal(fundText({ rechnungen: 1, kunden: 0, firma: false }), 'Wir haben 1 Rechnung in diesem Browser gefunden.');
  assert.equal(fundText({ rechnungen: 0, kunden: 1, firma: true }), 'Wir haben 1 Kunden und deine Firmendaten in diesem Browser gefunden.');
  assert.equal(fundText({ rechnungen: 0, kunden: 0, firma: false }), '');
});

// ---------- Steuerstatus, Vorschau, Umleitung in die Einrichtung ----------

test('steuerWahl: erst gewählt, wenn gespeichert; mitSteuerWahl setzt nur den Status', () => {
  assert.equal(steuerWahl(null), null);
  assert.equal(steuerWahl({ company: { name: '' } }), null, 'neues Konto: nichts vorausgewählt');
  assert.equal(steuerWahl({ company: { name: 'A' }, kleinunternehmer: false }), 'mit');
  assert.equal(steuerWahl({ company: { name: '' }, kleinunternehmer: true }), 'klein');
  const s = mitSteuerWahl(FIRMA, 'mit');
  assert.equal(s.kleinunternehmer, false);
  assert.equal(s.company.taxId, '12/345/67890');
  assert.equal(mitSteuerWahl(null, 'klein').kleinunternehmer, true);
});

test('vorschauDaten: Platzhalter, Kennung je nach Art, § 19 bei Kleinunternehmern', () => {
  const leer = vorschauDaten({});
  assert.deepEqual(leer.name, { text: 'Deine Firma', leer: true });
  assert.equal(leer.initial, 'S');
  assert.equal(leer.ust, 'zzgl. 19 % USt.');
  const v = vorschauDaten({ name: ' muster ', zip: '10115', city: 'Berlin', steuer: 'de 123 456 789', iban: 'de02120300000000202051' }, { klein: true });
  assert.deepEqual(v.name, { text: 'muster', leer: false });
  assert.equal(v.initial, 'M');
  assert.equal(v.ort.text, '10115 Berlin');
  assert.equal(v.steuer.text, 'USt-IdNr.: DE123456789');
  assert.equal(v.bank.text, 'IBAN DE02 1203 0000 0000 2020 51');
  assert.match(v.ust, /§ 19 UStG/);
  assert.equal(vorschauDaten({ steuer: '12/345/67890' }).steuer.text, 'Steuernummer: 12/345/67890');
});

test('sollZurEinrichtung: nur einmal und nur mit fehlenden Mindestangaben', () => {
  assert.equal(sollZurEinrichtung({}), true, 'neues Konto');
  assert.equal(sollZurEinrichtung({ gespeichert: { gestartet: true } }), false, 'schon geöffnet');
  assert.equal(sollZurEinrichtung({ settings: FIRMA }), false, 'Firma vollständig (z. B. aus der Gratis-App)');
  assert.equal(sollZurEinrichtung({ gespeichert: { ausgeblendet: true } }), false, 'Karte schon ausgeblendet');
  assert.equal(sollZurEinrichtung({ gespeichert: { erledigt: [] } }), false, 'schon ein Stand gespeichert');
  assert.equal(sollZurEinrichtung({ gespeichert: 'kaputt', settings: null }), true);
});

test('Umleitung greift nur für die Übersicht und nur für Personen, die einrichten dürfen', () => {
  assert.equal(istUebersicht({ method: 'GET', url: '/konto/' }), true);
  assert.equal(istUebersicht({ method: 'GET', url: '/konto/index.html?x=1' }), true);
  assert.equal(istUebersicht({ method: 'GET', url: '/konto/rechnungen.html' }), false);
  assert.equal(istUebersicht({ method: 'POST', url: '/konto/' }), false);
  const konto = { user: { id: 'u', emailVerified: true }, company: { id: 'c', role: 'owner' } };
  assert.equal(darfEinrichten(konto), true);
  assert.equal(darfEinrichten(null), false);
  assert.equal(darfEinrichten({ ...konto, user: { id: 'u', emailVerified: false } }), false);
  assert.equal(darfEinrichten({ ...konto, company: { id: 'c', role: 'accountant' } }), false, 'Steuerberater nur lesend');
  assert.equal(darfEinrichten({ ...konto, company: { id: 'c', role: 'member' } }), false, 'Mitarbeiter ändern keine Firmendaten');
});

test('sollZurEinrichtung: je Firma (gesehen) statt je Person', () => {
  // Neue Firma eines Bestandskunden: Person hat schon einen Stand, die Firma ist aber noch nicht eingerichtet
  assert.equal(sollZurEinrichtung({ gespeichert: { gestartet: true }, gesehen: false }), true);
  assert.equal(sollZurEinrichtung({ gespeichert: null, gesehen: true }), false, '„Später“ für diese Firma gemerkt');
  assert.equal(sollZurEinrichtung({ settings: FIRMA, gesehen: false }), false, 'Mindestangaben da: nie umleiten');
  // Ohne Spalte (Migration 015 fehlt): alte Regel
  assert.equal(sollZurEinrichtung({ gespeichert: { gestartet: true }, gesehen: undefined }), false);
});

test('einrichtungsZiel: erste Firma ganze Einrichtung, weitere Firma ?firma=neu', () => {
  assert.equal(einrichtungsZiel(null), '/konto/willkommen.html');
  assert.equal(einrichtungsZiel('kaputt'), '/konto/willkommen.html');
  assert.equal(einrichtungsZiel({ gestartet: true }), '/konto/willkommen.html?firma=neu');
  assert.equal(einrichtungsZiel({}, '/x.html'), '/x.html?firma=neu');
});
