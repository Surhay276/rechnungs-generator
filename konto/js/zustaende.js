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

// ---------- Toast (Notification nach Untitled UI) ----------
// Eine schwebende Meldung zur Zeit: weiße Karte mit Featured Icon (wie .k-hinweis & Co.), Schatten lg,
// Schließen-X. Desktop unten rechts, Handy unten über volle Breite (über der Tab-Leiste).
// Der Bereich ist ein aria-live-Bereich und bleibt im DOM, damit Screenreader jede neue Meldung ansagen.

let toastZeit;
/**
 * Kurze Meldung schwebend zeigen.
 * @param {string} text
 * @param {{ art?: 'erfolg'|'hinweis'|'warnung'|'fehler', titel?: string, link?: { text: string, href: string, neu?: boolean }, dauer?: number }} [o]
 *   dauer in ms; 0 = bleibt, bis man sie schließt (z. B. offline)
 */
export function zeigeToast(text, { art = 'erfolg', titel = '', link = null, dauer = art === 'fehler' ? 7000 : 4000 } = {}) {
  let bereich = document.getElementById('k-toast');
  if (!bereich) {
    bereich = document.createElement('div');
    bereich.setAttribute('id', 'k-toast');
    bereich.className = 'k-toast-bereich';
    bereich.setAttribute('role', 'status');
    bereich.setAttribute('aria-live', 'polite');
    document.body.append(bereich);
  }
  clearTimeout(toastZeit);
  if (!text) { bereich.replaceChildren(); return; }
  const karte = document.createElement('div');
  karte.className = `k-toast k-${art}`;
  if (titel) {
    const t = document.createElement('strong');
    t.className = 'k-meldung-titel';
    t.textContent = titel;
    karte.append(t);
  }
  const s = document.createElement('span');
  s.textContent = text;
  karte.append(s);
  if (link) {
    const a = document.createElement('a');
    a.className = 'k-link';
    a.href = link.href;
    if (link.neu) { a.target = '_blank'; a.rel = 'noopener'; }
    a.textContent = link.text;
    karte.append(a);
  }
  const zu = document.createElement('button');
  zu.type = 'button';
  zu.className = 'k-toast-zu';
  zu.setAttribute('aria-label', 'Schließen');
  zu.append(ikon('x'));
  const weg = () => {
    karte.classList.add('ist-weg');
    setTimeout(() => karte.remove(), 200);
  };
  zu.addEventListener('click', weg);
  karte.append(zu);
  bereich.replaceChildren(karte);
  if (dauer > 0) toastZeit = setTimeout(weg, dauer);
}

/** Offline und wieder online als Toast melden (einmal je Seite einschalten). */
export function verbindungMelden() {
  if (verbindungMelden.an) return;
  verbindungMelden.an = true;
  addEventListener('offline', () => zeigeToast('Ohne Internet wird nichts gespeichert. Sobald du wieder online bist, geht es weiter.', { art: 'warnung', titel: 'Keine Verbindung', dauer: 0 }));
  addEventListener('online', () => zeigeToast('Du bist wieder online.', { art: 'erfolg' }));
}

// ---------- Bestätigungsdialog (Modal nach Untitled UI) ----------
/**
 * Kurze Rückfrage mit Featured Icon, Titel, einem Satz und zwei gleich breiten Knöpfen.
 * Bei gefahr: rotes Icon und roter Knopf. Fokus startet auf „Abbrechen“.
 * @param {{ titel: string, text: string, ja: string, nein?: string, gefahr?: boolean, ikon?: string }} o
 * @returns {Promise<boolean>} true bei Bestätigung
 */
export function frage({ titel, text, ja, nein = 'Abbrechen', gefahr = false, ikon: name = gefahr ? 'trash' : 'info' }) {
  return new Promise((fertig) => {
    let d = document.getElementById('k-frage');
    if (!d) {
      d = document.createElement('dialog');
      d.setAttribute('id', 'k-frage');
      d.className = 'k-frage';
      d.setAttribute('aria-labelledby', 'k-frage-titel');
      d.setAttribute('aria-describedby', 'k-frage-text');
      d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
      document.body.append(d);
    }
    const zeichen = document.createElement('span');
    zeichen.className = `k-featured k-featured--lg${gefahr ? ' k-featured--fehler' : ''}`;
    zeichen.setAttribute('aria-hidden', 'true');
    zeichen.append(ikon(name));
    const h = document.createElement('h2');
    h.id = 'k-frage-titel';
    h.className = 'k-frage-titel';
    h.textContent = titel;
    const p = document.createElement('p');
    p.id = 'k-frage-text';
    p.className = 'k-frage-text';
    p.textContent = text;
    const neinK = document.createElement('button');
    neinK.type = 'button';
    neinK.className = 'k-knopf k-knopf--zweit';
    neinK.textContent = nein;
    const jaK = document.createElement('button');
    jaK.type = 'button';
    jaK.className = `k-knopf${gefahr ? ' k-knopf--gefahr' : ''}`;
    jaK.textContent = ja;
    const knoepfe = document.createElement('div');
    knoepfe.className = 'k-frage-knoepfe';
    knoepfe.append(neinK, jaK);
    d.replaceChildren(zeichen, h, p, knoepfe);
    let ergebnis = false;
    neinK.addEventListener('click', () => d.close());
    jaK.addEventListener('click', () => { ergebnis = true; d.close(); });
    d.addEventListener('close', () => fertig(ergebnis), { once: true });
    if (!d.open) { try { d.showModal(); } catch { d.setAttribute('open', ''); } }
    neinK.focus();
  });
}
