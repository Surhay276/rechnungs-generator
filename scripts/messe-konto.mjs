#!/usr/bin/env node
// Misst die Seitenwechsel im Konto (Übersicht → Rechnungen → Kunden → Übersicht) mit Playwright.
//
// Aufruf:  DB_HOST=127.0.0.1 DB_USER=… DB_PASSWORD=… DB_NAME=saldwell_test_… node scripts/messe-konto.mjs [--runden 5] [--ohne-drossel] [--json datei]
//
// Braucht eine eigene Test-Datenbank (DB_NAME enthält "test") und Playwright mit Chromium
// (nicht in package.json; z. B. global installiert oder über PLAYWRIGHT_PFAD=/pfad/zu/playwright/index.js).
// Ablauf: Migrationen, Server über buildApp auf einem freien Port, Testkonto direkt in der Datenbank
// (Plus, 20 abgeschlossene Rechnungen, 12 Kunden, zufälliges Passwort), Anmeldung über die API,
// dann im Browser mit gedrosseltem Netz (CDP: 40 ms RTT, 10 Mbit/s runter, 5 Mbit/s hoch):
//   1. eine Aufwärmrunde (Cache füllen), 2. N Messrunden mit warmem Cache.
// Je Seite: Anfragen (Netz, 304, aus dem Cache), übertragene Bytes, Zeit bis zum ersten Listeneintrag,
// DB-Abfragen am Server und der Wasserfall der langsamsten Anfragen. Danach wird das Testkonto gelöscht.
// Seitenwechsel per page.goto (wie ein Klick auf einen Link, ohne Vorladen durch navigation.js).
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';

import { buildApp } from '../server/app.js';
import { createDb } from '../server/db/pool.js';
import { migrate } from '../server/db/migrate.js';
import { createMemoryMailer } from '../server/mail/index.js';
import { hashPasswort } from '../server/auth/passwort.js';
import { ulid } from '../server/lib/ids.js';

const env = process.env;
const arg = (name, standard) => {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : standard;
};
const RUNDEN = Number(arg('--runden', '5'));
const DROSSEL = !process.argv.includes('--ohne-drossel');
const JSON_DATEI = arg('--json', null);
const NETZ = { offline: false, latency: 40, downloadThroughput: (10 * 1024 * 1024) / 8, uploadThroughput: (5 * 1024 * 1024) / 8 };

// Seite und Merkmal „Inhalt sichtbar“ (erster Listeneintrag)
const SEITEN = [
  { name: 'Übersicht', pfad: '/konto/', merkmal: '#rechnungen-liste li' },
  { name: 'Rechnungen', pfad: '/konto/rechnungen.html', merkmal: '#liste tr' },
  { name: 'Kunden', pfad: '/konto/kunden.html', merkmal: '#liste li' },
  { name: 'Übersicht', pfad: '/konto/', merkmal: '#rechnungen-liste li' },
];

async function ladePlaywright() {
  const kandidaten = [env.PLAYWRIGHT_PFAD, '/opt/node-tools/node_modules/playwright/index.js'].filter(Boolean);
  for (const k of kandidaten) {
    try { return (await import(k)).default ?? (await import(k)); } catch { /* nächster */ }
  }
  try { return createRequire(import.meta.url)('playwright'); } catch {
    console.error('Playwright nicht gefunden (PLAYWRIGHT_PFAD setzen oder global installieren).');
    process.exit(1);
  }
}

function freierPort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

/** Zählt Abfragen am Pool (query, execute und über getConnection geholte Verbindungen). */
function zaehleAbfragen(pool) {
  const zaehler = { n: 0 };
  for (const m of ['query', 'execute']) {
    const alt = pool[m].bind(pool);
    pool[m] = (...a) => { zaehler.n++; return alt(...a); };
  }
  const altConn = pool.getConnection.bind(pool);
  pool.getConnection = async (...a) => {
    const conn = await altConn(...a);
    if (!conn.__gezaehlt) {
      conn.__gezaehlt = true;
      const q = conn.query.bind(conn);
      conn.query = (...b) => { zaehler.n++; return q(...b); };
    }
    return conn;
  };
  return zaehler;
}

async function testkonto(pool, passwort) {
  const userId = ulid();
  const companyId = ulid();
  const email = `messung-${randomBytes(5).toString('hex')}@example.test`;
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
    [userId, email, new Date(), await hashPasswort(passwort)]);
  const settings = { company: { name: 'Messung GmbH', street: 'Teststraße 1', zip: '10115', city: 'Berlin', taxId: '12/345/67890' } };
  await pool.query("INSERT INTO companies (id, owner_user_id, name, plan, settings) VALUES (?, ?, 'Messung GmbH', 'plus', ?)",
    [companyId, userId, JSON.stringify(settings)]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner')", [companyId, userId]);
  for (let i = 1; i <= 12; i++) {
    const clientId = randomUUID();
    const name = `Kunde ${i} GmbH`;
    await pool.query('INSERT INTO customers (id, company_id, client_id, name, email, data) VALUES (?, ?, ?, ?, ?, ?)',
      [ulid(), companyId, clientId, name, `kunde${i}@example.test`, JSON.stringify({ id: clientId, name, email: `kunde${i}@example.test`, city: 'Berlin' })]);
  }
  for (let i = 1; i <= 20; i++) {
    const clientId = randomUUID();
    const nummer = `RE-2026-${String(i).padStart(3, '0')}`;
    const datum = `2026-${String(1 + (i % 11)).padStart(2, '0')}-10`;
    const data = { id: clientId, number: nummer, kind: 'invoice', status: 'erstellt', date: datum, currency: 'EUR', paymentDays: 14,
      customer: { name: `Kunde ${1 + (i % 12)} GmbH` }, items: [{ description: 'Beratung', quantity: '1', unitPrice: '100,00', taxType: 'S19' }] };
    await pool.query(
      `INSERT INTO invoices (id, company_id, client_id, number, final_number, status, kind, issue_date, customer_name, currency,
         total_gross_cents, data, source, finalized_at, created_by, updated_at)
       VALUES (?, ?, ?, ?, ?, 'erstellt', 'invoice', ?, ?, 'EUR', 11900, ?, 'app', ?, ?, ?)`,
      [ulid(), companyId, clientId, nummer, nummer, datum, data.customer.name, JSON.stringify(data), new Date(), userId, new Date()]);
  }
  return { userId, companyId, email };
}

async function aufraeumen(pool, { userId, companyId }) {
  const conn = await pool.getConnection();
  try {
    await conn.query('SET @saldwell_aufbewahrung_abgelaufen = 1');
    for (const t of ['invoice_payments', 'offers', 'archive_log', 'invoice_documents', 'invoices', 'customers', 'audit_log', 'company_members']) {
      await conn.query(`DELETE FROM ${t} WHERE company_id = ?`, [companyId]).catch(() => {});
    }
    await conn.query('DELETE FROM companies WHERE id = ?', [companyId]);
    await conn.query('DELETE FROM users WHERE id = ?', [userId]);
  } finally {
    conn.destroy();
  }
}

/** Misst einen Seitenwechsel: CDP-Ereignisse sammeln, bis das Merkmal sichtbar ist und das Netz ruht. */
async function messeSeite(page, cdp, seite, zaehler) {
  const anfragen = new Map();
  const an = (e) => {
    if (e.request.url.startsWith('data:')) return;
    anfragen.set(e.requestId, { url: e.request.url, start: e.timestamp, typ: e.type });
  };
  const antwort = (e) => {
    const a = anfragen.get(e.requestId);
    if (!a) return;
    a.status = e.response.status;
    a.ausCache = e.response.fromDiskCache || e.response.fromMemoryCache || e.response.fromPrefetchCache;
    a.timing = e.response.timing;
  };
  const cache = (e) => { const a = anfragen.get(e.requestId); if (a) a.ausCache = true; };
  const fertig = (e) => { const a = anfragen.get(e.requestId); if (a) { a.ende = e.timestamp; a.bytes = e.encodedDataLength; } };
  cdp.on('Network.requestWillBeSent', an);
  cdp.on('Network.responseReceived', antwort);
  cdp.on('Network.requestServedFromCache', cache);
  cdp.on('Network.loadingFinished', fertig);
  const vorher = zaehler.n;
  const t0 = Date.now();
  await page.goto(seite.pfad, { waitUntil: 'commit' });
  await page.locator(seite.merkmal).first().waitFor({ state: 'visible', timeout: 15_000 });
  const inhaltMs = Date.now() - t0;
  await page.waitForLoadState('networkidle').catch(() => {});
  const nav = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0];
    return n ? { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), ttfb: Math.round(n.responseStart) } : {};
  });
  cdp.off('Network.requestWillBeSent', an);
  cdp.off('Network.responseReceived', antwort);
  cdp.off('Network.requestServedFromCache', cache);
  cdp.off('Network.loadingFinished', fertig);
  const liste = [...anfragen.values()];
  const basis = Math.min(...liste.map((a) => a.start));
  // Aus dem Cache: von Chrome so gemeldet oder ohne übertragene Bytes beantwortet (Speicher-/Plattencache)
  for (const a of liste) if (a.status !== 304 && a.ende && !a.bytes) a.ausCache = true;
  const netz = liste.filter((a) => !a.ausCache);
  return {
    seite: seite.name,
    inhaltMs,
    ...nav,
    anfragen: liste.length,
    netz: netz.length,
    nichtGeaendert: liste.filter((a) => a.status === 304).length,
    ausCache: liste.length - netz.length,
    api: liste.filter((a) => new URL(a.url).pathname.startsWith('/api/')).length,
    bytes: liste.reduce((s, a) => s + (a.bytes ?? 0), 0),
    dbAbfragen: zaehler.n - vorher,
    wasserfall: liste
      .map((a) => ({ pfad: new URL(a.url).pathname + new URL(a.url).search, start: Math.round((a.start - basis) * 1000),
        dauer: a.ende ? Math.round((a.ende - a.start) * 1000) : null, status: a.ausCache ? 'Cache' : a.status, bytes: a.bytes ?? 0 }))
      .sort((x, y) => x.start - y.start),
  };
}

const median = (werte) => { const s = [...werte].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

async function main() {
  if (!env.DB_HOST || !/test/i.test(env.DB_NAME ?? '')) {
    console.error('Bitte DB_HOST und eine Test-Datenbank (DB_NAME mit "test") setzen.');
    process.exit(1);
  }
  const { chromium } = await ladePlaywright();
  const db = createDb(env, { connectionLimit: 5 });
  await migrate(db.pool);
  const zaehler = zaehleAbfragen(db.pool);
  const passwort = randomBytes(18).toString('base64url');
  const konto = await testkonto(db.pool, passwort);
  const port = await freierPort();
  const baseURL = `http://127.0.0.1:${port}`;
  const app = await buildApp({ logger: false, production: false, noindex: true, db, mailer: createMemoryMailer(), appOrigin: baseURL });
  await app.listen({ port, host: '127.0.0.1' });
  const browser = await chromium.launch();
  const ergebnisse = [];
  try {
    const ctx = await browser.newContext({ baseURL, locale: 'de-DE', viewport: { width: 1280, height: 900 } });
    const r = await ctx.request.post('/api/konto/anmelden', { data: { email: konto.email, passwort }, headers: { origin: baseURL } });
    if (!r.ok()) throw new Error(`Anmelden: HTTP ${r.status()}`);
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    if (DROSSEL) await cdp.send('Network.emulateNetworkConditions', NETZ);
    // Aufwärmen: alle Seiten einmal, Cache gefüllt
    for (const s of SEITEN) await messeSeite(page, cdp, s, zaehler);
    for (let runde = 0; runde < RUNDEN; runde++) {
      for (const s of SEITEN) ergebnisse.push({ runde, ...(await messeSeite(page, cdp, s, zaehler)) });
    }
  } finally {
    await browser.close().catch(() => {});
    await app.close().catch(() => {});
    await aufraeumen(db.pool, konto).catch((err) => console.error(`Aufräumen: ${err.message}`));
    await db.close().catch(() => {});
  }

  console.log(`Konto-Seitenwechsel, Cache warm, ${DROSSEL ? '40 ms RTT, 10 Mbit/s' : 'ohne Drossel'}, Median aus ${RUNDEN} Runden\n`);
  console.log('| Schritt | Inhalt sichtbar (ms) | DOMContentLoaded (ms) | Anfragen | davon Netz | davon 304 | API | Bytes | DB-Abfragen |');
  console.log('|---|---:|---:|---:|---:|---:|---:|---:|---:|');
  SEITEN.forEach((s, i) => {
    const z = ergebnisse.filter((e, j) => j % SEITEN.length === i);
    const m = (k) => median(z.map((e) => e[k]));
    console.log(`| ${i + 1}. ${s.name} | ${m('inhaltMs')} | ${m('dcl')} | ${m('anfragen')} | ${m('netz')} | ${m('nichtGeaendert')} | ${m('api')} | ${m('bytes')} | ${m('dbAbfragen')} |`);
  });
  const summe = (k) => median([...Array(RUNDEN).keys()].map((r) => ergebnisse.filter((e) => e.runde === r).reduce((s, e) => s + e[k], 0)));
  console.log(`| Summe Runde | ${summe('inhaltMs')} | | ${summe('anfragen')} | ${summe('netz')} | ${summe('nichtGeaendert')} | ${summe('api')} | ${summe('bytes')} | ${summe('dbAbfragen')} |`);

  const beispiel = ergebnisse.find((e) => e.runde === RUNDEN - 1 && e.seite === 'Rechnungen');
  if (beispiel) {
    console.log('\nWasserfall Rechnungen (letzte Runde): Start ms, Dauer ms, Status, Pfad');
    for (const w of beispiel.wasserfall) console.log(`  ${String(w.start).padStart(5)} ${String(w.dauer ?? '-').padStart(5)} ${String(w.status).padEnd(5)} ${w.pfad}`);
  }
  if (JSON_DATEI) writeFileSync(JSON_DATEI, JSON.stringify(ergebnisse, null, 2));
}

main().catch((err) => { console.error(err); process.exit(1); });
