// Verarbeitung der Stripe-Webhooks (Phase H, Teil B). Vertrag: server/abo/README.md.
//
// - Einmal je Event: stripe_events merkt verarbeitete IDs. Eingetragen wird erst nach erfolgreicher
//   Verarbeitung, damit Stripe nach einem Fehler (Antwort 500) erneut zustellt. Alle Schritte sind
//   idempotent (Abo-Spiegel per Upsert, Abo-Rechnung über stripe_invoice_id), eine doppelte Zustellung
//   im selben Augenblick schadet also nicht.
// - Reihenfolge: subscriptions.stripe_event_created hält den Zeitstempel des zuletzt angewandten Events.
//   Ältere Events ändern den Abo-Spiegel nicht mehr.
// - Danach immer planAktualisieren (server/abo/plan.js), damit companies.plan stimmt.
// - Vertragsbestätigung (§ 312f BGB) einmal je Abo nach checkout.session.completed (bzw. beim Anlegen eines
//   Abos per Überweisung): gemerkt in audit_log (action 'abo.bestaetigung', entity_id = Stripe-Abo-ID).
// - Kündigung im Kundenportal: verlängertes Jahresabo eines Verbrauchers endet nach einem Monat mit
//   anteiliger Erstattung (§ 309 Nr. 9 BGB, server/abo/kuendigung.js).
import { inTransaktion, jsonLesen } from '../daten/repo.js';
import {
  stripeAnfrage, stripeId, periodenEnde, rechnungAbo, rechnungAboMetadaten, aboLookupKey,
} from './stripe.js';
import { ausLookupKey, PLAENE, INTERVALLE, preisCent } from './preise.js';
import { zahlungFehlgeschlagenMail, bestellBestaetigungMail, monatsKuendigungMail } from './vorlagen.js';
import { verbraucherKuendigen } from './kuendigung.js';

export const WEBHOOK_EVENTS = Object.freeze([
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.paid',
  'invoice.payment_failed',
  'charge.refunded',
]);

/** Abo-Status, die als laufend gelten (Tarif aktiv, Kauf eines zweiten Abos gesperrt). */
export const LAUFEND = Object.freeze(['active', 'trialing', 'past_due']);
const ENDGUELTIG = new Set(['canceled', 'incomplete_expired']);

const ausSek = (s) => (Number.isInteger(s) && s > 0 ? new Date(s * 1000) : null);
const wahr = (v) => v === true || v === 'true' || v === '1' || v === 1;

/** Wurde das Event schon verarbeitet? */
export async function schonVerarbeitet(db, eventId) {
  const [z] = await db.query('SELECT id FROM stripe_events WHERE id = ?', [eventId]);
  return Boolean(z[0]);
}

async function merken(db, event) {
  await db.query('INSERT IGNORE INTO stripe_events (id, type) VALUES (?, ?)', [event.id, String(event.type).slice(0, 100)]);
}

/** Gibt es die Person (nicht gelöscht)? */
async function gibtNutzer(db, userId) {
  if (typeof userId !== 'string' || !userId) return false;
  const [z] = await db.query('SELECT id FROM users WHERE id = ?', [userId]);
  return Boolean(z[0]);
}

/**
 * Person zu einem Abo: zuerst über die Abo-ID, dann die Kunden-ID, zuletzt metadata.userId.
 * @returns {Promise<string|null>}
 */
export async function nutzerZumAbo(db, { subId = null, customerId = null, metaUserId = null }) {
  if (subId) {
    const [z] = await db.query('SELECT user_id FROM subscriptions WHERE stripe_subscription_id = ?', [subId]);
    if (z[0]) return z[0].user_id;
  }
  if (customerId) {
    const [z] = await db.query('SELECT user_id FROM subscriptions WHERE stripe_customer_id = ?', [customerId]);
    if (z[0]) return z[0].user_id;
  }
  if (metaUserId && await gibtNutzer(db, metaUserId)) return metaUserId;
  return null;
}

/** Tarif, Intervall und Gründerpreis aus dem Stripe-Abo (lookup_key, sonst Metadaten). */
export function aboTarif(sub) {
  const ausKey = ausLookupKey(aboLookupKey(sub));
  if (ausKey) return ausKey;
  const m = sub?.metadata ?? {};
  if (PLAENE.includes(m.plan) && INTERVALLE.includes(m.intervall)) return { plan: m.plan, intervall: m.intervall, gruender: wahr(m.gruender) };
  return null;
}

/** Rechnungsanschrift aus customer_details der Checkout Session. */
export function billingAusCheckout(session) {
  const d = session?.customer_details;
  if (!d) return null;
  const a = d.address ?? {};
  const strasse = [a.line1, a.line2].filter(Boolean).join(', ') || null;
  const ustId = (d.tax_ids ?? []).find((t) => t?.type === 'eu_vat')?.value ?? d.tax_ids?.[0]?.value ?? null;
  return {
    name: d.individual_name ?? d.name ?? null,
    firma: d.business_name ?? null,
    strasse,
    plz: a.postal_code ?? null,
    ort: a.city ?? null,
    land: a.country ?? null,
    ustId,
    email: d.email ?? null,
  };
}

/**
 * Spiegelt ein Stripe-Abo in subscriptions (Upsert), in einer Transaktion mit Zeilensperre.
 * Übergeht das Abo, wenn schon ein neueres Event angewandt wurde, oder wenn es ein beendetes altes Abo ist,
 * während die Zeile schon auf ein anderes Abo zeigt.
 * @returns {Promise<boolean>} true = angewandt
 */
export async function aboAnwenden(pool, userId, sub, eventCreated, { billing = undefined } = {}) {
  const tarif = aboTarif(sub);
  const m = sub?.metadata ?? {};
  const werte = {
    stripe_customer_id: stripeId(sub.customer),
    stripe_subscription_id: sub.id,
    plan: tarif?.plan ?? null,
    intervall: tarif?.intervall ?? null,
    founder: tarif?.gruender ? 1 : 0,
    status: typeof sub.status === 'string' ? sub.status.slice(0, 32) : null,
    // Laufzeitende; mit cancel_at davor (Kündigung mit Monatsfrist) das tatsächliche Ende
    current_period_end: ausSek(Number.isInteger(sub.cancel_at) && sub.cancel_at < (periodenEnde(sub) ?? Infinity) ? sub.cancel_at : periodenEnde(sub)),
    // Kündigung zum Laufzeitende: cancel_at_period_end, in neueren Portalen auch cancel_at (Zeitpunkt)
    cancel_at_period_end: sub.cancel_at_period_end === true || (Number.isInteger(sub.cancel_at) && !ENDGUELTIG.has(sub.status)) ? 1 : 0,
    canceled_at: ausSek(sub.ended_at) ?? ausSek(sub.canceled_at),
    business: m.unternehmer === undefined ? null : (wahr(m.unternehmer) ? 1 : 0),
    immediate_start: wahr(m.sofortBeginn) ? 1 : 0,
  };
  return inTransaktion(pool, async (conn) => {
    const [z] = await conn.query(
      'SELECT stripe_subscription_id, stripe_event_created, billing, business FROM subscriptions WHERE user_id = ? FOR UPDATE', [userId]);
    const alt = z[0];
    if (alt) {
      if (alt.stripe_event_created !== null && Number(alt.stripe_event_created) > eventCreated) return false;
      if (alt.stripe_subscription_id && alt.stripe_subscription_id !== sub.id && ENDGUELTIG.has(sub.status)) return false;
    }
    const billingNeu = billing === undefined ? (alt ? jsonLesen(alt.billing) : null) : billing;
    const business = werte.business ?? (alt ? alt.business : null);
    const spalten = { ...werte, business, billing: billingNeu ? JSON.stringify(billingNeu) : null, stripe_event_created: eventCreated };
    if (alt) {
      const namen = Object.keys(spalten);
      await conn.query(`UPDATE subscriptions SET ${namen.map((n) => `${n} = ?`).join(', ')} WHERE user_id = ?`,
        [...namen.map((n) => spalten[n]), userId]);
    } else {
      const namen = ['user_id', ...Object.keys(spalten)];
      await conn.query(`INSERT INTO subscriptions (${namen.join(', ')}) VALUES (${namen.map(() => '?').join(', ')})`,
        [userId, ...Object.values(spalten)]);
    }
    return true;
  });
}

/**
 * Verarbeitet ein geprüftes Stripe-Event.
 * @param {import('mysql2/promise').Pool} pool
 * @param {object} event
 * @param {{ konfig: object, fetch?: Function, plan: () => Promise<{ planAktualisieren: Function }>,
 *           rechnung: () => Promise<{ aboRechnungErstellen: Function, aboStornoErstellen: Function, aboRechnungSenden: Function }>,
 *           mailer?: { send: Function }|null, log?: object, jetzt?: () => Date, appOrigin?: string|null }} deps
 * @returns {Promise<{ ergebnis: 'doppelt'|'verarbeitet'|'ignoriert', userId?: string|null }>}
 */
export async function verarbeiteEvent(pool, event, deps) {
  if (await schonVerarbeitet(pool, event.id)) return { ergebnis: 'doppelt' };
  const jetzt = deps.jetzt?.() ?? new Date();
  const created = Number.isInteger(event.created) ? event.created : Math.floor(jetzt.getTime() / 1000);
  const obj = event.data?.object ?? {};
  const stripe = (methode, pfad, params, extra = {}) => stripeAnfrage(deps.konfig, methode, pfad, params, { fetch: deps.fetch, ...extra });
  let userId = null;

  switch (event.type) {
    case 'checkout.session.completed': {
      if (obj.mode !== 'subscription') break;
      const subId = stripeId(obj.subscription);
      const kandidat = obj.client_reference_id ?? obj.metadata?.userId ?? null;
      userId = (await gibtNutzer(pool, kandidat)) ? kandidat
        : await nutzerZumAbo(pool, { subId, customerId: stripeId(obj.customer) });
      if (!userId || !subId) break;
      // Den aktuellen Stand des Abos holen: die Session selbst enthält keinen Status
      const sub = typeof obj.subscription === 'object' && obj.subscription?.status
        ? obj.subscription : await stripe('GET', `/v1/subscriptions/${encodeURIComponent(subId)}`);
      await aboAnwenden(pool, userId, sub, created, { billing: billingAusCheckout(obj) ?? undefined });
      await bestaetigungSenden(pool, deps, userId, sub);
      break;
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted': {
      userId = await nutzerZumAbo(pool, { subId: obj.id, customerId: stripeId(obj.customer), metaUserId: obj.metadata?.userId });
      if (!userId) break; // kein Saldwell-Abo oder Konto gelöscht
      const angewandt = await aboAnwenden(pool, userId, obj, created);
      // Überweisung (send_invoice): kein Checkout, die Bestellung ist mit dem Anlegen des Abos abgeschlossen
      if (event.type === 'customer.subscription.created' && obj.collection_method === 'send_invoice') {
        await bestaetigungSenden(pool, deps, userId, obj);
      }
      if (angewandt && event.type === 'customer.subscription.updated' && (obj.cancel_at_period_end === true || Number.isInteger(obj.cancel_at))) {
        await portalKuendigungPruefen(pool, deps, stripe, userId, obj, created);
      }
      break;
    }
    case 'invoice.paid': {
      const subId = rechnungAbo(obj);
      if (!subId) break; // keine Abo-Rechnung
      const meta = rechnungAboMetadaten(obj);
      userId = await nutzerZumAbo(pool, { subId, customerId: stripeId(obj.customer), metaUserId: meta.userId });
      // Kommt invoice.paid vor checkout.session.completed an, findet metadata.userId die Person trotzdem
      // (subscription_data.metadata). Ohne Person: kein Saldwell-Abo oder Konto gelöscht.
      if (!userId) break;
      if (!(Number(obj.amount_paid) > 0)) break; // nichts bezahlt (z. B. 0-Euro-Rechnung): keine eigene Rechnung
      const r = await deps.rechnung();
      const erstellt = await r.aboRechnungErstellen(pool, { userId, stripeInvoice: obj, jetzt });
      await sendenFallsOffen(pool, r, deps.mailer, erstellt?.id);
      break;
    }
    case 'invoice.payment_failed': {
      const subId = rechnungAbo(obj);
      if (!subId) break;
      userId = await nutzerZumAbo(pool, { subId, customerId: stripeId(obj.customer), metaUserId: rechnungAboMetadaten(obj).userId });
      if (!userId) break;
      // Eine Mail je Rechnung beim ersten Fehlversuch (Stripe versucht es danach mehrmals)
      if (Number.isInteger(obj.attempt_count) && obj.attempt_count > 1) break;
      const [[u]] = await pool.query('SELECT email, locale FROM users WHERE id = ? AND deleted_at IS NULL', [userId]);
      if (u && deps.mailer && deps.appOrigin) {
        await deps.mailer.send({
          to: u.email,
          ...zahlungFehlgeschlagenMail({ locale: u.locale, link: `${deps.appOrigin}/konto/abo.html`, betragCents: obj.amount_due }),
        });
      } else if (!deps.mailer || !deps.appOrigin) {
        deps.log?.error?.({ userId }, 'abo: Mail zur fehlgeschlagenen Zahlung nicht gesendet (kein Mailer oder APP_ORIGIN)');
      }
      break;
    }
    case 'charge.refunded': {
      const customerId = stripeId(obj.customer);
      let invoiceId = stripeId(obj.invoice);
      const piId = stripeId(obj.payment_intent);
      if (!invoiceId && piId) {
        // Ab basil kennt die Charge ihre Rechnung nicht mehr: über die Invoice Payments suchen
        const liste = await stripe('GET', '/v1/invoice_payments', { payment: { type: 'payment_intent', payment_intent: piId }, limit: 1 });
        invoiceId = stripeId(liste?.data?.[0]?.invoice);
      }
      if (!invoiceId) break; // keine Zahlung zu einer Abo-Rechnung
      userId = await nutzerZumAbo(pool, { customerId });
      if (!userId) break;
      // Jede Erstattung der Charge wird eine eigene Stornorechnung (idempotent über refund.id),
      // auch mehrere Teilerstattungen. Älteste zuerst, damit die Nummern der Reihenfolge folgen.
      let refunds = Array.isArray(obj.refunds?.data) && obj.refunds.has_more !== true ? obj.refunds.data : null;
      if (!refunds) {
        const liste = await stripe('GET', '/v1/refunds', { charge: obj.id, limit: 100 });
        refunds = liste?.data ?? [];
      }
      const erstattungen = refunds
        .filter((f) => f && typeof f.id === 'string' && f.status !== 'failed' && f.status !== 'canceled' && Number.isSafeInteger(f.amount) && f.amount > 0)
        .sort((a, b) => (a.created ?? 0) - (b.created ?? 0));
      const r = await deps.rechnung();
      for (const f of erstattungen) {
        const storno = await r.aboStornoErstellen(pool, {
          userId,
          stripeInvoiceId: invoiceId,
          refund: { id: f.id, amount: f.amount, currency: f.currency ?? obj.currency ?? 'eur', created: f.created ?? Math.floor(jetzt.getTime() / 1000) },
          jetzt,
        });
        await sendenFallsOffen(pool, r, deps.mailer, storno?.id);
      }
      break;
    }
    default:
      await merken(pool, event);
      return { ergebnis: 'ignoriert' };
  }

  if (userId) {
    const p = await deps.plan();
    await p.planAktualisieren(pool, userId, jetzt);
  }
  await merken(pool, event);
  return { ergebnis: userId ? 'verarbeitet' : 'ignoriert', userId };
}

/** Abo-Rechnung (oder Storno) verschicken, falls noch nicht geschehen. */
async function sendenFallsOffen(pool, r, mailer, id) {
  if (!id || !mailer) return;
  const [z] = await pool.query('SELECT sent_at FROM billing_invoices WHERE id = ?', [id]);
  if (z[0] && !z[0].sent_at) await r.aboRechnungSenden(pool, mailer, id);
}

/**
 * Vertragsbestätigung (§ 312f BGB) an die Person, einmal je Abo. Ohne Mailer oder APP_ORIGIN nur ein Fehler im
 * Log (das Event gilt trotzdem als verarbeitet). Schlägt der Versand fehl, wirft die Funktion: Stripe stellt
 * das Event erneut zu, und weil der Eintrag in audit_log erst nach dem Versand entsteht, kommt die Mail dann.
 */
export async function bestaetigungSenden(pool, deps, userId, sub) {
  if (!sub?.id) return false;
  const [schon] = await pool.query(
    "SELECT id FROM audit_log WHERE action = 'abo.bestaetigung' AND entity = 'subscription' AND entity_id = ? LIMIT 1", [sub.id]);
  if (schon[0]) return false;
  if (!deps.mailer || !deps.appOrigin) {
    deps.log?.error?.({ userId }, 'abo: Vertragsbestätigung nicht gesendet (kein Mailer oder APP_ORIGIN)');
    return false;
  }
  const [[u]] = await pool.query('SELECT email, locale FROM users WHERE id = ? AND deleted_at IS NULL', [userId]);
  const [[abo]] = await pool.query('SELECT business, immediate_start FROM subscriptions WHERE user_id = ?', [userId]);
  const tarif = aboTarif(sub);
  if (!u || !tarif) return false;
  const betrag = sub.items?.data?.[0]?.price?.unit_amount;
  const verbraucher = Number(abo?.business) !== 1;
  const ende = periodenEnde(sub);
  await deps.mailer.send({
    to: u.email,
    ...bestellBestaetigungMail({
      locale: u.locale,
      appOrigin: deps.appOrigin,
      plan: tarif.plan,
      intervall: tarif.intervall,
      preisCent: Number.isSafeInteger(betrag) && betrag > 0 ? betrag : preisCent(tarif.plan, tarif.intervall, tarif.gruender),
      beginn: ausSek(sub.start_date) ?? deps.jetzt?.() ?? new Date(),
      verlaengerung: ausSek(ende),
      verbraucher,
      sofortBeginn: Number(abo?.immediate_start) === 1,
    }),
  });
  await pool.query(
    "INSERT INTO audit_log (company_id, user_id, action, entity, entity_id, details) VALUES (NULL, ?, 'abo.bestaetigung', 'subscription', ?, ?)",
    [userId, sub.id, JSON.stringify({ an: u.email, verbraucher, plan: tarif.plan, intervall: tarif.intervall })]);
  return true;
}

/**
 * Kündigung im Kundenportal: greift § 309 Nr. 9 BGB, endet das Abo einen Monat nach der Erklärung
 * (Stripe setzt canceled_at, sonst Zeitpunkt des Events) statt zum Laufzeitende, mit anteiliger Erstattung.
 */
async function portalKuendigungPruefen(pool, deps, stripe, userId, sub, created) {
  const [[abo]] = await pool.query('SELECT business FROM subscriptions WHERE user_id = ?', [userId]);
  const erklaertAm = new Date((Number.isInteger(sub.canceled_at) ? sub.canceled_at : created) * 1000);
  const kurz = await verbraucherKuendigen(stripe, sub, erklaertAm,
    { business: abo?.business ?? null, intervall: aboTarif(sub)?.intervall ?? null }, { log: deps.log });
  if (!kurz) return;
  await pool.query('UPDATE subscriptions SET cancel_at_period_end = 1, current_period_end = ? WHERE user_id = ?', [kurz.endetAm, userId]);
  const [[u]] = await pool.query('SELECT email, locale FROM users WHERE id = ? AND deleted_at IS NULL', [userId]);
  if (u && deps.mailer && deps.appOrigin) {
    await deps.mailer.send({
      to: u.email,
      ...monatsKuendigungMail({ locale: u.locale, endetAm: kurz.endetAm, erstattetCent: kurz.erstattetCent, link: `${deps.appOrigin}/konto/abo.html` }),
    });
  }
}
