// Kündigungs- und Widerrufsknopf gegen eine echte MySQL/MariaDB (Phase H, Teil B): Kündigung setzt
// cancel_at_period_end, Widerruf beendet sofort, gleiche Antwort ohne Konto, Mails an Kunde und kontakt@,
// Drosselung, Steuerberater-Sitzung sperrt nicht. Laufen nur mit DB_HOST und einem DB_NAME mit "test".
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.js';
import { createPool } from '../db/pool.js';
import { ulid } from '../lib/ids.js';
import { kontoPlugin, cookieName } from '../auth/index.js';
import { erstelleSitzung } from '../auth/sitzungen.js';
import { rollenPlugin } from '../firmen/index.js';
import { aboPlugin } from '../abo/index.js';
import { createMemoryMailer } from '../mail/index.js';
import { fakeStripe, fakePlan, fakeRechnung, TEST_ENV, stripeAbo } from './abo-hilfen.js';

const env = process.env;
const SKIP = !env.DB_HOST
  ? 'DB_HOST nicht gesetzt, keine Datenbank-Tests'
  : (!/test/i.test(env.DB_NAME ?? '') && env.DB_TEST_ALLOW !== '1')
    ? 'DB_NAME enthält nicht "test" (Schutz vor Produktionsdatenbank)'
    : null;

const ORIGIN = TEST_ENV.APP_ORIGIN;
const KONTAKT = 'kontakt@saldwell.com';
let pool;
const nutzer = [];
const emails = [];
const apps = [];

before(async () => {
  if (SKIP) return;
  pool = createPool(env, { connectionLimit: 6 });
});

after(async () => {
  if (SKIP) return;
  for (const a of apps) await a.app.close();
  if (emails.length) await pool.query('DELETE FROM contract_notices WHERE email IN (?)', [emails]);
  if (nutzer.length) {
    await pool.query('DELETE FROM subscriptions WHERE user_id IN (?)', [nutzer]);
    const [z] = await pool.query('SELECT id FROM companies WHERE owner_user_id IN (?)', [nutzer]);
    const firmen = z.map((r) => r.id);
    if (firmen.length) {
      await pool.query('DELETE FROM company_members WHERE company_id IN (?)', [firmen]);
      await pool.query('DELETE FROM companies WHERE id IN (?)', [firmen]);
    }
    await pool.query('DELETE FROM sessions WHERE user_id IN (?)', [nutzer]);
    await pool.query('DELETE FROM users WHERE id IN (?)', [nutzer]);
  }
  await pool.end();
});

function dbTest(name, fn) {
  test(name, async (t) => {
    if (SKIP) { t.skip(SKIP); return; }
    await fn(t);
  });
}

async function neueApp({ envExtra = {}, routen = {}, drossel = { vertragIp: { limit: 1000, fensterMs: 60_000 }, vertragMail: { limit: 1000, fensterMs: 60_000 } } } = {}) {
  const abos = new Map();
  const stripe = fakeStripe({
    'GET /v1/subscriptions/:id': (a) => abos.get(a.pfad.split('/').pop()),
    'POST /v1/subscriptions/:id': (a) => {
      const sub = abos.get(a.pfad.split('/').pop());
      return { ...sub, cancel_at_period_end: a.params.cancel_at_period_end === 'true' };
    },
    'DELETE /v1/subscriptions/:id': (a) => ({ ...abos.get(a.pfad.split('/').pop()), status: 'canceled' }),
    ...routen,
  });
  const mailer = createMemoryMailer();
  const plan = fakePlan(pool);
  const warteschlange = new Set();
  const app = await buildApp({ logger: false, konto: false });
  await app.register(kontoPlugin, { pool, mailer: null, appOrigin: ORIGIN, production: false, aufraeumen: false });
  await app.register(rollenPlugin);
  await app.register(aboPlugin, {
    pool, mailer, env: { ...TEST_ENV, ...envExtra }, fetch: stripe.fetch, plan, rechnung: fakeRechnung(), drossel, warteschlange,
  });
  await app.ready();
  const ctx = {
    app, stripe, mailer, plan, abos,
    async abwarten() { while (warteschlange.size) await Promise.allSettled([...warteschlange]); },
    senden(pfad, payload, headers = {}) {
      return app.inject({ method: 'POST', url: `/api/vertrag/${pfad}`, payload, headers: { origin: ORIGIN, ...headers } });
    },
  };
  apps.push(ctx);
  return ctx;
}

async function personMitAbo(ctx, { status = 'active', business = 0, startVorTagen = 2, locale = 'de', intervall = 'monat', sub: subExtra = {} } = {}) {
  const userId = ulid();
  nutzer.push(userId);
  const email = `vertrag-${userId.toLowerCase()}@example.test`;
  emails.push(email);
  await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash, locale) VALUES (?, ?, ?, ?, ?)',
    [userId, email, new Date(), 'x', locale]);
  const sub = stripeAbo({ status, startDate: Math.floor(Date.now() / 1000) - startVorTagen * 86400, ende: 1_800_000_000, ...subExtra });
  ctx.abos.set(sub.id, sub);
  await pool.query(`INSERT INTO subscriptions (user_id, stripe_customer_id, stripe_subscription_id, plan, intervall, status, business)
    VALUES (?, ?, ?, 'plus', ?, ?, ?)`, [userId, sub.customer, sub.id, intervall, status, business]);
  return { userId, email, sub };
}

const notiz = async (email) => (await pool.query('SELECT * FROM contract_notices WHERE email = ? ORDER BY received_at DESC', [email]))[0][0];

dbTest('Kündigung (ordentlich): cancel_at_period_end bei Stripe, Bestätigung mit Datum, Uhrzeit und Ende', async () => {
  const ctx = await neueApp();
  const p = await personMitAbo(ctx);
  const r = await ctx.senden('kuendigung', {
    art: 'ordentlich', name: 'Ada Lovelace', email: p.email.toUpperCase(), vertrag: 'Saldwell Plus', zeitpunkt: 'naechstmoeglich', grund: 'Zu teuer',
  });
  assert.equal(r.statusCode, 200, r.body);
  const d = r.json();
  assert.equal(d.ok, true);
  assert.ok(!Number.isNaN(Date.parse(d.eingegangenAm)));
  assert.deepEqual(Object.keys(d).sort(), ['eingegangenAm', 'ok']);
  await ctx.abwarten();

  const aufruf = ctx.stripe.aufrufe.find((a) => a.method === 'POST' && a.pfad === `/v1/subscriptions/${p.sub.id}`);
  assert.equal(aufruf.params.cancel_at_period_end, 'true');
  assert.equal((await pool.query('SELECT cancel_at_period_end FROM subscriptions WHERE user_id = ?', [p.userId]))[0][0].cancel_at_period_end, 1);
  const n = await notiz(p.email);
  assert.equal(n.kind, 'kuendigung');
  assert.equal(n.user_id, p.userId);
  assert.equal(n.art, 'ordentlich');
  assert.equal(n.outcome, 'gekuendigt_zum_ende');
  assert.equal(n.wanted_at, 'naechstmoeglich');
  assert.equal(n.reason, 'Zu teuer');
  assert.equal(n.contract_ref, 'Saldwell Plus');
  assert.match(n.ip_hash, /^[0-9a-f]{64}$/);
  assert.ok(n.confirmed_at);

  assert.equal(ctx.mailer.outbox.length, 2);
  const [kunde, kopie] = ctx.mailer.outbox;
  assert.equal(kunde.to, p.email);
  assert.match(kunde.subject, /Eingangsbestätigung deiner Kündigung/);
  assert.match(kunde.text, /Eingegangen am: \d{2}\.\d{2}\.\d{4}, \d{2}:\d{2}:\d{2} \(Berliner Zeit\)/);
  assert.match(kunde.text, /Dein Abo endet zum 15\.01\.2027/); // 1_800_000_000 = 15.01.2027
  assert.match(kunde.text, /Zu teuer/);
  assert.equal(kopie.to, KONTAKT);
  assert.equal(kopie.replyTo, p.email);
  assert.match(kopie.text, /cancel_at_period_end/);
  assert.ok(ctx.plan.aufrufe.every((a) => a.fn !== 'planAktualisieren'), 'Tarif bleibt bis zum Ende');
});

dbTest('Kündigung (außerordentlich) und Kündigung ohne laufendes Abo: keine Automatik', async () => {
  const ctx = await neueApp();
  const p = await personMitAbo(ctx);
  await ctx.senden('kuendigung', { art: 'ausserordentlich', name: 'A', email: p.email, zeitpunkt: '2027-01-31', grund: 'Wichtiger Grund' });
  const q = await personMitAbo(ctx, { status: 'canceled' });
  await ctx.senden('kuendigung', { art: 'ordentlich', name: 'B', email: q.email, zeitpunkt: 'naechstmoeglich' });
  await ctx.abwarten();
  assert.equal(ctx.stripe.aufrufe.length, 0);
  assert.equal((await notiz(p.email)).outcome, 'pruefung');
  assert.equal((await notiz(p.email)).wanted_at, '2027-01-31');
  assert.equal((await notiz(q.email)).outcome, 'kein_abo');
  assert.match(ctx.mailer.outbox[0].text, /Wir prüfen deine Nachricht/);
});

dbTest('Widerruf innerhalb der Frist: Abo sofort beendet, Erstattung von Hand', async () => {
  const ctx = await neueApp();
  const p = await personMitAbo(ctx, { locale: 'tr' });
  const r = await ctx.senden('widerruf', { name: 'Ada', email: p.email });
  assert.equal(r.statusCode, 200);
  await ctx.abwarten();
  assert.ok(ctx.stripe.aufrufe.some((a) => a.method === 'DELETE' && a.pfad === `/v1/subscriptions/${p.sub.id}`));
  const [[z]] = await pool.query('SELECT status, canceled_at FROM subscriptions WHERE user_id = ?', [p.userId]);
  assert.equal(z.status, 'canceled');
  assert.ok(z.canceled_at);
  assert.ok(ctx.plan.aufrufe.some((a) => a.fn === 'planAktualisieren' && a.userId === p.userId));
  const n = await notiz(p.email);
  assert.equal(n.kind, 'widerruf');
  assert.equal(n.outcome, 'beendet');
  assert.equal(n.reason, null);
  const [kunde, kopie] = ctx.mailer.outbox;
  assert.match(kunde.subject, /Cayma/); // Sprache des Kontos
  assert.match(kopie.text, /Erstattung bitte von Hand/);
});

dbTest('Widerruf nach der Frist oder als Unternehmer: Prüfung von Hand, Abo läuft weiter', async () => {
  const ctx = await neueApp();
  const spaet = await personMitAbo(ctx, { startVorTagen: 30 });
  const firma = await personMitAbo(ctx, { business: 1 });
  await ctx.senden('widerruf', { name: 'A', email: spaet.email, sprache: 'en' });
  await ctx.senden('widerruf', { name: 'B', email: firma.email });
  await ctx.abwarten();
  assert.equal(ctx.stripe.aufrufe.filter((a) => a.method === 'DELETE').length, 0);
  assert.equal((await notiz(spaet.email)).outcome, 'pruefung');
  assert.equal((await notiz(firma.email)).outcome, 'pruefung');
  const en = ctx.mailer.outbox.find((m) => m.to === spaet.email);
  assert.match(en.subject, /withdrawal/); // sprache aus dem Formular
});

dbTest('Gleiche Antwort ohne Konto, Bestätigung trotzdem an die angegebene Adresse', async () => {
  const ctx = await neueApp();
  const email = `niemand-${ulid().toLowerCase()}@example.test`;
  emails.push(email);
  const r = await ctx.senden('widerruf', { name: 'Niemand', email, vertrag: 'unbekannt' });
  assert.equal(r.statusCode, 200);
  assert.deepEqual(Object.keys(r.json()).sort(), ['eingegangenAm', 'ok']);
  await ctx.abwarten();
  const n = await notiz(email);
  assert.equal(n.user_id, null);
  assert.equal(n.outcome, 'kein_konto');
  assert.equal(ctx.mailer.outbox[0].to, email);
  assert.match(ctx.mailer.outbox[1].text, /Kein Konto/);
});

dbTest('Stripe-Fehler: Ergebnis fehler, Kopie fordert Handarbeit, Antwort bleibt ok', async () => {
  const ctx = await neueApp({ routen: { 'POST /v1/subscriptions/:id': { status: 500, body: { error: { type: 'api_error' } } } } });
  const p = await personMitAbo(ctx);
  assert.equal((await ctx.senden('kuendigung', { art: 'ordentlich', name: 'A', email: p.email, zeitpunkt: 'naechstmoeglich' })).statusCode, 200);
  await ctx.abwarten();
  assert.equal((await notiz(p.email)).outcome, 'fehler');
  assert.match(ctx.mailer.outbox[1].text, /sofort von Hand/);
});

dbTest('Ohne STRIPE_SECRET_KEY: gespeichert und bestätigt, Prüfung von Hand', async () => {
  const ctx = await neueApp({ envExtra: { STRIPE_SECRET_KEY: '' } });
  const p = await personMitAbo(ctx);
  await ctx.senden('kuendigung', { art: 'ordentlich', name: 'A', email: p.email, zeitpunkt: 'naechstmoeglich' });
  await ctx.abwarten();
  assert.equal((await notiz(p.email)).outcome, 'pruefung');
  assert.equal(ctx.mailer.outbox.length, 2);
});

dbTest('Drosselung je IP und je E-Mail', async () => {
  const ctx = await neueApp({ drossel: { vertragIp: { limit: 2, fensterMs: 60_000 }, vertragMail: { limit: 1000, fensterMs: 60_000 } } });
  const email = `drossel-${ulid().toLowerCase()}@example.test`;
  emails.push(email);
  const k = () => ctx.senden('widerruf', { name: 'A', email });
  assert.equal((await k()).statusCode, 200);
  assert.equal((await k()).statusCode, 200);
  const r = await k();
  assert.equal(r.statusCode, 429);
  assert.equal(r.json().code, 'rate_limited');
  await ctx.abwarten();
});

dbTest('Mit Sitzung als Steuerberater: Knopf funktioniert trotzdem (Sitzung zählt hier nicht)', async () => {
  const ctx = await neueApp();
  const inhaber = ulid();
  const berater = ulid();
  nutzer.push(inhaber, berater);
  for (const id of [inhaber, berater]) {
    await pool.query('INSERT INTO users (id, email, email_verified_at, password_hash) VALUES (?, ?, ?, ?)',
      [id, `vb-${id.toLowerCase()}@example.test`, new Date(), 'x']);
  }
  const firma = ulid();
  await pool.query("INSERT INTO companies (id, owner_user_id, name, plan) VALUES (?, ?, 'X', 'pro')", [firma, inhaber]);
  await pool.query("INSERT INTO company_members (company_id, user_id, role) VALUES (?, ?, 'owner'), (?, ?, 'accountant')", [firma, inhaber, firma, berater]);
  const token = await erstelleSitzung(pool, berater);
  const email = `vb-${berater.toLowerCase()}@example.test`;
  emails.push(email);
  const r = await ctx.senden('widerruf', { name: 'Berater', email }, { cookie: `${cookieName(false)}=${token}` });
  assert.equal(r.statusCode, 200, r.body);
  await ctx.abwarten();
});

// ---------- § 309 Nr. 9 BGB: verlängertes Jahresabo eines Verbrauchers (Phase I, TP25) ----------

const JAHR_ROUTEN = {
  'POST /v1/subscriptions/:id': (a) => ({ id: a.pfad.split('/').pop(), cancel_at: Number(a.params.cancel_at), cancel_at_period_end: a.params.cancel_at_period_end === 'true' }),
  'GET /v1/invoices': () => ({ data: [{ id: 'in_jahr', amount_paid: 3599 }] }),
  'GET /v1/invoice_payments': () => ({ data: [{ id: 'inpay_1', status: 'paid', payment: { type: 'payment_intent', payment_intent: 'pi_jahr' } }] }),
  'POST /v1/refunds': (a) => ({ id: 're_309', amount: Number(a.params.amount) }),
};
/** Abo seit gut einem Jahr, laufende Jahresperiode seit 60 Tagen. */
function verlaengertSub() {
  const beginn = Math.floor(Date.now() / 1000) - 60 * 86400;
  return { key: 'saldwell_plus_jahr_gruender', startDate: beginn - 365 * 86400, beginn, ende: beginn + 365 * 86400 };
}

dbTest('Kündigung (ordentlich), verlängertes Jahresabo als Verbraucher: Ende in einem Monat, Erstattung, Mail mit Datum', async () => {
  const ctx = await neueApp({ routen: JAHR_ROUTEN });
  const p = await personMitAbo(ctx, { intervall: 'jahr', sub: verlaengertSub() });
  const r = await ctx.senden('kuendigung', { art: 'ordentlich', name: 'Ada', email: p.email, zeitpunkt: 'naechstmoeglich' });
  assert.equal(r.statusCode, 200);
  const eingegangen = new Date(r.json().eingegangenAm);
  await ctx.abwarten();
  const post = ctx.stripe.aufrufe.find((a) => a.method === 'POST' && a.pfad === `/v1/subscriptions/${p.sub.id}`);
  const ende = new Date(eingegangen);
  ende.setUTCMonth(ende.getUTCMonth() + 1);
  if (ende.getUTCDate() !== eingegangen.getUTCDate()) ende.setUTCDate(0); // Monatsende gekürzt
  assert.equal(Number(post.params.cancel_at), Math.floor(ende.getTime() / 1000));
  assert.equal(post.params.cancel_at_period_end, undefined);
  const refund = ctx.stripe.aufrufe.find((a) => a.pfad === '/v1/refunds');
  const betrag = Number(refund.params.amount);
  assert.ok(betrag > 2500 && betrag < 3000, String(betrag));
  const [[z]] = await pool.query('SELECT cancel_at_period_end, current_period_end FROM subscriptions WHERE user_id = ?', [p.userId]);
  assert.equal(z.cancel_at_period_end, 1);
  assert.equal(Math.floor(new Date(z.current_period_end).getTime() / 1000), Math.floor(ende.getTime() / 1000));
  assert.equal((await notiz(p.email)).outcome, 'gekuendigt_monatsfrist');
  const [kunde, kopie] = ctx.mailer.outbox;
  const tag = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' }).format(ende);
  assert.ok(kunde.text.includes(`Dein Abo endet zum ${tag}`), kunde.text);
  assert.ok(kunde.text.includes(`${Math.floor(betrag / 100)},${String(betrag % 100).padStart(2, '0')} €`));
  assert.match(kopie.text, /§ 309 Nr\. 9 BGB/);
  assert.match(kopie.text, new RegExp(`Anteilig erstattet: ${betrag} Cent`));
});

dbTest('Kündigung (ordentlich), verlängertes Jahresabo als Unternehmer: unverändert zum Laufzeitende', async () => {
  const ctx = await neueApp({ routen: JAHR_ROUTEN });
  const p = await personMitAbo(ctx, { intervall: 'jahr', business: 1, sub: verlaengertSub() });
  await ctx.senden('kuendigung', { art: 'ordentlich', name: 'Ada', email: p.email, zeitpunkt: 'naechstmoeglich' });
  await ctx.abwarten();
  const post = ctx.stripe.aufrufe.find((a) => a.method === 'POST' && a.pfad === `/v1/subscriptions/${p.sub.id}`);
  assert.equal(post.params.cancel_at_period_end, 'true');
  assert.equal(post.params.cancel_at, undefined);
  assert.ok(!ctx.stripe.aufrufe.some((a) => a.pfad === '/v1/refunds'));
  assert.equal((await notiz(p.email)).outcome, 'gekuendigt_zum_ende');
});
