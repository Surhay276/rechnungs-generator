// Konfiguration für Abo und Zahlung (Phase H, TP23), nur aus Umgebungsvariablen (siehe server/abo/README.md).
// Secrets (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET) haben keinen Standardwert und stehen nie im Repo.
import { GRUENDER_MAX_STANDARD } from './preise.js';

/** Stripe-API-Version, mit der Saldwell spricht (Kopf Stripe-Version, auch für den Webhook-Endpunkt). */
export const STRIPE_API_VERSION = '2025-03-31.basil';

/** Adresse für Kopien von Kündigungen und Widerrufen. */
export const KONTAKT_ADRESSE = 'kontakt@saldwell.com';

function ganzzahl(wert, standard) {
  if (wert === undefined || wert === null || String(wert).trim() === '') return standard;
  const n = Number.parseInt(String(wert).trim(), 10);
  return Number.isInteger(n) && n >= 0 ? n : standard;
}

function ursprung(wert) {
  const text = String(wert ?? '').trim();
  if (!text) return null;
  try { return new URL(text).origin; } catch { return null; }
}

/**
 * @param {Record<string, string|undefined>} [env]
 * @returns {{ secretKey: string|null, webhookSecret: string|null, kaufMoeglich: boolean, testmodus: boolean,
 *             gruenderMax: number, appOrigin: string|null }}
 */
export function aboKonfig(env = process.env) {
  const secretKey = String(env.STRIPE_SECRET_KEY ?? '').trim() || null;
  const webhookSecret = String(env.STRIPE_WEBHOOK_SECRET ?? '').trim() || null;
  return Object.freeze({
    secretKey,
    webhookSecret,
    kaufMoeglich: Boolean(secretKey),
    // sk_test_… oder eingeschränkter Schlüssel rk_test_…
    testmodus: Boolean(secretKey) && /^(sk|rk)_test_/.test(secretKey),
    gruenderMax: ganzzahl(env.GRUENDER_MAX, GRUENDER_MAX_STANDARD),
    appOrigin: ursprung(env.APP_ORIGIN),
  });
}
