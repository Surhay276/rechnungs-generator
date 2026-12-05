// Reine Logik der Konto-Übersicht (konto/js/dashboard-logik.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  gruss, monatsName, summenText, nurEuroCent, rechnungenText, statusSatz, zeilenStatus, zeilenZiel,
  naechsteSchritte, backupTexte, datumText, ohneSchritteText, leereSchritte,
} from '../../konto/js/dashboard-logik.js';

const nb = (s) => s.replace(/ /g, ' ');

test('Gruß nach Tageszeit und Wochentag (shared/begruessung.js)', () => {
  // Dienstag, 8.12.2026: die Variante hängt am Tag, also nur die Tageszeit prüfen
  const di = (h) => gruss(new Date(2026, 11, 8, h, 0));
  assert.match(di(7), /^(Guten Morgen|Einen schönen Morgen|Frisch in den Tag)$/);
  assert.match(di(13), /^(Mahlzeit|Schönen Mittag)$/);
  assert.match(di(20), /^(Guten Abend|Schönen Abend|Noch fleißig\?)$/);
  assert.match(di(2), /^(Hallo Nachteule|Noch wach\?|Fleißig zu später Stunde)$/);
  assert.equal(gruss(new Date(2026, 11, 7, 8, 0)), 'Guten Start in die Woche');
  assert.equal(gruss(new Date(2026, 11, 7, 8, 0), 'Max'), 'Guten Start in die Woche, Max');
  assert.equal(typeof gruss(), 'string');
});

test('Monat, Datum, Anzahl', () => {
  assert.equal(monatsName('2026-12'), 'Dezember');
  assert.equal(monatsName('kaputt'), '');
  assert.equal(datumText('2027-01-01'), '01.01.2027');
  assert.equal(rechnungenText(0), 'Keine Rechnung');
  assert.equal(rechnungenText(1), '1 Rechnung');
  assert.equal(rechnungenText(1200), '1.200 Rechnungen');
});

test('Summen je Währung, leer ist 0,00 €', () => {
  assert.equal(nb(summenText({})), '0,00 €');
  assert.equal(nb(summenText({ EUR: 403500 })), '4.035,00 €');
  assert.match(nb(summenText({ USD: 1000, EUR: 50 })), /^0,50 € \+ 10,00 \$$/);
  assert.equal(nurEuroCent({ EUR: 123 }), 123);
  assert.equal(nurEuroCent({}), 0);
  assert.equal(nurEuroCent({ EUR: 1, USD: 2 }), null);
});

test('Statussatz', () => {
  assert.match(statusSatz({ kennzahlen: {}, letzte: [] }), /erste Rechnung/);
  assert.match(statusSatz({ kennzahlen: { offen: { anzahl: 2 }, ueberfaellig: { anzahl: 1 } }, letzte: [{}] }), /^1 Rechnung ist überfällig/);
  assert.match(statusSatz({ kennzahlen: { offen: { anzahl: 2 }, ueberfaellig: { anzahl: 0 } }, letzte: [{}] }), /^2 Rechnungen warten/);
  assert.equal(statusSatz({ kennzahlen: { offen: { anzahl: 0 } }, letzte: [{}] }), 'Alles bezahlt.');
});

test('Statussatz Steuerberatung: nur Tatsachen, keine Aufforderung zum Erinnern', () => {
  const nurLesen = { nurLesen: true };
  assert.equal(statusSatz({ kennzahlen: { offen: { anzahl: 2 }, ueberfaellig: { anzahl: 1 } }, letzte: [{}] }, nurLesen), '1 Rechnung ist überfällig.');
  assert.equal(statusSatz({ kennzahlen: { ueberfaellig: { anzahl: 3 } }, letzte: [{}] }, nurLesen), '3 Rechnungen sind überfällig.');
  assert.match(statusSatz({ kennzahlen: { offen: { anzahl: 2 } }, letzte: [{}] }, nurLesen), /^2 Rechnungen warten/);
  assert.equal(statusSatz({ kennzahlen: {}, letzte: [] }, nurLesen), 'In dieser Firma gibt es noch keine Rechnungen.');
  assert.doesNotMatch(statusSatz({ kennzahlen: {}, letzte: [{}] }, nurLesen), /Gut gemacht/);
});

test('Zeilenstatus immer mit Text, Ziel je Status', () => {
  assert.deepEqual(zeilenStatus({ status: 'entwurf' }), { text: 'Entwurf', art: 'entwurf' });
  assert.equal(zeilenStatus({ status: 'erstellt', zahlstatus: 'ueberfaellig', tageUeberfaellig: 1 }).text, '1 Tag überfällig');
  assert.equal(zeilenStatus({ status: 'erstellt', zahlstatus: 'offen', sentAt: null }).text, 'Nicht versendet');
  assert.equal(zeilenStatus({ status: 'erstellt', zahlstatus: 'offen', sentAt: '2026-12-01' }).text, 'Offen');
  assert.equal(zeilenStatus({ status: 'erstellt', kind: 'storno', zahlstatus: 'keiner' }).text, 'Storno');
  assert.deepEqual(zeilenStatus({ status: 'erstellt', zahlstatus: 'storniert', sentAt: '2026-12-01' }), { text: 'Storniert', art: 'neutral' });
  assert.equal(zeilenZiel({ status: 'entwurf', clientId: 'a b' }).href, '/?rechnung=a%20b');
  assert.equal(zeilenZiel({ status: 'erstellt' }).schreibt, false);
});

test('Nächste Schritte: höchstens drei, Dringendes zuerst, Steuerberater ohne Schreibschritte', () => {
  const d = { schritte: { ueberfaellig: 1, ungesendet: 2, entwuerfe: 3, angeboteOffen: 1 }, backup: { plan: 'free', erstellt: 3, grenze: 3 } };
  assert.deepEqual(naechsteSchritte(d).map((s) => s.key), ['ueberfaellig', 'ungesendet', 'entwuerfe']);
  const stb = naechsteSchritte(d, { nurLesen: true });
  assert.deepEqual(stb.map((s) => s.key), ['ueberfaellig']);
  assert.equal(stb[0].text, '1 Rechnung ist überfällig');
  assert.equal(stb[0].link, 'Überfällige ansehen');
  assert.equal(stb[0].href, '/konto/rechnungen.html?filter=ueberfaellig');
  assert.equal(stb[0].schreibt, false);
  assert.deepEqual(naechsteSchritte({ schritte: {}, backup: { plan: 'free', erstellt: 3, grenze: 3 } }, { nurLesen: true }), []);
  assert.equal(naechsteSchritte({ schritte: {}, backup: { plan: 'free', erstellt: 3, grenze: 3 } })[0].key, 'backup');
  assert.equal(naechsteSchritte(d, { emailBestaetigt: false })[0].key, 'email');
  assert.deepEqual(naechsteSchritte({ schritte: {} }), []);
  // Eine kurze Zeile je Hinweis, das Verb steht rechts als Link
  const ueber = naechsteSchritte(d)[0];
  assert.equal(ueber.text, '1 Rechnung überfällig');
  assert.equal(ueber.link, 'Erinnern');
  assert.equal(naechsteSchritte(d)[1].link, 'Senden');
});

test('Leeres „Als Nächstes“: neu, erledigt, Steuerberatung, überfällig', () => {
  assert.deepEqual(leereSchritte({ kennzahlen: {}, letzte: [] }), { titel: 'Noch nichts zu tun', text: 'Hier erscheint, was als Nächstes ansteht.', ton: 'fertig' });
  assert.equal(leereSchritte({ kennzahlen: {}, letzte: [{}] }).titel, 'Alles erledigt');
  assert.match(leereSchritte({ kennzahlen: {}, letzte: [{}] }).text, /nächste Rechnung/);
  assert.equal(leereSchritte({ kennzahlen: {}, letzte: [{}] }, { nurLesen: true }).titel, 'Nichts ist überfällig');
  const w = leereSchritte({ kennzahlen: { ueberfaellig: { anzahl: 2 } }, letzte: [{}] });
  assert.equal(w.ton, 'warnung');
  assert.equal(w.titel, '2 Rechnungen sind überfällig');
});

test('Ohne Schritte: nie "Alles erledigt", solange etwas überfällig ist', () => {
  assert.equal(ohneSchritteText({ kennzahlen: { ueberfaellig: { anzahl: 1 } } }, { nurLesen: true }), '1 Rechnung ist überfällig.');
  assert.equal(ohneSchritteText({ kennzahlen: { ueberfaellig: { anzahl: 1 } } }), '1 Rechnung ist überfällig.');
  assert.equal(ohneSchritteText({ kennzahlen: {} }, { nurLesen: true }), 'Nichts ist überfällig.');
  assert.match(ohneSchritteText({ kennzahlen: {} }), /^Alles erledigt/);
});

test('Backup: Grenzen, voller Monat bleibt ruhig, Pro ohne Upgrade', () => {
  const frei = backupTexte({ plan: 'free', erstellt: 2, grenze: 3, gesichert: 14 }, '2027-01-01');
  // Kurze Karte (Wunsch: weniger Text): Titel, ein Satz, Balken
  assert.equal(frei.titel, '2 von 3 diesen Monat gesichert');
  assert.equal(frei.kurz, '2 von 3 diesen Monat');
  assert.equal(frei.prozent, 67);
  assert.equal(frei.hinweis, 'Noch 1 frei bis 01.01.2027.');
  assert.equal(frei.zahl, '2 von 3');
  assert.equal(frei.zeile, 'Diesen Monat gesichert');
  assert.deepEqual(frei.upgrade, { name: 'Plus', grenze: 200 });
  const voll = backupTexte({ plan: 'free', erstellt: 5, grenze: 3 }, '2027-01-01');
  assert.equal(voll.voll, true);
  assert.equal(voll.genutzt, 3);
  assert.match(voll.hinweis, /bleiben erhalten/);
  assert.equal(voll.zeile, 'Weiter ab 01.01.2027');
  const pro = backupTexte({ plan: 'pro', erstellt: 800, grenze: 800 });
  assert.equal(pro.upgrade, null);
  assert.match(pro.hinweis, /kontakt@saldwell\.com/);
  // Unbekannter Tarif fällt auf Free zurück
  assert.equal(backupTexte({ plan: 'x', erstellt: 0 }).grenze, 3);
});

test('Keine Gedankenstriche und kein innerHTML in Übersicht und Logik', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['konto/js/uebersicht.js', 'konto/js/dashboard-logik.js', 'konto/index.html', 'konto/css/dashboard.css']) {
    const t = readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(t, /[–—]/, f);
    assert.doesNotMatch(t, /innerHTML/, f);
  }
});

test('naechsteSchritte: Serien mit Fehler und Vorschlag für automatische Erinnerungen', () => {
  const d = { schritte: { serienFehler: 2, erinnerungenAus: true }, backup: {} };
  const liste = naechsteSchritte(d);
  assert.deepEqual(liste.map((s) => s.key), ['serien', 'erinnerungen']);
  assert.equal(liste[0].href, '/konto/serien.html');
  assert.match(liste[0].text, /^2 wiederkehrende Rechnungen/);
  assert.equal(liste[1].href, '/konto/einstellungen.html#erinnerungen');
  assert.equal(naechsteSchritte({ schritte: { serienFehler: 1 } })[0].text, 'Eine wiederkehrende Rechnung braucht dich');
  // Steuerberatung schreibt nicht: beide Punkte fehlen
  assert.deepEqual(naechsteSchritte(d, { nurLesen: true }), []);
  assert.deepEqual(naechsteSchritte({ schritte: { serienFehler: 0, erinnerungenAus: false } }), []);
});
