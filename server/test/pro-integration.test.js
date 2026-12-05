// Ende-zu-Ende-Test der Phase G mit der echten App (buildApp mit Konto, CSRF, Rollen-Hook und allen Plugins):
// Inhaber lädt Mitarbeiter und Steuerberater ein, Mitarbeiter sieht die Rechnungen der Firma, eine fremde
// Person sieht nur ihre eigene Firma, Steuerberater liest und exportiert DATEV, darf aber nichts ändern,
// Inhaber legt eine zweite Firma an und wechselt, Mahnung als Vorschau.
// Läuft nur mit DB_HOST und einem DB_NAME mit "test", sonst übersprungen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { createMemoryMailer } from '../mail/index.js';
import { archivAufraeumen } from './archiv-aufraeumen.js';
import { sampleSettings, sampleInvoice } from '../../shared/samples.mjs';
import { finalizeInvoice } from '../../shared/lock.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

const ORIGIN = 'http://localhost';
const PASSWORT = 'ein sehr gutes Passwort 123';
let pool;
let app;
let mailer;
const firmen = new Set();
const nutzer = new Set();

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 6 });
  mailer = createMemoryMailer();
  app = await buildApp({ logger: false, db: { pool, ping: async () => {} }, mailer, appOrigin: ORIGIN });
  await app.ready();
});

after(async () => {
  if (SKIP) return;
  await app.close();
  try {
    const ids = [...firmen];
    for (const id of ids) {
      for (const t of ['dunning_notices', 'invoice_payments', 'mail_sends', 'datev_exports', 'company_invites']) {
        await pool.query(`DELETE FROM ${t} WHERE company_id = ?`, [id]).catch(() => {});
      }
    }
    if (ids.length) await archivAufraeumen(pool, ids);
    for (const id of ids) {
      for (const t of ['customers', 'audit_log', 'company_members']) await pool.query(`DELETE FROM ${t} WHERE company_id = ?`, [id]).catch(() => {});
      await pool.query('DELETE FROM companies WHERE id = ?', [id]).catch(() => {});
    }
    for (const id of nutzer) {
      await pool.query('DELETE FROM sessions WHERE user_id = ?', [id]).catch(() => {});
      await pool.query('DELETE FROM users WHERE id = ?', [id]).catch(() => {});
    }
  } finally {
    await pool.end();
  }
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

/** Kleine Hilfe: Anfragen mit dem Cookie einer Person. */
function person(cookie = null) {
  const p = {
    cookie,
    fragen: (method, url, payload) => app.inject({
      method, url, payload, headers: { origin: ORIGIN, ...(p.cookie ? { cookie: p.cookie } : {}) },
    }),
  };
  return p;
}
const keks = (antwort) => String(antwort.headers['set-cookie']).split(';')[0];

async function registrieren(firma) {
  const email = `pro-${randomUUID().slice(0, 8)}@example.test`;
  const reg = await app.inject({ method: 'POST', url: '/api/konto/registrieren', payload: { email, passwort: PASSWORT, firma, zustimmung: true, datenschutz: true }, headers: { origin: ORIGIN } });
  assert.equal(reg.statusCode, 201, reg.body);
  const [[u]] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
  nutzer.add(u.id);
  await pool.query('UPDATE users SET email_verified_at = NOW(3) WHERE id = ?', [u.id]);
  const [[m]] = await pool.query('SELECT company_id FROM company_members WHERE user_id = ?', [u.id]);
  firmen.add(m.company_id);
  const an = await app.inject({ method: 'POST', url: '/api/konto/anmelden', payload: { email, passwort: PASSWORT }, headers: { origin: ORIGIN } });
  assert.equal(an.statusCode, 200, an.body);
  return { email, userId: u.id, companyId: m.company_id, ...person(keks(an)) };
}

async function rechnungAbschliessen(p, nummer) {
  const settings = sampleSettings();
  settings.company.email = 'buchhaltung@pro.example';
  const fv = (await p.fragen('GET', '/api/firma')).json().settingsVersion;
  const e = await p.fragen('PUT', '/api/firma/einstellungen', { settings, version: fv });
  assert.equal(e.statusCode, 200, e.body);
  const inv = sampleInvoice();
  inv.id = randomUUID();
  inv.number = nummer;
  inv.date = '2026-11-02';
  inv.paymentDays = 'custom';
  inv.dueDate = '2026-11-16';
  inv.customer = { ...inv.customer, email: 'kunde@example.com' };
  const fertig = finalizeInvoice(inv, settings, { now: Date.parse('2026-11-02T09:00:00Z') });
  const r = await p.fragen('PUT', `/api/rechnungen/${inv.id}`, { data: fertig });
  assert.equal(r.statusCode, 200, r.body);
  return inv.id;
}

/** Einladung schicken und den Token aus der Mail lesen. */
async function einladen(inhaber, email, role) {
  mailer.outbox.length = 0;
  const r = await inhaber.fragen('POST', '/api/team/einladungen', { email, role });
  assert.equal(r.statusCode, 201, r.body);
  const mail = mailer.outbox.find((m) => m.to === email);
  assert.ok(mail, 'Einladungsmail fehlt');
  const token = /einladung\.html#token=([A-Za-z0-9_-]+)/.exec(mail.text)?.[1];
  assert.ok(token, mail.text);
  return token;
}

async function mitEinladungRegistrieren(token) {
  const p = person();
  const r = await p.fragen('POST', '/api/team/einladung/registrieren', { token, passwort: PASSWORT, zustimmung: true, datenschutz: true });
  assert.equal(r.statusCode, 201, r.body);
  p.cookie = keks(r);
  const ich = (await p.fragen('GET', '/api/konto/ich')).json();
  nutzer.add(ich.user.id);
  return Object.assign(p, { ich });
}

dbTest('Phase G von Anfang bis Ende', async () => {
  const inhaber = await registrieren('Pro GmbH');
  const rechnung = await rechnungAbschliessen(inhaber, 'RE-2026-0101');
  const fremd = await registrieren('Andere GmbH');

  // Mitarbeiter: Einladung mit neuem Konto, sieht danach die Rechnungen der Firma
  const mitarbeiterMail = `team-${randomUUID().slice(0, 8)}@example.test`;
  const tokenM = await einladen(inhaber, mitarbeiterMail, 'member');
  const ansicht = await person().fragen('GET', `/api/team/einladung/${tokenM}`);
  assert.equal(ansicht.statusCode, 200, ansicht.body);
  const mitarbeiter = await mitEinladungRegistrieren(tokenM);
  assert.equal(mitarbeiter.ich.company.id, inhaber.companyId);
  assert.equal(mitarbeiter.ich.company.role, 'member');
  const listeM = (await mitarbeiter.fragen('GET', '/api/rechnungen')).json();
  assert.ok(JSON.stringify(listeM).includes(rechnung), 'Mitarbeiter sieht die Rechnung der Firma');
  // Mitarbeiter darf kein Team verwalten
  const verboten = await mitarbeiter.fragen('POST', '/api/team/einladungen', { email: 'x@example.test', role: 'member' });
  assert.equal(verboten.statusCode, 403, verboten.body);

  // Fremde Person sieht nur ihre eigene Firma
  const listeF = await fremd.fragen('GET', '/api/rechnungen');
  assert.equal(listeF.statusCode, 200, listeF.body);
  assert.ok(!listeF.body.includes(rechnung), 'fremde Firma sieht die Rechnung nicht');
  const direkt = await fremd.fragen('GET', `/api/rechnungen/${rechnung}`);
  assert.equal(direkt.statusCode, 404, direkt.body);
  const wechsel = await fremd.fragen('PUT', '/api/firmen/aktiv', { companyId: inhaber.companyId });
  assert.equal(wechsel.statusCode, 404, 'kein Wechsel in eine fremde Firma');

  // Steuerberater: liest, exportiert, ändert nichts
  const beraterMail = `stb-${randomUUID().slice(0, 8)}@example.test`;
  const tokenS = await einladen(inhaber, beraterMail, 'accountant');
  const berater = await mitEinladungRegistrieren(tokenS);
  assert.equal(berater.ich.company.role, 'accountant');
  assert.equal(berater.ich.rechte.schreiben, false);
  assert.ok((await berater.fragen('GET', '/api/rechnungen')).body.includes(rechnung));
  const schreiben = await berater.fragen('DELETE', `/api/rechnungen/${rechnung}`);
  assert.equal(schreiben.statusCode, 403, schreiben.body);
  assert.equal(schreiben.json().code, 'read_only');
  const datevSchreiben = await berater.fragen('PUT', '/api/datev/einstellungen', { beraternummer: 1234567 });
  assert.equal(datevSchreiben.statusCode, 403, datevSchreiben.body);

  // DATEV: Inhaber stellt ein, Steuerberater lädt den Export
  const ein = await inhaber.fragen('PUT', '/api/datev/einstellungen', { beraternummer: 1234567, mandantennummer: 4711, kontenrahmen: 'SKR03' });
  assert.equal(ein.statusCode, 200, ein.body);
  const vorschau = await berater.fragen('GET', '/api/datev/vorschau?von=2026-11-01&bis=2026-11-30');
  assert.equal(vorschau.statusCode, 200, vorschau.body);
  assert.equal(vorschau.json().anzahl, 1, vorschau.body);
  const exp = await berater.fragen('GET', '/api/datev/export?von=2026-11-01&bis=2026-11-30&art=buchungen');
  assert.equal(exp.statusCode, 200, exp.body);
  assert.match(String(exp.headers['content-disposition']), /EXTF_Buchungsstapel/);
  assert.equal(exp.rawPayload.subarray(0, 6).toString('latin1'), '"EXTF"');
  const zip = await berater.fragen('GET', '/api/datev/export?von=2026-11-01&bis=2026-11-30');
  assert.equal(zip.statusCode, 200, zip.body);
  assert.equal(zip.rawPayload.subarray(0, 2).toString('latin1'), 'PK');

  // Mahnung: Stand und PDF-Vorschau der überfälligen Rechnung
  const mahn = await inhaber.fragen('GET', `/api/mahnungen/${rechnung}`);
  assert.equal(mahn.statusCode, 200, mahn.body);
  assert.equal(mahn.json().naechste.stufe, 1);
  const pdf = await berater.fragen('GET', `/api/mahnungen/${rechnung}/vorschau.pdf`);
  assert.equal(pdf.statusCode, 200, pdf.body);
  assert.equal(pdf.rawPayload.subarray(0, 4).toString('latin1'), '%PDF');
  const status = (await inhaber.fragen('GET', '/api/zahlstatus')).json();
  const zeile = status.rechnungen.find((r) => r.clientId === rechnung);
  assert.equal(zeile.mahnstufe, 0);
  assert.equal(zeile.mahnungPausiert, false);

  // Zweite Firma: anlegen, aktiv, leer; zurückwechseln
  const neu = await inhaber.fragen('POST', '/api/firmen', { name: 'Zweite GmbH' });
  assert.equal(neu.statusCode, 201, neu.body);
  firmen.add(neu.json().firma.id);
  const leer = (await inhaber.fragen('GET', '/api/rechnungen')).json();
  assert.ok(!JSON.stringify(leer).includes(rechnung), 'zweite Firma ist leer');
  const zurueck = await inhaber.fragen('PUT', '/api/firmen/aktiv', { companyId: inhaber.companyId });
  assert.equal(zurueck.statusCode, 200, zurueck.body);
  assert.ok((await inhaber.fragen('GET', '/api/rechnungen')).body.includes(rechnung));

  // Team-Übersicht und Entfernen: danach kein Zugriff mehr
  const team = (await inhaber.fragen('GET', '/api/team')).json();
  assert.equal(team.mitglieder.length, 3);
  assert.equal(team.grenzen.nutzer.belegt, 2);
  const weg = await inhaber.fragen('DELETE', `/api/team/mitglieder/${mitarbeiter.ich.user.id}`);
  assert.equal(weg.statusCode, 200, weg.body);
  const danach = await mitarbeiter.fragen('GET', '/api/rechnungen');
  assert.equal(danach.statusCode, 403, danach.body);
});

dbTest('Rollen-Hook greift für alle Pro-Routen eines Steuerberaters', async () => {
  const inhaber = await registrieren('Hook GmbH');
  const token = await einladen(inhaber, `hook-${randomUUID().slice(0, 8)}@example.test`, 'accountant');
  const berater = await mitEinladungRegistrieren(token);
  for (const [method, url, body] of [
    ['PUT', '/api/mahnungen/einstellungen', { aktiv: true }],
    ['PUT', '/api/erinnerungen/einstellungen', { aktiv: true }],
    ['POST', '/api/angebote/x/status', { status: 'angenommen' }],
    ['PUT', '/api/firma/einstellungen', { settings: {}, version: 0 }],
  ]) {
    const r = await berater.fragen(method, url, body);
    assert.equal(r.statusCode, 403, `${method} ${url}: ${r.body}`);
    assert.equal(r.json().code, 'read_only', `${method} ${url}`);
  }
  assert.equal((await berater.fragen('GET', '/api/team')).statusCode, 200);
});

dbTest('Steuerberater verlässt die Firma und legt eine eigene an, Mitarbeiter ändert keine Stammdaten', async () => {
  const inhaber = await registrieren('Stamm GmbH');
  await rechnungAbschliessen(inhaber, 'RE-2026-0201');

  // Mitarbeiter: Design und Nummernkreis ja, Firmendaten nein
  const mitarbeiter = await mitEinladungRegistrieren(await einladen(inhaber, `ma-${randomUUID().slice(0, 8)}@example.test`, 'member'));
  const firma = (await mitarbeiter.fragen('GET', '/api/firma')).json();
  const iban = await mitarbeiter.fragen('PUT', '/api/firma/einstellungen', {
    settings: { ...firma.settings, company: { ...firma.settings.company, iban: 'DE02120300000000202051' } }, version: firma.settingsVersion,
  });
  assert.equal(iban.statusCode, 403, iban.body);
  assert.equal(iban.json().code, 'owner_only');
  const name = await mitarbeiter.fragen('PUT', '/api/firma/einstellungen', {
    settings: { ...firma.settings, company: { ...firma.settings.company, name: 'Fremd GmbH' } }, version: firma.settingsVersion,
  });
  assert.equal(name.statusCode, 403, name.body);
  const design = await mitarbeiter.fragen('PUT', '/api/firma/einstellungen', {
    settings: { ...firma.settings, design: { ...(firma.settings.design ?? {}), color: '#123456' } }, version: firma.settingsVersion,
  });
  assert.equal(design.statusCode, 200, design.body);
  // Veralteter Stand: Konflikt mit dem aktuellen Stand statt 403
  const alt = await mitarbeiter.fragen('PUT', '/api/firma/einstellungen', {
    settings: { ...firma.settings, company: { ...firma.settings.company, name: 'X' } }, version: firma.settingsVersion,
  });
  assert.equal(alt.statusCode, 409, alt.body);
  // Inhaber darf die Stammdaten ändern
  const aktuell = (await inhaber.fragen('GET', '/api/firma')).json();
  const ok = await inhaber.fragen('PUT', '/api/firma/einstellungen', {
    settings: { ...aktuell.settings, company: { ...aktuell.settings.company, iban: 'DE02120300000000202051' } }, version: aktuell.settingsVersion,
  });
  assert.equal(ok.statusCode, 200, ok.body);

  // Steuerberater ohne eigene Firma: legt eine an (Tarif free), wechselt zurück und verlässt den Mandanten
  const berater = await mitEinladungRegistrieren(await einladen(inhaber, `stb-${randomUUID().slice(0, 8)}@example.test`, 'accountant'));
  const fremd = await berater.fragen('DELETE', `/api/team/mitglieder/${inhaber.userId}`);
  assert.equal(fremd.statusCode, 403, fremd.body);
  assert.equal(fremd.json().code, 'read_only');
  const neu = await berater.fragen('POST', '/api/firmen', { name: 'Kanzlei Muster' });
  assert.equal(neu.statusCode, 201, neu.body);
  firmen.add(neu.json().firma.id);
  assert.equal(neu.json().firma.plan, 'free');
  assert.equal((await berater.fragen('PUT', '/api/firmen/aktiv', { companyId: inhaber.companyId })).statusCode, 200);
  const geht = await berater.fragen('DELETE', `/api/team/mitglieder/${berater.ich.user.id}`);
  assert.equal(geht.statusCode, 200, geht.body);
  const ich = (await berater.fragen('GET', '/api/konto/ich')).json();
  assert.deepEqual(ich.firmen.map((f) => f.id), [neu.json().firma.id]);
});
