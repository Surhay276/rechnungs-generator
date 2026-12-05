// Übernahme der Gastdaten in der Einrichtung (konto/js/gast-uebernahme.js) und die Texte dazu
// (einrichtung-logik.js): mit einer kleinen Nachbildung der Cloud-Routen, ohne Datenbank.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { uebernimmGastDaten, merkeEinstellungen, uebernimmGastFirma, gastFirmaOffen } from '../../konto/js/gast-uebernahme.js';
import { berechneSchritte } from '../einrichtung/schritte.js';
import {
  ablauf, uebernahmeText, uebernahmeHinweis, hatAbgelegt, holeAbgelegtZurueck, merkeWahl, gespeicherteWahl,
  ABGELEGT_KEY, UEBERNAHME_KEY,
} from '../../konto/js/einrichtung-logik.js';
import { STORE_KEY, CLOUD_KEY, ladeZustand, ermittleAenderungen, inhaltsHash } from '../../konto/js/sync-logik.js';

function speicher(start = {}) {
  const m = new Map(Object.entries(start));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    map: m,
  };
}

const fehler = (status, code, daten = {}) => Object.assign(new Error(code), { status, code, daten: { code, ...daten } });

/** Nachbildung von PUT /api/firma/einstellungen, /api/kunden/:id, /api/rechnungen/:id (nur Neuanlage). */
function cloud({ monatsGrenze = 3, offline = false, drosselAb = Infinity } = {}) {
  const c = { rechnungen: new Map(), kunden: new Map(), settings: null, version: 0, aufrufe: 0 };
  c.api = async (methode, pfad, body) => {
    c.aufrufe += 1;
    if (offline) throw fehler(0, 'network');
    if (c.aufrufe > drosselAb) throw fehler(429, 'rate_limited');
    if (pfad === '/api/firma/einstellungen') {
      if (body.version !== c.version) throw fehler(409, 'conflict');
      c.settings = body.settings; c.version += 1;
      return { settingsVersion: c.version };
    }
    const [, , art, id] = pfad.split('/');
    const tabelle = art === 'kunden' ? c.kunden : c.rechnungen;
    if (tabelle.has(id)) throw fehler(409, art === 'rechnungen' && tabelle.get(id).status === 'erstellt' ? 'locked' : 'conflict');
    if (art === 'rechnungen' && body.data.status === 'erstellt') {
      const erstellt = [...c.rechnungen.values()].filter((r) => r.status === 'erstellt').length;
      if (erstellt >= monatsGrenze) throw fehler(402, 'free_limit', { plan: 'free', grenze: monatsGrenze, upgradeUrl: 'https://saldwell.de/preise/' });
    }
    tabelle.set(id, structuredClone(body.data));
    return { clientId: id, version: 1, status: body.data.status };
  };
  return c;
}

const rechnung = (id, status = 'entwurf') => ({
  id, status, number: `RE-${id}`, customer: { name: 'Kunde A' }, items: [{ description: 'Beratung', unitPrice: '100' }], updatedAt: 1,
});

const gast = (over = {}) => JSON.stringify({
  settings: { company: { name: 'Gast GmbH' } },
  customers: [{ id: 'k1', name: 'Kunde A' }, { id: 'k2', name: 'Kunde B' }],
  invoices: [rechnung('r1', 'erstellt'), rechnung('r2'), rechnung('r3'),
    { id: 'r4', status: 'entwurf', customer: { name: '' }, items: [{ description: '', unitPrice: '' }] }],
  currentId: 'r4',
  ...over,
});

test('übernimmt Firmendaten, Kunden und Rechnungen; leere Entwürfe nicht; Brücke findet danach nichts', async () => {
  const s = speicher({ [STORE_KEY]: gast() });
  const c = cloud();
  const fort = [];
  const e = await uebernimmGastDaten({ api: c.api, storage: s, nutzer: 'u1', cloudFirma: { settings: null, settingsVersion: 0 }, fortschritt: (f, g) => fort.push([f, g]) });
  assert.equal(e.rechnungen, 3);
  assert.equal(e.kunden, 2);
  assert.equal(e.einstellungen, true);
  assert.equal(e.unterbrochen, false);
  assert.equal(c.rechnungen.size, 3);
  assert.equal(c.settings.company.name, 'Gast GmbH');
  assert.deepEqual(fort.at(-1), [6, 6]);
  // Gemerkter Stand im Format der Brücke: nichts mehr hochzuladen
  const gemerkt = ladeZustand(s.getItem(CLOUD_KEY), 'u1');
  const a = ermittleAenderungen(JSON.parse(s.getItem(STORE_KEY)), gemerkt);
  assert.deepEqual([a.rechnungen.length, a.kunden.length, a.einstellungen], [0, 0, null]);
  assert.equal(gemerkt.rechnungen.r1.status, 'erstellt');
  // Speicher der App unverändert
  assert.equal(s.getItem(STORE_KEY), gast());
  // Zweiter Lauf: nichts Neues, keine Anfrage
  const vorher = c.aufrufe;
  const e2 = await uebernimmGastDaten({ api: c.api, storage: s, nutzer: 'u1', cloudFirma: { settings: c.settings, settingsVersion: c.version } });
  assert.equal(e2.rechnungen + e2.kunden, 0);
  assert.equal(c.aufrufe, vorher);
});

test('Monatsgrenze: Rest bleibt im Browser, Brücke versucht es später neu (limit), ohne zweiten Hinweis', async () => {
  const invoices = ['a', 'b', 'c', 'd', 'e'].map((id) => rechnung(id, 'erstellt'));
  const s = speicher({ [STORE_KEY]: gast({ invoices, customers: [] }) });
  const c = cloud();
  const e = await uebernimmGastDaten({ api: c.api, storage: s, nutzer: 'u1' });
  assert.equal(e.rechnungen, 3);
  assert.deepEqual(e.imBrowser, { rechnungen: 2, kunden: 0 });
  assert.equal(e.grenze.code, 'free_limit');
  const gemerkt = ladeZustand(s.getItem(CLOUD_KEY), 'u1');
  assert.equal(gemerkt.rechnungen.d.limit, true);
  assert.equal(gemerkt.hinweis.e, true);
  assert.equal(JSON.parse(s.getItem(STORE_KEY)).invoices.length, 5);
  const h = uebernahmeHinweis(e);
  assert.match(h.text, /^Du hast diesen Monat 3 Rechnungen in der Cloud erstellt\. 2 Rechnungen bleiben sicher in deinem Browser\./);
  assert.equal(h.link.text, 'Plus ansehen');
});

test('offline: nichts verloren, unterbrochen, alles bleibt im Browser', async () => {
  const s = speicher({ [STORE_KEY]: gast() });
  const e = await uebernimmGastDaten({ api: cloud({ offline: true }).api, storage: s, nutzer: 'u1' });
  assert.equal(e.unterbrochen, true);
  assert.deepEqual(e.imBrowser, { rechnungen: 3, kunden: 2 });
  assert.equal(s.getItem(STORE_KEY), gast());
  assert.match(uebernahmeHinweis(e).text, /beim nächsten Öffnen des Editors/);
});

test('Drosselung: wartet und macht weiter', async () => {
  const s = speicher({ [STORE_KEY]: gast() });
  let gewartet = 0;
  const c = cloud({ drosselAb: 3 });
  const api = async (...a) => {
    try { return await c.api(...a); } catch (err) { if (err.status === 429) c.aufrufe = 0; throw err; }
  };
  const e = await uebernimmGastDaten({ api, storage: s, nutzer: 'u1', warte: async () => { gewartet += 1; } });
  assert.ok(gewartet >= 1);
  assert.equal(e.rechnungen + e.kunden, 5);
});

test('schon in der Cloud (409): nichts überschrieben, die Brücke mischt später', async () => {
  const s = speicher({ [STORE_KEY]: gast() });
  const c = cloud();
  c.rechnungen.set('r2', { ...rechnung('r2'), number: 'ANDERS' });
  const e = await uebernimmGastDaten({ api: c.api, storage: s, nutzer: 'u1' });
  assert.equal(e.schonDa, 1);
  assert.equal(c.rechnungen.get('r2').number, 'ANDERS');
  assert.equal(ladeZustand(s.getItem(CLOUD_KEY), 'u1').rechnungen.r2, undefined);
});

test('andere Ablehnung (z. B. Nummer vergeben): bleibt im Browser, zählt nicht als schon da', async () => {
  const s = speicher({ [STORE_KEY]: gast({ customers: [] }) });
  const c = cloud();
  const api = async (m, pfad, body) => {
    if (pfad.endsWith('/r1')) throw fehler(409, 'number_taken');
    return c.api(m, pfad, body);
  };
  const e = await uebernimmGastDaten({ api, storage: s, nutzer: 'u1' });
  assert.equal(e.schonDa, 0);
  assert.equal(e.rechnungen, 2);
  assert.deepEqual(e.imBrowser, { rechnungen: 1, kunden: 0 });
  assert.equal(uebernahmeHinweis(e).text, '1 Rechnung bleibt sicher in deinem Browser.');
});

test('Konto hat schon Firmendaten: die gelten, auch in der App, und werden nicht überschrieben', async () => {
  const s = speicher({ [STORE_KEY]: gast() });
  const c = cloud();
  const cloudSettings = { company: { name: 'Konto GmbH' } };
  c.settings = cloudSettings; c.version = 4;
  const e = await uebernimmGastDaten({ api: c.api, storage: s, nutzer: 'u1', cloudFirma: { settings: cloudSettings, settingsVersion: 4 } });
  assert.equal(e.einstellungen, false);
  assert.equal(c.settings.company.name, 'Konto GmbH');
  assert.equal(JSON.parse(s.getItem(STORE_KEY)).settings.company.name, 'Konto GmbH');
  const g = ladeZustand(s.getItem(CLOUD_KEY), 'u1');
  assert.deepEqual(g.einstellungen, { v: 4, h: inhaltsHash(cloudSettings) });
});

test('merkeEinstellungen: Stand wie die Brücke ihn merkt', () => {
  const s = speicher();
  assert.equal(merkeEinstellungen(s, 'u1', { company: { name: 'X' } }, 7), true);
  assert.equal(ladeZustand(s.getItem(CLOUD_KEY), 'u1').einstellungen.v, 7);
  assert.equal(merkeEinstellungen(s, '', {}, 1), false);
});

test('uebernahmeText und uebernahmeHinweis', () => {
  assert.equal(uebernahmeText({ rechnungen: 3, kunden: 2 }), '3 Rechnungen und 2 Kunden übernommen');
  assert.equal(uebernahmeText({ rechnungen: 1, kunden: 1 }), '1 Rechnung und 1 Kunde übernommen');
  assert.equal(uebernahmeText({ kunden: 2 }), '2 Kunden übernommen');
  assert.equal(uebernahmeText({ einstellungen: true }), 'Deine Firmendaten übernommen');
  assert.equal(uebernahmeText({ rechnungen: 3, kunden: 2, einstellungen: true }), '3 Rechnungen, 2 Kunden und deine Firmendaten übernommen');
  assert.equal(uebernahmeText({ rechnungen: 1, einstellungen: true }), '1 Rechnung und deine Firmendaten übernommen');
  assert.equal(uebernahmeText({ schonDa: 2 }), 'Deine Daten sind schon in deinem Konto');
  assert.equal(uebernahmeHinweis({ imBrowser: { rechnungen: 0, kunden: 0 } }), null);
  assert.equal(uebernahmeHinweis({ imBrowser: { rechnungen: 1, kunden: 0 }, grenze: { code: 'draft_limit', grenze: 20 } }).text,
    'In der Cloud liegen schon 20 offene Entwürfe. 1 Rechnung bleibt sicher in deinem Browser.');
  assert.match(uebernahmeHinweis({ imBrowser: { rechnungen: 2, kunden: 0 }, grenze: { code: 'plan_limit', plan: 'pro', grenze: 800 } }).text, /kontakt@saldwell\.com/);
  for (const t of [uebernahmeText({ rechnungen: 2 }), uebernahmeHinweis({ imBrowser: { rechnungen: 2, kunden: 1 }, unterbrochen: true }).text]) {
    assert.doesNotMatch(t, /[–—]/);
  }
});

test('holeAbgelegtZurueck: nach "Neu starten" zurück, aber nie über neue Daten', () => {
  const s = speicher({ [STORE_KEY]: gast() });
  assert.equal(merkeWahl(s, 'nein'), true);
  assert.equal(hatAbgelegt(s), true);
  assert.equal(holeAbgelegtZurueck(s), true);
  assert.equal(s.getItem(STORE_KEY), gast());
  assert.equal(s.getItem(ABGELEGT_KEY), null);
  assert.equal(gespeicherteWahl(s), 'ja');
  assert.equal(hatAbgelegt(s), false);
  assert.equal(holeAbgelegtZurueck(s), false);
  // App hat inzwischen eigene Daten: nichts überschreiben
  const s2 = speicher({ [STORE_KEY]: gast() });
  merkeWahl(s2, 'nein');
  s2.setItem(STORE_KEY, gast({ invoices: [rechnung('neu')] }));
  assert.equal(holeAbgelegtZurueck(s2), false);
  assert.equal(s2.getItem(UEBERNAHME_KEY), 'nein');
  assert.ok(s2.getItem(ABGELEGT_KEY));
});

// ---------- Firmendaten aus der Gratis-App nicht noch einmal abfragen ----------
// Weg: Gast gibt Name, Anschrift und Steuernummer ein, registriert sich, landet auf Einrichtung bzw. Übersicht.
// Die Firmendaten gehen vorab ins Konto; danach fragt weder die Einrichtung noch die Karte sie noch einmal.

const VOLL = { company: { name: 'Gast GmbH', street: 'Hauptstr. 1', zip: '10115', city: 'Berlin', country: 'DE', taxId: '12/345/67890' } };

test('Gast-Firmendaten: vollständig vorab ins Konto, Einrichtung und Karte überspringen sie', async () => {
  const s = speicher({ [STORE_KEY]: gast({ settings: VOLL }) });
  const c = cloud();
  assert.equal(gastFirmaOffen(s, 'u1'), true);
  // Vorher: Karte rechnet mit leerem Konto, Firmendaten wären offen
  assert.equal(berechneSchritte({ settings: c.settings }).schritte.find((x) => x.key === 'firma').erledigt, false);
  const neu = await uebernimmGastFirma({ api: c.api, storage: s, nutzer: 'u1', cloudFirma: { settings: null, settingsVersion: 0 } });
  assert.equal(neu.settingsVersion, 1);
  assert.equal(c.settings.company.taxId, '12/345/67890');
  assert.equal(c.aufrufe, 1, 'nur die Einstellungen, keine Rechnungen oder Kunden');
  // Danach: Karte zeigt die Firma als erledigt, die Einrichtung fragt nur noch die Bankverbindung
  assert.equal(berechneSchritte({ settings: c.settings }).schritte.find((x) => x.key === 'firma').erledigt, true);
  assert.deepEqual(ablauf({ mitUebernahme: false, settings: c.settings }), ['bezahlung']);
  // Gemerkt: kein zweites Hochladen, die Brücke sieht keinen Unterschied
  assert.equal(gastFirmaOffen(s, 'u1'), false);
  assert.equal(ermittleAenderungen(JSON.parse(s.getItem(STORE_KEY)), ladeZustand(s.getItem(CLOUD_KEY), 'u1')).einstellungen, null);
  assert.equal(await uebernimmGastFirma({ api: c.api, storage: s, nutzer: 'u1', cloudFirma: { settings: null, settingsVersion: 1 } }), null);
  assert.equal(c.aufrufe, 1);
});

test('Gast-Firmendaten: nicht bei „Neu starten“, unvollständig, vorhandener Konto-Firma oder offline', async () => {
  const c = cloud();
  const nein = speicher({ [STORE_KEY]: gast({ settings: VOLL }), [UEBERNAHME_KEY]: 'nein' });
  assert.equal(gastFirmaOffen(nein, 'u1'), false);
  assert.equal(await uebernimmGastFirma({ api: c.api, storage: nein, nutzer: 'u1' }), null);
  const halb = speicher({ [STORE_KEY]: gast() }); // nur der Name
  assert.equal(gastFirmaOffen(halb, 'u1'), false);
  const voll = speicher({ [STORE_KEY]: gast({ settings: VOLL }) });
  const eigene = { settings: { company: { name: 'Konto GmbH' } }, settingsVersion: 3 };
  assert.equal(await uebernimmGastFirma({ api: c.api, storage: voll, nutzer: 'u1', cloudFirma: eigene }), null);
  assert.equal(c.aufrufe, 0);
  const weg = cloud({ offline: true });
  assert.equal(await uebernimmGastFirma({ api: weg.api, storage: voll, nutzer: 'u1' }), null, 'wirft nicht');
  assert.equal(gastFirmaOffen(voll, 'u1'), true, 'beim nächsten Mal neuer Versuch');
});
