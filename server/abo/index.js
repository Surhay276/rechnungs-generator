// Abo und Zahlung mit Stripe (Phase H, Teil B). Vertrag: server/abo/README.md.
//
// Registrierung im Koordinator (server/app.js) im DB-Block, nach kontoPlugin und rollenPlugin:
//   await app.register(aboPlugin, { pool, mailer, appOrigin });
// Optionen für Tests: env (Standard process.env), fetch (Standard globalThis.fetch), plan und rechnung
// (Module bzw. Fakes; Standard: server/abo/plan.js und server/abo/rechnung.js, beim ersten Gebrauch geladen),
// jetzt (Uhr), drossel, warteschlange (Set der Hintergrundarbeiten des Vertrags-Plugins).
//
// Routen:
//   GET  /api/abo            Stand (angemeldet)
//   POST /api/abo/checkout   Stripe Checkout bzw. Überweisung (Inhaber, E-Mail bestätigt)
//   POST /api/abo/portal     Stripe-Kundenportal (Inhaber)
//   POST /api/abo/webhook    Stripe-Webhook (ohne Sitzung, roher Körper, Signatur Pflicht, ohne CSRF-Prüfung)
//   POST /api/vertrag/kuendigung, /api/vertrag/widerruf (server/abo/vertrag.js, ohne Anmeldung)
//   GET  /api/abo/rechnungen/:id/pdf|xml (aus server/abo/rechnung.js, aboRechnungRouten)
import { anfragefehler } from '../lib/fehler.js';
import { requireAnmeldung } from '../auth/guard.js';
import { erstelleDrossel } from '../auth/drossel.js';
import { jsonLesen, iso } from '../daten/repo.js';
import { aboKonfig } from './konfig.js';
import { stripeAnfrage, pruefeSignatur, istNichtGefunden, stripeId } from './stripe.js';
import { PREISE, PLAENE, INTERVALLE, lookupKey, preisCent } from './preise.js';
import { verarbeiteEvent, LAUFEND } from './webhook.js';
import { vertragPlugin } from './vertrag.js';
import { portalKonfiguration } from './katalog.js';
import { euroText } from './vorlagen.js';

const MINUTE = 60 * 1000;
const TAG = 24 * 60 * MINUTE;
export const DROSSEL_STANDARD = Object.freeze({
  kaufen: { limit: 20, fensterMs: 15 * MINUTE },
});
/** Tage bis zur Fälligkeit der Rechnung bei Überweisung (Jahresabo). */
export const UEBERWEISUNG_FAELLIG_TAGE = 14;

const LOCALES = ['de', 'en', 'tr'];
const sprache = (l) => (LOCALES.includes(String(l ?? '').slice(0, 2)) ? String(l).slice(0, 2) : 'de');

const SCHEMA_CHECKOUT = {
  body: {
    type: 'object',
    additionalProperties: false,
    propertyNames: { enum: ['plan', 'intervall', 'unternehmer', 'sofortBeginn', 'agb', 'ueberweisung'] },
    properties: {
      plan: { type: 'string', enum: PLAENE },
      intervall: { type: 'string', enum: INTERVALLE },
      unternehmer: { type: 'boolean' },
      sofortBeginn: { type: 'boolean' },
      // ohne type: geprüft wird im Handler auf === true (sonst würde "true" still umgewandelt)
      agb: {},
      ueberweisung: { type: 'boolean' },
    },
    required: ['plan', 'intervall'],
  },
};

const NUR_INHABER = () => anfragefehler(403, 'owner_only', 'Das Abo kann nur der Inhaber der Firma abschließen und verwalten.');

/** Lädt ein Modul beim ersten Gebrauch (oder nimmt das übergebene). */
function lader(gegeben, pfad) {
  let modul = gegeben ?? null;
  return async () => {
    modul ??= await import(pfad);
    return modul;
  };
}

/** Bestellhinweis über dem Knopf in Stripe Checkout (Button-Lösung, § 312j BGB). */
export function bestellHinweis({ plan, intervall, gruender, locale }) {
  const s = sprache(locale);
  const name = `Saldwell ${plan === 'pro' ? 'Pro' : 'Plus'}`;
  const betrag = euroText(preisCent(plan, intervall, gruender));
  const t = {
    de: `Mit dem Klick bestellst du ${name} zahlungspflichtig für ${betrag} pro ${intervall === 'jahr' ? 'Jahr' : 'Monat'} inkl. 19 % USt. Das Abo verlängert sich automatisch um ${intervall === 'jahr' ? 'ein Jahr' : 'einen Monat'} und ist jederzeit zum Ende der Laufzeit kündbar. Es gelten unsere AGB, denen du bei Saldwell zugestimmt hast.`,
    en: `By clicking, you order ${name} with obligation to pay for ${betrag} per ${intervall === 'jahr' ? 'year' : 'month'} incl. 19% VAT. The subscription renews automatically for one ${intervall === 'jahr' ? 'year' : 'month'} and can be cancelled at any time to the end of the term. Our terms, which you accepted at Saldwell, apply.`,
    tr: `Tıklayarak ${name} aboneliğini ${intervall === 'jahr' ? 'yıllık' : 'aylık'} ${betrag} (KDV %19 dahil) karşılığında ödeme yükümlülüğüyle sipariş ediyorsun. Abonelik otomatik olarak ${intervall === 'jahr' ? 'bir yıl' : 'bir ay'} uzar ve dönem sonuna kadar her zaman iptal edilebilir. Saldwell’de kabul ettiğin koşullarımız geçerlidir.`,
  };
  return t[s];
}

/**
 * Bestehendes Abo bei Stripe sofort beenden (Konto löschen). Ohne STRIPE_SECRET_KEY ein No-op.
 * Ein bei Stripe schon gelöschtes Abo gilt als beendet.
 * @returns {Promise<{ beendet: boolean }>}
 */
export async function aboBeenden(pool, userId, { env = process.env, fetch = undefined, konfig = undefined } = {}) {
  const k = konfig ?? aboKonfig(env);
  if (!k.secretKey) return { beendet: false };
  const [z] = await pool.query('SELECT stripe_subscription_id, status FROM subscriptions WHERE user_id = ?', [userId]);
  const sub = z[0];
  if (!sub?.stripe_subscription_id || ['canceled', 'incomplete_expired'].includes(sub.status)) return { beendet: false };
  try {
    await stripeAnfrage(k, 'DELETE', `/v1/subscriptions/${encodeURIComponent(sub.stripe_subscription_id)}`, undefined, { fetch });
  } catch (err) {
    if (!istNichtGefunden(err)) throw err;
  }
  await pool.query(
    "UPDATE subscriptions SET status = 'canceled', canceled_at = COALESCE(canceled_at, ?), cancel_at_period_end = 0 WHERE user_id = ?",
    [new Date(), userId]);
  return { beendet: true };
}

/** Zahl der Abos zum Gründerpreis, die gerade laufen. */
export async function gruenderAnzahl(db) {
  const [[z]] = await db.query(
    `SELECT COUNT(*) AS n FROM subscriptions WHERE founder = 1 AND status IN (${LAUFEND.map(() => '?').join(', ')})`, [...LAUFEND]);
  return Number(z.n);
}

/** Abo-Zeile für die Oberfläche. */
export function aboAusgabe(z) {
  if (!z || !z.stripe_subscription_id || !z.status) return null;
  return {
    plan: z.plan ?? null,
    intervall: z.intervall ?? null,
    status: z.status,
    gruender: Number(z.founder) === 1,
    laeuftBis: iso(z.current_period_end),
    kuendigungZumEnde: Number(z.cancel_at_period_end) === 1,
  };
}

/**
 * @param {import('fastify').FastifyInstance} app
 * @param {{ pool: import('mysql2/promise').Pool, mailer?: object|null, env?: object, fetch?: Function,
 *           appOrigin?: string|null, plan?: object, rechnung?: object, jetzt?: () => Date, drossel?: object,
 *           warteschlange?: Set<Promise<unknown>> }} opts
 */
export async function aboPlugin(app, opts = {}) {
  const { pool, mailer = null } = opts;
  if (!pool) throw new Error('aboPlugin braucht pool');
  const env = opts.env ?? process.env;
  const konfig = aboKonfig(env);
  const holen = opts.fetch ?? undefined;
  const jetzt = opts.jetzt ?? (() => new Date());
  const ursprung = konfig.appOrigin ?? (opts.appOrigin ? new URL(opts.appOrigin).origin : null);
  const plan = lader(opts.plan, './plan.js');
  const rechnung = lader(opts.rechnung, './rechnung.js');
  const drosselKonfig = { ...DROSSEL_STANDARD, ...(opts.drossel || {}) };
  const kaufDrossel = erstelleDrossel(drosselKonfig.kaufen);
  const stripe = (methode, pfad, params, extra = {}) => stripeAnfrage(konfig, methode, pfad, params, { fetch: holen, ...extra });
  const basis = (request) => ursprung ?? `${request.protocol}://${request.host}`;

  if (!app.hasRequestDecorator('konto')) app.decorateRequest('konto', null);

  // Preis-IDs je lookup_key, einmal je Prozess geholt
  let preisIds = null;
  async function preisId(key) {
    if (!preisIds?.has(key)) {
      const keys = PLAENE.flatMap((p) => INTERVALLE.flatMap((i) => [lookupKey(p, i, false), lookupKey(p, i, true)]));
      const liste = await stripe('GET', '/v1/prices', { lookup_keys: keys, active: true, limit: 20 });
      preisIds = new Map((liste?.data ?? []).filter((p) => p?.lookup_key && p?.id).map((p) => [p.lookup_key, p.id]));
    }
    const pid = preisIds.get(key);
    if (!pid) {
      app.log.error({ key }, 'abo: Preis in Stripe nicht gefunden (scripts/stripe-einrichten.mjs ausführen)');
      preisIds = null;
      throw anfragefehler(503, 'price_missing', 'Dieser Tarif ist gerade nicht bestellbar.');
    }
    return pid;
  }

  function drossle(userId) {
    if (!kaufDrossel.versuch(`user:${userId}`)) {
      throw anfragefehler(429, 'rate_limited', 'Zu viele Versuche. Bitte warte etwas und versuche es erneut.');
    }
  }

  /** Inhaber der aktiven Firma (oder man selbst ohne Firma) und ob man selbst verwalten darf. */
  async function eigentuemer(request) {
    const konto = request.konto;
    const company = konto.company;
    if (!company?.id || company.role === 'owner') return { ownerId: konto.user.id, darfVerwalten: true };
    const [z] = await pool.query('SELECT owner_user_id FROM companies WHERE id = ?', [company.id]);
    return { ownerId: z[0]?.owner_user_id ?? konto.user.id, darfVerwalten: false };
  }

  function nurInhaber(request) {
    const konto = request.konto;
    if (!konto?.user) throw anfragefehler(401, 'auth_required', 'Bitte melde dich an.');
    if (!konto.user.emailVerified) throw anfragefehler(403, 'email_unverified', 'Bitte bestätige zuerst deine E-Mail-Adresse.');
    if (konto.company?.id && konto.company.role !== 'owner') throw NUR_INHABER();
  }

  async function aboZeile(userId) {
    const [z] = await pool.query('SELECT * FROM subscriptions WHERE user_id = ?', [userId]);
    return z[0] ?? null;
  }

  // ---------- GET /api/abo ----------
  app.get('/api/abo', { preHandler: requireAnmeldung }, async (request) => {
    const { ownerId, darfVerwalten } = await eigentuemer(request);
    const nun = jetzt();
    const p = await plan();
    const stand = await p.planLesen(pool, ownerId, nun);
    const ende = stand?.testEndetAm ? new Date(stand.testEndetAm) : null;
    const testTageRest = ende ? Math.max(0, Math.ceil((ende.getTime() - nun.getTime()) / TAG)) : null;
    let rechnungen = [];
    if (darfVerwalten) {
      const [z] = await pool.query(
        `SELECT id, number, kind, issue_date, gross_cents, currency FROM billing_invoices
          WHERE user_id = ? ORDER BY issue_date DESC, created_at DESC LIMIT 200`, [ownerId]);
      rechnungen = z.map((r) => ({
        id: r.id, nummer: r.number, art: r.kind, datum: String(r.issue_date), bruttoCents: Number(r.gross_cents), waehrung: r.currency,
      }));
    }
    return {
      plan: stand?.plan ?? 'free',
      quelle: stand?.quelle ?? 'free',
      testEndetAm: iso(ende),
      testTageRest,
      abo: aboAusgabe(stand?.abo ?? null),
      darfVerwalten,
      kaufMoeglich: konfig.kaufMoeglich,
      testmodus: konfig.testmodus,
      gruenderFrei: (await gruenderAnzahl(pool)) < konfig.gruenderMax,
      preise: PREISE,
      rechnungen,
    };
  });

  // ---------- POST /api/abo/checkout ----------
  app.post('/api/abo/checkout', { schema: SCHEMA_CHECKOUT, attachValidation: true, bodyLimit: 4 * 1024 }, async (request) => {
    nurInhaber(request);
    if (request.validationError) throw anfragefehler(400, 'invalid_request', 'Die Anfrage ist ungültig.');
    const b = request.body;
    if (b.agb !== true) throw anfragefehler(400, 'terms_required', 'Bitte akzeptiere die AGB.');
    if (b.ueberweisung === true && b.intervall !== 'jahr') {
      throw anfragefehler(400, 'transfer_yearly_only', 'Überweisung geht nur beim Jahresabo.');
    }
    if (!konfig.kaufMoeglich) throw anfragefehler(503, 'purchase_unavailable', 'Bezahlen ist gerade nicht möglich.');
    const { user } = request.konto;
    drossle(user.id);
    const vorhanden = await aboZeile(user.id);
    if (vorhanden?.stripe_subscription_id && LAUFEND.includes(vorhanden.status)) {
      throw anfragefehler(409, 'already_subscribed', 'Du hast schon ein Abo. Den Tarif wechselst du unter „Abo verwalten“.');
    }
    const gruender = (await gruenderAnzahl(pool)) < konfig.gruenderMax;
    const key = lookupKey(b.plan, b.intervall, gruender);
    const price = await preisId(key);
    const locale = sprache(user.locale);
    const metadata = {
      userId: user.id,
      plan: b.plan,
      intervall: b.intervall,
      gruender: String(gruender),
      unternehmer: String(b.unternehmer === true),
      sofortBeginn: String(b.sofortBeginn === true),
    };
    const abo = `${basis(request)}/konto/abo.html`;

    if (b.ueberweisung === true) {
      const url = await ueberweisungBestellen(request, { vorhanden, price, metadata, locale });
      return { url, art: 'ueberweisung', gruender };
    }

    const customer = vorhanden?.stripe_customer_id ?? null;
    const session = await stripe('POST', '/v1/checkout/sessions', {
      mode: 'subscription',
      line_items: [{ price, quantity: 1 }],
      client_reference_id: user.id,
      customer: customer ?? undefined,
      customer_email: customer ? undefined : user.email,
      // Mit vorhandenem Kunden verlangt Stripe das für Rechnungsanschrift und Steuer-ID
      customer_update: customer ? { name: 'auto', address: 'auto' } : undefined,
      locale,
      billing_address_collection: 'required',
      tax_id_collection: { enabled: true },
      metadata,
      subscription_data: { metadata },
      // Saldwell ist selbst Verkäufer und stellt eigene E-Rechnungen aus: kein Stripe als Händler (Managed Payments),
      // keine Umrechnung in fremde Währungen. submit_type 'pay' lehnt Stripe im Abo-Modus ab.
      managed_payments: { enabled: false },
      adaptive_pricing: { enabled: false },
      custom_text: { submit: { message: bestellHinweis({ plan: b.plan, intervall: b.intervall, gruender, locale }) } },
      success_url: `${abo}?status=erfolg`,
      cancel_url: `${abo}?status=abbruch`,
    });
    if (typeof session?.url !== 'string') throw anfragefehler(502, 'stripe_error', 'Die Zahlung ist gerade nicht erreichbar.');
    return { url: session.url, art: 'checkout', gruender };
  });

  /**
   * Jahresabo per Überweisung: Stripe Checkout kann customer_balance nicht im Abo-Modus, darum legt Saldwell
   * das Abo direkt an (collection_method=send_invoice) und schickt zur Rechnungsseite von Stripe mit den
   * Bankdaten. Die Bestellung ist mit „zahlungspflichtig bestellen“ in Saldwell schon abgegeben.
   * Rechnungsanschrift kommt aus den Einstellungen der aktiven Firma.
   */
  async function ueberweisungBestellen(request, { vorhanden, price, metadata, locale }) {
    const { user, company } = request.konto;
    const [z] = company?.id ? await pool.query('SELECT name, settings FROM companies WHERE id = ?', [company.id]) : [[]];
    const firma = jsonLesen(z[0]?.settings ?? null)?.company ?? {};
    const t = (v) => (typeof v === 'string' ? v.trim() : '');
    const billing = {
      name: null,
      firma: t(firma.name) || t(z[0]?.name) || null,
      strasse: t(firma.street) || null,
      plz: t(firma.zip) || null,
      ort: t(firma.city) || null,
      land: (t(firma.country) || 'DE').toUpperCase().slice(0, 2),
      ustId: t(firma.vatId) || null,
      email: user.email,
    };
    if (!billing.firma || !billing.strasse || !billing.plz || !billing.ort) {
      throw anfragefehler(400, 'address_required',
        'Für die Überweisung brauchen wir deine Rechnungsanschrift. Trag sie in den Einstellungen deiner Firma ein.');
    }
    const kunde = {
      email: user.email,
      name: billing.firma,
      address: { line1: billing.strasse, postal_code: billing.plz, city: billing.ort, country: billing.land },
      preferred_locales: [locale],
      metadata: { userId: user.id },
    };
    let customer = vorhanden?.stripe_customer_id ?? null;
    if (customer) await stripe('POST', `/v1/customers/${encodeURIComponent(customer)}`, kunde);
    else customer = stripeId(await stripe('POST', '/v1/customers', kunde));
    if (!customer) throw anfragefehler(502, 'stripe_error', 'Die Zahlung ist gerade nicht erreichbar.');
    await pool.query(
      `INSERT INTO subscriptions (user_id, stripe_customer_id, billing, business) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE stripe_customer_id = COALESCE(stripe_customer_id, VALUES(stripe_customer_id)),
           billing = VALUES(billing), business = VALUES(business)`,
      [user.id, customer, JSON.stringify(billing), metadata.unternehmer === 'true' ? 1 : 0]);
    const sub = await stripe('POST', '/v1/subscriptions', {
      customer,
      items: [{ price, quantity: 1 }],
      collection_method: 'send_invoice',
      days_until_due: UEBERWEISUNG_FAELLIG_TAGE,
      payment_settings: { payment_method_types: ['customer_balance'] },
      metadata,
      expand: ['latest_invoice'],
    });
    let invoice = sub?.latest_invoice && typeof sub.latest_invoice === 'object' ? sub.latest_invoice : null;
    if (!invoice && stripeId(sub?.latest_invoice)) invoice = await stripe('GET', `/v1/invoices/${encodeURIComponent(stripeId(sub.latest_invoice))}`);
    if (invoice?.status === 'draft') invoice = await stripe('POST', `/v1/invoices/${encodeURIComponent(invoice.id)}/finalize`, {});
    if (typeof invoice?.hosted_invoice_url !== 'string') throw anfragefehler(502, 'stripe_error', 'Die Zahlung ist gerade nicht erreichbar.');
    return invoice.hosted_invoice_url;
  }

  // ---------- POST /api/abo/portal ----------
  app.post('/api/abo/portal', { bodyLimit: 1024 }, async (request) => {
    nurInhaber(request);
    if (!konfig.kaufMoeglich) throw anfragefehler(503, 'purchase_unavailable', 'Bezahlen ist gerade nicht möglich.');
    const { user } = request.konto;
    drossle(user.id);
    const z = await aboZeile(user.id);
    if (!z?.stripe_customer_id) throw anfragefehler(409, 'no_subscription', 'Du hast noch kein Abo.');
    // Eigene Portal-Konfiguration je Preisgruppe, damit der Tarifwechsel beim Gründerpreis bleibt (katalog.js)
    let configuration;
    try { configuration = (await portalKonfiguration(stripe, Boolean(z.founder))) ?? undefined; } catch { configuration = undefined; }
    const sitzung = await stripe('POST', '/v1/billing_portal/sessions', {
      customer: z.stripe_customer_id,
      configuration,
      return_url: `${basis(request)}/konto/abo.html`,
      locale: sprache(user.locale),
    });
    if (typeof sitzung?.url !== 'string') throw anfragefehler(502, 'stripe_error', 'Die Zahlung ist gerade nicht erreichbar.');
    return { url: sitzung.url };
  });

  // ---------- POST /api/abo/webhook (eigener Kontext: roher Körper) ----------
  await app.register(async (sub) => {
    sub.removeAllContentTypeParsers();
    sub.addContentTypeParser('*', { parseAs: 'buffer' }, (request, body, done) => done(null, body));
    sub.post('/api/abo/webhook', { bodyLimit: 1024 * 1024 }, async (request, reply) => {
      if (!konfig.webhookSecret) {
        request.log.error('abo: STRIPE_WEBHOOK_SECRET fehlt, Webhook abgelehnt');
        throw anfragefehler(503, 'webhook_unconfigured', 'Webhook ist nicht eingerichtet.');
      }
      const roh = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
      const event = pruefeSignatur(roh, request.headers['stripe-signature'], konfig.webhookSecret, { jetzt: jetzt() });
      try {
        const r = await verarbeiteEvent(pool, event, {
          konfig, fetch: holen, plan, rechnung, mailer, log: request.log, jetzt, appOrigin: ursprung,
        });
        return reply.send({ ok: true, ergebnis: r.ergebnis });
      } catch (err) {
        request.log.error({ err, event: event.id, typ: event.type }, 'abo: Webhook-Verarbeitung fehlgeschlagen');
        return reply.code(500).send({ error: 'Interner Serverfehler', status: 500 });
      }
    });
  });

  // ---------- Kündigen und Widerrufen (ohne Anmeldung) ----------
  await app.register(vertragPlugin, {
    pool, mailer, konfig, fetch: holen, plan, jetzt, drossel: opts.drossel, warteschlange: opts.warteschlange,
  });

  // ---------- Downloads der eigenen Abo-Rechnungen (Teil D) ----------
  let rechnungModul = opts.rechnung ?? null;
  if (!rechnungModul) {
    try {
      rechnungModul = await import('./rechnung.js');
    } catch (err) {
      // Solange Teil D fehlt, startet der Server trotzdem (nur diese Routen fehlen)
      if (err?.code !== 'ERR_MODULE_NOT_FOUND' || !String(err?.message).includes('rechnung.js')) throw err;
      app.log.warn('abo: server/abo/rechnung.js fehlt, keine Download-Routen für Abo-Rechnungen');
    }
  }
  if (typeof rechnungModul?.aboRechnungRouten === 'function') await rechnungModul.aboRechnungRouten(app, { pool });
}
