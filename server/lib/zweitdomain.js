// Zweitdomains der App (z. B. app.saldwell.de): leiten dauerhaft auf APP_ORIGIN weiter.
// Warum kein echter Alias: Sitzungs-Cookie, CSRF-Prüfung, Links in E-Mails und der Rücksprung aus Stripe
// hängen an genau einer Herkunft. Auf einer zweiten Domain wäre man nach jedem Mail-Link abgemeldet.

/** Standard, wenn WEITERLEITUNG_HOSTS nicht gesetzt ist. */
export const STANDARD_ZWEITDOMAINS = Object.freeze(['app.saldwell.de', 'www.app.saldwell.de']);

/** Liest WEITERLEITUNG_HOSTS (Komma-Liste). Leer gesetzt schaltet die Weiterleitung ab. */
export function zweitdomainsAusEnv(wert) {
  if (wert === undefined || wert === null) return [...STANDARD_ZWEITDOMAINS];
  return String(wert).split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
}

/** Host ohne Port, klein geschrieben. */
function nurHost(host) {
  return String(host ?? '').trim().toLowerCase().replace(/:\d+$/, '');
}

/**
 * Ziel der Weiterleitung oder null.
 * @param {{ host: string|undefined, url: string, appOrigin: string|null, zweitdomains: string[] }} a
 */
export function weiterleitungsZiel({ host, url, appOrigin, zweitdomains }) {
  if (!appOrigin || !zweitdomains?.length) return null;
  const h = nurHost(host);
  const ziel = new URL(appOrigin);
  if (!h || h === ziel.hostname || !zweitdomains.includes(h)) return null;
  const pfad = String(url ?? '/').startsWith('/') ? url : '/';
  return ziel.origin + pfad;
}
