// Gemeinsame Zustände der Konto-Arbeitsseiten (Rechnungen, Angebote, Serien, Archiv, Team, Export):
// Leerzustand (kleines Icon, ein Satz, ein Knopf), Fehler mit „Nochmal versuchen“, freundliche
// Fehlertexte ohne technische Codes und der Hinweis für Steuerberater (nur lesen).
// Gehört zu den Klassen .k-leer, .k-fehlerbox und .k-seiten-skelett in konto/css/konto.css.
// DOM nur über textContent und createElementNS (strenge CSP).

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Kleine Icons (Pfade im 24er-Raster wie im Rest des Kontos). */
export const LEER_IKON = Object.freeze({
  rechnung: ['M4 2v20l3-2 3 2 2-2 2 2 3-2 3 2V2l-3 2-3-2-2 2-2-2-3 2Z', 'M8 8h8', 'M8 12h8', 'M8 16h5'],
  angebot: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z', 'M14 2v6h6', 'M9 13h6', 'M9 17h4'],
  serie: ['M21 12a9 9 0 1 1-3-6.7L21 8', 'M21 3v5h-5'],
  archiv: ['M3 4h18v4H3Z', 'M5 8v12h14V8', 'M10 12h4'],
  team: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z', 'M19 8v6', 'M22 11h-6'],
  export: ['M12 3v12', 'm7 10 5 5 5-5', 'M5 21h14'],
  suche: ['M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14Z', 'm20 20-3.5-3.5'],
  plus: ['M12 5v14', 'M5 12h14'],
});

function ikon(pfade, klasse = 'k-ikon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', klasse);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of pfade) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

/**
 * Leerzustand bauen: kleines Icon, ein Satz, höchstens ein Knopf.
 * @param {{ ikon?: string[], titel: string, text?: string, knopf?: { text: string, href?: string, los?: Function, ikon?: string[], schreibt?: boolean } }} o
 * @returns {HTMLElement}
 */
export function leerZustand({ ikon: pfade = LEER_IKON.rechnung, titel, text = '', knopf = null }) {
  const box = document.createElement('div');
  box.className = 'k-leer einblenden';
  const zeichen = document.createElement('span');
  zeichen.className = 'k-leer-zeichen';
  zeichen.append(ikon(pfade));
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
