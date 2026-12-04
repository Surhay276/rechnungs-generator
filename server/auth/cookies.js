// Cookie-Header lesen und Set-Cookie schreiben, ohne Abhängigkeit.

/** Liest den Cookie-Header in ein Objekt. Der erste Wert eines Namens gewinnt. */
export function leseCookies(header) {
  const ergebnis = Object.create(null);
  if (typeof header !== 'string' || header === '') return ergebnis;
  for (const teil of header.split(';')) {
    const gleich = teil.indexOf('=');
    if (gleich < 0) continue;
    const name = teil.slice(0, gleich).trim();
    if (!name || name in ergebnis) continue;
    let wert = teil.slice(gleich + 1).trim();
    if (wert.length >= 2 && wert.startsWith('"') && wert.endsWith('"')) wert = wert.slice(1, -1);
    try { wert = decodeURIComponent(wert); } catch { /* roh lassen */ }
    ergebnis[name] = wert;
  }
  return ergebnis;
}

const NAME_MUSTER = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const WERT_MUSTER = /^[!#$%&'()*+\-./0-9:<=>?@A-Z[\]^_`a-z{|}~]*$/;

/**
 * Baut einen Set-Cookie-Wert.
 * @param {string} name
 * @param {string} wert
 * @param {{ maxAge?: number, path?: string, httpOnly?: boolean, secure?: boolean, sameSite?: 'Lax'|'Strict'|'None' }} [opt]
 */
export function baueCookie(name, wert, opt = {}) {
  if (!NAME_MUSTER.test(name)) throw new Error('Ungültiger Cookie-Name');
  if (!WERT_MUSTER.test(wert)) throw new Error('Ungültiger Cookie-Wert');
  const teile = [`${name}=${wert}`, `Path=${opt.path ?? '/'}`];
  if (opt.maxAge !== undefined) {
    teile.push(`Max-Age=${Math.max(0, Math.floor(opt.maxAge))}`);
    if (opt.maxAge <= 0) teile.push('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  }
  if (opt.httpOnly !== false) teile.push('HttpOnly');
  if (opt.secure) teile.push('Secure');
  teile.push(`SameSite=${opt.sameSite ?? 'Lax'}`);
  return teile.join('; ');
}
