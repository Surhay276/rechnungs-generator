// Hilfen für die Abo-Tests (Phase H, Teil B): gefälschtes Stripe (fetch), Fakes für plan.js und rechnung.js,
// signierte Webhook-Anfragen. Keine echten Stripe-Aufrufe, keine echten Schlüssel.
import { signaturKopf } from '../abo/stripe.js';
import { ulid } from '../lib/ids.js';

export const TEST_ENV = Object.freeze({
  STRIPE_SECRET_KEY: 'sk_test_nur_ein_platzhalter',
  STRIPE_WEBHOOK_SECRET: 'whsec_nur_ein_platzhalter',
  APP_ORIGIN: 'http://localhost:3201',
});

/** Formular-Körper bzw. Query wieder in ein flaches Objekt { 'a[b][0]': 'x' }. */
export function formLesen(text) {
  const o = {};
  for (const [k, v] of new URLSearchParams(text ?? '')) o[k] = v;
  return o;
}

/**
 * Gefälschtes fetch für die Stripe-API.
 * routen: { 'POST /v1/checkout/sessions': (aufruf) => ({ status?, body }) | body }
 * aufrufe: [{ method, pfad, params, kopf }]
 */
export function fakeStripe(routen = {}) {
  const aufrufe = [];
  async function fetch(url, init = {}) {
    const u = new URL(url);
    const method = init.method ?? 'GET';
    const params = method === 'POST' ? formLesen(init.body) : formLesen(u.search.slice(1));
    const aufruf = { method, pfad: u.pathname, params, kopf: init.headers ?? {} };
    aufrufe.push(aufruf);
    const schluessel = `${method} ${u.pathname}`;
    let treffer = routen[schluessel];
    if (!treffer) {
      // Muster mit :id
      for (const [k, v] of Object.entries(routen)) {
        const re = new RegExp(`^${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:id/g, '[^/]+')}$`);
        if (re.test(schluessel)) { treffer = v; break; }
      }
    }
    let ergebnis = typeof treffer === 'function' ? await treffer(aufruf) : treffer;
    if (ergebnis === undefined) ergebnis = { status: 404, body: { error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such object' } } };
    if (!('status' in ergebnis && 'body' in ergebnis)) ergebnis = { status: 200, body: ergebnis };
    return new Response(JSON.stringify(ergebnis.body), { status: ergebnis.status, headers: { 'content-type': 'application/json' } });
  }
  return { fetch, aufrufe, routen };
}

/** Fake für server/abo/plan.js. stand(userId) liefert, was planLesen zurückgeben soll. */
export function fakePlan(pool, { stand = null } = {}) {
  const aufrufe = [];
  return {
    aufrufe,
    async planAktualisieren(db, userId, jetzt) {
      aufrufe.push({ fn: 'planAktualisieren', userId, jetzt });
      return 'free';
    },
    async planLesen(db, userId, jetzt) {
      aufrufe.push({ fn: 'planLesen', userId, jetzt });
      if (stand) return stand(userId);
      const [z] = await (pool ?? db).query('SELECT * FROM subscriptions WHERE user_id = ?', [userId]);
      return { plan: 'free', quelle: 'free', testEndetAm: null, abo: z[0] ?? null };
    },
  };
}

/** Fake für server/abo/rechnung.js: legt eine minimale Zeile in billing_invoices an. */
export function fakeRechnung() {
  const aufrufe = [];
  async function zeile(db, { userId, kind, stripeInvoiceId, refundId = null }) {
    // Wie rechnung.js: Rechnungen eindeutig je Stripe-Rechnung, Stornos je Erstattung (stripe_invoice_id NULL)
    const [vorhanden] = kind === 'storno'
      ? await db.query('SELECT id, number FROM billing_invoices WHERE stripe_refund_id = ?', [refundId])
      : await db.query('SELECT id, number FROM billing_invoices WHERE stripe_invoice_id = ? AND kind = ?', [stripeInvoiceId, kind]);
    if (vorhanden[0]) return { id: vorhanden[0].id, nummer: vorhanden[0].number };
    const id = ulid();
    const nummer = `TEST-${id.slice(-10)}`;
    await db.query(
      `INSERT INTO billing_invoices (id, user_id, number, kind, stripe_invoice_id, stripe_refund_id, issue_date, net_cents, tax_cents,
         gross_cents, buyer, data, xml, pdf, xml_sha256, pdf_sha256)
       VALUES (?, ?, ?, ?, ?, ?, '2026-12-05', 335, 64, 399, '{}', '{}', '<x/>', '%PDF', ?, ?)`,
      [id, userId, nummer, kind, kind === 'storno' ? null : stripeInvoiceId, refundId, '0'.repeat(64), '0'.repeat(64)]);
    return { id, nummer };
  }
  return {
    aufrufe,
    async aboRechnungErstellen(db, { userId, stripeInvoice, jetzt }) {
      aufrufe.push({ fn: 'erstellen', userId, stripeInvoice, jetzt });
      return zeile(db, { userId, kind: 'rechnung', stripeInvoiceId: stripeInvoice.id });
    },
    async aboStornoErstellen(db, { userId, stripeInvoiceId, refund, jetzt }) {
      aufrufe.push({ fn: 'storno', userId, stripeInvoiceId, refund, jetzt });
      return zeile(db, { userId, kind: 'storno', stripeInvoiceId, refundId: refund.id });
    },
    async aboRechnungSenden(db, mailer, id) {
      aufrufe.push({ fn: 'senden', id });
      await db.query('UPDATE billing_invoices SET sent_at = ? WHERE id = ?', [new Date(), id]);
    },
  };
}

/** Stripe-Abo-Objekt (API-Version basil: Periode am Item). */
export function stripeAbo({ id = `sub_${ulid()}`, customer = `cus_${ulid()}`, status = 'active', key = 'saldwell_plus_monat_gruender',
  ende = 1_800_000_000, metadata = {}, cancelAtPeriodEnd = false, startDate = Math.floor(Date.now() / 1000), beginn = undefined,
  cancelAt = null, canceledAt = null } = {}) {
  return {
    id, object: 'subscription', customer, status, cancel_at_period_end: cancelAtPeriodEnd, cancel_at: cancelAt,
    canceled_at: canceledAt, ended_at: null, start_date: startDate, metadata,
    items: { data: [{ id: `si_${id}`, current_period_start: beginn, current_period_end: ende, price: { id: `price_${key}`, lookup_key: key } }] },
  };
}

/** Event-Hülle wie von Stripe. */
export function stripeEvent(type, object, { id = `evt_${ulid()}`, created = Math.floor(Date.now() / 1000) } = {}) {
  return { id, object: 'event', type, created, api_version: '2025-03-31.basil', data: { object } };
}

/** Signierte Webhook-Anfrage an die App. */
export function webhookSenden(app, event, { secret = TEST_ENV.STRIPE_WEBHOOK_SECRET, t, kopf } = {}) {
  const roh = Buffer.from(JSON.stringify(event));
  return app.inject({
    method: 'POST',
    url: '/api/abo/webhook',
    payload: roh,
    headers: { 'content-type': 'application/json; charset=utf-8', 'stripe-signature': kopf ?? signaturKopf(roh, secret, t) },
  });
}
