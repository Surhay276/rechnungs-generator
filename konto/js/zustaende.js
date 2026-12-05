// Gemeinsame Zustände der Konto-Arbeitsseiten (Rechnungen, Angebote, Serien, Archiv, Team, Export):
// Leerzustand (Featured Icon, ein Satz, ein Knopf), Fehler mit „Nochmal versuchen“, freundliche
// Fehlertexte ohne technische Codes und der Hinweis für Steuerberater (nur lesen).
// Gehört zu den Klassen .k-leer, .k-fehlerbox und .k-seiten-skelett in konto/css/konto.css.
// DOM nur über textContent und createElementNS (strenge CSP).

import { ikon } from './ikonen.js';

/** Symbole der Leerzustände: Namen aus ikonen.js (gleiche Bedeutung wie in der Navigation). */
export const LEER_IKON = Object.freeze({
  rechnung: 'file-text',
  angebot: 'file-pen-line',
  serie: 'repeat',
  archiv: 'archive',
  team: 'user-plus',
  export: 'download',
  suche: 'search',
  plus: 'plus',
});

/**
 * Leerzustand bauen: Featured Icon (span.k-leer-zeichen), ein Satz, höchstens ein Knopf.
 * @param {{ ikon?: string, titel: string, text?: string, knopf?: { text: string, href?: string, los?: Function, ikon?: string, schreibt?: boolean } }} o
 *   ikon: Name aus ikonen.js
 * @returns {HTMLElement}
 */
export function leerZustand({ ikon: name = LEER_IKON.rechnung, titel, text = '', knopf = null }) {
  const box = document.createElement('div');
  box.className = 'k-leer einblenden';
  const zeichen = document.createElement('span');
  zeichen.className = 'k-leer-zeichen';
  zeichen.setAttribute('aria-hidden', 'true');
  zeichen.append(ikon(name));
  const t = document.createElement('p');
  t.className = 'k-leer-titel';
  t.textContent = titel;
  box.append(zeichen, t);
  if (text) {
    const p = document.createElement('p');
    p.className = 'k-leer-text';
    p.textContent = text;
    box.append(p);
  }
  if (knopf) {
    const k = document.createElement(knopf.href ? 'a' : 'button');
    k.className = 'k-knopf k-knopf--klein';
    if (knopf.href) k.href = knopf.href;
    else { k.type = 'button'; k.addEventListener('click', () => knopf.los?.()); }
    if (knopf.schreibt) k.setAttribute('data-schreibt', '');
    if (knopf.ikon) k.append(ikon(knopf.ikon));
    const s = document.createElement('span');
    s.textContent = knopf.text;
    k.append(s);
    box.append(k);
  }
  return box;
}

/** Leerzustand in einen Container setzen (ersetzt den Inhalt) und den Container zeigen. */
export function zeigeLeer(container, optionen) {
  if (!container) return;
  container.replaceChildren(leerZustand(optionen));
  container.hidden = false;
}

/**
 * Fehler mit „Nochmal versuchen“. Rot nur hier, alles andere bleibt ruhig grau.
 * @param {HTMLElement} container wird ersetzt und gezeigt
 * @param {{ text: string, nochmal?: Function }} o
 */
export function zeigeFehler(container, { text, nochmal = null }) {
  if (!container) return;
  const box = document.createElement('div');
  box.className = 'k-fehlerbox einblenden';
  box.setAttribute('role', 'alert');
  const p = document.createElement('p');
  p.className = 'k-fehlerbox-text';
  p.textContent = text;
  box.append(p);
  if (nochmal) {
    const k = document.createElement('button');
    k.type = 'button';
    k.className = 'k-knopf k-knopf--zweit k-knopf--klein';
    k.textContent = 'Nochmal versuchen';
    k.addEventListener('click', async () => {
      k.setAttribute('aria-busy', 'true');
      k.disabled = true;
      try { await nochmal(); } finally { k.removeAttribute('aria-busy'); k.disabled = false; }
    });
    box.append(k);
  }
  container.replaceChildren(box);
  container.hidden = false;
}

/** Fehlerbereich leeren und verstecken. */
export function versteckeFehler(container) {
  if (!container) return;
  container.replaceChildren();
  container.hidden = true;
}

export const NUR_LESEN_TEXT = 'Als Steuerberater siehst du hier alles, änderst aber nichts.';

/**
 * Freundlicher Text für einen API-Fehler, ohne technische Codes.
 * @param {{ status?: number, code?: string, message?: string }} err
 * @param {string} standard Text für unerwartete Fehler (z. B. „Deine Angebote konnten gerade nicht geladen werden.“)
 */
export function freundlicherFehler(err, standard = 'Das hat gerade nicht geklappt.') {
  const s = err?.status;
  if (s === 0 || err?.code === 'network') return 'Keine Verbindung. Prüf dein Internet und versuch es nochmal.';
  if (s === 403 && err?.code === 'read_only') return NUR_LESEN_TEXT;
  if (s === 403) return 'Dafür fehlt dir in dieser Firma die Berechtigung. Frag den Inhaber.';
  if (s === 429) return 'Das waren gerade viele Anfragen. Warte einen Moment und versuch es nochmal.';
  if (s >= 400 && s < 500 && err?.message && !/^Fehler \d+$/.test(err.message)) return String(err.message);
  return standard;
}

/**
 * Ruhiger Hinweis oben auf der Seite, wenn die Person als Steuerberater nur lesen darf.
 * Einmal je Seite; vor das erste Kind von main gesetzt.
 */
export function zeigeNurLesenHinweis(main = document.getElementById('inhalt')) {
  if (!main || main.querySelector('.k-nur-lesen')) return;
  const p = document.createElement('p');
  p.className = 'k-hinweis k-nur-lesen einblenden';
  p.textContent = NUR_LESEN_TEXT;
  main.prepend(p);
}

/**
 * Hinweis für Steuerberater automatisch zeigen: sofort, wenn firmenwahl.js die Rolle schon gesetzt hat,
 * sonst sobald das Ereignis „konto:firma“ kommt. Beim Wechsel in eine andere Rolle verschwindet er wieder.
 */
export function nurLesenHinweisAutomatisch() {
  const pruefe = (rolle) => {
    if (rolle === 'accountant') zeigeNurLesenHinweis();
    else document.querySelector('.k-nur-lesen')?.remove();
  };
  pruefe(document.documentElement.dataset.rolle);
  document.addEventListener('konto:firma', (e) => pruefe(e.detail?.rolle));
}
