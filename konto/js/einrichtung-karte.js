// Karte "Einrichtung" fürs Dashboard: was nach der Registrierung noch offen ist, höchstens 4 Punkte.
// Aufruf (konto/js/uebersicht.js) mit <section id="einrichtung" hidden>:
//   import { zeigeEinrichtung } from './einrichtung-karte.js';
//   zeigeEinrichtung(document.getElementById('einrichtung'), ich);   // ich = GET /api/konto/ich
// Stand kommt von GET /api/konto/einrichtung; "Ausblenden" schickt PUT { ausgeblendet: true }.
// Fertig oder ausgeblendet: container.hidden = true. Ausgabe nur über textContent.
import { api } from './api.js';

const TEXTE = Object.freeze({
  titel: 'Einrichtung',
  laden: 'Einrichtung wird geladen',
  zahl: (erledigt, gesamt) => `${erledigt} von ${gesamt}`,
  ausblenden: 'Ausblenden',
  optional: 'optional',
  fortschritt: (erledigt, gesamt) => `${erledigt} von ${gesamt} erledigt`,
  schritte: Object.freeze({
    firma: 'Deine Firmendaten',
    bezahlung: 'Bankverbindung',
    'erste-rechnung': 'Erste Rechnung schreiben',
  }),
});

const ZIELE = Object.freeze({
  firma: '/konto/willkommen.html#schritt=firma',
  bezahlung: '/konto/willkommen.html#schritt=bezahlung',
  'erste-rechnung': '/',
});

const CSS = '/konto/css/willkommen.css';
const SVG_NS = 'http://www.w3.org/2000/svg';
// Merker im Browser: Karte war zuletzt aus, dann kein Platzhalter (sonst springt die Seite kurz).
// localStorage statt sessionStorage, damit auch der erste Aufruf einer neuen Sitzung ruhig bleibt.
const AUS_KEY = 'saldwell:einrichtung:aus';
const STANDARD_SCHRITTE = Object.freeze(['firma', 'bezahlung', 'erste-rechnung']);
// Die Wahl „Daten übernehmen“ zeigt die Karte nicht: sie ist nur eine Frage, keine Aufgabe
const NICHT_ZEIGEN = new Set(['uebernahme']);

function el(tag, eigenschaften = {}, kinder = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(eigenschaften)) {
    if (v == null || v === false) continue;
    if (k === 'text') e.textContent = v;
    else if (k === 'klasse') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const kind of kinder) if (kind != null) e.append(kind);
  return e;
}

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

function ladeStil() {
  if (document.querySelector(`link[href="${CSS}"]`)) return;
  document.head.append(el('link', { rel: 'stylesheet', href: CSS }));
}

const merkeAus = (aus) => { try { localStorage.setItem(AUS_KEY, aus ? '1' : '0'); } catch { /* egal */ } };
const warSichtbar = () => { try { return localStorage.getItem(AUS_KEY) === '0'; } catch { return false; } };

/**
 * Platzhalter in echter Größe: dieselbe Karte mit allen Punkten offen, Inhalte nur angedeutet
 * (willkommen.css, .ei-laedt). So springt beim Austausch gegen die echte Karte nichts.
 */
function skelett() {
  const k = karte({ schritte: STANDARD_SCHRITTE.map((key) => ({ key, erledigt: false, optional: false })) }, null);
  k.classList.add('ei-laedt');
  k.setAttribute('aria-busy', 'true');
  k.setAttribute('aria-label', TEXTE.laden);
  k.inert = true;
  return k;
}

function punkt({ key, erledigt, optional }) {
  const kreis = el('span', { klasse: 'ei-kreis', 'aria-hidden': 'true' }, [ikon(['m5 12 5 5 9-10'])]);
  const text = el('span', { klasse: 'ei-text', text: TEXTE.schritte[key] ?? key }, [
    optional && !erledigt ? el('span', { klasse: 'ei-optional', text: TEXTE.optional }) : null,
  ]);
  const ziel = ZIELE[key];
  let inhalt;
  if (erledigt || !ziel) {
    inhalt = [kreis, text];
  } else {
    inhalt = [kreis, el('a', { klasse: 'ei-link', href: ziel }, [text, ikon(['m9 6 6 6-6 6'], 'k-ikon ei-pfeil')])];
  }
  const li = el('li', { klasse: `ei-punkt${erledigt ? ' ist-erledigt' : ''}` }, inhalt);
  if (erledigt) li.append(el('span', { klasse: 'k-nur-sr', text: 'erledigt' }));
  return li;
}

function karte(stand, beimAusblenden) {
  const gesamt = stand.schritte.length;
  const erledigt = stand.schritte.filter((s) => s.erledigt).length;
  const titelId = 'ei-titel';
  const fuellung = el('span', { klasse: 'ei-balken-fuellung' });
  const balken = el('div', {
    klasse: 'ei-balken', role: 'progressbar', 'aria-labelledby': titelId,
    'aria-valuemin': '0', 'aria-valuemax': String(gesamt), 'aria-valuenow': String(erledigt),
    'aria-valuetext': TEXTE.fortschritt(erledigt, gesamt),
  }, [fuellung]);
  const knopf = el('button', { type: 'button', klasse: 'k-knopf k-knopf--geist k-knopf--klein ei-ausblenden', text: TEXTE.ausblenden });
  if (beimAusblenden) knopf.addEventListener('click', () => beimAusblenden(knopf));
  const wurzel = el('div', { klasse: 'k-karte ei-karte' }, [
    el('div', { klasse: 'ei-kopf' }, [
      el('h2', { klasse: 'ei-titel', id: titelId, text: TEXTE.titel }),
      el('span', { klasse: 'ei-zahl', text: TEXTE.zahl(erledigt, gesamt) }),
      knopf,
    ]),
    balken,
    el('ol', { klasse: 'ei-liste' }, stand.schritte.map(punkt)),
  ]);
  // Balken wächst nach dem Einfügen weich auf den neuen Wert (transform per CSS)
  requestAnimationFrame(() => requestAnimationFrame(() => {
    fuellung.style.transform = `scaleX(${gesamt ? erledigt / gesamt : 0})`;
  }));
  return wurzel;
}

/**
 * Zeigt die Karte "Einrichtung" im Container.
 * @param {HTMLElement} container z. B. <section id="einrichtung" hidden>
 * @param {object} [konto] Antwort von GET /api/konto/ich (für Rolle und Bestätigung)
 * @returns {Promise<boolean>} true, wenn die Karte sichtbar ist
 */
export async function zeigeEinrichtung(container, konto = null) {
  if (!container) return false;
  // Steuerberater richten nichts ein; unbestätigte Konten sehen erst den Hinweis zur E-Mail
  if (konto && (konto.company?.role === 'accountant' || konto.user?.emailVerified === false)) {
    if (konto.company?.role === 'accountant') merkeAus(true);
    container.hidden = true;
    container.replaceChildren();
    return false;
  }
  ladeStil();
  if (warSichtbar() && !container.querySelector('.ei-laedt')) {
    container.replaceChildren(skelett());
    container.hidden = false;
  }
  let stand;
  try {
    stand = await api('GET', '/api/konto/einrichtung');
  } catch {
    container.hidden = true;
    container.replaceChildren();
    return false;
  }
  if (!stand || !Array.isArray(stand.schritte) || stand.fertig || stand.ausgeblendet) {
    merkeAus(true);
    container.hidden = true;
    container.replaceChildren();
    return false;
  }
  merkeAus(false);
  stand = { ...stand, schritte: stand.schritte.filter((x) => !NICHT_ZEIGEN.has(x.key)) };
  const ausblenden = async (knopf) => {
    knopf.disabled = true;
    try {
      await api('PUT', '/api/konto/einrichtung', { ausgeblendet: true });
    } catch {
      knopf.disabled = false;
      return;
    }
    merkeAus(true);
    const k = container.firstElementChild;
    let schonWeg = false;
    const weg = () => {
      if (schonWeg) return;
      schonWeg = true;
      container.hidden = true;
      container.replaceChildren();
      // Der Knopf ist weg: Fokus auf die Überschrift der Seite statt ins Nichts
      const ziel = document.querySelector('main h1');
      if (ziel) { ziel.setAttribute('tabindex', '-1'); ziel.focus({ preventScroll: true }); }
    };
    if (!k || matchMedia('(prefers-reduced-motion: reduce)').matches) { weg(); return; }
    k.classList.remove('einblenden');
    k.classList.add('ei-weg');
    k.addEventListener('transitionend', weg, { once: true });
    setTimeout(weg, 360); // etwas länger als --dauer-mittel, falls transitionend ausbleibt
  };
  container.replaceChildren(karte(stand, ausblenden));
  container.hidden = false;
  return true;
}
