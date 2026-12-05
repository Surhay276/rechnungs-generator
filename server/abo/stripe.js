// Kleiner Stripe-Client ohne SDK (keine npm-Abhängigkeit): Anfragen per fetch, Formular-Kodierung
// verschachtelter Parameter wie Stripe sie erwartet (a[b][0]=…), Signaturprüfung für Webhooks.
// Vertrag: server/abo/README.md, Teil B.
import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { anfragefehler } from '../lib/fehler.js';
import { STRIPE_API_VERSION } from './konfig.js';

export const STRIPE_API = 'https://api.stripe.com';
export const SIGNATUR_TOLERANZ_SEK = 300;

/**
 * Wandelt ein (verschachteltes) Objekt in Formular-Paare um: { a: { b: [1, 2] } } → a[b][0]=1&a[b][1]=2.
 * undefined und null werden ausgelassen, true/false als "true"/"false", Date als Unix-Sekunden.
 * @returns {Array<[string, string]>}
 */
export function formPaare(params, praefix = '') {
  const paare = [];
  if (params === undefined || params === null) return paare;
  const eintraege = Array.isArray(params) ? params.map((v, i) => [String(i), v]) : Object.entries(params);
  for (const [k, v] of eintraege) {
    if (v === undefined || v === null) continue;
    const name = praefix ? `${praefix}[${k}]` : k;
    if (v instanceof Date) paare.push([name, String(Math.floor(v.getTime() / 1000))]);
    else if (typeof v === 'object') paare.push(...formPaare(v, name));
    else paare.push([name, String(v)]);
  }
  return paare;
}

/** application/x-www-form-urlencoded wie Stripe (Klammern bleiben lesbar kodiert). */
export function formKodieren(params) {
  return formPaare(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}

function stripeFehler(meldung, details) {
  const err = anfragefehler(502, 'stripe_error', meldung);
  err.stripe = details;
  return err;
}

/**
 * Anfrage an die Stripe-API.
 * @param {{ secretKey: string|null }} konfig  aus aboKonfig()
 * @param {'GET'|'POST'|'DELETE'} methode
 * @param {string} pfad  z. B. '/v1/checkout/sessions'
 * @param {object} [params]  bei GET/DELETE als Query, bei POST als Körper
 * @param {{ fetch?: typeof fetch, idempotencyKey?: string }} [opts]
 * @returns {Promise<object>} JSON von Stripe
 * Fehler: anfragefehler(502, 'stripe_error') mit err.stripe = { status, type, code, message }.
 */
export async function stripeAnfrage(konfig, methode, pfad, params = undefined, opts = {}) {
  if (!konfig?.secretKey) throw anfragefehler(503, 'purchase_unavailable', 'Bezahlen ist gerade nicht möglich.');
  const holen = opts.fetch ?? globalThis.fetch;
  const kodiert = formKodieren(params);
  let url = `${STRIPE_API}${pfad}`;
  const kopf = {
    Authorization: `Bearer ${konfig.secretKey}`,
    'Stripe-Version': STRIPE_API_VERSION,
  };
  let body;
  if (methode === 'POST') {
    kopf['Content-Type'] = 'application/x-www-form-urlencoded';
    kopf['Idempotency-Key'] = opts.idempotencyKey ?? randomUUID();
    body = kodiert;
  } else if (kodiert) {
    url += `${url.includes('?') ? '&' : '?'}${kodiert}`;
  }
  let antwort;
  try {
    antwort = await holen(url, { method: methode, headers: kopf, body, signal: AbortSignal.timeout(20_000) });
  } catch (err) {
    throw stripeFehler('Die Zahlung ist gerade nicht erreichbar. Bitte versuch es später noch einmal.',
      { status: 0, type: 'network', message: String(err?.message ?? err) });
  }
  let daten = null;
  try { daten = await antwort.json(); } catch { daten = null; }
  if (!antwort.ok) {
    const e = daten?.error ?? {};
    throw stripeFehler('Die Zahlung ist gerade nicht erreichbar. Bitte versuch es später noch einmal.',
      { status: antwort.status, type: e.type ?? null, code: e.code ?? null, message: e.message ?? null });
  }
  return daten ?? {};
}

/** true, wenn der Fehler von Stripe „gibt es nicht“ bedeutet (404 bzw. resource_missing). */
export function istNichtGefunden(err) {
  return err?.stripe?.status === 404 || err?.stripe?.code === 'resource_missing';
}

/** Zerlegt den Kopf Stripe-Signature: t=…,v1=…,v1=…,v0=… */
export function signaturKopfLesen(kopf) {
  const ergebnis = { t: null, v1: [] };
  for (const teil of String(kopf ?? '').split(',')) {
    const i = teil.indexOf('=');
    if (i < 0) continue;
    const k = teil.slice(0, i).trim();
    const v = teil.slice(i + 1).trim();
    if (k === 't' && /^\d{1,12}$/.test(v)) ergebnis.t = Number(v);
    else if (k === 'v1' && /^[0-9a-f]{64}$/i.test(v)) ergebnis.v1.push(v.toLowerCase());
  }
  return ergebnis;
}

/** Signatur wie Stripe: HMAC-SHA256 über "<t>.<roher Körper>" mit dem Webhook-Secret, hex. */
export function signaturBerechnen(rohKoerper, t, secret) {
  return createHmac('sha256', secret).update(`${t}.`).update(rohKoerper).digest('hex');
}

/**
 * Prüft die Webhook-Signatur. Wirft anfragefehler(400, 'invalid_signature') bei fehlendem, falschem
 * oder zu altem Kopf; liefert sonst das geparste Event.
 * @param {Buffer} rohKoerper  unveränderter Körper der Anfrage
 * @param {string} kopf        Wert von Stripe-Signature
 * @param {string} secret      whsec_…
 * @param {{ toleranzSek?: number, jetzt?: Date }} [opts]
 */
export function pruefeSignatur(rohKoerper, kopf, secret, { toleranzSek = SIGNATUR_TOLERANZ_SEK, jetzt = new Date() } = {}) {
  const falsch = () => anfragefehler(400, 'invalid_signature', 'Die Signatur ist ungültig.');
  if (!secret || !Buffer.isBuffer(rohKoerper)) throw falsch();
  const { t, v1 } = signaturKopfLesen(kopf);
  if (t === null || !v1.length) throw falsch();
  if (Math.abs(Math.floor(jetzt.getTime() / 1000) - t) > toleranzSek) throw falsch();
  const erwartet = Buffer.from(signaturBerechnen(rohKoerper, t, secret), 'hex');
  const passt = v1.some((s) => {
    const gegeben = Buffer.from(s, 'hex');
    return gegeben.length === erwartet.length && timingSafeEqual(gegeben, erwartet);
  });
  if (!passt) throw falsch();
  let event;
  try { event = JSON.parse(rohKoerper.toString('utf8')); } catch { throw falsch(); }
  if (!event || typeof event !== 'object' || typeof event.id !== 'string' || typeof event.type !== 'string') throw falsch();
  return event;
}

/** Kopf Stripe-Signature für Tests und Werkzeuge. */
export function signaturKopf(rohKoerper, secret, t = Math.floor(Date.now() / 1000)) {
  return `t=${t},v1=${signaturBerechnen(rohKoerper, t, secret)}`;
}

// ---------- Lesen von Stripe-Objekten (robust über API-Versionen) ----------

const id = (v) => (typeof v === 'string' ? v : (v && typeof v === 'object' && typeof v.id === 'string' ? v.id : null));
export { id as stripeId };

/** Ende der laufenden Abrechnungsperiode (Unix-Sekunden): ab basil am Subscription Item, früher am Abo. */
export function periodenEnde(sub) {
  const items = sub?.items?.data ?? [];
  const werte = items.map((it) => it?.current_period_end).filter((v) => Number.isInteger(v));
  if (werte.length) return Math.max(...werte);
  return Number.isInteger(sub?.current_period_end) ? sub.current_period_end : null;
}

/** Beginn der laufenden Abrechnungsperiode (Unix-Sekunden), wie periodenEnde. */
export function periodenBeginn(sub) {
  const werte = (sub?.items?.data ?? []).map((it) => it?.current_period_start).filter((v) => Number.isInteger(v));
  if (werte.length) return Math.min(...werte);
  return Number.isInteger(sub?.current_period_start) ? sub.current_period_start : null;
}

/** Abo-ID einer Rechnung: ab basil unter parent.subscription_details, früher invoice.subscription. */
export function rechnungAbo(invoice) {
  return id(invoice?.parent?.subscription_details?.subscription) ?? id(invoice?.subscription) ?? null;
}

/** Metadaten des Abos an einer Rechnung (ab basil parent.subscription_details.metadata). */
export function rechnungAboMetadaten(invoice) {
  return invoice?.parent?.subscription_details?.metadata ?? invoice?.subscription_details?.metadata ?? {};
}

/** lookup_key des ersten Preises im Abo. */
export function aboLookupKey(sub) {
  const it = sub?.items?.data?.[0];
  return it?.price?.lookup_key ?? it?.plan?.lookup_key ?? null;
}
