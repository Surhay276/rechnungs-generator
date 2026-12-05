// Kündigung eines verlängerten Jahresabos durch Verbraucher (§ 309 Nr. 9 BGB), Phase I (TP25).
// Vertrag: server/abo/README.md, Abschnitt „Verbraucherrecht im Abo“.
//
// Hat sich ein Jahresabo eines Verbrauchers schon einmal automatisch verlängert, endet es nach einer Kündigung
// einen Monat nach der Erklärung statt erst zum Laufzeitende. Den im Voraus gezahlten Betrag für die Zeit
// danach erstatten wir anteilig (zugunsten der Kundin aufgerundet). Die Stornorechnung entsteht wie bei jeder
// Erstattung über charge.refunded (server/abo/webhook.js, aboStornoErstellen).
// Genutzt von beiden Kündigungswegen: Knopf ohne Anmeldung (vertrag.js) und Kundenportal „Abo verwalten“
// (Webhook customer.subscription.updated). Unternehmer, Monatsabos und Jahresabos im ersten Jahr: unverändert.
import { periodenEnde, periodenBeginn, stripeId } from './stripe.js';

const TAG_SEK = 24 * 60 * 60;
/** Ab so vielen Tagen zwischen Abo-Beginn und Beginn der laufenden Periode gilt das Jahresabo als verlängert. */
export const VERLAENGERT_AB_TAGEN = 300;

/** Gleicher Tag im Folgemonat (UTC), am Monatsende auf den letzten Tag gekürzt (31.01. → 28./29.02.). */
export function monatSpaeter(datum) {
  const d = new Date(datum.getTime());
  const tag = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  const letzter = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(tag, letzter));
  return d;
}

/**
 * Anteilige Erstattung in Cent für die Zeit von ende bis periodeEnde (alles Unix-Sekunden), aufgerundet.
 * Ganzzahlig mit BigInt, nie mehr als bezahlt.
 */
export function erstattungCent(bezahltCent, periodeBeginn, periodeEnde, ende) {
  if (!Number.isSafeInteger(bezahltCent) || bezahltCent <= 0) return 0;
  const von = Math.max(periodeBeginn, ende);
  if (!(periodeEnde > periodeBeginn) || von >= periodeEnde) return 0;
  const gesamt = BigInt(periodeEnde - periodeBeginn);
  const zaehler = BigInt(bezahltCent) * BigInt(periodeEnde - von);
  return Number((zaehler + gesamt - 1n) / gesamt);
}

/**
 * Greift § 309 Nr. 9 BGB? Verbraucher (business nicht 1), Jahresabo, mindestens einmal verlängert, laufend.
 * @param {object} sub  Stripe-Abo
 * @param {{ business: number|null, intervall: string|null }} bestellung  aus subscriptions bzw. Metadaten
 */
export function monatsKuendigungMoeglich(sub, { business, intervall }) {
  if (Number(business) === 1 || intervall !== 'jahr') return false;
  if (!['active', 'past_due', 'trialing'].includes(sub?.status)) return false;
  const beginn = periodenBeginn(sub);
  return Number.isInteger(sub?.start_date) && Number.isInteger(beginn)
    && beginn - sub.start_date >= VERLAENGERT_AB_TAGEN * TAG_SEK;
}

/**
 * Kündigt ein berechtigtes Abo mit Monatsfrist: cancel_at = Erklärung + 1 Monat (ohne Stripe-Proration),
 * danach Erstattung auf die letzte bezahlte Rechnung. Liefert null, wenn die Regel nicht greift oder das Abo
 * ohnehin früher endet (dann bleibt es bei der Kündigung zum Laufzeitende).
 * Wiederholbar: Ist cancel_at schon auf (oder vor) dem neuen Ende, passiert nichts mehr.
 * @param {(methode: string, pfad: string, params?: object, extra?: object) => Promise<object>} stripe
 * @param {object} sub  aktueller Stand des Stripe-Abos
 * @param {Date} erklaertAm  Zeitpunkt der Kündigungserklärung
 * @param {{ business: number|null, intervall: string|null }} bestellung
 * @param {{ log?: object }} [opts]
 * @returns {Promise<null|{ endetAm: Date, erstattetCent: number, erstattungFehler: boolean, refundId: string|null }>}
 */
export async function verbraucherKuendigen(stripe, sub, erklaertAm, bestellung, { log } = {}) {
  if (!monatsKuendigungMoeglich(sub, bestellung)) return null;
  const pEnde = periodenEnde(sub);
  const pBeginn = periodenBeginn(sub);
  const ende = Math.floor(monatSpaeter(erklaertAm).getTime() / 1000);
  if (!Number.isInteger(pEnde) || ende >= pEnde) return null;
  if (Number.isInteger(sub.cancel_at) && sub.cancel_at <= ende) return null; // schon erledigt
  const pfad = `/v1/subscriptions/${encodeURIComponent(sub.id)}`;
  await stripe('POST', pfad, { cancel_at: ende, proration_behavior: 'none' }, { idempotencyKey: `saldwell-309-ende-${sub.id}-${ende}` });

  const ergebnis = { endetAm: new Date(ende * 1000), erstattetCent: 0, erstattungFehler: false, refundId: null };
  try {
    const liste = await stripe('GET', '/v1/invoices', { subscription: sub.id, status: 'paid', limit: 1 });
    const inv = liste?.data?.[0];
    const betrag = erstattungCent(Number(inv?.amount_paid), pBeginn, pEnde, ende);
    if (inv?.id && betrag > 0) {
      const zahlungen = await stripe('GET', '/v1/invoice_payments', { invoice: inv.id, limit: 10 });
      const zahlung = (zahlungen?.data ?? []).find((z) => z?.status === 'paid') ?? zahlungen?.data?.[0];
      const pi = stripeId(zahlung?.payment?.payment_intent) ?? stripeId(inv.payment_intent);
      const charge = pi ? null : (stripeId(zahlung?.payment?.charge) ?? stripeId(inv.charge));
      if (!pi && !charge) throw new Error('Zahlung zur Rechnung nicht gefunden');
      const refund = await stripe('POST', '/v1/refunds', {
        payment_intent: pi ?? undefined,
        charge: charge ?? undefined,
        amount: Math.min(betrag, Number(inv.amount_paid)),
        reason: 'requested_by_customer',
        metadata: { grund: 'kuendigung_309_nr9', subscription: sub.id, endetAm: String(ende) },
      }, { idempotencyKey: `saldwell-309-erstattung-${sub.id}-${ende}` });
      ergebnis.erstattetCent = Number(refund?.amount) || betrag;
      ergebnis.refundId = stripeId(refund);
    }
  } catch (err) {
    // Das Ende steht, nur die Erstattung fehlt: nicht wiederholen (sonst doppelt), sondern von Hand nachholen
    log?.error?.({ err, sub: sub.id }, 'abo: anteilige Erstattung (§ 309 Nr. 9 BGB) fehlgeschlagen, bitte von Hand erstatten');
    ergebnis.erstattungFehler = true;
  }
  return ergebnis;
}
