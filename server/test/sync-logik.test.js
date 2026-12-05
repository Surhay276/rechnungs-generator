// Tests für die reine Logik der Cloud-Brücke (konto/js/sync-logik.js): Mischen und Hochladen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  leererZustand, ladeZustand, brauchtDetails, mischeCloud, ermittleAenderungen, inhaltsHash, istLeererEntwurf, centZuText, stabilesJson,
} from '../../konto/js/sync-logik.js';

const rechnung = (id, extra = {}) => ({
  id, number: `RE-${id}`, kind: 'invoice', status: 'entwurf', date: '2026-12-01',
  customer: { id: null, name: 'Muster GmbH' }, items: [{ description: 'Beratung', quantity: '1', unitPrice: '100' }],
  currency: 'EUR', updatedAt: 1000, ...extra,
});
const store = (invoices, extra = {}) => ({
  settings: { company: { name: '' } }, customers: [], invoices, currentId: invoices[0]?.id ?? null, ...extra,
});
const zeile = (id, version) => ({ clientId: id, version });

test('nur in der Cloud vorhanden: wird lokal ergänzt und gemerkt', () => {
  const lokal = store([rechnung('a')]);
  const cloudR = rechnung('b', { updatedAt: 2000 });
  const g = leererZustand('u1');
  assert.deepEqual(brauchtDetails(lokal, [zeile('b', 1)], g), ['b']);
  const r = mischeCloud(lokal, { rechnungen: [{ clientId: 'b', data: cloudR, version: 1 }] }, g);
  assert.equal(r.geaendert, true);
  assert.equal(r.store.invoices.length, 2);
  assert.equal(r.store.invoices[1].id, 'b');
  assert.equal(r.gemerkt.rechnungen.b.v, 1);
  assert.equal(r.gemerkt.rechnungen.b.h, inhaltsHash(cloudR));
  // Eingabe bleibt unverändert
  assert.equal(lokal.invoices.length, 1);
});

test('Cloud neuer, lokal seit dem Abgleich unverändert: Cloud gewinnt', () => {
  const lokalR = rechnung('a', { updatedAt: 5000 }); // App hat updatedAt beim Öffnen neu gesetzt
  const g = leererZustand('u1');
  g.rechnungen.a = { v: 1, h: inhaltsHash(lokalR) };
  const cloudR = rechnung('a', { updatedAt: 3000, customer: { id: null, name: 'Neu vom Handy' } });
  assert.deepEqual(brauchtDetails(store([lokalR]), [zeile('a', 2)], g), ['a']);
  const r = mischeCloud(store([lokalR]), { rechnungen: [{ clientId: 'a', data: cloudR, version: 2 }] }, g);
  assert.equal(r.geaendert, true);
  assert.equal(r.store.invoices[0].customer.name, 'Neu vom Handy');
  assert.deepEqual(r.konflikte, []);
  assert.equal(r.gemerkt.rechnungen.a.v, 2);
});

test('beide geändert, Cloud neuer (updatedAt): Cloud gewinnt, Konflikt gemeldet', () => {
  const g = leererZustand('u1');
  g.rechnungen.a = { v: 1, h: 'alt' };
  const lokalR = rechnung('a', { updatedAt: 1000, note: 'lokal' });
  const cloudR = rechnung('a', { updatedAt: 2000, note: 'cloud' });
  const r = mischeCloud(store([lokalR]), { rechnungen: [{ clientId: 'a', data: cloudR, version: 2 }] }, g);
  assert.equal(r.store.invoices[0].note, 'cloud');
  assert.deepEqual(r.konflikte, ['a']);
});

test('lokal neuer: lokaler Stand bleibt, neue Version für das Hochladen gemerkt', () => {
  const g = leererZustand('u1');
  g.rechnungen.a = { v: 1, h: 'alt' };
  const lokalR = rechnung('a', { updatedAt: 9000, note: 'lokal' });
  const cloudR = rechnung('a', { updatedAt: 2000, note: 'cloud' });
  const r = mischeCloud(store([lokalR]), { rechnungen: [{ clientId: 'a', data: cloudR, version: 3 }] }, g);
  assert.equal(r.geaendert, false);
  assert.equal(r.store.invoices[0].note, 'lokal');
  assert.equal(r.gemerkt.rechnungen.a.v, 3);
  const a = ermittleAenderungen(r.store, r.gemerkt);
  assert.equal(a.rechnungen.length, 1);
  assert.equal(a.rechnungen[0].version, 3);
});

test('erstellte Rechnung im Browser wird nie überschrieben', () => {
  const lokalR = rechnung('a', { status: 'erstellt', updatedAt: 1, snapshot: { x: 1 } });
  const g = leererZustand('u1');
  assert.deepEqual(brauchtDetails(store([lokalR]), [zeile('a', 7)], g), []);
  const cloudR = rechnung('a', { updatedAt: 99999, note: 'cloud' });
  const r = mischeCloud(store([lokalR]), { rechnungen: [{ clientId: 'a', data: cloudR, version: 7 }] }, g);
  assert.equal(r.geaendert, false);
  assert.deepEqual(r.store.invoices[0], lokalR);
});

test('unveränderte Cloud-Version: keine Details nötig; lokal gelöscht: nicht zurückholen', () => {
  const g = leererZustand('u1');
  g.rechnungen.a = { v: 4, h: 'x' };
  g.rechnungen.b = { v: 2, h: 'y' };
  const lokal = store([rechnung('a')]);
  assert.deepEqual(brauchtDetails(lokal, [zeile('a', 4), zeile('b', 2)], g), []);
  // b ist lokal weg und in der Cloud noch da: wird gelöscht
  const a = ermittleAenderungen(lokal, g);
  assert.deepEqual(a.loeschen.rechnungen, ['b']);
});

test('anderswo gelöschter, hier unveränderter Entwurf verschwindet lokal', () => {
  const a = rechnung('a');
  const b = rechnung('b');
  const g = leererZustand('u1');
  g.rechnungen.b = { v: 1, h: inhaltsHash(b) };
  const r = mischeCloud(store([a, b], { currentId: 'b' }), { rechnungen: [], liste: [] }, g);
  assert.deepEqual(r.store.invoices.map((i) => i.id), ['a']);
  assert.equal(r.store.currentId, 'a');
  assert.equal(r.gemerkt.rechnungen.b, undefined);
});

test('Einstellungen: lokal leer, Cloud mit Firmenname → übernehmen; sonst lokal behalten', () => {
  const g = leererZustand('u1');
  const firma = { settings: { company: { name: 'Muster GmbH' }, kleinunternehmer: false }, settingsVersion: 3 };
  const r = mischeCloud(store([rechnung('a')]), { rechnungen: [], firma }, g);
  assert.equal(r.store.settings.company.name, 'Muster GmbH');
  assert.equal(r.gemerkt.einstellungen.v, 3);
  const eigene = store([rechnung('a')], { settings: { company: { name: 'Eigene Firma' } } });
  const r2 = mischeCloud(eigene, { rechnungen: [], firma }, leererZustand('u1'));
  assert.equal(r2.store.settings.company.name, 'Eigene Firma');
  assert.equal(r2.geaendert, false);
  assert.ok(ermittleAenderungen(r2.store, r2.gemerkt).einstellungen);
});

test('Kunden: neue aus der Cloud dazu, lokal geänderte bleiben', () => {
  const g = leererZustand('u1');
  const k1 = { id: 'k1', name: 'Alt' };
  g.kunden.k1 = { v: 1, h: 'vorher' };
  const lokal = store([rechnung('a')], { customers: [k1] });
  const r = mischeCloud(lokal, {
    rechnungen: [],
    kunden: [{ clientId: 'k1', data: { id: 'k1', name: 'Cloud' }, version: 2 }, { clientId: 'k2', data: { id: 'k2', name: 'Neu' }, version: 1 }],
  }, g);
  assert.deepEqual(r.store.customers.map((k) => k.name), ['Alt', 'Neu']);
  const a = ermittleAenderungen(r.store, r.gemerkt);
  assert.deepEqual(a.kunden.map((k) => [k.id, k.version]), [['k1', 2]]);
});

test('ermittleAenderungen: leere neue Entwürfe nicht hochladen, unveränderte nicht erneut, erstellte in der Cloud nie', () => {
  const leer = rechnung('leer', { customer: { name: '' }, items: [{ description: '', unitPrice: '' }] });
  assert.equal(istLeererEntwurf(leer), true);
  const a = rechnung('a');
  const fertig = rechnung('f', { status: 'erstellt' });
  const g = leererZustand('u1');
  g.rechnungen.a = { v: 1, h: inhaltsHash({ ...a, updatedAt: 42 }) }; // nur updatedAt anders
  g.rechnungen.f = { v: 2, h: 'egal', status: 'erstellt' };
  const r = ermittleAenderungen(store([leer, a, fertig]), g);
  assert.deepEqual(r.rechnungen, []);
  const neu = ermittleAenderungen(store([rechnung('n')]), leererZustand('u1'));
  assert.equal(neu.rechnungen.length, 1);
  assert.equal(neu.rechnungen[0].version, null);
});

test('Hash unabhängig von der Schlüssel-Reihenfolge (Datenbank sortiert JSON um)', () => {
  assert.equal(stabilesJson({ b: 1, a: { d: 2, c: [3, { f: 1, e: 0 }] } }), stabilesJson({ a: { c: [3, { e: 0, f: 1 }], d: 2 }, b: 1 }));
  assert.equal(inhaltsHash({ x: 1, y: 2, updatedAt: 1 }), inhaltsHash({ updatedAt: 2, y: 2, x: 1 }));
});

test('ladeZustand: anderer Nutzer oder kaputter Text → neu anfangen', () => {
  const z = JSON.stringify({ ...leererZustand('u1'), rechnungen: { a: { v: 1, h: 'x' } } });
  assert.equal(ladeZustand(z, 'u1').rechnungen.a.v, 1);
  assert.deepEqual(ladeZustand(z, 'u2').rechnungen, {});
  assert.deepEqual(ladeZustand('{kaputt', 'u1'), leererZustand('u1'));
});

test('centZuText: exakt nach de-DE, auch große Beträge und negative', () => {
  assert.equal(centZuText(123456), '1.234,56 €');
  assert.equal(centZuText(-5), '-0,05 €');
  assert.equal(centZuText('900719925474099312'), '9.007.199.254.740.993,12 €');
  assert.equal(centZuText(null), '');
  assert.equal(centZuText('abc'), '');
});

test('neues Gerät: leerer Entwurf mit derselben Nummer wie in der Cloud bekommt die nächste freie Nummer', () => {
  const leer = {
    id: 'lokal', number: 'RE-2026-0001', kind: 'invoice', status: 'entwurf', date: '2026-12-05',
    customer: { id: null, name: '' }, items: [{ description: '', quantity: '1', unitPrice: '' }], updatedAt: 3000,
  };
  const lokal = store([leer]);
  const eins = rechnung('c1', { number: 'RE-2026-0001' });
  const zwei = rechnung('c2', { number: 'RE-2026-0002', status: 'erstellt' });
  const r = mischeCloud(lokal, {
    rechnungen: [{ clientId: 'c1', data: eins, version: 1 }, { clientId: 'c2', data: zwei, version: 1 }],
    liste: [zeile('c1', 1), zeile('c2', 1)],
  }, leererZustand('u1'));
  assert.equal(r.geaendert, true);
  const nummern = r.store.invoices.map((i) => i.number);
  assert.equal(new Set(nummern).size, nummern.length, `doppelte Nummern: ${nummern}`);
  assert.equal(r.store.invoices.find((i) => i.id === 'lokal').number, 'RE-2026-0003');
  assert.equal(r.store.invoices.find((i) => i.id === 'c1').number, 'RE-2026-0001'); // Cloud bleibt unangetastet
  assert.equal(r.store.currentId, 'lokal'); // offener Entwurf (z. B. nach ?neu=rechnung) bleibt offen
  assert.equal(lokal.invoices[0].number, 'RE-2026-0001'); // Eingabe unverändert
  // Der leere Entwurf geht weiter nicht in die Cloud
  assert.equal(ermittleAenderungen(r.store, r.gemerkt).rechnungen.length, 0);
});

test('Nummern-Doppel: bearbeitete oder bekannte Entwürfe werden nicht umnummeriert', () => {
  const bearbeitet = rechnung('lokal', { number: 'RE-2026-0001' });
  const r = mischeCloud(store([bearbeitet]), {
    rechnungen: [{ clientId: 'c1', data: rechnung('c1', { number: 'RE-2026-0001' }), version: 1 }],
  }, leererZustand('u1'));
  assert.deepEqual(r.store.invoices.map((i) => i.number), ['RE-2026-0001', 'RE-2026-0001']); // die Prüfung meldet das wie bisher
});
