// Cloud-Brücke, Phase F: Angebote im Editor (konto/js/angebote-editor.js, konto/js/bruecke-plus.js)
// und die Einbindung in konto/js/cloud-bruecke.js. Logik mit Fake-API und Fake-localStorage.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from '../config.js';
import { inhaltsHash, ermittleAenderungen, leererZustand } from '../../konto/js/sync-logik.js';
import {
  REGISTER_KEY, ladeRegister, leeresRegister, ohneAngebote, offenesAngebot, fuegeAngebotEin, angebotAenderungen,
  entferneAngebot, raeumeAngeboteAuf, merkeHochgeladen, liegtInCloud, serienVorschlag,
  NEU_KEY, leseNeuHinweis, neuesAngebotAusEntwurf,
} from '../../konto/js/angebote-editor.js';
import { ApiFehler } from '../../konto/js/api.js';

const KONTO = join(REPO_ROOT, 'konto');
const lies = (pfad) => readFileSync(pfad, 'utf8');

// Fake-localStorage für bruecke-plus.js (Node hat keinen)
const speicher = new Map();
globalThis.localStorage = {
  getItem: (k) => (speicher.has(k) ? speicher.get(k) : null),
  setItem: (k, v) => speicher.set(k, String(v)),
  removeItem: (k) => speicher.delete(k),
};
const plus = await import('../../konto/js/bruecke-plus.js');
beforeEach(() => speicher.clear());

const rechnung = (id, mehr = {}) => ({ id, number: `RE-${id}`, status: 'entwurf', customer: { name: 'Kunde', email: 'k@x.de' }, items: [{ description: 'A', unitPrice: '10' }], updatedAt: 1, ...mehr });
const angebotDaten = (mehr = {}) => ({ number: 'AN-2026-001', status: 'entwurf', customer: { name: 'Neu' }, items: [{ description: 'B', unitPrice: '5' }], updatedAt: 2, ...mehr });
const store = (invoices, currentId = invoices[0]?.id) => ({ settings: { company: { name: 'Firma' } }, customers: [], invoices, currentId });

/** Fake-API: antworten[METHODE PFAD] = Wert | Funktion(body) | ApiFehler */
function fakeApi(antworten = {}) {
  const aufrufe = [];
  const fn = async (methode, pfad, body) => {
    aufrufe.push({ methode, pfad, body });
    const a = antworten[`${methode} ${pfad}`];
    const wert = typeof a === 'function' ? a(body, aufrufe) : a;
    if (wert instanceof ApiFehler) throw wert;
    return wert ?? { version: 1 };
  };
  fn.aufrufe = aufrufe;
  return fn;
}

// ---------- angebote-editor.js ----------
test('Register: nur für denselben Nutzer, sonst leer', () => {
  const text = JSON.stringify({ nutzer: 'u1', angebote: { a1: { v: 1, h: 'x', vorher: 'r1' } } });
  assert.deepEqual(ladeRegister(text, 'u1').angebote, { a1: { v: 1, h: 'x', vorher: 'r1' } });
  assert.deepEqual(ladeRegister(text, 'u2'), leeresRegister('u2'));
  assert.deepEqual(ladeRegister('{kaputt', 'u1'), leeresRegister('u1'));
  assert.equal(REGISTER_KEY, 'saldwell:angebote:v1');
});

test('fuegeAngebotEin: Angebot wird offener Eintrag, vorher gemerkt, Eingaben unverändert', () => {
  const s = store([rechnung('r1')]);
  const r = leeresRegister('u1');
  const neu = fuegeAngebotEin(s, { clientId: 'a1', data: angebotDaten(), version: 3 }, r);
  assert.equal(neu.store.currentId, 'a1');
  assert.equal(neu.store.invoices.length, 2);
  assert.equal(neu.store.invoices[1].id, 'a1');
  assert.deepEqual(neu.register.angebote.a1, { v: 3, h: inhaltsHash({ ...angebotDaten(), id: 'a1' }), vorher: 'r1' });
  assert.equal(s.invoices.length, 1);
  assert.deepEqual(r.angebote, {});
  assert.equal(offenesAngebot(neu.store, neu.register), 'a1');
  assert.equal(offenesAngebot(s, neu.register), null);
  // Zweimal öffnen: vorher bleibt die Rechnung
  const nochmal = fuegeAngebotEin(neu.store, { clientId: 'a1', data: angebotDaten({ number: 'AN-2' }), version: 4 }, neu.register);
  assert.equal(nochmal.store.invoices.length, 2);
  assert.equal(nochmal.register.angebote.a1.vorher, 'r1');
});

test('Angebote landen nie im Abgleich der Rechnungen (ohneAngebote vor ermittleAenderungen)', () => {
  const { store: s, register } = fuegeAngebotEin(store([rechnung('r1')]), { clientId: 'a1', data: angebotDaten(), version: 1 }, leeresRegister('u1'));
  const gemerkt = leererZustand('u1');
  const mit = ermittleAenderungen(s, gemerkt);
  assert.ok(mit.rechnungen.some((r) => r.id === 'a1'), 'ohne Filter wäre das Angebot eine Rechnung');
  const ohne = ermittleAenderungen(ohneAngebote(s, register), gemerkt);
  assert.deepEqual(ohne.rechnungen.map((r) => r.id), ['r1']);
  // Auch keine Löschung einer Rechnung mit der id des Angebots
  assert.deepEqual(ohne.loeschen.rechnungen, []);
});

test('angebotAenderungen, merkeHochgeladen', () => {
  let { store: s, register } = fuegeAngebotEin(store([rechnung('r1')]), { clientId: 'a1', data: angebotDaten(), version: 1 }, leeresRegister('u1'));
  assert.deepEqual(angebotAenderungen(s, register), []);
  s = structuredClone(s);
  s.invoices[1].customer.name = 'Geändert';
  const a = angebotAenderungen(s, register);
  assert.equal(a.length, 1);
  assert.equal(a[0].id, 'a1');
  assert.equal(a[0].version, 1);
  register = merkeHochgeladen(register, 'a1', 2, a[0].hash);
  assert.deepEqual(angebotAenderungen(s, register), []);
  assert.equal(register.angebote.a1.v, 2);
});

test('entferneAngebot stellt die vorherige Rechnung wieder her', () => {
  const { store: s, register } = fuegeAngebotEin(store([rechnung('r1'), rechnung('r2')], 'r2'), { clientId: 'a1', data: angebotDaten(), version: 1 }, leeresRegister('u1'));
  const weg = entferneAngebot(s, register, 'a1');
  assert.deepEqual(weg.store.invoices.map((i) => i.id), ['r1', 'r2']);
  assert.equal(weg.store.currentId, 'r2');
  assert.deepEqual(weg.register.angebote, {});
});

test('raeumeAngeboteAuf: offene und ungespeicherte bleiben, Rest geht', () => {
  let { store: s, register } = fuegeAngebotEin(store([rechnung('r1')]), { clientId: 'a1', data: angebotDaten(), version: 1 }, leeresRegister('u1'));
  // Offen: bleibt
  assert.equal(raeumeAngeboteAuf(s, register).geaendert, false);
  // Nicht mehr offen, unverändert: geht
  s = { ...s, currentId: 'r1' };
  const auf = raeumeAngeboteAuf(s, register);
  assert.equal(auf.geaendert, true);
  assert.deepEqual(auf.store.invoices.map((i) => i.id), ['r1']);
  // Nicht offen, aber geändert: bleibt bis zum Hochladen
  const geaendert = structuredClone(s);
  geaendert.invoices[1].customer.name = 'X';
  assert.equal(raeumeAngeboteAuf(geaendert, register).geaendert, false);
  // Gewünscht behalten
  assert.equal(raeumeAngeboteAuf(s, register, 'a1').geaendert, false);
  // Register ohne Gegenstück verschwindet
  const leer = raeumeAngeboteAuf(store([rechnung('r1')]), register);
  assert.deepEqual(leer.register.angebote, {});
});

test('liegtInCloud und serienVorschlag', () => {
  const inv = rechnung('r1', { date: '2026-12-04' });
  assert.equal(liegtInCloud(inv, { rechnungen: { r1: { v: 2, h: inhaltsHash(inv) } } }), true);
  assert.equal(liegtInCloud(inv, { rechnungen: { r1: { v: 2, h: 'alt' } } }), false);
  assert.equal(liegtInCloud(inv, { rechnungen: { r1: { v: null, h: inhaltsHash(inv) } } }), false);
  assert.equal(liegtInCloud(inv, null), false);
  const v = serienVorschlag(inv, '2026-12-04');
  assert.deepEqual(v, { name: 'Kunde', intervall: 'monat', naechstesDatum: '2027-01-04', endDatum: '', modus: 'entwurf', empfaenger: 'k@x.de' });
  assert.equal(serienVorschlag(rechnung('r', { date: '2025-01-01', customer: {} }), '2026-12-04').naechstesDatum, '2026-12-04');
  assert.equal(serienVorschlag({}, '2026-12-04').name, 'Wiederkehrende Rechnung');
});

// ---------- bruecke-plus.js mit Fake-API ----------
test('angeboteVorbereiten: ?angebot= lädt das Angebot und merkt es im Register', async () => {
  const api = fakeApi({ 'GET /api/angebote/a1': { clientId: 'a1', data: angebotDaten(), version: 5, status: 'entwurf' } });
  const s = store([rechnung('r1')]);
  const erg = await plus.angeboteVorbereiten(s, { api, nutzer: 'u1', angebot: 'a1' });
  assert.equal(erg.geaendert, true);
  assert.equal(erg.store.currentId, 'a1');
  const reg = JSON.parse(speicher.get(REGISTER_KEY));
  assert.equal(reg.nutzer, 'u1');
  assert.equal(reg.angebote.a1.v, 5);
  assert.equal(reg.angebote.a1.vorher, 'r1');
  assert.deepEqual(api.aufrufe.map((a) => `${a.methode} ${a.pfad}`), ['GET /api/angebote/a1']);
  // nurRechnungen filtert jetzt das Angebot
  assert.deepEqual(plus.nurRechnungen(erg.store).invoices.map((i) => i.id), ['r1']);
});

test('angeboteVorbereiten: ungültige id oder Fehler ändert nichts', async () => {
  const api = fakeApi({ 'GET /api/angebote/a1': new ApiFehler('weg', 404, 'not_found') });
  const s = store([rechnung('r1')]);
  assert.equal((await plus.angeboteVorbereiten(s, { api, nutzer: 'u1', angebot: 'a1' })).geaendert, false);
  assert.equal((await plus.angeboteVorbereiten(s, { api, nutzer: 'u1', angebot: '../x' })).geaendert, false);
  assert.equal(api.aufrufe.length, 1, 'ungültige id fragt nicht an');
});

test('angeboteHochladen: PUT an /api/angebote mit Version, nie an /api/rechnungen', async () => {
  plus.ladeAngebotsRegister('u1');
  const api = fakeApi({
    'GET /api/angebote/a1': { clientId: 'a1', data: angebotDaten(), version: 1 },
    'PUT /api/angebote/a1': (body) => ({ clientId: 'a1', version: body.version + 1 }),
  });
  const { store: s } = await plus.angeboteVorbereiten(store([rechnung('r1')]), { api, nutzer: 'u1', angebot: 'a1' });
  const geaendert = structuredClone(s);
  geaendert.invoices[1].customer.name = 'Neuer Name';
  assert.equal(await plus.angeboteHochladen(geaendert, api), true);
  const put = api.aufrufe.find((a) => a.methode === 'PUT');
  assert.equal(put.pfad, '/api/angebote/a1');
  assert.equal(put.body.version, 1);
  assert.equal(put.body.data.customer.name, 'Neuer Name');
  assert.ok(!api.aufrufe.some((a) => a.pfad.startsWith('/api/rechnungen')));
  assert.equal(plus.aktuellesRegister().angebote.a1.v, 2);
  // Kein zweites PUT ohne Änderung
  assert.equal(await plus.angeboteHochladen(geaendert, api), true);
  assert.equal(api.aufrufe.filter((a) => a.methode === 'PUT').length, 1);
});

test('angeboteHochladen: 409 mit neuer Version erneut, 401 stoppt, 5xx später, 402 nicht im Takt', async () => {
  plus.ladeAngebotsRegister('u1');
  const start = fakeApi({ 'GET /api/angebote/a1': { clientId: 'a1', data: angebotDaten(), version: 1 } });
  const { store: s } = await plus.angeboteVorbereiten(store([rechnung('r1')]), { api: start, nutzer: 'u1', angebot: 'a1' });
  const geaendert = structuredClone(s);
  geaendert.invoices[1].note = 'neu';

  let versuche = 0;
  const konflikt = fakeApi({
    'PUT /api/angebote/a1': (body) => {
      versuche++;
      if (body.version === 1) return new ApiFehler('conflict', 409, 'conflict', { aktuell: { version: 7 } });
      return { version: 8 };
    },
  });
  assert.equal(await plus.angeboteHochladen(geaendert, konflikt), true);
  assert.equal(versuche, 2);
  assert.equal(plus.aktuellesRegister().angebote.a1.v, 8);

  const g2 = structuredClone(geaendert);
  g2.invoices[1].note = 'nochmal';
  assert.equal(await plus.angeboteHochladen(g2, fakeApi({ 'PUT /api/angebote/a1': new ApiFehler('x', 401, 'auth') })), 'gestoppt');
  assert.equal(await plus.angeboteHochladen(g2, fakeApi({ 'PUT /api/angebote/a1': new ApiFehler('x', 503, 'down') })), false);
});

// ---------- Einbindung in cloud-bruecke.js ----------
test('cloud-bruecke.js: Angebote aus dem Abgleich der Rechnungen heraus, Register vor dem ersten Abgleich', () => {
  const js = lies(join(KONTO, 'js', 'cloud-bruecke.js'));
  assert.match(js, /ermittleAenderungen\(nurRechnungen\(store\), gemerkt\)/);
  assert.doesNotMatch(js, /ermittleAenderungen\(store,/);
  assert.match(js, /angeboteHochladen\(store, api\)/);
  // Register laden, bevor ladeAusCloud oder abgleich etwas hochladen kann
  const iRegister = js.indexOf('ladeAngebotsRegister(ich.user.id)');
  assert.ok(iRegister > 0);
  assert.ok(iRegister < js.indexOf('await ladeAusCloud(ich.user.id)'));
  assert.ok(iRegister < js.indexOf('await abgleich();'));
  // Knöpfe nur angemeldet und bestätigt: startePlus steht nach den Rückkehr-Zweigen
  assert.ok(js.indexOf('startePlus(') > js.indexOf("if (!ich.user.emailVerified)"));
  // ?angebot= wird wie ?rechnung= aus der Adresse entfernt
  assert.match(js, /searchParams\.delete\('angebot'\)/);
  // Neue Stilversion, weil bruecke.css lange gecacht wird
  assert.match(js, /bruecke\.css\?v=6/);
  // Auftrag aus der Adresse (?kunde= kurz nach ?neu=angebot) geht nicht im Schutz gegen Neuladen verloren
  assert.match(js, /darfNeuLaden\(\{ auftrag \}\)/);
  assert.match(js, /const einmalig = auftrag && !auftragInAdresse\(\)/);
  assert.match(js, /raeumeAngeboteNach\(neu\)/);
  assert.match(js, /behalteAngeboteFuer\(store, registerVorher\)/);
  // Konto-Knopf bzw. „Anmelden“ in der Kopfzeile der App, nie über Eingabefeldern oder der Summenleiste
  assert.match(js, /function setzeInKopf\(knopf\)/);
  assert.match(js, /querySelector\('\.topbar-actions'\)/);
});

test('bruecke-plus.js: „Zur Übersicht“ zuerst im Menü, Beschriftungen im Angebot', () => {
  const js = lies(join(KONTO, 'js', 'bruecke-plus.js'));
  const iUebersicht = js.indexOf("punkt('Zur Übersicht', SYMBOL.uebersicht, { href: ROUTEN.seiteUebersicht })");
  assert.ok(iUebersicht > 0 && iUebersicht < js.indexOf('    menueAngebot,\n'));
  // Keine Prüf-Ampel mehr im Editor (Surhay: Formular ist vorgegeben, die Ampel war nur Rauschen)
  assert.doesNotMatch(js, /ampel/i);
  assert.match(js, /'aria-label': 'Dokumente anzeigen'/);
  const css = lies(join(KONTO, 'css', 'bruecke.css'));
  // „Anmelden“ bleibt fest (kein position: relative mehr für .sw-cloud--anmelden am Handy)
  assert.doesNotMatch(css, /\.sw-cloud--anmelden[^{]*\{[^}]*position: relative/);
});

test('bruecke-plus.js: nur vorhandene Elemente der App, keine Änderung an web/', () => {
  const js = lies(join(KONTO, 'js', 'bruecke-plus.js'));
  assert.match(js, /querySelector\('\.topbar-actions'\)/);
  assert.doesNotMatch(js, /\/web\//);
  // Angebote nie an /api/rechnungen
  assert.doesNotMatch(js, /api\/rechnungen/);
  const css = lies(join(KONTO, 'css', 'bruecke.css'));
  for (const klasse of ['.sw-menue', '.sw-leiste', '.sw-serie', '.sw-meldung']) assert.ok(css.includes(klasse), klasse);
  assert.ok(!css.includes('.sw-ampel'));
  assert.match(css, /@media \(max-width: 360px\)/);
  assert.match(css, /prefers-reduced-motion/);
  assert.doesNotMatch(css, /content:\s*"[^"]*[–—]/);
});

// ---------- Direkte Wege (/?neu=angebot, /?neu=serie) ----------
const leer = (id) => ({ id, number: `RE-${id}`, status: 'entwurf', customer: { name: '' }, items: [{ description: '', unitPrice: '' }], updatedAt: 1 });

test('leseNeuHinweis: nur frisch, mit bekanntem Weg und id', () => {
  const jetzt = 1_000_000;
  assert.deepEqual(leseNeuHinweis(JSON.stringify({ weg: 'angebot', id: 'e1', zeit: jetzt - 1000 }), jetzt), { weg: 'angebot', id: 'e1' });
  assert.deepEqual(leseNeuHinweis(JSON.stringify({ weg: 'serie', id: 'e1', zeit: jetzt }), jetzt), { weg: 'serie', id: 'e1' });
  assert.equal(leseNeuHinweis(JSON.stringify({ weg: 'angebot', id: 'e1', zeit: jetzt - 200_000 }), jetzt), null, 'zu alt');
  assert.equal(leseNeuHinweis(JSON.stringify({ weg: 'storno', id: 'e1', zeit: jetzt }), jetzt), null);
  assert.equal(leseNeuHinweis(JSON.stringify({ weg: 'angebot', zeit: jetzt }), jetzt), null);
  assert.equal(leseNeuHinweis('kaputt', jetzt), null);
  assert.equal(leseNeuHinweis(null, jetzt), null);
});

test('neuesAngebotAusEntwurf: frischer Entwurf wird zum offenen Angebot, ohne gleich hochzuladen', () => {
  const s = store([rechnung('r1'), leer('e1')], 'e1');
  const r = neuesAngebotAusEntwurf(s, leeresRegister('u1'), { entwurfId: 'e1', id: 'a9', nummer: 'AN-2026-004', jetzt: 5 });
  assert.equal(r.store.currentId, 'a9');
  assert.deepEqual(r.store.invoices.map((i) => i.id), ['r1', 'a9'], 'der leere Entwurf verschwindet');
  const a = r.store.invoices.find((i) => i.id === 'a9');
  assert.equal(a.number, 'AN-2026-004');
  assert.equal(a.status, 'entwurf');
  assert.equal(offenesAngebot(r.store, r.register), 'a9');
  assert.deepEqual(angebotAenderungen(r.store, r.register), [], 'leer: erst nach der ersten Eingabe nach oben');
  assert.deepEqual(ohneAngebote(r.store, r.register).invoices.map((i) => i.id), ['r1']);
  assert.equal(s.invoices.length, 2, 'Eingabe unverändert');
});

test('neuesAngebotAusEntwurf: Entwurf in der Cloud bleibt, Inhalt geht gleich nach oben, sonst nichts', () => {
  const voll = { ...rechnung('e1'), id: 'e1' };
  const r = neuesAngebotAusEntwurf(store([voll], 'e1'), leeresRegister('u1'), { entwurfId: 'e1', id: 'a9', nummer: 'AN-2026-001', bekannt: true });
  assert.deepEqual(r.store.invoices.map((i) => i.id), ['e1', 'a9']);
  assert.equal(r.register.angebote.a9.vorher, 'e1');
  assert.equal(angebotAenderungen(r.store, r.register).length, 1);
  // nicht mehr offen, schon abgeschlossen oder schon ein Angebot: nichts tun
  assert.equal(neuesAngebotAusEntwurf(store([leer('e1'), rechnung('r1')], 'r1'), leeresRegister('u1'), { entwurfId: 'e1', id: 'a9', nummer: 'x' }), null);
  assert.equal(neuesAngebotAusEntwurf(store([{ ...leer('e1'), status: 'erstellt' }], 'e1'), leeresRegister('u1'), { entwurfId: 'e1', id: 'a9', nummer: 'x' }), null);
  assert.equal(neuesAngebotAusEntwurf(store([leer('e1')], 'e1'), { nutzer: 'u1', angebote: { e1: { v: 1, h: 'x' } } }, { entwurfId: 'e1', id: 'a9', nummer: 'x' }), null);
});

test('angeboteVorbereiten: neu=angebot holt die nächste Nummer und öffnet das neue Angebot', async () => {
  const api = fakeApi({ 'GET /api/angebote': { angebote: [{ id: 'x', nummer: `AN-${new Date().getFullYear()}-007` }] } });
  const s = store([rechnung('r1'), leer('e1')], 'e1');
  const erg = await plus.angeboteVorbereiten(s, { api, nutzer: 'u1', neu: { weg: 'angebot', id: 'e1' } });
  assert.equal(erg.geaendert, true);
  const offen = erg.store.invoices.find((i) => i.id === erg.store.currentId);
  assert.match(offen.number, /^AN-\d{4}-\d{3}$/);
  assert.notEqual(offen.id, 'e1');
  assert.ok(JSON.parse(speicher.get(REGISTER_KEY)).angebote[offen.id], 'im Register');
  assert.deepEqual(api.aufrufe.map((a) => `${a.methode} ${a.pfad}`), ['GET /api/angebote'], 'kein PUT für ein leeres Angebot');
});

test('angeboteVorbereiten: neu=angebot bei 402 ändert nichts', async () => {
  const api = fakeApi({ 'GET /api/angebote': new ApiFehler('Tarif', 402, 'plan_required') });
  const s = store([leer('e1')], 'e1');
  const erg = await plus.angeboteVorbereiten(s, { api, nutzer: 'u1', neu: { weg: 'angebot', id: 'e1' } });
  assert.equal(erg.geaendert, false);
  assert.equal(erg.store.currentId, 'e1');
});

test('nimmNeuHinweis: genau einmal und nur für den passenden Weg', () => {
  const ss = new Map();
  globalThis.sessionStorage = { getItem: (k) => (ss.has(k) ? ss.get(k) : null), setItem: (k, v) => ss.set(k, String(v)), removeItem: (k) => ss.delete(k) };
  try {
    ss.set(NEU_KEY, JSON.stringify({ weg: 'serie', id: 'e1', zeit: Date.now() }));
    assert.equal(plus.nimmNeuHinweis('angebot'), null);
    assert.ok(ss.has(NEU_KEY), 'bleibt für die Serie liegen');
    assert.deepEqual(plus.nimmNeuHinweis('serie'), { weg: 'serie', id: 'e1' });
    assert.equal(plus.nimmNeuHinweis('serie'), null, 'nur einmal');
    ss.set(NEU_KEY, 'kaputt');
    assert.equal(plus.nimmNeuHinweis('serie'), null);
    assert.ok(!ss.has(NEU_KEY), 'kaputter Hinweis wird entfernt');
  } finally {
    delete globalThis.sessionStorage;
  }
});
